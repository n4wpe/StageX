import type {
  MatchHistoryDatabase,
  StageXDatabaseSnapshot,
  TournamentProfileMode,
  TournamentProfileRecord,
  TournamentProfileSummary,
} from '../types/stagex';
import {
  DEFAULT_ACTIVE_7_MAPS,
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_FIXTURES_SCENE,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_OVERLAY_FLAGS,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TOURNAMENT,
} from './defaultData';
import { createEmptyMatchHistoryDatabase } from './matchHistoryTracker';

const SAFE_PROFILE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/;

export function isValidTournamentProfileId(id: string | null | undefined): boolean {
  if (typeof id !== 'string') return false;
  return SAFE_PROFILE_ID_RE.test(id.trim());
}

export function createTournamentProfileId(name: string, nowMs = Date.now()): string {
  const slug = (name || 'tournament')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const rand = Math.random().toString(36).slice(2, 6);
  const base = slug || 'tournament';
  return `prof-${base}-${nowMs.toString(36)}-${rand}`.slice(0, 64);
}

export function cloneSnapshotDeep(snapshot: StageXDatabaseSnapshot): StageXDatabaseSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as StageXDatabaseSnapshot;
}

export function resolveProfileLogoUrl(snapshot: StageXDatabaseSnapshot): string {
  const b = snapshot.branding;
  return (
    (b?.keyArtUrl || '').trim() ||
    (b?.organizerLogoUrl || '').trim() ||
    (b?.trophyIconUrl || '').trim() ||
    ''
  );
}

export function summarizeTournamentProfile(
  record: Pick<
    TournamentProfileRecord,
    'id' | 'name' | 'description' | 'snapshot' | 'createdAt' | 'updatedAt'
  >,
): TournamentProfileSummary {
  const snap = record.snapshot;
  const tournament = snap?.tournament ?? DEFAULT_TOURNAMENT;
  return {
    id: record.id,
    name: (record.name || tournament.name || 'Untitled Tournament').trim(),
    description: (record.description || '').trim(),
    tournamentName: (tournament.name || '').trim(),
    season: (tournament.season || '').trim(),
    location: (tournament.location || '').trim(),
    format: tournament.format ?? DEFAULT_TOURNAMENT.format,
    teamCount: Array.isArray(snap?.teams) ? snap.teams.length : 0,
    playerCount: Array.isArray(snap?.players) ? snap.players.length : 0,
    fixtureCount: Array.isArray(snap?.fixtures) ? snap.fixtures.length : 0,
    groupCount: Array.isArray(tournament.groups) ? tournament.groups.length : 0,
    logoUrl: resolveProfileLogoUrl(snap),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function buildTournamentProfileSnapshot(params: {
  name: string;
  mode: TournamentProfileMode;
  currentSnapshot?: StageXDatabaseSnapshot | null;
  nowIso?: string;
}): { snapshot: StageXDatabaseSnapshot; matchHistory: MatchHistoryDatabase } {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const cleanName = params.name.trim() || 'New Tournament';
  const tournamentId = `tourn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  if (params.mode === 'clone_current' && params.currentSnapshot) {
    const cloned = cloneSnapshotDeep(params.currentSnapshot);
    cloned.exportedAt = nowIso;
    cloned.tournament = {
      ...cloned.tournament,
      id: tournamentId,
      name: cleanName,
    };
    cloned.branding = {
      ...cloned.branding,
      tournamentTitle: cleanName,
    };
    return {
      snapshot: cloned,
      matchHistory: createEmptyMatchHistoryDatabase(),
    };
  }

  const preserveDirectory =
    params.mode === 'directory_only' && Boolean(params.currentSnapshot);
  const carriedTeams = preserveDirectory
    ? cloneSnapshotDeep(params.currentSnapshot!).teams
    : [];
  const carriedPlayers = preserveDirectory
    ? cloneSnapshotDeep(params.currentSnapshot!).players
    : [];

  const freshSnapshot: StageXDatabaseSnapshot = {
    version: 2,
    exportedAt: nowIso,
    tournament: {
      ...DEFAULT_TOURNAMENT,
      id: tournamentId,
      name: cleanName,
      groups: [],
      activeMapPool: [...DEFAULT_ACTIVE_7_MAPS],
    },
    teams: carriedTeams,
    players: carriedPlayers,
    fixtures: [],
    activeFixtureId: null,
    matchConfig: {
      ...DEFAULT_MATCH_CONFIG,
      vetoSteps: [],
    },
    overlayFlags: { ...DEFAULT_OVERLAY_FLAGS },
    branding: {
      ...DEFAULT_BRANDING,
      tournamentTitle: cleanName,
    },
    breakTimer: { ...DEFAULT_BREAK_TIMER },
    autoDirector: { ...DEFAULT_AUTO_DIRECTOR },
    activeScene: 'IN_GAME_HUD',
    sceneSettings: { ...DEFAULT_SCENE_SETTINGS },
    fixturesScene: { ...DEFAULT_FIXTURES_SCENE },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
  };

  return {
    snapshot: freshSnapshot,
    matchHistory: createEmptyMatchHistoryDatabase(),
  };
}
