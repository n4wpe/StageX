import type { LiveGrenadeState, TeamSide, WorldVec3 } from '../types/stagex';
import type { MapRadarCalibration } from './radarCalibration';

export const MINIMAP_RADAR_ZOOM = 1.0;
export const SMOKE_BLOOM_DURATION_MS = 350;
export const SMOKE_EXIT_DURATION_MS = 250;
export const SMOKE_FULL_DURATION_SEC = 18.0;
export const SMOKE_DISSIPATION_WINDOW_SEC = 3.0;
export const FIRE_PATCH_ENTER_DURATION_MS = 220;
export const FIRE_EXIT_DURATION_MS = 280;
export const FLASH_DETONATION_DURATION_MS = 350;
export const HE_DETONATION_DURATION_MS = 450;
export const STALE_AIRBORNE_GRENADE_MS = 150;
export const STALE_AIRBORNE_FLASH_HE_NO_TICK_MS = 900;
export const STALE_AIRBORNE_SMOKE_FIRE_MS = 1500;
export const TRAIL_FADE_DURATION_MS = 1100;
export const DECOY_PULSE_PERIOD_MS = 1350;
export const RADAR_PREVIEW_SHOWCASE_CYCLE_MS = 4200;
export const MINIMAP_GRENADE_ICON_SVG_SIZE_HUD = 48;
export const MINIMAP_GRENADE_ICON_SVG_SIZE_STANDALONE = 32;
const POSITION_MOVE_EPSILON = 0.5;
const MAX_GRENADE_TRAIL_POINTS = 64;

export const CT_FIRE_RIM_COLOR = '#27BFEF';
export const T_FIRE_RIM_COLOR = '#FFB800';
export const CT_SMOKE_RIM_COLOR = '#27BFEF';
export const T_SMOKE_RIM_COLOR = '#FFB800';
export const NEUTRAL_SMOKE_RIM_COLOR = 'rgba(226, 232, 240, 0.72)';
export const CT_DECOY_RIM_COLOR = '#27BFEF';
export const T_DECOY_RIM_COLOR = '#FFB800';
export const NEUTRAL_DECOY_RIM_COLOR = '#FFFFFF';

export const CT_PROJECTILE_TINT_COLOR = '#5CC8FF';
export const T_PROJECTILE_TINT_COLOR = '#FFB830';
export const NEUTRAL_PROJECTILE_TINT_COLOR = '#E2E8F0';

export interface MinimapDetonationEvent {
  id: string;
  type: 'flash' | 'he';
  position: WorldVec3;
  startedAtMs: number;
  durationMs: number;
}

export interface TrackedAirborneGrenade {
  id: string;
  type: LiveGrenadeState['type'];
  subType?: 'molotov' | 'incgrenade';
  position: WorldVec3;
  velocity?: WorldVec3;
  ownerSteamId64?: string;
  lastUpdatedAtMs: number;
  lastMovedAtMs: number;
}

export interface FadingMinimapGrenadeTrail {
  id: string;
  type: LiveGrenadeState['type'];
  subType?: 'molotov' | 'incgrenade';
  points: WorldVec3[];
  ownerSteamId64?: string;
  startedAtMs: number;
  durationMs: number;
}

export interface VisibleAirborneFlashHe {
  id: string;
  type: 'flash' | 'he';
  position: WorldVec3;
  velocity?: WorldVec3;
  ownerSteamId64?: string;
}

export interface ActiveMinimapDecoy {
  id: string;
  position: WorldVec3;
  ownerSteamId64?: string;
  startedAtMs: number;
}

export interface ExitingMinimapSmoke {
  id: string;
  position: WorldVec3;
  ownerSteamId64?: string;
  startedAtMs: number;
  durationMs: number;
}

export interface ExitingMinimapInferno {
  id: string;
  flames: WorldVec3[];
  position?: WorldVec3;
  subType?: 'molotov' | 'incgrenade';
  ownerSteamId64?: string;
  startedAtMs: number;
  durationMs: number;
}

export interface FirebombVariantMeta {
  variant: 'incgrenade' | 'molotov';
  iconUrl: '/icons/incendiarygrenade.svg' | '/icons/molotov.svg';
  accentSide: TeamSide;
  rimColor: string;
  badgeFill: string;
  flameGradientId: 'minimap-inferno-ct-gradient' | 'minimap-inferno-t-gradient';
}

export interface SmokeVisualMeta {
  side: TeamSide | null;
  rimColor: string;
  tintColor: string;
}

export interface DecoyVisualMeta {
  iconUrl: '/icons/decoy.svg';
  side: TeamSide | null;
  rimColor: string;
  badgeFill: string;
}

export interface RadarPreviewShowcaseFrame {
  grenades: LiveGrenadeState[];
  detonations: MinimapDetonationEvent[];
  trailsById: Map<string, WorldVec3[]>;
  fadingTrails: FadingMinimapGrenadeTrail[];
}

export interface MinimapGrenadeTrackerState {
  prevAirborneFlashHe: Map<
    string,
    {
      type: 'flash' | 'he';
      position: WorldVec3;
      velocity?: WorldVec3;
      ownerSteamId64?: string;
    }
  >;
  airborneById: Map<string, TrackedAirborneGrenade>;
  visibleAirborneFlashHe: VisibleAirborneFlashHe[];
  expiredAirborneIds: Set<string>;
  triggeredDetonationIds: Set<string>;
  smokeBloomStartMsById: Map<string, number>;
  activeDetonations: MinimapDetonationEvent[];
  prevActiveSmokes: Map<string, { position: WorldVec3; ownerSteamId64?: string }>;
  exitingSmokes: ExitingMinimapSmoke[];
  prevActiveInfernos: Map<
    string,
    {
      flames: WorldVec3[];
      position?: WorldVec3;
      subType?: 'molotov' | 'incgrenade';
      ownerSteamId64?: string;
    }
  >;
  exitingInfernos: ExitingMinimapInferno[];
  /** Remembers the most recent explicit molotov/incgrenade subType thrown by each owner SteamID64 so subsequent inferno entities inherit cross-side pickup variants */
  recentFireSubTypeByOwner: Map<string, 'molotov' | 'incgrenade'>;
  /** First-seen timestamps for active decoy grenades (drives smooth radar ping pulse) */
  decoyStartMsById: Map<string, number>;
  /** Active decoy grenades (persist on floor while present in GSI; never expire on stationary timeout) */
  activeDecoys: ActiveMinimapDecoy[];
  /** Recent world-space flight positions for active in-flight projectiles (drives borderless trajectory trails) */
  airborneTrailsById: Map<string, WorldVec3[]>;
  /** Completed throw arcs that gently fade out after smoke bloom, fire ignition, or flash/HE detonation */
  fadingTrails: FadingMinimapGrenadeTrail[];
}

