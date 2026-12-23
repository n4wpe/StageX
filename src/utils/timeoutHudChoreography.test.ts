import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTimeoutHudTransition,
  HUD_HIDE_DURATION_MS,
  HUD_RETURN_DELAY_MS,
  isTimeoutTakeoverActive,
  resolveGsiTimeoutSide,
  resolveTimeoutCalloutWing,
  TIMEOUT_CALLOUT_ENTER_DELAY_MS,
  TIMEOUT_CALLOUT_EXIT_DELAY_MS,
  TIMEOUT_DOCK_ENTER_DELAY_MS,
  TIMEOUT_DOCK_EXIT_DELAY_MS,
  TIMEOUT_HEADER_ENTER_DELAY_MS,
  TIMEOUT_HEADER_EXIT_DELAY_MS,
  TIMEOUT_LAYER_ENTER_DURATION_MS,
  TIMEOUT_LAYER_EXIT_DURATION_MS,
  TIMEOUT_EXIT_EASE,
  TIMEOUT_SMOOTH_EASE,
} from './timeoutHudChoreography';
import { HUD_CUBIC_IN, HUD_CUBIC_OUT } from './hudEasingPresets';

test('resolveGsiTimeoutSide maps GSI timeout_ct, timeout_t, and paused states accurately', () => {
  assert.equal(resolveGsiTimeoutSide('timeout_ct', 'freezetime'), 'CT');
  assert.equal(resolveGsiTimeoutSide('timeout_t', 'freezetime'), 'T');
  assert.equal(resolveGsiTimeoutSide('paused', 'freezetime'), 'PAUSED');
  assert.equal(resolveGsiTimeoutSide('pause', 'freezetime'), 'PAUSED');
  assert.equal(resolveGsiTimeoutSide('admin_pause', 'freezetime'), 'ADMIN_PAUSE');
  assert.equal(resolveGsiTimeoutSide('admin_paused', 'freezetime'), 'ADMIN_PAUSE');
  assert.equal(resolveGsiTimeoutSide('freezetime', 'freezetime'), null);
  assert.equal(resolveGsiTimeoutSide('live', 'live'), null);
  assert.equal(resolveGsiTimeoutSide(undefined, undefined), null);
});

test('isTimeoutTakeoverActive triggers for Director toggle or GSI timeout/pause only', () => {
  assert.equal(
    isTimeoutTakeoverActive({ isActive: true }, { phase: 'live', phaseCountdownType: 'live' }),
    true,
  );
  assert.equal(
    isTimeoutTakeoverActive({ isActive: false }, { phase: 'freezetime', phaseCountdownType: 'timeout_ct' }),
    true,
  );
  assert.equal(
    isTimeoutTakeoverActive({ isActive: false }, { phase: 'freezetime', phaseCountdownType: 'timeout_t' }),
    true,
  );
  assert.equal(
    isTimeoutTakeoverActive({ isActive: false }, { phase: 'freezetime', phaseCountdownType: 'paused' }),
    true,
  );
  assert.equal(
    isTimeoutTakeoverActive({ isActive: false }, { phase: 'freezetime', phaseCountdownType: 'freezetime' }),
    false,
  );
  assert.equal(
    isTimeoutTakeoverActive({ isActive: false }, { phase: 'live', phaseCountdownType: 'live' }),
    false,
  );
});

test('choreography timing constants match smooth takeover & reverse resume', () => {
  assert.equal(TIMEOUT_SMOOTH_EASE, HUD_CUBIC_OUT);
  assert.equal(TIMEOUT_EXIT_EASE, HUD_CUBIC_IN);
  assert.equal(HUD_HIDE_DURATION_MS, 450);
  assert.equal(HUD_RETURN_DELAY_MS, 120);

  // Enter stagger: Dock (80ms) -> Match Header (+100ms = 180ms) -> Callout (+100ms = 280ms)
  assert.equal(TIMEOUT_LAYER_ENTER_DURATION_MS, 500);
  assert.equal(TIMEOUT_DOCK_ENTER_DELAY_MS, 80);
  assert.equal(TIMEOUT_HEADER_ENTER_DELAY_MS, 180);
  assert.equal(TIMEOUT_CALLOUT_ENTER_DELAY_MS, 280);

  // Reverse exit order: Callout (0ms) -> Match Header (90ms) -> Dock (180ms)
  assert.equal(TIMEOUT_LAYER_EXIT_DURATION_MS, 420);
  assert.equal(TIMEOUT_CALLOUT_EXIT_DELAY_MS, 0);
  assert.equal(TIMEOUT_HEADER_EXIT_DELAY_MS, 90);
  assert.equal(TIMEOUT_DOCK_EXIT_DELAY_MS, 180);

  assert.deepEqual(computeTimeoutHudTransition(true, 120), {
    durationMs: 450,
    delayMs: 0,
    easing: TIMEOUT_EXIT_EASE,
  });
  assert.deepEqual(computeTimeoutHudTransition(false, 120), {
    durationMs: 450,
    delayMs: 120,
    easing: TIMEOUT_SMOOTH_EASE,
  });
  assert.deepEqual(computeTimeoutHudTransition(false, 0), {
    durationMs: 450,
    delayMs: 0,
    easing: TIMEOUT_SMOOTH_EASE,
  });
});

test('resolveTimeoutCalloutWing anchors callout above calling team wing before and after side swaps', () => {
  // First half: Left = CT, Right = T
  assert.equal(resolveTimeoutCalloutWing('CT', 'T'), 'left');
  assert.equal(resolveTimeoutCalloutWing('T', 'T'), 'right');
  assert.equal(resolveTimeoutCalloutWing('PAUSED', 'T'), 'left');
  assert.equal(resolveTimeoutCalloutWing(null, 'T'), 'left');

  // Second half (swapped sides): Left = T, Right = CT
  assert.equal(resolveTimeoutCalloutWing('T', 'CT'), 'left');
  assert.equal(resolveTimeoutCalloutWing('CT', 'CT'), 'right');
  assert.equal(resolveTimeoutCalloutWing('PAUSED', 'CT'), 'left');
  assert.equal(resolveTimeoutCalloutWing('ADMIN_PAUSE', 'CT'), 'left');
  assert.equal(resolveTimeoutCalloutWing('ADMIN_PAUSE', 'T'), 'left');
});
