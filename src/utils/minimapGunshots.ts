import type { TeamSide, WorldVec3 } from '../types/stagex';

export const MUZZLE_FLASH_DURATION_MS = 120;
export const TRACER_STREAK_DURATION_MS = 150;
export const GUNSHOT_LIFETIME_MS = TRACER_STREAK_DURATION_MS;

export const MUZZLE_FLASH_COLOR = '#FFF3C4';
export const CT_TRACER_COLOR = '#00D2FF';
export const T_TRACER_COLOR = '#FFB800';

export interface MinimapGunshotPlayerInput {
  steamId64: string;
  teamSide: TeamSide;
  isAlive: boolean;
  activeWeapon?: string;
  ammoClip?: number;
  position?: WorldVec3;
  forward?: WorldVec3;
}

export interface MinimapGunshotRoundContext {
  mapName?: string;
  round?: number;
  ctScore?: number;
  tScore?: number;
  roundPhase?: 'freezetime' | 'live' | 'over';
}

export interface MinimapGunshotEvent {
  id: string;
  steamId64: string;
  teamSide: TeamSide;
  position: WorldVec3;
  forward: WorldVec3;
  weaponName: string;
  startedAtMs: number;
  muzzleDurationMs: number;
  tracerDurationMs: number;
}

export interface TrackedPlayerAmmoSnapshot {
  weaponName: string;
  ammoClip: number;
  isAlive: boolean;
}

export interface MinimapGunshotTrackerState {
  roundKey: string;
  prevBySteamId: Map<string, TrackedPlayerAmmoSnapshot>;
  activeGunshots: MinimapGunshotEvent[];
  nextSeq: number;
}

const NON_FIREARM_PATTERNS = [
  'knife',
  'bayonet',
  'c4',
  'flashbang',
  'smokegrenade',
  'hegrenade',
  'molotov',
  'incgrenade',
  'decoy',
  'grenade',
  'taser',
  'zeus',
  'fists',
  'melee',
  'breachcharge',
  'bumpmine',
  'shield',
  'tablet',
  'healthshot',
  'snowball',
  'tagrenade',
];

/**
 * Returns true only for ballistic firearms (rifles, SMGs, snipers, shotguns,
 * machine guns, pistols). Excludes knives, grenades, C4, and Zeus/Taser.
 */
export function isMinimapFirearmWeapon(weaponName: string | undefined | null): boolean {
  if (!weaponName) return false;
  const norm = weaponName.trim().toLowerCase();
  if (!norm) return false;
  for (const token of NON_FIREARM_PATTERNS) {
    if (norm.includes(token)) return false;
  }
  return true;
}

export function createInitialMinimapGunshotTracker(): MinimapGunshotTrackerState {
  return {
    roundKey: '',
    prevBySteamId: new Map(),
    activeGunshots: [],
    nextSeq: 1,
  };
}

function buildRoundKey(ctx: MinimapGunshotRoundContext): string {
  const mapName = (ctx.mapName ?? '').trim().toLowerCase();
  const round = typeof ctx.round === 'number' && Number.isFinite(ctx.round) ? ctx.round : 0;
  const totalScore =
    (typeof ctx.ctScore === 'number' && Number.isFinite(ctx.ctScore) ? ctx.ctScore : 0) +
    (typeof ctx.tScore === 'number' && Number.isFinite(ctx.tScore) ? ctx.tScore : 0);
  return `${mapName}:${round}:${totalScore}`;
}

function hasValidForwardVector(forward: WorldVec3 | undefined): forward is WorldVec3 {
  if (!forward) return false;
  if (!Number.isFinite(forward.x) || !Number.isFinite(forward.y)) return false;
  return forward.x !== 0 || forward.y !== 0;
}

function hasValidPosition(pos: WorldVec3 | undefined): pos is WorldVec3 {
  if (!pos) return false;
  return Number.isFinite(pos.x) && Number.isFinite(pos.y);
}

/**
 * Advances real-time gunshot detection across incoming CS2/CS:GO GSI ticks:
 * - Tracks each player's previous active weapon and ammo_clip keyed by SteamID64
 * - Triggers strictly when an alive player's active firearm has ammo_clip decrease
 *   while remaining on the exact same weapon
 * - Never triggers on weapon switches, reloads (ammo increasing), knives, grenades,
 *   C4, Zeus/Taser, dead/respawning players, freezetime, or round resets
 * - Auto-cleans expired gunshot events immediately once their 150ms lifetime completes
 */
