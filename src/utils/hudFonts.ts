import type { CSSProperties } from 'react';
import type {
  HudFontSlotConfig,
  HudFontSlotId,
  HudFontSourceType,
  HudFontsConfig,
  TournamentBranding,
} from '../types/stagex';

export const HUD_FONT_SLOT_IDS: readonly HudFontSlotId[] = [
  'legend',
  'calps',
  'stratum',
  'intel',
] as const;

export const HUD_FONT_WIDTH_BENCHMARK = 'TEAM A';
export const MIN_FONT_JUSTIFICATION_SCALE = 0.45;
export const MAX_FONT_JUSTIFICATION_SCALE = 1.65;
export const MIN_FONT_SIZE_ADJUST_PCT = 50;
export const MAX_FONT_SIZE_ADJUST_PCT = 150;
export const DEFAULT_FONT_SCALE_PCT = 100;

export const HUD_FONT_REFERENCE_METRICS: Record<
  HudFontSlotId,
  { family: string; weight: 400 | 700 }
> = {
  legend: { family: 'Legend', weight: 400 },
  calps: { family: 'Calps Sans', weight: 400 },
  stratum: { family: 'Stratum 2', weight: 400 },
  intel: { family: 'Intel Clear Bold', weight: 700 },
};

const HUD_TAILWIND_FONT_SIZES_PX: readonly string[] = [
  '10',
  '11',
  '11.5',
  '12',
  '13',
  '14',
  '14.5',
  '15',
  '16',
  '17',
  '18',
  '19',
  '20',
  '21',
  '22',
  '23',
  '24',
  '25',
  '26',
  '28',
  '30',
  '31',
  '32',
  '34',
  '36',
  '38',
  '40',
  '42',
  '44',
  '48',
  '52',
  '54',
  '56',
  '60',
  '62',
  '64',
  '66',
  '70',
  '72',
  '74',
  '76',
  '84',
  '92',
  '96',
  '216',
  '228',
];

export interface HudFontCategoryDefinition {
  id: HudFontSlotId;
  title: string;
  originalFontName: string;
  cssClassLabel: string;
  description: string;
  usedIn: readonly string[];
  defaultStack: string;
  samplePrimary: string;
  sampleSecondary: string;
}

