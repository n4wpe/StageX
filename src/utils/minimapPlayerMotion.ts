export interface MinimapPlayerMotionInput {
  steamId64: string;
  x: number;
  y: number;
  headingDeg: number;
}

export interface MinimapPlayerMotionEntry {
  x: number;
  y: number;
  headingDeg: number;
  shouldGlide: boolean;
}

export interface MinimapPlayerMotionStepResult {
  entries: Map<string, MinimapPlayerMotionEntry>;
  roundContextKey: string;
}

export interface MinimapSmoothPlayerState {
  x: number;
  y: number;
  headingDeg: number;
  targetX: number;
  targetY: number;
  targetHeadingDeg: number;
}

export interface MinimapSmoothPointInput {
  id: string;
  x: number;
  y: number;
}

export interface MinimapSmoothPointState {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
}

/**
 * In 1000x1000 radar SVG space, jumps larger than this (e.g. respawn, teleport,
 * map/deck switch, or warmup spawn) snap immediately instead of sliding across the map.
 */
export const MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG = 140;

/**
 * Airborne grenade teleport threshold in SVG units (higher than players because fast throws
 * travel further per GSI tick).
 */
export const MINIMAP_GRENADE_TELEPORT_THRESHOLD_SVG = 240;

/**
 * Frame-rate-independent exponential smoothing time constants (ms).
 * Tuned so 20Hz-64Hz GSI packets glide silkily at 60/120/144fps with zero dead-stops,
 * zero CSS-transition restart jitter, and <2 frames of perceived lag.
 */
export const MINIMAP_PLAYER_POS_TAU_MS = 52;
export const MINIMAP_PLAYER_HEADING_TAU_MS = 42;
export const MINIMAP_GRENADE_POS_TAU_MS = 40;

export const MINIMAP_SMOOTH_SETTLE_POS_EPSILON = 0.03;
export const MINIMAP_SMOOTH_SETTLE_DEG_EPSILON = 0.08;
export const MINIMAP_MAX_SMOOTH_DT_MS = 100;
export const MINIMAP_RESUME_SNAP_DT_MS = 350;

/**
 * Normalizes an angle in degrees into (-180, 180] once settled so unbounded
 * unwrapping never accumulates huge float magnitudes over long matches.
 */
export function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 ? 180 : wrapped;
}

/**
 * Unwraps a player's directional heading angle so transitions across the
 * +180 / -180 (or 359 -> 1) boundary rotate along the shortest arc instead of spinning ~360°.
 */
export function unwrapPlayerHeadingDeg(
  prevDeg: number | undefined,
  nextDeg: number,
): number {
  if (typeof prevDeg !== 'number' || !Number.isFinite(prevDeg)) {
    return Number.isFinite(nextDeg) ? nextDeg : 0;
  }
  if (!Number.isFinite(nextDeg)) {
    return prevDeg;
  }
  const delta = ((((nextDeg - prevDeg) % 360) + 540) % 360) - 180;
  return prevDeg + delta;
}

/**
 * Frame-rate-independent exponential smoothing factor: 1 - exp(-dt / tau).
 * Produces identical motion curves regardless of monitor refresh rate (60Hz / 120Hz / 144Hz).
 */
export function computeSmoothAlpha(dtMs: number, tauMs: number): number {
  if (!Number.isFinite(dtMs) || dtMs <= 0) return 0;
  if (!Number.isFinite(tauMs) || tauMs <= 0) return 1;
  const clampedDt = Math.min(dtMs, MINIMAP_MAX_SMOOTH_DT_MS);
  return 1 - Math.exp(-clampedDt / tauMs);
}

/**
 * Synchronizes raw GSI target positions & headings into the mutable 60fps smooth state map.
 * Snaps immediately on first sighting, map/round resets, or teleport-distance jumps;
 * otherwise updates targets smoothly without interrupting ongoing interpolation.
 */
