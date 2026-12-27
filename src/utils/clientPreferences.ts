import { IDB_KEYS, idbGetValue, idbSetValue } from './clientDbMirror';
import { DEFAULT_HOTKEYS, sanitizeHotkeysMap, type HotkeysMap } from './hotkeys';
import type { SmartObserverConfig } from './smartObserverEngine';

export const SUPPORTED_LANGUAGE_CODES = [
  'en',
  'vi',
  'ru',
  'fr',
  'es',
  'pt',
  'de',
  'zh',
  'ko',
  'ja',
] as const;

export type SupportedLanguageCode = (typeof SUPPORTED_LANGUAGE_CODES)[number];

export interface SharedSmartObserverPreferences {
  mode?: 'OFF' | 'SUGGEST' | 'AUTO';
  preset?: string;
  observerStrategy?: 'PRE_SCRIPTED' | 'LIVE_REACTIVE' | 'AUTO';
  minHoldSec?: number;
  switchMargin?: number;
  manualOverridePauseSec?: number;
  deathLingerMs?: number;
  focusBias?: 'CT' | 'T' | 'BOTH';
  prioritizeUtilityThrows?: boolean;
  cinematicFreezetime?: boolean;
  freezetimeCycleSec?: number;
  cinematicPause?: boolean;
  cinematicStackCams?: boolean;
  pauseCamRotateSec?: number;
  excludedSteamIds?: string[];
  customFreezetimePresets?: Record<string, Array<{ id: string; label: string; specGotoArgs: string }>>;
  commandEndpoint?: string;
  eyeLatchAfterSwitch?: boolean;
  eyeLatchDelayMs?: number;
}

export interface SharedClientPreferences {
  version: 1;
  updatedAtMs: number;
  uiLanguage: SupportedLanguageCode;
  hudLanguage: SupportedLanguageCode;
  autoSyncLiveStatsToDb: boolean;
  autoSyncSteamAvatars: boolean;
  autoRemoveBgOnUpload: boolean;
  hotkeysEnabled: boolean;
  globalHotkeysEnabled: boolean;
  spectatorSwitchingEnabled: boolean;
  hotkeys: HotkeysMap;
  smartObserver?: SharedSmartObserverPreferences;
}

export const SHARED_PREFERENCES_STORAGE_KEY = 'stagex_shared_preferences_v1';
export const SHARED_PREFERENCES_CHANNEL = 'stagex-preferences-sync';

const SECRET_FIELD_KEYS = new Set([
  'commandtoken',
  'tokens',
  'removebgapikey',
  'steamapikey',
  'rconpassword',
  'apikey',
  'secret',
  'password',
  'token',
]);

export const DEFAULT_SHARED_CLIENT_PREFERENCES: SharedClientPreferences = {
  version: 1,
  updatedAtMs: 0,
  uiLanguage: 'en',
  hudLanguage: 'en',
  autoSyncLiveStatsToDb: true,
  autoSyncSteamAvatars: false,
  autoRemoveBgOnUpload: false,
  hotkeysEnabled: true,
  globalHotkeysEnabled: true,
  spectatorSwitchingEnabled: false,
  hotkeys: { ...DEFAULT_HOTKEYS },
};

export function normalizeLanguageCode(raw: unknown, fallback: SupportedLanguageCode = 'en'): SupportedLanguageCode {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toLowerCase() as SupportedLanguageCode;
  return (SUPPORTED_LANGUAGE_CODES as readonly string[]).includes(trimmed) ? trimmed : fallback;
}

function stripSecretsDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretsDeep(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_FIELD_KEYS.has(key.toLowerCase())) {
        continue;
      }
      out[key] = stripSecretsDeep(val);
    }
    return out;
  }
  return value;
}