export const HUD_FONT_CATEGORIES: readonly HudFontCategoryDefinition[] = [
  {
    id: 'legend',
    title: 'Display, Scores & Scene Headlines',
    originalFontName: 'Legend',
    cssClassLabel: '.font-legend',
    description:
      'Primary high-impact display typography for match scores, round clock, player aliases, win banners, and studio scenes.',
    usedIn: [
      'Top Scoreboard round scores, clock & round/match banners',
      'Focused Player Card alias, HP/armor & weapon/ammo telemetry',
      'Player Sidebars K/D/A & ADR values, Minimap player numbers (1–0)',
      'Tactical Pause lower-third bug, Impact Player & Players Alive cards',
      'All Broadcast Scenes (Starting Soon, Veto, Matchup, Stats, MVP) & Right Rail',
    ],
    defaultStack: "'Legend', 'Calps Sans', 'Noto Sans', ui-sans-serif, system-ui, sans-serif",
    samplePrimary: '13 : 11  S1MPLE  01:42',
    sampleSecondary: 'MATCH POINT · MIRAGE · ACE',
  },
  {
    id: 'calps',
    title: 'Telemetry, Names & Radar Bar',
    originalFontName: 'Calps Sans',
    cssClassLabel: '.font-calps',
    description:
      'Condensed tactical HUD typography for sidebar player names, live cash, radar bar metadata, and match sub-labels.',
    usedIn: [
      'Top Scoreboard team names, match title eyebrow & BO3/BO5 map badges',
      'Player Sidebars player names, HP numbers & live cash ($)',
      'Radar / Minimap top bar (map name, bomb status, match phase)',
      'Team Economy comparison bars & Starting Soon ticker strip',
    ],
    defaultStack:
      "'Calps Sans', 'Legend', 'Noto Sans', 'Source Han Sans SC', 'Noto Sans SC', 'HarmonyOS Sans SC', 'Microsoft YaHei', ui-sans-serif, system-ui, sans-serif",
    samplePrimary: 'ELECTRONIC  $4,750  100 HP',
    sampleSecondary: 'Playing on Mirage · Bomb Planted A · Decider',
  },
  {
    id: 'stratum',
    title: 'Timeout Roster & Economy Columns',
    originalFontName: 'Stratum 2',
    cssClassLabel: '.font-stratum',
    description:
      'Clean geometric roster typography dedicated to the 5v5 Tactical Timeout economy breakdown.',
    usedIn: [
      'Tactical Timeout overlay left/right 5-player roster names',
      'Tactical Timeout per-player cash ($) economy columns',
    ],
    defaultStack: "'Stratum 2', 'Noto Sans', ui-sans-serif, system-ui, sans-serif",
    samplePrimary: 'ZYWOO   $4,100   APEX   $3,850',
    sampleSecondary: 'ROPZ $5,200 · SPINX $2,400 · FLAMEZ $3,150',
  },
  {
    id: 'intel',
    title: 'Compact Tags & Timeout Headers',
    originalFontName: 'Intel Clear',
    cssClassLabel: '.font-intel-clear / .font-intel-regular',
    description:
      'Compact HUD badge typography for bomb status callouts and Tactical Timeout headers (leaves Admin UI unchanged).',
    usedIn: [
      'Top Scoreboard compact BOMB PLANTED / DEFUSED / EXPLODED tags',
      'Tactical Timeout side label, calling team header & 0/4 counters',
    ],
    defaultStack:
      "'Intel Clear Bold', 'Intel Clear Regular', 'Intel Clear', 'Noto Sans', ui-sans-serif, system-ui, sans-serif",
    samplePrimary: 'BOMB PLANTED   TIMEOUT   2 / 4',
    sampleSecondary: 'COUNTER-TERRORISTS TACTICAL PAUSE',
  },
] as const;

export const DEFAULT_HUD_FONT_SLOT: HudFontSlotConfig = {
  source: 'default',
  systemFamily: '',
  uploadedUrl: '',
  uploadedFileName: '',
  uploadedBoldUrl: '',
  uploadedBoldFileName: '',
};

export const DEFAULT_HUD_FONTS_CONFIG: HudFontsConfig = {
  legend: { ...DEFAULT_HUD_FONT_SLOT },
  calps: { ...DEFAULT_HUD_FONT_SLOT },
  stratum: { ...DEFAULT_HUD_FONT_SLOT },
  intel: { ...DEFAULT_HUD_FONT_SLOT },
};

export const COMMON_SYSTEM_FONT_FALLBACKS: readonly string[] = [
  'Arial',
  'Arial Narrow',
  'Bahnschrift',
  'Barlow Condensed',
  'Calibri',
  'Cambria',
  'Candara',
  'Consolas',
  'Courier New',
  'DejaVu Sans',
  'DIN Condensed',
  'Franklin Gothic Medium',
  'Georgia',
  'Helvetica Neue',
  'Impact',
  'Inter',
  'JetBrains Mono',
  'Liberation Sans',
  'Montserrat',
  'Noto Sans',
  'Oswald',
  'Roboto',
  'Segoe UI',
  'Tahoma',
  'Trebuchet MS',
  'Verdana',
];

export const ALLOWED_FONT_EXTENSIONS = new Set(['.ttf', '.otf', '.woff', '.woff2']);

/**
 * Strictly sanitizes a CSS font-family name to prevent quote/CSS injection.
 * Keeps letters, digits, spaces, hyphens, underscores, and periods.
 */
export function sanitizeFontFamilyName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/['"`\\;:{}()<>/*\r\n\t\0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned;
}

/**
 * Validates and normalizes an uploaded or bundled font asset URL.
 * Rejects temporary blob: URLs, javascript: URIs, and CSS-breaking characters.
 */
