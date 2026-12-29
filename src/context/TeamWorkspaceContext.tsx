import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  activeFirebaseProjectId,
  auth,
  db,
  extractFirestoreUserMessage,
  googleProvider,
  handleFirestoreError,
  isFirebaseConfigured,
  isPermissionDeniedError,
  missingFirebaseEnvKeys,
  OperationType,
} from '../lib/firebase';
import { useStageX } from './StageXContext';
import type { StageXDatabaseSnapshot } from '../types/stagex';
import { uploadAssetToServer } from '../utils/mediaUpload';
import {
  collectSnapshotUploadUrlsForCloud,
  computeSha256Hex,
  deleteWorkspaceFileFromFirestore,
  downloadMissingWorkspaceFilesForLocal,
  extractAndRewriteInlineDataUrls,
  getBaseFileName,
  inferMimeTypeFromPath,
  listWorkspaceCloudFiles,
  mapWorkspaceFileDoc,
  MAX_CLOUD_FILE_BYTES,
  MAX_WORKSPACE_FILES_LIST,
  mergeCloudAudioConfigWithLocal,
  normalizeCloudUploadPath,
  rememberLocalFileHashes,
  sanitizeAudioConfigForCloud,
  syncLocalFilesToWorkspaceCloud,
  uploadWorkspaceFileToFirestore,
  type WorkspaceFileRecord,
  type WorkspaceFileSyncProgress,
} from '../utils/workspaceFileSync';

export type { WorkspaceFileRecord, WorkspaceFileSyncProgress };

export type WorkspaceRole = 'owner' | 'editor' | 'viewer';

export interface WorkspaceSummaryRef {
  workspaceId: string;
  userId: string;
  name: string;
  role: WorkspaceRole;
  ownerDisplayName: string;
  joinedAtMs: number | null;
  updatedAtMs: number | null;
}

export interface TeamWorkspaceDetail {
  workspaceId: string;
  name: string;
  description: string;
  ownerId: string;
  ownerDisplayName: string;
  inviteCode: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

export interface WorkspaceMemberRecord {
  uid: string;
  workspaceId: string;
  displayName: string;
  photoURL?: string;
  role: WorkspaceRole;
  lastActiveAtMs: number | null;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

export interface IncomingEmailInvite {
  workspaceId: string;
  workspaceName: string;
  ownerId: string;
  ownerDisplayName: string;
  inviteeEmail: string;
  role: 'editor' | 'viewer';
  invitedByUid: string;
  createdAtMs: number | null;
}

export interface PendingWorkspaceInviteRecord {
  workspaceId: string;
  inviteeEmail: string;
  role: 'editor' | 'viewer';
  invitedByUid: string;
  createdAtMs: number | null;
}

export interface WorkspaceCloudStateSummary {
  workspaceId: string;
  updatedByUid: string;
  updatedByName: string;
  activeScene: string;
  hudMode: 'LIVE' | 'REPLAY';
  teamCount: number;
  playerCount: number;
  fixtureCount: number;
  syncedFileCount: number;
  updatedAtMs: number | null;
  payload: Record<string, unknown>;
}

interface WorkspaceFeedback {
  kind: 'ok' | 'err' | 'info';
  text: string;
}

interface TeamWorkspaceContextValue {
  isCloudConfigured: boolean;
  missingConfigKeys: string[];
  authReady: boolean;
  user: User | null;
  isEmailVerified: boolean;
  isSigningIn: boolean;
  isBusy: boolean;
  feedback: WorkspaceFeedback | null;
  clearFeedback: () => void;
  workspaces: WorkspaceSummaryRef[];
  activeWorkspaceId: string | null;
  activeWorkspace: TeamWorkspaceDetail | null;
  activeRole: WorkspaceRole | null;
  members: WorkspaceMemberRecord[];
  activeCrewCount: number;
  pendingInvites: PendingWorkspaceInviteRecord[];
  incomingInvites: IncomingEmailInvite[];
  cloudState: WorkspaceCloudStateSummary | null;
  cloudFiles: WorkspaceFileRecord[];
  cloudFilesRulesPending: boolean;
  firebaseProjectId: string | null;
  fileSyncProgress: WorkspaceFileSyncProgress | null;
  autoSyncEnabled: boolean;
  setAutoSyncEnabled: (enabled: boolean) => void;
  lastSyncedAtMs: number | null;
  hasUnsavedLocalChanges: () => boolean;
  signInWithGoogle: () => Promise<boolean>;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  signUpWithEmail: (input: { email: string; password: string; displayName: string }) => Promise<boolean>;
  resendVerificationEmail: () => Promise<boolean>;
  resendCooldownSec: number;
  refreshEmailVerification: () => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  hasPasswordProvider: boolean;
  updateAccountDisplayName: (displayName: string) => Promise<boolean>;
  changeAccountPassword: (currentPassword: string, newPassword: string) => Promise<boolean>;
  signOutWorkspace: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  selectWorkspace: (workspaceId: string | null, options?: { saveCurrentFirst?: boolean; loadTarget?: boolean }) => Promise<void>;
  createWorkspace: (input: { name: string; description?: string }) => Promise<boolean>;
  joinWorkspaceByInviteCode: (rawCode: string) => Promise<boolean>;
  sendEmailInvite: (input: { email: string; role: 'editor' | 'viewer' }) => Promise<boolean>;
  updatePendingInviteRole: (inviteeEmail: string, role: 'editor' | 'viewer') => Promise<boolean>;
  cancelPendingInvite: (inviteeEmail: string) => Promise<boolean>;
  acceptIncomingInvite: (invite: IncomingEmailInvite) => Promise<boolean>;
  declineIncomingInvite: (invite: IncomingEmailInvite) => Promise<boolean>;
  updateWorkspaceMeta: (input: { name: string; description?: string }) => Promise<boolean>;
  rotateInviteCode: () => Promise<string | null>;
  updateMemberRole: (memberUid: string, role: 'editor' | 'viewer') => Promise<boolean>;
  transferOwnership: (targetMemberUid: string) => Promise<boolean>;
  removeMember: (memberUid: string) => Promise<boolean>;
  leaveWorkspace: (workspaceId: string) => Promise<boolean>;
  deleteWorkspace: (workspaceId: string) => Promise<boolean>;
  pushConflict: { updatedByName: string; updatedAtMs: number | null } | null;
  resolvePushConflict: (action: 'overwrite' | 'pull' | 'cancel') => Promise<boolean>;
  pushLocalStateToCloud: (options?: { force?: boolean }) => Promise<boolean>;
  pullCloudStateToLocal: (silent?: boolean) => Promise<boolean>;
  syncWorkspaceFilesOnly: (forceAll?: boolean) => Promise<boolean>;
  uploadExtraFilesToCloud: (files: FileList | File[]) => Promise<boolean>;
  deleteCloudFile: (fileId: string) => Promise<boolean>;
}

const ACTIVE_WS_STORAGE_KEY = 'stagex:activeTeamWorkspaceId';
const AUTO_SYNC_STORAGE_KEY = 'stagex:teamWorkspaceAutoSync';
const SKIP_PERSONAL_AUTO_KEY = 'stagex:skipAutoPersonalWs:';
const MAX_DOC_BYTES = 900_000;
const ACTIVE_CREW_WINDOW_MS = 10 * 60 * 1000; // 10 min
const PRESENCE_REFRESH_INTERVAL_MS = 5 * 60 * 1000; // sparse 5-min heartbeat for quota safety
const EMAIL_RE = /^[^/\s@]+@[^/\s@]+\.[^/\s@]+$/;

function toMillis(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof (ts as Timestamp)?.toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  return null;
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function safeDisplayName(user: User | null): string {
  const raw = (user?.displayName || '').trim();
  if (raw) return raw.slice(0, 80);
  const emailPrefix = (user?.email || '').split('@')[0]?.trim();
  if (emailPrefix) return emailPrefix.slice(0, 80);
  return 'Producer';
}

function generateId(prefix: string, length: number): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = prefix;
  for (let i = 0; i < length; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function generateWorkspaceId(): string {
  return generateId('ws-', 10);
}

function getPersonalWorkspaceId(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
  return `ws-my-${clean || 'room'}`;
}

function generateInviteCode(): string {
  return generateId('SX-', 10);
}

function friendlyAuthError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || 'Authentication error');
  if (/auth\/email-already-in-use/i.test(raw)) {
    return 'An account already exists for this email. Sign in instead or reset your password.';
  }
  if (/auth\/invalid-credential|auth\/wrong-password|auth\/user-not-found/i.test(raw)) {
    return 'Incorrect email or password.';
  }
  if (/auth\/invalid-email/i.test(raw)) {
    return 'Enter a valid email address.';
  }
  if (/auth\/weak-password/i.test(raw)) {
    return 'Password must be at least 6 characters.';
  }
  if (/auth\/too-many-requests/i.test(raw)) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (/auth\/account-exists-with-different-credential/i.test(raw)) {
    return 'This email is already linked to another sign-in method. Sign in with your original method.';
  }
  if (/auth\/operation-not-allowed/i.test(raw)) {
    return 'This sign-in method is not enabled in Firebase Authentication yet.';
  }
  if (/auth\/unauthorized-domain/i.test(raw)) {
    return 'This domain is not authorized for sign-in. Add 127.0.0.1 (for the desktop app) under Firebase Console → Authentication → Settings → Authorized domains.';
  }
  return extractFirestoreUserMessage(error);
}

function stripUnsafeFirestoreValues(value: unknown, depth = 0): unknown {
  if (depth > 20) return null;
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    if (value.startsWith('data:')) {
      return '';
    }
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUnsafeFirestoreValues(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUnsafeFirestoreValues(v, depth + 1);
    }
    return out;
  }
  return null;
}

function buildSafeCloudPayload(
  snapshot: StageXDatabaseSnapshot,
  workspaceId: string,
  user: User,
): Record<string, unknown> {
  const sanitizedTeams = Array.isArray(snapshot.teams)
    ? (stripUnsafeFirestoreValues(snapshot.teams.slice(0, 64)) as Record<string, unknown>[])
    : [];
  const sanitizedPlayers = Array.isArray(snapshot.players)
    ? (stripUnsafeFirestoreValues(snapshot.players.slice(0, 320)) as Record<string, unknown>[])
    : [];
  const sanitizedFixtures = Array.isArray(snapshot.fixtures)
    ? (stripUnsafeFirestoreValues(snapshot.fixtures.slice(0, 128)) as Record<string, unknown>[])
    : [];

  const activeScene = String(snapshot.activeScene || 'IN_GAME').slice(0, 64);
  const hudMode: 'LIVE' | 'REPLAY' = snapshot.hudMode === 'REPLAY' ? 'REPLAY' : 'LIVE';
  const schemaVersionRaw = Number(snapshot.version);
  const schemaVersion =
    Number.isFinite(schemaVersionRaw) && schemaVersionRaw >= 1 && schemaVersionRaw <= 100
      ? Math.trunc(schemaVersionRaw)
      : 1;

  const payload: Record<string, unknown> = {
    workspaceId,
    updatedByUid: user.uid,
    updatedByName: safeDisplayName(user),
    schemaVersion,
    activeScene,
    hudMode,
    activeFixtureId:
      typeof snapshot.activeFixtureId === 'string' && snapshot.activeFixtureId.trim()
        ? snapshot.activeFixtureId.slice(0, 128)
        : null,
    tournament: (stripUnsafeFirestoreValues(snapshot.tournament || {}) as Record<string, unknown>) || {},
    teams: sanitizedTeams,
    players: sanitizedPlayers,
    fixtures: sanitizedFixtures,
    matchConfig: (stripUnsafeFirestoreValues(snapshot.matchConfig || {}) as Record<string, unknown>) || {},
    branding: (stripUnsafeFirestoreValues(snapshot.branding || {}) as Record<string, unknown>) || {},
    overlayFlags: (stripUnsafeFirestoreValues(snapshot.overlayFlags || {}) as Record<string, unknown>) || {},
  };

  if (snapshot.sceneSettings && typeof snapshot.sceneSettings === 'object') {
    payload.sceneSettings = stripUnsafeFirestoreValues(snapshot.sceneSettings) as Record<string, unknown>;
  }
  if (snapshot.fixturesScene && typeof snapshot.fixturesScene === 'object') {
    payload.fixturesScene = stripUnsafeFirestoreValues(snapshot.fixturesScene) as Record<string, unknown>;
  }
  const safeAudio = sanitizeAudioConfigForCloud(snapshot.audioConfig);
  if (safeAudio) {
    payload.audioConfig = stripUnsafeFirestoreValues(safeAudio) as Record<string, unknown>;
  }

  return payload;
}

function computeLocalSnapshotSignature(snapshot: StageXDatabaseSnapshot): string {
  try {
    return JSON.stringify({
      activeScene: snapshot.activeScene || 'IN_GAME',
      hudMode: snapshot.hudMode || 'LIVE',
      activeFixtureId: snapshot.activeFixtureId ?? null,
      tournament: stripUnsafeFirestoreValues(snapshot.tournament || {}),
      teams: stripUnsafeFirestoreValues((snapshot.teams || []).slice(0, 64)),
      players: stripUnsafeFirestoreValues((snapshot.players || []).slice(0, 320)),
      fixtures: stripUnsafeFirestoreValues((snapshot.fixtures || []).slice(0, 128)),
      matchConfig: stripUnsafeFirestoreValues(snapshot.matchConfig || {}),
      branding: stripUnsafeFirestoreValues(snapshot.branding || {}),
      overlayFlags: stripUnsafeFirestoreValues(snapshot.overlayFlags || {}),
      sceneSettings: stripUnsafeFirestoreValues(snapshot.sceneSettings || {}),
      fixturesScene: stripUnsafeFirestoreValues(snapshot.fixturesScene || {}),
      audioConfig: stripUnsafeFirestoreValues(sanitizeAudioConfigForCloud(snapshot.audioConfig) || {}),
    });
  } catch {
    return '';
  }
}

function estimateByteSize(obj: Record<string, unknown>): number {
  try {
    return new TextEncoder().encode(JSON.stringify(obj)).length;
  } catch {
    return 0;
  }
}

const TeamWorkspaceContext = createContext<TeamWorkspaceContextValue | null>(null);

export function TeamWorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { exportTournamentDbJson, importTournamentDbJson, socketUrl } = useStageX();

