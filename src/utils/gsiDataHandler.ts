import type {
  HydratedPlayer,
  HydratedTeamView,
  LiveGrenadeState,
  LiveGsiTelemetry,
  MatchConfig,
  PlayerMetadata,
  RawCs2GsiPayload,
  TeamMetadata,
  WorldVec3,
} from '../types/stagex';
import { normalizeRadarMapName, resolveBombsiteFromPosition } from './radarCalibration';
import {
  type ComputedGsiPlayerStats,
  detectZeroIndexedObserverSlots,
  hydratePlayersAndTeams,
  normalizeHudTeamOrder,
  normalizeObserverSlot,
  parseGsiNumber,
  resolveCanonicalObserverSlot,
} from './stagexLogic';
import { buildPlayerLookupIndex, resolveRegisteredPlayerForLive } from './playerMatcher';

/**
 * Safely parses CS2 GSI coordinate strings (e.g. "-1240.50, 412.18, 64.03"),
 * space-separated strings, 3-element arrays, or { x, y, z } objects into numeric WorldVec3.
 * Returns null when missing or invalid.
 */
export function parseVector3(val: unknown): WorldVec3 | null {
  if (val === undefined || val === null) return null;

  if (Array.isArray(val) && val.length >= 3) {
    const x = Number(val[0]);
    const y = Number(val[1]);
    const z = Number(val[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return { x, y, z };
    }
    return null;
  }

  if (typeof val === 'object') {
    const obj = val as { x?: unknown; y?: unknown; z?: unknown };
    const x = typeof obj.x === 'string' ? Number.parseFloat(obj.x) : Number(obj.x);
    const y = typeof obj.y === 'string' ? Number.parseFloat(obj.y) : Number(obj.y);
    const z = typeof obj.z === 'string' ? Number.parseFloat(obj.z) : Number(obj.z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return { x, y, z };
    }
    return null;
  }

  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const parts = trimmed
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((part) => Number.parseFloat(part));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return { x: parts[0], y: parts[1], z: parts[2] };
    }
  }

  return null;
}

/**
 * Converts a raw CS2 GSI grenades dictionary (`Record<string, RawGsiGrenade>`)
 * into a normalized `LiveGrenadeState[]` array using `parseVector3`.
 */
export function parseGrenadesDictionary(
  rawGrenades: RawCs2GsiPayload['grenades'],
): LiveGrenadeState[] {
  if (!rawGrenades || typeof rawGrenades !== 'object') return [];
  const entries = Array.isArray(rawGrenades)
    ? rawGrenades.map((g, idx) => [String(idx), g] as const)
    : Object.entries(rawGrenades);

  const result: LiveGrenadeState[] = [];
  for (const [id, g] of entries) {
    if (!g || !g.type) continue;
    const rawType = String(g.type).trim().toLowerCase().replace(/^weapon_/, '');
    let type: LiveGrenadeState['type'] | null = null;
    let subType: LiveGrenadeState['subType'] | undefined;
    if (rawType === 'smoke' || rawType === 'smokegrenade') type = 'smoke';
    else if (rawType === 'inferno') type = 'inferno';
    else if (
      rawType === 'firebomb' ||
      rawType === 'molotov' ||
      rawType === 'incgrenade' ||
      rawType === 'incendiarygrenade' ||
      rawType === 'incendiary'
    ) {
      type = 'firebomb';
      if (
        rawType === 'incgrenade' ||
        rawType === 'incendiarygrenade' ||
        rawType === 'incendiary'
      ) {
        subType = 'incgrenade';
      } else if (rawType === 'molotov') {
        subType = 'molotov';
      }
    }
    else if (
      rawType === 'frag' ||
      rawType === 'he' ||
      rawType === 'hegrenade' ||
      rawType === 'hegrenade_projectile' ||
      rawType === 'frag_grenade' ||
      rawType === 'he_grenade'
    ) {
      type = 'he';
    }
    else if (rawType === 'flashbang' || rawType === 'flash') type = 'flash';
    else if (rawType === 'decoy' || rawType === 'decoygrenade') type = 'decoy';
    if (!type) continue;

    const position = parseVector3(g.position) ?? undefined;
    const velocity = parseVector3(g.velocity) ?? undefined;
    const flames = g.flames
      ? Object.values(g.flames)
          .map((v) => parseVector3(v))
          .filter((v): v is WorldVec3 => v !== null)
      : undefined;
    const effectTimeSec =
      g.effecttime !== undefined ? parseGsiNumber(g.effecttime, 0) : undefined;
    const lifetimeSec =
      g.lifetime !== undefined ? parseGsiNumber(g.lifetime, 0) : undefined;

    if (
      type === 'smoke' &&
      effectTimeSec !== undefined &&
      effectTimeSec <= 0 &&
      !velocity &&
      !(lifetimeSec !== undefined && lifetimeSec > 0)
    ) {
      continue;
    }

    if (!position && (!flames || flames.length === 0)) continue;

    result.push({
      id,
      type,
      ...(subType ? { subType } : {}),
      ...(g.owner ? { ownerSteamId64: g.owner } : {}),
      ...(position ? { position } : {}),
      ...(velocity ? { velocity } : {}),
      ...(flames && flames.length > 0 ? { flames } : {}),
      ...(effectTimeSec !== undefined ? { effectTimeSec } : {}),
      ...(lifetimeSec !== undefined ? { lifetimeSec } : {}),
    });
  }
  return result;
}

export interface NormalizedPlayer extends HydratedPlayer {
  /** Canonical 1-based CS2 spectator slot (1..5 CT Left Column, 6..10 T Right Column where 10 === hotkey '0') */
  canonicalSlot: number;
  /** Exact CS2 keyboard hotkey label: '1','2','3','4','5','6','7','8','9','0' */
  hotkeyLabel: string;
  /** Per-round damage dealt (from GSI round_totaldmg or round-start damage baseline delta) */
  roundDamageDealt: number;
  /** Net cash spent since round start ($0 when unchanged) */
  roundSpent: number;
  /** Completed previous round damage dealt (for Round X Freezetime "ROUND [X-1]" Impact Player card) */
  prevRoundDamage: number;
  /** Completed previous round kills (for Round X Freezetime "ROUND [X-1]" Impact Player card) */
  prevRoundKills: number;
  /** True when this player is currently the single observed/spectated player */
  isSpectated: boolean;
  /** Latched death coordinates for the remainder of the current round */
  deathPosition?: WorldVec3;
  /** Increments each time an alive player fires a round from their active weapon */
  shotFiredNonce?: number;
}

