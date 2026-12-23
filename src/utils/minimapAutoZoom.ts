import type { LiveGsiTelemetry, TeamSide } from '../types/stagex';

export const SVG_RADAR_SIZE = 1000;
export const BASE_PLAYER_CIRCLE_RADIUS = 25;
export const STANDALONE_PLAYER_CIRCLE_RADIUS = 12;
export const PLAYER_SLOT_FONT_DIAMETER_RATIO = 0.88; // ~88% of circle diameter (44 at r=25, 21.12 at r=12)
export const HOT_ZONE_MIN_ZOOM = 1.08;
export const HOT_ZONE_DEFAULT_MAX_ZOOM = 1.85;
export const HOT_ZONE_MAX_ZOOM = 2.4;
export const HOT_ZONE_ENGAGEMENT_DIST_SVG = 275;
export const HOT_ZONE_CLUSTER_ATTACH_DIST_SVG = 210;
export const HOT_ZONE_C4_RADIUS_SVG = 310;

export interface RadarSvgPlayerPoint {
  steamId64: string;
  teamSide: TeamSide;
  x: number;
  y: number;
}

export interface MinimapAutoZoomInput {
  enabled: boolean;
  roundPhase: 'freezetime' | 'live' | 'over' | undefined;
  alivePlayers: RadarSvgPlayerPoint[];
  c4SvgPos?: { x: number; y: number } | null;
  c4State?: LiveGsiTelemetry['round']['bombState'] | 'carried' | 'dropped' | null;
  baseZoom?: number;
  baseTranslateXPx?: number;
  baseTranslateYPx?: number;
  maxZoom?: number;
  paddingRatio?: number;
  canvasWidthPx: number;
  canvasHeightPx: number;
}

export interface MinimapAutoZoomResult {
  isHotZoneActive: boolean;
  hotZoneZoom: number;
  totalScale: number;
  panXPx: number;
  panYPx: number;
  finalTranslateXPx: number;
  finalTranslateYPx: number;
  markerScale: number;
  circleRadius: number;
  slotFontSize: number;
  targetCenterSvg: { x: number; y: number };
}

export interface MinimapPlayerCircleGeometry {
  circleRadius: number;
  spectatedRingRadius: number;
  slotFontSize: number;
  strokeWidth: number;
  spectatedRingStrokeWidth: number;
  triTipY: number;
  triBaseY: number;
  triHalfW: number;
  triStrokeWidth: number;
}

/**
 * Locks SVG slot number fontSize strictly proportional to circle diameter (~88%),
 * i.e. fontSize = circleRadius * 1.76 (44 at HUD r=25, 21.12 at standalone r=12).
 */
export function computePlayerSlotFontSize(circleRadius: number): number {
  const safeR = Number.isFinite(circleRadius) && circleRadius > 0 ? circleRadius : BASE_PLAYER_CIRCLE_RADIUS;
  return Number((safeR * 2 * PLAYER_SLOT_FONT_DIAMETER_RATIO).toFixed(2));
}

/**
 * Computes crisp, non-overlapping SVG marker geometry in the 1000x1000 radar viewBox:
 * - Standard In-Game HUD widget: r=25, spectated outer white ring r=31, slot fontSize=44
 * - Standalone Web /minimap view: r=12, spectated outer white ring r=16, slot fontSize=21.12
 */
export function resolveMinimapPlayerCircleGeometry(standalone = false): MinimapPlayerCircleGeometry {
  const circleRadius = standalone ? STANDALONE_PLAYER_CIRCLE_RADIUS : BASE_PLAYER_CIRCLE_RADIUS;
  const spectatedRingRadius = standalone ? 16 : 31;
  return {
    circleRadius,
    spectatedRingRadius,
    slotFontSize: computePlayerSlotFontSize(circleRadius),
    strokeWidth: standalone ? 1.6 : 2.6,
    spectatedRingStrokeWidth: standalone ? 1.9 : 2.8,
    triTipY: Number((-circleRadius * 1.66).toFixed(2)),
    triBaseY: Number((-circleRadius * 1.24).toFixed(2)),
    triHalfW: Number((circleRadius * 0.34).toFixed(2)),
    triStrokeWidth: standalone ? 1.3 : 2.0,
  };
}

