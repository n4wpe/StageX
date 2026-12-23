import type { WorldVec3 } from '../types/stagex';

export interface MapRadarCalibration {
  mapName: string;
  pos_x: number;
  pos_y: number;
  scale: number;
  lowerThresholdZ?: number;
  /** Optional lower-deck origin/scale in 1024x1024 space for stacked dual-level PNGs (de_nuke, de_vertigo) */
  lowerPosX?: number;
  lowerPosY?: number;
  lowerScale?: number;
}

export const RADAR_IMAGE_SIZE = 1024;

export const MAP_RADAR_CALIBRATIONS: Record<string, MapRadarCalibration> = {
  de_ancient: {
    mapName: 'de_ancient',
    pos_x: -2604,
    pos_y: 1771,
    scale: 4.271,
  },
  de_anubis: {
    mapName: 'de_anubis',
    pos_x: -2796,
    pos_y: 3328,
    scale: 5.22,
  },
  de_cache: {
    mapName: 'de_cache',
    pos_x: -2000,
    pos_y: 3250,
    scale: 5.5,
  },
  de_dust2: {
    mapName: 'de_dust2',
    pos_x: -2476,
    pos_y: 3239,
    scale: 4.4,
  },
  de_inferno: {
    mapName: 'de_inferno',
    pos_x: -2087,
    pos_y: 3870,
    scale: 4.9,
  },
  de_mirage: {
    mapName: 'de_mirage',
    pos_x: -3230,
    pos_y: 1713,
    scale: 5.0,
  },
  de_nuke: {
    mapName: 'de_nuke',
    pos_x: -3320,
    pos_y: 1185,
    scale: 7.0,
    lowerThresholdZ: -495,
    lowerPosX: -3345,
    lowerPosY: 4470,
    lowerScale: 7.0,
  },
  de_overpass: {
    mapName: 'de_overpass',
    pos_x: -4831,
    pos_y: 1781,
    scale: 5.2,
  },
  de_train: {
    mapName: 'de_train',
    pos_x: -2308,
    pos_y: 2078,
    scale: 4.082,
  },
  de_vertigo: {
    mapName: 'de_vertigo',
    pos_x: -3880,
    pos_y: 1360,
    scale: 4.9,
    lowerThresholdZ: 11700,
    lowerPosX: -3853,
    lowerPosY: 3516,
    lowerScale: 4.9,
  },
};

/**
 * Normalizes incoming GSI map names:
 * - Strips workshop prefixes (e.g. "workshop/3070894998/de_ancient_night" -> "de_ancient_night")
 * - Trims and lowercases
 * - Maps "de_ancient_night" automatically to "de_ancient" for daylight radar & coordinates
 */
export function normalizeRadarMapName(rawMapName: string | null | undefined): string {
  const cleaned = (rawMapName ?? '').trim().toLowerCase();
  if (!cleaned) return 'de_mirage';

  // Strip any workshop or directory prefixes (supports forward or back slashes)
  const segments = cleaned.split(/[/\\]/).filter(Boolean);
  const baseName = segments.length > 0 ? segments[segments.length - 1] : cleaned;

  if (baseName === 'de_ancient_night') {
    return 'de_ancient';
  }
  return baseName;
}

export type RadarDeckLevel = 'upper' | 'lower';

/**
 * Returns true for two-level stacked CS2 maps (de_nuke, de_vertigo).
 */
export function hasLowerRadarLevel(rawMapName: string | null | undefined): boolean {
  const normalizedMapName = normalizeRadarMapName(rawMapName);
  const calibration = MAP_RADAR_CALIBRATIONS[normalizedMapName];
  return Boolean(calibration && typeof calibration.lowerThresholdZ === 'number');
}

/**
 * Classifies a world Z elevation into 'upper' or 'lower' deck for a given map calibration.
 * Single-level maps or missing Z coordinates always resolve to 'upper'.
 */
