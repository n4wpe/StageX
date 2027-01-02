import type { CSSProperties } from 'react';
import type { HudThemeConfig, TeamSide, TournamentBranding } from '../types/stagex';

export const DEFAULT_HUD_THEME_CONFIG: HudThemeConfig = {
  ctTopColor: '#0461B9',
  ctBottomColor: '#0086F8',
  ctAccentColor: '#27BFEF',
  tTopColor: '#8E6208',
  tBottomColor: '#BF8008',
  tAccentColor: '#EEBB26',
  mapScoreAccentColor: '#FFE314',
  mapInfoBgColor: '#000000',
  mapInfoAccentColor: '#27BFEF',
  timerTextColor: '#FFFFFF',
  timerWarningColor: '#FF2A4B',
  bombActiveColor: '#9E0B0B',
  moneyColor: '#96C731',
  damageColor: '#D92323',
  focusBorderColor: '#FFFFFF',
  cardSurfaceColor: '#000000',
  panelSurfaceColor: '#000000',
  masterHudOpacity: 100,
  scoreboardBgOpacity: 100,
  sidebarsBgOpacity: 100,
  focusedCardBgOpacity: 100,
  overlaysBgOpacity: 100,
};

export interface HudThemePreset {
  id: string;
  name: string;
  description: string;
  theme: HudThemeConfig;
}

export const HUD_THEME_PRESETS: readonly HudThemePreset[] = [
  {
    id: 'stagex-classic',
    name: 'StageX Classic',
    description: 'Broadcast blue CT, amber T, tournament gold & 100% obsidian side cards',
    theme: { ...DEFAULT_HUD_THEME_CONFIG },
  },
  {
    id: 'major-electric',
    name: 'Electric Arena',
    description: 'High-contrast cyan CT, molten orange T, volt yellow map & timer accents',
    theme: {
      ...DEFAULT_HUD_THEME_CONFIG,
      ctTopColor: '#0252A8',
      ctBottomColor: '#0EA5E9',
      ctAccentColor: '#38BDF8',
      tTopColor: '#9A3412',
      tBottomColor: '#EA580C',
      tAccentColor: '#FDBA74',
      mapScoreAccentColor: '#FACC15',
      mapInfoBgColor: '#0F172A',
      mapInfoAccentColor: '#38BDF8',
      panelSurfaceColor: '#090D16',
    },
  },
  {
    id: 'crimson-major',
    name: 'Crimson Major',
    description: 'Ice steel CT, crimson-ember T & championship gold series accents',
    theme: {
      ...DEFAULT_HUD_THEME_CONFIG,
      ctTopColor: '#1D4ED8',
      ctBottomColor: '#3B82F6',
      ctAccentColor: '#60A5FA',
      tTopColor: '#881337',
      tBottomColor: '#E11D48',
      tAccentColor: '#FDA4AF',
      mapScoreAccentColor: '#FDE047',
      mapInfoBgColor: '#17111C',
      mapInfoAccentColor: '#F43F5E',
      bombActiveColor: '#B91C1C',
      panelSurfaceColor: '#0E0A12',
    },
  },
  {
    id: 'emerald-circuit',
    name: 'Emerald Circuit',
    description: 'Teal CT, ochre T, mint map telemetry & subtle translucent panels',
    theme: {
      ...DEFAULT_HUD_THEME_CONFIG,
      ctTopColor: '#0F766E',
      ctBottomColor: '#14B8A6',
      ctAccentColor: '#2DD4BF',
      tTopColor: '#92400E',
      tBottomColor: '#D97706',
      tAccentColor: '#FCD34D',
      mapScoreAccentColor: '#A3E635',
      mapInfoBgColor: '#0C1B1A',
      mapInfoAccentColor: '#2DD4BF',
      moneyColor: '#4ADE80',
      panelSurfaceColor: '#081012',
      scoreboardBgOpacity: 92,
      overlaysBgOpacity: 90,
    },
  },
  {
    id: 'stealth-glass',
    name: 'Stealth Glass',
    description: 'Crisp slate CT/T gradients with 82% translucent sidebars & overlays',
    theme: {
      ...DEFAULT_HUD_THEME_CONFIG,
      ctTopColor: '#0369A1',
      ctBottomColor: '#0284C7',
      ctAccentColor: '#7DD3FC',
      tTopColor: '#A16207',
      tBottomColor: '#CA8A04',
      tAccentColor: '#FDE68A',
      mapScoreAccentColor: '#FBBF24',
      mapInfoBgColor: '#0B111E',
      mapInfoAccentColor: '#7DD3FC',
      panelSurfaceColor: '#060911',
      scoreboardBgOpacity: 85,
      sidebarsBgOpacity: 82,
      focusedCardBgOpacity: 85,
      overlaysBgOpacity: 80,
    },
  },
];

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  const fallbackUpper = /^#[0-9A-Fa-f]{6}$/.test(fallback) ? fallback.toUpperCase() : '#000000';
  if (typeof raw !== 'string') return fallbackUpper;
  const trimmed = raw.trim();
  const sixMatch = /^#?([0-9A-Fa-f]{6})$/.exec(trimmed);
  if (sixMatch) {
    return `#${sixMatch[1].toUpperCase()}`;
  }
  const threeMatch = /^#?([0-9A-Fa-f]{3})$/.exec(trimmed);
  if (threeMatch) {
    const [r, g, b] = threeMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallbackUpper;
}