export function sanitizeFontFileUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(blob|javascript|vbscript|data):/i.test(trimmed)) return '';
  if (/[\r\n\0'"()\\<>]/.test(trimmed)) return '';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/fonts/')) {
    return trimmed;
  }
  if (/^https?:\/\/[^/\s]+/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function sanitizeSourceType(raw: unknown): HudFontSourceType {
  if (raw === 'system' || raw === 'uploaded') return raw;
  return 'default';
}

export function clampFontJustificationScale(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  const clamped = Math.min(MAX_FONT_JUSTIFICATION_SCALE, Math.max(MIN_FONT_JUSTIFICATION_SCALE, scale));
  return Number(clamped.toFixed(4));
}

export function clampFontSizeAdjustPct(pct: number): number {
  if (!Number.isFinite(pct) || pct <= 0) return 100;
  return Math.round(Math.min(MAX_FONT_SIZE_ADJUST_PCT, Math.max(MIN_FONT_SIZE_ADJUST_PCT, pct)));
}

export function computeFontWidthJustificationScale(
  defaultWidthPx: number,
  customWidthPx: number,
): number {
  if (
    !Number.isFinite(defaultWidthPx) ||
    !Number.isFinite(customWidthPx) ||
    defaultWidthPx <= 0 ||
    customWidthPx <= 0
  ) {
    return 1;
  }
  return clampFontJustificationScale(defaultWidthPx / customWidthPx);
}

export function isSlotMatchDefaultWidth(slot?: Pick<HudFontSlotConfig, 'matchDefaultWidth'> | null): boolean {
  return slot?.matchDefaultWidth !== false;
}

export function resolveSlotSizeAdjustPct(slot?: Pick<HudFontSlotConfig, 'sizeAdjustPct'> | null): number {
  if (typeof slot?.sizeAdjustPct !== 'number' || !Number.isFinite(slot.sizeAdjustPct)) {
    return 100;
  }
  return clampFontSizeAdjustPct(slot.sizeAdjustPct);
}

export function resolveGlobalHudFontScalePct(
  config?: Pick<HudFontsConfig, 'globalScalePct'> | null,
): number {
  if (typeof config?.globalScalePct !== 'number' || !Number.isFinite(config.globalScalePct)) {
    return DEFAULT_FONT_SCALE_PCT;
  }
  return clampFontSizeAdjustPct(config.globalScalePct);
}

export function resolveEffectiveSlotScale(
  slot?: HudFontSlotConfig | null,
  liveMeasuredScale?: number | null,
  globalScalePct: number = DEFAULT_FONT_SCALE_PCT,
): number {
  const globalFactor = clampFontSizeAdjustPct(globalScalePct) / 100;
  const adjustFactor = resolveSlotSizeAdjustPct(slot) / 100;

  let baseWidthScale = 1;
  if (slot && slot.source !== 'default') {
    const matchWidth = isSlotMatchDefaultWidth(slot);
    if (matchWidth) {
      baseWidthScale =
        typeof liveMeasuredScale === 'number' && Number.isFinite(liveMeasuredScale) && liveMeasuredScale > 0
          ? clampFontJustificationScale(liveMeasuredScale)
          : typeof slot.justifiedScale === 'number' && Number.isFinite(slot.justifiedScale) && slot.justifiedScale > 0
          ? clampFontJustificationScale(slot.justifiedScale)
          : 1;
    }
  }

  const combined = baseWidthScale * adjustFactor * globalFactor;
  const bounded = Math.min(1.85, Math.max(0.35, combined));
  return Number(bounded.toFixed(4));
}

export function normalizeHudFontSlotConfig(
  raw?: Partial<HudFontSlotConfig> | null,
): HudFontSlotConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const systemFamily = sanitizeFontFamilyName(src.systemFamily);
  const uploadedUrl = sanitizeFontFileUrl(src.uploadedUrl);
  const uploadedBoldUrl = sanitizeFontFileUrl(src.uploadedBoldUrl);
  const uploadedFileName =
    typeof src.uploadedFileName === 'string'
      ? src.uploadedFileName.trim().slice(0, 120)
      : '';
  const uploadedBoldFileName =
    typeof src.uploadedBoldFileName === 'string'
      ? src.uploadedBoldFileName.trim().slice(0, 120)
      : '';

  let source = sanitizeSourceType(src.source);
  if (source === 'system' && !systemFamily) {
    source = 'default';
  }
  if (source === 'uploaded' && !uploadedUrl && !uploadedBoldUrl) {
    source = 'default';
  }

  const normalized: HudFontSlotConfig = {
    source,
    systemFamily,
    uploadedUrl,
    uploadedFileName: uploadedUrl ? uploadedFileName : '',
    uploadedBoldUrl,
    uploadedBoldFileName: uploadedBoldUrl ? uploadedBoldFileName : '',
  };

  if (typeof src.sizeAdjustPct === 'number' && Number.isFinite(src.sizeAdjustPct)) {
    const clampedPct = clampFontSizeAdjustPct(src.sizeAdjustPct);
    if (clampedPct !== DEFAULT_FONT_SCALE_PCT) {
      normalized.sizeAdjustPct = clampedPct;
    }
  }

  if (source !== 'default') {
    if (src.matchDefaultWidth === false) {
      normalized.matchDefaultWidth = false;
    }
    if (typeof src.justifiedScale === 'number' && Number.isFinite(src.justifiedScale) && src.justifiedScale > 0) {
      normalized.justifiedScale = clampFontJustificationScale(src.justifiedScale);
    }
  }

  return normalized;
}