  const isBroadcastOnlyWindow = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('obs') === 'true' || params.get('overlay') === 'true';
  }, []);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState<WorkspaceFeedback | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummaryRef[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem(ACTIVE_WS_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [activeWorkspace, setActiveWorkspace] = useState<TeamWorkspaceDetail | null>(null);
  const [members, setMembers] = useState<WorkspaceMemberRecord[]>([]);
  const [pendingInvites, setPendingInvites] = useState<PendingWorkspaceInviteRecord[]>([]);
  const [incomingInvites, setIncomingInvites] = useState<IncomingEmailInvite[]>([]);
  const [cloudState, setCloudState] = useState<WorkspaceCloudStateSummary | null>(null);
  const [cloudFiles, setCloudFiles] = useState<WorkspaceFileRecord[]>([]);
  const [cloudFilesRulesPending, setCloudFilesRulesPending] = useState(false);
  const [fileSyncProgress, setFileSyncProgress] = useState<WorkspaceFileSyncProgress | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(AUTO_SYNC_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(null);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);
  const [pushConflict, setPushConflict] = useState<{ updatedByName: string; updatedAtMs: number | null } | null>(null);

  const lastAppliedStateMsRef = useRef<number>(0);
  const lastSyncedLocalSigRef = useRef<string | null>(null);
  const autoCreatingPersonalRef = useRef<boolean>(false);
  const cloudFilesRef = useRef<WorkspaceFileRecord[]>([]);
  cloudFilesRef.current = cloudFiles;

  useEffect(() => {
    if (resendCooldownSec <= 0) return undefined;
    const id = window.setInterval(() => {
      setResendCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldownSec]);

  useEffect(() => {
    setPushConflict(null);
  }, [activeWorkspaceId]);

  const clearFeedback = useCallback(() => setFeedback(null), []);

  const markLocalSnapshotSynced = useCallback(() => {
    lastSyncedLocalSigRef.current = computeLocalSnapshotSignature(exportTournamentDbJson());
  }, [exportTournamentDbJson]);

  const hasUnsavedLocalChanges = useCallback((): boolean => {
    if (!activeWorkspaceId) return false;
    if (lastSyncedLocalSigRef.current === null) return false;
    const currentSig = computeLocalSnapshotSignature(exportTournamentDbJson());
    return Boolean(currentSig) && currentSig !== lastSyncedLocalSigRef.current;
  }, [activeWorkspaceId, exportTournamentDbJson]);

  const setAutoSyncEnabled = useCallback((enabled: boolean) => {
    setAutoSyncEnabledState(enabled);
    try {
      window.localStorage.setItem(AUTO_SYNC_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistActiveWorkspaceId = useCallback((id: string | null) => {
    setActiveWorkspaceId(id);
    try {
      if (id) window.localStorage.setItem(ACTIVE_WS_STORAGE_KEY, id);
      else window.localStorage.removeItem(ACTIVE_WS_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const updatePresenceTimestamp = useCallback(
    async (workspaceId: string, uid: string, active: boolean) => {
      if (!db) return;
      const path = `workspaces/${workspaceId}/members/${uid}`;
      try {
        await updateDoc(doc(db, 'workspaces', workspaceId, 'members', uid), {
          lastActiveAt: active ? serverTimestamp() : null,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        // Presence is best-effort; never interrupt user workflow
        const msg = err instanceof Error ? err.message : String(err);
        if (!/not-found|no document to update/i.test(msg)) {
          console.warn('Workspace presence update skipped:', path, msg);
        }
      }
    },
    [],
  );

  // Auth listener (never runs in OBS / Overlay windows or when unconfigured)
  useEffect(() => {
    if (isBroadcastOnlyWindow || !isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return undefined;
    }
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setIsEmailVerified(Boolean(nextUser?.emailVerified));
      setAuthReady(true);
      if (!nextUser) {
        setWorkspaces([]);
        setActiveWorkspace(null);
        setMembers([]);
        setPendingInvites([]);
        setIncomingInvites([]);
        setCloudState(null);
        setCloudFiles([]);
        setFileSyncProgress(null);
        lastSyncedLocalSigRef.current = null;
        autoCreatingPersonalRef.current = false;
      }
    });
    return unsubscribe;
  }, [isBroadcastOnlyWindow]);

  // Real-time email verification detection: poll every 4s and check immediately
  // when the user returns to the window/tab, refreshing the ID token right away so
  // Firestore rules immediately see email_verified == true.
  useEffect(() => {
    if (isBroadcastOnlyWindow || !isFirebaseConfigured || !auth || !user || isEmailVerified) {
      return undefined;
    }
    let cancelled = false;
    let checking = false;

    const checkVerified = async () => {
      if (cancelled || checking || !auth?.currentUser) return;
      checking = true;
      try {
        await auth.currentUser.reload();
        if (cancelled || !auth?.currentUser) return;
        if (auth.currentUser.emailVerified) {
          await auth.currentUser.getIdToken(true);
          if (cancelled || !auth?.currentUser) return;
          setIsEmailVerified(true);
          setUser(auth.currentUser);
          setFeedback({ kind: 'ok', text: 'Email verified! Loading your workspace...' });
        }
      } catch {
        // Ignore transient offline/network errors while polling verification status.
      } finally {
        checking = false;
      }
    };

    const intervalId = window.setInterval(() => {
      void checkVerified();
    }, 4000);

    const handleFocus = () => {
      void checkVerified();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkVerified();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isBroadcastOnlyWindow, user, isEmailVerified]);

  const loadIncomingInvites = useCallback(async (currentUser: User) => {
    if (!db || !currentUser.emailVerified || !currentUser.email) {
      setIncomingInvites([]);
      return;
    }
    const emailKey = normalizeEmail(currentUser.email);
    const path = `emailInvites/${emailKey}/invites`;
    try {
      const snap = await getDocs(query(collection(db, 'emailInvites', emailKey, 'invites'), limit(25)));
      const list: IncomingEmailInvite[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            workspaceId: d.workspaceId || docSnap.id,
            workspaceName: d.workspaceName || docSnap.id,
            ownerId: d.ownerId || '',
            ownerDisplayName: d.ownerDisplayName || 'Owner',
            inviteeEmail: d.inviteeEmail || emailKey,
            role: (d.role === 'viewer' ? 'viewer' : 'editor') as 'editor' | 'viewer',
            invitedByUid: d.invitedByUid || '',
            createdAtMs: toMillis(d.createdAt),
          };
        })
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      setIncomingInvites(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  }, []);

  const loadWorkspaceDetails = useCallback(
    async (
      workspaceId: string,
      currentUser: User,
      options?: { markPresence?: boolean },
    ): Promise<WorkspaceCloudStateSummary | null> => {
      if (!db || !currentUser.emailVerified) return null;
      const wsPath = `workspaces/${workspaceId}`;
      let wsOwnerId = '';
      try {
        const wsSnap = await getDoc(doc(db, 'workspaces', workspaceId));
        if (!wsSnap.exists()) {
          try {
            await deleteDoc(doc(db, 'users', currentUser.uid, 'workspaces', workspaceId));
          } catch {
            // ignore cleanup errors
          }
          setWorkspaces((prev) => prev.filter((item) => item.workspaceId !== workspaceId));
          if (activeWorkspaceId === workspaceId) {
            persistActiveWorkspaceId(null);
          }
          setActiveWorkspace(null);
          setMembers([]);
          setPendingInvites([]);
          setCloudState(null);
          setCloudFiles([]);
          setFeedback({ kind: 'info', text: 'That room no longer exists and was removed from your list.' });
          return null;
        }
        const d = wsSnap.data();
        wsOwnerId = d.ownerId;
        setActiveWorkspace({
          workspaceId: d.workspaceId,
          name: d.name || workspaceId,
          description: typeof d.description === 'string' ? d.description : '',
          ownerId: d.ownerId,
          ownerDisplayName: d.ownerDisplayName || 'Owner',
          inviteCode: d.inviteCode || '',
          createdAtMs: toMillis(d.createdAt),
          updatedAtMs: toMillis(d.updatedAt),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/permission-denied|insufficient permissions/i.test(msg)) {
          try {
            await deleteDoc(doc(db, 'users', currentUser.uid, 'workspaces', workspaceId));
          } catch {
            // ignore cleanup errors
          }
          setWorkspaces((prev) => prev.filter((item) => item.workspaceId !== workspaceId));
          persistActiveWorkspaceId(null);
          setActiveWorkspace(null);
          setMembers([]);
          setPendingInvites([]);
          setCloudState(null);
          setCloudFiles([]);
          setFeedback({
            kind: 'err',
            text: 'You no longer have access to this room. It has been removed from your list.',
          });
          return null;
        }
        handleFirestoreError(err, OperationType.GET, wsPath);
      }

      if (options?.markPresence) {
        void updatePresenceTimestamp(workspaceId, currentUser.uid, true);
      }

      // Load members (bounded)
      const membersPath = `workspaces/${workspaceId}/members`;
      try {
        const memSnap = await getDocs(query(collection(db, 'workspaces', workspaceId, 'members'), limit(50)));
        const nextMembers: WorkspaceMemberRecord[] = memSnap.docs.map((docSnap) => {
          const m = docSnap.data();
          return {
            uid: m.uid || docSnap.id,
            workspaceId: m.workspaceId || workspaceId,
            displayName: m.displayName || 'Member',
            photoURL: typeof m.photoURL === 'string' ? m.photoURL : undefined,
            role: m.role === 'owner' || m.role === 'viewer' ? m.role : 'editor',
            lastActiveAtMs:
              m.uid === currentUser.uid && options?.markPresence
                ? Date.now()
                : toMillis(m.lastActiveAt),
            createdAtMs: toMillis(m.createdAt),
            updatedAtMs: toMillis(m.updatedAt),
          };
        });
        nextMembers.sort((a, b) => {
          const rank = (r: WorkspaceRole) => (r === 'owner' ? 0 : r === 'editor' ? 1 : 2);
          return rank(a.role) - rank(b.role) || a.displayName.localeCompare(b.displayName);
        });
        setMembers(nextMembers);

        const myMember = nextMembers.find((m) => m.uid === currentUser.uid);
        if (myMember) {
          setWorkspaces((prev) =>
            prev.map((item) =>
              item.workspaceId === workspaceId ? { ...item, role: myMember.role } : item,
            ),
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, membersPath);
      }

      // Load owner's pending email invites
      if (wsOwnerId === currentUser.uid) {
        const pendingPath = `workspaces/${workspaceId}/pendingInvites`;
        try {
          const pSnap = await getDocs(
            query(collection(db, 'workspaces', workspaceId, 'pendingInvites'), limit(50)),
          );
          const list: PendingWorkspaceInviteRecord[] = pSnap.docs
            .map((docSnap) => {
              const p = docSnap.data();
              return {
                workspaceId: p.workspaceId || workspaceId,
                inviteeEmail: p.inviteeEmail || docSnap.id,
                role: (p.role === 'viewer' ? 'viewer' : 'editor') as 'editor' | 'viewer',
                invitedByUid: p.invitedByUid || '',
                createdAtMs: toMillis(p.createdAt),
              };
            })
            .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
          setPendingInvites(list);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, pendingPath);
        }
      } else {
        setPendingInvites([]);
      }

      // Load workspace cloud files manifest (lightweight metadata only)
      let loadedFilesCount = 0;
      try {
        const filesList = await listWorkspaceCloudFiles(db, workspaceId, {
          suppressPermissionLog: true,
        });
        loadedFilesCount = filesList.length;
        setCloudFilesRulesPending(false);
        setCloudFiles(filesList);
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          setCloudFilesRulesPending(true);
        }
        setCloudFiles([]);
      }

      // Load cloud state summary
      const statePath = `workspaces/${workspaceId}/state/current`;
      try {
        const stateSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'state', 'current'));
        if (stateSnap.exists()) {
          const s = stateSnap.data();
          const summary: WorkspaceCloudStateSummary = {
            workspaceId,
            updatedByUid: s.updatedByUid || '',
            updatedByName: s.updatedByName || 'Teammate',
            activeScene: s.activeScene || 'IN_GAME',
            hudMode: s.hudMode === 'REPLAY' ? 'REPLAY' : 'LIVE',
            teamCount: Array.isArray(s.teams) ? s.teams.length : 0,
            playerCount: Array.isArray(s.players) ? s.players.length : 0,
            fixtureCount: Array.isArray(s.fixtures) ? s.fixtures.length : 0,
            syncedFileCount:
              typeof s.syncedFileCount === 'number' && Number.isFinite(s.syncedFileCount)
                ? s.syncedFileCount
                : loadedFilesCount,
            updatedAtMs: toMillis(s.updatedAt),
            payload: s,
          };
          setCloudState(summary);
          lastAppliedStateMsRef.current = summary.updatedAtMs || 0;
          return summary;
        }
        setCloudState(null);
        lastAppliedStateMsRef.current = 0;
        return null;
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, statePath);
      }
    },
    [activeWorkspaceId, persistActiveWorkspaceId, updatePresenceTimestamp],
  );

  const ensurePersonalWorkspace = useCallback(async (currentUser: User): Promise<string | null> => {
    if (!db || !currentUser.emailVerified) return null;
    if (autoCreatingPersonalRef.current) return null;
    try {
      if (window.localStorage.getItem(`${SKIP_PERSONAL_AUTO_KEY}${currentUser.uid}`) === '1') {
        return null;
      }
    } catch {
      // ignore storage errors
    }

    autoCreatingPersonalRef.current = true;
    const workspaceId = getPersonalWorkspaceId(currentUser.uid);
    const displayName = safeDisplayName(currentUser);
    const roomName = `${displayName}'s Room`.slice(0, 80);

    try {
      const existingSnap = await getDoc(doc(db, 'workspaces', workspaceId));
      if (existingSnap.exists()) {
        return workspaceId;
      }
    } catch {
      // Not created or inaccessible; proceed to create deterministically
    }

    const inviteCode = generateInviteCode();
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'workspaces', workspaceId), {
        workspaceId,
        name: roomName,
        description: 'Your personal broadcast room. Invite teammates by email or code.',
        ownerId: currentUser.uid,
        ownerDisplayName: displayName,
        inviteCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const memberData: Record<string, unknown> = {
        uid: currentUser.uid,
        workspaceId,
        displayName,
        role: 'owner',
        lastActiveAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (currentUser.photoURL && currentUser.photoURL.length <= 500) {
        memberData.photoURL = currentUser.photoURL;
      }
      batch.set(doc(db, 'workspaces', workspaceId, 'members', currentUser.uid), memberData);

      batch.set(doc(db, 'workspaceInvites', inviteCode), {
        inviteCode,
        workspaceId,
        ownerId: currentUser.uid,
        workspaceName: roomName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', currentUser.uid, 'workspaces', workspaceId), {
        workspaceId,
        userId: currentUser.uid,
        name: roomName,
        role: 'owner',
        ownerDisplayName: displayName,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      return workspaceId;
    } catch (err) {
      console.warn('Could not auto-create personal room:', err);
      return null;
    } finally {
      autoCreatingPersonalRef.current = false;
    }
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    if (!auth || !db) return;
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified || isBroadcastOnlyWindow) return;

    const path = `users/${currentUser.uid}/workspaces`;
    try {
      const snap = await getDocs(query(collection(db, 'users', currentUser.uid, 'workspaces'), limit(25)));
      let next: WorkspaceSummaryRef[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            workspaceId: d.workspaceId || docSnap.id,
            userId: d.userId || currentUser.uid,
            name: d.name || docSnap.id,
            role: (d.role === 'owner' || d.role === 'viewer' ? d.role : 'editor') as WorkspaceRole,
            ownerDisplayName: d.ownerDisplayName || 'Owner',
            joinedAtMs: toMillis(d.joinedAt),
            updatedAtMs: toMillis(d.updatedAt),
          };
        })
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));

      // Auto-provision a personal room on first login
      if (next.length === 0) {
        const createdId = await ensurePersonalWorkspace(currentUser);
        if (createdId) {
          const resnap = await getDocs(query(collection(db, 'users', currentUser.uid, 'workspaces'), limit(25)));
          next = resnap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              workspaceId: d.workspaceId || docSnap.id,
              userId: d.userId || currentUser.uid,
              name: d.name || docSnap.id,
              role: (d.role === 'owner' || d.role === 'viewer' ? d.role : 'editor') as WorkspaceRole,
              ownerDisplayName: d.ownerDisplayName || 'Owner',
              joinedAtMs: toMillis(d.joinedAt),
              updatedAtMs: toMillis(d.updatedAt),
            };
          });
        }
      }

      setWorkspaces(next);
      await loadIncomingInvites(currentUser);

      const targetId =
        activeWorkspaceId && next.some((w) => w.workspaceId === activeWorkspaceId)
          ? activeWorkspaceId
          : next[0]?.workspaceId || null;

      if (targetId) {
        persistActiveWorkspaceId(targetId);
        await loadWorkspaceDetails(targetId, currentUser, { markPresence: true });
        if (lastSyncedLocalSigRef.current === null) {
          markLocalSnapshotSynced();
        }
      } else {
        persistActiveWorkspaceId(null);
        setActiveWorkspace(null);
        setMembers([]);
        setPendingInvites([]);
        setCloudState(null);
        setCloudFiles([]);
      }
    } catch (err) {
      setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
      handleFirestoreError(err, OperationType.LIST, path);
    }
  }, [
    activeWorkspaceId,
    ensurePersonalWorkspace,
    isBroadcastOnlyWindow,
    loadIncomingInvites,
    loadWorkspaceDetails,
    markLocalSnapshotSynced,
    persistActiveWorkspaceId,
  ]);

  // Initial load after verified sign-in
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified || isBroadcastOnlyWindow) return;
    void refreshWorkspaces().catch(() => {
      // surfaced via feedback state
    });
  }, [authReady, isBroadcastOnlyWindow, isEmailVerified, user]);

  // Sparse presence heartbeat (every 5 min while tab visible)
  useEffect(() => {
    if (isBroadcastOnlyWindow || !authReady || !user || !isEmailVerified || !activeWorkspaceId) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void updatePresenceTimestamp(activeWorkspaceId, user.uid, true);
      }
    }, PRESENCE_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [activeWorkspaceId, authReady, isBroadcastOnlyWindow, isEmailVerified, updatePresenceTimestamp, user]);

  const applyCloudPayloadToLocal = useCallback(
    async (
      payload: Record<string, unknown>,
      silent = false,
      targetWorkspaceId?: string,
    ): Promise<boolean> => {
      try {
        const localBase = exportTournamentDbJson();
        const mergedAudio = mergeCloudAudioConfigWithLocal(
          payload.audioConfig as Record<string, unknown> | undefined,
          localBase.audioConfig,
        );
        const merged: StageXDatabaseSnapshot = {
          ...localBase,
          version: typeof payload.schemaVersion === 'number' ? payload.schemaVersion : localBase.version,
          activeScene: (typeof payload.activeScene === 'string'
            ? payload.activeScene
            : localBase.activeScene) as StageXDatabaseSnapshot['activeScene'],
          hudMode:
            payload.hudMode === 'REPLAY' || payload.hudMode === 'LIVE'
              ? payload.hudMode
              : localBase.hudMode,
          activeFixtureId:
            typeof payload.activeFixtureId === 'string' || payload.activeFixtureId === null
              ? payload.activeFixtureId
              : localBase.activeFixtureId,
          tournament:
            (payload.tournament as StageXDatabaseSnapshot['tournament']) || localBase.tournament,
          teams: Array.isArray(payload.teams)
            ? (payload.teams as StageXDatabaseSnapshot['teams'])
            : localBase.teams,
          players: Array.isArray(payload.players)
            ? (payload.players as StageXDatabaseSnapshot['players'])
            : localBase.players,
          fixtures: Array.isArray(payload.fixtures)
            ? (payload.fixtures as StageXDatabaseSnapshot['fixtures'])
            : localBase.fixtures,
          matchConfig:
            (payload.matchConfig as StageXDatabaseSnapshot['matchConfig']) || localBase.matchConfig,
          branding: {
            ...localBase.branding,
            ...((payload.branding as Partial<StageXDatabaseSnapshot['branding']>) || {}),
          },
          overlayFlags:
            (payload.overlayFlags as StageXDatabaseSnapshot['overlayFlags']) || localBase.overlayFlags,
          sceneSettings:
            (payload.sceneSettings as StageXDatabaseSnapshot['sceneSettings']) || localBase.sceneSettings,
          fixturesScene:
            (payload.fixturesScene as StageXDatabaseSnapshot['fixturesScene']) || localBase.fixturesScene,
          audioConfig: mergedAudio,
        };

        const wsId =
          targetWorkspaceId ||
          (typeof payload.workspaceId === 'string' ? payload.workspaceId : activeWorkspaceId);

        let downloadedCount = 0;
        let cachedCount = 0;
        let failedCount = 0;
        let downloadedHashes: Record<string, string> = {};

        if (db && wsId && !cloudFilesRulesPending) {
          const referencedPaths = collectSnapshotUploadUrlsForCloud(merged);
          const latestFiles = await listWorkspaceCloudFiles(db, wsId, {
            suppressPermissionLog: true,
          }).catch((err) => {
            if (isPermissionDeniedError(err)) {
              setCloudFilesRulesPending(true);
              return [] as WorkspaceFileRecord[];
            }
            return cloudFilesRef.current;
          });
          if (latestFiles.length > 0) {
            setCloudFiles(latestFiles);
            const downloadReport = await downloadMissingWorkspaceFilesForLocal(db, {
              workspaceId: wsId,
              referencedPaths: referencedPaths.length > 0 ? referencedPaths : undefined,
              cloudFiles: latestFiles,
              localOrigin: socketUrl,
              onProgress: (p) => setFileSyncProgress(p),
            });
            setFileSyncProgress(null);
            downloadedCount = downloadReport.downloaded;
            cachedCount = downloadReport.cached;
            failedCount = downloadReport.failed.length;
            downloadedHashes = downloadReport.downloadedHashes;
            if (Object.keys(downloadReport.bundledFiles).length > 0) {
              merged.bundledFiles = downloadReport.bundledFiles;
            }
          }
        }

        const importResult = await importTournamentDbJson(JSON.stringify(merged));
        if (Object.keys(downloadedHashes).length > 0) {
          rememberLocalFileHashes(downloadedHashes);
        }
        const { bundledFiles: _strippedBundles, ...cleanMerged } = merged;
        void _strippedBundles;
        lastSyncedLocalSigRef.current = computeLocalSnapshotSignature(cleanMerged);
        setLastSyncedAtMs(Date.now());
        if (!silent) {
          const filesParts: string[] = [];
          if (downloadedCount > 0) {
            const restored = importResult.restoredFilesCount || downloadedCount;
            filesParts.push(`${restored} file${restored === 1 ? '' : 's'} downloaded`);
          } else if (cachedCount > 0) {
            filesParts.push(`${cachedCount} file${cachedCount === 1 ? '' : 's'} already up to date`);
          }
          if (failedCount > 0) {
            filesParts.push(`${failedCount} failed`);
          }
          const filesSuffix = filesParts.length > 0 ? ` · ${filesParts.join(', ')}` : '';
          setFeedback({
            kind: 'ok',
            text: `Pulled cloud state (${merged.teams.length} teams · ${merged.players.length} players · ${merged.fixtures.length} fixtures${filesSuffix}).`,
          });
        }
        return true;
      } catch (err) {
        setFileSyncProgress(null);
        setFeedback({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Failed to apply cloud state locally.',
        });
        return false;
      }
    },
    [activeWorkspaceId, cloudFilesRulesPending, exportTournamentDbJson, importTournamentDbJson, socketUrl],
  );

  // Optional live auto-sync listener (gated on verified auth, active room, and toggle)
  useEffect(() => {
    if (
      isBroadcastOnlyWindow ||
      !db ||
      !authReady ||
      !user ||
      !isEmailVerified ||
      !activeWorkspaceId ||
      !autoSyncEnabled
    ) {
      return undefined;
    }
    const statePath = `workspaces/${activeWorkspaceId}/state/current`;
    const ref = doc(db, 'workspaces', activeWorkspaceId, 'state', 'current');
    const unsubscribe = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          setCloudState(null);
          return;
        }
        const s = snap.data();
        const updatedAtMs = toMillis(s.updatedAt);
        const summary: WorkspaceCloudStateSummary = {
          workspaceId: activeWorkspaceId,
          updatedByUid: s.updatedByUid || '',
          updatedByName: s.updatedByName || 'Teammate',
          activeScene: s.activeScene || 'IN_GAME',
          hudMode: s.hudMode === 'REPLAY' ? 'REPLAY' : 'LIVE',
          teamCount: Array.isArray(s.teams) ? s.teams.length : 0,
          playerCount: Array.isArray(s.players) ? s.players.length : 0,
          fixtureCount: Array.isArray(s.fixtures) ? s.fixtures.length : 0,
          syncedFileCount:
            typeof s.syncedFileCount === 'number' && Number.isFinite(s.syncedFileCount)
              ? s.syncedFileCount
              : cloudFilesRef.current.length,
          updatedAtMs,
          payload: s,
        };
        setCloudState(summary);

        if (
          updatedAtMs &&
          updatedAtMs > lastAppliedStateMsRef.current &&
          s.updatedByUid &&
          s.updatedByUid !== user.uid
        ) {
          lastAppliedStateMsRef.current = updatedAtMs;
          void applyCloudPayloadToLocal(s, true).then((ok) => {
            if (ok) {
              setFeedback({
                kind: 'info',
                text: `Synced latest updates from ${summary.updatedByName}.`,
              });
            }
          });
        }
      },
      (err) => {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.GET, statePath);
        } catch {
          // logged
        }
      },
    );
    return unsubscribe;
  }, [
    activeWorkspaceId,
    applyCloudPayloadToLocal,
    authReady,
    autoSyncEnabled,
    isBroadcastOnlyWindow,
    isEmailVerified,
    user,
  ]);

  // Real-time incoming email invites listener (powers sidebar badge & instant inbox updates)
  useEffect(() => {
    if (isBroadcastOnlyWindow || !db || !authReady || !user || !isEmailVerified || !user.email) {
      if (!user || !isEmailVerified) setIncomingInvites([]);
      return undefined;
    }
    const emailKey = normalizeEmail(user.email);
    const path = `emailInvites/${emailKey}/invites`;
    const unsubscribe = onSnapshot(
      query(collection(db, 'emailInvites', emailKey, 'invites'), limit(25)),
      (snap) => {
        const list: IncomingEmailInvite[] = snap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              workspaceId: d.workspaceId || docSnap.id,
              workspaceName: d.workspaceName || docSnap.id,
              ownerId: d.ownerId || '',
              ownerDisplayName: d.ownerDisplayName || 'Owner',
              inviteeEmail: d.inviteeEmail || emailKey,
              role: (d.role === 'viewer' ? 'viewer' : 'editor') as 'editor' | 'viewer',
              invitedByUid: d.invitedByUid || '',
              createdAtMs: toMillis(d.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        setIncomingInvites(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, path);
        } catch {
          // logged
        }
      },
    );
    return unsubscribe;
  }, [authReady, isBroadcastOnlyWindow, isEmailVerified, user]);

  // Real-time active room members & presence listener
  useEffect(() => {
    if (isBroadcastOnlyWindow || !db || !authReady || !user || !isEmailVerified || !activeWorkspaceId) {
      return undefined;
    }
    const membersPath = `workspaces/${activeWorkspaceId}/members`;
    const unsubscribe = onSnapshot(
      query(collection(db, 'workspaces', activeWorkspaceId, 'members'), limit(50)),
      (memSnap) => {
        const nextMembers: WorkspaceMemberRecord[] = memSnap.docs.map((docSnap) => {
          const m = docSnap.data();
          return {
            uid: m.uid || docSnap.id,
            workspaceId: m.workspaceId || activeWorkspaceId,
            displayName: m.displayName || 'Member',
            photoURL: typeof m.photoURL === 'string' ? m.photoURL : undefined,
            role: m.role === 'owner' || m.role === 'viewer' ? m.role : 'editor',
            lastActiveAtMs: toMillis(m.lastActiveAt),
            createdAtMs: toMillis(m.createdAt),
            updatedAtMs: toMillis(m.updatedAt),
          };
        });
        nextMembers.sort((a, b) => {
          const rank = (r: WorkspaceRole) => (r === 'owner' ? 0 : r === 'editor' ? 1 : 2);
          return rank(a.role) - rank(b.role) || a.displayName.localeCompare(b.displayName);
        });
        setMembers(nextMembers);

        const myMember = nextMembers.find((m) => m.uid === user.uid);
        if (myMember) {
          setWorkspaces((prev) =>
            prev.map((item) =>
              item.workspaceId === activeWorkspaceId ? { ...item, role: myMember.role } : item,
            ),
          );
          if (myMember.role === 'owner') {
            setActiveWorkspace((prev) =>
              prev && prev.workspaceId === activeWorkspaceId && prev.ownerId !== user.uid
                ? { ...prev, ownerId: user.uid, ownerDisplayName: myMember.displayName }
                : prev,
            );
          }
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, membersPath);
        } catch {
          // logged
        }
      },
    );
    return unsubscribe;
  }, [activeWorkspaceId, authReady, isBroadcastOnlyWindow, isEmailVerified, user]);

  // Real-time owner pending email invites listener
  useEffect(() => {
    if (
      isBroadcastOnlyWindow ||
      !db ||
      !authReady ||
      !user ||
      !isEmailVerified ||
      !activeWorkspaceId ||
      activeWorkspace?.ownerId !== user.uid
    ) {
      return undefined;
    }
    const pendingPath = `workspaces/${activeWorkspaceId}/pendingInvites`;
    const unsubscribe = onSnapshot(
      query(collection(db, 'workspaces', activeWorkspaceId, 'pendingInvites'), limit(50)),
      (pSnap) => {
        const list: PendingWorkspaceInviteRecord[] = pSnap.docs
          .map((docSnap) => {
            const p = docSnap.data();
            return {
              workspaceId: p.workspaceId || activeWorkspaceId,
              inviteeEmail: p.inviteeEmail || docSnap.id,
              role: (p.role === 'viewer' ? 'viewer' : 'editor') as 'editor' | 'viewer',
              invitedByUid: p.invitedByUid || '',
              createdAtMs: toMillis(p.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        setPendingInvites(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, pendingPath);
        } catch {
          // logged
        }
      },
    );
    return unsubscribe;
  }, [activeWorkspace?.ownerId, activeWorkspaceId, authReady, isBroadcastOnlyWindow, isEmailVerified, user]);

  // Real-time workspace cloud files manifest listener (metadata only, never chunks)
  useEffect(() => {
    if (
      isBroadcastOnlyWindow ||
      !db ||
      !authReady ||
      !user ||
      !isEmailVerified ||
      !activeWorkspaceId ||
      activeWorkspace?.workspaceId !== activeWorkspaceId ||
      cloudFilesRulesPending
    ) {
      return undefined;
    }
    const filesPath = `workspaces/${activeWorkspaceId}/files`;
    const unsubscribe = onSnapshot(
      query(collection(db, 'workspaces', activeWorkspaceId, 'files'), limit(MAX_WORKSPACE_FILES_LIST)),
      (snap) => {
        setCloudFilesRulesPending(false);
        const list = snap.docs
          .map((docSnap) => mapWorkspaceFileDoc(activeWorkspaceId, docSnap.id, docSnap.data()))
          .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0) || a.fileName.localeCompare(b.fileName));
        setCloudFiles(list);
      },
      (err) => {
        if (isPermissionDeniedError(err)) {
          setCloudFilesRulesPending(true);
          setCloudFiles([]);
          return;
        }
        try {
          handleFirestoreError(err, OperationType.LIST, filesPath);
        } catch {
          // logged
        }
      },
    );
    return unsubscribe;
  }, [
    activeWorkspace?.workspaceId,
    activeWorkspaceId,
    authReady,
    cloudFilesRulesPending,
    isBroadcastOnlyWindow,
    isEmailVerified,
    user,
  ]);

  const activeRole = useMemo<WorkspaceRole | null>(() => {
    if (!user || !activeWorkspace) return null;
    if (activeWorkspace.ownerId === user.uid) return 'owner';
    const member = members.find((m) => m.uid === user.uid);
    return member?.role || workspaces.find((w) => w.workspaceId === activeWorkspace.workspaceId)?.role || null;
  }, [activeWorkspace, members, user, workspaces]);

  const hasPasswordProvider = useMemo(
    () => Boolean(user?.providerData?.some((p) => p.providerId === 'password')),
    [user],
  );

  const activeCrewCount = useMemo(() => {
    const cutoff = Date.now() - ACTIVE_CREW_WINDOW_MS;
    return members.filter((m) => m.lastActiveAtMs && m.lastActiveAtMs >= cutoff).length;
  }, [members]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    if (!auth || !googleProvider) {
      setFeedback({
        kind: 'info',
        text: 'Cloud Sync is not configured in this build. Local production works normally without login.',
      });
      return false;
    }
    if (isSigningIn) return false;
    setIsSigningIn(true);
    setFeedback(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setFeedback({ kind: 'ok', text: 'Signed in to Cloud Sync.' });
      return true;
    } catch (err) {
      setFeedback({ kind: 'err', text: friendlyAuthError(err) });
      return false;
    } finally {
      setIsSigningIn(false);
    }
  }, [isSigningIn]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      if (!auth) return false;
      const trimmedEmail = normalizeEmail(email);
      if (!EMAIL_RE.test(trimmedEmail) || !password) {
        setFeedback({ kind: 'err', text: 'Enter a valid email and password.' });
        return false;
      }
      if (isSigningIn) return false;
      setIsSigningIn(true);
      setFeedback(null);
      try {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        setIsEmailVerified(Boolean(cred.user.emailVerified));
        if (!cred.user.emailVerified) {
          setFeedback({
            kind: 'info',
            text: 'Please verify your email address to access Team Workspace rooms.',
          });
        } else {
          setFeedback({ kind: 'ok', text: 'Signed in to Cloud Sync.' });
        }
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: friendlyAuthError(err) });
        return false;
      } finally {
        setIsSigningIn(false);
      }
    },
    [isSigningIn],
  );

  const signUpWithEmail = useCallback(
    async (input: { email: string; password: string; displayName: string }): Promise<boolean> => {
      if (!auth) return false;
      const trimmedEmail = normalizeEmail(input.email);
      const trimmedName = input.displayName.trim().slice(0, 80);
      if (!trimmedName) {
        setFeedback({ kind: 'err', text: 'Enter your display name.' });
        return false;
      }
      if (!EMAIL_RE.test(trimmedEmail)) {
        setFeedback({ kind: 'err', text: 'Enter a valid email address.' });
        return false;
      }
      if (input.password.length < 6) {
        setFeedback({ kind: 'err', text: 'Password must be at least 6 characters.' });
        return false;
      }
      if (isSigningIn) return false;
      setIsSigningIn(true);
      setFeedback(null);
      try {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, input.password);
        await updateProfile(cred.user, { displayName: trimmedName });
        await sendEmailVerification(cred.user);
        setResendCooldownSec(60);
        setUser(auth.currentUser);
        setIsEmailVerified(false);
        setFeedback({
          kind: 'ok',
          text: `Verification email sent to ${trimmedEmail}. This page will unlock automatically once you verify.`,
        });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: friendlyAuthError(err) });
        return false;
      } finally {
        setIsSigningIn(false);
      }
    },
    [isSigningIn],
  );

  const resendVerificationEmail = useCallback(async (): Promise<boolean> => {
    if (!auth?.currentUser || resendCooldownSec > 0) return false;
    setIsBusy(true);
    setFeedback(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setResendCooldownSec(60);
      setFeedback({
        kind: 'ok',
        text: `Verification email resent to ${auth.currentUser.email}.`,
      });
      return true;
    } catch (err) {
      setFeedback({ kind: 'err', text: friendlyAuthError(err) });
      return false;
    } finally {
      setIsBusy(false);
    }
  }, [resendCooldownSec]);

  const refreshEmailVerification = useCallback(async (): Promise<boolean> => {
    if (!auth?.currentUser) return false;
    setIsBusy(true);
    setFeedback(null);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const verified = Boolean(auth.currentUser.emailVerified);
      setIsEmailVerified(verified);
      setUser(auth.currentUser);
      if (!verified) {
        setFeedback({
          kind: 'info',
          text: 'Your email is not verified yet. Open the link in your inbox and try again.',
        });
        return false;
      }
      setFeedback({ kind: 'ok', text: 'Email verified! Loading your workspace...' });
      return true;
    } catch (err) {
      setFeedback({ kind: 'err', text: friendlyAuthError(err) });
      return false;
    } finally {
      setIsBusy(false);
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<boolean> => {
    if (!auth) return false;
    const trimmedEmail = normalizeEmail(email);
    if (!EMAIL_RE.test(trimmedEmail)) {
      setFeedback({ kind: 'err', text: 'Enter your account email address first.' });
      return false;
    }
    setIsBusy(true);
    setFeedback(null);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      setFeedback({ kind: 'ok', text: `Password reset link sent to ${trimmedEmail}.` });
      return true;
    } catch (err) {
      setFeedback({ kind: 'err', text: friendlyAuthError(err) });
      return false;
    } finally {
      setIsBusy(false);
    }
  }, []);

  const signOutWorkspace = useCallback(async () => {
    if (!auth) return;
    if (activeWorkspaceId && auth.currentUser?.emailVerified) {
      await updatePresenceTimestamp(activeWorkspaceId, auth.currentUser.uid, false);
    }
    setFeedback(null);
    try {
      await signOut(auth);
      setAutoSyncEnabled(false);
    } catch (err) {
      setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
    }
  }, [activeWorkspaceId, setAutoSyncEnabled, updatePresenceTimestamp]);

  const updateAccountDisplayName = useCallback(
    async (displayName: string): Promise<boolean> => {
      const currentUser = auth?.currentUser;
      if (!currentUser) return false;
      const trimmed = displayName.trim().slice(0, 80);
      if (!trimmed) {
        setFeedback({ kind: 'err', text: 'Display name cannot be empty.' });
        return false;
      }
      setIsBusy(true);
      setFeedback(null);
      try {
        await updateProfile(currentUser, { displayName: trimmed });
        await currentUser.reload();
        if (auth?.currentUser) {
          setUser(auth.currentUser);
        }
        if (db && activeWorkspace && currentUser.emailVerified) {
          const batch = writeBatch(db);
          batch.update(doc(db, 'workspaces', activeWorkspace.workspaceId, 'members', currentUser.uid), {
            displayName: trimmed,
            updatedAt: serverTimestamp(),
          });
          if (activeWorkspace.ownerId === currentUser.uid) {
            batch.update(doc(db, 'workspaces', activeWorkspace.workspaceId), {
              ownerDisplayName: trimmed,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
          setMembers((prev) =>
            prev.map((m) => (m.uid === currentUser.uid ? { ...m, displayName: trimmed } : m)),
          );
          if (activeWorkspace.ownerId === currentUser.uid) {
            setActiveWorkspace((prev) => (prev ? { ...prev, ownerDisplayName: trimmed } : prev));
          }
        }
        setFeedback({ kind: 'ok', text: `Display name updated to "${trimmed}".` });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: friendlyAuthError(err) });
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspace],
  );

  const changeAccountPassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<boolean> => {
      if (!auth?.currentUser || !auth.currentUser.email) return false;
      if (!currentPassword) {
        setFeedback({ kind: 'err', text: 'Enter your current password.' });
        return false;
      }
      if (newPassword.length < 6) {
        setFeedback({ kind: 'err', text: 'New password must be at least 6 characters.' });
        return false;
      }
      setIsBusy(true);
      setFeedback(null);
      try {
        const credential = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
        await reauthenticateWithCredential(auth.currentUser, credential);
        await updatePassword(auth.currentUser, newPassword);
        setFeedback({ kind: 'ok', text: 'Password updated successfully.' });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: friendlyAuthError(err) });
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [],
  );

  const pushLocalStateToCloud = useCallback(async (options?: { force?: boolean }): Promise<boolean> => {
    if (!auth || !db) return false;
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified || !activeWorkspace) return false;
    if (activeRole === 'viewer') {
      setFeedback({ kind: 'err', text: 'Viewers cannot push changes to this room.' });
      return false;
    }

    const rawSnapshot = exportTournamentDbJson();
    const statePath = `workspaces/${activeWorkspace.workspaceId}/state/current`;
    setIsBusy(true);
    setFeedback(null);
    setFileSyncProgress(null);
    try {
      const ref = doc(db, 'workspaces', activeWorkspace.workspaceId, 'state', 'current');
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        const remote = existingSnap.data();
        const remoteMs = toMillis(remote.updatedAt) || 0;
        const remoteUid = typeof remote.updatedByUid === 'string' ? remote.updatedByUid : '';
        if (
          !options?.force &&
          remoteUid &&
          remoteUid !== currentUser.uid &&
          remoteMs > lastAppliedStateMsRef.current
        ) {
          setPushConflict({
            updatedByName: typeof remote.updatedByName === 'string' ? remote.updatedByName : 'Teammate',
            updatedAtMs: remoteMs || null,
          });
          return false;
        }
      }

      // Extract any inline data:image / data:audio payloads into canonical /uploads/... paths
      const { snapshot, inlineFiles } = await extractAndRewriteInlineDataUrls(rawSnapshot);
      const payload = buildSafeCloudPayload(snapshot, activeWorkspace.workspaceId, currentUser);

      // Sync referenced uploaded images, audio tracks, fonts & small media to workspace cloud files
      const fileUploadSummary = await syncLocalFilesToWorkspaceCloud(db, {
        workspaceId: activeWorkspace.workspaceId,
        snapshot,
        inlineFiles,
        uploadedByUid: currentUser.uid,
        uploadedByName: safeDisplayName(currentUser),
        localOrigin: socketUrl,
        existingCloudFiles: cloudFiles,
        onProgress: (p) => setFileSyncProgress(p),
      });
      setFileSyncProgress(null);
      setCloudFiles(fileUploadSummary.syncedFiles);

      payload.syncedFileCount = Math.min(500, fileUploadSummary.syncedFiles.length);

      const bytes = estimateByteSize(payload);
      if (bytes > MAX_DOC_BYTES) {
        setFeedback({
          kind: 'err',
          text: `Snapshot is too large for cloud sync (${Math.round(bytes / 1024)} KB). Remove oversized inline data before syncing.`,
        });
        return false;
      }

      if (existingSnap.exists()) {
        await updateDoc(ref, {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setPushConflict(null);
      void updatePresenceTimestamp(activeWorkspace.workspaceId, currentUser.uid, true);
      const nowMs = Date.now();
      lastAppliedStateMsRef.current = nowMs;
      lastSyncedLocalSigRef.current = computeLocalSnapshotSignature(rawSnapshot);
      setLastSyncedAtMs(nowMs);
      setCloudState({
        workspaceId: activeWorkspace.workspaceId,
        updatedByUid: currentUser.uid,
        updatedByName: safeDisplayName(currentUser),
        activeScene: String(payload.activeScene || 'IN_GAME'),
        hudMode: payload.hudMode === 'REPLAY' ? 'REPLAY' : 'LIVE',
        teamCount: Array.isArray(payload.teams) ? payload.teams.length : 0,
        playerCount: Array.isArray(payload.players) ? payload.players.length : 0,
        fixtureCount: Array.isArray(payload.fixtures) ? payload.fixtures.length : 0,
        syncedFileCount: fileUploadSummary.syncedFiles.length,
        updatedAtMs: nowMs,
        payload,
      });

      const fileNotes: string[] = [];
      if (fileUploadSummary.uploaded > 0) {
        fileNotes.push(`${fileUploadSummary.uploaded} file${fileUploadSummary.uploaded === 1 ? '' : 's'} uploaded`);
      }
      if (fileUploadSummary.unchanged > 0) {
        fileNotes.push(`${fileUploadSummary.unchanged} unchanged`);
      }
      if (fileUploadSummary.skippedTooLarge.length > 0) {
        fileNotes.push(`${fileUploadSummary.skippedTooLarge.length} skipped (>15 MB limit)`);
      }
      const fileSummaryText = fileNotes.length > 0 ? ` · ${fileNotes.join(', ')}` : '';
      setFeedback({
        kind: 'ok',
        text: `Saved local setup to "${activeWorkspace.name}" (${Array.isArray(payload.teams) ? payload.teams.length : 0} teams · ${Array.isArray(payload.players) ? payload.players.length : 0} players${fileSummaryText}).`,
      });
      return true;
    } catch (err) {
      setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
      try {
        handleFirestoreError(err, OperationType.WRITE, statePath);
      } catch {
        // logged
      }
      return false;
    } finally {
      setFileSyncProgress(null);
      setIsBusy(false);
    }
  }, [activeRole, activeWorkspace, cloudFiles, exportTournamentDbJson, socketUrl, updatePresenceTimestamp]);

  const pullCloudStateToLocal = useCallback(
    async (silent = false): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified || !activeWorkspace) return false;
      const statePath = `workspaces/${activeWorkspace.workspaceId}/state/current`;
      setIsBusy(true);
      if (!silent) setFeedback(null);
      try {
        const snap = await getDoc(doc(db, 'workspaces', activeWorkspace.workspaceId, 'state', 'current'));
        if (!snap.exists()) {
          setFeedback({ kind: 'info', text: 'No cloud snapshot has been saved to this room yet.' });
          return false;
        }
        const s = snap.data();
        const updatedAtMs = toMillis(s.updatedAt);
        setCloudState({
          workspaceId: activeWorkspace.workspaceId,
          updatedByUid: s.updatedByUid || '',
          updatedByName: s.updatedByName || 'Teammate',
          activeScene: s.activeScene || 'IN_GAME',
          hudMode: s.hudMode === 'REPLAY' ? 'REPLAY' : 'LIVE',
          teamCount: Array.isArray(s.teams) ? s.teams.length : 0,
          playerCount: Array.isArray(s.players) ? s.players.length : 0,
          fixtureCount: Array.isArray(s.fixtures) ? s.fixtures.length : 0,
          syncedFileCount:
            typeof s.syncedFileCount === 'number' && Number.isFinite(s.syncedFileCount)
              ? s.syncedFileCount
              : cloudFiles.length,
          updatedAtMs,
          payload: s,
        });
        lastAppliedStateMsRef.current = updatedAtMs || Date.now();
        void updatePresenceTimestamp(activeWorkspace.workspaceId, currentUser.uid, true);
        return await applyCloudPayloadToLocal(s, silent, activeWorkspace.workspaceId);
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.GET, statePath);
        } catch {
          // logged
        }
        return false;
      } finally {
        setFileSyncProgress(null);
        setIsBusy(false);
      }
    },
    [activeWorkspace, applyCloudPayloadToLocal, cloudFiles.length, updatePresenceTimestamp],
  );

  const syncWorkspaceFilesOnly = useCallback(
    async (forceAll = false): Promise<boolean> => {
      if (!auth || !db || !activeWorkspace) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) return false;
      setIsBusy(true);
      setFeedback(null);
      try {
        const latestFiles = await listWorkspaceCloudFiles(db, activeWorkspace.workspaceId);
        setCloudFiles(latestFiles);
        if (latestFiles.length === 0) {
          setFeedback({ kind: 'info', text: 'No cloud files are stored in this room yet.' });
          return true;
        }
        const report = await downloadMissingWorkspaceFilesForLocal(db, {
          workspaceId: activeWorkspace.workspaceId,
          cloudFiles: latestFiles,
          localOrigin: socketUrl,
          forceAll,
          onProgress: (p) => setFileSyncProgress(p),
        });
        setFileSyncProgress(null);

        const bundleCount = Object.keys(report.bundledFiles).length;
        if (bundleCount > 0) {
          const localSnap = exportTournamentDbJson();
          await importTournamentDbJson(
            JSON.stringify({
              ...localSnap,
              bundledFiles: report.bundledFiles,
            }),
          );
          rememberLocalFileHashes(report.downloadedHashes);
          setFeedback({
            kind: 'ok',
            text: `Synced ${bundleCount} cloud file${bundleCount === 1 ? '' : 's'} to local uploads folder${report.cached > 0 ? ` (${report.cached} already up to date)` : ''}.`,
          });
        } else if (report.failed.length > 0) {
          setFeedback({
            kind: 'err',
            text: `Failed to download ${report.failed.length} file${report.failed.length === 1 ? '' : 's'}.`,
          });
          return false;
        } else {
          setFeedback({
            kind: 'ok',
            text: `All ${report.cached} workspace cloud file${report.cached === 1 ? '' : 's'} are already up to date locally.`,
          });
        }
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        return false;
      } finally {
        setFileSyncProgress(null);
        setIsBusy(false);
      }
    },
    [activeWorkspace, exportTournamentDbJson, importTournamentDbJson, socketUrl],
  );

  const uploadExtraFilesToCloud = useCallback(
    async (filesInput: FileList | File[]): Promise<boolean> => {
      if (!auth || !db || !activeWorkspace) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) return false;
      if (activeRole === 'viewer') {
        setFeedback({ kind: 'err', text: 'Viewers cannot upload files to this room.' });
        return false;
      }
      const list = Array.from(filesInput);
      if (list.length === 0) return false;

      setIsBusy(true);
      setFeedback(null);
      let uploadedCount = 0;
      const skippedErrors: string[] = [];
      try {
        const existingMap = new Map(cloudFiles.map((f) => [f.uploadPath, f]));
        const nextFilesMap = new Map(cloudFiles.map((f) => [f.fileId, f]));

        for (let i = 0; i < list.length; i += 1) {
          const file = list[i];
          setFileSyncProgress({
            phase: 'uploading',
            current: i + 1,
            total: list.length,
            fileName: file.name,
          });
          if (file.size <= 0 || file.size > MAX_CLOUD_FILE_BYTES) {
            skippedErrors.push(`${file.name} (>15 MB)`);
            continue;
          }

          let uploadPath: string | null = null;
          try {
            const uploadedUrl = await uploadAssetToServer(file, {
              fileNameHint: file.name,
              baseUrl: socketUrl,
              convertSvgToPng: false,
            });
            uploadPath = normalizeCloudUploadPath(uploadedUrl);
          } catch {
            // Build canonical safe upload path if local server upload is unavailable
            const safeName = file.name
              .trim()
              .replace(/[^a-zA-Z0-9._-]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 120);
            const mime = (file.type || '').toLowerCase();
            const subdir = mime.startsWith('audio/')
              ? 'audio'
              : mime.startsWith('video/')
              ? 'video'
              : 'images';
            uploadPath = normalizeCloudUploadPath(`/uploads/${subdir}/${safeName}`);
          }

          if (!uploadPath) {
            skippedErrors.push(`${file.name} (unsupported format)`);
            continue;
          }

          const buf = await file.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const sha256 = await computeSha256Hex(bytes);
          const mimeType = file.type || inferMimeTypeFromPath(uploadPath);
          const existing = existingMap.get(uploadPath);

          const saved = await uploadWorkspaceFileToFirestore(db, {
            workspaceId: activeWorkspace.workspaceId,
            uploadPath,
            mimeType,
            bytes,
            sha256,
            uploadedByUid: currentUser.uid,
            uploadedByName: safeDisplayName(currentUser),
            existingFile: existing,
          });
          nextFilesMap.set(saved.fileId, saved);
          rememberLocalFileHashes({ [saved.uploadPath]: saved.sha256 });
          uploadedCount += 1;
        }

        const updatedList = Array.from(nextFilesMap.values()).sort(
          (a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0) || a.fileName.localeCompare(b.fileName),
        );
        setCloudFiles(updatedList);

        if (uploadedCount > 0) {
          setFeedback({
            kind: 'ok',
            text: `Uploaded ${uploadedCount} file${uploadedCount === 1 ? '' : 's'} to "${activeWorkspace.name}"${skippedErrors.length > 0 ? ` · Skipped: ${skippedErrors.join(', ')}` : ''}.`,
          });
          return true;
        }
        setFeedback({
          kind: 'err',
          text: skippedErrors.length > 0 ? `Could not upload: ${skippedErrors.join(', ')}` : 'No files were uploaded.',
        });
        return false;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        return false;
      } finally {
        setFileSyncProgress(null);
        setIsBusy(false);
      }
    },
    [activeRole, activeWorkspace, cloudFiles, socketUrl],
  );

  const deleteCloudFile = useCallback(
    async (fileId: string): Promise<boolean> => {
      if (!auth || !db || !activeWorkspace) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) return false;
      if (activeRole === 'viewer') {
        setFeedback({ kind: 'err', text: 'Viewers cannot delete workspace files.' });
        return false;
      }
      const target = cloudFiles.find((f) => f.fileId === fileId);
      setIsBusy(true);
      setFeedback(null);
      setFileSyncProgress({
        phase: 'deleting',
        current: 1,
        total: 1,
        fileName: target?.fileName || getBaseFileName(fileId),
      });
      try {
        await deleteWorkspaceFileFromFirestore(db, activeWorkspace.workspaceId, fileId);
        setCloudFiles((prev) => prev.filter((f) => f.fileId !== fileId));
        setFeedback({
          kind: 'ok',
          text: `Removed "${target?.fileName || 'file'}" from cloud workspace files.`,
        });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        return false;
      } finally {
        setFileSyncProgress(null);
        setIsBusy(false);
      }
    },
    [activeRole, activeWorkspace, cloudFiles],
  );

  const selectWorkspace = useCallback(
    async (
      workspaceId: string | null,
      options?: { saveCurrentFirst?: boolean; loadTarget?: boolean },
    ) => {
      if (!auth?.currentUser || !auth.currentUser.emailVerified) return;
      const previousId = activeWorkspaceId;

      if (options?.saveCurrentFirst && previousId && activeRole !== 'viewer') {
        const saved = await pushLocalStateToCloud();
        if (!saved) return;
      }

      if (previousId && previousId !== workspaceId) {
        void updatePresenceTimestamp(previousId, auth.currentUser.uid, false);
      }

      persistActiveWorkspaceId(workspaceId);
      setFeedback(null);
      if (!workspaceId) {
        setActiveWorkspace(null);
        setMembers([]);
        setPendingInvites([]);
        setCloudState(null);
        setCloudFiles([]);
        lastSyncedLocalSigRef.current = null;
        return;
      }

      setIsBusy(true);
      try {
        const loadedState = await loadWorkspaceDetails(workspaceId, auth.currentUser, {
          markPresence: true,
        });
        if (options?.loadTarget && loadedState?.payload) {
          await applyCloudPayloadToLocal(loadedState.payload, false);
        } else {
          markLocalSnapshotSynced();
          if (options?.loadTarget && !loadedState) {
            setFeedback({
              kind: 'info',
              text: 'Switched room. This room has no saved cloud setup yet—click Push to Cloud when ready.',
            });
          }
        }
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
      } finally {
        setIsBusy(false);
      }
    },
    [
      activeRole,
      activeWorkspaceId,
      applyCloudPayloadToLocal,
      loadWorkspaceDetails,
      markLocalSnapshotSynced,
      persistActiveWorkspaceId,
      pushLocalStateToCloud,
      updatePresenceTimestamp,
    ],
  );

  const createWorkspace = useCallback(
    async (input: { name: string; description?: string }): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) return false;
      const trimmedName = input.name.trim().slice(0, 80);
      if (!trimmedName) {
        setFeedback({ kind: 'err', text: 'Enter a room name.' });
        return false;
      }
      const trimmedDesc = (input.description || '').trim().slice(0, 240);
      const workspaceId = generateWorkspaceId();
      const inviteCode = generateInviteCode();
      const displayName = safeDisplayName(currentUser);
      const previousId = activeWorkspaceId;

      setIsBusy(true);
      setFeedback(null);
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'workspaces', workspaceId), {
          workspaceId,
          name: trimmedName,
          ...(trimmedDesc ? { description: trimmedDesc } : {}),
          ownerId: currentUser.uid,
          ownerDisplayName: displayName,
          inviteCode,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const memberData: Record<string, unknown> = {
          uid: currentUser.uid,
          workspaceId,
          displayName,
          role: 'owner',
          lastActiveAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (currentUser.photoURL && currentUser.photoURL.length <= 500) {
          memberData.photoURL = currentUser.photoURL;
        }
        batch.set(doc(db, 'workspaces', workspaceId, 'members', currentUser.uid), memberData);

        batch.set(doc(db, 'workspaceInvites', inviteCode), {
          inviteCode,
          workspaceId,
          ownerId: currentUser.uid,
          workspaceName: trimmedName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'users', currentUser.uid, 'workspaces', workspaceId), {
          workspaceId,
          userId: currentUser.uid,
          name: trimmedName,
          role: 'owner',
          ownerDisplayName: displayName,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        if (previousId && previousId !== workspaceId) {
          void updatePresenceTimestamp(previousId, currentUser.uid, false);
        }
        persistActiveWorkspaceId(workspaceId);
        await refreshWorkspaces();
        markLocalSnapshotSynced();
        setFeedback({ kind: 'ok', text: `Created room "${trimmedName}".` });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.CREATE, `workspaces/${workspaceId}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspaceId, markLocalSnapshotSynced, persistActiveWorkspaceId, refreshWorkspaces, updatePresenceTimestamp],
  );

  const joinWorkspaceByInviteCode = useCallback(
    async (rawCode: string): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) return false;
      const code = rawCode.trim();
      if (!/^[a-zA-Z0-9_-]{8,32}$/.test(code)) {
        setFeedback({ kind: 'err', text: 'Invite codes are 8–32 characters using letters, numbers, - or _.' });
        return false;
      }

      setIsBusy(true);
      setFeedback(null);
      try {
        const inviteSnap = await getDoc(doc(db, 'workspaceInvites', code));
        if (!inviteSnap.exists()) {
          setFeedback({ kind: 'err', text: 'Invite code not found or has been rotated.' });
          return false;
        }
        const invite = inviteSnap.data();
        const workspaceId = String(invite.workspaceId || '');
        const workspaceName = String(invite.workspaceName || workspaceId).slice(0, 80);

        if (workspaces.some((w) => w.workspaceId === workspaceId)) {
          persistActiveWorkspaceId(workspaceId);
          await loadWorkspaceDetails(workspaceId, currentUser, { markPresence: true });
          setFeedback({ kind: 'info', text: `You are already a member of "${workspaceName}".` });
          return true;
        }

        const displayName = safeDisplayName(currentUser);
        const batch = writeBatch(db);
        const memberData: Record<string, unknown> = {
          uid: currentUser.uid,
          workspaceId,
          displayName,
          role: 'editor',
          inviteCodeUsed: code,
          lastActiveAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (currentUser.photoURL && currentUser.photoURL.length <= 500) {
          memberData.photoURL = currentUser.photoURL;
        }
        batch.set(doc(db, 'workspaces', workspaceId, 'members', currentUser.uid), memberData);

        batch.set(doc(db, 'users', currentUser.uid, 'workspaces', workspaceId), {
          workspaceId,
          userId: currentUser.uid,
          name: workspaceName,
          role: 'editor',
          ownerDisplayName: 'Room Host',
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        if (activeWorkspaceId && activeWorkspaceId !== workspaceId) {
          void updatePresenceTimestamp(activeWorkspaceId, currentUser.uid, false);
        }
        persistActiveWorkspaceId(workspaceId);
        await refreshWorkspaces();
        setFeedback({ kind: 'ok', text: `Joined "${workspaceName}" as Editor.` });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.WRITE, `workspaceInvites/${code}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspaceId, loadWorkspaceDetails, persistActiveWorkspaceId, refreshWorkspaces, updatePresenceTimestamp, workspaces],
  );

  const sendEmailInvite = useCallback(
    async (input: { email: string; role: 'editor' | 'viewer' }): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified || !activeWorkspace) return false;
      if (activeWorkspace.ownerId !== currentUser.uid) {
        setFeedback({ kind: 'err', text: 'Only the room host can send invites.' });
        return false;
      }
      const inviteeEmail = normalizeEmail(input.email);
      if (!EMAIL_RE.test(inviteeEmail) || inviteeEmail.length > 160) {
        setFeedback({ kind: 'err', text: 'Enter a valid email address.' });
        return false;
      }
      if (currentUser.email && normalizeEmail(currentUser.email) === inviteeEmail) {
        setFeedback({ kind: 'info', text: 'You are already the host of this room.' });
        return false;
      }
      if (pendingInvites.some((inv) => inv.inviteeEmail === inviteeEmail)) {
        setFeedback({ kind: 'info', text: `An invite is already pending for ${inviteeEmail}.` });
        return false;
      }

      setIsBusy(true);
      setFeedback(null);
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'emailInvites', inviteeEmail, 'invites', activeWorkspace.workspaceId), {
          workspaceId: activeWorkspace.workspaceId,
          workspaceName: activeWorkspace.name,
          ownerId: currentUser.uid,
          ownerDisplayName: activeWorkspace.ownerDisplayName || safeDisplayName(currentUser),
          inviteeEmail,
          role: input.role,
          invitedByUid: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'workspaces', activeWorkspace.workspaceId, 'pendingInvites', inviteeEmail), {
          workspaceId: activeWorkspace.workspaceId,
          inviteeEmail,
          role: input.role,
          invitedByUid: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setPendingInvites((prev) => [
          {
            workspaceId: activeWorkspace.workspaceId,
            inviteeEmail,
            role: input.role,
            invitedByUid: currentUser.uid,
            createdAtMs: Date.now(),
          },
          ...prev,
        ]);
        setFeedback({
          kind: 'ok',
          text: `Invited ${inviteeEmail} as ${input.role === 'viewer' ? 'Viewer' : 'Editor'}. They will see it under Pending Invites when they sign in.`,
        });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.CREATE, `emailInvites/${inviteeEmail}/invites/${activeWorkspace.workspaceId}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspace, pendingInvites],
  );

  const updatePendingInviteRole = useCallback(
    async (inviteeEmail: string, role: 'editor' | 'viewer'): Promise<boolean> => {
      if (!auth || !db || !activeWorkspace) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || activeWorkspace.ownerId !== currentUser.uid) return false;
      const emailKey = normalizeEmail(inviteeEmail);
      setIsBusy(true);
      setFeedback(null);
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'workspaces', activeWorkspace.workspaceId, 'pendingInvites', emailKey), {
          role,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'emailInvites', emailKey, 'invites', activeWorkspace.workspaceId), {
          role,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setPendingInvites((prev) =>
          prev.map((inv) => (inv.inviteeEmail === emailKey ? { ...inv, role } : inv)),
        );
        setFeedback({ kind: 'ok', text: `Updated invite for ${emailKey} to ${role}.` });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspace.workspaceId}/pendingInvites/${emailKey}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspace],
  );

  const cancelPendingInvite = useCallback(
    async (inviteeEmail: string): Promise<boolean> => {
      if (!auth || !db || !activeWorkspace) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || activeWorkspace.ownerId !== currentUser.uid) return false;
      const emailKey = normalizeEmail(inviteeEmail);
      setIsBusy(true);
      setFeedback(null);
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'workspaces', activeWorkspace.workspaceId, 'pendingInvites', emailKey));
        batch.delete(doc(db, 'emailInvites', emailKey, 'invites', activeWorkspace.workspaceId));
        await batch.commit();
        setPendingInvites((prev) => prev.filter((inv) => inv.inviteeEmail !== emailKey));
        setFeedback({ kind: 'ok', text: `Cancelled invite for ${emailKey}.` });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.DELETE, `workspaces/${activeWorkspace.workspaceId}/pendingInvites/${emailKey}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspace],
  );

  const acceptIncomingInvite = useCallback(
    async (invite: IncomingEmailInvite): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified || !currentUser.email) return false;
      const emailKey = normalizeEmail(currentUser.email);
      const displayName = safeDisplayName(currentUser);

      setIsBusy(true);
      setFeedback(null);
      try {
        const batch = writeBatch(db);
        const memberData: Record<string, unknown> = {
          uid: currentUser.uid,
          workspaceId: invite.workspaceId,
          displayName,
          role: invite.role,
          lastActiveAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (currentUser.photoURL && currentUser.photoURL.length <= 500) {
          memberData.photoURL = currentUser.photoURL;
        }
        batch.set(doc(db, 'workspaces', invite.workspaceId, 'members', currentUser.uid), memberData);
        batch.set(doc(db, 'users', currentUser.uid, 'workspaces', invite.workspaceId), {
          workspaceId: invite.workspaceId,
          userId: currentUser.uid,
          name: invite.workspaceName,
          role: invite.role,
          ownerDisplayName: invite.ownerDisplayName,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.delete(doc(db, 'emailInvites', emailKey, 'invites', invite.workspaceId));
        batch.delete(doc(db, 'workspaces', invite.workspaceId, 'pendingInvites', emailKey));
        await batch.commit();

        if (activeWorkspaceId && activeWorkspaceId !== invite.workspaceId) {
          void updatePresenceTimestamp(activeWorkspaceId, currentUser.uid, false);
        }
        setIncomingInvites((prev) => prev.filter((i) => i.workspaceId !== invite.workspaceId));
        persistActiveWorkspaceId(invite.workspaceId);
        await refreshWorkspaces();
        setFeedback({
          kind: 'ok',
          text: `Joined "${invite.workspaceName}" as ${invite.role === 'viewer' ? 'Viewer' : 'Editor'}.`,
        });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.WRITE, `workspaces/${invite.workspaceId}/members/${currentUser.uid}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspaceId, persistActiveWorkspaceId, refreshWorkspaces, updatePresenceTimestamp],
  );

  const declineIncomingInvite = useCallback(async (invite: IncomingEmailInvite): Promise<boolean> => {
    if (!auth || !db) return false;
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified || !currentUser.email) return false;
    const emailKey = normalizeEmail(currentUser.email);

    setIsBusy(true);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'emailInvites', emailKey, 'invites', invite.workspaceId));
      batch.delete(doc(db, 'workspaces', invite.workspaceId, 'pendingInvites', emailKey));
      await batch.commit();
      setIncomingInvites((prev) => prev.filter((i) => i.workspaceId !== invite.workspaceId));
      setFeedback({ kind: 'ok', text: `Declined invite to "${invite.workspaceName}".` });
      return true;
    } catch (err) {
      setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
      try {
        handleFirestoreError(err, OperationType.DELETE, `emailInvites/${emailKey}/invites/${invite.workspaceId}`);
      } catch {
        // logged
      }
      return false;
    } finally {
      setIsBusy(false);
    }
  }, []);

  const updateWorkspaceMeta = useCallback(
    async (input: { name: string; description?: string }): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !activeWorkspace || activeWorkspace.ownerId !== currentUser.uid) return false;
      const trimmedName = input.name.trim().slice(0, 80);
      if (!trimmedName) {
        setFeedback({ kind: 'err', text: 'Room name cannot be empty.' });
        return false;
      }
      const trimmedDesc = (input.description || '').trim().slice(0, 240);

      setIsBusy(true);
      setFeedback(null);
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'workspaces', activeWorkspace.workspaceId), {
          name: trimmedName,
          description: trimmedDesc,
          updatedAt: serverTimestamp(),
        });
        if (activeWorkspace.inviteCode) {
          batch.update(doc(db, 'workspaceInvites', activeWorkspace.inviteCode), {
            workspaceName: trimmedName,
            updatedAt: serverTimestamp(),
          });
        }
        batch.update(doc(db, 'users', currentUser.uid, 'workspaces', activeWorkspace.workspaceId), {
          name: trimmedName,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        await refreshWorkspaces();
        setFeedback({ kind: 'ok', text: 'Room details updated.' });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspace.workspaceId}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspace, refreshWorkspaces],
  );

  const rotateInviteCode = useCallback(async (): Promise<string | null> => {
    if (!auth || !db) return null;
    const currentUser = auth.currentUser;
    if (!currentUser || !activeWorkspace || activeWorkspace.ownerId !== currentUser.uid) return null;
    const oldCode = activeWorkspace.inviteCode;
    const newCode = generateInviteCode();

    setIsBusy(true);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      if (oldCode) {
        batch.delete(doc(db, 'workspaceInvites', oldCode));
      }
      batch.update(doc(db, 'workspaces', activeWorkspace.workspaceId), {
        inviteCode: newCode,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'workspaceInvites', newCode), {
        inviteCode: newCode,
        workspaceId: activeWorkspace.workspaceId,
        ownerId: currentUser.uid,
        workspaceName: activeWorkspace.name,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setActiveWorkspace((prev) => (prev ? { ...prev, inviteCode: newCode } : prev));
      setFeedback({ kind: 'ok', text: 'Invite code rotated. Previous code is no longer valid.' });
      return newCode;
    } catch (err) {
      setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
      try {
        handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspace.workspaceId}`);
      } catch {
        // logged
      }
      return null;
    } finally {
      setIsBusy(false);
    }
  }, [activeWorkspace]);

  const updateMemberRole = useCallback(
    async (memberUid: string, role: 'editor' | 'viewer'): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !activeWorkspace || activeWorkspace.ownerId !== currentUser.uid) return false;
      if (memberUid === currentUser.uid) return false;
      const path = `workspaces/${activeWorkspace.workspaceId}/members/${memberUid}`;
      setIsBusy(true);
      setFeedback(null);
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspace.workspaceId, 'members', memberUid), {
          role,
          updatedAt: serverTimestamp(),
        });
        setMembers((prev) => prev.map((m) => (m.uid === memberUid ? { ...m, role } : m)));
        setFeedback({ kind: 'ok', text: `Updated member role to ${role}.` });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.UPDATE, path);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspace],
  );

  const transferOwnership = useCallback(
    async (targetMemberUid: string): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !activeWorkspace || activeWorkspace.ownerId !== currentUser.uid) return false;
      if (targetMemberUid === currentUser.uid) return false;
      const target = members.find((m) => m.uid === targetMemberUid);
      if (!target) {
        setFeedback({ kind: 'err', text: 'Selected teammate is no longer in this room.' });
        return false;
      }
      const wsId = activeWorkspace.workspaceId;
      setIsBusy(true);
      setFeedback(null);
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'workspaces', wsId), {
          ownerId: target.uid,
          ownerDisplayName: target.displayName,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'workspaces', wsId, 'members', target.uid), {
          role: 'owner',
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'workspaces', wsId, 'members', currentUser.uid), {
          role: 'editor',
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'users', currentUser.uid, 'workspaces', wsId), {
          role: 'editor',
          ownerDisplayName: target.displayName,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setActiveWorkspace((prev) =>
          prev && prev.workspaceId === wsId
            ? { ...prev, ownerId: target.uid, ownerDisplayName: target.displayName }
            : prev,
        );
        setMembers((prev) =>
          prev
            .map((m) =>
              m.uid === target.uid
                ? { ...m, role: 'owner' as WorkspaceRole }
                : m.uid === currentUser.uid
                ? { ...m, role: 'editor' as WorkspaceRole }
                : m,
            )
            .sort((a, b) => {
              const rank = (r: WorkspaceRole) => (r === 'owner' ? 0 : r === 'editor' ? 1 : 2);
              return rank(a.role) - rank(b.role) || a.displayName.localeCompare(b.displayName);
            }),
        );
        setWorkspaces((prev) =>
          prev.map((w) =>
            w.workspaceId === wsId
              ? { ...w, role: 'editor', ownerDisplayName: target.displayName }
              : w,
          ),
        );
        setPendingInvites([]);
        setFeedback({ kind: 'ok', text: `Transferred host role to ${target.displayName}.` });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.UPDATE, `workspaces/${wsId}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspace, members],
  );

  const removeMember = useCallback(
    async (memberUid: string): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !activeWorkspace || activeWorkspace.ownerId !== currentUser.uid) return false;
      if (memberUid === currentUser.uid) return false;
      const path = `workspaces/${activeWorkspace.workspaceId}/members/${memberUid}`;
      setIsBusy(true);
      setFeedback(null);
      try {
        await deleteDoc(doc(db, 'workspaces', activeWorkspace.workspaceId, 'members', memberUid));
        setMembers((prev) => prev.filter((m) => m.uid !== memberUid));
        setFeedback({ kind: 'ok', text: 'Member removed from room.' });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.DELETE, path);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspace],
  );

  const leaveWorkspace = useCallback(
    async (workspaceId: string): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser) return false;
      setIsBusy(true);
      setFeedback(null);
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'workspaces', workspaceId, 'members', currentUser.uid));
        batch.delete(doc(db, 'users', currentUser.uid, 'workspaces', workspaceId));
        await batch.commit();
        if (activeWorkspaceId === workspaceId) {
          persistActiveWorkspaceId(null);
        }
        await refreshWorkspaces();
        setFeedback({ kind: 'ok', text: 'Left room.' });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.DELETE, `workspaces/${workspaceId}/members/${currentUser.uid}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspaceId, persistActiveWorkspaceId, refreshWorkspaces],
  );

  const deleteWorkspace = useCallback(
    async (workspaceId: string): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !activeWorkspace || activeWorkspace.workspaceId !== workspaceId) return false;
      if (activeWorkspace.ownerId !== currentUser.uid) return false;
      setIsBusy(true);
      setFeedback(null);
      try {
        // Delete cloud-synced files & chunks before removing workspace doc (so ownership checks pass)
        const filesToDelete = cloudFilesRulesPending
          ? []
          : await listWorkspaceCloudFiles(db, workspaceId, {
              suppressPermissionLog: true,
            }).catch(() => cloudFiles);
        for (const f of filesToDelete) {
          await deleteWorkspaceFileFromFirestore(db, workspaceId, f.fileId).catch(() => undefined);
        }

        const batch = writeBatch(db);
        if (activeWorkspace.inviteCode) {
          batch.delete(doc(db, 'workspaceInvites', activeWorkspace.inviteCode));
        }
        const stateSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'state', 'current'));
        if (stateSnap.exists()) {
          batch.delete(doc(db, 'workspaces', workspaceId, 'state', 'current'));
        }
        for (const inv of pendingInvites) {
          batch.delete(doc(db, 'workspaces', workspaceId, 'pendingInvites', inv.inviteeEmail));
          batch.delete(doc(db, 'emailInvites', inv.inviteeEmail, 'invites', workspaceId));
        }
        for (const mem of members) {
          batch.delete(doc(db, 'workspaces', workspaceId, 'members', mem.uid));
        }
        batch.delete(doc(db, 'workspaces', workspaceId));
        batch.delete(doc(db, 'users', currentUser.uid, 'workspaces', workspaceId));
        await batch.commit();

        if (workspaceId === getPersonalWorkspaceId(currentUser.uid)) {
          try {
            window.localStorage.setItem(`${SKIP_PERSONAL_AUTO_KEY}${currentUser.uid}`, '1');
          } catch {
            // ignore
          }
        }
        if (activeWorkspaceId === workspaceId) {
          persistActiveWorkspaceId(null);
        }
        await refreshWorkspaces();
        setFeedback({ kind: 'ok', text: `Deleted room "${activeWorkspace.name}".` });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.DELETE, `workspaces/${workspaceId}`);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [
      activeWorkspace,
      activeWorkspaceId,
      cloudFiles,
      cloudFilesRulesPending,
      members,
      pendingInvites,
      persistActiveWorkspaceId,
      refreshWorkspaces,
    ],
  );

  const resolvePushConflict = useCallback(
    async (action: 'overwrite' | 'pull' | 'cancel'): Promise<boolean> => {
      if (action === 'cancel') {
        setPushConflict(null);
        return false;
      }
      if (action === 'pull') {
        setPushConflict(null);
        return pullCloudStateToLocal(false);
      }
      return pushLocalStateToCloud({ force: true });
    },
    [pullCloudStateToLocal, pushLocalStateToCloud],
  );

  const value = useMemo<TeamWorkspaceContextValue>(
    () => ({
      isCloudConfigured: isFirebaseConfigured,
      missingConfigKeys: missingFirebaseEnvKeys,
      authReady,
      user,
      isEmailVerified,
      isSigningIn,
      isBusy,
      feedback,
      clearFeedback,
      workspaces,
      activeWorkspaceId,
      activeWorkspace,
      activeRole,
      members,
      activeCrewCount,
      pendingInvites,
      incomingInvites,
      cloudState,
      cloudFiles,
      cloudFilesRulesPending,
      firebaseProjectId: activeFirebaseProjectId,
      fileSyncProgress,
      autoSyncEnabled,
      setAutoSyncEnabled,
      lastSyncedAtMs,
      hasUnsavedLocalChanges,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      resendVerificationEmail,
      resendCooldownSec,
      refreshEmailVerification,
      sendPasswordReset,
      hasPasswordProvider,
      updateAccountDisplayName,
      changeAccountPassword,
      signOutWorkspace,
      refreshWorkspaces,
      selectWorkspace,
      createWorkspace,
      joinWorkspaceByInviteCode,
      sendEmailInvite,
      updatePendingInviteRole,
      cancelPendingInvite,
      acceptIncomingInvite,
      declineIncomingInvite,
      updateWorkspaceMeta,
      rotateInviteCode,
      updateMemberRole,
      transferOwnership,
      removeMember,
      leaveWorkspace,
      deleteWorkspace,
      pushConflict,
      resolvePushConflict,
      pushLocalStateToCloud,
      pullCloudStateToLocal,
      syncWorkspaceFilesOnly,
      uploadExtraFilesToCloud,
      deleteCloudFile,
    }),
    [
      acceptIncomingInvite,
      activeCrewCount,
      activeRole,
      activeWorkspace,
      activeWorkspaceId,
      authReady,
      autoSyncEnabled,
      cancelPendingInvite,
      changeAccountPassword,
      clearFeedback,
      cloudFiles,
      cloudFilesRulesPending,
      cloudState,
      createWorkspace,
      declineIncomingInvite,
      deleteCloudFile,
      deleteWorkspace,
      feedback,
      fileSyncProgress,
      hasPasswordProvider,
      hasUnsavedLocalChanges,
      incomingInvites,
      isBusy,
      isEmailVerified,
      isSigningIn,
      joinWorkspaceByInviteCode,
      lastSyncedAtMs,
      leaveWorkspace,
      members,
      pendingInvites,
      pullCloudStateToLocal,
      pushConflict,
      pushLocalStateToCloud,
      refreshEmailVerification,
      refreshWorkspaces,
      removeMember,
      resendCooldownSec,
      resendVerificationEmail,
      resolvePushConflict,
      rotateInviteCode,
      selectWorkspace,
      sendEmailInvite,
      sendPasswordReset,
      setAutoSyncEnabled,
      signInWithEmail,
      signInWithGoogle,
      signOutWorkspace,
      signUpWithEmail,
      syncWorkspaceFilesOnly,
      transferOwnership,
      updateAccountDisplayName,
      updateMemberRole,
      updatePendingInviteRole,
      updateWorkspaceMeta,
      uploadExtraFilesToCloud,
      user,
      workspaces,
    ],
  );

  return (
    <TeamWorkspaceContext.Provider value={value}>{children}</TeamWorkspaceContext.Provider>
  );
}

export function useTeamWorkspace(): TeamWorkspaceContextValue {
  const ctx = useContext(TeamWorkspaceContext);
  if (!ctx) {
    throw new Error('useTeamWorkspace must be used inside TeamWorkspaceProvider');
  }
  return ctx;
}