export function createInitialMinimapGrenadeTracker(): MinimapGrenadeTrackerState {
  return {
    prevAirborneFlashHe: new Map(),
    airborneById: new Map(),
    visibleAirborneFlashHe: [],
    expiredAirborneIds: new Set(),
    triggeredDetonationIds: new Set(),
    smokeBloomStartMsById: new Map(),
    activeDetonations: [],
    prevActiveSmokes: new Map(),
    exitingSmokes: [],
    prevActiveInfernos: new Map(),
    exitingInfernos: [],
    recentFireSubTypeByOwner: new Map(),
    decoyStartMsById: new Map(),
    activeDecoys: [],
    airborneTrailsById: new Map(),
    fadingTrails: [],
  };
}

function appendTrailPoint(
  prevTrail: WorldVec3[] | undefined,
  pos: WorldVec3,
): WorldVec3[] {
  if (!prevTrail || prevTrail.length === 0) {
    return [{ ...pos }];
  }
  const last = prevTrail[prevTrail.length - 1];
  if (!hasPositionMoved(last, pos)) {
    return prevTrail;
  }
  const next = [...prevTrail, { ...pos }];
  return next.length > MAX_GRENADE_TRAIL_POINTS
    ? next.slice(next.length - MAX_GRENADE_TRAIL_POINTS)
    : next;
}

function hasPositionMoved(a: WorldVec3, b: WorldVec3): boolean {
  return (
    Math.abs(a.x - b.x) > POSITION_MOVE_EPSILON ||
    Math.abs(a.y - b.y) > POSITION_MOVE_EPSILON ||
    Math.abs(a.z - b.z) > POSITION_MOVE_EPSILON
  );
}

function isZeroVelocity(vel: WorldVec3 | undefined): boolean {
  if (!vel) return false;
  return Math.abs(vel.x) < 0.01 && Math.abs(vel.y) < 0.01 && Math.abs(vel.z) < 0.01;
}

function pushOneShotDetonation(
  id: string,
  type: 'flash' | 'he',
  position: WorldVec3,
  nowMs: number,
  roundPhase: 'freezetime' | 'live' | 'over' | undefined,
  triggeredDetonationIds: Set<string>,
  activeDetonations: MinimapDetonationEvent[],
) {
  if (roundPhase === 'freezetime') return;
  if (triggeredDetonationIds.has(id)) return;
  triggeredDetonationIds.add(id);
  activeDetonations.push({
    id,
    type,
    position,
    startedAtMs: nowMs,
    durationMs: type === 'flash' ? FLASH_DETONATION_DURATION_MS : HE_DETONATION_DURATION_MS,
  });
}

function archiveFadingTrail(
  fadingTrails: FadingMinimapGrenadeTrail[],
  prevTrailsById: Map<string, WorldVec3[]>,
  id: string,
  type: LiveGrenadeState['type'],
  nowMs: number,
  roundPhase: 'freezetime' | 'live' | 'over' | undefined,
  finalPosition?: WorldVec3,
  ownerSteamId64?: string,
  subType?: 'molotov' | 'incgrenade',
  velocity?: WorldVec3,
) {
  if (roundPhase === 'freezetime') return;
  if (fadingTrails.some((t) => t.id === id)) return;
  const recorded = prevTrailsById.get(id);
  if (!recorded || recorded.length === 0) return;
  let pts = finalPosition ? appendTrailPoint(recorded, finalPosition) : [...recorded];
  if (pts.length < 2) {
    const anchor = finalPosition ?? recorded[recorded.length - 1];
    const fallbackPts = resolveGrenadeTrailPoints(id, anchor, velocity);
    if (fallbackPts.length >= 2) {
      pts = fallbackPts;
    }
  }
  if (pts.length < 2) return;
  fadingTrails.push({
    id,
    type,
    ...(subType ? { subType } : {}),
    points: pts,
    ...(ownerSteamId64 ? { ownerSteamId64 } : {}),
    startedAtMs: nowMs,
    durationMs: TRAIL_FADE_DURATION_MS,
  });
}

/**
 * Advances minimap grenade state across incoming GSI ticks:
 * - Tracks lastUpdatedAtMs & lastMovedAtMs for every airborne grenade (frag, flash, smoke, firebomb)
 * - Immediately hides hegrenade.svg / flashbang.svg the moment a grenade detonates, disappears from GSI,
 *   or remains stationary / stops updating for >= 150ms
 * - Fires each flashbang (280ms) and HE frag shockwave (360ms) strictly ONCE per unique grenade ID
 * - Keeps active decoy grenades visible while present in GSI even when stationary on the floor
 * - Remembers explicit molotov vs. incgrenade subType per owner so cross-side inferno pickups stay accurate
 * - Removes completed detonation entries cleanly once their duration elapses
 */
