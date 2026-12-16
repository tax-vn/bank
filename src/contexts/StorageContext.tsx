import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { AllowedUser, StorageMode } from '../types';
import type { IStorageRepositories } from '../services/storage/interfaces';
import { localRepositories } from '../services/storage/local';
import {
  cloudRepositories,
  clearCloudActorIdentity,
  clearFirebaseStatsSessionCache,
  setCloudActorIdentity,
} from '../services/storage/cloud';
import { clearCloudLookupCaches } from '../services/storage/cloud/batchUtils';
import {
  auth,
  firebaseConfigSource,
  isFirebaseConfigured,
  resolvedFirebaseConfig,
  WORKSPACE_NAME,
  type FirebaseConfigSource,
} from '../services/firebase/config';
import {
  googleDriveSignIn,
  logout,
  signInOnlineWithGoogle,
} from '../services/firebase/firebase';
import { checkAndAuthorizeUser } from '../services/firebase/allowedUsersRepo';

const MODE_PREF_KEY = 'snh_preferred_storage_mode';

export interface StorageContextValue {
  storageMode: StorageMode;
  repos: IStorageRepositories;
  user: User | null;
  allowedUser: AllowedUser | null;
  isAdmin: boolean;
  workspaceName: string;
  isFirebaseConfigured: boolean;
  firebaseConfigSource: FirebaseConfigSource;
  projectId: string;
  isSigningIn: boolean;
  authError: string | null;
  unauthorizedEmail: string | null;
  showEnvGuide: boolean;
  driveToken: string | null;
  signInOnline: () => Promise<boolean>;
  signOutToLocal: () => Promise<void>;
  connectGoogleDrive: () => Promise<boolean>;
  dismissAuthError: () => void;
  dismissUnauthorizedModal: () => void;
  openEnvGuide: () => void;
  dismissEnvGuide: () => void;
}

const StorageContext = createContext<StorageContextValue | null>(null);

