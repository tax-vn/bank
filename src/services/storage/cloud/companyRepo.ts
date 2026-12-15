import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { Company } from '../../../types';
import type { ICompanyRepo } from '../interfaces';
import { requireFirestore } from '../../firebase/config';
import { handleFirestoreError, OperationType } from '../../firebase/errorHandler';
import {
  clipString,
  commitBatchOperations,
  ensureValidDocId,
  sanitizeRegime,
  timestampToIso,
  type BatchOp,
} from './batchUtils';

const COMPANIES_COL = 'companies';
const SUBCOLLECTIONS = ['bankAccounts', 'partners', 'mappingRules', 'reconciliationLogs'] as const;

export function mapCompanyDoc(id: string, data: Record<string, unknown>): Company {
  return {
    id,
    mst: String(data.mst || ''),
    tenCongTy: String(data.tenCongTy || ''),
    tenVietTat: String(data.tenVietTat || ''),
    cheDoKeToan: sanitizeRegime(data.cheDoKeToan),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export const cloudCompanyRepo: ICompanyRepo = {
  async list() {
    const db = requireFirestore();
    try {
      const snap = await getDocs(query(collection(db, COMPANIES_COL), limit(500)));
      const items = snap.docs.map((d) => mapCompanyDoc(d.id, d.data() as Record<string, unknown>));
      return items.sort((a, b) => a.tenVietTat.localeCompare(b.tenVietTat, 'vi'));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COMPANIES_COL);
    }
  },

  async getById(id) {
    const db = requireFirestore();
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${safeId}`;
    try {
      const snap = await getDoc(doc(db, COMPANIES_COL, safeId));
      if (!snap.exists()) return undefined;
      return mapCompanyDoc(snap.id, snap.data() as Record<string, unknown>);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  },

  async getByMst(mst) {
    const db = requireFirestore();
    const cleanMst = clipString(mst, 32);
    if (!cleanMst) return undefined;
    try {
      const snap = await getDocs(
        query(collection(db, COMPANIES_COL), where('mst', '==', cleanMst), limit(1))
      );
      if (snap.empty) return undefined;
      const d = snap.docs[0];
      return mapCompanyDoc(d.id, d.data() as Record<string, unknown>);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COMPANIES_COL);
    }
  },

  async create(input) {
    const db = requireFirestore();
    const cleanMst = clipString(input.mst, 32);
    if (!cleanMst) throw new Error('Mã số thuế không được để trống.');

    const existing = await cloudCompanyRepo.getByMst(cleanMst);
    if (existing) {
      throw new Error(`Mã số thuế "${cleanMst}" đã tồn tại (${existing.tenVietTat}).`);
    }

    const id = ensureValidDocId();
    const path = `${COMPANIES_COL}/${id}`;
    const tenCongTy = clipString(input.tenCongTy, 300);
    const tenVietTat = clipString(input.tenVietTat, 100).toUpperCase();
    const cheDoKeToan = sanitizeRegime(input.cheDoKeToan);

    try {
      await setDoc(doc(db, COMPANIES_COL, id), {
        id,
        mst: cleanMst,
        tenCongTy,
        tenVietTat,
        cheDoKeToan,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const now = new Date().toISOString();
      return {
        id,
        mst: cleanMst,
        tenCongTy,
        tenVietTat,
        cheDoKeToan,
        createdAt: now,
        updatedAt: now,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async update(id, patch) {
    const db = requireFirestore();
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${safeId}`;
    const current = await cloudCompanyRepo.getById(safeId);
    if (!current) throw new Error('Không tìm thấy hồ sơ công ty trên kho Online.');

    const nextMst = patch.mst !== undefined ? clipString(patch.mst, 32) : current.mst;
    if (nextMst !== current.mst) {
      const dup = await cloudCompanyRepo.getByMst(nextMst);
      if (dup && dup.id !== safeId) {
        throw new Error(`Mã số thuế "${nextMst}" đã được sử dụng cho công ty khác.`);
      }
    }

    const nextTenCongTy =
      patch.tenCongTy !== undefined ? clipString(patch.tenCongTy, 300) : current.tenCongTy;
    const nextTenVietTat =
      patch.tenVietTat !== undefined
        ? clipString(patch.tenVietTat, 100).toUpperCase()
        : current.tenVietTat;
    const nextCheDo = patch.cheDoKeToan ? sanitizeRegime(patch.cheDoKeToan) : current.cheDoKeToan;

    try {
      await updateDoc(doc(db, COMPANIES_COL, safeId), {
        mst: nextMst,
        tenCongTy: nextTenCongTy,
        tenVietTat: nextTenVietTat,
        cheDoKeToan: nextCheDo,
        updatedAt: serverTimestamp(),
      });
      return {
        ...current,
        mst: nextMst,
        tenCongTy: nextTenCongTy,
        tenVietTat: nextTenVietTat,
        cheDoKeToan: nextCheDo,
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async removeCascade(id) {
    const db = requireFirestore();
    const safeId = ensureValidDocId(id);
    const companyPath = `${COMPANIES_COL}/${safeId}`;
    try {
      // Strictly delete all 4 subcollections in batches of 450 docs BEFORE deleting the parent company document
      const deleteOps: BatchOp[] = [];
      for (const sub of SUBCOLLECTIONS) {
        const subRef = collection(db, COMPANIES_COL, safeId, sub);
        const snap = await getDocs(subRef);
        for (const d of snap.docs) {
          deleteOps.push({ type: 'delete', ref: d.ref });
        }
      }
      await commitBatchOperations(db, deleteOps);
      await deleteDoc(doc(db, COMPANIES_COL, safeId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, companyPath);
    }
  },
};
