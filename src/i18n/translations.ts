import { normalizeLanguageCode, type SupportedLanguageCode } from '../utils/clientPreferences';
import { dePhrases, deTranslations } from './locales/de';
import { enTranslations } from './locales/en';
import { esPhrases, esTranslations } from './locales/es';
import { frPhrases, frTranslations } from './locales/fr';
import { jaPhrases, jaTranslations } from './locales/ja';
import { koPhrases, koTranslations } from './locales/ko';
import { ptPhrases, ptTranslations } from './locales/pt';
import { ruPhrases, ruTranslations } from './locales/ru';
import { viPhrases, viTranslations } from './locales/vi';
import { zhTranslations } from './locales/zh';
import type { HudTranslationCatalog, StageXTranslations, UiTranslationCatalog } from './types';

export type PhraseLocaleCode = Exclude<SupportedLanguageCode, 'en' | 'zh'>;

export const PHRASE_LOCALE_CODES: ReadonlyArray<PhraseLocaleCode> = [
  'vi',
  'ru',
  'fr',
  'es',
  'pt',
  'de',
  'ko',
  'ja',
] as const;

export const PHRASE_TABLES: Record<PhraseLocaleCode, Record<string, string>> = {
  vi: viPhrases,
  ru: ruPhrases,
  fr: frPhrases,
  es: esPhrases,
  pt: ptPhrases,
  de: dePhrases,
  ko: koPhrases,
  ja: jaPhrases,
};

export function resolvePhrase(
  lang: SupportedLanguageCode,
  enText: string,
  zhText: string,
): string {
  if (lang === 'en') return enText;
  if (lang === 'zh') return zhText;
  const table = PHRASE_TABLES[lang];
  if (table && Object.prototype.hasOwnProperty.call(table, enText)) {
    const translated = table[enText];
    if (translated && translated.trim().length > 0) {
      return translated;
    }
  }
  return enText;
}

export const TRANSLATIONS: Record<SupportedLanguageCode, StageXTranslations> = {
  en: enTranslations,
  vi: viTranslations,
  ru: ruTranslations,
  fr: frTranslations,
  es: esTranslations,
  pt: ptTranslations,
  de: deTranslations,
  zh: zhTranslations,
  ko: koTranslations,
  ja: jaTranslations,
};

function mergeWithFallback<T>(fallback: T, target: unknown): T {
  if (typeof fallback === 'string') {
    return (typeof target === 'string' && target.trim().length > 0 ? target : fallback) as T;
  }
  if (fallback && typeof fallback === 'object' && !Array.isArray(fallback)) {
    const out: Record<string, unknown> = {};
    const targetObj =
      target && typeof target === 'object' && !Array.isArray(target)
        ? (target as Record<string, unknown>)
        : {};
    for (const key of Object.keys(fallback as Record<string, unknown>)) {
      out[key] = mergeWithFallback(
        (fallback as Record<string, unknown>)[key],
        targetObj[key],
      );
    }
    return out as T;
  }
  return (target !== undefined ? target : fallback) as T;
}

const RESOLVED_CACHE = new Map<SupportedLanguageCode, StageXTranslations>();

export function getTranslations(lang: unknown): StageXTranslations {
  const normalized = normalizeLanguageCode(lang, 'en');
  if (normalized === 'en') return enTranslations;
  const cached = RESOLVED_CACHE.get(normalized);
  if (cached) return cached;
  const candidate = TRANSLATIONS[normalized];
  const resolved = candidate ? mergeWithFallback(enTranslations, candidate) : enTranslations;
  RESOLVED_CACHE.set(normalized, resolved);
  return resolved;
}

export function getUiTranslations(lang: unknown): UiTranslationCatalog {
  return getTranslations(lang).ui;
}

export function getHudTranslations(lang: unknown): HudTranslationCatalog {
  return getTranslations(lang).hud;
}

export function interpolate(
  template: string,
  vars: Record<string, string | number>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (full, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : full,
  );
}
