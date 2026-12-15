import {
  collection,
  doc,
  getCountFromServer,
  getDocs,
  serverTimestamp,
} from 'firebase/firestore';
import type {
  BackupPayload,
  BankAccount,
  Company,
  MappingRule,
  Partner,
  ReconciliationLog,
} from '../../../types';
import type { IBackupService, RestoreResult } from '../interfaces';
import { triggerBackupJsonDownload, validateBackupPayload } from '../local/backupService';
import { requireFirestore } from '../../firebase/config';
import { handleFirestoreError, OperationType } from '../../firebase/errorHandler';
import {
  clipString,
  commitBatchOperations,
  ensureValidDocId,
  sanitizeColumnMappingConfig,
  sanitizePartnerType,
  sanitizeRegime,
  sanitizeRuleMatchType,
  type BatchOp,
} from './batchUtils';
import { cloudCompanyRepo, mapCompanyDoc } from './companyRepo';
import { mapBankAccountDoc } from './bankAccountRepo';
import { mapPartnerDoc } from './partnerRepo';
import { mapRuleDoc } from './ruleRepo';
import { mapLogDoc } from './logRepo';

const COMPANIES_COL = 'companies';

export const cloudBackupService: IBackupService = {
  async exportBackup(companyIds?: string | string[]): Promise<BackupPayload> {
    const db = requireFirestore();
    const requestedIds =
      typeof companyIds === 'string'
        ? [companyIds]
        : Array.isArray(companyIds) && companyIds.length > 0
        ? Array.from(new Set(companyIds))
        : null;

    try {
      const allCompaniesSnap = await getDocs(collection(db, COMPANIES_COL));
      const allCompanies = allCompaniesSnap.docs.map((d) =>
        mapCompanyDoc(d.id, d.data() as Record<string, unknown>)
      );

      const targetCompanies: Company[] = requestedIds
        ? allCompanies.filter((c) => requestedIds.includes(c.id))
        : allCompanies;

      if (requestedIds && targetCompanies.length === 0) {
        throw new Error('Không tìm thấy công ty nào trên kho Online để xuất sao lưu.');
      }

      const bankAccounts: BankAccount[] = [];
      const partners: Partner[] = [];
      const mappingRules: MappingRule[] = [];
      const reconciliationLogs: ReconciliationLog[] = [];

      for (const comp of targetCompanies) {
        const [bSnap, pSnap, rSnap, lSnap] = await Promise.all([
          getDocs(collection(db, COMPANIES_COL, comp.id, 'bankAccounts')),
          getDocs(collection(db, COMPANIES_COL, comp.id, 'partners')),
          getDocs(collection(db, COMPANIES_COL, comp.id, 'mappingRules')),
          getDocs(collection(db, COMPANIES_COL, comp.id, 'reconciliationLogs')),
        ]);

        for (const d of bSnap.docs) {
          bankAccounts.push(mapBankAccountDoc(d.id, comp.id, d.data() as Record<string, unknown>));
        }
        for (const d of pSnap.docs) {
          partners.push(mapPartnerDoc(d.id, comp.id, d.data() as Record<string, unknown>));
        }
        for (const d of rSnap.docs) {
          mappingRules.push(mapRuleDoc(d.id, comp.id, d.data() as Record<string, unknown>));
        }
        for (const d of lSnap.docs) {
          reconciliationLogs.push(mapLogDoc(d.id, comp.id, d.data() as Record<string, unknown>));
        }
      }

      const scope: BackupPayload['scope'] = !requestedIds
        ? 'ALL'
        : targetCompanies.length === 1
        ? 'SINGLE_COMPANY'
        : 'SELECTED_COMPANIES';

      return {
        version: 1,
        exportedAt: new Date().toISOString(),
        scope,
        companies: targetCompanies,
        bankAccounts,
        partners,
        mappingRules,
        reconciliationLogs,
      };
    } catch (error) {
      if (error instanceof Error && error.message.includes('Không tìm thấy công ty')) {
        throw error;
      }
      handleFirestoreError(error, OperationType.LIST, COMPANIES_COL);
    }
  },

  downloadBackupJson(payload: BackupPayload, filePrefix = 'SaoLuu_Online_Bank'): void {
    triggerBackupJsonDownload(payload, filePrefix, false);
  },

  validatePayload(raw: unknown): BackupPayload {
    return validateBackupPayload(raw);
  },

  async restoreBackup(
    payload: BackupPayload,
    mode: 'MERGE' | 'OVERWRITE'
  ): Promise<RestoreResult> {
    const db = requireFirestore();
    try {
      const existingCompaniesSnap = await getDocs(collection(db, COMPANIES_COL));
      const existingById = new Map<string, Company>();
      const existingByMst = new Map<string, Company>();
      for (const d of existingCompaniesSnap.docs) {
        const c = mapCompanyDoc(d.id, d.data() as Record<string, unknown>);
        existingById.set(c.id, c);
        if (c.mst) existingByMst.set(c.mst, c);
      }

      // 1. Handle OVERWRITE cleanup (subcollections deleted BEFORE parent companies in 450-op batches)
      if (mode === 'OVERWRITE') {
        const idsToDelete = new Set<string>();
        if (
          (payload.scope === 'SINGLE_COMPANY' || payload.scope === 'SELECTED_COMPANIES') &&
          payload.companies.length > 0
        ) {
          for (const comp of payload.companies) {
            const safeId = ensureValidDocId(comp.id);
            if (existingById.has(safeId)) idsToDelete.add(safeId);
            const matchMst = existingByMst.get(clipString(comp.mst, 32));
            if (matchMst) idsToDelete.add(matchMst.id);
          }
        } else {
          for (const cid of existingById.keys()) {
            idsToDelete.add(cid);
          }
        }

        for (const cid of idsToDelete) {
          await cloudCompanyRepo.removeCascade(cid);
          const removed = existingById.get(cid);
          existingById.delete(cid);
          if (removed?.mst) existingByMst.delete(removed.mst);
        }
      }

      // 2. Commit parent Company docs FIRST (required by Firestore Master Gate on child subcollections)
      const companyIdRemap = new Map<string, string>();
      const companyOps: BatchOp[] = [];
      const activeCompanyIds = new Set<string>();

      for (const comp of payload.companies) {
        const cleanMst = clipString(comp.mst, 32);
        const existingMatch = existingByMst.get(cleanMst);
        const targetId = existingMatch ? existingMatch.id : ensureValidDocId(comp.id);
        companyIdRemap.set(comp.id, targetId);
        activeCompanyIds.add(targetId);

        const tenCongTy = clipString(comp.tenCongTy, 300) || cleanMst;
        const tenVietTat = (clipString(comp.tenVietTat, 100) || cleanMst).toUpperCase();
        const cheDoKeToan = sanitizeRegime(comp.cheDoKeToan);
        const compRef = doc(db, COMPANIES_COL, targetId);

        if (existingById.has(targetId)) {
          companyOps.push({
            type: 'update',
            ref: compRef,
            data: {
              mst: cleanMst,
              tenCongTy,
              tenVietTat,
              cheDoKeToan,
              updatedAt: serverTimestamp(),
            },
          });
        } else {
          companyOps.push({
            type: 'set',
            ref: compRef,
            data: {
              id: targetId,
              mst: cleanMst,
              tenCongTy,
              tenVietTat,
              cheDoKeToan,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });
        }
      }

      await commitBatchOperations(db, companyOps);

      const remapCompanyId = (rawCid: string): string | null => {
        const mapped = companyIdRemap.get(rawCid) ?? ensureValidDocId(rawCid);
        return activeCompanyIds.has(mapped) || existingById.has(mapped) ? mapped : null;
      };

      // Preload existing bankAccount & log IDs for target companies in MERGE mode
      // so we respect immutable createdAt on BankAccount and append-only ReconciliationLog
      const existingBankIdsByCompany = new Map<string, Set<string>>();
      const existingLogIdsByCompany = new Map<string, Set<string>>();

      if (mode === 'MERGE') {
        await Promise.all(
          Array.from(activeCompanyIds).map(async (cid) => {
            const [bSnap, lSnap] = await Promise.all([
              getDocs(collection(db, COMPANIES_COL, cid, 'bankAccounts')),
              getDocs(collection(db, COMPANIES_COL, cid, 'reconciliationLogs')),
            ]);
            existingBankIdsByCompany.set(cid, new Set(bSnap.docs.map((d) => d.id)));
            existingLogIdsByCompany.set(cid, new Set(lSnap.docs.map((d) => d.id)));
          })
        );
      }

      // 3. Build child subcollection operations in chunks of 450
      const childOps: BatchOp[] = [];
      let bankCount = 0;
      let partnerCount = 0;
      let ruleCount = 0;
      let logCount = 0;

      for (const b of payload.bankAccounts) {
        const cid = remapCompanyId(b.companyId);
        if (!cid) continue;
        const bid = ensureValidDocId(b.id);
        const ref = doc(db, COMPANIES_COL, cid, 'bankAccounts', bid);
        const cleanMapping = sanitizeColumnMappingConfig(b.columnMappingConfig);
        const alreadyExists = existingBankIdsByCompany.get(cid)?.has(bid) ?? false;

        const baseFields: Record<string, unknown> = {
          soTaiKhoan: clipString(b.soTaiKhoan, 64) || '000000',
          tenNganHang: clipString(b.tenNganHang, 200) || 'Ngân hàng',
          loaiTien: clipString(b.loaiTien || 'VND', 16).toUpperCase(),
          tyGiaMacDinh: Math.max(0.0001, Number(b.tyGiaMacDinh) || 1),
          tienToBaoCo: clipString(b.tienToBaoCo || 'NTT', 32).toUpperCase(),
          soTiepTheoBaoCo: Math.max(1, Math.trunc(Number(b.soTiepTheoBaoCo) || 1)),
          tienToBaoNo: clipString(b.tienToBaoNo || 'UNC', 32).toUpperCase(),
          soTiepTheoBaoNo: Math.max(1, Math.trunc(Number(b.soTiepTheoBaoNo) || 1)),
          phuongThucThanhToanMacDinh: clipString(
            b.phuongThucThanhToanMacDinh || 'Ủy nhiệm chi',
            120
          ),
          updatedAt: serverTimestamp(),
        };
        if (b.soTiepTheoPhieuThu !== undefined) {
          baseFields.soTiepTheoPhieuThu = Math.max(1, Math.trunc(Number(b.soTiepTheoPhieuThu) || 1));
        }
        if (b.soTiepTheoPhieuChi !== undefined) {
          baseFields.soTiepTheoPhieuChi = Math.max(1, Math.trunc(Number(b.soTiepTheoPhieuChi) || 1));
        }
        if (cleanMapping) {
          baseFields.columnMappingConfig = cleanMapping;
        }

        if (alreadyExists) {
          childOps.push({ type: 'update', ref, data: baseFields });
        } else {
          childOps.push({
            type: 'set',
            ref,
            data: {
              id: bid,
              companyId: cid,
              ...baseFields,
              createdAt: serverTimestamp(),
            },
          });
        }
        bankCount++;
      }

      for (const p of payload.partners) {
        const cid = remapCompanyId(p.companyId);
        if (!cid) continue;
        const pid = ensureValidDocId(p.id);
        const maDoiTuong = clipString(p.maDoiTuong, 80);
        if (!maDoiTuong) continue;
        childOps.push({
          type: 'set',
          ref: doc(db, COMPANIES_COL, cid, 'partners', pid),
          data: {
            id: pid,
            companyId: cid,
            maDoiTuong,
            mst: clipString(p.mst || '', 32),
            tenDoiTuong: clipString(p.tenDoiTuong || maDoiTuong, 300),
            loai: sanitizePartnerType(p.loai),
            diaChi: clipString(p.diaChi || '', 500),
            dienThoai: clipString(p.dienThoai || '', 50),
            nhomKhNcc: clipString(p.nhomKhNcc || '', 120),
            updatedAt: serverTimestamp(),
          },
        });
        partnerCount++;
      }

      for (const r of payload.mappingRules) {
        const cid = remapCompanyId(r.companyId);
        if (!cid) continue;
        const rid = ensureValidDocId(r.id);
        const pattern = clipString(r.pattern, 200).toUpperCase();
        const maDoiTuong = clipString(r.maDoiTuong, 80);
        if (!pattern || !maDoiTuong) continue;
        childOps.push({
          type: 'set',
          ref: doc(db, COMPANIES_COL, cid, 'mappingRules', rid),
          data: {
            id: rid,
            companyId: cid,
            pattern,
            matchType: sanitizeRuleMatchType(r.matchType),
            maDoiTuong,
            tkNoGoiY: clipString(r.tkNoGoiY || '', 32),
            tkCoGoiY: clipString(r.tkCoGoiY || '', 32),
            updatedAt: serverTimestamp(),
          },
        });
        ruleCount++;
      }

      for (const l of payload.reconciliationLogs) {
        const cid = remapCompanyId(l.companyId);
        if (!cid) continue;
        const lid = ensureValidDocId(l.id);
        // Logs are append-only; skip already existing IDs in MERGE mode
        if (existingLogIdsByCompany.get(cid)?.has(lid)) {
          logCount++;
          continue;
        }
        childOps.push({
          type: 'set',
          ref: doc(db, COMPANIES_COL, cid, 'reconciliationLogs', lid),
          data: {
            id: lid,
            companyId: cid,
            bankAccountId: ensureValidDocId(l.bankAccountId),
            kyDoiChieu: clipString(l.kyDoiChieu || 'KyDoiChieu', 100),
            soDuDauKy: Number.isFinite(Number(l.soDuDauKy)) ? Number(l.soDuDauKy) : 0,
            soDuCuoiKy: Number.isFinite(Number(l.soDuCuoiKy)) ? Number(l.soDuCuoiKy) : 0,
            tongDong: Math.max(0, Math.trunc(Number(l.tongDong) || 0)),
            tyLeKhop: Math.max(0, Math.min(100, Number(l.tyLeKhop) || 0)),
            createdAt: serverTimestamp(),
          },
        });
        logCount++;
      }

      await commitBatchOperations(db, childOps);

      return {
        companies: payload.companies.length,
        bankAccounts: bankCount,
        partners: partnerCount,
        mappingRules: ruleCount,
        reconciliationLogs: logCount,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COMPANIES_COL);
    }
  },

  async getStats(): Promise<RestoreResult> {
    const db = requireFirestore();
    try {
      const companiesSnap = await getDocs(collection(db, COMPANIES_COL));
      let bankAccounts = 0;
      let partners = 0;
      let mappingRules = 0;
      let reconciliationLogs = 0;

      await Promise.all(
        companiesSnap.docs.map(async (cDoc) => {
          const cid = cDoc.id;
          const [bCount, pCount, rCount, lCount] = await Promise.all([
            getCountFromServer(collection(db, COMPANIES_COL, cid, 'bankAccounts')),
            getCountFromServer(collection(db, COMPANIES_COL, cid, 'partners')),
            getCountFromServer(collection(db, COMPANIES_COL, cid, 'mappingRules')),
            getCountFromServer(collection(db, COMPANIES_COL, cid, 'reconciliationLogs')),
          ]);
          bankAccounts += bCount.data().count;
          partners += pCount.data().count;
          mappingRules += rCount.data().count;
          reconciliationLogs += lCount.data().count;
        })
      );

      return {
        companies: companiesSnap.size,
        bankAccounts,
        partners,
        mappingRules,
        reconciliationLogs,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COMPANIES_COL);
    }
  },
};