export function resolveEntityRadarLevel(
  entityZ: number | undefined | null,
  calibration: MapRadarCalibration,
): RadarDeckLevel {
  if (typeof calibration.lowerThresholdZ !== 'number') return 'upper';
  if (typeof entityZ !== 'number' || !Number.isFinite(entityZ)) return 'upper';
  return entityZ < calibration.lowerThresholdZ ? 'lower' : 'upper';
}

export interface ResolvedMapRadarConfig {
  normalizedMapName: string;
  imageUrl: string;
  isLowerLevel: boolean;
  hasLowerDeck: boolean;
  calibration: MapRadarCalibration;
}

/**
 * Resolves active radar PNG URL (/minimaps/*.png) and calibration metadata for a given GSI map name
 * and currently spectated player's Z-coordinate (handling stacked Nuke and Vertigo decks).
 * When `levelOverride` is provided ('upper' | 'lower'), it forces that deck on two-level maps.
 */
export function resolveMapRadarConfig(
  rawMapName: string | null | undefined,
  spectatedZ?: number | null,
  levelOverride?: RadarDeckLevel,
): ResolvedMapRadarConfig {
  const normalizedMapName = normalizeRadarMapName(rawMapName);
  const calibration =
    MAP_RADAR_CALIBRATIONS[normalizedMapName] ?? MAP_RADAR_CALIBRATIONS.de_mirage;

  const hasLowerDeck = typeof calibration.lowerThresholdZ === 'number';
  const isLowerLevel =
    hasLowerDeck &&
    (levelOverride === 'lower'
      ? true
      : levelOverride === 'upper'
        ? false
        : typeof spectatedZ === 'number' &&
          Number.isFinite(spectatedZ) &&
          spectatedZ < calibration.lowerThresholdZ!);

  const imageUrl = `/minimaps/${normalizedMapName}.png`;

  return {
    normalizedMapName,
    imageUrl,
    isLowerLevel,
    hasLowerDeck,
    calibration,
  };
}

export interface RadarPoint {
  pixelX: number;
  pixelY: number;
  xPct: number;
  yPct: number;
}

/**
 * Official Valve World-to-Radar Coordinate Conversion into 1024x1024 radar pixels
 * and normalized [0..100] percentages. When `entityZ` falls below `lowerThresholdZ`
 * on stacked dual-deck maps (de_nuke, de_vertigo), uses the lower-deck origin/scale.
 */
export function worldToRadarCoords(
  worldX: number,
  worldY: number,
  calibration: MapRadarCalibration,
  entityZ?: number | null,
): RadarPoint {
  const isLower =
    typeof calibration.lowerThresholdZ === 'number' &&
    typeof entityZ === 'number' &&
    Number.isFinite(entityZ) &&
    entityZ < calibration.lowerThresholdZ;
  const originX =
    isLower && typeof calibration.lowerPosX === 'number'
      ? calibration.lowerPosX
      : calibration.pos_x;
  const originY =
    isLower && typeof calibration.lowerPosY === 'number'
      ? calibration.lowerPosY
      : calibration.pos_y;
  const scale =
    isLower && typeof calibration.lowerScale === 'number'
      ? calibration.lowerScale
      : calibration.scale;

  const pixelX = (worldX - originX) / scale;
  const pixelY = (originY - worldY) / scale;
  return {
    pixelX,
    pixelY,
    xPct: (pixelX / RADAR_IMAGE_SIZE) * 100,
    yPct: (pixelY / RADAR_IMAGE_SIZE) * 100,
  };
}

export function clampRadarPixel(px: number, minPx = 4, maxPx = 231): number {
  if (!Number.isFinite(px)) return (minPx + maxPx) / 2;
  return Math.max(minPx, Math.min(maxPx, px));
}

/**
 * Scales 1024x1024 radar coordinates proportionally into the target
 * minimap container and clamps within [clampMargin, containerSize - clampMargin].
 */
