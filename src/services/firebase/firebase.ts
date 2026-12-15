import { GoogleAuthProvider, signInWithPopup, type User } from 'firebase/auth';
import {
  auth,
  driveGoogleProvider,
  firestoreDb,
  GOOGLE_DRIVE_SCOPES,
  onlineGoogleProvider,
  requireAuth,
  resolvedFirebaseConfig,
} from './config';

export { auth, firestoreDb, GOOGLE_DRIVE_SCOPES };
export const firebaseProjectConfig = resolvedFirebaseConfig ?? {
  projectId: '',
  firestoreDatabaseId: '(default)',
};

// In-memory ONLY OAuth access token cache for optional Google Drive calls
let cachedDriveAccessToken: string | null = null;

/**
 * Mode 2 (Online Project Bank) Google Sign-In — requests ONLY basic email & profile.
 */
export async function signInOnlineWithGoogle(): Promise<User> {
  const firebaseAuth = requireAuth();
  const result = await signInWithPopup(firebaseAuth, onlineGoogleProvider);
  return result.user;
}

/**
 * Optional Google Drive Sign-In — requests Drive scopes only when user connects Google Drive.
 */
export async function googleDriveSignIn(): Promise<{ user: User; accessToken: string }> {
  const firebaseAuth = requireAuth();
  const result = await signInWithPopup(firebaseAuth, driveGoogleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Không lấy được mã truy cập Google Drive từ phiên đăng nhập.');
  }
  cachedDriveAccessToken = credential.accessToken;
  return { user: result.user, accessToken: cachedDriveAccessToken };
}

export const getAccessToken = (): string | null => {
  return cachedDriveAccessToken;
};

export const clearCachedAccessToken = (): void => {
  cachedDriveAccessToken = null;
};

export const logout = async (): Promise<void> => {
  cachedDriveAccessToken = null;
  if (auth) {
    await auth.signOut();
  }
};
