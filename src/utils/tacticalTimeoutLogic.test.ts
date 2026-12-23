import test from 'node:test';
import assert from 'node:assert/strict';
import type { TeamMetadata, VetoStep } from '../types/stagex';
import {
  advanceTimeoutCarouselTick,
  applyTimeoutCommand,
  computeCs2LossBonus,
  computeDualTeamTimeoutEconomy,
  computeHalfByHalfRecord,
  computeTeamTimeoutEconomy,
  computeTimeoutsCalledSummary,
  computeTimeoutRemainingSec,
  computeWinStreaksFromRoundHistory,
  createInitialTacticalTimeoutState,
  formatRoundWinOutcomeString,
  parseGsiRoundWinOutcome,
  parseRoundHistory,
  resolveDualTeamWinStreaks,
  stepTimeoutFromGsi,
  summarizeSeriesVetoStatus,
  TIMEOUT_CAROUSEL_INTERVAL_MS,
} from './tacticalTimeoutLogic';

const SAMPLE_TEAMS: TeamMetadata[] = [
  {
    id: 'team-alpha',
    name: 'Team Alpha',
    shortName: 'ALP',
    displayShortName: 'ALP',
    logoUrl: '',
    primaryColor: '#FFB800',
    country: 'EU',
  },
  {
    id: 'team-bravo',
    name: 'Team Bravo',
    shortName: 'BRV',
    displayShortName: 'BRV',
    logoUrl: '',
    primaryColor: '#FACC15',
    country: 'EU',
  },
];

test('computeCs2LossBonus calculates $1400..$3400 tiers across 0..4+ consecutive losses', () => {
  assert.deepEqual(computeCs2LossBonus(0), {
    consecutiveLosses: 0,
    amount: 1400,
    tier: 1,
    maxTier: 5,
  });
  assert.deepEqual(computeCs2LossBonus(1), {
    consecutiveLosses: 1,
    amount: 1900,
    tier: 2,
    maxTier: 5,
  });
  assert.deepEqual(computeCs2LossBonus(2), {
    consecutiveLosses: 2,
    amount: 2400,
    tier: 3,
    maxTier: 5,
  });
  assert.deepEqual(computeCs2LossBonus(3), {
    consecutiveLosses: 3,
    amount: 2900,
    tier: 4,
    maxTier: 5,
  });
  assert.deepEqual(computeCs2LossBonus(7), {
    consecutiveLosses: 4,
    amount: 3400,
    tier: 5,
    maxTier: 5,
  });
});

test('computeTeamTimeoutEconomy aggregates team bank, equipment value, and minimum next-round money', () => {
  const econ = computeTeamTimeoutEconomy(
    [
      { money: 1200, equipValue: 5200, isAlive: true },
      { money: 850, equipValue: 4100, isAlive: true },
      { money: 2100, equipValue: 3900, isAlive: true },
      { money: 400, equipValue: 4800, isAlive: false }, // Dead player keeps bank cash, active equipment = 0
      {
        money: 1450,
        isAlive: true,
        armor: 100,
        helmet: true,
        hasDefuseKit: true,
        weapons: ['weapon_m4a1_silencer', 'weapon_usp_silencer'],
        utility: ['smoke', 'flash'],
      }, // Fallback estimation: 1000 + 400 + 2900 + 200 + 300 + 200 = 5000
    ],
    2, // $2400 loss bonus
  );
  assert.equal(econ.teamBank, 6000);
  assert.equal(econ.equipmentValue, 5200 + 4100 + 3900 + 0 + 5000);
  assert.equal(econ.lossBonus, 2400);
  assert.equal(econ.lossBonusTier, 3);
  assert.equal(econ.minNextRoundMoney, 6000 + 5 * 2400);
});

