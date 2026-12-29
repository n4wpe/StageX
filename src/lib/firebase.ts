import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';

interface FirebaseClientConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

// Optional local config loaded via glob so CI/GitHub builds succeed when
// gitignored firebase-applet-config.json is absent.
const localConfigModules =
  typeof import.meta.glob === 'function'
    ? import.meta.glob<{ default?: Partial<FirebaseClientConfig> }>(
        '../../firebase-applet-config.json',
        { eager: true },
      )
    : {};

function cleanConfigString(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.replace(/[\r\n]+/g, '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

const REQUIRED_FIREBASE_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

// Public Firebase Web SDK config for the stagex-ezreal project.
// Firebase web config values are scoped public client identifiers (not server secrets);
// data protection is enforced by Firestore Security Rules and Firebase Auth.
// Priority: VITE_FIREBASE_* env vars > local firebase-applet-config.json > this fallback.
const PUBLIC_FALLBACK_FIREBASE_CONFIG: FirebaseClientConfig = {
  apiKey: 'AIzaSyA3pw0_2OEHsZv0tMYKUB23MLf6cmfZzZo',
  authDomain: 'stagex-ezreal.firebaseapp.com',
  projectId: 'stagex-ezreal',
  storageBucket: 'stagex-ezreal.firebasestorage.app',
  messagingSenderId: '492546325880',
  appId: '1:492546325880:web:13ecde566d5c7616eddc8d',
  measurementId: 'G-0Q4SYDHPET',
};

function resolveFirebaseConfig(): { config: FirebaseClientConfig | null; missingKeys: string[] } {
  const env = (import.meta.env ?? {}) as Record<string, unknown>;
  const apiKey = cleanConfigString(env.VITE_FIREBASE_API_KEY);
  const authDomain = cleanConfigString(env.VITE_FIREBASE_AUTH_DOMAIN);
  const projectId = cleanConfigString(env.VITE_FIREBASE_PROJECT_ID);
  const appId = cleanConfigString(env.VITE_FIREBASE_APP_ID);

  if (apiKey && projectId && appId && authDomain) {
    return {
      config: {
        apiKey,
        projectId,
        appId,
        authDomain,
        firestoreDatabaseId: cleanConfigString(env.VITE_FIREBASE_FIRESTORE_DATABASE_ID) || undefined,
        storageBucket: cleanConfigString(env.VITE_FIREBASE_STORAGE_BUCKET) || undefined,
        messagingSenderId: cleanConfigString(env.VITE_FIREBASE_MESSAGING_SENDER_ID) || undefined,
        measurementId: cleanConfigString(env.VITE_FIREBASE_MEASUREMENT_ID) || undefined,
      },
      missingKeys: [],
    };
  }

  const fromFile = Object.values(localConfigModules)[0]?.default;
  const fileApiKey = cleanConfigString(fromFile?.apiKey);
  const fileAuthDomain = cleanConfigString(fromFile?.authDomain);
  const fileProjectId = cleanConfigString(fromFile?.projectId);
  const fileAppId = cleanConfigString(fromFile?.appId);

  if (fileApiKey && fileProjectId && fileAppId && fileAuthDomain) {
    return {
      config: {
        projectId: fileProjectId,
        appId: fileAppId,
        apiKey: fileApiKey,
        authDomain: fileAuthDomain,
        firestoreDatabaseId: cleanConfigString(fromFile?.firestoreDatabaseId) || undefined,
        storageBucket: cleanConfigString(fromFile?.storageBucket) || undefined,
        messagingSenderId: cleanConfigString(fromFile?.messagingSenderId) || undefined,
        measurementId: cleanConfigString(fromFile?.measurementId) || undefined,
      },
      missingKeys: [],
    };
  }

  if (
    PUBLIC_FALLBACK_FIREBASE_CONFIG.apiKey &&
    PUBLIC_FALLBACK_FIREBASE_CONFIG.authDomain &&
    PUBLIC_FALLBACK_FIREBASE_CONFIG.projectId &&
    PUBLIC_FALLBACK_FIREBASE_CONFIG.appId
  ) {
    return {
      config: PUBLIC_FALLBACK_FIREBASE_CONFIG,
      missingKeys: [],
    };
  }

  const missingKeys: string[] = [];
  if (!apiKey) missingKeys.push(REQUIRED_FIREBASE_ENV_KEYS[0]);
  if (!authDomain) missingKeys.push(REQUIRED_FIREBASE_ENV_KEYS[1]);
  if (!projectId) missingKeys.push(REQUIRED_FIREBASE_ENV_KEYS[2]);
  if (!appId) missingKeys.push(REQUIRED_FIREBASE_ENV_KEYS[3]);

  return { config: null, missingKeys };
}

const { config: resolvedConfig, missingKeys: missingFirebaseEnvKeys } = resolveFirebaseConfig();

export { missingFirebaseEnvKeys };
export const isFirebaseConfigured = resolvedConfig !== null;
export const activeFirebaseProjectId: string | null = resolvedConfig?.projectId ?? null;

const app: FirebaseApp | null = resolvedConfig
  ? getApps().length > 0
    ? getApp()
    : initializeApp(resolvedConfig)
  : null;

export const db: Firestore | null = app
  ? resolvedConfig?.firestoreDatabaseId
    ? getFirestore(app, resolvedConfig.firestoreDatabaseId)
    : getFirestore(app)
  : null;

export const auth: Auth | null = app ? getAuth(app) : null;

export const googleProvider: GoogleAuthProvider | null = app ? new GoogleAuthProvider() : null;
if (googleProvider) {
  googleProvider.setCustomParameters({ prompt: 'select_account' });
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isQuotaExceededError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error || '');
  return /resource-exhausted|quota exceeded/i.test(message);
}

export function isPermissionDeniedError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const message = error instanceof Error ? error.message : String(error || '');
  return /permission-denied|missing or insufficient permissions/i.test(`${code} ${message}`);
}

export function extractFirestoreUserMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || 'Unknown error');
  if (isQuotaExceededError(error)) {
    return 'Firestore quota exceeded. Wait for the quota to reset or upgrade your Firebase plan in the Firebase Console.';
  }
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      if (/missing or insufficient permissions|permission-denied/i.test(parsed.error)) {
        return `Permission denied on ${parsed.path || 'workspace resource'}. Confirm your account email is verified and you have access to this workspace.`;
      }
      return parsed.error;
    }
  } catch {
    // not JSON-wrapped
  }
  if (/popup-closed-by-user/i.test(raw)) {
    return 'Sign-in popup was closed before completing login.';
  }
  if (/popup-blocked/i.test(raw)) {
    return 'Sign-in popup was blocked by the browser. Allow popups for this site and try again.';
  }
  if (/network-request-failed/i.test(raw)) {
    return 'Network error while reaching Firebase. Check your connection and try again.';
  }
  return raw;
}

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (connectionTested || !db) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
