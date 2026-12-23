import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveScoreboardBombBarAlignment } from './stagexLogic';
import {
  MINIMAP_DEATH_MARKER_CT_COLOR,
  MINIMAP_DEATH_MARKER_T_COLOR,
  createInitialMinimapDeathMarkerTracker,
  resolveDeathMarkerColor,
  stepMinimapDeathMarkerTracker,
} from './minimapDeathMarkers';

test('resolveScoreboardBombBarAlignment places Bomb bar under Right T side and Defuse bar under Left CT side when Team A is CT', () => {
  const alignment = resolveScoreboardBombBarAlignment('CT', 'T');

  assert.equal(alignment.bombSide, 'right');
  assert.equal(alignment.defuseSide, 'left');
  // Both bars shrink symmetrically inward toward the centered C4 icon
  assert.equal(alignment.bombOrigin, 'left center');
  assert.equal(alignment.defuseOrigin, 'right center');
  assert.equal(alignment.bombFillGradient, 'linear-gradient(90deg, #E85D15 0%, #F26518 100%)');
});

test('resolveScoreboardBombBarAlignment swaps Bomb bar to Left T side and Defuse bar to Right CT side after halftime or OT swap', () => {
  const alignment = resolveScoreboardBombBarAlignment('T', 'CT');

  assert.equal(alignment.bombSide, 'left');
  assert.equal(alignment.defuseSide, 'right');
  // Both bars shrink symmetrically inward toward the centered C4 icon
  assert.equal(alignment.bombOrigin, 'right center');
  assert.equal(alignment.defuseOrigin, 'left center');
  assert.equal(alignment.bombFillGradient, 'linear-gradient(270deg, #E85D15 0%, #F26518 100%)');
});

test('resolveScoreboardBombBarAlignment handles repeated halftime and overtime side swaps deterministically', () => {
  const half1 = resolveScoreboardBombBarAlignment('CT', 'T');
  const half2 = resolveScoreboardBombBarAlignment('T', 'CT');
  const ot1 = resolveScoreboardBombBarAlignment('T', 'CT');
  const ot2 = resolveScoreboardBombBarAlignment('CT', 'T');

  assert.equal(half1.bombSide, 'right');
  assert.equal(half1.defuseSide, 'left');

  assert.equal(half2.bombSide, 'left');
  assert.equal(half2.defuseSide, 'right');

  assert.deepEqual(ot1, half2);
  assert.deepEqual(ot2, half1);
});