test('computeDualTeamTimeoutEconomy compares both teams side by side and respects CT/T side mapping', () => {
  const dualFirstHalf = computeDualTeamTimeoutEconomy({
    teamAPlayers: [
      { money: 4000, equipValue: 5200, isAlive: true },
      { money: 3250, equipValue: 4900, isAlive: true },
      { money: 2500, equipValue: 4700, isAlive: true },
      { money: 2500, equipValue: 4500, isAlive: true },
      { money: 2000, equipValue: 4300, isAlive: true },
    ],
    teamBPlayers: [
      { money: 1800, equipValue: 3900, isAlive: true },
      { money: 1200, equipValue: 3700, isAlive: true },
      { money: 1400, equipValue: 4100, isAlive: true },
      { money: 1100, equipValue: 0, isAlive: false },
      { money: 1300, equipValue: 3800, isAlive: true },
    ],
    teamASide: 'CT',
    ctConsecutiveRoundLosses: 1, // $1,900 (tier 2)
    tConsecutiveRoundLosses: 3, // $2,900 (tier 4)
  });

  assert.equal(dualFirstHalf.teamA.teamBank, 14250);
  assert.equal(dualFirstHalf.teamA.equipmentValue, 23600);
  assert.equal(dualFirstHalf.teamA.lossBonus, 1900);
  assert.equal(dualFirstHalf.teamA.lossBonusTier, 2);

  assert.equal(dualFirstHalf.teamB.teamBank, 6800);
  assert.equal(dualFirstHalf.teamB.equipmentValue, 15500);
  assert.equal(dualFirstHalf.teamB.lossBonus, 2900);
  assert.equal(dualFirstHalf.teamB.lossBonusTier, 4);

  // Side-swapped (Team A is T, Team B is CT)
  const dualSecondHalf = computeDualTeamTimeoutEconomy({
    teamAPlayers: [{ money: 5000, equipValue: 4700, isAlive: true }],
    teamBPlayers: [{ money: 2400, equipValue: 5100, isAlive: true }],
    teamASide: 'T',
    ctConsecutiveRoundLosses: 4, // $3,400 (tier 5) -> Team B
    tConsecutiveRoundLosses: 0, // $1,400 (tier 1) -> Team A
  });

  assert.equal(dualSecondHalf.teamA.lossBonus, 1400);
  assert.equal(dualSecondHalf.teamA.lossBonusTier, 1);
  assert.equal(dualSecondHalf.teamB.lossBonus, 3400);
  assert.equal(dualSecondHalf.teamB.lossBonusTier, 5);
});

test('computeHalfByHalfRecord splits 1st half, 2nd half, and overtime accurately', () => {
  const firstHalf = computeHalfByHalfRecord({
    teamAScore: 7,
    teamBScore: 5,
    halftimeFormat: 'CS2_MR12',
  });
  assert.equal(firstHalf.h1A, 7);
  assert.equal(firstHalf.h1B, 5);
  assert.equal(firstHalf.hasSecondHalf, false);
  assert.equal(firstHalf.currentHalfLabel, '1ST HALF');

  const secondHalf = computeHalfByHalfRecord({
    teamAScore: 11,
    teamBScore: 8,
    teamAFirstHalfScore: 7,
    teamBFirstHalfScore: 5,
    halftimeFormat: 'CS2_MR12',
  });
  assert.equal(secondHalf.h1A, 7);
  assert.equal(secondHalf.h1B, 5);
  assert.equal(secondHalf.h2A, 4);
  assert.equal(secondHalf.h2B, 3);
  assert.equal(secondHalf.hasSecondHalf, true);
  assert.equal(secondHalf.hasOt, false);
  assert.equal(secondHalf.currentHalfLabel, '2ND HALF');

  const overtime = computeHalfByHalfRecord({
    teamAScore: 15,
    teamBScore: 13,
    teamAFirstHalfScore: 8,
    teamBFirstHalfScore: 4,
    halftimeFormat: 'CS2_MR12',
  });
  assert.equal(overtime.h1A, 8);
  assert.equal(overtime.h1B, 4);
  assert.equal(overtime.h2A, 4);
  assert.equal(overtime.h2B, 8);
  assert.equal(overtime.otA, 3);
  assert.equal(overtime.otB, 1);
  assert.equal(overtime.hasOt, true);
  assert.equal(overtime.currentHalfLabel, 'OVERTIME');
});