export interface NormalizedTeamView extends Omit<HydratedTeamView, 'players'> {
  players: NormalizedPlayer[];
}

export interface NormalizedC4State {
  state: 'planting' | 'planted' | 'defusing' | 'exploded' | 'defused' | null;
  bombPlantedAtMs: number | null;
  bombTotalSeconds?: number;
  bombRemainingSec?: number | null;
  bombSyncedAtMs?: number | null;
  bombPaused?: boolean;
  defuseRemainingSec?: number | null;
  defuseSyncedAtMs?: number | null;
  hostTimescale?: number;
  playerAlias: string | null;
  site: string | null;
  position: WorldVec3 | null;
}

export interface NormalizedHudState {
  /** Team A (configured Match Team A) */
  teamA: NormalizedTeamView;
  /** Team B (configured Match Team B) */
  teamB: NormalizedTeamView;
  /** Screen-left HUD team (honors matchConfig.hudTeamOrder: TEAM_A_LEFT, CT_LEFT, or T_LEFT) */
  leftTeam: NormalizedTeamView;
  /** Screen-right HUD team (honors matchConfig.hudTeamOrder: TEAM_A_LEFT, CT_LEFT, or T_LEFT) */
  rightTeam: NormalizedTeamView;
  /** Current Counter-Terrorist (CT) roster */
  ctTeam: NormalizedTeamView;
  /** Current Terrorist (T) roster */
  tTeam: NormalizedTeamView;
  /** All active players in exact CS2 spectator order 1..10 */
  players1To10: NormalizedPlayer[];
  focusedPlayer: NormalizedPlayer | null;
  focusedSteamId64: string | null;
  c4: NormalizedC4State;
  grenades: LiveGrenadeState[];
  normalizedMapName: string;
  round: LiveGsiTelemetry['round'];
  map: LiveGsiTelemetry['map'];
}

export interface RoundDamageTracker {
  roundKey: string;
  trackerMapName?: string;
  trackerRoundNum?: number;
  startDamageBySteamId: Record<string, number>;
  startKillsBySteamId?: Record<string, number>;
  startMoneyBySteamId?: Record<string, number>;
  prevRoundDamageBySteamId?: Record<string, number>;
  prevRoundKillsBySteamId?: Record<string, number>;
  bankedMatchDamageBySteamId?: Record<string, number>;
  peakRoundDamageBySteamId?: Record<string, number>;
  lastSeenMatchDamageBySteamId?: Record<string, number>;
  lastSeenKillsBySteamId?: Record<string, number>;
  lastSeenAssistsBySteamId?: Record<string, number>;
  completedRoundsCount?: number;
  currentRoundCountedInTotal?: boolean;
  roundCommittedToBank?: boolean;
  deathPositionBySteamId?: Record<string, WorldVec3>;
  lastAlivePositionBySteamId?: Record<string, WorldVec3>;
  lastAmmoBySteamId?: Record<string, number>;
  lastWeaponBySteamId?: Record<string, string>;
  shotFiredNonceBySteamId?: Record<string, number>;
}

export function createInitialRoundDamageTracker(): RoundDamageTracker {
  return {
    roundKey: '',
    trackerMapName: '',
    trackerRoundNum: 0,
    startDamageBySteamId: {},
    startKillsBySteamId: {},
    startMoneyBySteamId: {},
    prevRoundDamageBySteamId: {},
    prevRoundKillsBySteamId: {},
    bankedMatchDamageBySteamId: {},
    peakRoundDamageBySteamId: {},
    lastSeenMatchDamageBySteamId: {},
    lastSeenKillsBySteamId: {},
    lastSeenAssistsBySteamId: {},
    completedRoundsCount: 0,
    currentRoundCountedInTotal: false,
    roundCommittedToBank: false,
    deathPositionBySteamId: {},
    lastAlivePositionBySteamId: {},
    lastAmmoBySteamId: {},
    lastWeaponBySteamId: {},
    shotFiredNonceBySteamId: {},
  };
}

function isFirearmWeapon(weaponName?: string): boolean {
  if (!weaponName) return false;
  const w = weaponName.toLowerCase();
  if (
    w.includes('knife') ||
    w.includes('bayonet') ||
    w.includes('c4') ||
    w.includes('flashbang') ||
    w.includes('smokegrenade') ||
    w.includes('hegrenade') ||
    w.includes('molotov') ||
    w.includes('incgrenade') ||
    w.includes('decoy') ||
    w.includes('grenade') ||
    w.includes('taser') ||
    w.includes('zeus') ||
    w.includes('fists') ||
    w.includes('melee')
  ) {
    return false;
  }
  return true;
}

/**
 * Tracks per-round damage baseline, death coordinates, AND weapon firing events across GSI updates so:
 * - Dead-card ROUND DAMAGE accurately displays damage dealt this round
 * - Dead player X markers persist at exact death coordinates for the rest of the round
 * - Minimap renders live gunshot muzzle flashes & directional tracers when ammoClip decreases
 */
