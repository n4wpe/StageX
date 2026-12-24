import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_LANGUAGE_CODES } from '../utils/clientPreferences';
import {
  getHudTranslations,
  getTranslations,
  getUiTranslations,
  interpolate,
  PHRASE_LOCALE_CODES,
  PHRASE_TABLES,
  resolvePhrase,
  TRANSLATIONS,
} from './translations';
import { LANGUAGE_META } from './types';

function collectLeafEntries(
  obj: unknown,
  prefix = '',
  out: Array<{ path: string; value: unknown }> = [],
): Array<{ path: string; value: unknown }> {
  if (obj !== null && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const key of Object.keys(obj as Record<string, unknown>).sort()) {
      const nextPrefix = prefix ? `${prefix}.${key}` : key;
      collectLeafEntries((obj as Record<string, unknown>)[key], nextPrefix, out);
    }
  } else {
    out.push({ path: prefix, value: obj });
  }
  return out;
}

test('LANGUAGE_META and SUPPORTED_LANGUAGE_CODES align cleanly and cover all 10 locales', () => {
  assert.equal(SUPPORTED_LANGUAGE_CODES.length, 10);
  assert.equal(LANGUAGE_META.length, 10);
  assert.deepEqual(
    LANGUAGE_META.map((m) => m.code),
    [...SUPPORTED_LANGUAGE_CODES],
  );

  for (const code of SUPPORTED_LANGUAGE_CODES) {
    assert.ok(TRANSLATIONS[code], `Missing TRANSLATIONS catalog for ${code}`);
  }
});

test('Every locale matches the exact nested key tree of English across ui and hud with non-empty strings', () => {
  const baselineEntries = collectLeafEntries(TRANSLATIONS.en);
  const baselinePaths = baselineEntries.map((entry) => entry.path);
  assert.ok(baselinePaths.length > 200, 'Expected substantial UI and HUD translation coverage');

  for (const code of SUPPORTED_LANGUAGE_CODES) {
    const catalog = TRANSLATIONS[code];
    const entries = collectLeafEntries(catalog);
    const paths = entries.map((entry) => entry.path);

    assert.deepEqual(
      paths,
      baselinePaths,
      `Key parity mismatch in locale "${code}" compared to "en"`,
    );

    for (const entry of entries) {
      assert.equal(
        typeof entry.value,
        'string',
        `Expected string leaf at ${code}.${entry.path}`,
      );
      assert.ok(
        (entry.value as string).trim().length > 0,
        `Empty translation string at ${code}.${entry.path}`,
      );
    }
  }
});

test('Non-English locales provide localized content across both Admin UI and Broadcast HUD', () => {
  const sampleUiPaths = (code: (typeof SUPPORTED_LANGUAGE_CODES)[number]) => [
    TRANSLATIONS[code].ui.languageSettings.cardTitle,
    TRANSLATIONS[code].ui.live.title,
    TRANSLATIONS[code].ui.setupGuide.title,
  ];
  const sampleHudPaths = (code: (typeof SUPPORTED_LANGUAGE_CODES)[number]) => [
    TRANSLATIONS[code].hud.scoreboard.warmup,
    TRANSLATIONS[code].hud.timeout.equipmentValue,
    TRANSLATIONS[code].hud.scenes.startingSoon,
    TRANSLATIONS[code].hud.overlays.playersAlive,
  ];

  for (const code of SUPPORTED_LANGUAGE_CODES) {
    if (code === 'en') continue;
    assert.notDeepEqual(
      sampleUiPaths(code),
      sampleUiPaths('en'),
      `Expected localized Admin UI copy for ${code}`,
    );
    assert.notDeepEqual(
      sampleHudPaths(code),
      sampleHudPaths('en'),
      `Expected localized Broadcast HUD copy for ${code}`,
    );
  }
});

test('getTranslations, getUiTranslations, getHudTranslations, and interpolate handle inputs safely', () => {
  assert.equal(getTranslations('VI').hud.scenes.startingSoon, TRANSLATIONS.vi.hud.scenes.startingSoon);
  assert.equal(getTranslations('unknown-lang'), TRANSLATIONS.en);
  assert.equal(getUiTranslations('fr').languageSettings.uiLanguageLabel, TRANSLATIONS.fr.ui.languageSettings.uiLanguageLabel);
  assert.equal(getHudTranslations('ru').scoreboard.warmup, TRANSLATIONS.ru.hud.scoreboard.warmup);

  assert.equal(
    interpolate('Round {round} — {team}', { round: 12, team: 'NAVI' }),
    'Round 12 — NAVI',
  );
  assert.equal(interpolate('Keep {missing} intact', {}), 'Keep {missing} intact');
});

