import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLUTCH_1V1_ANIM_MS,
  CLUTCH_1V1_BOTTOM_OFFSET_PX,
  CLUTCH_1V1_CAM_GAP_PX,
  CLUTCH_1V1_CAM_HEIGHT_PX,
  CLUTCH_1V1_CAM_WIDTH_PX,
  CLUTCH_1V1_EDGE_MARGIN_PX,
  CLUTCH_LEFT_ANCHOR_SLOT,
  CLUTCH_RIGHT_ANCHOR_SLOT,
  INACTIVE_CLUTCH_1V1_LATCH,
  computeClutch1v1CardOffsets,
  computeTeamRailClutchLayout,
  PLAYER_RAIL_WIDTH_PX,
  PLAYER_SLOT_STRIDE_PX,
  resolveClutch1v1LatchState,
} from './clutchLayoutLogic';

const makeRoster = (prefix: string, aliveIndices: number[]) =>
  [0, 1, 2, 3, 4].map((idx) => ({
    steamId64: `${prefix}-${idx + 1}`,
    isAlive: aliveIndices.includes(idx),
  }));

test('Batch #15: Left Team 1vX keeps all 5 player cards visible in their fixed slots without hiding dead cards or sliding survivor', () => {
  const left = computeTeamRailClutchLayout({
    players: makeRoster('ct', [0]),
    align: 'left',
    mapPhase: 'live',
    roundPhase: 'live',
  });

  assert.equal(PLAYER_RAIL_WIDTH_PX, 654);
  assert.equal(left.isClutchActive, false);
  assert.equal(left.aliveCount, 1);
  assert.equal(left.survivorSteamId64, null);

  for (let i = 0; i < 5; i += 1) {
    assert.equal(left.placements[i].isClutchHidden, false);
    assert.equal(left.placements[i].isClutchSurvivor, false);
    assert.equal(left.placements[i].normalSlotIndex, i);
    assert.equal(left.placements[i].targetSlotIndex, i);
    assert.equal(left.placements[i].translateX, i * PLAYER_SLOT_STRIDE_PX);
  }
});

test('Batch #15: Right Team 1vX keeps all 5 player cards visible in their fixed slots without hiding dead cards or sliding survivor', () => {
  const right = computeTeamRailClutchLayout({
    players: makeRoster('t', [4]),
    align: 'right',
    mapPhase: 'live',
    roundPhase: 'live',
  });

  assert.equal(right.isClutchActive, false);
  assert.equal(right.aliveCount, 1);
  assert.equal(right.survivorSteamId64, null);

  for (let i = 0; i < 5; i += 1) {
    assert.equal(right.placements[i].isClutchHidden, false);
    assert.equal(right.placements[i].isClutchSurvivor, false);
    assert.equal(right.placements[i].normalSlotIndex, i);
    assert.equal(right.placements[i].targetSlotIndex, i);
    assert.equal(right.placements[i].translateX, i * PLAYER_SLOT_STRIDE_PX);
  }
});

test('Batch #15: 1v1 keeps all 10 cards anchored across both rails while preserving anchor constants', () => {
  assert.equal(CLUTCH_LEFT_ANCHOR_SLOT, 4);
  assert.equal(CLUTCH_RIGHT_ANCHOR_SLOT, 0);

  const left = computeTeamRailClutchLayout({
    players: makeRoster('ct', [1]),
    align: 'left',
    mapPhase: 'live',
    roundPhase: 'live',
  });
  const right = computeTeamRailClutchLayout({
    players: makeRoster('t', [3]),
    align: 'right',
    mapPhase: 'live',
    roundPhase: 'live',
  });

  assert.equal(left.isClutchActive, false);
  assert.equal(right.isClutchActive, false);
  assert.deepEqual(
    left.placements.map((p) => p.targetSlotIndex),
    [0, 1, 2, 3, 4],
  );
  assert.deepEqual(
    right.placements.map((p) => p.targetSlotIndex),
    [0, 1, 2, 3, 4],
  );
  assert.equal(left.placements.every((p) => !p.isClutchHidden), true);
  assert.equal(right.placements.every((p) => !p.isClutchHidden), true);
});

