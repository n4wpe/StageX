import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MINIMAP_GRENADE_TELEPORT_THRESHOLD_SVG,
  MINIMAP_PLAYER_POS_TAU_MS,
  MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG,
  MINIMAP_RESUME_SNAP_DT_MS,
  advanceMinimapSmoothPlayers,
  advanceMinimapSmoothPoints,
  computeSmoothAlpha,
  stepMinimapPlayerMotion,
  syncMinimapSmoothPlayers,
  syncMinimapSmoothPoints,
  unwrapPlayerHeadingDeg,
  type MinimapSmoothPlayerState,
  type MinimapSmoothPointState,
} from './minimapPlayerMotion';

test('unwrapPlayerHeadingDeg rotates along shortest arc across +/-180 and 0/360 boundaries', () => {
  assert.equal(unwrapPlayerHeadingDeg(179, -179), 181);
  assert.equal(unwrapPlayerHeadingDeg(-179, 179), -181);
  assert.equal(unwrapPlayerHeadingDeg(355, 5), 365);
  assert.equal(unwrapPlayerHeadingDeg(5, 355), -5);
  assert.equal(unwrapPlayerHeadingDeg(undefined, 90), 90);
});

test('stepMinimapPlayerMotion glides normal ticks, snaps spawns/teleports/resets, and keeps heading continuous', () => {
  const empty = new Map();

  // First sighting snaps without glide
  const tick1 = stepMinimapPlayerMotion(empty, '', 'de_mirage:1:live', [
    { steamId64: 'p1', x: 300, y: 400, headingDeg: 178 },
  ]);
  assert.equal(tick1.entries.get('p1')?.shouldGlide, false);
  assert.equal(tick1.entries.get('p1')?.headingDeg, 178);

  // Small move glides smoothly and unwraps heading across 180 -> -178
  const tick2 = stepMinimapPlayerMotion(tick1.entries, tick1.roundContextKey, 'de_mirage:1:live', [
    { steamId64: 'p1', x: 312, y: 406, headingDeg: -178 },
  ]);
  assert.equal(tick2.entries.get('p1')?.shouldGlide, true);
  assert.equal(tick2.entries.get('p1')?.headingDeg, 182);

  // Large teleport jump (> threshold) snaps immediately instead of sliding across map
  const tick3 = stepMinimapPlayerMotion(tick2.entries, tick2.roundContextKey, 'de_mirage:1:live', [
    {
      steamId64: 'p1',
      x: 312 + MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG + 25,
      y: 406,
      headingDeg: 0,
    },
  ]);
  assert.equal(tick3.entries.get('p1')?.shouldGlide, false);
  assert.equal(tick3.entries.get('p1')?.headingDeg, 0);

  // Round/map change snaps even for short distances
  const tick4 = stepMinimapPlayerMotion(tick3.entries, tick3.roundContextKey, 'de_mirage:2:freezetime', [
    { steamId64: 'p1', x: 480, y: 410, headingDeg: 90 },
  ]);
  assert.equal(tick4.entries.get('p1')?.shouldGlide, false);
  assert.equal(tick4.entries.get('p1')?.headingDeg, 90);
});

test('computeSmoothAlpha is frame-rate independent (two 16.67ms steps equal one 33.34ms step)', () => {
  const halfStep = computeSmoothAlpha(16.67, MINIMAP_PLAYER_POS_TAU_MS);
  const fullStep = computeSmoothAlpha(33.34, MINIMAP_PLAYER_POS_TAU_MS);

  // Starting from 0 moving to 100
  let twoStepPos = 0;
  twoStepPos += (100 - twoStepPos) * halfStep;
  twoStepPos += (100 - twoStepPos) * halfStep;

  const oneStepPos = 100 * fullStep;
  assert.ok(Math.abs(twoStepPos - oneStepPos) < 1e-6);
});