export function sanitizeSmartObserverPrefs(
  raw: unknown,
): SharedSmartObserverPreferences | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const clean = stripSecretsDeep(raw) as Record<string, unknown>;
  const out: SharedSmartObserverPreferences = {};

  if (clean.mode === 'OFF' || clean.mode === 'SUGGEST' || clean.mode === 'AUTO') {
    out.mode = clean.mode;
  }
  if (typeof clean.preset === 'string' && clean.preset.trim()) {
    out.preset = clean.preset.trim().slice(0, 40);
  }
  if (
    clean.observerStrategy === 'PRE_SCRIPTED' ||
    clean.observerStrategy === 'LIVE_REACTIVE' ||
    clean.observerStrategy === 'AUTO'
  ) {
    out.observerStrategy = clean.observerStrategy;
  }
  if (typeof clean.minHoldSec === 'number' && Number.isFinite(clean.minHoldSec)) {
    out.minHoldSec = Math.max(0.5, Math.min(20, clean.minHoldSec));
  }
  if (typeof clean.switchMargin === 'number' && Number.isFinite(clean.switchMargin)) {
    out.switchMargin = Math.max(1, Math.min(100, clean.switchMargin));
  }
  if (typeof clean.manualOverridePauseSec === 'number' && Number.isFinite(clean.manualOverridePauseSec)) {
    out.manualOverridePauseSec = Math.max(1, Math.min(30, clean.manualOverridePauseSec));
  }
  if (typeof clean.deathLingerMs === 'number' && Number.isFinite(clean.deathLingerMs)) {
    out.deathLingerMs = Math.max(0, Math.min(3000, clean.deathLingerMs));
  }
  if (clean.focusBias === 'CT' || clean.focusBias === 'T' || clean.focusBias === 'BOTH') {
    out.focusBias = clean.focusBias;
  }
  if (typeof clean.prioritizeUtilityThrows === 'boolean') {
    out.prioritizeUtilityThrows = clean.prioritizeUtilityThrows;
  }
  if (typeof clean.cinematicFreezetime === 'boolean') {
    out.cinematicFreezetime = clean.cinematicFreezetime;
  }
  if (typeof clean.freezetimeCycleSec === 'number' && Number.isFinite(clean.freezetimeCycleSec)) {
    out.freezetimeCycleSec =
      clean.freezetimeCycleSec === 0
        ? 0
        : Math.max(2.5, Math.min(10, clean.freezetimeCycleSec));
  }
  if (typeof clean.cinematicPause === 'boolean') {
    out.cinematicPause = clean.cinematicPause;
  }
  if (typeof clean.cinematicStackCams === 'boolean') {
    out.cinematicStackCams = clean.cinematicStackCams;
  }
  if (typeof clean.pauseCamRotateSec === 'number' && Number.isFinite(clean.pauseCamRotateSec)) {
    out.pauseCamRotateSec = Math.max(3, Math.min(30, clean.pauseCamRotateSec));
  }
  if (Array.isArray(clean.excludedSteamIds)) {
    out.excludedSteamIds = clean.excludedSteamIds
      .filter((id): id is string => typeof id === 'string' && /^\d{17}$/.test(id.trim()))
      .map((id) => id.trim());
  }
  if (clean.customFreezetimePresets && typeof clean.customFreezetimePresets === 'object') {
    const mapOut: Record<string, Array<{ id: string; label: string; specGotoArgs: string }>> = {};
    for (const [mapKey, entries] of Object.entries(
      clean.customFreezetimePresets as Record<string, unknown>,
    )) {
      if (!Array.isArray(entries)) continue;
      mapOut[mapKey.slice(0, 48)] = entries
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e) => ({
          id: typeof e.id === 'string' ? e.id.slice(0, 64) : '',
          label: typeof e.label === 'string' ? e.label.slice(0, 80) : '',
          specGotoArgs: typeof e.specGotoArgs === 'string' ? e.specGotoArgs.slice(0, 200) : '',
        }))
        .filter((e) => e.id && e.specGotoArgs);
    }
    out.customFreezetimePresets = mapOut;
  }
  if (typeof clean.commandEndpoint === 'string') {
    out.commandEndpoint = clean.commandEndpoint.trim().slice(0, 128);
  }
  if (typeof clean.eyeLatchAfterSwitch === 'boolean') {
    out.eyeLatchAfterSwitch = clean.eyeLatchAfterSwitch;
  }
  if (typeof clean.eyeLatchDelayMs === 'number' && Number.isFinite(clean.eyeLatchDelayMs)) {
    out.eyeLatchDelayMs = Math.max(0, Math.min(500, clean.eyeLatchDelayMs));
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export function pickNonSecretSmartObserverPrefs(
  cfg: SmartObserverConfig,
): SharedSmartObserverPreferences {
  return (
    sanitizeSmartObserverPrefs({
      mode: cfg.mode,
      preset: cfg.preset,
      observerStrategy: cfg.observerStrategy,
      minHoldSec: cfg.minHoldSec,
      switchMargin: cfg.switchMargin,
      manualOverridePauseSec: cfg.manualOverridePauseSec,
      deathLingerMs: cfg.deathLingerMs,
      focusBias: cfg.focusBias,
      prioritizeUtilityThrows: cfg.prioritizeUtilityThrows,
      cinematicFreezetime: cfg.cinematicFreezetime,
      freezetimeCycleSec: cfg.freezetimeCycleSec,
      cinematicPause: cfg.cinematicPause,
      cinematicStackCams: cfg.cinematicStackCams,
      pauseCamRotateSec: cfg.pauseCamRotateSec,
      excludedSteamIds: cfg.excludedSteamIds,
      customFreezetimePresets: cfg.customFreezetimePresets,
      commandEndpoint: cfg.commandEndpoint,
    }) ?? {}
  );
}

export function sanitizeSharedClientPreferences(
  raw: unknown,
  base: SharedClientPreferences = DEFAULT_SHARED_CLIENT_PREFERENCES,
): SharedClientPreferences {
  const stripped = stripSecretsDeep(raw) as Partial<SharedClientPreferences> | null | undefined;
  if (!stripped || typeof stripped !== 'object') {
    return { ...base };
  }

  const smartObserver =
    stripped.smartObserver !== undefined
      ? sanitizeSmartObserverPrefs(stripped.smartObserver)
      : base.smartObserver;

  return {
    version: 1,
    updatedAtMs:
      typeof stripped.updatedAtMs === 'number' && Number.isFinite(stripped.updatedAtMs)
        ? Math.max(0, Math.floor(stripped.updatedAtMs))
        : base.updatedAtMs,
    uiLanguage:
      stripped.uiLanguage !== undefined
        ? normalizeLanguageCode(stripped.uiLanguage, base.uiLanguage)
        : base.uiLanguage,
    hudLanguage:
      stripped.hudLanguage !== undefined
        ? normalizeLanguageCode(stripped.hudLanguage, base.hudLanguage)
        : base.hudLanguage,
    autoSyncLiveStatsToDb:
      typeof stripped.autoSyncLiveStatsToDb === 'boolean'
        ? stripped.autoSyncLiveStatsToDb
        : base.autoSyncLiveStatsToDb,
    autoSyncSteamAvatars:
      typeof stripped.autoSyncSteamAvatars === 'boolean'
        ? stripped.autoSyncSteamAvatars
        : base.autoSyncSteamAvatars,
    autoRemoveBgOnUpload:
      typeof stripped.autoRemoveBgOnUpload === 'boolean'
        ? stripped.autoRemoveBgOnUpload
        : base.autoRemoveBgOnUpload,
    hotkeysEnabled:
      typeof stripped.hotkeysEnabled === 'boolean'
        ? stripped.hotkeysEnabled
        : base.hotkeysEnabled,
    globalHotkeysEnabled:
      typeof stripped.globalHotkeysEnabled === 'boolean'
        ? stripped.globalHotkeysEnabled
        : base.globalHotkeysEnabled,
    spectatorSwitchingEnabled:
      typeof stripped.spectatorSwitchingEnabled === 'boolean'
        ? stripped.spectatorSwitchingEnabled
        : base.spectatorSwitchingEnabled,
    hotkeys:
      stripped.hotkeys !== undefined
        ? sanitizeHotkeysMap(stripped.hotkeys, base.hotkeys)
        : { ...base.hotkeys },
    ...(smartObserver ? { smartObserver } : {}),
  };
}

/**
 * Applies a sparse preference patch onto `base` without mutating untouched fields.
 * Guarantees strict channel separation: updating `uiLanguage` never overwrites
 * `hudLanguage`, and updating `hudLanguage` never overwrites `uiLanguage`.
 */
export function mergeSharedClientPreferencesPatch(
  base: SharedClientPreferences,
  patchRaw: unknown,
): SharedClientPreferences {
  const stripped = stripSecretsDeep(patchRaw) as Partial<SharedClientPreferences> | null | undefined;
  if (!stripped || typeof stripped !== 'object') {
    return { ...base };
  }
  const next: SharedClientPreferences = { ...base };
  if (typeof stripped.updatedAtMs === 'number' && Number.isFinite(stripped.updatedAtMs)) {
    next.updatedAtMs = Math.max(base.updatedAtMs, Math.floor(stripped.updatedAtMs));
  }
  if (stripped.uiLanguage !== undefined) {
    next.uiLanguage = normalizeLanguageCode(stripped.uiLanguage, base.uiLanguage);
  }
  if (stripped.hudLanguage !== undefined) {
    next.hudLanguage = normalizeLanguageCode(stripped.hudLanguage, base.hudLanguage);
  }
  if (typeof stripped.autoSyncLiveStatsToDb === 'boolean') {
    next.autoSyncLiveStatsToDb = stripped.autoSyncLiveStatsToDb;
  }
  if (typeof stripped.autoSyncSteamAvatars === 'boolean') {
    next.autoSyncSteamAvatars = stripped.autoSyncSteamAvatars;
  }
  if (typeof stripped.autoRemoveBgOnUpload === 'boolean') {
    next.autoRemoveBgOnUpload = stripped.autoRemoveBgOnUpload;
  }
  if (typeof stripped.hotkeysEnabled === 'boolean') {
    next.hotkeysEnabled = stripped.hotkeysEnabled;
  }
  if (typeof stripped.globalHotkeysEnabled === 'boolean') {
    next.globalHotkeysEnabled = stripped.globalHotkeysEnabled;
  }
  if (typeof stripped.spectatorSwitchingEnabled === 'boolean') {
    next.spectatorSwitchingEnabled = stripped.spectatorSwitchingEnabled;
  }
  if (stripped.hotkeys !== undefined) {
    next.hotkeys = sanitizeHotkeysMap(stripped.hotkeys, base.hotkeys);
  }
  if (stripped.smartObserver !== undefined) {
    const cleanSmart = sanitizeSmartObserverPrefs(stripped.smartObserver);
    if (cleanSmart) {
      next.smartObserver = {
        ...(base.smartObserver ?? {}),
        ...cleanSmart,
      };
    }
  }
  return next;
}

export function loadSharedPreferencesFromStorage(): SharedClientPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_SHARED_CLIENT_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(SHARED_PREFERENCES_STORAGE_KEY);
    if (!raw) {
      const legacyAutoSync = window.localStorage.getItem('stagex_auto_sync_live_stats_v1');
      if (legacyAutoSync !== null) {
        return {
          ...DEFAULT_SHARED_CLIENT_PREFERENCES,
          autoSyncLiveStatsToDb: legacyAutoSync !== 'false',
        };
      }
      return { ...DEFAULT_SHARED_CLIENT_PREFERENCES };
    }
    return sanitizeSharedClientPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SHARED_CLIENT_PREFERENCES };
  }
}

