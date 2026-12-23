import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWingCalloutLayerStack,
  computeWingCalloutLayerSlideStyle,
  isHigherWingCalloutActive,
  resolveNextWingCalloutLayerPhase,
  WING_CALLOUT_LAYER_ORDER,
  WING_CALLOUT_LAYER_Z_INDEX,
} from './wingCalloutLayers';

test('Wing callout layers have strictly ascending z-index with win in front of bomb callouts', () => {
  assert.deepEqual(WING_CALLOUT_LAYER_ORDER, [
    'matchpoint',
    'timeout',
    'planting',
    'defusing',
    'win',
  ]);
  assert.ok(WING_CALLOUT_LAYER_Z_INDEX.matchpoint < WING_CALLOUT_LAYER_Z_INDEX.timeout);
  assert.ok(WING_CALLOUT_LAYER_Z_INDEX.timeout < WING_CALLOUT_LAYER_Z_INDEX.planting);
  assert.ok(WING_CALLOUT_LAYER_Z_INDEX.timeout < WING_CALLOUT_LAYER_Z_INDEX.defusing);
  assert.ok(WING_CALLOUT_LAYER_Z_INDEX.planting < WING_CALLOUT_LAYER_Z_INDEX.win);
  assert.ok(WING_CALLOUT_LAYER_Z_INDEX.defusing < WING_CALLOUT_LAYER_Z_INDEX.win);
});

test('IS DEFUSING -> WINS THE ROUND holds defusing layer at 0% while win layer slides out in front', () => {
  const defusingStack = buildWingCalloutLayerStack({
    winsRound: false,
    isActivelyPlanting: false,
    isActivelyDefusing: true,
    teamSide: 'CT',
    sideColor: '#27BFEF',
    planterAlias: 'ropz',
    defuserAlias: 'aleksib',
    defuserHasKit: true,
    matchPoint: null,
  });
  assert.equal(defusingStack.defusing?.subtitle, 'IS DEFUSING');
  assert.equal(defusingStack.win, null);

  // Defusing starts hidden and reveals via RAF
  const defuseEnter = resolveNextWingCalloutLayerPhase('hidden', {
    isActive: true,
    coveredByHigherLayer: isHigherWingCalloutActive('defusing', defusingStack),
  });
  assert.equal(defuseEnter.needsRevealRaf, true);

  // Defuse finishes -> WINS THE ROUND activates on the same wing
  const winStack = buildWingCalloutLayerStack({
    winsRound: true,
    isActivelyPlanting: false,
    isActivelyDefusing: false,
    teamSide: 'CT',
    sideColor: '#27BFEF',
    planterAlias: 'ropz',
    defuserAlias: 'aleksib',
    defuserHasKit: true,
    matchPoint: null,
  });
  assert.equal(winStack.win?.kind, 'win');
  assert.equal(winStack.defusing, null);
  assert.equal(isHigherWingCalloutActive('defusing', winStack), true);

  // Defusing layer holds steady at 0% underneath instead of popping or disappearing
  const defuseHold = resolveNextWingCalloutLayerPhase('visible', {
    isActive: false,
    coveredByHigherLayer: isHigherWingCalloutActive('defusing', winStack),
  });
  assert.equal(defuseHold.nextPhase, 'covered_hold');
  assert.equal(defuseHold.scheduleHoldReset, true);
  assert.equal(
    computeWingCalloutLayerSlideStyle('covered_hold', 'left').transform,
    'translate3d(0%, 0, 0)',
  );

  // Win layer slides in freshly on its higher z-index layer
  const winEnter = resolveNextWingCalloutLayerPhase('hidden', {
    isActive: true,
    coveredByHigherLayer: isHigherWingCalloutActive('win', winStack),
  });
  assert.equal(winEnter.needsRevealRaf, true);
  assert.equal(
    computeWingCalloutLayerSlideStyle('hidden', 'left').transform,
    'translate3d(100%, 0, 0)',
  );
  assert.equal(
    computeWingCalloutLayerSlideStyle('hidden', 'right').transform,
    'translate3d(-100%, 0, 0)',
  );
});

