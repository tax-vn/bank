import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import appletFirebaseConfig from '../../../firebase-applet-config.json';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
] as const;

export type FirebaseConfigSource = 'ENV' | 'APPLET_JSON' | 'NONE';

interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

function cleanEnv(val: unknown): string {
  const s = typeof val === 'string' ? val.trim() : '';
  if (!s || s.startsWith('MY_') || s === 'remixed-project-id') return '';
  return s;
}

const envApiKey = cleanEnv(import.meta.env.VITE_FIREBASE_API_KEY);
const envProjectId = cleanEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID);
const envAuthDomain = cleanEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN);
const envStorageBucket = cleanEnv(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET);
const envMessagingSenderId = cleanEnv(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID);
const envAppId = cleanEnv(import.meta.env.VITE_FIREBASE_APP_ID);
const envDatabaseId = cleanEnv(import.meta.env.VITE_FIREBASE_DATABASE_ID);

const hasEnvFirebase = Boolean(envApiKey && envProjectId);
const appletProjectId = cleanEnv(appletFirebaseConfig?.projectId);
const appletDatabaseId = cleanEnv(appletFirebaseConfig?.firestoreDatabaseId);
const hasAppletFirebase = Boolean(
  cleanEnv(appletFirebaseConfig?.apiKey) && appletProjectId
);

function resolveEnvDatabaseId(): string | undefined {
  if (envDatabaseId && envDatabaseId !== '(default)') {
    return envDatabaseId;
  }
  if (envProjectId === appletProjectId && appletDatabaseId) {
    return appletDatabaseId;
  }
  return undefined;
}

export const firebaseConfigSource: FirebaseConfigSource = hasEnvFirebase
  ? 'ENV'
  : hasAppletFirebase
  ? 'APPLET_JSON'
  : 'NONE';

export const isFirebaseConfigured = firebaseConfigSource !== 'NONE';

export const resolvedFirebaseConfig: ResolvedFirebaseConfig | null = hasEnvFirebase
  ? {
      apiKey: envApiKey,
      authDomain: envAuthDomain || `${envProjectId}.firebaseapp.com`,
      projectId: envProjectId,
      storageBucket: envStorageBucket || `${envProjectId}.firebasestorage.app`,
      messagingSenderId: envMessagingSenderId,
      appId: envAppId,
      firestoreDatabaseId: resolveEnvDatabaseId(),
    }
  : hasAppletFirebase
  ? {
      apiKey: appletFirebaseConfig.apiKey,
      authDomain: appletFirebaseConfig.authDomain,
      projectId: appletFirebaseConfig.projectId,
      storageBucket: appletFirebaseConfig.storageBucket,
      messagingSenderId: appletFirebaseConfig.messagingSenderId,
      appId: appletFirebaseConfig.appId,
      firestoreDatabaseId: appletDatabaseId || undefined,
    }
  : null;

const rawWorkspaceName = cleanEnv(import.meta.env.VITE_WORKSPACE_NAME);
export const WORKSPACE_NAME: string =
  !rawWorkspaceName || rawWorkspaceName === 'Kho Online Bank'
    ? 'Kho Online'
    : rawWorkspaceName;

const DEFAULT_FALLBACK_ADMIN_EMAIL = 'thongbao.khaithue@gmail.com';

export const BOOTSTRAP_ADMIN_EMAILS: string[] = (() => {
  const raw = cleanEnv(import.meta.env.VITE_ADMIN_EMAILS);
  const parsed = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
  if (parsed.length > 0) return Array.from(new Set(parsed));
  if (firebaseConfigSource === 'APPLET_JSON') {
    return [DEFAULT_FALLBACK_ADMIN_EMAIL];
  }
  return [];
})();

let appInstance: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;
let authInstance: Auth | null = null;

if (resolvedFirebaseConfig) {
  appInstance =
    getApps().length > 0 ? getApp() : initializeApp(resolvedFirebaseConfig);

  const dbId = resolvedFirebaseConfig.firestoreDatabaseId;
  try {
    // Enable automatic long-polling fallback for corporate proxies/iframes and avoid
    // multi-tab IndexedDB lease contention with Dexie in cross-origin preview frames.
    firestoreInstance = dbId
      ? initializeFirestore(
          appInstance,
          { experimentalAutoDetectLongPolling: true },
          dbId
        )
      : initializeFirestore(appInstance, {
          experimentalAutoDetectLongPolling: true,
        });
  } catch {
    firestoreInstance = dbId ? getFirestore(appInstance, dbId) : getFirestore(appInstance);
  }

  authInstance = getAuth(appInstance);
}

export const firebaseApp = appInstance;
export const firestoreDb = firestoreInstance;
export const auth = authInstance;

// Mode 2 (Online Project Bank) provider: basic email & profile only
export const onlineGoogleProvider = new GoogleAuthProvider();
onlineGoogleProvider.addScope('email');
onlineGoogleProvider.addScope('profile');
onlineGoogleProvider.setCustomParameters({ prompt: 'select_account' });

// Optional Google Drive integration provider
export const driveGoogleProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  driveGoogleProvider.addScope(scope);
}
driveGoogleProvider.setCustomParameters({ prompt: 'select_account' });

export function requireFirestore(): Firestore {
  if (!firestoreDb) {
    throw new Error(
      'Chưa cấu hình kết nối Firebase (Project Bank). Vui lòng thiết lập file .env hoặc tiếp tục dùng chế độ Lưu tại máy.'
    );
  }
  return firestoreDb;
}

export function requireAuth(): Auth {
  if (!auth) {
    throw new Error(
      'Chưa cấu hình Firebase Authentication (Project Bank). Vui lòng thiết lập file .env.'
    );
  }
  return auth;
}

// Validate connection to Firestore on startup (only when configured & browser is online)
async function testConnection() {
  if (!firestoreDb) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const probe = async () => {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
  };

  try {
    await probe();
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      // Retry once after transport auto-detection settles
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        await probe();
      } catch (retryError) {
        if (retryError instanceof Error && retryError.message.includes('the client is offline')) {
          console.error('Please check your Firebase configuration.');
        }
      }
    }
  }
}
void testConnection();
