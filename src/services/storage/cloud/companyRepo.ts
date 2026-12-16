import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { Company } from '../../../types';
import type { ICompanyRepo } from '../interfaces';
import { requireFirestore } from '../../firebase/config';
import { isValidEmailAddress, normalizeEmail } from '../../firebase/allowedUsersRepo';
import { handleFirestoreError, OperationType } from '../../firebase/errorHandler';
import {
  clipString,
  commitBatchOperations,
  ensureValidDocId,
  sanitizeRegime,
  timestampToIso,
  type BatchOp,
} from './batchUtils';
import {
  buildMstRegistryKey,
  isPermissionDeniedError,
  MST_OWNED_BY_OTHER_ERROR,
  resolveCloudActor,
} from './cloudSession';

const COMPANIES_COL = 'companies';
const MST_REGISTRY_COL = 'companyMstRegistry';
const SUBCOLLECTIONS = ['bankAccounts', 'partners', 'mappingRules', 'reconciliationLogs'] as const;

export function sanitizeEmailList(raw: unknown, maxItems = 100): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const email = normalizeEmail(String(item || ''));
    if (email && isValidEmailAddress(email) && !seen.has(email)) {
      seen.add(email);
      result.push(email);
      if (result.length >= maxItems) break;
    }
  }
  return result;
}

