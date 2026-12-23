import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveSidebarStatusVfx,
  SIDEBAR_FIRE_CHROMA_KEY,
  SIDEBAR_FIRE_VIDEO_URL,
  SIDEBAR_SMOKE_CHROMA_KEY,
  SIDEBAR_SMOKE_VIDEO_URL,
  SIDEBAR_STATUS_VFX_OPACITY,
} from './sidebarStatusVfx';
import { evaluateChromaKeyPixel } from './chromaKey';
import { createInitialLiveTelemetry } from './defaultData';
import { parseRawGsiPayload } from './stagexLogic';

test('resolveSidebarStatusVfx activates only for alive players and prioritizes fire over smoke', () => {
  assert.equal(resolveSidebarStatusVfx({ isAlive: true, burning: 0, smoked: 0 }), null);
  assert.equal(resolveSidebarStatusVfx({ isAlive: false, burning: 255, smoked: 0 }), null);
  assert.equal(resolveSidebarStatusVfx({ isAlive: false, burning: 0, smoked: 255 }), null);

  const fire = resolveSidebarStatusVfx({ isAlive: true, burning: 255, smoked: 0 });
  assert.ok(fire);
  assert.equal(fire.kind, 'fire');
  assert.equal(fire.src, SIDEBAR_FIRE_VIDEO_URL);
  assert.equal(fire.opacity, 0.6);
  assert.equal(fire.opacity, SIDEBAR_STATUS_VFX_OPACITY);
  assert.equal(fire.chromaKey.enabled, true);

  const fireOverSmoke = resolveSidebarStatusVfx({ isAlive: true, burning: 180, smoked: 255 });
  assert.equal(fireOverSmoke?.kind, 'fire');

  const smoke = resolveSidebarStatusVfx({ isAlive: true, burning: 0, smoked: 255 });
  assert.ok(smoke);
  assert.equal(smoke.kind, 'smoke');
  assert.equal(smoke.src, SIDEBAR_SMOKE_VIDEO_URL);
  assert.equal(smoke.opacity, 0.6);
  assert.equal(smoke.chromaKey.enabled, true);
});

test('sidebar fire and smoke chroma keys cleanly remove green screen while preserving flame & smoke pixels', () => {
  // fire.mp4 green screen (#00A800) vs orange flame pixel
  const fireBg = evaluateChromaKeyPixel(0, 168 / 255, 0, SIDEBAR_FIRE_CHROMA_KEY);
  assert.equal(fireBg.a, 0);

  const fireFlame = evaluateChromaKeyPixel(245 / 255, 141 / 255, 29 / 255, SIDEBAR_FIRE_CHROMA_KEY);
  assert.equal(fireFlame.a, 1);

  // smoke.mp4 green screen (#00D400) vs dense white/grey smoke pixel
  const smokeBg = evaluateChromaKeyPixel(0, 212 / 255, 0, SIDEBAR_SMOKE_CHROMA_KEY);
  assert.equal(smokeBg.a, 0);

  const smokePlume = evaluateChromaKeyPixel(221 / 255, 244 / 255, 212 / 255, SIDEBAR_SMOKE_CHROMA_KEY);
  assert.ok(smokePlume.a > 0.9);
});

test('parseRawGsiPayload ingests burning and smoked for alive players and clears on death or freezetime', () => {
  const prev = createInitialLiveTelemetry('de_mirage');
  const live = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 3, team_ct: { score: 1 }, team_t: { score: 2 } },
      round: { phase: 'live' },
      allplayers: {
        '76561198000000001': {
          name: 'BurningPlayer',
          team: 'CT',
          observer_slot: 1,
          state: { health: 65, burning: 255, smoked: 0, flashed: 0 },
        },
        '76561198000000002': {
          name: 'SmokedPlayer',
          team: 'T',
          observer_slot: 6,
          state: { health: 100, burning: 0, smoked: 255, flashed: 0 },
        },
        '76561198000000003': {
          name: 'DeadPlayer',
          team: 'T',
          observer_slot: 7,
          state: { health: 0, burning: 255, smoked: 255, flashed: 0 },
        },
      },
    },
    prev,
  );

  const p1 = live.players.find((p) => p.steamId64 === '76561198000000001');
  const p2 = live.players.find((p) => p.steamId64 === '76561198000000002');
  const p3 = live.players.find((p) => p.steamId64 === '76561198000000003');

  assert.equal(p1?.burning, 255);
  assert.equal(p1?.smoked, 0);
  assert.equal(p2?.burning, 0);
  assert.equal(p2?.smoked, 255);
  assert.equal(p3?.burning, 0);
  assert.equal(p3?.smoked, 0);

  const freezetime = parseRawGsiPayload(
    {
      map: { name: 'de_mirage', phase: 'live', round: 4, team_ct: { score: 1 }, team_t: { score: 3 } },
      round: { phase: 'freezetime' },
      allplayers: {
        '76561198000000001': {
          name: 'BurningPlayer',
          team: 'CT',
          observer_slot: 1,
          state: { health: 100, burning: 255, smoked: 255, flashed: 0 },
        },
      },
    },
    live,
  );
  assert.equal(freezetime.players[0]?.burning, 0);
  assert.equal(freezetime.players[0]?.smoked, 0);
});