test('summarizeSeriesVetoStatus filters bans and formats PICK / DECIDER badges', () => {
  const vetoSteps: VetoStep[] = [
    { id: 'v1', mapName: 'de_vertigo', action: 'BAN', teamId: 'team-alpha', status: 'UPCOMING' },
    { id: 'v2', mapName: 'de_mirage', action: 'PICK', teamId: 'team-alpha', status: 'COMPLETED', scoreA: 13, scoreB: 9 },
    { id: 'v3', mapName: 'de_inferno', action: 'PICK', teamId: 'team-bravo', status: 'LIVE' },
    { id: 'v4', mapName: 'de_nuke', action: 'DECIDER', teamId: null, status: 'UPCOMING' },
  ];

  const summary = summarizeSeriesVetoStatus(vetoSteps, 'de_inferno', SAMPLE_TEAMS, 'BO3');
  assert.equal(summary.maps.length, 3);
  assert.equal(summary.maps[0].displayName, 'MIRAGE');
  assert.equal(summary.maps[0].pickerTag, 'ALP PICK');
  assert.equal(summary.maps[1].displayName, 'INFERNO');
  assert.equal(summary.maps[1].pickerTag, 'BRV PICK');
  assert.equal(summary.maps[1].isCurrent, true);
  assert.equal(summary.maps[2].pickerTag, 'DECIDER');
  assert.equal(summary.activeMap?.id, 'v3');
});

