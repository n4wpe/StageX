import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { MatchConfig, TeamMetadata, VetoStep } from '../types/stagex';
import {
  DEFAULT_MATCH_CONFIG,
  normalizeMapDefaultWinLabel,
  normalizeVetoSidePick,
} from './defaultData';
import {
  applyVetoStepDefaultWin,
  buildDefaultVetoPreset,
  resolveVetoStepPickerSlot,
  resolveVetoStepSidePickerSlot,
} from './mapVetoLogic';
import {
  applyWebVetoAction,
  convertWebVetoRoomToStageXVetoSteps,
  createWebVetoRoom,
  resolveFirstPlayableMapFromRoom,
} from './webVetoEngine';
import {
  createEmptyMatchHistoryDatabase,
  syncSeriesAndVetoToMatchHistory,
} from './matchHistoryTracker';

const TEAM_A: TeamMetadata = {
  id: 'team-navi',
  name: 'Natus Vincere',
  shortName: 'NAVI',
  logoUrl: '/logos/navi.png',
  primaryColor: '#FFE314',
  logoBgColor: '#0086F8',
  country: 'UA',
};

const TEAM_B: TeamMetadata = {
  id: 'team-faze',
  name: 'FaZe Clan',
  shortName: 'FAZE',
  logoUrl: '/logos/faze.png',
  primaryColor: '#E11D48',
  logoBgColor: '#BF8008',
  country: 'EU',
};

function runBo3ToDecider(deciderUsesKnife: boolean) {
  const { room: initial } = createWebVetoRoom({
    teamA: TEAM_A,
    teamB: TEAM_B,
    seriesFormat: 'BO3',
    deciderUsesKnife,
    nowMs: 1000,
  });

  // Coin toss -> Team A wins (< 0.5)
  let r = applyWebVetoAction(initial, { type: 'START_COIN_TOSS' }, 'TEAM_A', 1000, () => 0.1).room;
  // Wait past revealAtMs (1000 + 2200 = 3200) -> Team A chooses BAN_FIRST
  r = applyWebVetoAction(r, { type: 'DECIDE_VETO_ORDER', orderChoice: 'BAN_FIRST' }, 'TEAM_A', 4000).room;
  // Step 1: A bans ancient
  r = applyWebVetoAction(r, { type: 'SELECT_MAP', mapName: 'de_ancient' }, 'TEAM_A', 4100).room;
  // Step 2: B bans anubis
  r = applyWebVetoAction(r, { type: 'SELECT_MAP', mapName: 'de_anubis' }, 'TEAM_B', 4200).room;
  // Step 3: A picks dust2 -> B picks CT
  r = applyWebVetoAction(r, { type: 'SELECT_MAP', mapName: 'de_dust2' }, 'TEAM_A', 4300).room;
  r = applyWebVetoAction(r, { type: 'SELECT_SIDE', side: 'CT' }, 'TEAM_B', 4400).room;
  // Step 4: B picks inferno -> A picks T
  r = applyWebVetoAction(r, { type: 'SELECT_MAP', mapName: 'de_inferno' }, 'TEAM_B', 4500).room;
  r = applyWebVetoAction(r, { type: 'SELECT_SIDE', side: 'T' }, 'TEAM_A', 4600).room;
  // Step 5: A bans mirage
  r = applyWebVetoAction(r, { type: 'SELECT_MAP', mapName: 'de_mirage' }, 'TEAM_A', 4700).room;
  // Step 6: B bans nuke -> reveals Decider (de_train)
  const finalStep = applyWebVetoAction(r, { type: 'SELECT_MAP', mapName: 'de_nuke' }, 'TEAM_B', 4800);
  return finalStep.room;
}

