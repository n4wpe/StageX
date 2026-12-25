import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultVetoPreset,
  computeMapVetoCardPhaseState,
  computeMapVetoOverlayLifecycle,
  computeMapVetoTimelineExitCompleteMs,
  computeMapVetoTimelineExitStartMs,
  MAP_VETO_CARD_STAGGER_MS,
  MAP_VETO_HOLD_AFTER_7TH_MS,
  MAP_VETO_INNER_SNAP_DELAY_MS,
  normalizeVetoMapKey,
  remapVetoStepsForTeams,
  resolveHudSeriesMapSteps,
  resolveVetoMapPickTeam,
  resolveVetoSidePickTeamId,
  shouldHideHudMapInfoPanels,
} from './mapVetoLogic';

test('buildDefaultVetoPreset builds 7-step templates for BO1, BO2, BO3, and BO5', () => {
  const pool = [
    'de_ancient',
    'de_anubis',
    'de_dust2',
    'de_inferno',
    'de_mirage',
    'de_nuke',
    'de_train',
  ];

  const bo1 = buildDefaultVetoPreset('BO1', 'team-a', 'team-b', pool);
  assert.equal(bo1.length, 7);
  assert.deepEqual(
    bo1.map((s) => s.action),
    ['BAN', 'BAN', 'BAN', 'BAN', 'BAN', 'BAN', 'DECIDER'],
  );

  const bo2 = buildDefaultVetoPreset('BO2', 'team-a', 'team-b', pool);
  assert.equal(bo2.length, 7);
  assert.deepEqual(
    bo2.map((s) => s.action),
    ['BAN', 'BAN', 'PICK', 'PICK', 'BAN', 'BAN', 'BAN'],
  );
  assert.equal(bo2[2].teamId, 'team-a');
  assert.equal(bo2[2].sidePickTeamId, 'team-b');
  assert.equal(bo2[2].sidePick, 'CT');
  assert.equal(bo2[3].teamId, 'team-b');
  assert.equal(bo2[3].sidePickTeamId, 'team-a');

  const bo3 = buildDefaultVetoPreset('BO3', 'team-a', 'team-b', pool);
  assert.deepEqual(
    bo3.map((s) => s.action),
    ['BAN', 'BAN', 'PICK', 'PICK', 'BAN', 'BAN', 'DECIDER'],
  );

  const bo5 = buildDefaultVetoPreset('BO5', 'team-a', 'team-b', pool);
  assert.deepEqual(
    bo5.map((s) => s.action),
    ['BAN', 'BAN', 'PICK', 'PICK', 'PICK', 'PICK', 'DECIDER'],
  );
});

test('resolveVetoSidePickTeamId honors explicit override and falls back cleanly to opposing team', () => {
  assert.equal(
    resolveVetoSidePickTeamId({ teamId: 'team-a', sidePickTeamId: 'team-a' }, 'team-a', 'team-b'),
    'team-a',
  );
  assert.equal(
    resolveVetoSidePickTeamId({ teamId: 'team-a', sidePickTeamId: null }, 'team-a', 'team-b'),
    'team-b',
  );
  assert.equal(
    resolveVetoSidePickTeamId({ teamId: 'team-b', sidePickTeamId: undefined }, 'team-a', 'team-b'),
    'team-a',
  );
});

test('computeMapVetoCardPhaseState follows 1s stagger, +250ms inner snap, 10s hold, and 250ms left-to-right exit', () => {
  const exitStartMs = computeMapVetoTimelineExitStartMs(7);
  // 7th card (idx 6) starts at 6000ms, inner snap finishes at 6650ms, then 10000ms hold -> 16650ms
  assert.equal(exitStartMs, 6 * MAP_VETO_CARD_STAGGER_MS + 650 + MAP_VETO_HOLD_AFTER_7TH_MS);

  const c0Enter = computeMapVetoCardPhaseState({
    cardIndex: 0,
    cardCount: 7,
    elapsedMs: 100,
    action: 'BAN',
  });
  assert.equal(c0Enter.photoVisible, true);
  assert.equal(c0Enter.innerBarsVisible, false);
  assert.equal(c0Enter.banDimmed, false);

  const c0Snap = computeMapVetoCardPhaseState({
    cardIndex: 0,
    cardCount: 7,
    elapsedMs: MAP_VETO_INNER_SNAP_DELAY_MS,
    action: 'BAN',
  });
  assert.equal(c0Snap.innerBarsVisible, true);
  assert.equal(c0Snap.banDimmed, true);

  const c1PreStart = computeMapVetoCardPhaseState({
    cardIndex: 1,
    cardCount: 7,
    elapsedMs: 999,
    action: 'PICK',
  });
  assert.equal(c1PreStart.photoVisible, false);
  assert.equal(c1PreStart.banDimmed, false);

  // Left-to-right staggered exit: card 0 exits at exitStartMs; card 2 exits 500ms later
  const exitMid = computeMapVetoCardPhaseState({
    cardIndex: 0,
    cardCount: 7,
    elapsedMs: exitStartMs + 100,
    action: 'BAN',
  });
  const card2NotYetExiting = computeMapVetoCardPhaseState({
    cardIndex: 2,
    cardCount: 7,
    elapsedMs: exitStartMs + 100,
    action: 'PICK',
  });
  assert.equal(exitMid.exiting, true);
  assert.equal(card2NotYetExiting.exiting, false);

  // Embedded mode settles immediately with zero exit
  const settled = computeMapVetoCardPhaseState({
    cardIndex: 3,
    cardCount: 7,
    elapsedMs: 0,
    action: 'BAN',
    settledImmediately: true,
  });
  assert.equal(settled.photoVisible, true);
  assert.equal(settled.innerBarsVisible, true);
  assert.equal(settled.banDimmed, true);
  assert.equal(settled.exiting, false);
});