test('Tactical Timeout state handles GSI timeout_ct/timeout_t, manual Director triggers, and 4.5s carousel sync', () => {
  const initial = createInitialTacticalTimeoutState();
  const names = { ctTeamName: 'Team Alpha', tTeamName: 'Team Bravo' };

  // Start CT Timeout via Director at t = 10_000ms
  let state = applyTimeoutCommand(
    initial,
    { type: 'START', side: 'CT', durationSec: 30 },
    names,
    10_000,
  );
  assert.equal(state.isActive, true);
  assert.equal(state.callingSide, 'CT');
  assert.equal(state.callingTeamName, 'Team Alpha');
  assert.equal(state.ctTimeoutsRemaining, 3);
  assert.equal(state.tTimeoutsRemaining, 4);
  assert.equal(state.carouselSlideIndex, 0);
  assert.equal(computeTimeoutRemainingSec(state, 15_000), 25);

  // Advance carousel strictly between Slide 0 and Slide 1 every 4.5s
  const tick1 = advanceTimeoutCarouselTick(state, 10_000 + TIMEOUT_CAROUSEL_INTERVAL_MS);
  assert.equal(tick1.changed, true);
  assert.equal(tick1.state.carouselSlideIndex, 1);

  const tick2 = advanceTimeoutCarouselTick(
    tick1.state,
    10_000 + TIMEOUT_CAROUSEL_INTERVAL_MS * 2,
  );
  assert.equal(tick2.changed, true);
  assert.equal(tick2.state.carouselSlideIndex, 0);

  const tick3 = advanceTimeoutCarouselTick(
    tick2.state,
    10_000 + TIMEOUT_CAROUSEL_INTERVAL_MS * 3,
  );
  assert.equal(tick3.changed, true);
  assert.equal(tick3.state.carouselSlideIndex, 1);

  // Explicit SET_SLIDE with slideIndex 2 wraps cleanly into {0, 1}
  const wrappedSlide = applyTimeoutCommand(
    tick3.state,
    { type: 'SET_SLIDE', slideIndex: 2 },
    names,
    10_000 + TIMEOUT_CAROUSEL_INTERVAL_MS * 3 + 500,
  );
  assert.equal(wrappedSlide.carouselSlideIndex, 0);

  // Auto-expire at t = 40_000ms
  const expired = advanceTimeoutCarouselTick(wrappedSlide, 40_500);
  assert.equal(expired.changed, true);
  assert.equal(expired.state.isActive, false);

  // GSI timeout_t activation and exit
  const gsiStart = stepTimeoutFromGsi(expired.state, {
    phaseCountdownType: 'timeout_t',
    phaseEndsInSec: 28,
    ctTimeoutsRemaining: 3,
    tTimeoutsRemaining: 2,
    ctTeamName: 'Team Alpha',
    tTeamName: 'Team Bravo',
    nowMs: 50_000,
  });
  assert.equal(gsiStart.changed, true);
  assert.equal(gsiStart.state.isActive, true);
  assert.equal(gsiStart.state.callingSide, 'T');
  assert.equal(gsiStart.state.tTimeoutsRemaining, 2);
  assert.equal(gsiStart.state.source, 'GSI');

  const gsiEnd = stepTimeoutFromGsi(gsiStart.state, {
    phaseCountdownType: 'freezetime',
    phaseEndsInSec: 15,
    ctTimeoutsRemaining: 3,
    tTimeoutsRemaining: 2,
    ctTeamName: 'Team Alpha',
    tTeamName: 'Team Bravo',
    nowMs: 60_000,
  });
  assert.equal(gsiEnd.changed, true);
  assert.equal(gsiEnd.state.isActive, false);

  // Manual ADMIN_PAUSE command does not consume timeouts or auto-expire
  const adminPause = applyTimeoutCommand(
    gsiEnd.state,
    { type: 'START', side: 'ADMIN_PAUSE', durationSec: 0 },
    names,
    70_000,
  );
  assert.equal(adminPause.isActive, true);
  assert.equal(adminPause.callingSide, 'ADMIN_PAUSE');
  assert.equal(adminPause.callingTeamName, 'ADMIN PAUSE');
  assert.equal(adminPause.endsAtMs, null);
  assert.equal(adminPause.ctTimeoutsRemaining, 3);
  assert.equal(adminPause.tTimeoutsRemaining, 2);

  const adminTick = advanceTimeoutCarouselTick(adminPause, 120_000);
  assert.equal(adminTick.changed, false);
  assert.equal(adminTick.state.isActive, true);

  // GSI admin_pause activation
  const gsiAdminPause = stepTimeoutFromGsi(gsiEnd.state, {
    phaseCountdownType: 'admin_pause',
    phaseEndsInSec: 0,
    ctTimeoutsRemaining: 3,
    tTimeoutsRemaining: 2,
    ctTeamName: 'Team Alpha',
    tTeamName: 'Team Bravo',
    nowMs: 130_000,
  });
  assert.equal(gsiAdminPause.changed, true);
  assert.equal(gsiAdminPause.state.callingSide, 'ADMIN_PAUSE');
  assert.equal(gsiAdminPause.state.callingTeamName, 'ADMIN PAUSE');
  assert.equal(gsiAdminPause.state.endsAtMs, null);
});

test('parseRoundHistory parses CS2 GSI map.round_wins chronologically with exact win-condition types', () => {
  assert.deepEqual(parseGsiRoundWinOutcome('ct_win_elimination'), {
    winnerSide: 'CT',
    reason: 'ELIMINATION',
  });
  assert.deepEqual(parseGsiRoundWinOutcome('ct_win_defuse'), {
    winnerSide: 'CT',
    reason: 'DEFUSE',
  });
  assert.deepEqual(parseGsiRoundWinOutcome('ct_win_time'), {
    winnerSide: 'CT',
    reason: 'TIME',
  });
  assert.deepEqual(parseGsiRoundWinOutcome('t_win_bomb'), {
    winnerSide: 'T',
    reason: 'BOMB',
  });
  assert.deepEqual(parseGsiRoundWinOutcome('t_win_elimination'), {
    winnerSide: 'T',
    reason: 'ELIMINATION',
  });

  assert.equal(formatRoundWinOutcomeString('CT', undefined, 'defused'), 'ct_win_defuse');
  assert.equal(formatRoundWinOutcomeString('T', undefined, 'exploded'), 't_win_bomb');
  assert.equal(formatRoundWinOutcomeString('CT', 'time', null), 'ct_win_time');

  const history = parseRoundHistory({
    '10': 'ct_win_time',
    '1': 't_win_bomb',
    '2': 'ct_win_defuse',
    '3': 't_win_elimination',
  });
  assert.deepEqual(history, [
    { round: 1, winnerSide: 'T', reason: 'BOMB' },
    { round: 2, winnerSide: 'CT', reason: 'DEFUSE' },
    { round: 3, winnerSide: 'T', reason: 'ELIMINATION' },
    { round: 10, winnerSide: 'CT', reason: 'TIME' },
  ]);
});