export function mapCompanyDoc(id: string, data: Record<string, unknown>): Company {
  const rawCreatedBy =
    typeof data.createdBy === 'string' ? normalizeEmail(data.createdBy) : '';
  const rawCreatedByName =
    typeof data.createdByName === 'string' ? clipString(data.createdByName, 120) : '';
  const sharedWith = sanitizeEmailList(data.sharedWith, 100);

  return {
    id,
    mst: String(data.mst || ''),
    tenCongTy: String(data.tenCongTy || ''),
    tenVietTat: String(data.tenVietTat || ''),
    cheDoKeToan: sanitizeRegime(data.cheDoKeToan),
    ...(rawCreatedBy ? { createdBy: rawCreatedBy } : {}),
    ...(rawCreatedByName ? { createdByName: rawCreatedByName } : {}),
    sharedWith,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

/**
 * Checks whether an MST is already registered in /companyMstRegistry/{mstKey}.
 * Returns the registered companyId if found, or null if unclaimed.
 */
export async function lookupCloudMstOwnerCompanyId(mst: string): Promise<string | null> {
  const db = requireFirestore();
  const mstKey = buildMstRegistryKey(mst);
  if (!mstKey) return null;
  try {
    const snap = await getDoc(doc(db, MST_REGISTRY_COL, mstKey));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return typeof data.companyId === 'string' && data.companyId ? data.companyId : '__CLAIMED__';
  } catch (err) {
    // Graceful fallback if rules deny reading registry (e.g. legacy deployment)
    if (isPermissionDeniedError(err)) return null;
    return null;
  }
}

export interface CompanyAccessControlPatch {
  companyId: string;
  sharedWith: string[];
  createdBy?: string;
  createdByName?: string;
}

/**
 * Admin-only batch update for company access control (`sharedWith` and optional `createdBy` transfer).
 * Safely chunked into writeBatch operations (<= 450 ops/batch).
 */
export async function updateCompaniesAccessControlBatch(
  patches: CompanyAccessControlPatch[]
): Promise<number> {
  if (patches.length === 0) return 0;
  const actor = await resolveCloudActor();
  if (!actor.isAdmin) {
    throw new Error('Chỉ Quản trị viên chính (Admin) mới có quyền thay đổi phân quyền dữ liệu.');
  }

  const db = requireFirestore();
  const ops: BatchOp[] = [];

  for (const patch of patches) {
    const safeId = ensureValidDocId(patch.companyId);
    const cleanOwner = patch.createdBy ? normalizeEmail(patch.createdBy) : undefined;
    if (cleanOwner && !isValidEmailAddress(cleanOwner)) {
      throw new Error(`Địa chỉ Gmail chủ sở hữu không hợp lệ: "${patch.createdBy}".`);
    }

    // Remove the owner from sharedWith if present so sharedWith only lists additional collaborators
    const cleanShared = sanitizeEmailList(patch.sharedWith, 100).filter(
      (email) => !cleanOwner || email !== cleanOwner
    );

    const updateData: Record<string, unknown> = {
      sharedWith: cleanShared,
      updatedAt: serverTimestamp(),
    };
    if (cleanOwner) {
      updateData.createdBy = cleanOwner;
      updateData.createdByName = clipString(patch.createdByName || cleanOwner, 120);
    }

    ops.push({
      type: 'update',
      ref: doc(db, COMPANIES_COL, safeId),
      data: updateData,
    });
  }

  try {
    await commitBatchOperations(db, ops);
    return ops.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, COMPANIES_COL);
  }
}

export const cloudCompanyRepo: ICompanyRepo = {
  async list() {
    const db = requireFirestore();
    const actor = await resolveCloudActor();
    try {
      if (actor.isAdmin) {
        const snap = await getDocs(query(collection(db, COMPANIES_COL), limit(500)));
        const items = snap.docs.map((d) =>
          mapCompanyDoc(d.id, d.data() as Record<string, unknown>)
        );
        return items.sort((a, b) => a.tenVietTat.localeCompare(b.tenVietTat, 'vi'));
      }

      // Member: strictly run 2 parallel filtered queries — NEVER an unfiltered collection scan
      const [ownedSnap, sharedSnap] = await Promise.all([
        getDocs(
          query(collection(db, COMPANIES_COL), where('createdBy', '==', actor.email), limit(500))
        ),
        getDocs(
          query(
            collection(db, COMPANIES_COL),
            where('sharedWith', 'array-contains', actor.email),
            limit(500)
          )
        ),
      ]);

      const merged = new Map<string, Company>();
      for (const d of ownedSnap.docs) {
        merged.set(d.id, mapCompanyDoc(d.id, d.data() as Record<string, unknown>));
      }
      for (const d of sharedSnap.docs) {
        if (!merged.has(d.id)) {
          merged.set(d.id, mapCompanyDoc(d.id, d.data() as Record<string, unknown>));
        }
      }

      return Array.from(merged.values()).sort((a, b) =>
        a.tenVietTat.localeCompare(b.tenVietTat, 'vi')
      );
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
    const actor = await resolveCloudActor();
    try {
      if (actor.isAdmin) {
        const snap = await getDocs(
          query(collection(db, COMPANIES_COL), where('mst', '==', cleanMst), limit(1))
        );
        if (snap.empty) return undefined;
        const d = snap.docs[0];
        return mapCompanyDoc(d.id, d.data() as Record<string, unknown>);
      }

      // Member: search ONLY within the user's authorized companies (avoids both permission-denied and composite indexes)
      const accessible = await cloudCompanyRepo.list();
      return accessible.find((c) => c.mst === cleanMst);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COMPANIES_COL);
    }
  },

  async create(input) {
    const db = requireFirestore();
    const actor = await resolveCloudActor();
    const cleanMst = clipString(input.mst, 32);
    if (!cleanMst) throw new Error('Mã số thuế không được để trống.');

    const existingAccessible = await cloudCompanyRepo.getByMst(cleanMst);
    if (existingAccessible) {
      throw new Error(`Mã số thuế "${cleanMst}" đã tồn tại (${existingAccessible.tenVietTat}).`);
    }

    // Check global MST registry so a member cannot silently duplicate a company owned by another Gmail
    const claimedCompanyId = await lookupCloudMstOwnerCompanyId(cleanMst);
    if (claimedCompanyId) {
      throw new Error(MST_OWNED_BY_OTHER_ERROR);
    }

    const id = ensureValidDocId();
    const path = `${COMPANIES_COL}/${id}`;
    const tenCongTy = clipString(input.tenCongTy, 300);
    const tenVietTat = clipString(input.tenVietTat, 100).toUpperCase();
    const cheDoKeToan = sanitizeRegime(input.cheDoKeToan);
    const mstKey = buildMstRegistryKey(cleanMst);

    const ops: BatchOp[] = [
      {
        type: 'set',
        ref: doc(db, COMPANIES_COL, id),
        data: {
          id,
          mst: cleanMst,
          tenCongTy,
          tenVietTat,
          cheDoKeToan,
          createdBy: actor.email,
          createdByName: actor.displayName,
          sharedWith: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
    ];
    if (mstKey) {
      ops.push({
        type: 'set',
        ref: doc(db, MST_REGISTRY_COL, mstKey),
        data: {
          mst: mstKey,
          companyId: id,
          createdAt: serverTimestamp(),
        },
      });
    }

    try {
      await commitBatchOperations(db, ops);
      const now = new Date().toISOString();
      return {
        id,
        mst: cleanMst,
        tenCongTy,
        tenVietTat,
        cheDoKeToan,
        createdBy: actor.email,
        createdByName: actor.displayName,
        sharedWith: [],
        createdAt: now,
        updatedAt: now,
      };
    } catch (error) {
      if (isPermissionDeniedError(error)) {
        throw new Error(MST_OWNED_BY_OTHER_ERROR);
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async update(id, patch) {
    const db = requireFirestore();
    const actor = await resolveCloudActor();
    const safeId = ensureValidDocId(id);
    const path = `${COMPANIES_COL}/${safeId}`;
    const current = await cloudCompanyRepo.getById(safeId);
    if (!current) throw new Error('Không tìm thấy hồ sơ công ty trên kho Online.');

    if (!actor.isAdmin && current.createdBy !== actor.email) {
      throw new Error(
        'Bạn chỉ được chia sẻ quyền làm việc trên công ty này, không thể sửa thông tin gốc của công ty. Vui lòng liên hệ chủ sở hữu hoặc Quản trị viên.'
      );
    }

    const nextMst = patch.mst !== undefined ? clipString(patch.mst, 32) : current.mst;
    if (nextMst !== current.mst) {
      const dup = await cloudCompanyRepo.getByMst(nextMst);
      if (dup && dup.id !== safeId) {
        throw new Error(`Mã số thuế "${nextMst}" đã được sử dụng cho công ty khác.`);
      }
      const claimedId = await lookupCloudMstOwnerCompanyId(nextMst);
      if (claimedId && claimedId !== safeId) {
        throw new Error(MST_OWNED_BY_OTHER_ERROR);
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
      const oldMstKey = buildMstRegistryKey(current.mst);
      const newMstKey = buildMstRegistryKey(nextMst);

      // Update company metadata strictly WITHOUT touching createdBy / sharedWith
      if (oldMstKey !== newMstKey) {
        const ops: BatchOp[] = [
          {
            type: 'update',
            ref: doc(db, COMPANIES_COL, safeId),
            data: {
              mst: nextMst,
              tenCongTy: nextTenCongTy,
              tenVietTat: nextTenVietTat,
              cheDoKeToan: nextCheDo,
              updatedAt: serverTimestamp(),
            },
          },
        ];
        if (oldMstKey) {
          const oldOwnerId = await lookupCloudMstOwnerCompanyId(current.mst);
          if (oldOwnerId === safeId) {
            ops.push({ type: 'delete', ref: doc(db, MST_REGISTRY_COL, oldMstKey) });
          }
        }
        if (newMstKey) {
          ops.push({
            type: 'set',
            ref: doc(db, MST_REGISTRY_COL, newMstKey),
            data: {
              mst: newMstKey,
              companyId: safeId,
              createdAt: serverTimestamp(),
            },
          });
        }
        await commitBatchOperations(db, ops);
      } else {
        await updateDoc(doc(db, COMPANIES_COL, safeId), {
          mst: nextMst,
          tenCongTy: nextTenCongTy,
          tenVietTat: nextTenVietTat,
          cheDoKeToan: nextCheDo,
          updatedAt: serverTimestamp(),
        });
      }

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
    const actor = await resolveCloudActor();
    const safeId = ensureValidDocId(id);
    const companyPath = `${COMPANIES_COL}/${safeId}`;
    const current = await cloudCompanyRepo.getById(safeId);
    if (!current) return;

    if (!actor.isAdmin && current.createdBy !== actor.email) {
      throw new Error(
        'Chỉ Quản trị viên chính hoặc tài khoản tạo công ty mới có quyền xóa hồ sơ công ty này.'
      );
    }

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

      // Delete MST registry claim while parent company doc still exists (so Firestore rules can verify ownership)
      const mstKey = buildMstRegistryKey(current.mst);
      if (mstKey) {
        const claimedId = await lookupCloudMstOwnerCompanyId(current.mst);
        if (claimedId === safeId) {
          try {
            await deleteDoc(doc(db, MST_REGISTRY_COL, mstKey));
          } catch {
            // Non-blocking if legacy doc had no registry entry
          }
        }
      }

      await deleteDoc(doc(db, COMPANIES_COL, safeId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, companyPath);
    }
  },
};