export function stepMinimapGrenadeTracker(
  prev: MinimapGrenadeTrackerState,
  grenades: LiveGrenadeState[],
  roundPhase: 'freezetime' | 'live' | 'over' | undefined,
  nowMs: number,
): MinimapGrenadeTrackerState {
  const nextAirborneFlashHe = new Map<
    string,
    {
      type: 'flash' | 'he';
      position: WorldVec3;
      velocity?: WorldVec3;
      ownerSteamId64?: string;
    }
  >();
  const nextAirborneById = new Map<string, TrackedAirborneGrenade>();
  const visibleAirborneFlashHe: VisibleAirborneFlashHe[] = [];
  const nextSmokeBloomStartMs = new Map(prev.smokeBloomStartMsById);
  const triggeredDetonationIds = new Set(prev.triggeredDetonationIds);
  const expiredAirborneIds = new Set(prev.expiredAirborneIds);
  const nextRecentFireSubTypeByOwner = new Map(prev.recentFireSubTypeByOwner);
  const nextDecoyStartMsById = new Map(prev.decoyStartMsById);
  const nextAirborneTrailsById = new Map<string, WorldVec3[]>();
  const activeDecoys: ActiveMinimapDecoy[] = [];
  const activeDetonations = prev.activeDetonations.filter(
    (ev) => nowMs - ev.startedAtMs < ev.durationMs,
  );
  const nextActiveSmokes = new Map<string, { position: WorldVec3; ownerSteamId64?: string }>();
  const nextActiveInfernos = new Map<
    string,
    {
      flames: WorldVec3[];
      position?: WorldVec3;
      subType?: 'molotov' | 'incgrenade';
      ownerSteamId64?: string;
    }
  >();
  const exitingSmokes = prev.exitingSmokes.filter(
    (ev) => nowMs - ev.startedAtMs < ev.durationMs,
  );
  const exitingInfernos = prev.exitingInfernos.filter(
    (ev) => nowMs - ev.startedAtMs < ev.durationMs,
  );
  const fadingTrails = prev.fadingTrails.filter(
    (tr) => nowMs - tr.startedAtMs < tr.durationMs,
  );

  const activeIds = new Set<string>();

  for (const g of grenades) {
    activeIds.add(g.id);

    if (g.type === 'smoke') {
      if ((g.effectTimeSec ?? 0) > 0) {
        expiredAirborneIds.delete(g.id);
        if (!nextSmokeBloomStartMs.has(g.id)) {
          nextSmokeBloomStartMs.set(g.id, nowMs);
        }
        const smokePos = g.position ?? g.flames?.[0];
        if (prev.airborneTrailsById.has(g.id)) {
          archiveFadingTrail(
            fadingTrails,
            prev.airborneTrailsById,
            g.id,
            'smoke',
            nowMs,
            roundPhase,
            smokePos,
            g.ownerSteamId64,
          );
        }
        if (smokePos) {
          nextActiveSmokes.set(g.id, {
            position: smokePos,
            ...(g.ownerSteamId64 ? { ownerSteamId64: g.ownerSteamId64 } : {}),
          });
        }
      } else if (g.position) {
        // Active thrown/bouncing smoke in CS2 GSI — never stay suppressed by expiredAirborneIds
        expiredAirborneIds.delete(g.id);
        const prior = prev.airborneById.get(g.id);
        const moved = !prior || hasPositionMoved(prior.position, g.position);
        nextAirborneTrailsById.set(
          g.id,
          appendTrailPoint(prev.airborneTrailsById.get(g.id), g.position),
        );
        nextAirborneById.set(g.id, {
          id: g.id,
          type: 'smoke',
          position: g.position,
          ...(g.velocity ? { velocity: g.velocity } : {}),
          ...(g.ownerSteamId64 ? { ownerSteamId64: g.ownerSteamId64 } : {}),
          lastUpdatedAtMs: nowMs,
          lastMovedAtMs: moved ? nowMs : prior.lastMovedAtMs,
        });
      }
      continue;
    }

    if (g.type === 'firebomb' || g.type === 'inferno') {
      if (g.ownerSteamId64 && (g.subType === 'molotov' || g.subType === 'incgrenade')) {
        nextRecentFireSubTypeByOwner.set(g.ownerSteamId64, g.subType);
      }
      const hasFlames = Boolean(g.flames && g.flames.length > 0);
      if (hasFlames) {
        expiredAirborneIds.delete(g.id);
        if (prev.airborneTrailsById.has(g.id)) {
          archiveFadingTrail(
            fadingTrails,
            prev.airborneTrailsById,
            g.id,
            'firebomb',
            nowMs,
            roundPhase,
            g.position ?? g.flames?.[0],
            g.ownerSteamId64,
            g.subType,
          );
        }
        nextActiveInfernos.set(g.id, {
          flames: g.flames!,
          ...(g.position ? { position: g.position } : {}),
          ...(g.subType ? { subType: g.subType } : {}),
          ...(g.ownerSteamId64 ? { ownerSteamId64: g.ownerSteamId64 } : {}),
        });
      } else if (g.position) {
        // Active thrown molotov/incendiary — never stay suppressed by expiredAirborneIds
        expiredAirborneIds.delete(g.id);
        const prior = prev.airborneById.get(g.id);
        const moved = !prior || hasPositionMoved(prior.position, g.position);
        nextAirborneTrailsById.set(
          g.id,
          appendTrailPoint(prev.airborneTrailsById.get(g.id), g.position),
        );
        nextAirborneById.set(g.id, {
          id: g.id,
          type: g.type,
          ...(g.subType ? { subType: g.subType } : {}),
          position: g.position,
          ...(g.velocity ? { velocity: g.velocity } : {}),
          ...(g.ownerSteamId64 ? { ownerSteamId64: g.ownerSteamId64 } : {}),
          lastUpdatedAtMs: nowMs,
          lastMovedAtMs: moved ? nowMs : prior.lastMovedAtMs,
        });
      }
      continue;
    }

    if (g.type === 'decoy') {
      if (!g.position) continue;
      let startedAtMs = nextDecoyStartMsById.get(g.id);
      if (startedAtMs === undefined) {
        startedAtMs = nowMs;
        nextDecoyStartMsById.set(g.id, startedAtMs);
      }
      if (!isZeroVelocity(g.velocity)) {
        nextAirborneTrailsById.set(
          g.id,
          appendTrailPoint(prev.airborneTrailsById.get(g.id), g.position),
        );
      } else if (prev.airborneTrailsById.has(g.id)) {
        archiveFadingTrail(
          fadingTrails,
          prev.airborneTrailsById,
          g.id,
          'decoy',
          nowMs,
          roundPhase,
          g.position,
          g.ownerSteamId64,
        );
      }
      activeDecoys.push({
        id: g.id,
        position: g.position,
        ...(g.ownerSteamId64 ? { ownerSteamId64: g.ownerSteamId64 } : {}),
        startedAtMs,
      });
      continue;
    }

    if (g.type === 'flash' || g.type === 'he') {
      const pos = g.position;
      if (!pos) continue;

      const hasDetonationEffect = (g.effectTimeSec ?? 0) > 0;
      const alreadyDetonatedOrExpired =
        triggeredDetonationIds.has(g.id) || expiredAirborneIds.has(g.id);

      if (hasDetonationEffect || alreadyDetonatedOrExpired) {
        expiredAirborneIds.add(g.id);
        if (prev.airborneTrailsById.has(g.id)) {
          const prevEntry = prev.airborneById.get(g.id);
          archiveFadingTrail(
            fadingTrails,
            prev.airborneTrailsById,
            g.id,
            g.type,
            nowMs,
            roundPhase,
            pos,
            g.ownerSteamId64,
            undefined,
            prevEntry?.velocity ?? g.velocity,
          );
        }
        if (hasDetonationEffect) {
          pushOneShotDetonation(
            g.id,
            g.type,
            pos,
            nowMs,
            roundPhase,
            triggeredDetonationIds,
            activeDetonations,
          );
        }
        continue;
      }

      const prior = prev.airborneById.get(g.id);
      const moved = !prior || hasPositionMoved(prior.position, pos);
      const zeroVel = isZeroVelocity(g.velocity);
      const lastMovedAtMs = moved
        ? zeroVel && prior
          ? prior.lastMovedAtMs
          : nowMs
        : prior.lastMovedAtMs;

      // If an airborne HE/flash remains stationary at its end coordinates for >= 150ms
      // (zero velocity or unmoved without flight velocity), immediately hide its icon
      // and trigger its one-shot detonation burst.
      const isStationaryTimedOut =
        prior &&
        (!moved || zeroVel) &&
        (zeroVel || !g.velocity) &&
        nowMs - lastMovedAtMs >= STALE_AIRBORNE_GRENADE_MS;

      if (isStationaryTimedOut) {
        expiredAirborneIds.add(g.id);
        archiveFadingTrail(
          fadingTrails,
          prev.airborneTrailsById,
          g.id,
          g.type,
          nowMs,
          roundPhase,
          pos,
          g.ownerSteamId64,
          undefined,
          prior.velocity ?? g.velocity,
        );
        pushOneShotDetonation(
          g.id,
          g.type,
          pos,
          nowMs,
          roundPhase,
          triggeredDetonationIds,
          activeDetonations,
        );
        continue;
      }

      nextAirborneTrailsById.set(
        g.id,
        appendTrailPoint(prev.airborneTrailsById.get(g.id), pos),
      );
      nextAirborneById.set(g.id, {
        id: g.id,
        type: g.type,
        position: pos,
        ...(g.velocity ? { velocity: g.velocity } : {}),
        ...(g.ownerSteamId64 ? { ownerSteamId64: g.ownerSteamId64 } : {}),
        lastUpdatedAtMs: nowMs,
        lastMovedAtMs,
      });
      nextAirborneFlashHe.set(g.id, {
        type: g.type,
        position: pos,
        ...(g.velocity ? { velocity: g.velocity } : {}),
        ...(g.ownerSteamId64 ? { ownerSteamId64: g.ownerSteamId64 } : {}),
      });
      visibleAirborneFlashHe.push({
        id: g.id,
        type: g.type,
        position: pos,
        ...(g.velocity ? { velocity: g.velocity } : {}),
        ...(g.ownerSteamId64 ? { ownerSteamId64: g.ownerSteamId64 } : {}),
      });
    }
  }

  // Clean up dissipated smoke bloom timestamps
  for (const smokeId of nextSmokeBloomStartMs.keys()) {
    if (!activeIds.has(smokeId)) {
      nextSmokeBloomStartMs.delete(smokeId);
    }
  }

  // Clean up expired decoy timestamps
  for (const decoyId of nextDecoyStartMsById.keys()) {
    if (!activeIds.has(decoyId)) {
      nextDecoyStartMsById.delete(decoyId);
    }
  }

  // When an airborne grenade disappears from live grenades (HE/flash explosion, firebomb -> new inferno ID, etc.),
  // archive its recorded throw arc into fadingTrails, fire flash/HE detonations once,
  // and spawn clean exit fade-outs for expired bloomed smokes and extinguished infernos.
  if (roundPhase !== 'freezetime') {
    for (const [id, prevAirborne] of prev.airborneById.entries()) {
      if (!activeIds.has(id)) {
        archiveFadingTrail(
          fadingTrails,
          prev.airborneTrailsById,
          id,
          prevAirborne.type,
          nowMs,
          roundPhase,
          prevAirborne.position,
          prevAirborne.ownerSteamId64,
          prevAirborne.subType,
          prevAirborne.velocity,
        );
      }
    }
    for (const [id, lastSeen] of prev.prevAirborneFlashHe.entries()) {
      if (!activeIds.has(id)) {
        expiredAirborneIds.add(id);
        pushOneShotDetonation(
          id,
          lastSeen.type,
          lastSeen.position,
          nowMs,
          roundPhase,
          triggeredDetonationIds,
          activeDetonations,
        );
      }
    }
    for (const [smokeId, prevSmoke] of prev.prevActiveSmokes.entries()) {
      if (!nextActiveSmokes.has(smokeId) && !exitingSmokes.some((e) => e.id === smokeId)) {
        exitingSmokes.push({
          id: smokeId,
          position: prevSmoke.position,
          ...(prevSmoke.ownerSteamId64 ? { ownerSteamId64: prevSmoke.ownerSteamId64 } : {}),
          startedAtMs: nowMs,
          durationMs: SMOKE_EXIT_DURATION_MS,
        });
      }
    }
    for (const [fireId, prevFire] of prev.prevActiveInfernos.entries()) {
      if (!nextActiveInfernos.has(fireId) && !exitingInfernos.some((e) => e.id === fireId)) {
        exitingInfernos.push({
          id: fireId,
          flames: prevFire.flames,
          ...(prevFire.position ? { position: prevFire.position } : {}),
          ...(prevFire.subType ? { subType: prevFire.subType } : {}),
          ...(prevFire.ownerSteamId64 ? { ownerSteamId64: prevFire.ownerSteamId64 } : {}),
          startedAtMs: nowMs,
          durationMs: FIRE_EXIT_DURATION_MS,
        });
      }
    }
  } else if (grenades.length === 0) {
    triggeredDetonationIds.clear();
    expiredAirborneIds.clear();
    nextRecentFireSubTypeByOwner.clear();
    exitingSmokes.length = 0;
    exitingInfernos.length = 0;
    fadingTrails.length = 0;
  }

  return {
    prevAirborneFlashHe: nextAirborneFlashHe,
    airborneById: nextAirborneById,
    visibleAirborneFlashHe,
    expiredAirborneIds,
    triggeredDetonationIds,
    smokeBloomStartMsById: nextSmokeBloomStartMs,
    activeDetonations,
    prevActiveSmokes: nextActiveSmokes,
    exitingSmokes,
    prevActiveInfernos: nextActiveInfernos,
    exitingInfernos,
    recentFireSubTypeByOwner: nextRecentFireSubTypeByOwner,
    decoyStartMsById: nextDecoyStartMsById,
    activeDecoys,
    airborneTrailsById: nextAirborneTrailsById,
    fadingTrails,
  };
}