test('computeWinStreaksFromRoundHistory and resolveDualTeamWinStreaks detect 5+ ON FIRE streaks including across halftime', () => {
  const firstHalfHotStreak = parseRoundHistory({
    '1': 't_win_bomb',
    '2': 't_win_elimination',
    '3': 'ct_win_defuse',
    '4': 'ct_win_elimination',
    '5': 'ct_win_time',
    '6': 'ct_win_defuse',
    '7': 'ct_win_elimination',
  });

  // 5 consecutive CT wins in H1 where Team A is CT
  const h1Resolved = resolveDualTeamWinStreaks({
    teamAWinStreak: 0,
    teamBWinStreak: 0,
    roundHistory: firstHalfHotStreak,
    teamASide: 'CT',
    halftimeFormat: 'CS2_MR12',
  });
  assert.deepEqual(h1Resolved, {
    teamAWinStreak: 5,
    teamBWinStreak: 0,
    teamAOnFire: true,
    teamBOnFire: false,
  });

  // Cross-halftime MR12 streak: Team A was CT in H1 (won R10, R11, R12) then swapped to T in H2 (won R13, R14) => 5W ON FIRE!
  const crossHalfHistory = parseRoundHistory({
    '9': 't_win_bomb',
    '10': 'ct_win_elimination',
    '11': 'ct_win_defuse',
    '12': 'ct_win_time',
    '13': 't_win_elimination',
    '14': 't_win_bomb',
  });
  const crossHalfStreaks = computeWinStreaksFromRoundHistory(
    crossHalfHistory,
    'T', // Team A is now on T in H2
    'CS2_MR12',
  );
  assert.deepEqual(crossHalfStreaks, {
    teamAWinStreak: 5,
    teamBWinStreak: 0,
  });

  // Explicit Director override takes priority
  const directorOverride = resolveDualTeamWinStreaks({
    teamAWinStreak: 0,
    teamBWinStreak: 6,
    roundHistory: firstHalfHotStreak,
    teamASide: 'CT',
  });
  assert.deepEqual(directorOverride, {
    teamAWinStreak: 0,
    teamBWinStreak: 6,
    teamAOnFire: false,
    teamBOnFire: true,
  });
});

