import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import type { ReconciliationLog } from '../../../types';
import type { ILogRepo } from '../interfaces';
import { requireFirestore } from '../../firebase/config';
import { handleFirestoreError, OperationType } from '../../firebase/errorHandler';
import {
  clipString,
  ensureValidDocId,
  logCompanyCache,
  timestampToIso,
} from './batchUtils';

const COMPANIES_COL = 'companies';
const LOGS_SUB = 'reconciliationLogs';

export function mapLogDoc(
  id: string,
  companyId: string,
  data: Record<string, unknown>
): ReconciliationLog {
  logCompanyCache.set(id, companyId);
  return {
    id,
    companyId: String(data.companyId || companyId),
    bankAccountId: String(data.bankAccountId || ''),
    kyDoiChieu: String(data.kyDoiChieu || ''),
    soDuDauKy: Number(data.soDuDauKy) || 0,
    soDuCuoiKy: Number(data.soDuCuoiKy) || 0,
    tongDong: Math.max(0, Math.trunc(Number(data.tongDong) || 0)),
    tyLeKhop: Math.max(0, Math.min(100, Number(data.tyLeKhop) || 0)),
    createdAt: timestampToIso(data.createdAt),
  };
}

export const cloudLogRepo: ILogRepo = {
  async listByCompany(companyId) {
    const db = requireFirestore();
    const cid = ensureValidDocId(companyId);
    const path = `${COMPANIES_COL}/${cid}/${LOGS_SUB}`;
    try {
      const snap = await getDocs(
        query(collection(db, COMPANIES_COL, cid, LOGS_SUB), limit(500))
      );
      const items = snap.docs.map((d) =>
        mapLogDoc(d.id, cid, d.data() as Record<string, unknown>)
      );
      return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async addLog(input) {
    const db = requireFirestore();
    const cid = ensureValidDocId(input.companyId);
    const id = ensureValidDocId();
    const bankAccountId = ensureValidDocId(input.bankAccountId);
    const kyDoiChieu = clipString(input.kyDoiChieu || 'KyDoiChieu', 100);
    const soDuDauKy = Number.isFinite(Number(input.soDuDauKy)) ? Number(input.soDuDauKy) : 0;
    const soDuCuoiKy = Number.isFinite(Number(input.soDuCuoiKy)) ? Number(input.soDuCuoiKy) : 0;
    const tongDong = Math.max(0, Math.trunc(Number(input.tongDong) || 0));
    const tyLeKhop = Math.max(0, Math.min(100, Number(input.tyLeKhop) || 0));
    const path = `${COMPANIES_COL}/${cid}/${LOGS_SUB}/${id}`;

    try {
      await setDoc(doc(db, COMPANIES_COL, cid, LOGS_SUB, id), {
        id,
        companyId: cid,
        bankAccountId,
        kyDoiChieu,
        soDuDauKy,
        soDuCuoiKy,
        tongDong,
        tyLeKhop,
        createdAt: serverTimestamp(),
      });
      logCompanyCache.set(id, cid);
      return {
        id,
        companyId: cid,
        bankAccountId,
        kyDoiChieu,
        soDuDauKy,
        soDuCuoiKy,
        tongDong,
        tyLeKhop,
        createdAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async deleteById(id, companyId) {
    const db = requireFirestore();
    const cid = companyId || logCompanyCache.get(id);
    if (!cid) throw new Error('Không xác định được công ty của nhật ký cần xóa.');
    const safeCid = ensureValidDocId(cid);
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${safeCid}/${LOGS_SUB}/${safeId}`;
    try {
      await deleteDoc(doc(db, COMPANIES_COL, safeCid, LOGS_SUB, safeId));
      logCompanyCache.delete(safeId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },
};