/**
 * Time-driven stale grenade sweeper executed between GSI ticks:
 * - Removes completed detonation bursts and finished smoke/fire exit animations
 * - Automatically expires any airborne HE/flash/smoke/firebomb that stopped updating
 *   in incoming GSI ticks or stayed stationary for >= 150ms (STALE_AIRBORNE_GRENADE_MS)
 * - Fires one-shot shockwave/flashburst once for stale/expired HE & flash grenades
 * - Never expires stationary active decoys (decoys remain on floor until removed from GSI)
 */
export function purgeStaleMinimapGrenades(
  prev: MinimapGrenadeTrackerState,
  roundPhase: 'freezetime' | 'live' | 'over' | undefined,
  nowMs: number,
): { state: MinimapGrenadeTrackerState; changed: boolean } {
  let changed = false;

  const remainingDetonations = prev.activeDetonations.filter(
    (ev) => nowMs - ev.startedAtMs < ev.durationMs,
  );
  if (remainingDetonations.length !== prev.activeDetonations.length) {
    changed = true;
  }

  const remainingExitingSmokes = prev.exitingSmokes.filter(
    (ev) => nowMs - ev.startedAtMs < ev.durationMs,
  );
  if (remainingExitingSmokes.length !== prev.exitingSmokes.length) {
    changed = true;
  }

  const remainingExitingInfernos = prev.exitingInfernos.filter(
    (ev) => nowMs - ev.startedAtMs < ev.durationMs,
  );
  if (remainingExitingInfernos.length !== prev.exitingInfernos.length) {
    changed = true;
  }

  const remainingFadingTrails = prev.fadingTrails.filter(
    (tr) => nowMs - tr.startedAtMs < tr.durationMs,
  );
  if (remainingFadingTrails.length !== prev.fadingTrails.length) {
    changed = true;
  }

  const nextAirborneById = new Map(prev.airborneById);
  const nextAirborneFlashHe = new Map(prev.prevAirborneFlashHe);
  const nextAirborneTrailsById = new Map(prev.airborneTrailsById);
  const nextExpiredIds = new Set(prev.expiredAirborneIds);
  const nextTriggeredIds = new Set(prev.triggeredDetonationIds);
  const nextDetonations = [...remainingDetonations];
  const nextFadingTrails = [...remainingFadingTrails];

  for (const [id, entry] of prev.airborneById.entries()) {
    const isFlashOrHe = entry.type === 'he' || entry.type === 'flash';
    const isStationaryEntry = isZeroVelocity(entry.velocity);
    const staleTimeoutMs = isFlashOrHe
      ? isStationaryEntry
        ? STALE_AIRBORNE_GRENADE_MS
        : STALE_AIRBORNE_FLASH_HE_NO_TICK_MS
      : STALE_AIRBORNE_SMOKE_FIRE_MS;
    const staleNoTick = nowMs - entry.lastUpdatedAtMs >= staleTimeoutMs;
    const staleStationary =
      isFlashOrHe &&
      isStationaryEntry &&
      nowMs - entry.lastMovedAtMs >= STALE_AIRBORNE_GRENADE_MS;

    if (staleNoTick || staleStationary) {
      changed = true;
      archiveFadingTrail(
        nextFadingTrails,
        prev.airborneTrailsById,
        id,
        entry.type,
        nowMs,
        roundPhase,
        entry.position,
        entry.ownerSteamId64,
        entry.subType,
        entry.velocity,
      );
      nextAirborneById.delete(id);
      nextAirborneFlashHe.delete(id);
      nextAirborneTrailsById.delete(id);
      nextExpiredIds.add(id);

      if (isFlashOrHe) {
        pushOneShotDetonation(
          id,
          entry.type as 'he' | 'flash',
          entry.position,
          nowMs,
          roundPhase,
          nextTriggeredIds,
          nextDetonations,
        );
      }
    }
  }

  if (!changed) {
    return { state: prev, changed: false };
  }

  const visibleAirborneFlashHe: VisibleAirborneFlashHe[] = [];
  for (const [id, item] of nextAirborneFlashHe.entries()) {
    visibleAirborneFlashHe.push({
      id,
      type: item.type,
      position: item.position,
      ...(item.velocity ? { velocity: item.velocity } : {}),
      ...(item.ownerSteamId64 ? { ownerSteamId64: item.ownerSteamId64 } : {}),
    });
  }

  return {
    changed: true,
    state: {
      ...prev,
      prevAirborneFlashHe: nextAirborneFlashHe,
      airborneById: nextAirborneById,
      visibleAirborneFlashHe,
      expiredAirborneIds: nextExpiredIds,
      triggeredDetonationIds: nextTriggeredIds,
      activeDetonations: nextDetonations,
      exitingSmokes: remainingExitingSmokes,
      exitingInfernos: remainingExitingInfernos,
      airborneTrailsById: nextAirborneTrailsById,
      fadingTrails: nextFadingTrails,
    },
  };
}

