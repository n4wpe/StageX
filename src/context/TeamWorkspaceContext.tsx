import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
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
  auth,
  db,
  extractFirestoreUserMessage,
  googleProvider,
  handleFirestoreError,
  isFirebaseConfigured,
  missingFirebaseEnvKeys,
  OperationType,
} from '../lib/firebase';
import { useStageX } from './StageXContext';
import type { StageXDatabaseSnapshot } from '../types/stagex';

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
  createdAtMs: number | null;
  updatedAtMs: number | null;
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
  isSigningIn: boolean;
  isBusy: boolean;
  feedback: WorkspaceFeedback | null;
  clearFeedback: () => void;
  workspaces: WorkspaceSummaryRef[];
  activeWorkspaceId: string | null;
  activeWorkspace: TeamWorkspaceDetail | null;
  activeRole: WorkspaceRole | null;
  members: WorkspaceMemberRecord[];
  cloudState: WorkspaceCloudStateSummary | null;
  autoSyncEnabled: boolean;
  setAutoSyncEnabled: (enabled: boolean) => void;
  lastSyncedAtMs: number | null;
  signInWithGoogle: () => Promise<boolean>;
  signOutWorkspace: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  selectWorkspace: (workspaceId: string | null) => Promise<void>;
  createWorkspace: (input: { name: string; description?: string }) => Promise<boolean>;
  joinWorkspaceByInviteCode: (rawCode: string) => Promise<boolean>;
  updateWorkspaceMeta: (input: { name: string; description?: string }) => Promise<boolean>;
  rotateInviteCode: () => Promise<string | null>;
  updateMemberRole: (memberUid: string, role: 'editor' | 'viewer') => Promise<boolean>;
  removeMember: (memberUid: string) => Promise<boolean>;
  leaveWorkspace: (workspaceId: string) => Promise<boolean>;
  deleteWorkspace: (workspaceId: string) => Promise<boolean>;
  pushLocalStateToCloud: () => Promise<boolean>;
  pullCloudStateToLocal: (silent?: boolean) => Promise<boolean>;
}

const ACTIVE_WS_STORAGE_KEY = 'stagex:activeTeamWorkspaceId';
const AUTO_SYNC_STORAGE_KEY = 'stagex:teamWorkspaceAutoSync';
const MAX_DOC_BYTES = 900_000;