function clamp(value: number, min: number, max: number): number {
  if (min > max) return min;
  return Math.max(min, Math.min(max, value));
}

function buildInactiveResult(
  baseZoom: number,
  baseTranslateXPx = 0,
  baseTranslateYPx = 0,
): MinimapAutoZoomResult {
  const circleRadius = BASE_PLAYER_CIRCLE_RADIUS;
  return {
    isHotZoneActive: false,
    hotZoneZoom: 1.0,
    totalScale: baseZoom,
    panXPx: 0,
    panYPx: 0,
    finalTranslateXPx: baseTranslateXPx,
    finalTranslateYPx: baseTranslateYPx,
    markerScale: 1.0,
    circleRadius,
    slotFontSize: computePlayerSlotFontSize(circleRadius),
    targetCenterSvg: { x: SVG_RADAR_SIZE / 2, y: SVG_RADAR_SIZE / 2 },
  };
}

/**
 * Computes dynamic broadcast radar auto-zoom & clamped panning around active players and
 * planted C4. Automatically returns to 1.0x full-map overview when disabled, during
 * freezetime, when no alive players are present, or when players span the full map.
 * Never reveals dead space outside the fitted radar viewport bounds.
 */
export function computeMinimapHotZoneTransform(
  input?: Partial<MinimapAutoZoomInput>,
): MinimapAutoZoomResult {
  const baseZoom =
    typeof input?.baseZoom === 'number' && Number.isFinite(input.baseZoom) && input.baseZoom > 0
      ? input.baseZoom
      : 1.0;
  const baseTranslateXPx =
    typeof input?.baseTranslateXPx === 'number' && Number.isFinite(input.baseTranslateXPx)
      ? input.baseTranslateXPx
      : 0;
  const baseTranslateYPx =
    typeof input?.baseTranslateYPx === 'number' && Number.isFinite(input.baseTranslateYPx)
      ? input.baseTranslateYPx
      : 0;

  if (!input || !input.enabled) {
    return buildInactiveResult(baseZoom, baseTranslateXPx, baseTranslateYPx);
  }

  if (input.roundPhase === 'freezetime') {
    return buildInactiveResult(baseZoom, baseTranslateXPx, baseTranslateYPx);
  }

  const canvasWidthPx =
    typeof input.canvasWidthPx === 'number' && Number.isFinite(input.canvasWidthPx) && input.canvasWidthPx > 0
      ? input.canvasWidthPx
      : 349;
  const canvasHeightPx =
    typeof input.canvasHeightPx === 'number' && Number.isFinite(input.canvasHeightPx) && input.canvasHeightPx > 0
      ? input.canvasHeightPx
      : canvasWidthPx;

  const alivePlayers = Array.isArray(input.alivePlayers)
    ? input.alivePlayers.filter(
        (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
      )
    : [];

  if (alivePlayers.length === 0) {
    return buildInactiveResult(baseZoom, baseTranslateXPx, baseTranslateYPx);
  }

  const focusPoints: Array<{ x: number; y: number }> = alivePlayers.map((p) => ({
    x: clamp(p.x, 0, SVG_RADAR_SIZE),
    y: clamp(p.y, 0, SVG_RADAR_SIZE),
  }));

  if (
    input.c4SvgPos &&
    Number.isFinite(input.c4SvgPos.x) &&
    Number.isFinite(input.c4SvgPos.y) &&
    (input.c4State === 'planted' || input.c4State === 'defused' || input.c4State === 'exploded')
  ) {
    focusPoints.push({
      x: clamp(input.c4SvgPos.x, 0, SVG_RADAR_SIZE),
      y: clamp(input.c4SvgPos.y, 0, SVG_RADAR_SIZE),
    });
  }

  // Project focus points into the fitted canvas coordinate space [0..canvasWidthPx] x [0..canvasHeightPx]
  let minFx = Infinity;
  let maxFx = -Infinity;
  let minFy = Infinity;
  let maxFy = -Infinity;
  let minSvgX = Infinity;
  let maxSvgX = -Infinity;
  let minSvgY = Infinity;
  let maxSvgY = -Infinity;

  for (const pt of focusPoints) {
    const fx = baseTranslateXPx + (pt.x / SVG_RADAR_SIZE) * canvasWidthPx * baseZoom;
    const fy = baseTranslateYPx + (pt.y / SVG_RADAR_SIZE) * canvasWidthPx * baseZoom;
    if (fx < minFx) minFx = fx;
    if (fx > maxFx) maxFx = fx;
    if (fy < minFy) minFy = fy;
    if (fy > maxFy) maxFy = fy;
    if (pt.x < minSvgX) minSvgX = pt.x;
    if (pt.x > maxSvgX) maxSvgX = pt.x;
    if (pt.y < minSvgY) minSvgY = pt.y;
    if (pt.y > maxSvgY) maxSvgY = pt.y;
  }

  const maxZoom =
    typeof input.maxZoom === 'number' && Number.isFinite(input.maxZoom)
      ? clamp(input.maxZoom, 1.2, HOT_ZONE_MAX_ZOOM)
      : HOT_ZONE_DEFAULT_MAX_ZOOM;
  const paddingRatio =
    typeof input.paddingRatio === 'number' && Number.isFinite(input.paddingRatio)
      ? clamp(input.paddingRatio, 0.08, 0.3)
      : 0.16;

  const padPx = Math.min(canvasWidthPx, canvasHeightPx) * paddingRatio;
  const paddedSpanX = Math.max(1, maxFx - minFx + padPx * 2);
  const paddedSpanY = Math.max(1, maxFy - minFy + padPx * 2);

  const fitZoomX = canvasWidthPx / paddedSpanX;
  const fitZoomY = canvasHeightPx / paddedSpanY;
  const rawZoom = Math.min(fitZoomX, fitZoomY);

  if (!Number.isFinite(rawZoom) || rawZoom < HOT_ZONE_MIN_ZOOM) {
    return buildInactiveResult(baseZoom, baseTranslateXPx, baseTranslateYPx);
  }

  const hotZoneZoom = Number(clamp(rawZoom, 1.0, maxZoom).toFixed(4));
  const centerFx = (minFx + maxFx) / 2;
  const centerFy = (minFy + maxFy) / 2;
  const centerSvgX = (minSvgX + maxSvgX) / 2;
  const centerSvgY = (minSvgY + maxSvgY) / 2;

  const desiredPanX = canvasWidthPx / 2 - centerFx * hotZoneZoom;
  const desiredPanY = canvasHeightPx / 2 - centerFy * hotZoneZoom;

  // Strictly clamp panning so the fitted radar edges never leave the canvas frame
  const minPanX = canvasWidthPx * (1 - hotZoneZoom);
  const minPanY = canvasHeightPx * (1 - hotZoneZoom);
  const panXPx = Number(clamp(desiredPanX, minPanX, 0).toFixed(2));
  const panYPx = Number(clamp(desiredPanY, minPanY, 0).toFixed(2));

  const totalScale = Number((baseZoom * hotZoneZoom).toFixed(4));
  const finalTranslateXPx = Number((panXPx + baseTranslateXPx * hotZoneZoom).toFixed(2));
  const finalTranslateYPx = Number((panYPx + baseTranslateYPx * hotZoneZoom).toFixed(2));

  // Gentle inverse marker compensation so dots/numbers stay readable when zoomed in
  const markerScale = Number((1 / Math.pow(hotZoneZoom, 0.65)).toFixed(4));
  const circleRadius = Number((BASE_PLAYER_CIRCLE_RADIUS * markerScale).toFixed(2));

  return {
    isHotZoneActive: hotZoneZoom > 1.01,
    hotZoneZoom,
    totalScale,
    panXPx,
    panYPx,
    finalTranslateXPx,
    finalTranslateYPx,
    markerScale,
    circleRadius,
    slotFontSize: computePlayerSlotFontSize(circleRadius),
    targetCenterSvg: {
      x: Number(centerSvgX.toFixed(1)),
      y: Number(centerSvgY.toFixed(1)),
    },
  };
}