export function StorageProvider({ children }: { children: ReactNode }) {
  // Always start in Mode 1 (LOCAL) so anyone opening the link can use the app immediately without login
  const [storageMode, setStorageMode] = useState<StorageMode>('LOCAL');
  const [user, setUser] = useState<User | null>(null);
  const [allowedUser, setAllowedUser] = useState<AllowedUser | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [unauthorizedEmail, setUnauthorizedEmail] = useState<string | null>(null);
  const [showEnvGuide, setShowEnvGuide] = useState(false);
  const [driveToken, setDriveToken] = useState<string | null>(null);

  const manualSignInActiveRef = useRef(false);

  // Restore an existing authorized Cloud session silently in the background ONLY if the user's last mode was CLOUD
  useEffect(() => {
    if (!auth || !isFirebaseConfigured) return;

    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (manualSignInActiveRef.current) return;

      if (!fbUser) {
        clearCloudActorIdentity();
        clearCloudLookupCaches();
        clearFirebaseStatsSessionCache();
        setUser(null);
        setAllowedUser(null);
        setStorageMode('LOCAL');
        return;
      }

      const preferred = (() => {
        try {
          return localStorage.getItem(MODE_PREF_KEY);
        } catch {
          return null;
        }
      })();

      if (preferred !== 'CLOUD') {
        // Respect Mode 1 (LOCAL) default when user hasn't opted into CLOUD
        return;
      }

      void checkAndAuthorizeUser(fbUser)
        .then(async (res) => {
          if (res.authorized && res.allowedUser) {
            clearCloudLookupCaches();
            clearFirebaseStatsSessionCache();
            setCloudActorIdentity({
              email: res.allowedUser.email,
              displayName:
                res.allowedUser.displayName || fbUser.displayName || res.allowedUser.email,
              role: res.allowedUser.role,
              isAdmin: res.allowedUser.role === 'admin' && res.allowedUser.active,
            });
            setUser(fbUser);
            setAllowedUser(res.allowedUser);
            setStorageMode('CLOUD');
          } else {
            await logout();
            clearCloudActorIdentity();
            clearCloudLookupCaches();
            clearFirebaseStatsSessionCache();
            setUser(null);
            setAllowedUser(null);
            setStorageMode('LOCAL');
            try {
              localStorage.setItem(MODE_PREF_KEY, 'LOCAL');
            } catch {
              // ignore
            }
          }
        })
        .catch((err) => {
          console.error('Background cloud session check failed:', err);
          clearCloudActorIdentity();
          setStorageMode('LOCAL');
        });
    });

    return unsubscribe;
  }, []);

  const signInOnline = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    setUnauthorizedEmail(null);

    if (!isFirebaseConfigured || !auth) {
      setShowEnvGuide(true);
      return false;
    }

    manualSignInActiveRef.current = true;
    setIsSigningIn(true);
    try {
      const signedInUser = await signInOnlineWithGoogle();
      const authResult = await checkAndAuthorizeUser(signedInUser);

      if (!authResult.authorized || !authResult.allowedUser) {
        await logout();
        clearCloudActorIdentity();
        clearCloudLookupCaches();
        clearFirebaseStatsSessionCache();
        setUser(null);
        setAllowedUser(null);
        setStorageMode('LOCAL');
        try {
          localStorage.setItem(MODE_PREF_KEY, 'LOCAL');
        } catch {
          // ignore
        }
        setUnauthorizedEmail(authResult.email);
        return false;
      }

      clearCloudLookupCaches();
      clearFirebaseStatsSessionCache();
      setCloudActorIdentity({
        email: authResult.allowedUser.email,
        displayName:
          authResult.allowedUser.displayName ||
          signedInUser.displayName ||
          authResult.allowedUser.email,
        role: authResult.allowedUser.role,
        isAdmin: authResult.allowedUser.role === 'admin' && authResult.allowedUser.active,
      });
      setUser(signedInUser);
      setAllowedUser(authResult.allowedUser);
      setStorageMode('CLOUD');
      try {
        localStorage.setItem(MODE_PREF_KEY, 'CLOUD');
      } catch {
        // ignore
      }
      return true;
    } catch (err) {
      console.error('Online sign-in failed:', err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (rawMsg.includes('popup-closed-by-user') || rawMsg.includes('cancelled-popup-request')) {
        setAuthError('Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.');
      } else if (rawMsg.includes('popup-blocked')) {
        setAuthError(
          'Trình duyệt đã chặn cửa sổ bật lên (pop-up). Vui lòng cho phép pop-up và bấm đăng nhập lại.'
        );
      } else {
        setAuthError(
          'Không thể đăng nhập hệ thống Online (Project Bank). Vui lòng kiểm tra kết nối mạng hoặc cấu hình Firebase.'
        );
      }
      return false;
    } finally {
      setIsSigningIn(false);
      manualSignInActiveRef.current = false;
    }
  }, []);

  const signOutToLocal = useCallback(async () => {
    setAuthError(null);
    setUnauthorizedEmail(null);
    try {
      await logout();
    } catch (err) {
      console.error('Sign out error:', err);
    }
    clearCloudActorIdentity();
    clearCloudLookupCaches();
    clearFirebaseStatsSessionCache();
    setUser(null);
    setAllowedUser(null);
    setDriveToken(null);
    setStorageMode('LOCAL');
    try {
      localStorage.setItem(MODE_PREF_KEY, 'LOCAL');
    } catch {
      // ignore
    }
  }, []);

  const connectGoogleDrive = useCallback(async (): Promise<boolean> => {
    if (!isFirebaseConfigured || !auth) {
      setShowEnvGuide(true);
      return false;
    }
    manualSignInActiveRef.current = true;
    try {
      const res = await googleDriveSignIn();
      setDriveToken(res.accessToken);
      return true;
    } catch (err) {
      console.error('Google Drive OAuth error:', err);
      return false;
    } finally {
      manualSignInActiveRef.current = false;
    }
  }, []);

  const repos = useMemo<IStorageRepositories>(
    () => (storageMode === 'CLOUD' ? cloudRepositories : localRepositories),
    [storageMode]
  );

  const isAdmin = Boolean(
    storageMode === 'CLOUD' && allowedUser?.role === 'admin' && allowedUser?.active
  );

  const value = useMemo<StorageContextValue>(
    () => ({
      storageMode,
      repos,
      user,
      allowedUser,
      isAdmin,
      workspaceName: WORKSPACE_NAME,
      isFirebaseConfigured,
      firebaseConfigSource,
      projectId: resolvedFirebaseConfig?.projectId || '',
      isSigningIn,
      authError,
      unauthorizedEmail,
      showEnvGuide,
      driveToken,
      signInOnline,
      signOutToLocal,
      connectGoogleDrive,
      dismissAuthError: () => setAuthError(null),
      dismissUnauthorizedModal: () => setUnauthorizedEmail(null),
      openEnvGuide: () => setShowEnvGuide(true),
      dismissEnvGuide: () => setShowEnvGuide(false),
    }),
    [
      storageMode,
      repos,
      user,
      allowedUser,
      isAdmin,
      isSigningIn,
      authError,
      unauthorizedEmail,
      showEnvGuide,
      driveToken,
      signInOnline,
      signOutToLocal,
      connectGoogleDrive,
    ]
  );

  return <StorageContext.Provider value={value}>{children}</StorageContext.Provider>;
}

export function useStorage(): StorageContextValue {
  const ctx = useContext(StorageContext);
  if (!ctx) {
    throw new Error('useStorage() phải được gọi bên trong <StorageProvider>.');
  }
  return ctx;
}