export function normalizeHudFontsConfig(
  raw?: Partial<HudFontsConfig> | null,
): HudFontsConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const normalized: HudFontsConfig = {
    legend: normalizeHudFontSlotConfig(src.legend),
    calps: normalizeHudFontSlotConfig(src.calps),
    stratum: normalizeHudFontSlotConfig(src.stratum),
    intel: normalizeHudFontSlotConfig(src.intel),
  };
  if (typeof src.globalScalePct === 'number' && Number.isFinite(src.globalScalePct)) {
    const clampedGlobal = clampFontSizeAdjustPct(src.globalScalePct);
    if (clampedGlobal !== DEFAULT_FONT_SCALE_PCT) {
      normalized.globalScalePct = clampedGlobal;
    }
  }
  return normalized;
}

export function resolveHudFonts(
  branding?: Pick<TournamentBranding, 'hudFonts'> | null,
): HudFontsConfig {
  return normalizeHudFontsConfig(branding?.hudFonts);
}

export function hasCustomHudFonts(config?: HudFontsConfig | null): boolean {
  const normalized = normalizeHudFontsConfig(config);
  return HUD_FONT_SLOT_IDS.some((slotId) => normalized[slotId].source !== 'default');
}

export function hasCustomHudFontScales(config?: HudFontsConfig | null): boolean {
  const normalized = normalizeHudFontsConfig(config);
  const globalPct = resolveGlobalHudFontScalePct(normalized);
  if (globalPct !== DEFAULT_FONT_SCALE_PCT) return true;
  return HUD_FONT_SLOT_IDS.some((slotId) => {
    const slot = normalized[slotId];
    if (resolveSlotSizeAdjustPct(slot) !== DEFAULT_FONT_SCALE_PCT) return true;
    return Math.abs(resolveEffectiveSlotScale(slot, undefined, globalPct) - 1) > 0.001;
  });
}

function stableShortHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function buildUploadedFontFamilyId(
  slotId: HudFontSlotId,
  slot: HudFontSlotConfig,
): string {
  const key = `${slot.uploadedUrl || ''}|${slot.uploadedBoldUrl || ''}`;
  return `StageXHudFont_${slotId}_${stableShortHash(key)}`;
}

export function resolveSlotPrimaryFamilyName(
  slotId: HudFontSlotId,
  config?: HudFontsConfig | null,
): string {
  const normalized = normalizeHudFontsConfig(config);
  const slot = normalized[slotId];
  if (slot.source === 'uploaded' && (slot.uploadedUrl || slot.uploadedBoldUrl)) {
    return buildUploadedFontFamilyId(slotId, slot);
  }
  if (slot.source === 'system' && slot.systemFamily) {
    return slot.systemFamily;
  }
  return HUD_FONT_REFERENCE_METRICS[slotId].family;
}