function toMillis(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof (ts as Timestamp)?.toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  return null;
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

function generateInviteCode(): string {
  return generateId('SX-', 10);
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

  return payload;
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
  const { exportTournamentDbJson, importTournamentDbJson } = useStageX();

  const isBroadcastOnlyWindow = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('obs') === 'true' || params.get('overlay') === 'true';
  }, []);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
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
  const [cloudState, setCloudState] = useState<WorkspaceCloudStateSummary | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(AUTO_SYNC_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(null);

  const lastAppliedStateMsRef = useRef<number>(0);

  const clearFeedback = useCallback(() => setFeedback(null), []);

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

  // Auth listener (never runs in OBS / Overlay windows or when unconfigured)
  useEffect(() => {
    if (isBroadcastOnlyWindow || !isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return undefined;
    }
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setWorkspaces([]);
        setActiveWorkspace(null);
        setMembers([]);
        setCloudState(null);
      }
    });
    return unsubscribe;
  }, [isBroadcastOnlyWindow]);

  const loadWorkspaceDetails = useCallback(
    async (workspaceId: string, currentUser: User): Promise<boolean> => {
      if (!db) return false;
      const wsPath = `workspaces/${workspaceId}`;
      try {
        const wsSnap = await getDoc(doc(db, 'workspaces', workspaceId));
        if (!wsSnap.exists()) {
          // Remove stale ref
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
          setCloudState(null);
          setFeedback({ kind: 'info', text: 'That workspace no longer exists and was removed from your list.' });
          return false;
        }
        const d = wsSnap.data();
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
          setCloudState(null);
          setFeedback({
            kind: 'err',
            text: 'You no longer have access to this workspace. It has been cleared from your list.',
          });
          return false;
        }
        handleFirestoreError(err, OperationType.GET, wsPath);
      }

      // Load members (bounded)
      const membersPath = `workspaces/${workspaceId}/members`;
      try {
        const memSnap = await getDocs(queryLimit(collection(db, 'workspaces', workspaceId, 'members'), 50));
        const nextMembers: WorkspaceMemberRecord[] = memSnap.docs.map((docSnap) => {
          const m = docSnap.data();
          return {
            uid: m.uid || docSnap.id,
            workspaceId: m.workspaceId || workspaceId,
            displayName: m.displayName || 'Member',
            photoURL: typeof m.photoURL === 'string' ? m.photoURL : undefined,
            role: m.role === 'owner' || m.role === 'viewer' ? m.role : 'editor',
            createdAtMs: toMillis(m.createdAt),
            updatedAtMs: toMillis(m.updatedAt),
          };
        });
        nextMembers.sort((a, b) => {
          const rank = (r: WorkspaceRole) => (r === 'owner' ? 0 : r === 'editor' ? 1 : 2);
          return rank(a.role) - rank(b.role) || a.displayName.localeCompare(b.displayName);
        });
        setMembers(nextMembers);

        // Keep own cached role/name fresh in private index if drifted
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
            updatedAtMs: toMillis(s.updatedAt),
            payload: s,
          };
          setCloudState(summary);
          lastAppliedStateMsRef.current = summary.updatedAtMs || 0;
        } else {
          setCloudState(null);
          lastAppliedStateMsRef.current = 0;
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, statePath);
      }

      return true;
    },
    [activeWorkspaceId, persistActiveWorkspaceId],
  );

  const refreshWorkspaces = useCallback(async () => {
    if (!auth || !db) return;
    const currentUser = auth.currentUser;
    if (!currentUser || isBroadcastOnlyWindow) return;
    const path = `users/${currentUser.uid}/workspaces`;
    try {
      const snap = await getDocs(queryLimit(collection(db, 'users', currentUser.uid, 'workspaces'), 25));
      const next: WorkspaceSummaryRef[] = snap.docs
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
      setWorkspaces(next);

      const targetId =
        activeWorkspaceId && next.some((w) => w.workspaceId === activeWorkspaceId)
          ? activeWorkspaceId
          : next[0]?.workspaceId || null;

      if (targetId) {
        persistActiveWorkspaceId(targetId);
        await loadWorkspaceDetails(targetId, currentUser);
      } else {
        persistActiveWorkspaceId(null);
        setActiveWorkspace(null);
        setMembers([]);
        setCloudState(null);
      }
    } catch (err) {
      setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
      handleFirestoreError(err, OperationType.LIST, path);
    }
  }, [activeWorkspaceId, isBroadcastOnlyWindow, loadWorkspaceDetails, persistActiveWorkspaceId]);

  // Initial load after sign-in
  useEffect(() => {
    if (!authReady || !user || isBroadcastOnlyWindow) return;
    void refreshWorkspaces().catch(() => {
      // surfaced via feedback state
    });
  }, [authReady, isBroadcastOnlyWindow, user]);

  const applyCloudPayloadToLocal = useCallback(
    async (payload: Record<string, unknown>, silent = false): Promise<boolean> => {
      try {
        const localBase = exportTournamentDbJson();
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
        };

        await importTournamentDbJson(JSON.stringify(merged));
        setLastSyncedAtMs(Date.now());
        if (!silent) {
          setFeedback({
            kind: 'ok',
            text: `Pulled cloud state (${merged.teams.length} teams · ${merged.players.length} players · ${merged.fixtures.length} fixtures).`,
          });
        }
        return true;
      } catch (err) {
        setFeedback({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Failed to apply cloud state locally.',
        });
        return false;
      }
    },
    [exportTournamentDbJson, importTournamentDbJson],
  );

  // Optional live auto-sync listener (gated on auth, active workspace, and toggle)
  useEffect(() => {
    if (isBroadcastOnlyWindow || !db || !authReady || !user || !activeWorkspaceId || !autoSyncEnabled) {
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
          // logged by handleFirestoreError
        }
      },
    );
    return unsubscribe;
  }, [activeWorkspaceId, applyCloudPayloadToLocal, authReady, autoSyncEnabled, isBroadcastOnlyWindow, user]);

  const activeRole = useMemo<WorkspaceRole | null>(() => {
    if (!user || !activeWorkspace) return null;
    if (activeWorkspace.ownerId === user.uid) return 'owner';
    const member = members.find((m) => m.uid === user.uid);
    return member?.role || workspaces.find((w) => w.workspaceId === activeWorkspace.workspaceId)?.role || null;
  }, [activeWorkspace, members, user, workspaces]);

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
      setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
      return false;
    } finally {
      setIsSigningIn(false);
    }
  }, [isSigningIn]);

  const signOutWorkspace = useCallback(async () => {
    if (!auth) return;
    setFeedback(null);
    try {
      await signOut(auth);
      setAutoSyncEnabled(false);
    } catch (err) {
      setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
    }
  }, [setAutoSyncEnabled]);

  const selectWorkspace = useCallback(
    async (workspaceId: string | null) => {
      persistActiveWorkspaceId(workspaceId);
      setFeedback(null);
      if (!workspaceId || !auth?.currentUser) {
        setActiveWorkspace(null);
        setMembers([]);
        setCloudState(null);
        return;
      }
      setIsBusy(true);
      try {
        await loadWorkspaceDetails(workspaceId, auth.currentUser);
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
      } finally {
        setIsBusy(false);
      }
    },
    [loadWorkspaceDetails, persistActiveWorkspaceId],
  );

  const createWorkspace = useCallback(
    async (input: { name: string; description?: string }): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser) return false;
      const trimmedName = input.name.trim().slice(0, 80);
      if (!trimmedName) {
        setFeedback({ kind: 'err', text: 'Enter a workspace name.' });
        return false;
      }
      const trimmedDesc = (input.description || '').trim().slice(0, 240);
      const workspaceId = generateWorkspaceId();
      const inviteCode = generateInviteCode();
      const displayName = safeDisplayName(currentUser);
      const wsPath = `workspaces/${workspaceId}`;

      setIsBusy(true);
      setFeedback(null);
      try {
        const batch = writeBatch(db);
        const wsRef = doc(db, 'workspaces', workspaceId);
        const memRef = doc(db, 'workspaces', workspaceId, 'members', currentUser.uid);
        const inviteRef = doc(db, 'workspaceInvites', inviteCode);
        const userWsRef = doc(db, 'users', currentUser.uid, 'workspaces', workspaceId);

        batch.set(wsRef, {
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
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (currentUser.photoURL && currentUser.photoURL.length <= 500) {
          memberData.photoURL = currentUser.photoURL;
        }
        batch.set(memRef, memberData);

        batch.set(inviteRef, {
          inviteCode,
          workspaceId,
          ownerId: currentUser.uid,
          workspaceName: trimmedName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(userWsRef, {
          workspaceId,
          userId: currentUser.uid,
          name: trimmedName,
          role: 'owner',
          ownerDisplayName: displayName,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        persistActiveWorkspaceId(workspaceId);
        await refreshWorkspaces();
        setFeedback({ kind: 'ok', text: `Created workspace "${trimmedName}".` });
        return true;
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.CREATE, wsPath);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [persistActiveWorkspaceId, refreshWorkspaces],
  );

  const joinWorkspaceByInviteCode = useCallback(
    async (rawCode: string): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser) return false;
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
          await loadWorkspaceDetails(workspaceId, currentUser);
          setFeedback({ kind: 'info', text: `You are already a member of "${workspaceName}".` });
          return true;
        }

        const displayName = safeDisplayName(currentUser);
        const batch = writeBatch(db);
        const memberRef = doc(db, 'workspaces', workspaceId, 'members', currentUser.uid);
        const userWsRef = doc(db, 'users', currentUser.uid, 'workspaces', workspaceId);

        const memberData: Record<string, unknown> = {
          uid: currentUser.uid,
          workspaceId,
          displayName,
          role: 'editor',
          inviteCodeUsed: code,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (currentUser.photoURL && currentUser.photoURL.length <= 500) {
          memberData.photoURL = currentUser.photoURL;
        }
        batch.set(memberRef, memberData);

        batch.set(userWsRef, {
          workspaceId,
          userId: currentUser.uid,
          name: workspaceName,
          role: 'editor',
          ownerDisplayName: 'Workspace Owner',
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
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
    [loadWorkspaceDetails, persistActiveWorkspaceId, refreshWorkspaces, workspaces],
  );

  const updateWorkspaceMeta = useCallback(
    async (input: { name: string; description?: string }): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !activeWorkspace || activeWorkspace.ownerId !== currentUser.uid) return false;
      const trimmedName = input.name.trim().slice(0, 80);
      if (!trimmedName) {
        setFeedback({ kind: 'err', text: 'Workspace name cannot be empty.' });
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
        setFeedback({ kind: 'ok', text: 'Workspace details updated.' });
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
        setFeedback({ kind: 'ok', text: 'Member removed from workspace.' });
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
        setFeedback({ kind: 'ok', text: 'Left workspace.' });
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
        const batch = writeBatch(db);
        if (activeWorkspace.inviteCode) {
          batch.delete(doc(db, 'workspaceInvites', activeWorkspace.inviteCode));
        }
        const stateSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'state', 'current'));
        if (stateSnap.exists()) {
          batch.delete(doc(db, 'workspaces', workspaceId, 'state', 'current'));
        }
        for (const mem of members) {
          batch.delete(doc(db, 'workspaces', workspaceId, 'members', mem.uid));
        }
        batch.delete(doc(db, 'workspaces', workspaceId));
        batch.delete(doc(db, 'users', currentUser.uid, 'workspaces', workspaceId));
        await batch.commit();

        if (activeWorkspaceId === workspaceId) {
          persistActiveWorkspaceId(null);
        }
        await refreshWorkspaces();
        setFeedback({ kind: 'ok', text: `Deleted workspace "${activeWorkspace.name}".` });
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
    [activeWorkspace, activeWorkspaceId, members, persistActiveWorkspaceId, refreshWorkspaces],
  );

  const pushLocalStateToCloud = useCallback(async (): Promise<boolean> => {
    if (!auth || !db) return false;
    const currentUser = auth.currentUser;
    if (!currentUser || !activeWorkspace) return false;
    if (activeRole === 'viewer') {
      setFeedback({ kind: 'err', text: 'Viewers cannot push changes to this workspace.' });
      return false;
    }

    const snapshot = exportTournamentDbJson();
    const payload = buildSafeCloudPayload(snapshot, activeWorkspace.workspaceId, currentUser);
    const bytes = estimateByteSize(payload);
    if (bytes > MAX_DOC_BYTES) {
      setFeedback({
        kind: 'err',
        text: `Snapshot is too large for cloud sync (${Math.round(bytes / 1024)} KB). Remove oversized inline data before syncing.`,
      });
      return false;
    }

    const statePath = `workspaces/${activeWorkspace.workspaceId}/state/current`;
    setIsBusy(true);
    setFeedback(null);
    try {
      const ref = doc(db, 'workspaces', activeWorkspace.workspaceId, 'state', 'current');
      const existingSnap = await getDoc(ref);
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
      const nowMs = Date.now();
      lastAppliedStateMsRef.current = nowMs;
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
        updatedAtMs: nowMs,
        payload,
      });
      setFeedback({
        kind: 'ok',
        text: `Pushed local state to "${activeWorkspace.name}" (${Array.isArray(payload.teams) ? payload.teams.length : 0} teams · ${Array.isArray(payload.players) ? payload.players.length : 0} players).`,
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
      setIsBusy(false);
    }
  }, [activeRole, activeWorkspace, exportTournamentDbJson]);

  const pullCloudStateToLocal = useCallback(
    async (silent = false): Promise<boolean> => {
      if (!auth || !db) return false;
      const currentUser = auth.currentUser;
      if (!currentUser || !activeWorkspace) return false;
      const statePath = `workspaces/${activeWorkspace.workspaceId}/state/current`;
      setIsBusy(true);
      if (!silent) setFeedback(null);
      try {
        const snap = await getDoc(doc(db, 'workspaces', activeWorkspace.workspaceId, 'state', 'current'));
        if (!snap.exists()) {
          setFeedback({ kind: 'info', text: 'No cloud snapshot has been pushed to this workspace yet.' });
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
          updatedAtMs,
          payload: s,
        });
        lastAppliedStateMsRef.current = updatedAtMs || Date.now();
        return await applyCloudPayloadToLocal(s, silent);
      } catch (err) {
        setFeedback({ kind: 'err', text: extractFirestoreUserMessage(err) });
        try {
          handleFirestoreError(err, OperationType.GET, statePath);
        } catch {
          // logged
        }
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [activeWorkspace, applyCloudPayloadToLocal],
  );

  const value = useMemo<TeamWorkspaceContextValue>(
    () => ({
      isCloudConfigured: isFirebaseConfigured,
      missingConfigKeys: missingFirebaseEnvKeys,
      authReady,
      user,
      isSigningIn,
      isBusy,
      feedback,
      clearFeedback,
      workspaces,
      activeWorkspaceId,
      activeWorkspace,
      activeRole,
      members,
      cloudState,
      autoSyncEnabled,
      setAutoSyncEnabled,
      lastSyncedAtMs,
      signInWithGoogle,
      signOutWorkspace,
      refreshWorkspaces,
      selectWorkspace,
      createWorkspace,
      joinWorkspaceByInviteCode,
      updateWorkspaceMeta,
      rotateInviteCode,
      updateMemberRole,
      removeMember,
      leaveWorkspace,
      deleteWorkspace,
      pushLocalStateToCloud,
      pullCloudStateToLocal,
    }),
    [
      activeRole,
      activeWorkspace,
      activeWorkspaceId,
      authReady,
      autoSyncEnabled,
      clearFeedback,
      cloudState,
      createWorkspace,
      deleteWorkspace,
      feedback,
      isBusy,
      isSigningIn,
      joinWorkspaceByInviteCode,
      lastSyncedAtMs,
      leaveWorkspace,
      members,
      pullCloudStateToLocal,
      pushLocalStateToCloud,
      refreshWorkspaces,
      removeMember,
      rotateInviteCode,
      selectWorkspace,
      setAutoSyncEnabled,
      signInWithGoogle,
      signOutWorkspace,
      updateMemberRole,
      updateWorkspaceMeta,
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

function queryLimit(colRef: ReturnType<typeof collection>, maxDocs: number) {
  return query(colRef, limit(maxDocs));
}