test('computeMapVetoOverlayLifecycle progresses strictly through hidden -> entering -> visible -> exiting -> dismissed', () => {
  const exitStartMs = computeMapVetoTimelineExitStartMs(7);
  const exitCompleteMs = computeMapVetoTimelineExitCompleteMs(7);

  assert.equal(
    computeMapVetoOverlayLifecycle({
      cardCount: 7,
      elapsedMs: 0,
      hasStartedEntry: false,
    }),
    'hidden',
  );
  assert.equal(
    computeMapVetoOverlayLifecycle({
      cardCount: 7,
      elapsedMs: 0,
      hasStartedEntry: true,
    }),
    'entering',
  );
  assert.equal(
    computeMapVetoOverlayLifecycle({
      cardCount: 7,
      elapsedMs: exitStartMs - 1000,
      hasStartedEntry: true,
    }),
    'visible',
  );
  assert.equal(
    computeMapVetoOverlayLifecycle({
      cardCount: 7,
      elapsedMs: exitStartMs + 100,
      hasStartedEntry: true,
    }),
    'exiting',
  );
  assert.equal(
    computeMapVetoOverlayLifecycle({
      cardCount: 7,
      elapsedMs: exitCompleteMs,
      hasStartedEntry: true,
    }),
    'dismissed',
  );
  assert.equal(
    computeMapVetoOverlayLifecycle({
      cardCount: 7,
      elapsedMs: exitCompleteMs + 5000,
      hasStartedEntry: true,
    }),
    'dismissed',
  );
});

test('normalizeVetoMapKey strips workshop prefixes, suffixes, and extensions cleanly', () => {
  assert.equal(normalizeVetoMapKey('workshop/3070244462/de_inferno'), 'de_inferno');
  assert.equal(normalizeVetoMapKey('de_inferno_cs2.bsp'), 'de_inferno');
  assert.equal(normalizeVetoMapKey('Inferno'), 'de_inferno');
  assert.equal(normalizeVetoMapKey('de_nuke_lower'), 'de_nuke');
});

test('resolveVetoMapPickTeam resolves G2 Esports on live demo Inferno even with workshop path and stale teamId', () => {
  const g2 = { id: 'team-g2-99', name: 'G2 Esports', shortName: 'G2', logoUrl: '', primaryColor: '#ff0000', country: 'EU' };
  const vitality = { id: 'team-vit-42', name: 'Team Vitality', shortName: 'VIT', logoUrl: '', primaryColor: '#ffd000', country: 'FR' };

  const vetoSteps = [
    {
      id: 'v-1',
      order: 1,
      action: 'BAN' as const,
      teamId: 'team-a',
      teamSlot: 'teamA' as const,
      mapName: 'de_mirage',
      status: 'UPCOMING' as const,
    },
    {
      id: 'v-2',
      order: 2,
      action: 'PICK' as const,
      teamId: 'team-a', // stale placeholder id from template before fixture activation
      teamSlot: 'teamA' as const,
      mapName: 'de_inferno',
      status: 'LIVE' as const,
    },
  ];

  const resolved = resolveVetoMapPickTeam({
    mapName: 'workshop/3070244462/de_inferno',
    vetoSteps,
    teams: [g2, vitality],
    matchContext: {
      teamAId: g2.id,
      teamBId: vitality.id,
      teamAMeta: g2,
      teamBMeta: vitality,
    },
  });

  assert.equal(resolved.kind, 'PICK');
  assert.equal(resolved.team?.name, 'G2 Esports');
  assert.equal(resolved.team?.id, g2.id);

  // Remapping steps preserves picker alignment when teams change
  const remapped = remapVetoStepsForTeams(vetoSteps, 'team-a', 'team-b', g2.id, vitality.id);
  assert.equal(remapped[1].teamId, g2.id);
  assert.equal(remapped[1].teamSlot, 'teamA');
});

test('BO1 hides HUD map-info panels while BO2, BO3, and BO5 retain playable series steps', () => {
  const pool = [
    'de_ancient',
    'de_anubis',
    'de_dust2',
    'de_inferno',
    'de_mirage',
    'de_nuke',
    'de_train',
  ];

  const bo1Steps = buildDefaultVetoPreset('BO1', 'team-a', 'team-b', pool);
  const bo2Steps = buildDefaultVetoPreset('BO2', 'team-a', 'team-b', pool);
  const bo3Steps = buildDefaultVetoPreset('BO3', 'team-a', 'team-b', pool);
  const bo5Steps = buildDefaultVetoPreset('BO5', 'team-a', 'team-b', pool);

  assert.equal(shouldHideHudMapInfoPanels('BO1'), true);
  assert.equal(shouldHideHudMapInfoPanels('BO2'), false);
  assert.equal(shouldHideHudMapInfoPanels('BO3'), false);
  assert.equal(shouldHideHudMapInfoPanels('BO5'), false);
  assert.equal(shouldHideHudMapInfoPanels(undefined), false);

  assert.deepEqual(resolveHudSeriesMapSteps(bo1Steps, 'BO1'), []);
  assert.equal(resolveHudSeriesMapSteps(bo2Steps, 'BO2').length, 2);
  assert.equal(resolveHudSeriesMapSteps(bo3Steps, 'BO3').length, 3);
  assert.equal(resolveHudSeriesMapSteps(bo5Steps, 'BO5').length, 5);
});