export function inferFontFormatCss(urlOrFilename: string): string | null {
  const clean = (urlOrFilename || '').split(/[?#]/, 1)[0].toLowerCase();
  if (clean.endsWith('.woff2')) return 'woff2';
  if (clean.endsWith('.woff')) return 'woff';
  if (clean.endsWith('.otf')) return 'opentype';
  if (clean.endsWith('.ttf')) return 'truetype';
  return null;
}

function buildFontFaceSrc(url: string): string {
  const fmt = inferFontFormatCss(url);
  return fmt ? `url('${url}') format('${fmt}')` : `url('${url}')`;
}

/**
 * Generates @font-face CSS rules for all custom-uploaded HUD font slots.
 * Supports either a single font file (applied across weights 100..900)
 * or paired Regular (100..500) + Bold (600..900) font files.
 */
export function buildUploadedFontFaceCss(config?: HudFontsConfig | null): string {
  const normalized = normalizeHudFontsConfig(config);
  const rules: string[] = [];

  for (const slotId of HUD_FONT_SLOT_IDS) {
    const slot = normalized[slotId];
    if (slot.source !== 'uploaded') continue;
    const regularUrl = slot.uploadedUrl || slot.uploadedBoldUrl || '';
    const boldUrl = slot.uploadedBoldUrl || '';
    if (!regularUrl) continue;

    const familyId = buildUploadedFontFamilyId(slotId, slot);

    if (slot.uploadedUrl && boldUrl && slot.uploadedUrl !== boldUrl) {
      rules.push(
        `@font-face {\n  font-family: '${familyId}';\n  font-weight: 100 500;\n  font-style: normal;\n  font-display: swap;\n  src: ${buildFontFaceSrc(slot.uploadedUrl)};\n}`,
      );
      rules.push(
        `@font-face {\n  font-family: '${familyId}';\n  font-weight: 600 900;\n  font-style: normal;\n  font-display: swap;\n  src: ${buildFontFaceSrc(boldUrl)};\n}`,
      );
    } else {
      rules.push(
        `@font-face {\n  font-family: '${familyId}';\n  font-weight: 100 900;\n  font-style: normal;\n  font-display: swap;\n  src: ${buildFontFaceSrc(regularUrl)};\n}`,
      );
    }
  }

  return rules.join('\n');
}

function escapeTailwindTextPxSelector(sizePx: string): string {
  return `.text-\\[${sizePx.replace('.', '\\.')}px\\]`;
}

export type HudFontScaleMap = Record<HudFontSlotId, number>;

export function buildHudFontScaleCss(
  config?: HudFontsConfig | null,
  liveMeasuredScales?: Partial<Record<HudFontSlotId, number>>,
): string {
  const normalized = normalizeHudFontsConfig(config);
  const globalScalePct = resolveGlobalHudFontScalePct(normalized);
  const scales: HudFontScaleMap = {
    legend: resolveEffectiveSlotScale(normalized.legend, liveMeasuredScales?.legend, globalScalePct),
    calps: resolveEffectiveSlotScale(normalized.calps, liveMeasuredScales?.calps, globalScalePct),
    stratum: resolveEffectiveSlotScale(normalized.stratum, liveMeasuredScales?.stratum, globalScalePct),
    intel: resolveEffectiveSlotScale(normalized.intel, liveMeasuredScales?.intel, globalScalePct),
  };

  const hasNonUnityScale = HUD_FONT_SLOT_IDS.some(
    (slotId) => Math.abs(scales[slotId] - 1) > 0.001,
  );
  if (!hasNonUnityScale) return '';

  const rules: string[] = [
    `:root {\n  --stagex-hud-scale-legend: ${scales.legend};\n  --stagex-hud-scale-calps: ${scales.calps};\n  --stagex-hud-scale-stratum: ${scales.stratum};\n  --stagex-hud-scale-intel: ${scales.intel};\n}`,
  ];

  if (Math.abs(scales.legend - 1) > 0.001) {
    for (const sizePx of HUD_TAILWIND_FONT_SIZES_PX) {
      const sel = escapeTailwindTextPxSelector(sizePx);
      rules.push(
        `[data-stagex-hud-canvas="true"] .font-legend${sel},\n[data-stagex-hud-canvas="true"] ${sel}:not(.font-calps):not(.font-stratum):not(.font-intel-clear):not(.font-intel-regular) {\n  font-size: calc(${sizePx}px * var(--stagex-hud-scale-legend, 1));\n}`,
      );
    }
  }

  if (Math.abs(scales.calps - 1) > 0.001) {
    for (const sizePx of HUD_TAILWIND_FONT_SIZES_PX) {
      const sel = escapeTailwindTextPxSelector(sizePx);
      rules.push(
        `[data-stagex-hud-canvas="true"] .font-calps${sel},\n[data-stagex-minimap-canvas="true"] .font-calps${sel} {\n  font-size: calc(${sizePx}px * var(--stagex-hud-scale-calps, 1));\n}`,
      );
    }
  }

  if (Math.abs(scales.stratum - 1) > 0.001) {
    for (const sizePx of HUD_TAILWIND_FONT_SIZES_PX) {
      const sel = escapeTailwindTextPxSelector(sizePx);
      rules.push(
        `[data-stagex-hud-canvas="true"] .font-stratum${sel} {\n  font-size: calc(${sizePx}px * var(--stagex-hud-scale-stratum, 1));\n}`,
      );
    }
  }

  if (Math.abs(scales.intel - 1) > 0.001) {
    for (const sizePx of HUD_TAILWIND_FONT_SIZES_PX) {
      const sel = escapeTailwindTextPxSelector(sizePx);
      rules.push(
        `[data-stagex-hud-canvas="true"] .font-intel-clear${sel},\n[data-stagex-hud-canvas="true"] .font-intel-regular${sel} {\n  font-size: calc(${sizePx}px * var(--stagex-hud-scale-intel, 1));\n}`,
      );
    }
  }

  return rules.join('\n');
}

export function resolveSlotFontStack(
  slotId: HudFontSlotId,
  config?: HudFontsConfig | null,
): string {
  const normalized = normalizeHudFontsConfig(config);
  const slot = normalized[slotId];
  const category = HUD_FONT_CATEGORIES.find((c) => c.id === slotId)!;

  if (slot.source === 'uploaded' && (slot.uploadedUrl || slot.uploadedBoldUrl)) {
    const familyId = buildUploadedFontFamilyId(slotId, slot);
    return `'${familyId}', ui-sans-serif, system-ui, sans-serif`;
  }

  if (slot.source === 'system' && slot.systemFamily) {
    return `'${slot.systemFamily}', ui-sans-serif, system-ui, sans-serif`;
  }

  return category.defaultStack;
}

export function buildHudFontCssVars(config?: HudFontsConfig | null): CSSProperties {
  const normalized = normalizeHudFontsConfig(config);
  const legendStack = resolveSlotFontStack('legend', normalized);
  const calpsStack = resolveSlotFontStack('calps', normalized);
  const stratumStack = resolveSlotFontStack('stratum', normalized);

  const intelSlot = normalized.intel;
  const isIntelDefault = intelSlot.source === 'default';
  const intelCustomStack = resolveSlotFontStack('intel', normalized);

  return {
    '--stagex-hud-font-legend': legendStack,
    '--stagex-hud-font-calps': calpsStack,
    '--stagex-hud-font-stratum': stratumStack,
    '--stagex-hud-font-intel-regular': isIntelDefault
      ? "'Intel Clear Regular', 'Intel Clear', ui-sans-serif, system-ui, sans-serif"
      : intelCustomStack,
    '--stagex-hud-font-intel-bold': isIntelDefault
      ? "'Intel Clear Bold', 'Intel Clear', ui-sans-serif, system-ui, sans-serif"
      : intelCustomStack,
  } as CSSProperties;
}

export function mergeSystemFontLists(...lists: Array<readonly string[]>): string[] {
  const seen = new Map<string, string>();
  for (const list of lists) {
    for (const raw of list) {
      const clean = sanitizeFontFamilyName(raw);
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (!seen.has(lower)) {
        seen.set(lower, clean);
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  );
}

/* ============================================================================
   Browser Live Width-Justification Measurement ("TEAM A" Word-Width Matching)
   ============================================================================ */

export interface HudSlotWidthMetric {
  slotId: HudFontSlotId;
  defaultWidthPx: number;
  customWidthPx: number;
  widthMatchScale: number;
  effectiveScale: number;
  resolved: boolean;
}

export type HudFontsMetricsSnapshot = Record<HudFontSlotId, HudSlotWidthMetric>;

const GENERIC_CSS_FAMILIES = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
]);

function createDefaultMetricsSnapshot(config?: HudFontsConfig | null): HudFontsMetricsSnapshot {
  const normalized = normalizeHudFontsConfig(config);
  const globalScalePct = resolveGlobalHudFontScalePct(normalized);
  const out = {} as HudFontsMetricsSnapshot;
  for (const slotId of HUD_FONT_SLOT_IDS) {
    const slot = normalized[slotId];
    const fallbackScale =
      slot.source !== 'default' && typeof slot.justifiedScale === 'number'
        ? clampFontJustificationScale(slot.justifiedScale)
        : 1;
    out[slotId] = {
      slotId,
      defaultWidthPx: 0,
      customWidthPx: 0,
      widthMatchScale: fallbackScale,
      effectiveScale: resolveEffectiveSlotScale(slot, fallbackScale, globalScalePct),
      resolved: slot.source === 'default',
    };
  }
  return out;
}

let latestMetricsSnapshot: HudFontsMetricsSnapshot = createDefaultMetricsSnapshot(DEFAULT_HUD_FONTS_CONFIG);
const metricsSubscribers = new Set<() => void>();

export function getLatestHudFontsMetrics(): HudFontsMetricsSnapshot {
  return latestMetricsSnapshot;
}

export function publishHudFontsMetrics(next: HudFontsMetricsSnapshot): void {
  latestMetricsSnapshot = next;
  for (const listener of metricsSubscribers) {
    listener();
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('stagex-hud-fonts-measured'));
  }
}

export function subscribeHudFontsMetrics(listener: () => void): () => void {
  metricsSubscribers.add(listener);
  return () => {
    metricsSubscribers.delete(listener);
  };
}

async function safeLoadFontFace(fontDescriptor: string, sample: string): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  try {
    await Promise.race([
      document.fonts.load(fontDescriptor, sample),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1400)),
    ]);
  } catch {
    // ignore invalid/unavailable font descriptors
  }
}

