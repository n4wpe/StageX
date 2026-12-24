import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useOptionalStageX } from './StageXContext';
import {
  broadcastSharedPreferences,
  loadSharedPreferencesFromStorage,
  normalizeLanguageCode,
  saveSharedPreferencesToStorage,
  subscribeSharedPreferencesBroadcast,
  type SupportedLanguageCode,
} from '../utils/clientPreferences';
import { getHudTranslations, getUiTranslations, interpolate } from '../i18n/translations';
import { resolveLegacyTranslation } from '../i18n/legacyKeys';
import { resolvePhrase } from '../i18n/phrases/index';
import { LANGUAGE_META, type HudTranslationCatalog, type LanguageMeta, type UiTranslationCatalog } from '../i18n/types';

export interface LanguageContextValue {
  uiLanguage: SupportedLanguageCode;
  hudLanguage: SupportedLanguageCode;
  setUiLanguage: (lang: SupportedLanguageCode) => void;
  setHudLanguage: (lang: SupportedLanguageCode) => void;
  ui: UiTranslationCatalog;
  hud: HudTranslationCatalog;
  languages: ReadonlyArray<LanguageMeta>;
  format: typeof interpolate;
}

const DEFAULT_VALUE: LanguageContextValue = {
  uiLanguage: 'en',
  hudLanguage: 'en',
  setUiLanguage: () => undefined,
  setHudLanguage: () => undefined,
  ui: getUiTranslations('en'),
  hud: getHudTranslations('en'),
  languages: LANGUAGE_META,
  format: interpolate,
};

const LanguageContext = createContext<LanguageContextValue>(DEFAULT_VALUE);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const stageX = useOptionalStageX();
  const [standalonePrefs, setStandalonePrefs] = useState(() => loadSharedPreferencesFromStorage());

  useEffect(() => {
    if (stageX) return undefined;
    return subscribeSharedPreferencesBroadcast((incoming) => {
      setStandalonePrefs(incoming);
    });
  }, [stageX]);

  const uiLanguage = stageX
    ? normalizeLanguageCode(stageX.sharedPreferences.uiLanguage, 'en')
    : normalizeLanguageCode(standalonePrefs.uiLanguage, 'en');
  const hudLanguage = stageX
    ? normalizeLanguageCode(stageX.sharedPreferences.hudLanguage, 'en')
    : normalizeLanguageCode(standalonePrefs.hudLanguage, 'en');

  const setUiLanguage = useCallback(
    (lang: SupportedLanguageCode) => {
      const normalized = normalizeLanguageCode(lang, 'en');
      if (stageX) {
        stageX.updateSharedPreferences({ uiLanguage: normalized });
        return;
      }
      setStandalonePrefs((prev) => {
        const next = {
          ...prev,
          uiLanguage: normalized,
          updatedAtMs: Date.now(),
        };
        saveSharedPreferencesToStorage(next);
        broadcastSharedPreferences(next, 'standalone');
        return next;
      });
    },
    [stageX],
  );

  const setHudLanguage = useCallback(
    (lang: SupportedLanguageCode) => {
      const normalized = normalizeLanguageCode(lang, 'en');
      if (stageX) {
        stageX.updateSharedPreferences({ hudLanguage: normalized });
        return;
      }
      setStandalonePrefs((prev) => {
        const next = {
          ...prev,
          hudLanguage: normalized,
          updatedAtMs: Date.now(),
        };
        saveSharedPreferencesToStorage(next);
        broadcastSharedPreferences(next, 'standalone');
        return next;
      });
    },
    [stageX],
  );

  const ui = useMemo(() => getUiTranslations(uiLanguage), [uiLanguage]);
  const hud = useMemo(() => getHudTranslations(hudLanguage), [hudLanguage]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      uiLanguage,
      hudLanguage,
      setUiLanguage,
      setHudLanguage,
      ui,
      hud,
      languages: LANGUAGE_META,
      format: interpolate,
    }),
    [uiLanguage, hudLanguage, setUiLanguage, setHudLanguage, ui, hud],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

export function useUiTranslation() {
  const { ui, uiLanguage, format } = useLanguage();
  const isZh = uiLanguage === 'zh';
  const tr = useCallback(
    (en: string, zhText: string) => resolvePhrase(uiLanguage, en, zhText),
    [uiLanguage],
  );
  return { ui, uiLanguage, format, isZh, tr };
}

export function useHudTranslation() {
  const { hud, hudLanguage, format } = useLanguage();
  return { hud, hudLanguage, format };
}

export function useTranslation() {
  const { ui, uiLanguage, hud, hudLanguage, setUiLanguage, setHudLanguage } = useLanguage();
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const template = resolveLegacyTranslation(key, uiLanguage, ui);
      return vars ? interpolate(template, vars) : template;
    },
    [uiLanguage, ui],
  );
  return { t, ui, hud, uiLanguage, hudLanguage, setUiLanguage, setHudLanguage };
}
