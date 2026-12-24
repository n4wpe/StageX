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

/**
 * In 1024x1024 radar SVG space, jumps larger than this (e.g. respawn, teleport,
 * map/deck switch, or warmup spawn) snap immediately instead of sliding across the map.
 */
export const MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG = 140;

/**
 * Unwraps a player's directional heading angle so transitions across the
 * +180 / -180 (or 359 -> 1) boundary rotate along the shortest arc instead of spinning ~360°.
 */
export function unwrapPlayerHeadingDeg(
  prevDeg: number | undefined,
  nextDeg: number,
): number {
  if (typeof prevDeg !== 'number' || !Number.isFinite(prevDeg)) {
    return nextDeg;
  }
  if (!Number.isFinite(nextDeg)) {
    return prevDeg;
  }
  const delta = ((((nextDeg - prevDeg) % 360) + 540) % 360) - 180;
  return prevDeg + delta;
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