export function computeSmokeBloomProgress(startedAtMs: number | undefined, nowMs: number): number {
  if (startedAtMs === undefined) return 1;
  const elapsed = Math.max(0, nowMs - startedAtMs);
  const t = Math.min(1, elapsed / SMOKE_BLOOM_DURATION_MS);
  // Smooth ease-out cubic from 0 -> 1
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Computes smooth end-of-life dissipation opacity for a bloomed CS2 smoke cloud.
 * CS2 GSI `effecttime` counts upward from 0s toward ~18s; during the final 3.0s
 * (`15.0s -> 18.0s+`) the volumetric smoke gently fades from 1.0 down to 0.18.
 */
export function computeSmokeDissipationOpacity(effectTimeSec: number | undefined): number {
  if (effectTimeSec === undefined || !Number.isFinite(effectTimeSec) || effectTimeSec <= 0) {
    return 1;
  }
  const fadeStartSec = SMOKE_FULL_DURATION_SEC - SMOKE_DISSIPATION_WINDOW_SEC;
  if (effectTimeSec <= fadeStartSec) return 1;
  const t = Math.min(1, (effectTimeSec - fadeStartSec) / SMOKE_DISSIPATION_WINDOW_SEC);
  // Smooth ease-in dissipation curve down to subtle lingering wisp (0.18) before GSI removes entity
  return Number((1 - 0.82 * t * t).toFixed(3));
}

/**
 * Computes horizontal right-wipe progress (0 -> 1) across the smoke's 18s active lifetime
 * so the 70%-opacity outer ESL cloud puff wipes cleanly to the right as the smoke ticks down.
 */
export function computeSmokeRightWipeProgress(effectTimeSec: number | undefined): number {
  if (effectTimeSec === undefined || !Number.isFinite(effectTimeSec) || effectTimeSec <= 0) {
    return 0;
  }
  const clamped = Math.min(SMOKE_FULL_DURATION_SEC, Math.max(0, effectTimeSec));
  return Number((clamped / SMOKE_FULL_DURATION_SEC).toFixed(4));
}

export function resolveSmokeVisualMeta(
  grenade: Pick<LiveGrenadeState, 'ownerSteamId64'>,
  playerSideBySteamId: Map<string, TeamSide>,
): SmokeVisualMeta {
  const side =
    grenade.ownerSteamId64 ? playerSideBySteamId.get(grenade.ownerSteamId64) ?? null : null;
  if (side === 'CT') {
    return {
      side: 'CT',
      rimColor: CT_SMOKE_RIM_COLOR,
      tintColor: 'rgba(186, 230, 253, 0.28)',
    };
  }
  if (side === 'T') {
    return {
      side: 'T',
      rimColor: T_SMOKE_RIM_COLOR,
      tintColor: 'rgba(253, 230, 138, 0.24)',
    };
  }
  return {
    side: null,
    rimColor: NEUTRAL_SMOKE_RIM_COLOR,
    tintColor: 'rgba(226, 232, 240, 0.22)',
  };
}

/**
 * Resolves the distinct broadcast visual identity for a Molotov vs. Incendiary firebomb/inferno:
 * - Priority 1: Explicit `grenade.subType` (`'incgrenade'` vs `'molotov'`), handling cross-side pickups accurately
 * - Priority 2: Recent thrown `subType` recorded for `ownerSteamId64` (covers CS2 `firebomb` -> `inferno` transitions)
 * - Priority 3: Thrower's team side (`CT` -> `'incgrenade'`, `T` -> `'molotov'`)
 */
export function resolveFirebombVariant(
  grenade: Pick<LiveGrenadeState, 'subType' | 'ownerSteamId64'>,
  playerSideBySteamId: Map<string, TeamSide>,
  recentFireSubTypeByOwner?: Map<string, 'molotov' | 'incgrenade'>,
): FirebombVariantMeta {
  let variant: 'incgrenade' | 'molotov';

  if (grenade.subType === 'incgrenade') {
    variant = 'incgrenade';
  } else if (grenade.subType === 'molotov') {
    variant = 'molotov';
  } else if (
    grenade.ownerSteamId64 &&
    recentFireSubTypeByOwner?.has(grenade.ownerSteamId64)
  ) {
    variant = recentFireSubTypeByOwner.get(grenade.ownerSteamId64)!;
  } else if (
    grenade.ownerSteamId64 &&
    playerSideBySteamId.get(grenade.ownerSteamId64) === 'CT'
  ) {
    variant = 'incgrenade';
  } else {
    variant = 'molotov';
  }

  if (variant === 'incgrenade') {
    return {
      variant: 'incgrenade',
      iconUrl: '/icons/incendiarygrenade.svg',
      accentSide: 'CT',
      rimColor: CT_FIRE_RIM_COLOR,
      badgeFill: 'rgba(4, 97, 185, 0.42)',
      flameGradientId: 'minimap-inferno-ct-gradient',
    };
  }

  return {
    variant: 'molotov',
    iconUrl: '/icons/molotov.svg',
    accentSide: 'T',
    rimColor: T_FIRE_RIM_COLOR,
    badgeFill: 'rgba(142, 98, 8, 0.44)',
    flameGradientId: 'minimap-inferno-t-gradient',
  };
}

export function resolveFirebombIconUrl(
  grenade: Pick<LiveGrenadeState, 'subType' | 'ownerSteamId64'>,
  playerSideBySteamId: Map<string, TeamSide>,
  recentFireSubTypeByOwner?: Map<string, 'molotov' | 'incgrenade'>,
): '/icons/incendiarygrenade.svg' | '/icons/molotov.svg' {
  return resolveFirebombVariant(grenade, playerSideBySteamId, recentFireSubTypeByOwner).iconUrl;
}

export function resolveDecoyVisualMeta(
  grenade: Pick<LiveGrenadeState, 'ownerSteamId64'>,
  playerSideBySteamId: Map<string, TeamSide>,
): DecoyVisualMeta {
  const side =
    grenade.ownerSteamId64 ? playerSideBySteamId.get(grenade.ownerSteamId64) ?? null : null;

  if (side === 'CT') {
    return {
      iconUrl: '/icons/decoy.svg',
      side: 'CT',
      rimColor: CT_DECOY_RIM_COLOR,
      badgeFill: 'rgba(4, 97, 185, 0.36)',
    };
  }
  if (side === 'T') {
    return {
      iconUrl: '/icons/decoy.svg',
      side: 'T',
      rimColor: T_DECOY_RIM_COLOR,
      badgeFill: 'rgba(142, 98, 8, 0.38)',
    };
  }
  return {
    iconUrl: '/icons/decoy.svg',
    side: null,
    rimColor: NEUTRAL_DECOY_RIM_COLOR,
    badgeFill: 'rgba(15, 23, 42, 0.52)',
  };
}

export function computeFlameCentroid(flames: WorldVec3[] | undefined): WorldVec3 | null {
  if (!flames || flames.length === 0) return null;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let count = 0;
  for (const pt of flames) {
    if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
      sumX += pt.x;
      sumY += pt.y;
      sumZ += Number.isFinite(pt.z) ? pt.z : 0;
      count += 1;
    }
  }
  if (count === 0) return null;
  return { x: sumX / count, y: sumY / count, z: sumZ / count };
}

