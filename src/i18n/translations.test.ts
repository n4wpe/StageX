import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_LANGUAGE_CODES } from '../utils/clientPreferences';
import {
  getHudTranslations,
  getTranslations,
  getUiTranslations,
  interpolate,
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