export function syncMinimapSmoothPlayers(
  stateMap: Map<string, MinimapSmoothPlayerState>,
  prevContextKey: string,
  nextContextKey: string,
  players: readonly MinimapPlayerMotionInput[],
  forceSnap = false,
): { roundContextKey: string; hasMotion: boolean } {
  const isReset =
    forceSnap ||
    (prevContextKey !== '' && prevContextKey !== nextContextKey);

  const seenIds = new Set<string>();
  let hasMotion = false;

  for (let i = 0; i < players.length; i += 1) {
    const p = players[i];
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    seenIds.add(p.steamId64);

    const safeHeading = Number.isFinite(p.headingDeg) ? p.headingDeg : 0;
    const existing = !isReset ? stateMap.get(p.steamId64) : undefined;

    if (!existing) {
      const normalized = normalizeAngleDeg(safeHeading);
      stateMap.set(p.steamId64, {
        x: p.x,
        y: p.y,
        headingDeg: normalized,
        targetX: p.x,
        targetY: p.y,
        targetHeadingDeg: normalized,
      });
      continue;
    }

    const distFromCurrent = Math.hypot(p.x - existing.x, p.y - existing.y);
    const distFromTarget = Math.hypot(p.x - existing.targetX, p.y - existing.targetY);
    const isTeleport =
      distFromCurrent > MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG &&
      distFromTarget > MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG;

    if (isTeleport) {
      const normalized = normalizeAngleDeg(safeHeading);
      existing.x = p.x;
      existing.y = p.y;
      existing.headingDeg = normalized;
      existing.targetX = p.x;
      existing.targetY = p.y;
      existing.targetHeadingDeg = normalized;
      continue;
    }

    existing.targetX = p.x;
    existing.targetY = p.y;
    existing.targetHeadingDeg = unwrapPlayerHeadingDeg(
      existing.targetHeadingDeg,
      safeHeading,
    );

    if (
      Math.abs(existing.targetX - existing.x) > MINIMAP_SMOOTH_SETTLE_POS_EPSILON ||
      Math.abs(existing.targetY - existing.y) > MINIMAP_SMOOTH_SETTLE_POS_EPSILON ||
      Math.abs(existing.targetHeadingDeg - existing.headingDeg) >
        MINIMAP_SMOOTH_SETTLE_DEG_EPSILON
    ) {
      hasMotion = true;
    }
  }

  for (const key of stateMap.keys()) {
    if (!seenIds.has(key)) {
      stateMap.delete(key);
    }
  }

  return {
    roundContextKey: nextContextKey,
    hasMotion,
  };
}

/**
 * Advances all smoothly interpolated players by `dtMs` milliseconds.
 * Returns `true` while any player is still approaching its target (so the rAF loop keeps running),
 * and `false` once all players have settled (allowing the rAF loop to idle at 0% CPU).
 */
export function advanceMinimapSmoothPlayers(
  stateMap: Map<string, MinimapSmoothPlayerState>,
  dtMs: number,
  timescale = 1,
): boolean {
  if (stateMap.size === 0) return false;
  if (!Number.isFinite(dtMs) || dtMs <= 0) return true;

  // After tab suspension or long stall, snap cleanly instead of sliding stale positions
  if (dtMs >= MINIMAP_RESUME_SNAP_DT_MS) {
    for (const entry of stateMap.values()) {
      entry.x = entry.targetX;
      entry.y = entry.targetY;
      const settledDeg = normalizeAngleDeg(entry.targetHeadingDeg);
      entry.headingDeg = settledDeg;
      entry.targetHeadingDeg = settledDeg;
    }
    return false;
  }

  const safeScale = Number.isFinite(timescale)
    ? Math.max(0.15, Math.min(4, timescale))
    : 1;
  const effectiveDt = Math.min(dtMs, MINIMAP_MAX_SMOOTH_DT_MS) * safeScale;
  const posAlpha = computeSmoothAlpha(effectiveDt, MINIMAP_PLAYER_POS_TAU_MS);
  const degAlpha = computeSmoothAlpha(effectiveDt, MINIMAP_PLAYER_HEADING_TAU_MS);

  let anyMoving = false;

  for (const entry of stateMap.values()) {
    const dx = entry.targetX - entry.x;
    const dy = entry.targetY - entry.y;
    const dDeg = entry.targetHeadingDeg - entry.headingDeg;

    if (
      Math.abs(dx) <= MINIMAP_SMOOTH_SETTLE_POS_EPSILON &&
      Math.abs(dy) <= MINIMAP_SMOOTH_SETTLE_POS_EPSILON
    ) {
      entry.x = entry.targetX;
      entry.y = entry.targetY;
    } else {
      entry.x += dx * posAlpha;
      entry.y += dy * posAlpha;
      anyMoving = true;
    }

    if (Math.abs(dDeg) <= MINIMAP_SMOOTH_SETTLE_DEG_EPSILON) {
      const settledDeg = normalizeAngleDeg(entry.targetHeadingDeg);
      entry.headingDeg = settledDeg;
      entry.targetHeadingDeg = settledDeg;
    } else {
      entry.headingDeg += dDeg * degAlpha;
      anyMoving = true;
    }
  }

  return anyMoving;
}

/**
 * Synchronizes airborne grenade / decoy positions into a mutable 60fps smooth point map.
 */
