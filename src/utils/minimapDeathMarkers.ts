import type { TeamSide, WorldVec3 } from '../types/stagex';

export const MINIMAP_DEATH_MARKER_CT_COLOR = '#5CC8FF';
export const MINIMAP_DEATH_MARKER_T_COLOR = '#FFB830';

export interface MinimapDeathMarkerPlayerInput {
  steamId64: string;
  teamSide: TeamSide;
  isAlive: boolean;
  hp?: number;
  position?: WorldVec3;
  deathPosition?: WorldVec3;
}

export interface MinimapDeathMarkerRoundContext {
  mapName?: string;
  mapPhase?: string;
  round?: number;
  ctScore?: number;
  tScore?: number;
  roundPhase?: 'freezetime' | 'live' | 'over';
}

export interface MinimapDeathMarker {
  id: string;
  steamId64: string;
  teamSide: TeamSide;
  position: WorldVec3;
  recordedAtMs: number;
}

export interface TrackedPlayerLifeSnapshot {
  isAlive: boolean;
  teamSide: TeamSide;
  lastAlivePosition?: WorldVec3;
}

export interface MinimapDeathMarkerTrackerState {
  mapName: string;
  round: number;
  totalScore: number;
  roundPhase: 'freezetime' | 'live' | 'over' | '';
  prevBySteamId: Map<string, TrackedPlayerLifeSnapshot>;
  markersBySteamId: Map<string, MinimapDeathMarker>;
  deathMarkers: MinimapDeathMarker[];
  nextSeq: number;
}

export function resolveDeathMarkerColor(teamSide: TeamSide): string {
  return teamSide === 'CT'
    ? MINIMAP_DEATH_MARKER_CT_COLOR
    : MINIMAP_DEATH_MARKER_T_COLOR;
}

function hasValidPosition(pos: WorldVec3 | undefined | null): pos is WorldVec3 {
  if (!pos) return false;
  return Number.isFinite(pos.x) && Number.isFinite(pos.y);
}

function hasValidNonZeroPosition(pos: WorldVec3 | undefined | null): pos is WorldVec3 {
  if (!hasValidPosition(pos)) return false;
  return pos.x !== 0 || pos.y !== 0;
}

function clonePosition(pos: WorldVec3): WorldVec3 {
  return {
    x: pos.x,
    y: pos.y,
    z: Number.isFinite(pos.z) ? pos.z : 0,
  };
}

function resolvePlayerIsAlive(player: MinimapDeathMarkerPlayerInput): boolean {
  if (!player.isAlive) return false;
  if (typeof player.hp === 'number' && Number.isFinite(player.hp) && player.hp <= 0) {
    return false;
  }
  return true;
}

export function createInitialMinimapDeathMarkerTracker(): MinimapDeathMarkerTrackerState {
  return {
    mapName: '',
    round: 0,
    totalScore: 0,
    roundPhase: '',
    prevBySteamId: new Map(),
    markersBySteamId: new Map(),
    deathMarkers: [],
    nextSeq: 1,
  };
}

/**
 * Tracks exact radar death positions and team sides across CS2/CS:GO GSI ticks:
 * - Captures a single flat "X" marker per player (keyed by steamId64) whenever an alive player
 *   transitions to dead (`hp === 0` / `!isAlive`) during a live round (including the round-ending kill).
 * - Falls back to the player's last known alive `(x, y)` coordinates if the death tick omits or zeroes position.
 * - Automatically clears all death markers on `freezetime`, new round increment, map change, warmup, or match reset.
 */