test('Batch #15: overrideIsClutchActive also keeps standard 5-slot layout intact during live, warmup, and freezetime', () => {
  const withOverride = computeTeamRailClutchLayout({
    players: makeRoster('ct', [0]),
    align: 'left',
    mapPhase: 'live',
    roundPhase: 'live',
    overrideIsClutchActive: true,
  });
  assert.equal(withOverride.isClutchActive, false);
  assert.equal(withOverride.placements.every((p) => !p.isClutchHidden && !p.isClutchSurvivor), true);
  assert.deepEqual(
    withOverride.placements.map((p) => p.targetSlotIndex),
    [0, 1, 2, 3, 4],
  );
});

test('1v1 scenario latches during live 1v1, persists through death & round over, and restores on next freezetime', () => {
  const leftStart = makeRoster('ct', [3, 4]);
  const rightStart = makeRoster('t', [1]);

  // 2v1 should not activate 1v1 layout
  const preLatch = resolveClutch1v1LatchState({
    previousLatch: INACTIVE_CLUTCH_1V1_LATCH,
    leftPlayers: leftStart,
    rightPlayers: rightStart,
    mapPhase: 'live',
    roundPhase: 'live',
  });
  assert.equal(preLatch.active, false);

  // 1v1 starts: ct-4 vs t-2
  const entered = resolveClutch1v1LatchState({
    previousLatch: preLatch,
    leftPlayers: makeRoster('ct', [3]),
    rightPlayers: makeRoster('t', [1]),
    mapPhase: 'live',
    roundPhase: 'live',
  });
  assert.deepEqual(entered, {
    active: true,
    leftSteamId64: 'ct-4',
    rightSteamId64: 't-2',
  });

  // t-2 dies and round.phase becomes 'over': 1v1 set MUST remain latched
  const roundOver = resolveClutch1v1LatchState({
    previousLatch: entered,
    leftPlayers: makeRoster('ct', [3]),
    rightPlayers: makeRoster('t', []),
    mapPhase: 'live',
    roundPhase: 'over',
  });
  assert.deepEqual(roundOver, entered);

  // Next freezetime starts: 1v1 latch clears to restore all 10 player cards
  const nextFreezetime = resolveClutch1v1LatchState({
    previousLatch: roundOver,
    leftPlayers: makeRoster('ct', [0, 1, 2, 3, 4]),
    rightPlayers: makeRoster('t', [0, 1, 2, 3, 4]),
    mapPhase: 'live',
    roundPhase: 'freezetime',
  });
  assert.deepEqual(nextFreezetime, INACTIVE_CLUTCH_1V1_LATCH);
});

test('1v1 scenario coordinates enforce 40px edge margin, 399px bottom margin, 290x174 cam with 4px gap, and 500ms anims', () => {
  assert.equal(CLUTCH_1V1_ANIM_MS, 500);
  assert.equal(CLUTCH_1V1_EDGE_MARGIN_PX, 40);
  assert.equal(CLUTCH_1V1_BOTTOM_OFFSET_PX, 399);
  assert.equal(CLUTCH_1V1_CAM_WIDTH_PX, 290);
  assert.equal(CLUTCH_1V1_CAM_HEIGHT_PX, 174);
  assert.equal(CLUTCH_1V1_CAM_GAP_PX, 4);

  const leftOffsets = computeClutch1v1CardOffsets('left');
  const rightOffsets = computeClutch1v1CardOffsets('right');

  assert.equal(leftOffsets.cardTranslateX, 20);
  assert.equal(rightOffsets.cardTranslateX, -20);
  assert.equal(leftOffsets.cardTranslateY, 5.1);
  assert.equal(leftOffsets.camTopPx, 95.6);
  assert.equal(leftOffsets.camBottomViewportPx, 221);
});

test('1v1 scenario stays inactive when auto1v1Mode disables clutch layout', () => {
  const result = resolveClutch1v1LatchState({
    previousLatch: INACTIVE_CLUTCH_1V1_LATCH,
    leftPlayers: makeRoster('ct', [2]),
    rightPlayers: makeRoster('t', [4]),
    mapPhase: 'live',
    roundPhase: 'live',
    disabled: true,
  });
  assert.deepEqual(result, INACTIVE_CLUTCH_1V1_LATCH);
});