export function syncMinimapSmoothPoints(
  stateMap: Map<string, MinimapSmoothPointState>,
  prevContextKey: string,
  nextContextKey: string,
  points: readonly MinimapSmoothPointInput[],
  forceSnap = false,
): { roundContextKey: string; hasMotion: boolean } {
  const isReset =
    forceSnap ||
    (prevContextKey !== '' && prevContextKey !== nextContextKey);

  const seenIds = new Set<string>();
  let hasMotion = false;

  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i];
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    seenIds.add(pt.id);

    const existing = !isReset ? stateMap.get(pt.id) : undefined;
    if (!existing) {
      stateMap.set(pt.id, {
        x: pt.x,
        y: pt.y,
        targetX: pt.x,
        targetY: pt.y,
      });
      continue;
    }

    const dist = Math.hypot(pt.x - existing.x, pt.y - existing.y);
    if (dist > MINIMAP_GRENADE_TELEPORT_THRESHOLD_SVG) {
      existing.x = pt.x;
      existing.y = pt.y;
      existing.targetX = pt.x;
      existing.targetY = pt.y;
      continue;
    }

    existing.targetX = pt.x;
    existing.targetY = pt.y;
    if (
      Math.abs(existing.targetX - existing.x) > MINIMAP_SMOOTH_SETTLE_POS_EPSILON ||
      Math.abs(existing.targetY - existing.y) > MINIMAP_SMOOTH_SETTLE_POS_EPSILON
    ) {
      hasMotion = true;
    }
  }

  for (const key of stateMap.keys()) {
    if (!seenIds.has(key)) {
      stateMap.delete(key);
    }
  }

  return {
    roundContextKey: nextContextKey,
    hasMotion,
  };
}

/**
 * Advances smoothly interpolated airborne grenade positions by `dtMs` milliseconds.
 */
export function advanceMinimapSmoothPoints(
  stateMap: Map<string, MinimapSmoothPointState>,
  dtMs: number,
  timescale = 1,
): boolean {
  if (stateMap.size === 0) return false;
  if (!Number.isFinite(dtMs) || dtMs <= 0) return true;

  if (dtMs >= MINIMAP_RESUME_SNAP_DT_MS) {
    for (const entry of stateMap.values()) {
      entry.x = entry.targetX;
      entry.y = entry.targetY;
    }
    return false;
  }

  const safeScale = Number.isFinite(timescale)
    ? Math.max(0.15, Math.min(4, timescale))
    : 1;
  const effectiveDt = Math.min(dtMs, MINIMAP_MAX_SMOOTH_DT_MS) * safeScale;
  const alpha = computeSmoothAlpha(effectiveDt, MINIMAP_GRENADE_POS_TAU_MS);

  let anyMoving = false;
  for (const entry of stateMap.values()) {
    const dx = entry.targetX - entry.x;
    const dy = entry.targetY - entry.y;
    if (
      Math.abs(dx) <= MINIMAP_SMOOTH_SETTLE_POS_EPSILON &&
      Math.abs(dy) <= MINIMAP_SMOOTH_SETTLE_POS_EPSILON
    ) {
      entry.x = entry.targetX;
      entry.y = entry.targetY;
    } else {
      entry.x += dx * alpha;
      entry.y += dy * alpha;
      anyMoving = true;
    }
  }

  return anyMoving;
}

/**
 * Computes per-player smooth glide state & unwrapped heading angles for minimap markers.
 * Pure & immutable so callers can safely compute inside render without mutating refs during StrictMode.
 */
export function stepMinimapPlayerMotion(
  prevEntries: ReadonlyMap<string, MinimapPlayerMotionEntry>,
  prevRoundContextKey: string,
  nextRoundContextKey: string,
  players: readonly MinimapPlayerMotionInput[],
  forceSnap = false,
): MinimapPlayerMotionStepResult {
  const isRoundReset =
    forceSnap ||
    (prevRoundContextKey !== '' && prevRoundContextKey !== nextRoundContextKey);

  const entries = new Map<string, MinimapPlayerMotionEntry>();
  for (let i = 0; i < players.length; i += 1) {
    const p = players[i];
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const prev = !isRoundReset ? prevEntries.get(p.steamId64) : undefined;
    if (!prev) {
      entries.set(p.steamId64, {
        x: p.x,
        y: p.y,
        headingDeg: Number.isFinite(p.headingDeg) ? p.headingDeg : 0,
        shouldGlide: false,
      });
      continue;
    }

    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    const distance = Math.hypot(dx, dy);
    const isTeleport = distance > MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG;
    const unwrappedHeading = isTeleport
      ? Number.isFinite(p.headingDeg)
        ? p.headingDeg
        : prev.headingDeg
      : unwrapPlayerHeadingDeg(prev.headingDeg, p.headingDeg);

    entries.set(p.steamId64, {
      x: p.x,
      y: p.y,
      headingDeg: unwrappedHeading,
      shouldGlide: !isTeleport,
    });
  }

  return {
    entries,
    roundContextKey: nextRoundContextKey,
  };
}