test('IS PLANTING -> WINS THE ROUND holds planting layer under incoming win layer', () => {
  const winStack = buildWingCalloutLayerStack({
    winsRound: true,
    isActivelyPlanting: false,
    isActivelyDefusing: false,
    teamSide: 'T',
    sideColor: '#EEBB26',
    planterAlias: 'donk',
    defuserAlias: 'karrigan',
    defuserHasKit: false,
    matchPoint: null,
  });

  assert.equal(isHigherWingCalloutActive('planting', winStack), true);
  const plantingHold = resolveNextWingCalloutLayerPhase('visible', {
    isActive: false,
    coveredByHigherLayer: true,
  });
  assert.equal(plantingHold.nextPhase, 'covered_hold');
  assert.equal(plantingHold.scheduleHoldReset, true);
});

test('Unshown bomb callout never enters covered_hold when round ends, and cancelled bomb callouts slide out normally', () => {
  const hiddenWhenWin = resolveNextWingCalloutLayerPhase('hidden', {
    isActive: false,
    coveredByHigherLayer: true,
  });
  assert.equal(hiddenWhenWin.nextPhase, 'hidden');
  assert.equal(hiddenWhenWin.scheduleHoldReset, false);

  const cancelledMidRound = resolveNextWingCalloutLayerPhase('visible', {
    isActive: false,
    coveredByHigherLayer: false,
  });
  assert.equal(cancelledMidRound.nextPhase, 'exiting');
  assert.equal(cancelledMidRound.scheduleExitHidden, true);

  const earlyUncoveredHold = resolveNextWingCalloutLayerPhase('covered_hold', {
    isActive: false,
    coveredByHigherLayer: false,
  });
  assert.equal(earlyUncoveredHold.nextPhase, 'exiting');
  assert.equal(earlyUncoveredHold.scheduleExitHidden, true);
});

test('Tactical timeout layer renders TACTICAL TIMEOUT / USED X/X and takes priority over matchpoint', () => {
  const stack = buildWingCalloutLayerStack({
    winsRound: false,
    isActivelyPlanting: false,
    isActivelyDefusing: false,
    teamSide: 'CT',
    sideColor: '#27BFEF',
    planterAlias: 'donk',
    defuserAlias: 'aleksib',
    defuserHasKit: true,
    tacticalTimeout: { topLine: 'TACTICAL TIMEOUT', bottomLine: 'USED 1/4' },
    matchPoint: { labelTop: 'MATCH', labelBottom: 'POINT' },
  });

  assert.equal(stack.timeout?.kind, 'timeout');
  assert.equal(stack.timeout?.alias, 'TACTICAL TIMEOUT');
  assert.equal(stack.timeout?.subtitle, 'USED 1/4');
  assert.equal(stack.matchpoint, null);
  assert.equal(isHigherWingCalloutActive('matchpoint', stack), true);
  assert.equal(isHigherWingCalloutActive('timeout', stack), false);

  const timeoutEnter = resolveNextWingCalloutLayerPhase('hidden', {
    isActive: true,
    coveredByHigherLayer: isHigherWingCalloutActive('timeout', stack),
  });
  assert.equal(timeoutEnter.needsRevealRaf, true);

  const timeoutExit = resolveNextWingCalloutLayerPhase('visible', {
    isActive: false,
    coveredByHigherLayer: false,
  });
  assert.equal(timeoutExit.nextPhase, 'exiting');
  assert.equal(timeoutExit.scheduleExitHidden, true);
  assert.equal(
    computeWingCalloutLayerSlideStyle('visible', 'left').transform,
    'translate3d(0%, 0, 0)',
  );
  assert.equal(
    computeWingCalloutLayerSlideStyle('exiting', 'left').transform,
    'translate3d(100%, 0, 0)',
  );
});