function measureCanvasText(
  ctx: CanvasRenderingContext2D,
  fontCss: string,
  text: string,
): number {
  ctx.font = fontCss;
  if ('fontKerning' in ctx) {
    (ctx as CanvasRenderingContext2D & { fontKerning: string }).fontKerning = 'normal';
  }
  return ctx.measureText(text).width;
}

function buildFontQuoteOrGeneric(family: string): string {
  return GENERIC_CSS_FAMILIES.has(family.toLowerCase()) ? family : `'${family}'`;
}

export async function measureSlotFontWidthMetric(
  slotId: HudFontSlotId,
  slot: HudFontSlotConfig,
  globalScalePct: number = DEFAULT_FONT_SCALE_PCT,
): Promise<HudSlotWidthMetric> {
  const ref = HUD_FONT_REFERENCE_METRICS[slotId];
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    const scale = typeof slot.justifiedScale === 'number' ? slot.justifiedScale : 1;
    return {
      slotId,
      defaultWidthPx: 0,
      customWidthPx: 0,
      widthMatchScale: scale,
      effectiveScale: resolveEffectiveSlotScale(slot, scale, globalScalePct),
      resolved: slot.source === 'default',
    };
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const scale = typeof slot.justifiedScale === 'number' ? slot.justifiedScale : 1;
    return {
      slotId,
      defaultWidthPx: 0,
      customWidthPx: 0,
      widthMatchScale: scale,
      effectiveScale: resolveEffectiveSlotScale(slot, scale, globalScalePct),
      resolved: false,
    };
  }

  const defaultFontSpec = `${ref.weight} 100px '${ref.family}'`;
  await safeLoadFontFace(defaultFontSpec, HUD_FONT_WIDTH_BENCHMARK);

  const defaultWidthPx = measureCanvasText(
    ctx,
    `${ref.weight} 100px '${ref.family}', sans-serif`,
    HUD_FONT_WIDTH_BENCHMARK,
  );

  if (slot.source === 'default') {
    return {
      slotId,
      defaultWidthPx,
      customWidthPx: defaultWidthPx,
      widthMatchScale: 1,
      effectiveScale: resolveEffectiveSlotScale(slot, 1, globalScalePct),
      resolved: true,
    };
  }

  const targetFamily =
    slot.source === 'uploaded' && (slot.uploadedUrl || slot.uploadedBoldUrl)
      ? buildUploadedFontFamilyId(slotId, slot)
      : sanitizeFontFamilyName(slot.systemFamily);

  if (!targetFamily) {
    return {
      slotId,
      defaultWidthPx,
      customWidthPx: defaultWidthPx,
      widthMatchScale: 1,
      effectiveScale: resolveEffectiveSlotScale(slot, 1, globalScalePct),
      resolved: false,
    };
  }

  const targetQuoted = buildFontQuoteOrGeneric(targetFamily);
  await safeLoadFontFace(`${ref.weight} 100px ${targetQuoted}`, HUD_FONT_WIDTH_BENCHMARK);

  const isGeneric = GENERIC_CSS_FAMILIES.has(targetFamily.toLowerCase());
  let resolved = isGeneric;
  if (!isGeneric) {
    const sentinel = `${HUD_FONT_WIDTH_BENCHMARK} MWi1`;
    const wMono = measureCanvasText(ctx, `${ref.weight} 100px ${targetQuoted}, monospace`, sentinel);
    const wSerif = measureCanvasText(ctx, `${ref.weight} 100px ${targetQuoted}, serif`, sentinel);
    resolved = Math.abs(wMono - wSerif) <= 0.75;
  }

  if (!resolved) {
    const fallbackWidthScale =
      typeof slot.justifiedScale === 'number' && slot.justifiedScale > 0
        ? clampFontJustificationScale(slot.justifiedScale)
        : 1;
    return {
      slotId,
      defaultWidthPx,
      customWidthPx: defaultWidthPx / fallbackWidthScale,
      widthMatchScale: fallbackWidthScale,
      effectiveScale: resolveEffectiveSlotScale(slot, fallbackWidthScale, globalScalePct),
      resolved: false,
    };
  }

  const customWidthPx = measureCanvasText(
    ctx,
    `${ref.weight} 100px ${targetQuoted}, sans-serif`,
    HUD_FONT_WIDTH_BENCHMARK,
  );
  const widthMatchScale = computeFontWidthJustificationScale(defaultWidthPx, customWidthPx);

  return {
    slotId,
    defaultWidthPx,
    customWidthPx,
    widthMatchScale,
    effectiveScale: resolveEffectiveSlotScale(slot, widthMatchScale, globalScalePct),
    resolved: true,
  };
}

export async function measureHudFontsWidthJustification(
  config?: HudFontsConfig | null,
): Promise<HudFontsMetricsSnapshot> {
  const normalized = normalizeHudFontsConfig(config);
  const globalScalePct = resolveGlobalHudFontScalePct(normalized);
  const results = await Promise.all(
    HUD_FONT_SLOT_IDS.map((slotId) =>
      measureSlotFontWidthMetric(slotId, normalized[slotId], globalScalePct),
    ),
  );
  const snapshot = {} as HudFontsMetricsSnapshot;
  for (const res of results) {
    snapshot[res.slotId] = res;
  }
  return snapshot;
}