/**
 * Resolves the flat ESL Rio 2023 team tint for in-flight projectiles & decoys:
 * - CT: cool cyan `#5CC8FF`
 * - T: warm amber `#FFB830`
 * - Neutral fallback: `#E2E8F0`
 */
export function resolveProjectileTeamTint(
  ownerSteamId64: string | undefined,
  playerSideBySteamId: Map<string, TeamSide>,
  fallbackSide?: TeamSide | null,
): { side: TeamSide | null; color: string } {
  const ownerSide = ownerSteamId64 ? playerSideBySteamId.get(ownerSteamId64) : undefined;
  const side: TeamSide | null = ownerSide ?? fallbackSide ?? null;
  if (side === 'CT') return { side: 'CT', color: CT_PROJECTILE_TINT_COLOR };
  if (side === 'T') return { side: 'T', color: T_PROJECTILE_TINT_COLOR };
  return { side: null, color: NEUTRAL_PROJECTILE_TINT_COLOR };
}

/**
 * Resolves ordered world-space trajectory points for a subtle borderless flight trail.
 * Prefers recorded multi-tick GSI positions; falls back to a velocity-derived short trail
 * when only a single airborne sample (or preview showcase frame) is present.
 */
export function resolveGrenadeTrailPoints(
  grenadeId: string,
  currentPosition: WorldVec3,
  velocity: WorldVec3 | undefined,
  airborneTrailsById?: Map<string, WorldVec3[]>,
): WorldVec3[] {
  const recorded = airborneTrailsById?.get(grenadeId);
  if (recorded && recorded.length >= 2) {
    return recorded;
  }
  if (!velocity) return [];
  const speed = Math.hypot(velocity.x, velocity.y);
  if (!Number.isFinite(speed) || speed < 15) return [];
  const trailWorldLen = Math.min(260, Math.max(80, speed * 0.48));
  const ux = velocity.x / speed;
  const uy = velocity.y / speed;
  const tail: WorldVec3 = {
    x: currentPosition.x - ux * trailWorldLen,
    y: currentPosition.y - uy * trailWorldLen,
    z: currentPosition.z,
  };
  const mid: WorldVec3 = {
    x: currentPosition.x - ux * trailWorldLen * 0.5,
    y: currentPosition.y - uy * trailWorldLen * 0.5,
    z: currentPosition.z,
  };
  return [tail, mid, currentPosition];
}

