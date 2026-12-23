import type { MatchHistoryDatabase, StageXDatabaseSnapshot } from '../types/stagex';
import { DEFAULT_TOURNAMENT } from './defaultData';

const IDB_NAME = 'stagex_client_db';
const IDB_VERSION = 1;
const IDB_STORE = 'kv';

export const IDB_KEYS = {
  ACTIVE_SNAPSHOT: 'active_snapshot_v1',
  MATCH_HISTORY: 'match_history_v1',
  SHARED_PREFERENCES: 'shared_preferences_v1',
} as const;

export interface IndexedDbSnapshotMirror {
  snapshot: StageXDatabaseSnapshot;
  savedAtMs: number;
}

function getIndexedDbFactory(): IDBFactory | null {
  if (typeof globalThis === 'undefined') return null;
  const candidate = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  return candidate && typeof candidate.open === 'function' ? candidate : null;
}

function openStageXIndexedDb(): Promise<IDBDatabase | null> {
  const idb = getIndexedDbFactory();
  if (!idb) return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const request = idb.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbGetValue<T>(key: string): Promise<T | null> {
  const db = await openStageXIndexedDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
      resolve(null);
    }
  });
}

export async function idbSetValue<T>(key: string, value: T): Promise<void> {
  const db = await openStageXIndexedDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
      resolve();
    }
  });
}

export async function idbDeleteValue(key: string): Promise<void> {
  const db = await openStageXIndexedDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
      resolve();
    }
  });
}

export async function saveSnapshotMirrorToIndexedDb(
  snapshot: StageXDatabaseSnapshot,
): Promise<void> {
  const entry: IndexedDbSnapshotMirror = {
    snapshot,
    savedAtMs: Date.now(),
  };
  await idbSetValue(IDB_KEYS.ACTIVE_SNAPSHOT, entry);
}

export async function loadSnapshotMirrorFromIndexedDb(): Promise<IndexedDbSnapshotMirror | null> {
  const entry = await idbGetValue<IndexedDbSnapshotMirror>(IDB_KEYS.ACTIVE_SNAPSHOT);
  if (
    !entry ||
    typeof entry !== 'object' ||
    !entry.snapshot ||
    !Array.isArray(entry.snapshot.teams) ||
    !Array.isArray(entry.snapshot.players)
  ) {
    return null;
  }
  return entry;
}

export async function saveMatchHistoryMirrorToIndexedDb(
  history: MatchHistoryDatabase,
): Promise<void> {
  await idbSetValue(IDB_KEYS.MATCH_HISTORY, history);
}

export async function loadMatchHistoryMirrorFromIndexedDb(): Promise<MatchHistoryDatabase | null> {
  const loaded = await idbGetValue<MatchHistoryDatabase>(IDB_KEYS.MATCH_HISTORY);
  if (!loaded || typeof loaded !== 'object') return null;
  return loaded;
}

/**
 * Returns true if the snapshot contains real user-authored tournament, roster,
 * branding, audio, or match configuration beyond untouched factory defaults.
 */
export function hasUserContentInSnapshot(
  snapshot: StageXDatabaseSnapshot | null | undefined,
): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false;

  if (Array.isArray(snapshot.teams) && snapshot.teams.length > 0) return true;
  if (Array.isArray(snapshot.players) && snapshot.players.length > 0) return true;
  if (Array.isArray(snapshot.fixtures) && snapshot.fixtures.length > 0) return true;
  if (snapshot.activeFixtureId) return true;

  const tName = (snapshot.tournament?.name || '').trim();
  const tSeason = (snapshot.tournament?.season || '').trim();
  if (tName && tName !== DEFAULT_TOURNAMENT.name) return true;
  if (tSeason && tSeason !== DEFAULT_TOURNAMENT.season) return true;
  if (Array.isArray(snapshot.tournament?.groups) && snapshot.tournament.groups.length > 0) {
    return true;
  }

  const b = snapshot.branding;
  if (b) {
    if (
      (b.organizerLogoUrl || '').trim() ||
      (b.sponsorLogoUrl || '').trim() ||
      (Array.isArray(b.sponsorLogos) && b.sponsorLogos.length > 0) ||
      (b.keyArtUrl || '').trim() ||
      (b.masterHudBgUrl || '').trim() ||
      (b.verticalRailSceneBgUrl || '').trim() ||
      (b.trophyIconUrl || '').trim() ||
      (b.brollVideoUrl || '').trim() ||
      (Array.isArray(b.brollPlaylist) && b.brollPlaylist.length > 0)
    ) {
      return true;
    }
  }

  if (Array.isArray(snapshot.audioConfig?.tracks) && snapshot.audioConfig.tracks.length > 0) {
    return true;
  }
  if ((snapshot.audioConfig?.stingerVideoUrl || '').trim()) {
    return true;
  }

  const mc = snapshot.matchConfig;
  if (mc) {
    if (
      (mc.teamAId || '').trim() ||
      (mc.teamBId || '').trim() ||
      (mc.teamASeriesScore ?? 0) > 0 ||
      (mc.teamBSeriesScore ?? 0) > 0 ||
      (Array.isArray(mc.vetoSteps) && mc.vetoSteps.length > 0)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Guards server `./db` against being overwritten by a fresh/empty browser tab.
 * Client->server bootstrap is allowed ONLY when `/api/state` succeeded with `hasData: false`
 * AND the local client genuinely holds user-created state.
 */
export function shouldBootstrapServerFromClient(params: {
  serverHasData: boolean;
  serverFetchSucceeded: boolean;
  localSnapshot: StageXDatabaseSnapshot | null | undefined;
}): boolean {
  if (!params.serverFetchSucceeded) return false;
  if (params.serverHasData) return false;
  return hasUserContentInSnapshot(params.localSnapshot);
}
