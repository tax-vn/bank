import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import type { Partner } from '../../../types';
import type { IPartnerRepo } from '../interfaces';
import { requireFirestore } from '../../firebase/config';
import { handleFirestoreError, OperationType } from '../../firebase/errorHandler';
import {
  clipString,
  commitBatchOperations,
  ensureValidDocId,
  partnerCompanyCache,
  sanitizePartnerType,
  timestampToIso,
  type BatchOp,
} from './batchUtils';

const COMPANIES_COL = 'companies';
const PARTNERS_SUB = 'partners';

export function mapPartnerDoc(
  id: string,
  companyId: string,
  data: Record<string, unknown>
): Partner {
  partnerCompanyCache.set(id, companyId);
  return {
    id,
    companyId: String(data.companyId || companyId),
    maDoiTuong: String(data.maDoiTuong || ''),
    mst: String(data.mst || ''),
    tenDoiTuong: String(data.tenDoiTuong || ''),
    loai: sanitizePartnerType(data.loai),
    diaChi: String(data.diaChi || ''),
    dienThoai: String(data.dienThoai || ''),
    nhomKhNcc: String(data.nhomKhNcc || ''),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function buildPartnerWriteData(
  id: string,
  companyId: string,
  item: {
    maDoiTuong: string;
    mst?: string;
    tenDoiTuong: string;
    loai?: unknown;
    diaChi?: string;
    dienThoai?: string;
    nhomKhNcc?: string;
  }
): Record<string, unknown> {
  return {
    id,
    companyId,
    maDoiTuong: clipString(item.maDoiTuong, 80),
    mst: clipString(item.mst || '', 32),
    tenDoiTuong: clipString(item.tenDoiTuong, 300),
    loai: sanitizePartnerType(item.loai),
    diaChi: clipString(item.diaChi || '', 500),
    dienThoai: clipString(item.dienThoai || '', 50),
    nhomKhNcc: clipString(item.nhomKhNcc || '', 120),
    updatedAt: serverTimestamp(),
  };
}

export const cloudPartnerRepo: IPartnerRepo = {
  async listByCompany(companyId) {
    const db = requireFirestore();
    const cid = ensureValidDocId(companyId);
    const path = `${COMPANIES_COL}/${cid}/${PARTNERS_SUB}`;
    try {
      const snap = await getDocs(
        query(collection(db, COMPANIES_COL, cid, PARTNERS_SUB), limit(10000))
      );
      const list = snap.docs.map((d) =>
        mapPartnerDoc(d.id, cid, d.data() as Record<string, unknown>)
      );
      return list.sort((a, b) => a.maDoiTuong.localeCompare(b.maDoiTuong, 'vi'));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async countByCompany(companyId) {
    const db = requireFirestore();
    const cid = ensureValidDocId(companyId);
    const path = `${COMPANIES_COL}/${cid}/${PARTNERS_SUB}`;
    try {
      const agg = await getCountFromServer(collection(db, COMPANIES_COL, cid, PARTNERS_SUB));
      return agg.data().count;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async upsertPartner(input) {
    const db = requireFirestore();
    const cid = ensureValidDocId(input.companyId);
    const cleanCode = clipString(input.maDoiTuong, 80);
    if (!cleanCode) throw new Error('Mã đối tượng không được để trống.');

    const colPath = `${COMPANIES_COL}/${cid}/${PARTNERS_SUB}`;
    try {
      const existingSnap = await getDocs(
        query(
          collection(db, COMPANIES_COL, cid, PARTNERS_SUB),
          where('maDoiTuong', '==', cleanCode),
          limit(1)
        )
      );
      const docId = !existingSnap.empty ? existingSnap.docs[0].id : ensureValidDocId();
      const data = buildPartnerWriteData(docId, cid, input);
      await setDoc(doc(db, COMPANIES_COL, cid, PARTNERS_SUB, docId), data);
      partnerCompanyCache.set(docId, cid);
      return {
        id: docId,
        companyId: cid,
        maDoiTuong: data.maDoiTuong as string,
        mst: data.mst as string,
        tenDoiTuong: data.tenDoiTuong as string,
        loai: data.loai as Partner['loai'],
        diaChi: data.diaChi as string,
        dienThoai: data.dienThoai as string,
        nhomKhNcc: data.nhomKhNcc as string,
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, colPath);
    }
  },

  async bulkUpsert(companyId, items) {
    const db = requireFirestore();
    const cid = ensureValidDocId(companyId);
    const colPath = `${COMPANIES_COL}/${cid}/${PARTNERS_SUB}`;
    try {
      const existingSnap = await getDocs(collection(db, COMPANIES_COL, cid, PARTNERS_SUB));
      const existingByCode = new Map<string, string>();
      for (const d of existingSnap.docs) {
        const code = String((d.data() as Record<string, unknown>).maDoiTuong || '').toUpperCase();
        if (code) existingByCode.set(code, d.id);
      }

      const deduped = new Map<string, { id: string; data: Record<string, unknown> }>();
      for (const item of items) {
        const cleanCode = clipString(item.maDoiTuong, 80);
        if (!cleanCode) continue;
        const key = cleanCode.toUpperCase();
        const prevId = deduped.get(key)?.id ?? existingByCode.get(key) ?? ensureValidDocId();
        deduped.set(key, {
          id: prevId,
          data: buildPartnerWriteData(prevId, cid, item),
        });
      }

      const ops: BatchOp[] = [];
      for (const entry of deduped.values()) {
        partnerCompanyCache.set(entry.id, cid);
        ops.push({
          type: 'set',
          ref: doc(db, COMPANIES_COL, cid, PARTNERS_SUB, entry.id),
          data: entry.data,
        });
      }
      await commitBatchOperations(db, ops);
      return ops.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, colPath);
    }
  },

  async replaceAll(companyId, items) {
    const db = requireFirestore();
    const cid = ensureValidDocId(companyId);
    const colPath = `${COMPANIES_COL}/${cid}/${PARTNERS_SUB}`;
    try {
      const existingSnap = await getDocs(collection(db, COMPANIES_COL, cid, PARTNERS_SUB));
      const deleteOps: BatchOp[] = existingSnap.docs.map((d) => ({
        type: 'delete',
        ref: d.ref,
      }));
      await commitBatchOperations(db, deleteOps);

      const deduped = new Map<string, { id: string; data: Record<string, unknown> }>();
      for (const item of items) {
        const cleanCode = clipString(item.maDoiTuong, 80);
        if (!cleanCode) continue;
        const key = cleanCode.toUpperCase();
        const id = deduped.get(key)?.id ?? ensureValidDocId();
        deduped.set(key, {
          id,
          data: buildPartnerWriteData(id, cid, item),
        });
      }

      const writeOps: BatchOp[] = [];
      for (const entry of deduped.values()) {
        partnerCompanyCache.set(entry.id, cid);
        writeOps.push({
          type: 'set',
          ref: doc(db, COMPANIES_COL, cid, PARTNERS_SUB, entry.id),
          data: entry.data,
        });
      }
      await commitBatchOperations(db, writeOps);
      return writeOps.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, colPath);
    }
  },

  async deleteById(id, companyId) {
    const db = requireFirestore();
    const cid = companyId || partnerCompanyCache.get(id);
    if (!cid) throw new Error('Không xác định được công ty của đối tượng cần xóa.');
    const safeCid = ensureValidDocId(cid);
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${safeCid}/${PARTNERS_SUB}/${safeId}`;
    try {
      await deleteDoc(doc(db, COMPANIES_COL, safeCid, PARTNERS_SUB, safeId));
      partnerCompanyCache.delete(safeId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },
};