export function advanceRoundDamageTracker(
  prevTracker: RoundDamageTracker,
  prevLive: LiveGsiTelemetry,
  nextLive: LiveGsiTelemetry,
): RoundDamageTracker {
  const nextMapName = (nextLive.map.name ?? '').trim().toLowerCase();
  const prevTrackerMap = (prevTracker.trackerMapName ?? '').trim().toLowerCase();
  const nextRoundNum = Math.max(0, Math.round(nextLive.map.round ?? 0));
  const nextTotalScore = Math.max(
    0,
    Math.round((nextLive.map.ctScore ?? 0) + (nextLive.map.tScore ?? 0)),
  );
  const nextKey = `${nextLive.map.name}:${nextRoundNum}:${nextTotalScore}`;
  const isWarmup = nextLive.map.phase === 'warmup';
  const isFreshZeroMatchReset =
    nextTotalScore === 0 &&
    nextRoundNum === 0 &&
    (isWarmup || nextLive.round.phase === 'freezetime') &&
    (prevTracker.completedRoundsCount ?? 0) > 0 &&
    Object.values(prevTracker.lastSeenKillsBySteamId ?? {}).every((k) => k === 0) === false &&
    nextLive.players.every((p) => (p.kills ?? 0) === 0 && (p.deaths ?? 0) === 0);
  const isMapChanged =
    prevTrackerMap !== '' && nextMapName !== '' && prevTrackerMap !== nextMapName;
  const isBackwardReset =
    (prevTracker.trackerRoundNum ?? 0) > nextRoundNum && nextRoundNum === 0 && nextTotalScore === 0;

  if (isMapChanged || isFreshZeroMatchReset || isBackwardReset) {
    const startDamageBySteamId: Record<string, number> = {};
    const startKillsBySteamId: Record<string, number> = {};
    const startMoneyBySteamId: Record<string, number> = {};
    const lastAlivePositionBySteamId: Record<string, WorldVec3> = {};
    const lastAmmoBySteamId: Record<string, number> = {};
    const lastWeaponBySteamId: Record<string, string> = {};
    const lastSeenMatchDamageBySteamId: Record<string, number> = {};
    const lastSeenKillsBySteamId: Record<string, number> = {};
    const lastSeenAssistsBySteamId: Record<string, number> = {};
    for (const p of nextLive.players) {
      startDamageBySteamId[p.steamId64] = p.damage ?? 0;
      startKillsBySteamId[p.steamId64] = p.kills ?? 0;
      startMoneyBySteamId[p.steamId64] = p.money ?? 0;
      lastAmmoBySteamId[p.steamId64] = p.ammoClip ?? 0;
      lastWeaponBySteamId[p.steamId64] = p.activeWeapon ?? '';
      lastSeenMatchDamageBySteamId[p.steamId64] = p.damage ?? 0;
      lastSeenKillsBySteamId[p.steamId64] = p.kills ?? 0;
      lastSeenAssistsBySteamId[p.steamId64] = p.assists ?? 0;
      if (p.isAlive && p.position) {
        lastAlivePositionBySteamId[p.steamId64] = p.position;
      }
    }
    return {
      roundKey: nextKey,
      trackerMapName: nextMapName,
      trackerRoundNum: nextRoundNum,
      startDamageBySteamId,
      startKillsBySteamId,
      startMoneyBySteamId,
      prevRoundDamageBySteamId: {},
      prevRoundKillsBySteamId: {},
      bankedMatchDamageBySteamId: {},
      peakRoundDamageBySteamId: {},
      lastSeenMatchDamageBySteamId,
      lastSeenKillsBySteamId,
      lastSeenAssistsBySteamId,
      completedRoundsCount: 0,
      currentRoundCountedInTotal: false,
      roundCommittedToBank: false,
      deathPositionBySteamId: {},
      lastAlivePositionBySteamId,
      lastAmmoBySteamId,
      lastWeaponBySteamId,
      shotFiredNonceBySteamId: {},
    };
  }

  const commitCompletedRound = (
    baseTracker: RoundDamageTracker,
    prevState: LiveGsiTelemetry,
    nextState: LiveGsiTelemetry,
  ) => {
    const nextCompletedDmg: Record<string, number> = {};
    const nextCompletedKills: Record<string, number> = {};
    const nextBanked: Record<string, number> = {
      ...(baseTracker.bankedMatchDamageBySteamId ?? {}),
    };
    const prevById = new Map(prevState.players.map((pl) => [pl.steamId64, pl]));
    const nextById = new Map(nextState.players.map((pl) => [pl.steamId64, pl]));
    const allIds = new Set([
      ...prevById.keys(),
      ...nextById.keys(),
      ...Object.keys(baseTracker.peakRoundDamageBySteamId ?? {}),
    ]);

    for (const steamId of allIds) {
      const prevP = prevById.get(steamId);
      const nextP = nextById.get(steamId);
      const baselineDmg = baseTracker.startDamageBySteamId[steamId] ?? prevP?.damage ?? 0;
      const baselineKills = baseTracker.startKillsBySteamId?.[steamId] ?? prevP?.kills ?? 0;

      const peakTotalDmg = Math.max(prevP?.damage ?? 0, nextP?.damage ?? 0);
      const explicitRoundDmg = Math.max(
        prevP?.roundDamage ?? 0,
        nextState.round.phase === 'freezetime' ? 0 : nextP?.roundDamage ?? 0,
        baseTracker.peakRoundDamageBySteamId?.[steamId] ?? 0,
      );
      const deltaMatchDmg = Math.max(0, Math.round(peakTotalDmg - baselineDmg));
      const resolvedCompletedDmg =
        explicitRoundDmg > 0 ? Math.round(explicitRoundDmg) : deltaMatchDmg;

      nextCompletedDmg[steamId] = resolvedCompletedDmg;
      if (resolvedCompletedDmg > 0) {
        nextBanked[steamId] = (nextBanked[steamId] ?? 0) + resolvedCompletedDmg;
      }

      const peakTotalKills = Math.max(prevP?.kills ?? 0, nextP?.kills ?? 0);
      const explicitRoundKills = Math.max(prevP?.roundKills ?? 0, nextP?.roundKills ?? 0);
      nextCompletedKills[steamId] =
        explicitRoundKills > 0
          ? Math.round(explicitRoundKills)
          : Math.max(0, Math.round(peakTotalKills - baselineKills));
    }

    return {
      prevRoundDamageBySteamId: nextCompletedDmg,
      prevRoundKillsBySteamId: nextCompletedKills,
      bankedMatchDamageBySteamId: nextBanked,
      completedRoundsCount: (baseTracker.completedRoundsCount ?? 0) + 1,
    };
  };

  const isEnteringNewRound =
    prevTracker.roundKey === '' ||
    (nextLive.round.phase === 'freezetime' && prevLive.round.phase !== 'freezetime') ||
    ((prevTracker.roundKey !== nextKey || (prevTracker.trackerRoundNum ?? 0) !== nextRoundNum) &&
      nextLive.round.phase !== 'over');

  if (isEnteringNewRound || Object.keys(prevTracker.startDamageBySteamId).length === 0) {
    let prevRoundDamageBySteamId: Record<string, number> = {
      ...(prevTracker.prevRoundDamageBySteamId ?? {}),
    };
    let prevRoundKillsBySteamId: Record<string, number> = {
      ...(prevTracker.prevRoundKillsBySteamId ?? {}),
    };
    let nextBankedMatchDamage: Record<string, number> = {
      ...(prevTracker.bankedMatchDamageBySteamId ?? {}),
    };
    let nextCompletedRounds = prevTracker.completedRoundsCount ?? 0;

    const shouldCommitSkippedRound =
      prevTracker.roundKey !== '' &&
      !prevTracker.roundCommittedToBank &&
      prevLive.map.phase !== 'warmup' &&
      !isWarmup &&
      (prevLive.round.phase === 'live' || prevLive.round.phase === 'over');

    if (shouldCommitSkippedRound) {
      const committed = commitCompletedRound(prevTracker, prevLive, nextLive);
      prevRoundDamageBySteamId = committed.prevRoundDamageBySteamId;
      prevRoundKillsBySteamId = committed.prevRoundKillsBySteamId;
      nextBankedMatchDamage = committed.bankedMatchDamageBySteamId;
      nextCompletedRounds = committed.completedRoundsCount;
    }

    const startDamageBySteamId: Record<string, number> = {};
    const startKillsBySteamId: Record<string, number> = {};
    const startMoneyBySteamId: Record<string, number> = {};
    const peakRoundDamageBySteamId: Record<string, number> = {};
    const lastSeenMatchDamageBySteamId: Record<string, number> = {
      ...(prevTracker.lastSeenMatchDamageBySteamId ?? {}),
    };
    const lastSeenKillsBySteamId: Record<string, number> = {
      ...(prevTracker.lastSeenKillsBySteamId ?? {}),
    };
    const lastSeenAssistsBySteamId: Record<string, number> = {
      ...(prevTracker.lastSeenAssistsBySteamId ?? {}),
    };
    const lastAlivePositionBySteamId: Record<string, WorldVec3> = {};
    const lastAmmoBySteamId: Record<string, number> = {};
    const lastWeaponBySteamId: Record<string, string> = {};
    const shotFiredNonceBySteamId: Record<string, number> = {
      ...(prevTracker.shotFiredNonceBySteamId ?? {}),
    };
    for (const p of nextLive.players) {
      startDamageBySteamId[p.steamId64] = p.damage ?? 0;
      startKillsBySteamId[p.steamId64] = p.kills ?? 0;
      startMoneyBySteamId[p.steamId64] = p.money ?? 0;
      lastSeenMatchDamageBySteamId[p.steamId64] = p.damage ?? 0;
      lastSeenKillsBySteamId[p.steamId64] = p.kills ?? 0;
      lastSeenAssistsBySteamId[p.steamId64] = p.assists ?? 0;
      if (!isWarmup && nextLive.round.phase !== 'freezetime' && nextLive.round.phase !== 'over') {
        const initPeak =
          typeof p.roundDamage === 'number' && Number.isFinite(p.roundDamage) && p.roundDamage > 0
            ? Math.round(p.roundDamage)
            : 0;
        if (initPeak > 0) {
          peakRoundDamageBySteamId[p.steamId64] = initPeak;
        }
      }
      lastAmmoBySteamId[p.steamId64] = p.ammoClip ?? 0;
      lastWeaponBySteamId[p.steamId64] = p.activeWeapon ?? '';
      if (p.isAlive && p.position) {
        lastAlivePositionBySteamId[p.steamId64] = p.position;
      }
    }
    return {
      roundKey: nextKey,
      trackerMapName: nextMapName || prevTrackerMap,
      trackerRoundNum: nextRoundNum,
      startDamageBySteamId,
      startKillsBySteamId,
      startMoneyBySteamId,
      prevRoundDamageBySteamId,
      prevRoundKillsBySteamId,
      bankedMatchDamageBySteamId: nextBankedMatchDamage,
      peakRoundDamageBySteamId,
      lastSeenMatchDamageBySteamId,
      lastSeenKillsBySteamId,
      lastSeenAssistsBySteamId,
      completedRoundsCount: nextCompletedRounds,
      currentRoundCountedInTotal: nextLive.round.phase === 'over',
      roundCommittedToBank: nextLive.round.phase === 'over',
      deathPositionBySteamId: {},
      lastAlivePositionBySteamId,
      lastAmmoBySteamId,
      lastWeaponBySteamId,
      shotFiredNonceBySteamId,
    };
  }

  let mutated = prevTracker.roundKey !== nextKey;
  const nextDmgMap = { ...prevTracker.startDamageBySteamId };
  const nextStartKillsMap = { ...(prevTracker.startKillsBySteamId ?? {}) };
  const nextStartMoneyMap = { ...(prevTracker.startMoneyBySteamId ?? {}) };
  let nextPrevRoundDmgMap = { ...(prevTracker.prevRoundDamageBySteamId ?? {}) };
  let nextPrevRoundKillsMap = { ...(prevTracker.prevRoundKillsBySteamId ?? {}) };
  let nextBankedMatchDmgMap = { ...(prevTracker.bankedMatchDamageBySteamId ?? {}) };
  let nextPeakRoundDamageMap = { ...(prevTracker.peakRoundDamageBySteamId ?? {}) };
  const nextLastMatchDmgMap = { ...(prevTracker.lastSeenMatchDamageBySteamId ?? {}) };
  const nextLastKillsMap = { ...(prevTracker.lastSeenKillsBySteamId ?? {}) };
  const nextLastAssistsMap = { ...(prevTracker.lastSeenAssistsBySteamId ?? {}) };
  let nextCompletedRounds = prevTracker.completedRoundsCount ?? 0;
  let nextCurrentCounted = prevTracker.currentRoundCountedInTotal ?? false;
  let nextRoundCommitted = prevTracker.roundCommittedToBank ?? false;
  const nextDeathMap = { ...(prevTracker.deathPositionBySteamId ?? {}) };
  const nextLastAliveMap = { ...(prevTracker.lastAlivePositionBySteamId ?? {}) };
  const nextAmmoMap = { ...(prevTracker.lastAmmoBySteamId ?? {}) };
  const nextWeaponMap = { ...(prevTracker.lastWeaponBySteamId ?? {}) };
  const nextShotNonceMap = { ...(prevTracker.shotFiredNonceBySteamId ?? {}) };

  if (!isWarmup && nextLive.round.phase === 'over' && !nextRoundCommitted) {
    const committed = commitCompletedRound(prevTracker, prevLive, nextLive);
    nextPrevRoundDmgMap = committed.prevRoundDamageBySteamId;
    nextPrevRoundKillsMap = committed.prevRoundKillsBySteamId;
    nextBankedMatchDmgMap = committed.bankedMatchDamageBySteamId;
    nextCompletedRounds = committed.completedRoundsCount;
    nextPeakRoundDamageMap = {};
    nextCurrentCounted = true;
    nextRoundCommitted = true;
    mutated = true;
  }

  for (const p of nextLive.players) {
    if (nextDmgMap[p.steamId64] === undefined) {
      nextDmgMap[p.steamId64] = p.damage ?? 0;
      mutated = true;
    }
    if (nextStartKillsMap[p.steamId64] === undefined) {
      nextStartKillsMap[p.steamId64] = p.kills ?? 0;
      mutated = true;
    }
    const curMoney = p.money ?? 0;
    if (
      nextStartMoneyMap[p.steamId64] === undefined ||
      (nextLive.round.phase === 'freezetime' && curMoney > nextStartMoneyMap[p.steamId64])
    ) {
      nextStartMoneyMap[p.steamId64] = curMoney;
      mutated = true;
    }

    if (!isWarmup && nextLive.round.phase !== 'freezetime' && !nextRoundCommitted) {
      const prevPeak = nextPeakRoundDamageMap[p.steamId64] ?? 0;
      const curMatchDmg = Math.max(0, Math.round(p.damage ?? 0));
      const startMatchDmg = nextDmgMap[p.steamId64] ?? 0;
      const prevKills = nextLastKillsMap[p.steamId64] ?? (p.kills ?? 0);
      const prevAssists = nextLastAssistsMap[p.steamId64] ?? (p.assists ?? 0);
      const curKills = Math.max(0, Math.round(p.kills ?? 0));
      const curAssists = Math.max(0, Math.round(p.assists ?? 0));

      let nextPeak = prevPeak;
      if (typeof p.roundDamage === 'number' && Number.isFinite(p.roundDamage) && p.roundDamage > 0) {
        nextPeak = Math.max(prevPeak, Math.round(p.roundDamage));
      } else if (curMatchDmg > startMatchDmg) {
        nextPeak = Math.max(prevPeak, Math.round(curMatchDmg - startMatchDmg));
      } else if (
        p.roundDamage === undefined &&
        curMatchDmg === 0 &&
        (curKills > prevKills || curAssists > prevAssists)
      ) {
        const dK = Math.max(0, curKills - prevKills);
        const dA = Math.max(0, curAssists - prevAssists);
        nextPeak = prevPeak + dK * 85 + dA * 35;
      }

      if (nextPeak !== prevPeak) {
        nextPeakRoundDamageMap[p.steamId64] = nextPeak;
        mutated = true;
      }
      if (nextLastMatchDmgMap[p.steamId64] !== curMatchDmg) {
        nextLastMatchDmgMap[p.steamId64] = curMatchDmg;
        mutated = true;
      }
      if (nextLastKillsMap[p.steamId64] !== curKills) {
        nextLastKillsMap[p.steamId64] = curKills;
        mutated = true;
      }
      if (nextLastAssistsMap[p.steamId64] !== curAssists) {
        nextLastAssistsMap[p.steamId64] = curAssists;
        mutated = true;
      }
    }

    const prevAmmo = nextAmmoMap[p.steamId64];
    const prevWep = nextWeaponMap[p.steamId64];
    const hasNumericAmmo = typeof p.ammoClip === 'number' && Number.isFinite(p.ammoClip) && p.ammoClip >= 0;
    const curAmmo = hasNumericAmmo ? p.ammoClip! : prevAmmo ?? 0;
    const curWep = p.activeWeapon ?? '';
    const isLivePlay = nextLive.round.phase !== 'freezetime' && nextLive.map.phase !== 'warmup';

    if (
      p.isAlive &&
      isLivePlay &&
      hasNumericAmmo &&
      isFirearmWeapon(curWep) &&
      prevWep === curWep &&
      typeof prevAmmo === 'number' &&
      curAmmo < prevAmmo
    ) {
      nextShotNonceMap[p.steamId64] = (nextShotNonceMap[p.steamId64] ?? 0) + 1;
      mutated = true;
    }
    if (hasNumericAmmo && prevAmmo !== curAmmo) {
      nextAmmoMap[p.steamId64] = curAmmo;
      mutated = true;
    }
    if (prevWep !== curWep) {
      nextWeaponMap[p.steamId64] = curWep;
      mutated = true;
    }

    if (p.isAlive) {
      if (p.position) {
        const prevPos = nextLastAliveMap[p.steamId64];
        if (!prevPos || prevPos.x !== p.position.x || prevPos.y !== p.position.y || prevPos.z !== p.position.z) {
          nextLastAliveMap[p.steamId64] = p.position;
          mutated = true;
        }
      }
      if (nextDeathMap[p.steamId64]) {
        delete nextDeathMap[p.steamId64];
        mutated = true;
      }
    } else if (!nextDeathMap[p.steamId64]) {
      const latchedPos = p.position ?? nextLastAliveMap[p.steamId64];
      if (latchedPos) {
        nextDeathMap[p.steamId64] = latchedPos;
        mutated = true;
      }
    }
  }

  return mutated
    ? {
        ...prevTracker,
        roundKey: nextKey,
        trackerMapName: nextMapName || prevTrackerMap,
        trackerRoundNum: nextRoundNum,
        startDamageBySteamId: nextDmgMap,
        startKillsBySteamId: nextStartKillsMap,
        startMoneyBySteamId: nextStartMoneyMap,
        prevRoundDamageBySteamId: nextPrevRoundDmgMap,
        prevRoundKillsBySteamId: nextPrevRoundKillsMap,
        bankedMatchDamageBySteamId: nextBankedMatchDmgMap,
        peakRoundDamageBySteamId: nextPeakRoundDamageMap,
        lastSeenMatchDamageBySteamId: nextLastMatchDmgMap,
        lastSeenKillsBySteamId: nextLastKillsMap,
        lastSeenAssistsBySteamId: nextLastAssistsMap,
        completedRoundsCount: nextCompletedRounds,
        currentRoundCountedInTotal: nextCurrentCounted,
        roundCommittedToBank: nextRoundCommitted,
        deathPositionBySteamId: nextDeathMap,
        lastAlivePositionBySteamId: nextLastAliveMap,
        lastAmmoBySteamId: nextAmmoMap,
        lastWeaponBySteamId: nextWeaponMap,
        shotFiredNonceBySteamId: nextShotNonceMap,
      }
    : prevTracker;
}

