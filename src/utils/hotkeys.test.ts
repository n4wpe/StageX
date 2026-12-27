import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGlobalDesktopHotkeyPayload,
  DEFAULT_HOTKEYS,
  eventToHotkeyCombo,
  findHotkeyConflicts,
  getCs2HotkeyWarning,
  matchesHotkeyEvent,
  normalizeHotkeyCombo,
  sanitizeHotkeysMap,
  SPEC_PLAYER_FKEY_PRESET,
  toElectronAccelerator,
} from './hotkeys';
import {
  DEFAULT_SHARED_CLIENT_PREFERENCES,
  mergeSharedClientPreferencesPatch,
} from './clientPreferences';
import {
  createRoundRegressionGuardState,
  evaluateGsiRoundProgression,
  ROUND_REGRESSION_CONFIRM_MS,
} from './stagexLogic';
import { buildCs2PlayerBindScript, steamId64ToAccountId } from './smartObserverEngine';

test('default swapSides hotkey avoids CS2 Alt+S conflict and uses Alt+Y', () => {
  assert.equal(DEFAULT_HOTKEYS.swapSides, 'Alt+Y');
  assert.equal(getCs2HotkeyWarning('Alt+Y'), null);
  assert.ok(getCs2HotkeyWarning('Alt+S')?.includes('Alt+S'));
});

test('normalizeHotkeyCombo and toElectronAccelerator canonicalize modifiers and keys', () => {
  assert.equal(normalizeHotkeyCombo('shift+ctrl+o'), 'Ctrl+Shift+O');
  assert.equal(normalizeHotkeyCombo('option+f'), 'Alt+F');
  assert.equal(normalizeHotkeyCombo('command+enter'), 'Meta+Enter');
  assert.equal(toElectronAccelerator('Ctrl+Shift+O'), 'CommandOrControl+Shift+O');
  assert.equal(toElectronAccelerator('Alt+Y'), 'Alt+Y');
  assert.equal(toElectronAccelerator(''), null);
});

test('eventToHotkeyCombo uses physical Key/Digit codes and matchesHotkeyEvent ignores repeats', () => {
  const altY = {
    key: '¥',
    code: 'KeyY',
    ctrlKey: false,
    altKey: true,
    shiftKey: false,
    metaKey: false,
    repeat: false,
  };
  assert.equal(eventToHotkeyCombo(altY), 'Alt+Y');
  assert.equal(matchesHotkeyEvent('Alt+Y', altY), true);
  assert.equal(matchesHotkeyEvent('Alt+Y', { ...altY, repeat: true }), false);
  assert.equal(matchesHotkeyEvent('Alt+F', altY), false);
});

test('sanitizeHotkeysMap preserves explicit unbinds and findHotkeyConflicts detects duplicates', () => {
  const sanitized = sanitizeHotkeysMap({
    swapSides: 'alt+f',
    toggleRadar: '',
    toggleKillfeed: 'Alt+F',
  });
  assert.equal(sanitized.swapSides, 'Alt+F');
  assert.equal(sanitized.toggleRadar, '');
  assert.equal(sanitized.toggleKillfeed, 'Alt+F');

  const conflicts = findHotkeyConflicts(sanitized);
  assert.deepEqual(conflicts['Alt+F'], ['swapSides', 'toggleKillfeed']);
});

test('mergeSharedClientPreferencesPatch persists hotkeys cleanly without clobbering languages', () => {
  const base = {
    ...DEFAULT_SHARED_CLIENT_PREFERENCES,
    uiLanguage: 'zh' as const,
    hudLanguage: 'en' as const,
  };
  const next = mergeSharedClientPreferencesPatch(base, {
    hotkeys: { swapSides: 'Alt+F' },
    globalHotkeysEnabled: false,
  });
  assert.equal(next.uiLanguage, 'zh');
  assert.equal(next.hudLanguage, 'en');
  assert.equal(next.hotkeys.swapSides, 'Alt+F');
  assert.equal(next.hotkeys.toggleScoreboard, DEFAULT_HOTKEYS.toggleScoreboard);
  assert.equal(next.globalHotkeysEnabled, false);
});

test('buildGlobalDesktopHotkeyPayload builds Electron accelerators for startup defaults, custom bindings, unbinds, and toggles', () => {
  const defaults = buildGlobalDesktopHotkeyPayload(true, true, DEFAULT_HOTKEYS);
  assert.equal(defaults.swapSides, 'Alt+Y');
  assert.equal(defaults.toggleHudOverlay, 'CommandOrControl+Shift+O');
  assert.equal(defaults.forceSyncObs, 'Alt+R');
  assert.equal(defaults.obsMarkHighlight, 'Alt+Left');
  assert.equal(defaults.obsSaveReplay, 'Alt+Right');
  assert.equal(defaults.obsPlayLastReplay, 'Alt+P');
  assert.equal(defaults.toggleScoreboard, undefined);

  const custom = buildGlobalDesktopHotkeyPayload(true, true, {
    ...DEFAULT_HOTKEYS,
    swapSides: 'Alt+F',
    forceSyncObs: '',
  });
  assert.equal(custom.swapSides, 'Alt+F');
  assert.equal(custom.forceSyncObs, undefined);

  assert.deepEqual(buildGlobalDesktopHotkeyPayload(false, true, DEFAULT_HOTKEYS), {});
  assert.deepEqual(buildGlobalDesktopHotkeyPayload(true, false, DEFAULT_HOTKEYS), {});
});