export function clampOpacityPct(raw: unknown, fallback = 100): number {
  const safeFallback =
    typeof fallback === 'number' && Number.isFinite(fallback)
      ? Math.max(0, Math.min(100, Math.round(fallback)))
      : 100;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return safeFallback;
  }
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function normalizeHudThemeConfig(
  raw?: Partial<HudThemeConfig> | null,
): HudThemeConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawMapInfoBg = sanitizeHexColor(src.mapInfoBgColor, DEFAULT_HUD_THEME_CONFIG.mapInfoBgColor);
  const rawPanelSurface = sanitizeHexColor(
    src.panelSurfaceColor,
    DEFAULT_HUD_THEME_CONFIG.panelSurfaceColor,
  );
  const isLegacyDefaultSurfacePair =
    (rawMapInfoBg === '#131A2E' && rawPanelSurface === '#0B0E14') ||
    (rawMapInfoBg === '#1E1E1E' && rawPanelSurface === '#1E1E1E');

  return {
    ctTopColor: sanitizeHexColor(src.ctTopColor, DEFAULT_HUD_THEME_CONFIG.ctTopColor),
    ctBottomColor: sanitizeHexColor(src.ctBottomColor, DEFAULT_HUD_THEME_CONFIG.ctBottomColor),
    ctAccentColor: sanitizeHexColor(src.ctAccentColor, DEFAULT_HUD_THEME_CONFIG.ctAccentColor),
    tTopColor: sanitizeHexColor(src.tTopColor, DEFAULT_HUD_THEME_CONFIG.tTopColor),
    tBottomColor: sanitizeHexColor(src.tBottomColor, DEFAULT_HUD_THEME_CONFIG.tBottomColor),
    tAccentColor: sanitizeHexColor(src.tAccentColor, DEFAULT_HUD_THEME_CONFIG.tAccentColor),
    mapScoreAccentColor: sanitizeHexColor(
      src.mapScoreAccentColor,
      DEFAULT_HUD_THEME_CONFIG.mapScoreAccentColor,
    ),
    mapInfoBgColor: isLegacyDefaultSurfacePair
      ? DEFAULT_HUD_THEME_CONFIG.mapInfoBgColor
      : rawMapInfoBg,
    mapInfoAccentColor: sanitizeHexColor(
      src.mapInfoAccentColor,
      DEFAULT_HUD_THEME_CONFIG.mapInfoAccentColor,
    ),
    timerTextColor: sanitizeHexColor(src.timerTextColor, DEFAULT_HUD_THEME_CONFIG.timerTextColor),
    timerWarningColor: sanitizeHexColor(
      src.timerWarningColor,
      DEFAULT_HUD_THEME_CONFIG.timerWarningColor,
    ),
    bombActiveColor: sanitizeHexColor(
      src.bombActiveColor,
      DEFAULT_HUD_THEME_CONFIG.bombActiveColor,
    ),
    moneyColor: sanitizeHexColor(src.moneyColor, DEFAULT_HUD_THEME_CONFIG.moneyColor),
    damageColor: sanitizeHexColor(src.damageColor, DEFAULT_HUD_THEME_CONFIG.damageColor),
    focusBorderColor: sanitizeHexColor(
      src.focusBorderColor,
      DEFAULT_HUD_THEME_CONFIG.focusBorderColor,
    ),
    cardSurfaceColor: sanitizeHexColor(
      src.cardSurfaceColor,
      DEFAULT_HUD_THEME_CONFIG.cardSurfaceColor,
    ),
    panelSurfaceColor: isLegacyDefaultSurfacePair
      ? DEFAULT_HUD_THEME_CONFIG.panelSurfaceColor
      : rawPanelSurface,
    masterHudOpacity: clampOpacityPct(
      src.masterHudOpacity,
      DEFAULT_HUD_THEME_CONFIG.masterHudOpacity,
    ),
    scoreboardBgOpacity: clampOpacityPct(
      src.scoreboardBgOpacity,
      DEFAULT_HUD_THEME_CONFIG.scoreboardBgOpacity,
    ),
    sidebarsBgOpacity: clampOpacityPct(
      src.sidebarsBgOpacity,
      DEFAULT_HUD_THEME_CONFIG.sidebarsBgOpacity,
    ),
    focusedCardBgOpacity: clampOpacityPct(
      src.focusedCardBgOpacity,
      DEFAULT_HUD_THEME_CONFIG.focusedCardBgOpacity,
    ),
    overlaysBgOpacity: clampOpacityPct(
      src.overlaysBgOpacity,
      DEFAULT_HUD_THEME_CONFIG.overlaysBgOpacity,
    ),
  };
}

