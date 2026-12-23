import type { LogoColorMode, TeamMetadata } from '../types/stagex';

export const LOGO_COLOR_MODE_OPTIONS: ReadonlyArray<{
  value: LogoColorMode;
  label: string;
  shortLabel: string;
}> = [
  { value: 'ORIGINAL', label: 'Original Color', shortLabel: 'Original' },
  { value: 'MONO_WHITE', label: 'Monochrome White', shortLabel: 'White' },
  { value: 'MONO_BLACK', label: 'Monochrome Black', shortLabel: 'Black' },
];

export function normalizeLogoColorMode(mode?: string | null): LogoColorMode {
  if (mode === 'MONO_WHITE' || mode === 'MONO_BLACK') return mode;
  return 'ORIGINAL';
}

export function getLogoColorFilter(mode?: LogoColorMode | null): string | undefined {
  if (mode === 'MONO_WHITE') return 'brightness(0) invert(1)';
  if (mode === 'MONO_BLACK') return 'brightness(0)';
  return undefined;
}

export function mergeLogoFilter(
  mode?: LogoColorMode | null,
  extraFilter?: string,
): string | undefined {
  const base = getLogoColorFilter(mode);
  const cleanExtra = extraFilter?.trim() || '';
  if (base && cleanExtra) return `${base} ${cleanExtra}`;
  return base || (cleanExtra || undefined);
}

const VALID_HEX_COLOR_RE = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;

/**
 * Resolves the solid Team Accent Background tile color behind a team's logo.
 * Priority: explicit team.logoBgColor -> team.primaryColor -> fallback (e.g. #00D2FF for Team A, #FFB800 for Team B).
 */
export function resolveTeamLogoBgColor(
  team?: Pick<TeamMetadata, 'logoBgColor' | 'primaryColor'> | null,
  fallbackHex = '#00D2FF',
): string {
  const explicit = team?.logoBgColor?.trim() || '';
  if (VALID_HEX_COLOR_RE.test(explicit)) return explicit;
  const primary = team?.primaryColor?.trim() || '';
  if (VALID_HEX_COLOR_RE.test(primary)) return primary;
  return fallbackHex;
}