/**
 * Converts ordered 2D SVG trail coordinates into a smooth quadratic Bézier SVG path
 * using midpoint interpolation so multi-tick grenade trajectories render as fluid broadcast arcs.
 */
export function buildSmoothSvgTrailPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length < 2) return '';
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)} L ${pts[1].x.toFixed(2)} ${pts[1].y.toFixed(2)}`;
  }
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q ${pts[i].x.toFixed(2)} ${pts[i].y.toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}

/**
 * Computes clockwise radar heading degrees (0deg = North/up, 90deg = East/right)
 * from a world velocity vector for subtle in-flight trail alignment.
 */
export function computeFlightTrailAngleDeg(velocity: WorldVec3 | undefined): number | null {
  if (!velocity) return null;
  const speedSq = velocity.x * velocity.x + velocity.y * velocity.y;
  if (speedSq < 4) return null;
  // In CS2 radar coords, +X is East (right) and +Y is North (up)
  const rad = Math.atan2(velocity.x, velocity.y);
  return (rad * 180) / Math.PI;
}

/**
 * Generates an animated 6-grenade Radar Preview Showcase frame anchored to the
 * active map's radar calibration bounds so operators can visually tune & verify:
 * - Volumetric breathing Smoke (CT rim + gentle end-of-cycle dissipation)
 * - CT Incendiary flickering inferno (blue-rimmed thermal orange + canister)
 * - T Molotov flickering inferno (amber-orange + glass bottle)
 * - Active Decoy grenade (/icons/decoy.svg + outward sonar ripples)
 * - In-flight tumbling Flashbang gliding cleanly into a blinding starburst shockwave
 * - In-flight tumbling HE Grenade gliding cleanly into a fiery concussive blast ring
 */
export function buildRadarPreviewShowcaseFrame(
  calibration: Pick<MapRadarCalibration, 'pos_x' | 'pos_y' | 'scale' | 'lowerThresholdZ'>,
  nowMs: number,
): RadarPreviewShowcaseFrame {
  const defaultZ =
    typeof calibration.lowerThresholdZ === 'number' ? calibration.lowerThresholdZ + 100 : 0;
  const toWorld = (u: number, v: number): WorldVec3 => ({
    x: calibration.pos_x + u * 1024 * calibration.scale,
    y: calibration.pos_y - v * 1024 * calibration.scale,
    z: defaultZ,
  });

  const cycleT =
    (((nowMs % RADAR_PREVIEW_SHOWCASE_CYCLE_MS) + RADAR_PREVIEW_SHOWCASE_CYCLE_MS) %
      RADAR_PREVIEW_SHOWCASE_CYCLE_MS) /
    RADAR_PREVIEW_SHOWCASE_CYCLE_MS;

  const sampleArc = (
    start: { u: number; v: number },
    ctrl: { u: number; v: number },
    end: { u: number; v: number },
    progress: number,
    steps = 12,
  ): WorldVec3[] => {
    const pts: WorldVec3[] = [];
    const clampedP = Math.max(0.05, Math.min(1, progress));
    for (let i = 0; i <= steps; i += 1) {
      const t = (i / steps) * clampedP;
      const omt = 1 - t;
      const u = omt * omt * start.u + 2 * omt * t * ctrl.u + t * t * end.u;
      const v = omt * omt * start.v + 2 * omt * t * ctrl.v + t * t * end.v;
      pts.push(toWorld(u, v));
    }
    return pts;
  };

  const smokeStart = { u: 0.16, v: 0.44 };
  const smokeCtrl = { u: 0.23, v: 0.31 };
  const smokeEnd = { u: 0.32, v: 0.34 };
  const smokeCenter = toWorld(smokeEnd.u, smokeEnd.v);
  const incCenter = toWorld(0.33, 0.63);
  const moloCenter = toWorld(0.68, 0.60);
  const decoyPos = toWorld(0.50, 0.74);
  const flameSpread = 58;

  const makeFlameCluster = (c: WorldVec3): WorldVec3[] => [
    c,
    { x: c.x + flameSpread, y: c.y + 18, z: 0 },
    { x: c.x - flameSpread * 0.85, y: c.y + 24, z: 0 },
    { x: c.x + 14, y: c.y - flameSpread * 0.8, z: 0 },
    { x: c.x - 24, y: c.y - flameSpread * 0.65, z: 0 },
  ];

  const trailsById = new Map<string, WorldVec3[]>();
  const fadingTrails: FadingMinimapGrenadeTrail[] = [];

  // Smoke flies along a curved throw arc [0..0.18], then blooms & wipes front layer over back layer across [0.18..1.0]
  const smokeBloomT = 0.18;
  const grenades: LiveGrenadeState[] = [];
  if (cycleT < smokeBloomT) {
    const p = cycleT / smokeBloomT;
    const easedP = 1 - Math.pow(1 - p, 1.25);
    const arcPts = sampleArc(smokeStart, smokeCtrl, smokeEnd, easedP, 12);
    const curPos = arcPts[arcPts.length - 1];
    trailsById.set('preview-smoke-1', arcPts);
    grenades.push({
      id: 'preview-smoke-1',
      type: 'smoke',
      ownerSteamId64: 'preview-ct',
      position: curPos,
      velocity: { x: 240, y: 120, z: 25 },
      effectTimeSec: 0,
      lifetimeSec: p * 1.4,
    });
  } else {
    const bloomElapsedT = (cycleT - smokeBloomT) / (1 - smokeBloomT);
    const smokeEffectSec = 0.4 + bloomElapsedT * 17.4;
    const fadeElapsedMs = (cycleT - smokeBloomT) * RADAR_PREVIEW_SHOWCASE_CYCLE_MS;
    if (fadeElapsedMs < TRAIL_FADE_DURATION_MS) {
      fadingTrails.push({
        id: 'preview-smoke-1',
        type: 'smoke',
        points: sampleArc(smokeStart, smokeCtrl, smokeEnd, 1, 14),
        ownerSteamId64: 'preview-ct',
        startedAtMs: nowMs - fadeElapsedMs,
        durationMs: TRAIL_FADE_DURATION_MS,
      });
    }
    grenades.push({
      id: 'preview-smoke-1',
      type: 'smoke',
      ownerSteamId64: 'preview-ct',
      position: smokeCenter,
      effectTimeSec: smokeEffectSec,
    });
  }

  grenades.push(
    {
      id: 'preview-incgrenade-1',
      type: 'inferno',
      subType: 'incgrenade',
      ownerSteamId64: 'preview-ct',
      position: incCenter,
      flames: makeFlameCluster(incCenter),
      effectTimeSec: 4.5,
    },
    {
      id: 'preview-molotov-1',
      type: 'inferno',
      subType: 'molotov',
      ownerSteamId64: 'preview-t',
      position: moloCenter,
      flames: makeFlameCluster(moloCenter),
      effectTimeSec: 4.5,
    },
    {
      id: 'preview-decoy-1',
      type: 'decoy',
      ownerSteamId64: 'preview-ct',
      position: decoyPos,
      effectTimeSec: 8.0,
    },
  );

  const detonations: MinimapDetonationEvent[] = [];

  // Flashbang: glides in flight across [0.04 .. 0.44], then triggers starburst detonation at 0.44
  const flashStart = { u: 0.46, v: 0.24 };
  const flashCtrl = { u: 0.56, v: 0.23 };
  const flashEnd = { u: 0.64, v: 0.36 };
  const flashDetonateT = 0.44;
  if (cycleT >= 0.04 && cycleT < flashDetonateT) {
    const p = (cycleT - 0.04) / (flashDetonateT - 0.04);
    const easedP = 1 - Math.pow(1 - p, 1.35);
    const arcPts = sampleArc(flashStart, flashCtrl, flashEnd, easedP, 12);
    trailsById.set('preview-flash-1', arcPts);
    grenades.push({
      id: 'preview-flash-1',
      type: 'flash',
      ownerSteamId64: 'preview-ct',
      position: arcPts[arcPts.length - 1],
      velocity: { x: 260, y: -175, z: 30 },
      effectTimeSec: 0,
    });
  } else if (cycleT >= flashDetonateT) {
    const elapsedDetMs = (cycleT - flashDetonateT) * RADAR_PREVIEW_SHOWCASE_CYCLE_MS;
    if (elapsedDetMs < TRAIL_FADE_DURATION_MS) {
      fadingTrails.push({
        id: 'preview-flash-1',
        type: 'flash',
        points: sampleArc(flashStart, flashCtrl, flashEnd, 1, 14),
        ownerSteamId64: 'preview-ct',
        startedAtMs: nowMs - elapsedDetMs,
        durationMs: TRAIL_FADE_DURATION_MS,
      });
    }
    if (elapsedDetMs < FLASH_DETONATION_DURATION_MS * 1.4) {
      detonations.push({
        id: 'preview-flash-det',
        type: 'flash',
        position: toWorld(flashEnd.u, flashEnd.v),
        startedAtMs: nowMs - elapsedDetMs,
        durationMs: FLASH_DETONATION_DURATION_MS * 1.4,
      });
    }
  }

  // HE Grenade: glides in flight across [0.46 .. 0.80], then triggers fiery blast ring at 0.80
  const heStart = { u: 0.74, v: 0.28 };
  const heCtrl = { u: 0.68, v: 0.43 };
  const heEnd = { u: 0.54, v: 0.47 };
  const heDetonateT = 0.8;
  if (cycleT >= 0.46 && cycleT < heDetonateT) {
    const p = (cycleT - 0.46) / (heDetonateT - 0.46);
    const easedP = 1 - Math.pow(1 - p, 1.3);
    const arcPts = sampleArc(heStart, heCtrl, heEnd, easedP, 12);
    trailsById.set('preview-he-1', arcPts);
    grenades.push({
      id: 'preview-he-1',
      type: 'he',
      ownerSteamId64: 'preview-t',
      position: arcPts[arcPts.length - 1],
      velocity: { x: -240, y: -250, z: 25 },
      effectTimeSec: 0,
    });
  } else if (cycleT >= heDetonateT) {
    const elapsedDetMs = (cycleT - heDetonateT) * RADAR_PREVIEW_SHOWCASE_CYCLE_MS;
    if (elapsedDetMs < TRAIL_FADE_DURATION_MS) {
      fadingTrails.push({
        id: 'preview-he-1',
        type: 'he',
        points: sampleArc(heStart, heCtrl, heEnd, 1, 14),
        ownerSteamId64: 'preview-t',
        startedAtMs: nowMs - elapsedDetMs,
        durationMs: TRAIL_FADE_DURATION_MS,
      });
    }
    if (elapsedDetMs < HE_DETONATION_DURATION_MS * 1.45) {
      detonations.push({
        id: 'preview-he-det',
        type: 'he',
        position: toWorld(heEnd.u, heEnd.v),
        startedAtMs: nowMs - elapsedDetMs,
        durationMs: HE_DETONATION_DURATION_MS * 1.45,
      });
    }
  }

  return { grenades, detonations, trailsById, fadingTrails };
}

/**
 * Generates static sample grenades covering all 6 utility types (Smoke, Incendiary,
 * Molotov, Decoy, Flashbang, HE) anchored to the active map's radar calibration bounds.
 */
export function buildRadarPreviewUtilityGrenades(
  calibration: Pick<MapRadarCalibration, 'pos_x' | 'pos_y' | 'scale' | 'lowerThresholdZ'>,
): LiveGrenadeState[] {
  const frameA = buildRadarPreviewShowcaseFrame(calibration, RADAR_PREVIEW_SHOWCASE_CYCLE_MS * 0.25);
  const frameB = buildRadarPreviewShowcaseFrame(calibration, RADAR_PREVIEW_SHOWCASE_CYCLE_MS * 0.6);
  const heSample = frameB.grenades.find((g) => g.type === 'he');
  return heSample ? [...frameA.grenades, heSample] : frameA.grenades;
}