test('computeTimeoutsCalledSummary counts UP timeouts called (1/4 -> 4/4), clamps bounds, and handles inactive state', () => {
  // Active first timeout (remaining=4 before GSI decrement, or remaining=3 after decrement) -> always 1/4
  assert.deepEqual(computeTimeoutsCalledSummary(4, 4, true), {
    timeoutsCalled: 1,
    maxTimeouts: 4,
    remainingTimeouts: 4,
  });
  assert.deepEqual(computeTimeoutsCalledSummary(3, 4, true), {
    timeoutsCalled: 1,
    maxTimeouts: 4,
    remainingTimeouts: 3,
  });
  // 2nd, 3rd, and 4th timeouts
  assert.deepEqual(computeTimeoutsCalledSummary(2, 4, true), {
    timeoutsCalled: 2,
    maxTimeouts: 4,
    remainingTimeouts: 2,
  });
  assert.deepEqual(computeTimeoutsCalledSummary(1, 4, true), {
    timeoutsCalled: 3,
    maxTimeouts: 4,
    remainingTimeouts: 1,
  });
  assert.deepEqual(computeTimeoutsCalledSummary(0, 4, true), {
    timeoutsCalled: 4,
    maxTimeouts: 4,
    remainingTimeouts: 0,
  });

  // Out-of-bounds clamping
  assert.deepEqual(computeTimeoutsCalledSummary(-2, 4, true), {
    timeoutsCalled: 4,
    maxTimeouts: 4,
    remainingTimeouts: 0,
  });
  assert.deepEqual(computeTimeoutsCalledSummary(9, 4, true), {
    timeoutsCalled: 1,
    maxTimeouts: 4,
    remainingTimeouts: 4,
  });

  // Inactive state allows 0/4 when all 4 remain
  assert.deepEqual(computeTimeoutsCalledSummary(4, 4, false), {
    timeoutsCalled: 0,
    maxTimeouts: 4,
    remainingTimeouts: 4,
  });
  assert.deepEqual(computeTimeoutsCalledSummary(2, 4, false), {
    timeoutsCalled: 2,
    maxTimeouts: 4,
    remainingTimeouts: 2,
  });
});

test('proactively adjusts maxTimeouts circles from GSI warmup/OT rulesets and SET_COUNTS commands', () => {
  const initial = createInitialTacticalTimeoutState();
  const names = { ctTeamName: 'NAVI', tTeamName: 'Imperial' };

  // Warmup with 3 timeouts per team (e.g. CS2 Premier/MM) proactively calibrates maxTimeouts to 3
  const premierWarmup = stepTimeoutFromGsi(initial, {
    phaseCountdownType: 'warmup',
    roundPhase: 'freezetime',
    mapPhase: 'warmup',
    roundNumber: 0,
    ctTimeoutsRemaining: 3,
    tTimeoutsRemaining: 3,
    ...names,
    nowMs: 1_000,
  });
  assert.equal(premierWarmup.changed, true);
  assert.equal(premierWarmup.state.maxTimeouts, 3);
  assert.equal(premierWarmup.state.ctTimeoutsRemaining, 3);
  assert.equal(premierWarmup.state.tTimeoutsRemaining, 3);

  // First timeout drops remaining to 2 => 1/3 circles filled
  const ctTimeout = stepTimeoutFromGsi(premierWarmup.state, {
    phaseCountdownType: 'timeout_ct',
    roundPhase: 'freezetime',
    mapPhase: 'live',
    roundNumber: 5,
    ctTimeoutsRemaining: 2,
    tTimeoutsRemaining: 3,
    ...names,
    nowMs: 10_000,
  });
  assert.equal(ctTimeout.state.maxTimeouts, 3);
  assert.equal(computeTimeoutsCalledSummary(ctTimeout.state.ctTimeoutsRemaining, ctTimeout.state.maxTimeouts, true).timeoutsCalled, 1);

  // Overtime extra timeout raises remaining above current max => proactively expands maxTimeouts
  const otExpand = stepTimeoutFromGsi(ctTimeout.state, {
    phaseCountdownType: 'freezetime',
    roundPhase: 'freezetime',
    mapPhase: 'live',
    roundNumber: 25,
    ctTimeoutsRemaining: 5,
    tTimeoutsRemaining: 3,
    ...names,
    nowMs: 50_000,
  });
  assert.equal(otExpand.state.maxTimeouts, 5);
  assert.equal(otExpand.state.ctTimeoutsRemaining, 5);

  // Director SET_COUNTS can explicitly adjust total timeout circles
  const directorAdjusted = applyTimeoutCommand(
    otExpand.state,
    { type: 'SET_COUNTS', ctTimeoutsRemaining: 2, tTimeoutsRemaining: 4, maxTimeouts: 4 },
    names,
    60_000,
  );
  assert.equal(directorAdjusted.maxTimeouts, 4);
  assert.equal(directorAdjusted.ctTimeoutsRemaining, 2);
  assert.equal(directorAdjusted.tTimeoutsRemaining, 4);
});


