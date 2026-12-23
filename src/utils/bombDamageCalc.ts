import type { WorldVec3 } from '../types/stagex';

/**
 * Official CS2 / CS:GO map C4 base blast radii (`c4radius` / `m_flDamage`).
 * Maps like Mirage, Nuke, Overpass, and Ancient use larger blast radii (~650),
 * while Inferno, Dust II, Anubis, Train, Vertigo, and Cache default to ~500.
 */
const MAP_C4_RADIUS_BY_NAME: Record<string, number> = {
  de_mirage: 650,
  mirage: 650,
  de_nuke: 650,
  nuke: 650,
  de_overpass: 650,
  overpass: 650,
  de_ancient: 650,
  ancient: 650,
  de_dust2: 500,
  dust2: 500,
  de_inferno: 500,
  inferno: 500,
  de_anubis: 500,
  anubis: 500,
  de_train: 500,
  train: 500,
  de_vertigo: 500,
  vertigo: 500,
  de_cache: 500,
  cache: 500,
};

const DEFAULT_C4_RADIUS = 500;
/** Approximate CS2 shockwave outward propagation speed in Hammer units per second */
const CS2_SHOCKWAVE_SPEED_UPS = 4200;
const MAX_SHOCKWAVE_DELAY_MS = 340;

export function resolveMapC4Radius(mapName?: string | null): number {
  const key = (mapName ?? '').trim().toLowerCase();
  if (!key) return DEFAULT_C4_RADIUS;
  return MAP_C4_RADIUS_BY_NAME[key] ?? DEFAULT_C4_RADIUS;
}

export interface ProjectedBombDamageResult {
  /** Projected HP lost to the C4 explosion, clamped to [0, currentHp] */
  projectedHpLoss: number;
  /** Raw post-armor blast damage before clamping to currentHp */
  rawPostArmorDamage: number;
  /** Projected remaining HP after explosion [0, currentHp] */
  remainingHp: number;
  /** Width (% of 100-HP bar) of the yellow possible-loss segment */
  lossPercentOfBar: number;
  /** Offset (% from outer edge) where the yellow possible-loss segment starts */
  remainingPercentOfBar: number;
  /** True when the projected blast damage is enough to eliminate the player */
  isLethal: boolean;
  /** 3D distance in Hammer units from bomb to player */
  distanceUnits: number;
  /** CS2 shockwave arrival delay in ms (closer players get hit first, farther later) */
  shockwaveDelayMs: number;
}

/**
 * Projects a player's expected HP loss and CS2 shockwave arrival delay when the planted C4 explodes.
 * Uses the Source engine Gaussian blast falloff scaled by map C4 radius + Kevlar 50% armor mitigation.
 */
export function computeProjectedBombDamage(params: {
  playerHp: number;
  playerArmor: number;
  isAlive: boolean;
  playerPosition?: WorldVec3 | null;
  bombPosition?: WorldVec3 | null;
  mapName?: string | null;
}): ProjectedBombDamageResult {
  const safeHp = params.isAlive ? Math.max(0, Math.min(100, Math.round(params.playerHp))) : 0;
  if (!params.isAlive || safeHp <= 0 || !params.playerPosition || !params.bombPosition) {
    return {
      projectedHpLoss: 0,
      rawPostArmorDamage: 0,
      remainingHp: safeHp,
      lossPercentOfBar: 0,
      remainingPercentOfBar: safeHp,
      isLethal: false,
      distanceUnits: Infinity,
      shockwaveDelayMs: 0,
    };
  }

  const dx = params.playerPosition.x - params.bombPosition.x;
  const dy = params.playerPosition.y - params.bombPosition.y;
  const dz = params.playerPosition.z - params.bombPosition.z;
  const distanceUnits = Math.sqrt(dx * dx + dy * dy + dz * dz);

  const c4Radius = resolveMapC4Radius(params.mapName);
  const maxBlastRange = c4Radius * 3.5;

  if (distanceUnits > maxBlastRange) {
    return {
      projectedHpLoss: 0,
      rawPostArmorDamage: 0,
      remainingHp: safeHp,
      lossPercentOfBar: 0,
      remainingPercentOfBar: safeHp,
      isLethal: false,
      distanceUnits,
      shockwaveDelayMs: 0,
    };
  }

  const scale = c4Radius / 500;
  const a = 450.7 * scale;
  const b = 75.68 * scale;
  const c = 789.2 * scale;
  const d = (distanceUnits - b) / c;
  const rawDamage = a * Math.exp(-0.5 * d * d);

  if (!Number.isFinite(rawDamage) || rawDamage < 1) {
    return {
      projectedHpLoss: 0,
      rawPostArmorDamage: 0,
      remainingHp: safeHp,
      lossPercentOfBar: 0,
      remainingPercentOfBar: safeHp,
      isLethal: false,
      distanceUnits,
      shockwaveDelayMs: 0,
    };
  }

  // Kevlar armor absorbs 50% of C4 blast damage (armor ratio 0.5, armor cost multiplier 0.5)
  const armor = Math.max(0, Math.min(100, params.playerArmor || 0));
  let postArmorDamage = rawDamage;
  if (armor > 0) {
    const armorRatio = 0.5;
    const armorBonus = 0.5;
    let newDamage = rawDamage * armorRatio;
    const armorCost = (rawDamage - newDamage) * armorBonus;
    if (armorCost > armor) {
      newDamage = rawDamage - armor / armorBonus;
    }
    postArmorDamage = newDamage;
  }

  const roundedDamage = Math.max(0, Math.floor(postArmorDamage));
  const projectedHpLoss = Math.min(safeHp, roundedDamage);
  const remainingHp = Math.max(0, safeHp - projectedHpLoss);
  const shockwaveDelayMs = Math.round(
    Math.min(MAX_SHOCKWAVE_DELAY_MS, (distanceUnits / CS2_SHOCKWAVE_SPEED_UPS) * 1000),
  );

  return {
    projectedHpLoss,
    rawPostArmorDamage: roundedDamage,
    remainingHp,
    lossPercentOfBar: projectedHpLoss,
    remainingPercentOfBar: remainingHp,
    isLethal: roundedDamage >= safeHp && safeHp > 0,
    distanceUnits,
    shockwaveDelayMs,
  };
}