export function resolveHudTheme(
  branding?: Pick<TournamentBranding, 'hudTheme'> | null,
): HudThemeConfig {
  return normalizeHudThemeConfig(branding?.hudTheme);
}

export function hexToRgbTuple(hex: string): { r: number; g: number; b: number } {
  const clean = sanitizeHexColor(hex, '#000000').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

/**
 * Converts a `#RRGGBB` color and `0..1` alpha (or `0..100` percentage if `isPercent=true`)
 * into an `rgba(r, g, b, a)` CSS string.
 */
export function hexWithAlpha(hex: string, alpha01: number): string {
  const { r, g, b } = hexToRgbTuple(hex);
  const clamped = Number.isFinite(alpha01) ? Math.max(0, Math.min(1, alpha01)) : 1;
  const rounded = Math.round(clamped * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${rounded})`;
}

export function hexWithOpacityPct(hex: string, opacityPct: number, baseScale = 1): string {
  const pct = clampOpacityPct(opacityPct, 100) / 100;
  const safeScale = Number.isFinite(baseScale) ? Math.max(0, Math.min(1, baseScale)) : 1;
  return hexWithAlpha(hex, pct * safeScale);
}

export function resolveThemedSideVerticalGradient(
  side: TeamSide | string | null | undefined,
  theme?: HudThemeConfig | null,
): string {
  const t = theme ? normalizeHudThemeConfig(theme) : DEFAULT_HUD_THEME_CONFIG;
  if (side === 'CT') {
    return `linear-gradient(180deg, ${t.ctTopColor} 0%, ${t.ctBottomColor} 100%)`;
  }
  return `linear-gradient(180deg, ${t.tTopColor} 0%, ${t.tBottomColor} 100%)`;
}

export function resolveThemedSideColors(
  side: TeamSide | string | null | undefined,
  theme?: HudThemeConfig | null,
): {
  top: string;
  bottom: string;
  accent: string;
  gradient: string;
} {
  const t = theme ? normalizeHudThemeConfig(theme) : DEFAULT_HUD_THEME_CONFIG;
  if (side === 'CT') {
    return {
      top: t.ctTopColor,
      bottom: t.ctBottomColor,
      accent: t.ctAccentColor,
      gradient: `linear-gradient(180deg, ${t.ctTopColor} 0%, ${t.ctBottomColor} 100%)`,
    };
  }
  return {
    top: t.tTopColor,
    bottom: t.tBottomColor,
    accent: t.tAccentColor,
    gradient: `linear-gradient(180deg, ${t.tTopColor} 0%, ${t.tBottomColor} 100%)`,
  };
}

export function buildHudThemeCssVars(theme?: HudThemeConfig | null): CSSProperties {
  const t = theme ? normalizeHudThemeConfig(theme) : DEFAULT_HUD_THEME_CONFIG;
  return {
    '--stagex-ct-top': t.ctTopColor,
    '--stagex-ct-bottom': t.ctBottomColor,
    '--stagex-ct-accent': t.ctAccentColor,
    '--stagex-t-top': t.tTopColor,
    '--stagex-t-bottom': t.tBottomColor,
    '--stagex-t-accent': t.tAccentColor,
    '--stagex-map-score-accent': t.mapScoreAccentColor,
    '--stagex-map-info-bg': t.mapInfoBgColor,
    '--stagex-map-info-accent': t.mapInfoAccentColor,
    '--stagex-timer-text': t.timerTextColor,
    '--stagex-timer-warning': t.timerWarningColor,
    '--stagex-bomb-active': t.bombActiveColor,
    '--stagex-money': t.moneyColor,
    '--stagex-damage': t.damageColor,
    '--stagex-focus-border': t.focusBorderColor,
    '--stagex-card-surface': t.cardSurfaceColor,
    '--stagex-panel-surface': t.panelSurfaceColor,
    '--stagex-master-hud-opacity': String(t.masterHudOpacity / 100),
    '--stagex-scoreboard-bg-opacity': String(t.scoreboardBgOpacity / 100),
    '--stagex-sidebars-bg-opacity': String(t.sidebarsBgOpacity / 100),
    '--stagex-focused-card-bg-opacity': String(t.focusedCardBgOpacity / 100),
    '--stagex-overlays-bg-opacity': String(t.overlaysBgOpacity / 100),
  } as CSSProperties;
}

export function rgbTupleToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(Number.isFinite(v) ? v : 0)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${clampByte(r)}${clampByte(g)}${clampByte(b)}`;
}

export function computeRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgbTuple(hex);
  const linearize = (channel: number) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const { r, g, b } = hexToRgbTuple(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l: l * 100 };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  h /= 6;

  return { h: h * 360, s: s * 100, l: l * 100 };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;

  if (sat === 0) {
    const gray = Math.round(light * 255);
    return rgbTupleToHex(gray, gray, gray);
  }

  const hue2rgb = (p: number, q: number, tInput: number) => {
    let t = tInput;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const hNorm = hue / 360;

  return rgbTupleToHex(
    hue2rgb(p, q, hNorm + 1 / 3) * 255,
    hue2rgb(p, q, hNorm) * 255,
    hue2rgb(p, q, hNorm - 1 / 3) * 255,
  );
}

export function deriveSideGradientMiddleColor(topHex: string, bottomHex: string): string {
  const top = hexToRgbTuple(topHex);
  const bottom = hexToRgbTuple(bottomHex);
  return rgbTupleToHex(
    (top.r + bottom.r) / 2,
    (top.g + bottom.g) / 2,
    (top.b + bottom.b) / 2,
  );
}

export interface SmartSideGradientResult {
  top: string;
  middle: string;
  bottom: string;
  suggestedAccent: string;
  gradient: string;
}

/**
 * Proactive side gradient calculator modeled on StageX broadcast presets:
 * Given a single middle base color, derives a deeper/darker Top stop and an
 * always-brightest Bottom stop (with relative luminance Top < Middle < Bottom
 * where representable, and Top < Bottom guaranteed for every valid hex input).
 */
export function calculateSmartSideGradient(middleHex: string): SmartSideGradientResult {
  const middle = sanitizeHexColor(middleHex, DEFAULT_HUD_THEME_CONFIG.ctBottomColor);
  const { h, s, l } = hexToHsl(middle);
  const isNeutral = s < 5;

  // StageX presets span ~12-15% HSL lightness around the midpoint (~6.75% each side).
  const halfStep = 6.8;
  let topL = l - halfStep;
  let bottomL = l + halfStep;

  if (bottomL > 100) {
    const overflow = bottomL - 100;
    bottomL = 100;
    topL = Math.max(4, topL - overflow * 0.85);
  }
  if (topL < 0) {
    const underflow = -topL;
    topL = Math.max(0, l * 0.35);
    bottomL = Math.min(96, bottomL + underflow * 0.85);
  }

  // Keep golden/amber tones warm when darkened and blues crisp/electric when brightened
  let topH = h;
  let bottomH = h;
  if (!isNeutral) {
    if (h >= 38 && h <= 68) {
      topH = h - 2;
      bottomH = h + 1;
    } else if (h >= 195 && h <= 238) {
      topH = h + 1.5;
      bottomH = h - 2.5;
    }
  }

  const topS = isNeutral ? 0 : Math.max(0, Math.min(100, s * 0.96));
  const bottomS = isNeutral
    ? 0
    : Math.max(0, Math.min(100, s >= 12 ? Math.max(s, s * 1.05 + 2) : s));

  let top = hslToHex(topH, topS, topL);
  let bottom = hslToHex(bottomH, bottomS, bottomL);
  const midLum = computeRelativeLuminance(middle);

  // Enforce strict Top < Middle < Bottom relative luminance ordering after 8-bit quantization
  let guard = 0;
  while (
    middle !== '#FFFFFF' &&
    computeRelativeLuminance(bottom) <= midLum &&
    bottomL < 100 &&
    guard < 24
  ) {
    bottomL = Math.min(100, bottomL + 2);
    bottom = hslToHex(bottomH, bottomS, bottomL);
    guard += 1;
  }

  guard = 0;
  while (
    middle !== '#000000' &&
    computeRelativeLuminance(top) >= midLum &&
    topL > 0 &&
    guard < 24
  ) {
    topL = Math.max(0, topL - 2);
    top = hslToHex(topH, topS, topL);
    guard += 1;
  }

  if (computeRelativeLuminance(bottom) <= computeRelativeLuminance(top)) {
    if (bottomL < 100) {
      bottom = hslToHex(bottomH, bottomS, Math.min(100, Math.max(bottomL + 10, 14)));
    } else {
      top = hslToHex(topH, topS, Math.max(0, Math.min(topL - 10, 84)));
    }
  }

  const accentS = isNeutral ? 0 : Math.min(100, Math.max(s, 78));
  const accentL = isNeutral
    ? Math.max(72, Math.min(94, l + 28))
    : Math.max(54, Math.min(74, l + 18));
  const suggestedAccent = hslToHex(h, accentS, accentL);

  return {
    top,
    middle,
    bottom,
    suggestedAccent,
    gradient: `linear-gradient(180deg, ${top} 0%, ${bottom} 100%)`,
  };
}

export interface TeamArtworkGradientMapTables {
  tableR: string;
  tableG: string;
  tableB: string;
  stopsHex: [string, string, string, string, string];
}

/**
 * Builds an sRGB 5-stop luminance-to-team-palette gradient map (`L = 0.00, 0.25, 0.50, 0.75, 1.00`)
 * for SVG `<feComponentTransfer>` so any uploaded HUD artwork (monochrome or full-color) is
 * perceptually colorized to exact CT or T broadcast theme colors without hue bleed or crushed darks,
 * while preserving crisp white typography and K/A/D/healthbar legibility.
 */
export function buildTeamArtworkGradientMapTables(
  side: TeamSide | string | null | undefined,
  theme?: HudThemeConfig | null,
): TeamArtworkGradientMapTables {
  const colors = resolveThemedSideColors(side, theme);
  const top = hexToRgbTuple(colors.top);
  const bottom = hexToRgbTuple(colors.bottom);
  const accent = hexToRgbTuple(colors.accent);
  const black = { r: 0, g: 0, b: 0 };

  const lerpRgb = (
    a: { r: number; g: number; b: number },
    b: { r: number; g: number; b: number },
    t: number,
  ) => ({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });

  const scaleRgb = (c: { r: number; g: number; b: number }, factor: number) => ({
    r: c.r * factor,
    g: c.g * factor,
    b: c.b * factor,
  });

  const stops: [
    { r: number; g: number; b: number },
    { r: number; g: number; b: number },
    { r: number; g: number; b: number },
    { r: number; g: number; b: number },
    { r: number; g: number; b: number },
  ] = [
    lerpRgb(black, top, 0.12),
    lerpRgb(black, top, 0.45),
    lerpRgb(black, bottom, 0.62),
    scaleRgb(lerpRgb(top, bottom, 0.75), 0.92),
    lerpRgb(bottom, accent, 0.75),
  ];

  const fmt = (channel: number) =>
    Math.max(0, Math.min(1, channel / 255)).toFixed(4);

  return {
    tableR: stops.map((s) => fmt(s.r)).join(' '),
    tableG: stops.map((s) => fmt(s.g)).join(' '),
    tableB: stops.map((s) => fmt(s.b)).join(' '),
    stopsHex: [
      rgbTupleToHex(stops[0].r, stops[0].g, stops[0].b),
      rgbTupleToHex(stops[1].r, stops[1].g, stops[1].b),
      rgbTupleToHex(stops[2].r, stops[2].g, stops[2].b),
      rgbTupleToHex(stops[3].r, stops[3].g, stops[3].b),
      rgbTupleToHex(stops[4].r, stops[4].g, stops[4].b),
    ],
  };
}
