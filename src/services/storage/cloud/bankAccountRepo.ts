import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { BankAccount, ColumnMappingConfig } from '../../../types';
import type { IBankAccountRepo } from '../interfaces';
import { requireFirestore } from '../../firebase/config';
import { handleFirestoreError, OperationType } from '../../firebase/errorHandler';
import {
  bankAccountCompanyCache,
  clipString,
  ensureValidDocId,
  sanitizeColumnMappingConfig,
  timestampToIso,
} from './batchUtils';

const COMPANIES_COL = 'companies';
const BANK_ACCOUNTS_SUB = 'bankAccounts';

export function mapBankAccountDoc(
  id: string,
  companyId: string,
  data: Record<string, unknown>
): BankAccount {
  bankAccountCompanyCache.set(id, companyId);
  const acc: BankAccount = {
    id,
    companyId: String(data.companyId || companyId),
    soTaiKhoan: String(data.soTaiKhoan || ''),
    tenNganHang: String(data.tenNganHang || ''),
    loaiTien: String(data.loaiTien || 'VND'),
    tyGiaMacDinh: Number(data.tyGiaMacDinh) || 1,
    tienToBaoCo: String(data.tienToBaoCo || 'NTT'),
    soTiepTheoBaoCo: Math.max(1, Number(data.soTiepTheoBaoCo) || 1),
    tienToBaoNo: String(data.tienToBaoNo || 'UNC'),
    soTiepTheoBaoNo: Math.max(1, Number(data.soTiepTheoBaoNo) || 1),
    phuongThucThanhToanMacDinh: String(data.phuongThucThanhToanMacDinh || 'Ủy nhiệm chi'),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
  if (typeof data.soTiepTheoPhieuThu === 'number' && data.soTiepTheoPhieuThu >= 1) {
    acc.soTiepTheoPhieuThu = Math.trunc(data.soTiepTheoPhieuThu);
  }
  if (typeof data.soTiepTheoPhieuChi === 'number' && data.soTiepTheoPhieuChi >= 1) {
    acc.soTiepTheoPhieuChi = Math.trunc(data.soTiepTheoPhieuChi);
  }
  if (typeof data.soTiepTheoChuyenNoiBo === 'number' && data.soTiepTheoChuyenNoiBo >= 1) {
    acc.soTiepTheoChuyenNoiBo = Math.trunc(data.soTiepTheoChuyenNoiBo);
  }
  if (data.columnMappingConfig && typeof data.columnMappingConfig === 'object') {
    acc.columnMappingConfig = data.columnMappingConfig as ColumnMappingConfig;
  }
  return acc;
}

function resolveCompanyId(id: string, provided?: string): string {
  const cid = provided || bankAccountCompanyCache.get(id);
  if (!cid) {
    throw new Error('Không xác định được công ty của tài khoản ngân hàng trên kho Online.');
  }
  return ensureValidDocId(cid);
}

export const cloudBankAccountRepo: IBankAccountRepo = {
  async listByCompany(companyId) {
    const db = requireFirestore();
    const cid = ensureValidDocId(companyId);
    const path = `${COMPANIES_COL}/${cid}/${BANK_ACCOUNTS_SUB}`;
    try {
      const snap = await getDocs(
        query(collection(db, COMPANIES_COL, cid, BANK_ACCOUNTS_SUB), limit(200))
      );
      const items = snap.docs.map((d) =>
        mapBankAccountDoc(d.id, cid, d.data() as Record<string, unknown>)
      );
      return items.sort((a, b) => a.soTaiKhoan.localeCompare(b.soTaiKhoan));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async getById(id, companyId) {
    const db = requireFirestore();
    const cid = resolveCompanyId(id, companyId);
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${cid}/${BANK_ACCOUNTS_SUB}/${safeId}`;
    try {
      const snap = await getDoc(doc(db, COMPANIES_COL, cid, BANK_ACCOUNTS_SUB, safeId));
      if (!snap.exists()) return undefined;
      return mapBankAccountDoc(snap.id, cid, snap.data() as Record<string, unknown>);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  },

  async create(input) {
    const db = requireFirestore();
    const cid = ensureValidDocId(input.companyId);
    const cleanStk = clipString(input.soTaiKhoan, 64);
    if (!cleanStk) throw new Error('Số tài khoản ngân hàng không được để trống.');

    const colPath = `${COMPANIES_COL}/${cid}/${BANK_ACCOUNTS_SUB}`;
    try {
      const dupSnap = await getDocs(
        query(
          collection(db, COMPANIES_COL, cid, BANK_ACCOUNTS_SUB),
          where('soTaiKhoan', '==', cleanStk),
          limit(1)
        )
      );
      if (!dupSnap.empty) {
        throw new Error(`Số tài khoản "${cleanStk}" đã tồn tại trong công ty này.`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('đã tồn tại')) throw error;
      handleFirestoreError(error, OperationType.LIST, colPath);
    }

    const id = ensureValidDocId();
    const path = `${colPath}/${id}`;
    const cleanMapping = sanitizeColumnMappingConfig(input.columnMappingConfig);
    const payload: Record<string, unknown> = {
      id,
      companyId: cid,
      soTaiKhoan: cleanStk,
      tenNganHang: clipString(input.tenNganHang, 200),
      loaiTien: clipString(input.loaiTien || 'VND', 16).toUpperCase(),
      tyGiaMacDinh: Math.max(0.0001, Number(input.tyGiaMacDinh) || 1),
      tienToBaoCo: clipString(input.tienToBaoCo || 'NTT', 32).toUpperCase(),
      soTiepTheoBaoCo: Math.max(1, Math.trunc(Number(input.soTiepTheoBaoCo) || 1)),
      tienToBaoNo: clipString(input.tienToBaoNo || 'UNC', 32).toUpperCase(),
      soTiepTheoBaoNo: Math.max(1, Math.trunc(Number(input.soTiepTheoBaoNo) || 1)),
      phuongThucThanhToanMacDinh: clipString(
        input.phuongThucThanhToanMacDinh || 'Ủy nhiệm chi',
        120
      ),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.soTiepTheoPhieuThu !== undefined) {
      payload.soTiepTheoPhieuThu = Math.max(1, Math.trunc(Number(input.soTiepTheoPhieuThu) || 1));
    }
    if (input.soTiepTheoPhieuChi !== undefined) {
      payload.soTiepTheoPhieuChi = Math.max(1, Math.trunc(Number(input.soTiepTheoPhieuChi) || 1));
    }
    if (input.soTiepTheoChuyenNoiBo !== undefined) {
      payload.soTiepTheoChuyenNoiBo = Math.max(
        1,
        Math.trunc(Number(input.soTiepTheoChuyenNoiBo) || 1)
      );
    }
    if (cleanMapping) {
      payload.columnMappingConfig = cleanMapping;
    }

    try {
      await setDoc(doc(db, COMPANIES_COL, cid, BANK_ACCOUNTS_SUB, id), payload);
      bankAccountCompanyCache.set(id, cid);
      const now = new Date().toISOString();
      return {
        id,
        companyId: cid,
        soTaiKhoan: payload.soTaiKhoan as string,
        tenNganHang: payload.tenNganHang as string,
        loaiTien: payload.loaiTien as string,
        tyGiaMacDinh: payload.tyGiaMacDinh as number,
        tienToBaoCo: payload.tienToBaoCo as string,
        soTiepTheoBaoCo: payload.soTiepTheoBaoCo as number,
        tienToBaoNo: payload.tienToBaoNo as string,
        soTiepTheoBaoNo: payload.soTiepTheoBaoNo as number,
        ...(payload.soTiepTheoPhieuThu !== undefined
          ? { soTiepTheoPhieuThu: payload.soTiepTheoPhieuThu as number }
          : {}),
        ...(payload.soTiepTheoPhieuChi !== undefined
          ? { soTiepTheoPhieuChi: payload.soTiepTheoPhieuChi as number }
          : {}),
        ...(payload.soTiepTheoChuyenNoiBo !== undefined
          ? { soTiepTheoChuyenNoiBo: payload.soTiepTheoChuyenNoiBo as number }
          : {}),
        phuongThucThanhToanMacDinh: payload.phuongThucThanhToanMacDinh as string,
        columnMappingConfig: cleanMapping,
        createdAt: now,
        updatedAt: now,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async update(id, patch, companyId) {
    const db = requireFirestore();
    const cid = resolveCompanyId(id, companyId ?? patch.companyId);
    const safeId = ensureValidDocId(id);
    const current = await cloudBankAccountRepo.getById(safeId, cid);
    if (!current) throw new Error('Không tìm thấy tài khoản ngân hàng.');

    const nextStk =
      patch.soTaiKhoan !== undefined ? clipString(patch.soTaiKhoan, 64) : current.soTaiKhoan;
    if (nextStk !== current.soTaiKhoan) {
      const dupSnap = await getDocs(
        query(
          collection(db, COMPANIES_COL, cid, BANK_ACCOUNTS_SUB),
          where('soTaiKhoan', '==', nextStk),
          limit(2)
        )
      );
      if (dupSnap.docs.some((d) => d.id !== safeId)) {
        throw new Error(`Số tài khoản "${nextStk}" đã tồn tại trong công ty này.`);
      }
    }

    const updatePayload: Record<string, unknown> = {
      soTaiKhoan: nextStk,
      tenNganHang:
        patch.tenNganHang !== undefined ? clipString(patch.tenNganHang, 200) : current.tenNganHang,
      loaiTien:
        patch.loaiTien !== undefined
          ? clipString(patch.loaiTien, 16).toUpperCase()
          : current.loaiTien,
      tyGiaMacDinh:
        patch.tyGiaMacDinh !== undefined
          ? Math.max(0.0001, Number(patch.tyGiaMacDinh) || 1)
          : current.tyGiaMacDinh,
      tienToBaoCo:
        patch.tienToBaoCo !== undefined
          ? clipString(patch.tienToBaoCo, 32).toUpperCase()
          : current.tienToBaoCo,
      soTiepTheoBaoCo:
        patch.soTiepTheoBaoCo !== undefined
          ? Math.max(1, Math.trunc(Number(patch.soTiepTheoBaoCo) || 1))
          : current.soTiepTheoBaoCo,
      tienToBaoNo:
        patch.tienToBaoNo !== undefined
          ? clipString(patch.tienToBaoNo, 32).toUpperCase()
          : current.tienToBaoNo,
      soTiepTheoBaoNo:
        patch.soTiepTheoBaoNo !== undefined
          ? Math.max(1, Math.trunc(Number(patch.soTiepTheoBaoNo) || 1))
          : current.soTiepTheoBaoNo,
      phuongThucThanhToanMacDinh:
        patch.phuongThucThanhToanMacDinh !== undefined
          ? clipString(patch.phuongThucThanhToanMacDinh, 120)
          : current.phuongThucThanhToanMacDinh,
      updatedAt: serverTimestamp(),
    };

    if (patch.soTiepTheoPhieuThu !== undefined) {
      updatePayload.soTiepTheoPhieuThu = Math.max(
        1,
        Math.trunc(Number(patch.soTiepTheoPhieuThu) || 1)
      );
    }
    if (patch.soTiepTheoPhieuChi !== undefined) {
      updatePayload.soTiepTheoPhieuChi = Math.max(
        1,
        Math.trunc(Number(patch.soTiepTheoPhieuChi) || 1)
      );
    }
    if (patch.soTiepTheoChuyenNoiBo !== undefined) {
      updatePayload.soTiepTheoChuyenNoiBo = Math.max(
        1,
        Math.trunc(Number(patch.soTiepTheoChuyenNoiBo) || 1)
      );
    }
    const cleanMapping =
      patch.columnMappingConfig !== undefined
        ? sanitizeColumnMappingConfig(patch.columnMappingConfig)
        : undefined;
    if (cleanMapping) {
      updatePayload.columnMappingConfig = cleanMapping;
    }

    const path = `${COMPANIES_COL}/${cid}/${BANK_ACCOUNTS_SUB}/${safeId}`;
    try {
      await updateDoc(doc(db, COMPANIES_COL, cid, BANK_ACCOUNTS_SUB, safeId), updatePayload);
      return {
        ...current,
        soTaiKhoan: updatePayload.soTaiKhoan as string,
        tenNganHang: updatePayload.tenNganHang as string,
        loaiTien: updatePayload.loaiTien as string,
        tyGiaMacDinh: updatePayload.tyGiaMacDinh as number,
        tienToBaoCo: updatePayload.tienToBaoCo as string,
        soTiepTheoBaoCo: updatePayload.soTiepTheoBaoCo as number,
        tienToBaoNo: updatePayload.tienToBaoNo as string,
        soTiepTheoBaoNo: updatePayload.soTiepTheoBaoNo as number,
        ...(updatePayload.soTiepTheoPhieuThu !== undefined
          ? { soTiepTheoPhieuThu: updatePayload.soTiepTheoPhieuThu as number }
          : {}),
        ...(updatePayload.soTiepTheoPhieuChi !== undefined
          ? { soTiepTheoPhieuChi: updatePayload.soTiepTheoPhieuChi as number }
          : {}),
        ...(updatePayload.soTiepTheoChuyenNoiBo !== undefined
          ? { soTiepTheoChuyenNoiBo: updatePayload.soTiepTheoChuyenNoiBo as number }
          : {}),
        phuongThucThanhToanMacDinh: updatePayload.phuongThucThanhToanMacDinh as string,
        columnMappingConfig: cleanMapping ?? current.columnMappingConfig,
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async updateColumnMapping(id, config, companyId) {
    const db = requireFirestore();
    const cid = resolveCompanyId(id, companyId);
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${cid}/${BANK_ACCOUNTS_SUB}/${safeId}`;
    const cleanMapping = sanitizeColumnMappingConfig(config);
    if (!cleanMapping) return;

    try {
      await updateDoc(doc(db, COMPANIES_COL, cid, BANK_ACCOUNTS_SUB, safeId), {
        columnMappingConfig: cleanMapping,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  /**
   * Uses Firestore runTransaction to safely advance voucher sequence counters when multiple
   * team members export statements concurrently across different computers.
   */
  async updateVoucherCounters(id, soTiepTheoBaoCo, soTiepTheoBaoNo, companyId, cashCounters) {
    const db = requireFirestore();
    const cid = resolveCompanyId(id, companyId);
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${cid}/${BANK_ACCOUNTS_SUB}/${safeId}`;
    const ref = doc(db, COMPANIES_COL, cid, BANK_ACCOUNTS_SUB, safeId);

    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          throw new Error('Không tìm thấy tài khoản ngân hàng để cập nhật số chứng từ.');
        }
        const cur = snap.data() as Record<string, unknown>;
        const nextBaoCo = Math.max(
          1,
          Math.trunc(Number(cur.soTiepTheoBaoCo) || 1),
          Math.trunc(Number(soTiepTheoBaoCo) || 1)
        );
        const nextBaoNo = Math.max(
          1,
          Math.trunc(Number(cur.soTiepTheoBaoNo) || 1),
          Math.trunc(Number(soTiepTheoBaoNo) || 1)
        );

        const updates: Record<string, unknown> = {
          soTiepTheoBaoCo: nextBaoCo,
          soTiepTheoBaoNo: nextBaoNo,
          updatedAt: serverTimestamp(),
        };

        if (cashCounters?.soTiepTheoPhieuThu !== undefined) {
          updates.soTiepTheoPhieuThu = Math.max(
            1,
            Math.trunc(Number(cur.soTiepTheoPhieuThu) || 1),
            Math.trunc(Number(cashCounters.soTiepTheoPhieuThu) || 1)
          );
        }
        if (cashCounters?.soTiepTheoPhieuChi !== undefined) {
          updates.soTiepTheoPhieuChi = Math.max(
            1,
            Math.trunc(Number(cur.soTiepTheoPhieuChi) || 1),
            Math.trunc(Number(cashCounters.soTiepTheoPhieuChi) || 1)
          );
        }
        if (cashCounters?.soTiepTheoChuyenNoiBo !== undefined) {
          updates.soTiepTheoChuyenNoiBo = Math.max(
            1,
            Math.trunc(Number(cur.soTiepTheoChuyenNoiBo) || 1),
            Math.trunc(Number(cashCounters.soTiepTheoChuyenNoiBo) || 1)
          );
        }

        tx.update(ref, updates);
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async remove(id, companyId) {
    const db = requireFirestore();
    const cid = resolveCompanyId(id, companyId);
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${cid}/${BANK_ACCOUNTS_SUB}/${safeId}`;
    try {
      await deleteDoc(doc(db, COMPANIES_COL, cid, BANK_ACCOUNTS_SUB, safeId));
      bankAccountCompanyCache.delete(safeId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },
};