/**
 * Canonical CS2 observer slot sort weight:
 * - Raw slot 0 (keyboard hotkey '0') -> 10 (sorts after 9 at far right, never before 1)
 * - Raw slots 1..9 -> 1..9
 */
export function getCanonicalSlotWeight(rawSlot: unknown, fallback = 1): number {
  return normalizeObserverSlot(rawSlot, fallback);
}

function getTeamSortWeight(
  player: HydratedPlayer,
  isZeroShifted: boolean,
  fallbackIndex: number,
): number {
  const hasRaw = typeof player.rawObserverSlot === 'number' && Number.isFinite(player.rawObserverSlot);
  if (isZeroShifted && hasRaw) {
    return resolveCanonicalObserverSlot(player.rawObserverSlot, true, fallbackIndex + 1);
  }
  return getCanonicalSlotWeight(player.observerSlot, fallbackIndex + 1);
}

/**
 * Resolves a C4 planter/defuser identifier (SteamID64 or raw player name)
 * back to the player's authentic mixed-case broadcast alias.
 */
function resolveBombPlayerAlias(
  rawBombPlayer: string | null | undefined,
  players: NormalizedPlayer[],
): string | null {
  if (!rawBombPlayer) return null;
  const trimmed = rawBombPlayer.trim();
  if (!trimmed) return null;

  const bySteamId = players.find((p) => p.steamId64 === trimmed);
  if (bySteamId) return bySteamId.alias;

  const lower = trimmed.toLowerCase();
  const byNameOrAlias = players.find(
    (p) => p.name.toLowerCase() === lower || p.alias.toLowerCase() === lower,
  );
  if (byNameOrAlias) return byNameOrAlias.alias;

  return trimmed;
}