export function saveSharedPreferencesToStorage(prefs: SharedClientPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized = sanitizeSharedClientPreferences(prefs);
    window.localStorage.setItem(SHARED_PREFERENCES_STORAGE_KEY, JSON.stringify(sanitized));
    window.localStorage.setItem(
      'stagex_auto_sync_live_stats_v1',
      JSON.stringify(sanitized.autoSyncLiveStatsToDb),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function saveSharedPreferencesToIndexedDb(
  prefs: SharedClientPreferences,
): Promise<void> {
  await idbSetValue(IDB_KEYS.SHARED_PREFERENCES, sanitizeSharedClientPreferences(prefs));
}

export async function loadSharedPreferencesFromIndexedDb(): Promise<SharedClientPreferences | null> {
  const loaded = await idbGetValue<SharedClientPreferences>(IDB_KEYS.SHARED_PREFERENCES);
  if (!loaded || typeof loaded !== 'object') return null;
  return sanitizeSharedClientPreferences(loaded);
}

export function broadcastSharedPreferences(
  prefs: SharedClientPreferences,
  senderId = 'local',
): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(SHARED_PREFERENCES_CHANNEL);
    ch.postMessage({
      senderId,
      preferences: sanitizeSharedClientPreferences(prefs),
    });
    ch.close();
  } catch {
    // Ignore BroadcastChannel unavailability
  }
}

export function subscribeSharedPreferencesBroadcast(
  onPreferences: (prefs: SharedClientPreferences, senderId?: string) => void,
): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  try {
    const ch = new BroadcastChannel(SHARED_PREFERENCES_CHANNEL);
    ch.onmessage = (event: MessageEvent<{ senderId?: string; preferences?: unknown }>) => {
      if (!event.data || !event.data.preferences) return;
      onPreferences(
        sanitizeSharedClientPreferences(event.data.preferences),
        event.data.senderId,
      );
    };
    return () => ch.close();
  } catch {
    return () => undefined;
  }
}