test('evaluateGsiRoundProgression blocks transient Round 18 freezetime <-> Round 17 over flicker but allows sustained demo seeks', () => {
  let state = createRoundRegressionGuardState();

  // Accept Round 17 over (9-9)
  let res = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 17, roundPhase: 'over', ctScore: 9, tScore: 9 },
    1000,
  );
  assert.equal(res.accepted, true);
  state = res.nextState;

  // Advance to Round 18 freezetime (9-9)
  res = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 18, roundPhase: 'freezetime', ctScore: 9, tScore: 9 },
    1100,
  );
  assert.equal(res.accepted, true);
  state = res.nextState;

  // Transient stale Round 17 over packet arrives 200ms later -> HOLD/REJECT
  res = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 17, roundPhase: 'over', ctScore: 9, tScore: 9 },
    1300,
  );
  assert.equal(res.accepted, false);
  assert.equal(res.reason, 'stale_regression_hold');
  state = res.nextState;

  // Another stale Round 17 over packet 400ms later -> still HELD
  res = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 17, roundPhase: 'over', ctScore: 9, tScore: 9 },
    1700,
  );
  assert.equal(res.accepted, false);
  state = res.nextState;

  // Sustained backward seek past confirmation window -> ACCEPTED
  res = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 17, roundPhase: 'over', ctScore: 9, tScore: 9 },
    1300 + ROUND_REGRESSION_CONFIRM_MS + 50,
  );
  assert.equal(res.accepted, true);
  assert.equal(res.reason, 'seek_confirmed');
  state = res.nextState;

  // Large instant backward seek (>= 2 rounds) -> ACCEPTED immediately
  res = evaluateGsiRoundProgression(
    state,
    { mapName: 'de_mirage', mapPhase: 'live', round: 12, roundPhase: 'freezetime', ctScore: 6, tScore: 6 },
    3000,
  );
  assert.equal(res.accepted, true);
  assert.equal(res.reason, 'seek_confirmed');
});

test('specPlayer1..specPlayer10 stay unbound by default and register cleanly as global F1-F10 desktop hotkeys when bound', () => {
  assert.equal(DEFAULT_HOTKEYS.specPlayer1, '');
  assert.equal(DEFAULT_HOTKEYS.specPlayer10, '');

  const defaultPayload = buildGlobalDesktopHotkeyPayload(true, true, DEFAULT_HOTKEYS);
  assert.equal(defaultPayload.specPlayer1, undefined);
  assert.equal(defaultPayload.specPlayer10, undefined);

  const boundPayload = buildGlobalDesktopHotkeyPayload(true, true, {
    ...DEFAULT_HOTKEYS,
    ...SPEC_PLAYER_FKEY_PRESET,
  });
  assert.equal(boundPayload.specPlayer1, 'F1');
  assert.equal(boundPayload.specPlayer5, 'F5');
  assert.equal(boundPayload.specPlayer10, 'F10');

  assert.equal(DEFAULT_SHARED_CLIENT_PREFERENCES.spectatorSwitchingEnabled, false);
  const patched = mergeSharedClientPreferencesPatch(DEFAULT_SHARED_CLIENT_PREFERENCES, {
    spectatorSwitchingEnabled: true,
  });
  assert.equal(patched.spectatorSwitchingEnabled, true);

  const disabledPayload = buildGlobalDesktopHotkeyPayload(
    true,
    true,
    {
      ...DEFAULT_HOTKEYS,
      ...SPEC_PLAYER_FKEY_PRESET,
    },
    false,
  );
  assert.equal(disabledPayload.specPlayer1, undefined);
  assert.equal(disabledPayload.specPlayer10, undefined);
  assert.equal(disabledPayload.swapSides, 'Alt+Y');
});

test('buildCs2PlayerBindScript generates ordered F1-F10 CS2 binds by name and by Steam AccountID', () => {
  const players = [
    { canonicalSlot: 2, alias: 'PlayerB', name: 'PlayerB', steamId64: '76561198000000102' },
    { canonicalSlot: 1, alias: 'PlayerA', name: 'PlayerA', steamId64: '76561198000000101' },
    { canonicalSlot: 10, alias: 'DisplacedFive', name: 'DisplacedFive', steamId64: '76561198000000205' },
  ];

  const byName = buildCs2PlayerBindScript(players, 'name');
  assert.equal(
    byName,
    [
      'bind "F1" "spec_player_by_name PlayerA"',
      'bind "F2" "spec_player_by_name PlayerB"',
      'bind "F10" "spec_player_by_name DisplacedFive"',
    ].join('\n'),
  );

  const byAccountId = buildCs2PlayerBindScript(players, 'accountid');
  assert.ok(
    byAccountId.includes(
      `bind "F1" "spec_player_by_accountid ${steamId64ToAccountId('76561198000000101')}"`,
    ),
  );
  assert.ok(
    byAccountId.includes(
      `bind "F2" "spec_player_by_accountid ${steamId64ToAccountId('76561198000000102')}"`,
    ),
  );
  assert.ok(
    byAccountId.includes(
      `bind "F10" "spec_player_by_accountid ${steamId64ToAccountId('76561198000000205')}"`,
    ),
  );
});