export function worldToRadarContainerPx(
  worldX: number,
  worldY: number,
  calibration: MapRadarCalibration,
  containerSize = 235,
  clampMargin = 4,
  entityZ?: number | null,
): { x: number; y: number } {
  const pt = worldToRadarCoords(worldX, worldY, calibration, entityZ);
  const scaleFactor = containerSize / RADAR_IMAGE_SIZE;
  const maxPx = containerSize - clampMargin;
  return {
    x: clampRadarPixel(pt.pixelX * scaleFactor, clampMargin, maxPx),
    y: clampRadarPixel(pt.pixelY * scaleFactor, clampMargin, maxPx),
  };
}

/**
 * Returns true if a player/entity on a multi-level map (Nuke, Vertigo)
 * is on the opposite vertical floor relative to the currently spectated player.
 */
export function isOppositeVerticalLevel(
  entityZ: number | undefined | null,
  spectatedIsLower: boolean,
  calibration: MapRadarCalibration,
): boolean {
  if (typeof calibration.lowerThresholdZ !== 'number') return false;
  if (typeof entityZ !== 'number' || !Number.isFinite(entityZ)) return false;
  const entityIsLower = entityZ < calibration.lowerThresholdZ;
  return entityIsLower !== spectatedIsLower;
}

/**
 * Converts CS2 GSI forward unit vector (fx, fy) into clockwise screen degrees
 * where 0 deg points straight UP (North / +worldY) and 90 deg points RIGHT (East / +worldX).
 */
export function computeLookAngleDeg(forward: Pick<WorldVec3, 'x' | 'y'> | undefined | null): number {
  if (!forward) return 0;
  const fx = Number.isFinite(forward.x) ? forward.x : 0;
  const fy = Number.isFinite(forward.y) ? forward.y : 0;
  if (fx === 0 && fy === 0) return 0;
  return (Math.atan2(fx, fy) * 180) / Math.PI;
}

/**
 * Shortest angular delta (-180..+180] for smooth 60fps look rotation interpolation.
 */
