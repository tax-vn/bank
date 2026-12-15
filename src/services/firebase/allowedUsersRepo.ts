import type { User } from 'firebase/auth';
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
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import type { AllowedUser, AllowedUserRole } from '../../types';
import { BOOTSTRAP_ADMIN_EMAILS, requireFirestore } from './config';
import { handleFirestoreError, OperationType } from './errorHandler';

const ALLOWED_USERS_COL = 'allowedUsers';
const EMAIL_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmailAddress(email: string): boolean {
  const normalized = normalizeEmail(email);
  return normalized.length >= 5 && normalized.length <= 128 && EMAIL_REGEX.test(normalized);
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

function mapDocToAllowedUser(emailId: string, data: Record<string, unknown>): AllowedUser {
  return {
    email: normalizeEmail(String(data.email || emailId)),
    displayName: String(data.displayName || emailId).slice(0, 120),
    role: data.role === 'admin' ? 'admin' : 'member',
    active: data.active === true,
    addedBy: String(data.addedBy || 'system').slice(0, 128),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export interface AuthorizationCheckResult {
  authorized: boolean;
  email: string;
  allowedUser: AllowedUser | null;
}

/**
 * Verifies whether a signed-in Google user is allowed to access the shared Cloud workspace.
 * - If the Gmail is in BOOTSTRAP_ADMIN_EMAILS (VITE_ADMIN_EMAILS), automatically bootstraps/updates
 *   its `allowedUsers/{emailLower}` record as an active admin.
 * - Otherwise queries `allowedUsers/{emailLower}` and requires `exists && active === true`.
 */
export async function checkAndAuthorizeUser(user: User): Promise<AuthorizationCheckResult> {
  const emailLower = normalizeEmail(user.email || '');
  if (!emailLower || !isValidEmailAddress(emailLower)) {
    return { authorized: false, email: emailLower || '(không xác định)', allowedUser: null };
  }

  const db = requireFirestore();
  const docPath = `${ALLOWED_USERS_COL}/${emailLower}`;
  const ref = doc(db, ALLOWED_USERS_COL, emailLower);
  const isBootstrapAdmin = BOOTSTRAP_ADMIN_EMAILS.includes(emailLower);

  try {
    const snap = await getDoc(ref);

    if (isBootstrapAdmin) {
      const displayName = (user.displayName || emailLower).trim().slice(0, 120);
      if (!snap.exists()) {
        await setDoc(ref, {
          email: emailLower,
          displayName,
          role: 'admin',
          active: true,
          addedBy: 'system',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existing = snap.data() as Record<string, unknown>;
        if (existing.role !== 'admin' || existing.active !== true) {
          await updateDoc(ref, {
            displayName,
            role: 'admin',
            active: true,
            updatedAt: serverTimestamp(),
          });
        }
      }
      const freshSnap = await getDoc(ref);
      const allowedUser = freshSnap.exists()
        ? mapDocToAllowedUser(emailLower, freshSnap.data() as Record<string, unknown>)
        : {
            email: emailLower,
            displayName,
            role: 'admin' as AllowedUserRole,
            active: true,
            addedBy: 'system',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
      return { authorized: true, email: emailLower, allowedUser };
    }

    if (!snap.exists()) {
      return { authorized: false, email: emailLower, allowedUser: null };
    }

    const allowedUser = mapDocToAllowedUser(emailLower, snap.data() as Record<string, unknown>);
    if (!allowedUser.active) {
      return { authorized: false, email: emailLower, allowedUser: null };
    }

    return { authorized: true, email: emailLower, allowedUser };
  } catch (error) {
    // If permission denied on reading non-admin doc when not authorized, treat carefully
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('permission-denied') && !isBootstrapAdmin) {
      return { authorized: false, email: emailLower, allowedUser: null };
    }
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function listAllowedUsers(): Promise<AllowedUser[]> {
  const db = requireFirestore();
  try {
    const snap = await getDocs(query(collection(db, ALLOWED_USERS_COL), limit(500)));
    const items = snap.docs.map((d) =>
      mapDocToAllowedUser(d.id, d.data() as Record<string, unknown>)
    );
    return items.sort((a, b) => {
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return a.email.localeCompare(b.email);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, ALLOWED_USERS_COL);
  }
}

export interface UpsertAllowedUserInput {
  email: string;
  displayName: string;
  role: AllowedUserRole;
  active: boolean;
  addedBy: string;
}

export async function upsertAllowedUser(input: UpsertAllowedUserInput): Promise<AllowedUser> {
  const emailLower = normalizeEmail(input.email);
  if (!isValidEmailAddress(emailLower)) {
    throw new Error('Địa chỉ Gmail không hợp lệ. Vui lòng nhập đúng định dạng (VD: ketoan@gmail.com).');
  }

  const db = requireFirestore();
  const docPath = `${ALLOWED_USERS_COL}/${emailLower}`;
  const ref = doc(db, ALLOWED_USERS_COL, emailLower);
  const safeDisplayName = (input.displayName || emailLower).trim().slice(0, 120);
  const safeRole: AllowedUserRole = input.role === 'admin' ? 'admin' : 'member';
  const safeAddedBy = normalizeEmail(input.addedBy || 'admin').slice(0, 128) || 'admin';

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        displayName: safeDisplayName,
        role: safeRole,
        active: Boolean(input.active),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email: emailLower,
        displayName: safeDisplayName,
        role: safeRole,
        active: Boolean(input.active),
        addedBy: safeAddedBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const freshSnap = await getDoc(ref);
    if (freshSnap.exists()) {
      return mapDocToAllowedUser(emailLower, freshSnap.data() as Record<string, unknown>);
    }
    return {
      email: emailLower,
      displayName: safeDisplayName,
      role: safeRole,
      active: Boolean(input.active),
      addedBy: safeAddedBy,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function toggleAllowedUserActive(email: string, active: boolean): Promise<void> {
  const emailLower = normalizeEmail(email);
  if (!isValidEmailAddress(emailLower)) {
    throw new Error('Địa chỉ Gmail không hợp lệ.');
  }
  const db = requireFirestore();
  const docPath = `${ALLOWED_USERS_COL}/${emailLower}`;
  try {
    await updateDoc(doc(db, ALLOWED_USERS_COL, emailLower), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteAllowedUser(email: string): Promise<void> {
  const emailLower = normalizeEmail(email);
  if (!isValidEmailAddress(emailLower)) {
    throw new Error('Địa chỉ Gmail không hợp lệ.');
  }
  const db = requireFirestore();
  const docPath = `${ALLOWED_USERS_COL}/${emailLower}`;
  try {
    await deleteDoc(doc(db, ALLOWED_USERS_COL, emailLower));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
