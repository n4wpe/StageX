import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHideAllHudComponentsPatch,
  buildTriggerHudComponentPatch,
  computePlayerCardRowEntryTransition,
  matchesHudComponentTrigger,
  PLAYER_CARD_ENTRY_DELAY_STEP_MS,
  PLAYER_CARD_ENTRY_DURATION_MS,
  PLAYER_CARD_EXIT_DURATION_MS,
  resolveHudComponentVisibility,
} from './hudComponentTriggers';
import { DEFAULT_OVERLAY_FLAGS, sanitizeOverlayFlags } from './defaultData';

test('player card rows stagger one by one with 75ms delay and 480ms duration', () => {
  assert.equal(PLAYER_CARD_ENTRY_DELAY_STEP_MS, 75);
  assert.equal(PLAYER_CARD_ENTRY_DURATION_MS, 480);

  const rowTimings = [0, 1, 2, 3, 4].map((rowIndex) =>
    computePlayerCardRowEntryTransition({
      rowIndex,
      isConcealed: false,
      skipEntranceTransition: false,
    }),
  );

  assert.deepEqual(rowTimings, [
    { durationMs: 480, delayMs: 0 },
    { durationMs: 480, delayMs: 75 },
    { durationMs: 480, delayMs: 150 },
    { durationMs: 480, delayMs: 225 },
    { durationMs: 480, delayMs: 300 },
  ]);
});

test('player card row transition snaps cleanly when skipped and exits smoothly when concealed', () => {
  assert.deepEqual(
    computePlayerCardRowEntryTransition({
      rowIndex: 3,
      isConcealed: true,
      skipEntranceTransition: true,
    }),
    { durationMs: 0, delayMs: 0 },
  );

  assert.deepEqual(
    computePlayerCardRowEntryTransition({
      rowIndex: 2,
      isConcealed: true,
      skipEntranceTransition: false,
    }),
    { durationMs: PLAYER_CARD_EXIT_DURATION_MS, delayMs: 0 },
  );
});

test('matchesHudComponentTrigger matches ALL or exact target component only', () => {
  assert.equal(matchesHudComponentTrigger('ALL', 'SCOREBOARD'), true);
  assert.equal(matchesHudComponentTrigger('ALL', 'PLAYER_CARDS'), true);
  assert.equal(matchesHudComponentTrigger(undefined, 'RADAR'), true);
  assert.equal(matchesHudComponentTrigger('PLAYER_CARDS', 'PLAYER_CARDS'), true);
  assert.equal(matchesHudComponentTrigger('PLAYER_CARDS', 'SCOREBOARD'), false);
  assert.equal(matchesHudComponentTrigger('TOP_RIGHT', 'FOCUSED_PLAYER'), false);
});

test('buildTriggerHudComponentPatch and buildHideAllHudComponentsPatch construct expected overlay updates', () => {
  const singleTrigger = buildTriggerHudComponentPatch(
    { hudTriggerNonce: 4, showPlayerCards: false },
    'PLAYER_CARDS',
  );
  assert.deepEqual(singleTrigger, {
    hudTriggerNonce: 5,
    hudTriggerTarget: 'PLAYER_CARDS',
    showPlayerCards: true,
  });

  const allTrigger = buildTriggerHudComponentPatch(
    { hudTriggerNonce: 5 },
    'ALL',
  );
  assert.deepEqual(allTrigger, {
    hudTriggerNonce: 6,
    hudTriggerTarget: 'ALL',
    showScoreboard: true,
    showPlayerCards: true,
    showFocusedPlayer: true,
    showRadar: true,
    showTopRightPanel: true,
    showKillfeed: true,
  });

  assert.deepEqual(buildHideAllHudComponentsPatch(), {
    showScoreboard: false,
    showPlayerCards: false,
    showFocusedPlayer: false,
    showRadar: false,
    showTopRightPanel: false,
    showKillfeed: false,
    showLowerThird: false,
  });
});

test('sanitizeOverlayFlags preserves HUD trigger flags and defaults them safely', () => {
  const defaults = sanitizeOverlayFlags(undefined);
  assert.deepEqual(resolveHudComponentVisibility(defaults), {
    showScoreboard: true,
    showPlayerCards: true,
    showFocusedPlayer: true,
    showRadar: true,
    showTopRightPanel: true,
    showKillfeed: true,
    showLowerThird: false,
  });
  assert.equal(defaults.hudTriggerNonce, 0);
  assert.equal(defaults.hudTriggerTarget, 'ALL');

  const custom = sanitizeOverlayFlags({
    ...DEFAULT_OVERLAY_FLAGS,
    showScoreboard: false,
    showPlayerCards: false,
    showFocusedPlayer: false,
    showTopRightPanel: false,
    showKillfeed: false,
    hudTriggerNonce: 12,
    hudTriggerTarget: 'KILLFEED',
  });
  assert.equal(custom.showScoreboard, false);
  assert.equal(custom.showPlayerCards, false);
  assert.equal(custom.showFocusedPlayer, false);
  assert.equal(custom.showTopRightPanel, false);
  assert.equal(custom.showKillfeed, false);
  assert.equal(custom.hudTriggerNonce, 12);
  assert.equal(custom.hudTriggerTarget, 'KILLFEED');

  const invalid = sanitizeOverlayFlags({
    hudTriggerNonce: -3,
    hudTriggerTarget: 'NOT_A_REAL_COMPONENT' as never,
    playerAvatarFallback: 'INVALID_MODE' as never,
    focusedPlaceholderFallback: 'INVALID_MODE' as never,
  });
  assert.equal(invalid.hudTriggerNonce, 0);
  assert.equal(invalid.hudTriggerTarget, 'ALL');
  assert.equal(invalid.playerAvatarFallback, 'SILHOUETTE');
  assert.equal(invalid.focusedPlaceholderFallback, 'SILHOUETTE');

  assert.equal(defaults.playerAvatarFallback, 'SILHOUETTE');
  assert.equal(defaults.focusedPlaceholderFallback, 'SILHOUETTE');
  assert.equal(
    sanitizeOverlayFlags({ playerAvatarFallback: 'TEAM_LOGO' }).playerAvatarFallback,
    'TEAM_LOGO',
  );
  assert.equal(
    sanitizeOverlayFlags({ focusedPlaceholderFallback: 'TEAM_LOGO' }).focusedPlaceholderFallback,
    'TEAM_LOGO',
  );
  assert.equal(
    sanitizeOverlayFlags({ focusedPlaceholderFallback: 'TRANSPARENT' }).focusedPlaceholderFallback,
    'TRANSPARENT',
  );
  assert.equal(defaults.scoreboardNoTagMode, false);
  assert.equal(
    sanitizeOverlayFlags({ scoreboardNoTagMode: true }).scoreboardNoTagMode,
    true,
  );
  assert.equal(defaults.showKillfeedTeamTags, true);
  assert.equal(
    sanitizeOverlayFlags({ showKillfeedTeamTags: false }).showKillfeedTeamTags,
    false,
  );
  assert.equal(defaults.sidebarStyle, 'STANDARD');
  assert.equal(
    sanitizeOverlayFlags({ sidebarStyle: 'COMPACT' }).sidebarStyle,
    'COMPACT',
  );
  assert.equal(
    sanitizeOverlayFlags({ sidebarStyle: 'INVALID_STYLE' as never }).sidebarStyle,
    'STANDARD',
  );
});