export function stepMinimapDeathMarkerTracker(
  prev: MinimapDeathMarkerTrackerState,
  players: readonly MinimapDeathMarkerPlayerInput[],
  roundContext: MinimapDeathMarkerRoundContext,
  nowMs: number,
): MinimapDeathMarkerTrackerState {
  const curMapName = (roundContext.mapName ?? '').trim().toLowerCase();
  const curMapPhase = (roundContext.mapPhase ?? '').trim().toLowerCase();
  const curRound =
    typeof roundContext.round === 'number' && Number.isFinite(roundContext.round)
      ? roundContext.round
      : 0;
  const curTotalScore =
    (typeof roundContext.ctScore === 'number' && Number.isFinite(roundContext.ctScore)
      ? roundContext.ctScore
      : 0) +
    (typeof roundContext.tScore === 'number' && Number.isFinite(roundContext.tScore)
      ? roundContext.tScore
      : 0);
  const curRoundPhase = roundContext.roundPhase ?? '';

  const isFreezetime = curRoundPhase === 'freezetime';
  const isWarmup = curMapPhase === 'warmup';
  const isGameOver = curMapPhase === 'gameover';
  const isMapChanged = prev.mapName !== '' && curMapName !== '' && prev.mapName !== curMapName;
  const isOverToLive = prev.roundPhase === 'over' && curRoundPhase === 'live';
  const isLiveRoundIncrement =
    prev.roundPhase === 'live' && curRoundPhase === 'live' && curRound !== prev.round;
  const isMatchReset =
    (prev.round > 0 && curRound < prev.round) ||
    (prev.totalScore > 0 && curTotalScore < prev.totalScore);

  const shouldResetMarkers =
    isFreezetime ||
    isWarmup ||
    isGameOver ||
    isMapChanged ||
    isOverToLive ||
    isLiveRoundIncrement ||
    isMatchReset;

  const nextPrevBySteamId = new Map<string, TrackedPlayerLifeSnapshot>();

  if (shouldResetMarkers) {
    for (const p of players) {
      const alive = resolvePlayerIsAlive(p);
      nextPrevBySteamId.set(p.steamId64, {
        isAlive: alive,
        teamSide: p.teamSide,
        ...(alive && hasValidPosition(p.position)
          ? { lastAlivePosition: clonePosition(p.position) }
          : {}),
      });
    }

    return {
      mapName: curMapName,
      round: curRound,
      totalScore: curTotalScore,
      roundPhase: curRoundPhase,
      prevBySteamId: nextPrevBySteamId,
      markersBySteamId: new Map(),
      deathMarkers: [],
      nextSeq: prev.nextSeq,
    };
  }

  const nextMarkersBySteamId = new Map(prev.markersBySteamId);
  let nextSeq = prev.nextSeq;

  for (const p of players) {
    const alive = resolvePlayerIsAlive(p);
    const prior = prev.prevBySteamId.get(p.steamId64);

    if (alive) {
      const lastAlivePosition = hasValidPosition(p.position)
        ? clonePosition(p.position)
        : prior?.lastAlivePosition;
      nextPrevBySteamId.set(p.steamId64, {
        isAlive: true,
        teamSide: p.teamSide,
        ...(lastAlivePosition ? { lastAlivePosition } : {}),
      });

      // Clear stale death marker if the player becomes alive again
      if (nextMarkersBySteamId.has(p.steamId64)) {
        nextMarkersBySteamId.delete(p.steamId64);
      }
      continue;
    }

    // Player is dead on this tick
    nextPrevBySteamId.set(p.steamId64, {
      isAlive: false,
      teamSide: p.teamSide,
      ...(prior?.lastAlivePosition ? { lastAlivePosition: prior.lastAlivePosition } : {}),
    });

    if (nextMarkersBySteamId.has(p.steamId64)) {
      continue;
    }

    let resolvedDeathPos: WorldVec3 | undefined;
    if (prior?.isAlive) {
      if (hasValidNonZeroPosition(p.position)) {
        resolvedDeathPos = p.position;
      } else if (hasValidNonZeroPosition(prior.lastAlivePosition)) {
        resolvedDeathPos = prior.lastAlivePosition;
      } else if (hasValidNonZeroPosition(p.deathPosition)) {
        resolvedDeathPos = p.deathPosition;
      } else if (hasValidPosition(p.position)) {
        resolvedDeathPos = p.position;
      } else if (hasValidPosition(prior.lastAlivePosition)) {
        resolvedDeathPos = prior.lastAlivePosition;
      }
    } else if (!prior && hasValidNonZeroPosition(p.deathPosition)) {
      // Mid-round HUD mount fallback using latched round death position
      resolvedDeathPos = p.deathPosition;
    }

    if (resolvedDeathPos) {
      nextMarkersBySteamId.set(p.steamId64, {
        id: `death-${nextSeq++}-${p.steamId64}`,
        steamId64: p.steamId64,
        teamSide: prior?.teamSide ?? p.teamSide,
        position: clonePosition(resolvedDeathPos),
        recordedAtMs: nowMs,
      });
    }
  }

  return {
    mapName: curMapName,
    round: curRound,
    totalScore: curTotalScore,
    roundPhase: curRoundPhase,
    prevBySteamId: nextPrevBySteamId,
    markersBySteamId: nextMarkersBySteamId,
    deathMarkers: Array.from(nextMarkersBySteamId.values()),
    nextSeq,
  };
}
