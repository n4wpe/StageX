import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MINIMAP_PLAYER_TELEPORT_THRESHOLD_SVG,
  stepMinimapPlayerMotion,
  unwrapPlayerHeadingDeg,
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
