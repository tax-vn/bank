import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import type { MappingRule } from '../../../types';
import type { IRuleRepo } from '../interfaces';
import { requireFirestore } from '../../firebase/config';
import { handleFirestoreError, OperationType } from '../../firebase/errorHandler';
import {
  clipString,
  commitBatchOperations,
  ensureValidDocId,
  ruleCompanyCache,
  sanitizeRuleMatchType,
  timestampToIso,
  type BatchOp,
} from './batchUtils';

const COMPANIES_COL = 'companies';
const RULES_SUB = 'mappingRules';

export function mapRuleDoc(
  id: string,
  companyId: string,
  data: Record<string, unknown>
): MappingRule {
  ruleCompanyCache.set(id, companyId);
  return {
    id,
    companyId: String(data.companyId || companyId),
    pattern: String(data.pattern || ''),
    matchType: sanitizeRuleMatchType(data.matchType),
    maDoiTuong: String(data.maDoiTuong || ''),
    tkNoGoiY: String(data.tkNoGoiY || ''),
    tkCoGoiY: String(data.tkCoGoiY || ''),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export const cloudRuleRepo: IRuleRepo = {
  async listByCompany(companyId) {
    const db = requireFirestore();
    const cid = ensureValidDocId(companyId);
    const path = `${COMPANIES_COL}/${cid}/${RULES_SUB}`;
    try {
      const snap = await getDocs(
        query(collection(db, COMPANIES_COL, cid, RULES_SUB), limit(5000))
      );
      const items = snap.docs.map((d) =>
        mapRuleDoc(d.id, cid, d.data() as Record<string, unknown>)
      );
      return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async upsertRule(input) {
    const db = requireFirestore();
    const cid = ensureValidDocId(input.companyId);
    const cleanPattern = clipString(input.pattern, 200).toUpperCase();
    const cleanMaDt = clipString(input.maDoiTuong, 80);
    if (!cleanPattern || !cleanMaDt) {
      throw new Error('Chuỗi nhận diện và Mã đối tượng không được để trống.');
    }

    const colPath = `${COMPANIES_COL}/${cid}/${RULES_SUB}`;
    try {
      const existingSnap = await getDocs(
        query(
          collection(db, COMPANIES_COL, cid, RULES_SUB),
          where('pattern', '==', cleanPattern),
          limit(1)
        )
      );
      const docId = !existingSnap.empty ? existingSnap.docs[0].id : ensureValidDocId();
      const matchType = sanitizeRuleMatchType(input.matchType);
      const tkNoGoiY = clipString(input.tkNoGoiY || '', 32);
      const tkCoGoiY = clipString(input.tkCoGoiY || '', 32);

      await setDoc(doc(db, COMPANIES_COL, cid, RULES_SUB, docId), {
        id: docId,
        companyId: cid,
        pattern: cleanPattern,
        matchType,
        maDoiTuong: cleanMaDt,
        tkNoGoiY,
        tkCoGoiY,
        updatedAt: serverTimestamp(),
      });
      ruleCompanyCache.set(docId, cid);
      return {
        id: docId,
        companyId: cid,
        pattern: cleanPattern,
        matchType,
        maDoiTuong: cleanMaDt,
        tkNoGoiY,
        tkCoGoiY,
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, colPath);
    }
  },

  async bulkUpsertRules(companyId, items) {
    const db = requireFirestore();
    const cid = ensureValidDocId(companyId);
    const colPath = `${COMPANIES_COL}/${cid}/${RULES_SUB}`;
    try {
      const existingSnap = await getDocs(collection(db, COMPANIES_COL, cid, RULES_SUB));
      const existingByPattern = new Map<string, MappingRule>();
      for (const d of existingSnap.docs) {
        const mapped = mapRuleDoc(d.id, cid, d.data() as Record<string, unknown>);
        existingByPattern.set(mapped.pattern.toUpperCase(), mapped);
      }

      const deduped = new Map<string, { id: string; data: Record<string, unknown> }>();
      for (const item of items) {
        const pat = clipString(item.pattern, 200).toUpperCase();
        const maDt = clipString(item.maDoiTuong, 80);
        if (!pat || !maDt) continue;
        const prev = existingByPattern.get(pat);
        const docId = deduped.get(pat)?.id ?? prev?.id ?? ensureValidDocId();
        deduped.set(pat, {
          id: docId,
          data: {
            id: docId,
            companyId: cid,
            pattern: pat,
            matchType: sanitizeRuleMatchType(item.matchType),
            maDoiTuong: maDt,
            tkNoGoiY: clipString(item.tkNoGoiY || prev?.tkNoGoiY || '', 32),
            tkCoGoiY: clipString(item.tkCoGoiY || prev?.tkCoGoiY || '', 32),
            updatedAt: serverTimestamp(),
          },
        });
      }

      const ops: BatchOp[] = [];
      for (const entry of deduped.values()) {
        ruleCompanyCache.set(entry.id, cid);
        ops.push({
          type: 'set',
          ref: doc(db, COMPANIES_COL, cid, RULES_SUB, entry.id),
          data: entry.data,
        });
      }
      await commitBatchOperations(db, ops);
      return ops.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, colPath);
    }
  },

  async deleteById(id, companyId) {
    const db = requireFirestore();
    const cid = companyId || ruleCompanyCache.get(id);
    if (!cid) throw new Error('Không xác định được công ty của quy tắc cần xóa.');
    const safeCid = ensureValidDocId(cid);
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${safeCid}/${RULES_SUB}/${safeId}`;
    try {
      await deleteDoc(doc(db, COMPANIES_COL, safeCid, RULES_SUB, safeId));
      ruleCompanyCache.delete(safeId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },
};