test('minimapDeathMarkers records exact CT/T death coordinates once per player and falls back to last alive position', () => {
  assert.equal(resolveDeathMarkerColor('CT'), MINIMAP_DEATH_MARKER_CT_COLOR);
  assert.equal(resolveDeathMarkerColor('T'), MINIMAP_DEATH_MARKER_T_COLOR);

  let state = createInitialMinimapDeathMarkerTracker();
  const baseCtx = {
    mapName: 'de_mirage',
    mapPhase: 'live',
    round: 3,
    ctScore: 2,
    tScore: 1,
    roundPhase: 'live' as const,
  };

  // Tick 1: Both players alive
  state = stepMinimapDeathMarkerTracker(
    state,
    [
      { steamId64: 'ct-1', teamSide: 'CT', isAlive: true, hp: 100, position: { x: -420, y: 610, z: 0 } },
      { steamId64: 't-1', teamSide: 'T', isAlive: true, hp: 100, position: { x: 880, y: -320, z: 0 } },
    ],
    baseCtx,
    1000,
  );
  assert.equal(state.deathMarkers.length, 0);

  // Tick 2: CT player dies with exact position on death tick; T player still alive
  state = stepMinimapDeathMarkerTracker(
    state,
    [
      { steamId64: 'ct-1', teamSide: 'CT', isAlive: false, hp: 0, position: { x: -415, y: 615, z: 0 } },
      { steamId64: 't-1', teamSide: 'T', isAlive: true, hp: 42, position: { x: 910, y: -290, z: 0 } },
    ],
    baseCtx,
    2000,
  );
  assert.equal(state.deathMarkers.length, 1);
  assert.equal(state.deathMarkers[0].steamId64, 'ct-1');
  assert.equal(state.deathMarkers[0].teamSide, 'CT');
  assert.deepEqual(state.deathMarkers[0].position, { x: -415, y: 615, z: 0 });

  // Tick 3: Repeated dead tick for ct-1 does NOT duplicate; t-1 dies as round ends (`over`) with missing/zeroed position
  state = stepMinimapDeathMarkerTracker(
    state,
    [
      { steamId64: 'ct-1', teamSide: 'CT', isAlive: false, hp: 0, position: { x: 0, y: 0, z: 0 } },
      { steamId64: 't-1', teamSide: 'T', isAlive: false, hp: 0, position: { x: 0, y: 0, z: 0 } },
    ],
    {
      ...baseCtx,
      round: 4, // CS2 GSI increments round on round over
      ctScore: 3,
      roundPhase: 'over',
    },
    3000,
  );
  assert.equal(state.deathMarkers.length, 2);
  assert.deepEqual(state.deathMarkers[0].position, { x: -415, y: 615, z: 0 });
  assert.equal(state.deathMarkers[1].steamId64, 't-1');
  assert.equal(state.deathMarkers[1].teamSide, 'T');
  // Fell back cleanly to last known alive position instead of (0, 0, 0)
  assert.deepEqual(state.deathMarkers[1].position, { x: 910, y: -290, z: 0 });

  // Tick 4: New round freezetime immediately clears all death markers
  state = stepMinimapDeathMarkerTracker(
    state,
    [
      { steamId64: 'ct-1', teamSide: 'CT', isAlive: true, hp: 100, position: { x: -100, y: 100, z: 0 } },
      { steamId64: 't-1', teamSide: 'T', isAlive: true, hp: 100, position: { x: 100, y: -100, z: 0 } },
    ],
    {
      ...baseCtx,
      round: 4,
      ctScore: 3,
      roundPhase: 'freezetime',
    },
    4000,
  );
  assert.equal(state.deathMarkers.length, 0);
});

test('minimapDeathMarkers clears on direct round increment without freezetime and on match reset', () => {
  let state = createInitialMinimapDeathMarkerTracker();
  state = stepMinimapDeathMarkerTracker(
    state,
    [{ steamId64: 'ct-2', teamSide: 'CT', isAlive: true, hp: 100, position: { x: 300, y: 400, z: 0 } }],
    { mapName: 'de_inferno', mapPhase: 'live', round: 8, ctScore: 4, tScore: 4, roundPhase: 'live' },
    1000,
  );
  state = stepMinimapDeathMarkerTracker(
    state,
    [{ steamId64: 'ct-2', teamSide: 'CT', isAlive: false, hp: 0, position: { x: 305, y: 405, z: 0 } }],
    { mapName: 'de_inferno', mapPhase: 'live', round: 8, ctScore: 4, tScore: 4, roundPhase: 'live' },
    2000,
  );
  assert.equal(state.deathMarkers.length, 1);

  // Direct round increment while live clears markers
  state = stepMinimapDeathMarkerTracker(
    state,
    [{ steamId64: 'ct-2', teamSide: 'CT', isAlive: true, hp: 100, position: { x: 10, y: 20, z: 0 } }],
    { mapName: 'de_inferno', mapPhase: 'live', round: 9, ctScore: 4, tScore: 5, roundPhase: 'live' },
    3000,
  );
  assert.equal(state.deathMarkers.length, 0);

  // Record a death then simulate match reset (round back to 0)
  state = stepMinimapDeathMarkerTracker(
    state,
    [{ steamId64: 'ct-2', teamSide: 'CT', isAlive: false, hp: 0, position: { x: 15, y: 25, z: 0 } }],
    { mapName: 'de_inferno', mapPhase: 'live', round: 9, ctScore: 4, tScore: 5, roundPhase: 'live' },
    4000,
  );
  assert.equal(state.deathMarkers.length, 1);

  state = stepMinimapDeathMarkerTracker(
    state,
    [{ steamId64: 'ct-2', teamSide: 'CT', isAlive: false, hp: 0, position: { x: 15, y: 25, z: 0 } }],
    { mapName: 'de_inferno', mapPhase: 'live', round: 0, ctScore: 0, tScore: 0, roundPhase: 'live' },
    5000,
  );
  assert.equal(state.deathMarkers.length, 0);
});
