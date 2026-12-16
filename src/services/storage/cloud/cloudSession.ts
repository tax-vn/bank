import { doc, getDoc } from 'firebase/firestore';
import type { AllowedUserRole } from '../../../types';
import { auth, BOOTSTRAP_ADMIN_EMAILS, requireFirestore } from '../../firebase/config';
import { normalizeEmail } from '../../firebase/allowedUsersRepo';

export interface CloudActorIdentity {
  email: string;
  displayName: string;
  role: AllowedUserRole;
  isAdmin: boolean;
}

let currentCloudActor: CloudActorIdentity | null = null;

/**
 * Updates the active Cloud session identity (called synchronously by StorageContext
 * whenever a user signs in, switches accounts, or restores a Cloud session).
 */
export function setCloudActorIdentity(actor: CloudActorIdentity | null): void {
  if (!actor || !actor.email) {
    currentCloudActor = null;
    return;
  }
  const email = normalizeEmail(actor.email);
  currentCloudActor = {
    email,
    displayName: (actor.displayName || email).trim().slice(0, 120),
    role: actor.role === 'admin' ? 'admin' : 'member',
    isAdmin: actor.isAdmin === true,
  };
}

export function clearCloudActorIdentity(): void {
  currentCloudActor = null;
}

export function getCachedCloudActorIdentity(): CloudActorIdentity | null {
  return currentCloudActor;
}

/**
 * Resolves the verified Cloud actor for the currently signed-in Firebase Auth user.
 * Guarantees the cached identity matches `auth.currentUser.email` to avoid any stale state
 * across account switches.
 */
export async function resolveCloudActor(): Promise<CloudActorIdentity> {
  const fbUser = auth?.currentUser;
  const authEmail = normalizeEmail(fbUser?.email || '');
  if (!authEmail) {
    throw new Error('Phiên đăng nhập Online đã hết hạn. Vui lòng đăng nhập lại bằng Gmail.');
  }

  if (currentCloudActor && currentCloudActor.email === authEmail) {
    return currentCloudActor;
  }

  const displayName = (fbUser?.displayName || authEmail).trim().slice(0, 120);
  if (BOOTSTRAP_ADMIN_EMAILS.includes(authEmail)) {
    const resolved: CloudActorIdentity = {
      email: authEmail,
      displayName,
      role: 'admin',
      isAdmin: true,
    };
    currentCloudActor = resolved;
    return resolved;
  }

  const db = requireFirestore();
  try {
    const snap = await getDoc(doc(db, 'allowedUsers', authEmail));
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      const role: AllowedUserRole = data.role === 'admin' ? 'admin' : 'member';
      const active = data.active === true;
      const resolved: CloudActorIdentity = {
        email: authEmail,
        displayName: String(data.displayName || displayName).trim().slice(0, 120),
        role,
        isAdmin: role === 'admin' && active,
      };
      currentCloudActor = resolved;
      return resolved;
    }
  } catch {
    // Fallback to member if lookup fails
  }

  const fallback: CloudActorIdentity = {
    email: authEmail,
    displayName,
    role: 'member',
    isAdmin: false,
  };
  currentCloudActor = fallback;
  return fallback;
}

/**
 * Sanitizes a tax code (MST) into a Firestore-safe document ID for /companyMstRegistry/{mstKey}.
 */
export function buildMstRegistryKey(mst: string): string {
  return String(mst || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .slice(0, 64);
}

/**
 * Checks whether an unknown Firestore error represents a permission-denied rejection.
 */
export function isPermissionDeniedError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return (
    msg.includes('permission-denied') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('Missing or insufficient permissions')
  );
}

export const MST_OWNED_BY_OTHER_ERROR =
  'Mã số thuế này đã tồn tại trên hệ thống do tài khoản khác quản lý. Vui lòng liên hệ Quản trị viên để được cấp quyền truy cập.';