/**
 * Single centralized GSI data normalizer sitting between raw CS2/CS:GO GSI payloads
 * (or simulated operator telemetry) and all HUD + Monitor components.
 *
 * Guarantees (Tier-1 CS2 Halftime Side-Switch Rule):
 * - `teamA` and `teamB` stay permanently anchored to their Left and Right Top Scoreboard slots all match.
 * - `ctTeam` (always Counter-Terrorists) maps strictly to bottom-left column slots [1, 2, 3, 4, 5] (badges '1'..'5').
 * - `tTeam` (always Terrorists) maps strictly to bottom-right column slots [6, 7, 8, 9, 0] (canonical slots 6..10, badges '6','7','8','9','0').
 * - Zero duplicate slot numbers and zero off-by-one shifts.
 * - Single source of truth for observed player, HP, economy, round damage dealt, gunshot nonces, and C4 state.
 */
export function buildNormalizedHudState(
  live: LiveGsiTelemetry,
  teams: TeamMetadata[],
  playersMeta: PlayerMetadata[],
  matchConfig: MatchConfig,
  roundDamageTracker?: RoundDamageTracker,
  gsiStatsBySteamId?: Record<string, ComputedGsiPlayerStats>,
): NormalizedHudState {
  const hydrated = hydratePlayersAndTeams(live, teams, playersMeta, matchConfig);

  const isTeamACt = hydrated.hydratedTeamA.side === 'CT';
  const rawTeamAPlayers = hydrated.hydratedTeamA.players;
  const rawTeamBPlayers = hydrated.hydratedTeamB.players;
  const allRaw = [...rawTeamAPlayers, ...rawTeamBPlayers];

  const isZeroShifted = detectZeroIndexedObserverSlots(
    allRaw.map((p) => ({
      teamSide: p.teamSide,
      rawSlot: typeof p.rawObserverSlot === 'number' ? p.rawObserverSlot : p.observerSlot,
    })),
    live.gameSource,
  );

  const manualMap = matchConfig.manualSlotMap ?? {};

  const playerLookupIndex = buildPlayerLookupIndex(playersMeta);
  const resolveCanonicalMetaId = (p: HydratedPlayer): string =>
    resolveRegisteredPlayerForLive(
      { steamId64: p.steamId64, name: p.name, teamSide: p.teamSide },
      playerLookupIndex,
      matchConfig,
    )?.player.steamId64 ?? p.steamId64;
  const resolveManualSlot = (p: HydratedPlayer): number | undefined =>
    manualMap[p.steamId64] ?? manualMap[resolveCanonicalMetaId(p)];

  const sortedTeamA = [...rawTeamAPlayers].sort((a, b) => {
    const slotA = resolveManualSlot(a);
    const slotB = resolveManualSlot(b);
    if (slotA !== undefined && slotB !== undefined) return slotA - slotB;
    if (slotA !== undefined) return -1;
    if (slotB !== undefined) return 1;
    const defaultSideOffset = hydrated.hydratedTeamA.side === 'CT' ? 0 : 5;
    return (
      getTeamSortWeight(a, isZeroShifted, defaultSideOffset) -
      getTeamSortWeight(b, isZeroShifted, defaultSideOffset)
    );
  });
  const sortedTeamB = [...rawTeamBPlayers].sort((a, b) => {
    const slotA = resolveManualSlot(a);
    const slotB = resolveManualSlot(b);
    if (slotA !== undefined && slotB !== undefined) return slotA - slotB;
    if (slotA !== undefined) return -1;
    if (slotB !== undefined) return 1;
    const defaultSideOffset = hydrated.hydratedTeamB.side === 'T' ? 5 : 0;
    return (
      getTeamSortWeight(a, isZeroShifted, defaultSideOffset) -
      getTeamSortWeight(b, isZeroShifted, defaultSideOffset)
    );
  });

  const resolveRoundDamage = (p: HydratedPlayer): number => {
    if (typeof p.roundDamage === 'number' && Number.isFinite(p.roundDamage)) {
      return Math.max(0, Math.round(p.roundDamage));
    }
    if (live.round.phase === 'freezetime') {
      return 0;
    }
    if (roundDamageTracker) {
      const startDmg = roundDamageTracker.startDamageBySteamId[p.steamId64];
      if (typeof startDmg === 'number') {
        return Math.max(0, Math.round((p.damage ?? 0) - startDmg));
      }
    }
    return 0;
  };

  const resolveRoundKills = (p: HydratedPlayer): number => {
    if (live.round.phase === 'freezetime' || live.map.phase === 'warmup') {
      return 0;
    }
    if (typeof p.roundKills === 'number' && Number.isFinite(p.roundKills)) {
      return Math.max(0, Math.round(p.roundKills));
    }
    const startKills = roundDamageTracker?.startKillsBySteamId?.[p.steamId64];
    if (typeof startKills === 'number') {
      return Math.max(0, Math.round((p.kills ?? 0) - startKills));
    }
    return 0;
  };

  const isTrackerWarmup = live.map.phase === 'warmup';
  const completedTrackerRounds = roundDamageTracker?.completedRoundsCount ?? 0;
  const hasAnyActiveRoundPeak = Boolean(
    roundDamageTracker &&
      Object.values(roundDamageTracker.peakRoundDamageBySteamId ?? {}).some((v) => v > 0),
  );
  const currentRoundNeedsCounting =
    !isTrackerWarmup &&
    !(roundDamageTracker?.currentRoundCountedInTotal ?? false) &&
    (live.round.phase === 'live' || live.round.phase === 'over' || hasAnyActiveRoundPeak);
  const effectiveTrackerRounds = Math.max(
    1,
    completedTrackerRounds + (currentRoundNeedsCounting ? 1 : 0),
  );
  const scoreBasedRounds = Math.max(
    1,
    (live.map.ctScore ?? 0) +
      (live.map.tScore ?? 0) +
      (!isTrackerWarmup && live.round.phase === 'live' ? 1 : 0),
  );

  const resolveLiveAdr = (p: HydratedPlayer, currentRoundDamage: number): number => {
    const canonicalId = resolveCanonicalMetaId(p);
    const serverStat = gsiStatsBySteamId?.[p.steamId64] ?? gsiStatsBySteamId?.[canonicalId];
    if (
      serverStat &&
      typeof serverStat.statAdr === 'number' &&
      Number.isFinite(serverStat.statAdr) &&
      serverStat.statAdr > 0
    ) {
      return Number(serverStat.statAdr.toFixed(1));
    }

    if (roundDamageTracker) {
      const banked = roundDamageTracker.bankedMatchDamageBySteamId?.[p.steamId64] ?? 0;
      const peak = Math.max(
        roundDamageTracker.peakRoundDamageBySteamId?.[p.steamId64] ?? 0,
        live.round.phase === 'freezetime' || isTrackerWarmup ? 0 : currentRoundDamage,
      );
      const totalTrackerDamage = banked + peak;
      if (totalTrackerDamage > 0) {
        return Number((totalTrackerDamage / effectiveTrackerRounds).toFixed(1));
      }
    }

    if (typeof p.adr === 'number' && Number.isFinite(p.adr) && p.adr > 0) {
      return Number(p.adr.toFixed(1));
    }

    if (typeof p.damage === 'number' && Number.isFinite(p.damage) && p.damage > 0) {
      return Number((p.damage / scoreBasedRounds).toFixed(1));
    }

    if (!isTrackerWarmup && ((p.kills ?? 0) > 0 || (p.assists ?? 0) > 0)) {
      const estDmg = (p.kills ?? 0) * 85 + (p.assists ?? 0) * 35;
      return Number((estDmg / scoreBasedRounds).toFixed(1));
    }

    return 0;
  };

  // Temporary placeholder focused ID before canonical matching
  const rawFocusedId = live.focusedSteamId64;

  const toNormalized = (p: HydratedPlayer, canonicalSlot: number): NormalizedPlayer => {
    const deathPosition = !p.isAlive
      ? roundDamageTracker?.deathPositionBySteamId?.[p.steamId64] ?? p.position
      : undefined;
    const shotFiredNonce = roundDamageTracker?.shotFiredNonceBySteamId?.[p.steamId64] ?? 0;
    const startMoney = roundDamageTracker?.startMoneyBySteamId?.[p.steamId64];
    const roundSpent =
      typeof startMoney === 'number' ? Math.max(0, Math.round(startMoney - (p.money ?? 0))) : 0;
    const prevRoundDamage = Math.max(
      0,
      Math.round(roundDamageTracker?.prevRoundDamageBySteamId?.[p.steamId64] ?? 0),
    );
    const prevRoundKills = Math.max(
      0,
      Math.round(roundDamageTracker?.prevRoundKillsBySteamId?.[p.steamId64] ?? 0),
    );
    const roundDamageDealt = resolveRoundDamage(p);
    const resolvedAdr = resolveLiveAdr(p, roundDamageDealt);
    return {
      ...p,
      adr: resolvedAdr,
      roundKills: resolveRoundKills(p),
      observerSlot: canonicalSlot,
      canonicalSlot,
      hotkeyLabel: String(canonicalSlot % 10),
      roundDamageDealt,
      roundSpent,
      prevRoundDamage,
      prevRoundKills,
      isSpectated: false,
      shotFiredNonce,
      ...(deathPosition ? { deathPosition } : {}),
    };
  };

  // Preserve each player's true CS2 observer_slot (1..5 OR 6..10 -> hotkeys '1'..'5' or '6'..'9','0')
  // even after sides/teams are swapped so the numbers next to avatars always match real CS2 OB keys.
  const topTeamA = sortedTeamA.slice(0, 5);
  const topTeamB = sortedTeamB.slice(0, 5);

  const teamACanonicalSlots = topTeamA.map((p, idx) => getTeamSortWeight(p, isZeroShifted, idx));
  const teamBCanonicalSlots = topTeamB.map((p, idx) => getTeamSortWeight(p, isZeroShifted, idx + 5));

  const isValidSingleBand = (slots: number[]): boolean =>
    slots.length > 0 &&
    new Set(slots).size === slots.length &&
    (slots.every((s) => s >= 1 && s <= 5) || slots.every((s) => s >= 6 && s <= 10));

  const slotsOverlapAcrossTeams =
    topTeamA.length > 0 &&
    topTeamB.length > 0 &&
    teamACanonicalSlots.some((s) => teamBCanonicalSlots.includes(s));

  const useExactTeamASlots =
    topTeamA.every((p) => resolveManualSlot(p) === undefined) &&
    isValidSingleBand(teamACanonicalSlots) &&
    !slotsOverlapAcrossTeams;

  const useExactTeamBSlots =
    topTeamB.every((p) => resolveManualSlot(p) === undefined) &&
    isValidSingleBand(teamBCanonicalSlots) &&
    !slotsOverlapAcrossTeams;

  const resolveValidManualSlot = (manual: number | undefined): number | null => {
    if (manual === undefined) return null;
    if (manual === 0) return 10;
    if (manual >= 1 && manual <= 10) return manual;
    return null;
  };

  const normTeamA: NormalizedPlayer[] = topTeamA.map((p, idx) => {
    const manualSlot = resolveValidManualSlot(resolveManualSlot(p));
    const slot =
      manualSlot !== null
        ? manualSlot
        : useExactTeamASlots
        ? teamACanonicalSlots[idx]
        : idx + 1;
    return toNormalized(p, slot);
  });

  const normTeamB: NormalizedPlayer[] = topTeamB.map((p, idx) => {
    const manualSlot = resolveValidManualSlot(resolveManualSlot(p));
    const slot =
      manualSlot !== null
        ? manualSlot
        : useExactTeamBSlots
        ? teamBCanonicalSlots[idx]
        : idx + 6;
    return toNormalized(p, slot);
  });

  const players1To10: NormalizedPlayer[] = [...normTeamA, ...normTeamB].sort(
    (a, b) => a.canonicalSlot - b.canonicalSlot,
  );

  // Resolve active observed/spectated player strictly; when nobody is spectated (free-cam /
  // ground-cam / observer limbo), leave focused null so no sidebar card is highlighted and
  // FocusedPlayerCard stays hidden.
  let focused = rawFocusedId
    ? players1To10.find((p) => p.steamId64 === rawFocusedId) ?? null
    : null;

  if (focused) {
    const targetId = focused.steamId64;
    for (const p of normTeamA) {
      p.isSpectated = p.steamId64 === targetId;
    }
    for (const p of normTeamB) {
      p.isSpectated = p.steamId64 === targetId;
    }
    focused = players1To10.find((p) => p.steamId64 === targetId) ?? focused;
  }

  const teamAView: NormalizedTeamView = {
    meta: hydrated.hydratedTeamA.meta,
    side: hydrated.hydratedTeamA.side,
    roundScore: hydrated.hydratedTeamA.roundScore,
    seriesScore: hydrated.hydratedTeamA.seriesScore,
    winStreak: hydrated.hydratedTeamA.winStreak ?? 0,
    players: normTeamA,
  };

  const teamBView: NormalizedTeamView = {
    meta: hydrated.hydratedTeamB.meta,
    side: hydrated.hydratedTeamB.side,
    roundScore: hydrated.hydratedTeamB.roundScore,
    seriesScore: hydrated.hydratedTeamB.seriesScore,
    winStreak: hydrated.hydratedTeamB.winStreak ?? 0,
    players: normTeamB,
  };

  const ctTeamView = isTeamACt ? teamAView : teamBView;
  const tTeamView = isTeamACt ? teamBView : teamAView;
  const hudTeamOrder = normalizeHudTeamOrder(matchConfig.hudTeamOrder);
  const leftTeamView =
    hudTeamOrder === 'CT_LEFT'
      ? ctTeamView
      : hudTeamOrder === 'T_LEFT'
      ? tTeamView
      : teamAView;
  const rightTeamView =
    hudTeamOrder === 'CT_LEFT'
      ? tTeamView
      : hudTeamOrder === 'T_LEFT'
      ? ctTeamView
      : teamBView;

  const resolvedBombAlias = resolveBombPlayerAlias(live.round.bombPlayer, players1To10);
  const planterOrTPlayer =
    (resolvedBombAlias
      ? tTeamViewPlayersFind(players1To10, resolvedBombAlias, live.round.bombPlayer)
      : null) ??
    tTeamView.players.find((p) => p.hasBomb && p.position) ??
    tTeamView.players.find((p) => p.isAlive && p.position) ??
    null;

  const resolvedBombSite =
    live.round.bombSite ??
    (live.round.bombState === 'planting' ||
    live.round.bombState === 'planted' ||
    live.round.bombState === 'defusing'
      ? resolveBombsiteFromPosition(
          live.map.name,
          live.round.bombPosition ?? planterOrTPlayer?.position ?? null,
        )
      : null);

  return {
    teamA: teamAView,
    teamB: teamBView,
    leftTeam: leftTeamView,
    rightTeam: rightTeamView,
    ctTeam: ctTeamView,
    tTeam: tTeamView,
    players1To10,
    focusedPlayer: focused,
    focusedSteamId64: focused?.steamId64 ?? null,
    c4: {
      state: live.round.bombState ?? null,
      bombPlantedAtMs: live.round.bombPlantedAtMs ?? null,
      bombTotalSeconds: live.round.bombTotalSeconds,
      bombRemainingSec: live.round.bombRemainingSec ?? null,
      bombSyncedAtMs: live.round.bombSyncedAtMs ?? null,
      bombPaused: Boolean(live.round.bombPaused),
      defuseRemainingSec: live.round.defuseRemainingSec ?? null,
      defuseSyncedAtMs: live.round.defuseSyncedAtMs ?? null,
      hostTimescale: live.round.hostTimescale ?? 1,
      playerAlias: resolvedBombAlias,
      site: resolvedBombSite,
      position: live.round.bombPosition ?? null,
    },
    grenades: live.grenades ?? [],
    normalizedMapName: normalizeRadarMapName(live.map.name),
    round: live.round,
    map: live.map,
  };
}

function tTeamViewPlayersFind(
  players: NormalizedPlayer[],
  alias: string,
  rawBombPlayer?: string | null,
): NormalizedPlayer | null {
  const raw = (rawBombPlayer || '').trim();
  const lower = alias.toLowerCase();
  return (
    players.find(
      (p) =>
        (raw && p.steamId64 === raw) ||
        p.alias.toLowerCase() === lower ||
        p.name.toLowerCase() === lower,
    ) ?? null
  );
}