describe('Batch #43 Update & Batch #44 — Picker Fix, Mode A Single-Map Default Win, and Decider Knife', () => {
  it('never falls back to DECIDER for BAN/PICK rows even with neutral placeholder teams or mismatched room IDs', () => {
    const placeholderBan: VetoStep = {
      id: 'step-1',
      mapName: 'de_mirage',
      action: 'BAN',
      teamId: 'team-a',
      status: 'UPCOMING',
    };
    const placeholderPickB: VetoStep = {
      id: 'step-2',
      mapName: 'de_inferno',
      action: 'PICK',
      teamId: 'team-b',
      teamSlot: 'teamB',
      status: 'LIVE',
      sidePick: 'CT',
      sidePickTeamId: 'team-a',
      sidePickSlot: 'teamA',
    };
    const deciderStep: VetoStep = {
      id: 'step-7',
      mapName: 'de_nuke',
      action: 'DECIDER',
      teamId: null,
      status: 'UPCOMING',
    };

    // MatchConfig has empty teamAId/teamBId (neutral TMA/TMB placeholders)
    assert.equal(
      resolveVetoStepPickerSlot(placeholderBan, {
        teamAId: '',
        teamBId: '',
        roomTeamAId: 'team-a',
        roomTeamBId: 'team-b',
      }),
      'TEAM_A',
    );
    assert.equal(
      resolveVetoStepPickerSlot(placeholderPickB, {
        teamAId: '',
        teamBId: '',
      }),
      'TEAM_B',
    );
    assert.equal(
      resolveVetoStepSidePickerSlot(placeholderPickB, {
        teamAId: '',
        teamBId: '',
      }),
      'TEAM_A',
    );
    assert.equal(
      resolveVetoStepPickerSlot(deciderStep, {
        teamAId: 'team-navi',
        teamBId: 'team-faze',
      }),
      'DECIDER',
    );
  });

  it('converts Web Veto steps into HUD VetoSteps with accurate teamId and teamSlot mapping', () => {
    const room = runBo3ToDecider(true);
    const hudSteps = convertWebVetoRoomToStageXVetoSteps(room, {
      teamAId: TEAM_A.id,
      teamBId: TEAM_B.id,
    });

    assert.equal(hudSteps.length, 7);
    assert.equal(hudSteps[0].action, 'BAN');
    assert.equal(hudSteps[0].teamId, TEAM_A.id);
    assert.equal(hudSteps[0].teamSlot, 'teamA');
    assert.equal(hudSteps[1].action, 'BAN');
    assert.equal(hudSteps[1].teamId, TEAM_B.id);
    assert.equal(hudSteps[1].teamSlot, 'teamB');
    assert.equal(hudSteps[2].action, 'PICK');
    assert.equal(hudSteps[2].teamId, TEAM_A.id);
    assert.equal(hudSteps[2].sidePick, 'CT');
    assert.equal(hudSteps[2].sidePickTeamId, TEAM_B.id);
    assert.equal(hudSteps[2].sidePickSlot, 'teamB');
    assert.equal(hudSteps[6].action, 'DECIDER');
    assert.equal(hudSteps[6].teamId, null);
    assert.equal(hudSteps[6].sidePick, 'KNIFE');
    assert.equal(hudSteps[6].sidePickTeamId, null);
  });

  it('rejects KNIFE side pick on regular PICK maps, accepts KNIFE on DECIDER, and auto-locks KNIFE when deciderUsesKnife is enabled', () => {
    // 1) Reject KNIFE on regular PICK
    const { room: init } = createWebVetoRoom({
      teamA: TEAM_A,
      teamB: TEAM_B,
      seriesFormat: 'BO3',
      nowMs: 1000,
    });
    let r = applyWebVetoAction(init, { type: 'START_COIN_TOSS' }, 'TEAM_A', 1000, () => 0.1).room;
    r = applyWebVetoAction(r, { type: 'DECIDE_VETO_ORDER', orderChoice: 'BAN_FIRST' }, 'TEAM_A', 4000).room;
    r = applyWebVetoAction(r, { type: 'SELECT_MAP', mapName: 'de_ancient' }, 'TEAM_A', 4100).room;
    r = applyWebVetoAction(r, { type: 'SELECT_MAP', mapName: 'de_anubis' }, 'TEAM_B', 4200).room;
    r = applyWebVetoAction(r, { type: 'SELECT_MAP', mapName: 'de_dust2' }, 'TEAM_A', 4300).room;
    const badKnife = applyWebVetoAction(r, { type: 'SELECT_SIDE', side: 'KNIFE' }, 'TEAM_B', 4400);
    assert.equal(badKnife.ok, false);
    assert.match(badKnife.error ?? '', /CT or T/i);

    // 2) Manual KNIFE selection on DECIDER when deciderUsesKnife is false
    const deciderWaiting = runBo3ToDecider(false);
    assert.equal(deciderWaiting.phase, 'VETO_LIVE');
    assert.equal(deciderWaiting.pendingSidePick?.action, 'DECIDER');

    const knifeSelected = applyWebVetoAction(
      deciderWaiting,
      { type: 'SELECT_SIDE', side: 'KNIFE' },
      'TEAM_B',
      4900,
    );
    assert.equal(knifeSelected.ok, true);
    assert.equal(knifeSelected.room.phase, 'COMPLETED');
    assert.equal(knifeSelected.room.pendingSidePick, null);
    assert.equal(knifeSelected.room.steps[6].sidePick, 'KNIFE');
    assert.equal(knifeSelected.room.steps[6].sidePickTeamId, null);

    // 3) Auto-KNIFE on DECIDER when deciderUsesKnife is true
    const autoKnifeRoom = runBo3ToDecider(true);
    assert.equal(autoKnifeRoom.phase, 'COMPLETED');
    assert.equal(autoKnifeRoom.pendingSidePick, null);
    assert.equal(autoKnifeRoom.steps[6].action, 'DECIDER');
    assert.equal(autoKnifeRoom.steps[6].sidePick, 'KNIFE');

    // Preset builder also respects deciderUsesKnife
    const preset = buildDefaultVetoPreset('BO3', TEAM_A.id, TEAM_B.id, undefined, true);
    const decider = preset.find((s) => s.action === 'DECIDER');
    assert.equal(decider?.sidePick, 'KNIFE');
    assert.equal(normalizeVetoSidePick('KNIFE', true), 'KNIFE');
    assert.equal(normalizeVetoSidePick('KNIFE', false), null);
  });

  it('awards +1 series win for Mode A single-map default win, advances LIVE to Map 2, and reverses cleanly when swapped or cleared', () => {
    const preset = buildDefaultVetoPreset('BO3', TEAM_A.id, TEAM_B.id).map((step, idx) =>
      idx === 2 ? { ...step, status: 'LIVE' as const } : step,
    );
    const baseConfig: MatchConfig = {
      ...DEFAULT_MATCH_CONFIG,
      teamAId: TEAM_A.id,
      teamBId: TEAM_B.id,
      seriesFormat: 'BO3',
      teamASeriesScore: 0,
      teamBSeriesScore: 0,
      vetoSteps: preset,
      currentMapName: preset[2].mapName,
    };

    const map1Step = preset[2]; // PICK (initially LIVE)
    const map2Step = preset[3]; // PICK (initially UPCOMING)
    assert.equal(map1Step.status, 'LIVE');

    // Award Map 1 to Team A by Default Win
    const afterMap1A = applyVetoStepDefaultWin(baseConfig, map1Step.id, 'teamA', 'FORFEIT');
    assert.equal(afterMap1A.teamASeriesScore, 1);
    assert.equal(afterMap1A.teamBSeriesScore, 0);
    assert.equal(afterMap1A.forfeitWinner, null); // Series continues!
    assert.equal(afterMap1A.vetoSteps[2].defaultWinner, 'teamA');
    assert.equal(afterMap1A.vetoSteps[2].defaultWinLabel, 'FORFEIT');
    assert.equal(afterMap1A.vetoSteps[2].status, 'COMPLETED');
    assert.equal(afterMap1A.vetoSteps[3].status, 'LIVE');
    assert.equal(afterMap1A.currentMapName, map2Step.mapName);

    // Swap Map 1 Default Win to Team B
    const afterMap1B = applyVetoStepDefaultWin(afterMap1A, map1Step.id, 'teamB', 'MAP ADVANTAGE');
    assert.equal(afterMap1B.teamASeriesScore, 0);
    assert.equal(afterMap1B.teamBSeriesScore, 1);
    assert.equal(afterMap1B.vetoSteps[2].defaultWinner, 'teamB');
    assert.equal(afterMap1B.vetoSteps[2].defaultWinLabel, 'MAP ADVANTAGE');

    // Clear Map 1 Default Win back to None
    const afterClear = applyVetoStepDefaultWin(afterMap1B, map1Step.id, null);
    assert.equal(afterClear.teamASeriesScore, 0);
    assert.equal(afterClear.teamBSeriesScore, 0);
    assert.equal(afterClear.vetoSteps[2].defaultWinner, null);
    assert.equal(afterClear.vetoSteps[2].defaultWinLabel, null);
    assert.equal(normalizeMapDefaultWinLabel('  '), 'WIN BY DEFAULT');
  });

  it('enforces operator-only SET_MAP_DEFAULT_WIN on Web Veto rooms and skips defaulted maps when resolving active map', () => {
    const completedRoom = runBo3ToDecider(true);
    const map1 = completedRoom.steps[2];
    const map2 = completedRoom.steps[3];

    // Captain cannot declare default win
    const captainAttempt = applyWebVetoAction(
      completedRoom,
      {
        type: 'SET_MAP_DEFAULT_WIN',
        stepId: map1.id,
        mapName: map1.mapName,
        defaultWinner: 'teamA',
        defaultWinLabel: 'WIN BY DEFAULT',
      },
      'TEAM_A',
      5000,
    );
    assert.equal(captainAttempt.ok, false);

    // Operator succeeds
    const opResult = applyWebVetoAction(
      completedRoom,
      {
        type: 'SET_MAP_DEFAULT_WIN',
        stepId: map1.id,
        mapName: map1.mapName,
        defaultWinner: 'teamA',
        defaultWinLabel: 'MAP ADVANTAGE',
      },
      'OPERATOR',
      5100,
    );
    assert.equal(opResult.ok, true);
    assert.equal(opResult.room.steps[2].defaultWinner, 'teamA');
    assert.equal(opResult.room.steps[2].defaultWinLabel, 'MAP ADVANTAGE');
    assert.equal(opResult.room.steps[2].status, 'COMPLETED');
    assert.equal(opResult.room.steps[3].status, 'LIVE');
    assert.equal(resolveFirstPlayableMapFromRoom(opResult.room), map2.mapName);
  });

  it('persists KNIFE decider side, accurate team pickers, and per-map default win metadata into match_history.json', () => {
    const room = runBo3ToDecider(true);
    const opResult = applyWebVetoAction(
      room,
      {
        type: 'SET_MAP_DEFAULT_WIN',
        stepId: room.steps[2].id,
        mapName: room.steps[2].mapName,
        defaultWinner: 'teamA',
        defaultWinLabel: 'FORFEIT',
      },
      'OPERATOR',
      5200,
    );
    const hudSteps = convertWebVetoRoomToStageXVetoSteps(opResult.room, {
      teamAId: TEAM_A.id,
      teamBId: TEAM_B.id,
    });

    const matchConfig: MatchConfig = {
      ...DEFAULT_MATCH_CONFIG,
      teamAId: TEAM_A.id,
      teamBId: TEAM_B.id,
      seriesFormat: 'BO3',
      teamASeriesScore: 1,
      teamBSeriesScore: 0,
      vetoSteps: hudSteps,
      deciderUsesKnife: true,
    };

    const db = syncSeriesAndVetoToMatchHistory(createEmptyMatchHistoryDatabase(), {
      activeFixtureId: 'fix-batch44',
      matchConfig,
      teams: [TEAM_A, TEAM_B],
      fixtures: [],
    });

    const seriesRecord = Object.values(db.series)[0];
    assert.ok(seriesRecord);
    assert.equal(seriesRecord.fixtureId, 'fix-batch44');
    assert.ok(seriesRecord.vetoActions);
    assert.equal(seriesRecord.vetoActions[0].banned_by, TEAM_A.id);
    assert.equal(seriesRecord.vetoActions[1].banned_by, TEAM_B.id);
    assert.equal(seriesRecord.vetoActions[2].picked_by, TEAM_A.id);
    assert.equal(seriesRecord.vetoActions[2].defaultWinner, 'teamA');
    assert.equal(seriesRecord.vetoActions[2].defaultWinLabel, 'FORFEIT');
    assert.equal(seriesRecord.vetoActions[6].action, 'DECIDER');
    assert.equal(seriesRecord.vetoActions[6].chosen_side, 'KNIFE');
    assert.equal(seriesRecord.vetoActions[6].side_picked_by, null);
  });
});