export function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  let diff = ((toDeg - fromDeg + 180) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

/**
 * Converts a CS2 world radius (e.g. 144 units for a smoke cloud) into pixel radius
 * scaled proportionally to `containerSize` (e.g. 361px).
 */
export function worldRadiusToRadarPx(
  worldRadius: number,
  calibration: MapRadarCalibration,
  containerSize = 361,
): number {
  const radarImageRadiusPx = worldRadius / calibration.scale;
  return radarImageRadiusPx * (containerSize / RADAR_IMAGE_SIZE);
}

export interface RadarVisibleBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Exact non-transparent visible map geometry bounding boxes (in 1024x1024 PNG pixels)
 * measured across every StageX /public/minimaps/*.png radar asset so transparent margins
 * are cropped uniformly and playable map walls align edge-to-edge with the top header bar.
 */
export const MAP_RADAR_VISIBLE_BOUNDS: Record<string, RadarVisibleBounds> = {
  de_ancient: { minX: 66, minY: 13, maxX: 931, maxY: 1013 },
  de_anubis: { minX: 146, minY: 26, maxX: 888, maxY: 990 },
  de_cache: { minX: 30, minY: 162, maxX: 970, maxY: 862 },
  de_dust2: { minX: 56, minY: 22, maxX: 976, maxY: 1007 },
  de_inferno: { minX: 63, minY: 54, maxX: 978, maxY: 955 },
  de_mirage: { minX: 110, minY: 160, maxX: 938, maxY: 874 },
  de_nuke: { minX: 39, minY: 30, maxX: 981, maxY: 998 },
  de_overpass: { minX: 162, minY: 14, maxX: 936, maxY: 1024 },
  de_train: { minX: 116, minY: 126, maxX: 966, maxY: 925 },
  de_vertigo: { minX: 256, minY: 22, maxX: 805, maxY: 1024 },
};

/**
 * Per-deck visible bounding boxes for stacked dual-level radar PNGs (de_nuke, de_vertigo)
 * used when `levelOverride` isolates 'upper' or 'lower' (e.g. Caster Dual / Upper / Lower modes).
 */
export const MAP_RADAR_DECK_VISIBLE_BOUNDS: Record<
  string,
  { upper: RadarVisibleBounds; lower: RadarVisibleBounds }
> = {
  de_nuke: {
    upper: { minX: 39, minY: 30, maxX: 981, maxY: 531 },
    lower: { minX: 472, minY: 565, maxX: 715, maxY: 998 },
  },
  de_vertigo: {
    upper: { minX: 256, minY: 22, maxX: 805, maxY: 565 },
    lower: { minX: 270, minY: 646, maxX: 708, maxY: 1024 },
  },
};

const FULL_RADAR_BOUNDS: RadarVisibleBounds = {
  minX: 0,
  minY: 0,
  maxX: RADAR_IMAGE_SIZE - 1,
  maxY: RADAR_IMAGE_SIZE - 1,
};

export interface RadarViewportFit {
  scale: number;
  widthPx: number;
  heightPx: number;
  translateXPx: number;
  translateYPx: number;
  bounds: RadarVisibleBounds;
}

export const RADAR_MAX_VIEWPORT_ZOOM = 1.16;
export const RADAR_EDGE_BREATHING_PAD_PX = 24;

function padRadarBoundsForSafeMargin(
  rawBounds: RadarVisibleBounds,
  maxViewportZoom = RADAR_MAX_VIEWPORT_ZOOM,
): RadarVisibleBounds {
  const rawWidth = Math.max(1, rawBounds.maxX - rawBounds.minX + 1);
  const targetWidth = Math.max(
    rawWidth + RADAR_EDGE_BREATHING_PAD_PX * 2,
    RADAR_IMAGE_SIZE / maxViewportZoom,
  );
  const clampedWidth = Math.min(RADAR_IMAGE_SIZE, targetWidth);
  const centerX = (rawBounds.minX + rawBounds.maxX + 1) / 2;
  let minX = centerX - clampedWidth / 2;
  let maxX = centerX + clampedWidth / 2 - 1;
  if (minX < 0) {
    maxX = Math.min(RADAR_IMAGE_SIZE - 1, maxX - minX);
    minX = 0;
  }
  if (maxX > RADAR_IMAGE_SIZE - 1) {
    minX = Math.max(0, minX - (maxX - (RADAR_IMAGE_SIZE - 1)));
    maxX = RADAR_IMAGE_SIZE - 1;
  }

  const minY = Math.max(0, rawBounds.minY - RADAR_EDGE_BREATHING_PAD_PX / 2);
  const maxY = Math.min(RADAR_IMAGE_SIZE - 1, rawBounds.maxY + RADAR_EDGE_BREATHING_PAD_PX / 2);

  return { minX, minY, maxX, maxY };
}

/**
 * Computes the uniform stage transform (`translate3d` + `scale` with `transformOrigin: 0 0`)
 * that maps the safe-padded radar geometry `[minX..maxX]` across `widthPx`
 * and `[minY..maxY]` across `heightPx` without distorting aspect ratio
 * or clipping far-left/right wall player circles & glows.
 */
export function computeRadarViewportFit(
  rawMapName: string | null | undefined,
  targetWidthPx: number,
  maxCanvasHeightPx?: number,
  levelOverride?: RadarDeckLevel,
): RadarViewportFit {
  const normalized = normalizeRadarMapName(rawMapName);
  const deckBounds = levelOverride
    ? MAP_RADAR_DECK_VISIBLE_BOUNDS[normalized]?.[levelOverride]
    : undefined;
  const rawBounds = deckBounds ?? MAP_RADAR_VISIBLE_BOUNDS[normalized] ?? FULL_RADAR_BOUNDS;
  const maxZoom = deckBounds ? 2.6 : RADAR_MAX_VIEWPORT_ZOOM;
  const bounds = padRadarBoundsForSafeMargin(rawBounds, maxZoom);
  const boundsWidth = Math.max(1, bounds.maxX - bounds.minX + 1);
  const boundsHeight = Math.max(1, bounds.maxY - bounds.minY + 1);
  const aspect = boundsHeight / boundsWidth;

  const safeTargetW =
    Number.isFinite(targetWidthPx) && targetWidthPx > 0 ? targetWidthPx : 349;
  const widthPx =
    typeof maxCanvasHeightPx === 'number' &&
    Number.isFinite(maxCanvasHeightPx) &&
    maxCanvasHeightPx > 0
      ? Math.max(120, Math.min(safeTargetW, Math.floor(maxCanvasHeightPx / aspect)))
      : safeTargetW;

  const heightPx = Math.round(widthPx * aspect);
  const scale = RADAR_IMAGE_SIZE / boundsWidth;
  const translateXPx = -(bounds.minX / boundsWidth) * widthPx;
  const translateYPx = -(bounds.minY / boundsWidth) * widthPx;

  return {
    scale,
    widthPx,
    heightPx,
    translateXPx,
    translateYPx,
    bounds,
  };
}

export interface MapBombsiteCoords {
  A: WorldVec3;
  B: WorldVec3;
}

/**
 * Calibrated A and B bombsite center world coordinates (x, y, z) across supported CS2 maps.
 * Used to determine 'A' vs 'B' site automatically from GSI bomb.position or planter/carrier position.
 */
export const MAP_BOMBSITE_COORDS: Record<string, MapBombsiteCoords> = {
  de_mirage: {
    A: { x: -460, y: -1987, z: -165 },
    B: { x: -2030, y: 353, z: -160 },
  },
  de_inferno: {
    A: { x: 2054, y: 352, z: 160 },
    B: { x: 422, y: 2733, z: 160 },
  },
  de_dust2: {
    A: { x: 1150, y: 2526, z: 95 },
    B: { x: -1517, y: 2623, z: 2 },
  },
  de_nuke: {
    A: { x: 607, y: -648, z: -350 },
    B: { x: 607, y: -928, z: -760 },
  },
  de_ancient: {
    A: { x: -1453, y: 864, z: 80 },
    B: { x: 797, y: 89, z: 80 },
  },
  de_anubis: {
    A: { x: 1093, y: 1981, z: 40 },
    B: { x: -1073, y: 744, z: 20 },
  },
  de_vertigo: {
    A: { x: -348, y: -578, z: 11776 },
    B: { x: -2268, y: 822, z: 11776 },
  },
  de_train: {
    A: { x: 422, y: -178, z: -150 },
    B: { x: 51, y: -1236, z: -200 },
  },
  de_overpass: {
    A: { x: -2309, y: 663, z: 450 },
    B: { x: -1165, y: 91, z: 80 },
  },
};

/**
 * Resolves 'A' or 'B' bombsite from a world coordinate on any supported map.
 * Returns null when the map is an unknown custom map or coordinates are unavailable.
 */
export function resolveBombsiteFromPosition(
  rawMapName: string | null | undefined,
  position: Partial<WorldVec3> | null | undefined,
): 'A' | 'B' | null {
  if (!position) return null;
  const px = Number(position.x);
  const py = Number(position.y);
  const pz = Number(position.z);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;

  const normalized = normalizeRadarMapName(rawMapName);
  const sites = MAP_BOMBSITE_COORDS[normalized];
  if (!sites) return null;

  // Multi-deck vertical separation on de_nuke (A = upper deck >= -495, B = lower deck < -495)
  if (normalized === 'de_nuke' && Number.isFinite(pz)) {
    const threshold = MAP_RADAR_CALIBRATIONS.de_nuke.lowerThresholdZ ?? -495;
    return pz < threshold ? 'B' : 'A';
  }

  const dzA = Number.isFinite(pz) ? pz - sites.A.z : 0;
  const dzB = Number.isFinite(pz) ? pz - sites.B.z : 0;
  const distSqA = (px - sites.A.x) ** 2 + (py - sites.A.y) ** 2 + dzA * dzA;
  const distSqB = (px - sites.B.x) ** 2 + (py - sites.B.y) ** 2 + dzB * dzB;

  return distSqA <= distSqB ? 'A' : 'B';
}