test('syncMinimapSmoothPlayers & advanceMinimapSmoothPlayers glide continuously, wrap headings, settle cleanly, and snap teleports/resumes', () => {
  const state = new Map<string, MinimapSmoothPlayerState>();

  // First sighting snaps immediately with no pending motion
  const r1 = syncMinimapSmoothPlayers(state, '', 'de_mirage:1:m', [
    { steamId64: 'p1', x: 200, y: 300, headingDeg: 175 },
  ]);
  assert.equal(r1.hasMotion, false);
  assert.equal(state.get('p1')?.x, 200);
  assert.equal(state.get('p1')?.headingDeg, 175);

  // Update target across +/-180 heading boundary without interrupting current x/y
  const r2 = syncMinimapSmoothPlayers(state, r1.roundContextKey, 'de_mirage:1:m', [
    { steamId64: 'p1', x: 240, y: 320, headingDeg: -175 },
  ]);
  assert.equal(r2.hasMotion, true);
  assert.equal(state.get('p1')?.x, 200);
  assert.equal(state.get('p1')?.targetX, 240);
  assert.equal(state.get('p1')?.targetHeadingDeg, 185);

  // Advance one 16.67ms frame -> moves monotonically toward target without overshoot
  const moving1 = advanceMinimapSmoothPlayers(state, 16.67);
  assert.equal(moving1, true);
  const mid = state.get('p1')!;
  assert.ok(mid.x > 200 && mid.x < 240);
  assert.ok(mid.y > 300 && mid.y < 320);
  assert.ok(mid.headingDeg > 175 && mid.headingDeg < 185);

  // Advance many frames -> settles to exact target, normalizes heading, and returns false (idle)
  let stillMoving = true;
  for (let i = 0; i < 60; i += 1) {
    stillMoving = advanceMinimapSmoothPlayers(state, 16.67);
    if (!stillMoving) break;
  }
  assert.equal(stillMoving, false);
  assert.equal(state.get('p1')?.x, 240);
  assert.equal(state.get('p1')?.y, 320);
  assert.equal(state.get('p1')?.headingDeg, -175);

  // Teleport jump snaps immediately
  const r3 = syncMinimapSmoothPlayers(state, r2.roundContextKey, 'de_mirage:1:m', [
    {
      steamId64: 'p1',
      x: 240 + MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG + 50,
      y: 320,
      headingDeg: 10,
    },
  ]);
  assert.equal(r3.hasMotion, false);
  assert.equal(state.get('p1')?.x, 240 + MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG + 50);

  // Long stall/resume (> MINIMAP_RESUME_SNAP_DT_MS) snaps cleanly instead of rubber-banding
  syncMinimapSmoothPlayers(state, r3.roundContextKey, 'de_mirage:1:m', [
    {
      steamId64: 'p1',
      x: 240 + MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG + 90,
      y: 350,
      headingDeg: 45,
    },
  ]);
  const afterResume = advanceMinimapSmoothPlayers(state, MINIMAP_RESUME_SNAP_DT_MS + 10);
  assert.equal(afterResume, false);
  assert.equal(state.get('p1')?.x, 240 + MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG + 90);
  assert.equal(state.get('p1')?.y, 350);
  assert.equal(state.get('p1')?.headingDeg, 45);
});

test('syncMinimapSmoothPoints & advanceMinimapSmoothPoints smoothly interpolate airborne grenades and snap teleports', () => {
  const pts = new Map<string, MinimapSmoothPointState>();

  const s1 = syncMinimapSmoothPoints(pts, '', 'de_inferno:3:m', [
    { id: 'g1', x: 500, y: 500 },
  ]);
  assert.equal(s1.hasMotion, false);

  const s2 = syncMinimapSmoothPoints(pts, s1.roundContextKey, 'de_inferno:3:m', [
    { id: 'g1', x: 560, y: 530 },
  ]);
  assert.equal(s2.hasMotion, true);

  const moving = advanceMinimapSmoothPoints(pts, 16.67);
  assert.equal(moving, true);
  assert.ok(pts.get('g1')!.x > 500 && pts.get('g1')!.x < 560);

  // Teleport snaps
  const s3 = syncMinimapSmoothPoints(pts, s2.roundContextKey, 'de_inferno:3:m', [
    { id: 'g1', x: 560 + MINIMAP_GRENADE_TELEPORT_THRESHOLD_SVG + 20, y: 530 },
  ]);
  assert.equal(s3.hasMotion, false);
  assert.equal(pts.get('g1')?.x, 560 + MINIMAP_GRENADE_TELEPORT_THRESHOLD_SVG + 20);
});