test('Every locale preserves identical {placeholder} interpolation variables vs English', () => {
  const placeholderRegex = /\{[a-zA-Z0-9_]+\}/g;
  const extractVars = (text: string) =>
    Array.from(new Set(text.match(placeholderRegex) ?? [])).sort();

  const enEntries = collectLeafEntries(TRANSLATIONS.en);
  const enVarsByPath = new Map<string, string[]>(
    enEntries.map((entry) => [entry.path, extractVars(String(entry.value))]),
  );

  for (const code of SUPPORTED_LANGUAGE_CODES) {
    const entries = collectLeafEntries(TRANSLATIONS[code]);
    for (const entry of entries) {
      const expectedVars = enVarsByPath.get(entry.path) ?? [];
      const actualVars = extractVars(String(entry.value));
      assert.deepEqual(
        actualVars,
        expectedVars,
        `Placeholder mismatch at ${code}.${entry.path}: expected [${expectedVars.join(', ')}], got [${actualVars.join(', ')}]`,
      );
    }
  }
});

test('mergeSharedClientPreferencesPatch enforces strict uiLanguage vs hudLanguage channel separation', async () => {
  const { DEFAULT_SHARED_CLIENT_PREFERENCES, mergeSharedClientPreferencesPatch } = await import(
    '../utils/clientPreferences'
  );
  const base = {
    ...DEFAULT_SHARED_CLIENT_PREFERENCES,
    uiLanguage: 'en' as const,
    hudLanguage: 'de' as const,
    autoSyncLiveStatsToDb: true,
    autoSyncSteamAvatars: true,
    autoRemoveBgOnUpload: false,
    updatedAtMs: 1000,
  };

  // Changing controlUiLang must NEVER mutate broadcastHudLang
  const afterUiChange = mergeSharedClientPreferencesPatch(base, {
    uiLanguage: 'fr',
    updatedAtMs: 2000,
  });
  assert.equal(afterUiChange.uiLanguage, 'fr');
  assert.equal(afterUiChange.hudLanguage, 'de');

  // Changing broadcastHudLang must NEVER mutate controlUiLang
  const afterHudChange = mergeSharedClientPreferencesPatch(afterUiChange, {
    hudLanguage: 'es',
    updatedAtMs: 3000,
  });
  assert.equal(afterHudChange.uiLanguage, 'fr');
  assert.equal(afterHudChange.hudLanguage, 'es');
});

test('PHRASE_TABLES cover all 8 non-EN/ZH locales with full key parity, non-empty strings, and matching placeholders', () => {
  const expectedLocales = SUPPORTED_LANGUAGE_CODES.filter((c) => c !== 'en' && c !== 'zh');
  assert.deepEqual([...PHRASE_LOCALE_CODES], expectedLocales);

  const baselineKeys = Object.keys(PHRASE_TABLES[PHRASE_LOCALE_CODES[0]]).sort();
  assert.ok(baselineKeys.length >= 1200, `Expected >= 1200 phrase keys, got ${baselineKeys.length}`);

  const placeholderRegex = /\{[a-zA-Z0-9_]+\}/g;
  const extractVars = (text: string) =>
    Array.from(new Set(text.match(placeholderRegex) ?? [])).sort();

  const expectedVarsByKey = new Map<string, string[]>(
    baselineKeys.map((key) => [key, extractVars(key)]),
  );

  for (const code of PHRASE_LOCALE_CODES) {
    const table = PHRASE_TABLES[code];
    assert.ok(table, `Missing phrase table for ${code}`);
    const keys = Object.keys(table).sort();
    assert.deepEqual(
      keys,
      baselineKeys,
      `Phrase key parity mismatch in locale "${code}" compared to "${PHRASE_LOCALE_CODES[0]}"`,
    );

    for (const key of keys) {
      const value = table[key];
      assert.equal(typeof value, 'string', `Expected string value for phrase "${key}" in ${code}`);
      assert.ok(value.trim().length > 0, `Empty phrase translation for "${key}" in ${code}`);

      const expectedVars = expectedVarsByKey.get(key) ?? [];
      const actualVars = extractVars(value);
      assert.deepEqual(
        actualVars,
        expectedVars,
        `Placeholder mismatch for phrase "${key}" in ${code}: expected [${expectedVars.join(', ')}], got [${actualVars.join(', ')}]`,
      );
    }
  }
});

test('resolvePhrase returns exact EN/ZH copy and localized strings for all 8 other locales', () => {
  assert.equal(resolvePhrase('en', 'Country / Region', '国家/地区'), 'Country / Region');
  assert.equal(resolvePhrase('zh', 'Country / Region', '国家/地区'), '国家/地区');
  assert.equal(resolvePhrase('en', 'Taiwan, China', '中国台湾'), 'Taiwan, China');
  assert.equal(resolvePhrase('zh', 'Taiwan, China', '中国台湾'), '中国台湾');

  for (const code of PHRASE_LOCALE_CODES) {
    const resolved = resolvePhrase(code, 'Country / Region', '国家/地区');
    assert.equal(typeof resolved, 'string');
    assert.ok(resolved.trim().length > 0, `Expected non-empty resolved phrase for ${code}`);
    assert.notEqual(resolved, 'Country / Region', `Expected localized Country / Region phrase for ${code}`);
    assert.notEqual(resolved, '国家/地区', `Expected non-ZH Country / Region phrase for ${code}`);
  }

  assert.equal(resolvePhrase('vi', 'Unknown phrase fallback key', '未知'), 'Unknown phrase fallback key');
});