export function stepMinimapGunshotTracker(
  prev: MinimapGunshotTrackerState,
  players: readonly MinimapGunshotPlayerInput[],
  roundContext: MinimapGunshotRoundContext,
  nowMs: number,
): MinimapGunshotTrackerState {
  const nextRoundKey = buildRoundKey(roundContext);
  const isRoundReset = prev.roundKey !== '' && prev.roundKey !== nextRoundKey;
  const isFreezetime = roundContext.roundPhase === 'freezetime';

  const nextPrevBySteamId = new Map<string, TrackedPlayerAmmoSnapshot>();

  if (isRoundReset || isFreezetime) {
    for (const p of players) {
      const curWeapon = (p.activeWeapon ?? '').trim().toLowerCase();
      const curAmmo =
        typeof p.ammoClip === 'number' && Number.isFinite(p.ammoClip) && p.ammoClip >= 0
          ? p.ammoClip
          : 0;
      nextPrevBySteamId.set(p.steamId64, {
        weaponName: curWeapon,
        ammoClip: curAmmo,
        isAlive: p.isAlive,
      });
    }
    return {
      roundKey: nextRoundKey,
      prevBySteamId: nextPrevBySteamId,
      activeGunshots: [],
      nextSeq: prev.nextSeq,
    };
  }

  const remainingGunshots = prev.activeGunshots.filter(
    (ev) => nowMs - ev.startedAtMs < ev.tracerDurationMs,
  );
  let nextSeq = prev.nextSeq;

  for (const p of players) {
    const curWeapon = (p.activeWeapon ?? '').trim().toLowerCase();
    const hasNumericAmmo =
      typeof p.ammoClip === 'number' && Number.isFinite(p.ammoClip) && p.ammoClip >= 0;
    const prior = prev.prevBySteamId.get(p.steamId64);
    const curAmmo = hasNumericAmmo ? p.ammoClip! : prior?.ammoClip ?? 0;

    if (
      prior &&
      prior.isAlive &&
      p.isAlive &&
      hasNumericAmmo &&
      isMinimapFirearmWeapon(curWeapon) &&
      prior.weaponName === curWeapon &&
      curAmmo < prior.ammoClip &&
      hasValidPosition(p.position) &&
      hasValidForwardVector(p.forward)
    ) {
      remainingGunshots.push({
        id: `shot-${nextSeq++}-${p.steamId64}`,
        steamId64: p.steamId64,
        teamSide: p.teamSide,
        position: { x: p.position.x, y: p.position.y, z: Number.isFinite(p.position.z) ? p.position.z : 0 },
        forward: { x: p.forward.x, y: p.forward.y, z: Number.isFinite(p.forward.z) ? p.forward.z : 0 },
        weaponName: curWeapon,
        startedAtMs: nowMs,
        muzzleDurationMs: MUZZLE_FLASH_DURATION_MS,
        tracerDurationMs: TRACER_STREAK_DURATION_MS,
      });
    }

    nextPrevBySteamId.set(p.steamId64, {
      weaponName: curWeapon,
      ammoClip: curAmmo,
      isAlive: p.isAlive,
    });
  }

  return {
    roundKey: nextRoundKey,
    prevBySteamId: nextPrevBySteamId,
    activeGunshots: remainingGunshots,
    nextSeq,
  };
}

/**
 * Time-driven sweeper executed on animation frames / timers between GSI ticks
 * so completed 150ms gunshot tracers are immediately removed with zero stuck lines.
 */
export function purgeExpiredMinimapGunshots(
  prev: MinimapGunshotTrackerState,
  nowMs: number,
): { state: MinimapGunshotTrackerState; changed: boolean } {
  if (prev.activeGunshots.length === 0) {
    return { state: prev, changed: false };
  }
  const remaining = prev.activeGunshots.filter(
    (ev) => nowMs - ev.startedAtMs < ev.tracerDurationMs,
  );
  if (remaining.length === prev.activeGunshots.length) {
    return { state: prev, changed: false };
  }
  return {
    changed: true,
    state: {
      ...prev,
      activeGunshots: remaining,
    },
  };
}
