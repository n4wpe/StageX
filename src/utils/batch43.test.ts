import test from 'node:test';
import assert from 'node:assert/strict';
import type { TeamMetadata } from '../types/stagex';
import {
  ANNOUNCEMENT_PRESETS,
  DEFAULT_ANNOUNCEMENT_CONFIG,
  DEFAULT_FORFEIT_LABEL,
  DEFAULT_MATCH_CONFIG,
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  sanitizeAnnouncementConfig,
} from './defaultData';
import {
  isTwoZoneEslScene,
  resolveForfeitSeriesScores,
  sanitizeBroadcastScene,
} from './stagexLogic';
import { isPreMatchDeskScene } from './phaseAudioAutomation';
import {
  applyWebVetoAction,
  createWebVetoRoom,
  getCurrentVetoTurn,
} from './webVetoEngine';
import {
  createEmptyMatchHistoryDatabase,
  syncSeriesAndVetoToMatchHistory,
} from './matchHistoryTracker';

const TEAM_A: TeamMetadata = {
  id: 'team-a',
  name: 'MOUZ',
  shortName: 'MOUZ',
  logoUrl: '',
  logoColorMode: 'ORIGINAL',
  primaryColor: '#E11D48',
  country: 'EU',
};

const TEAM_B: TeamMetadata = {
  id: 'team-b',
  name: 'BIG',
  shortName: 'BIG',
  logoUrl: '',
  logoColorMode: 'ORIGINAL',
  primaryColor: '#0EA5E9',
  country: 'DE',
};

test('ANNOUNCEMENT scene is valid, uses ESL two-zone vertical railings, and is desk-eligible', () => {
  assert.equal(sanitizeBroadcastScene('ANNOUNCEMENT'), 'ANNOUNCEMENT');
  assert.equal(isTwoZoneEslScene('ANNOUNCEMENT'), true);
  assert.equal(isPreMatchDeskScene('ANNOUNCEMENT'), true);
});

test('sanitizeAnnouncementConfig normalizes defaults, bounds, and presets', () => {
  assert.equal(ANNOUNCEMENT_PRESETS.length, 5);
  const fallback = sanitizeAnnouncementConfig(undefined);
  assert.equal(fallback.tag, DEFAULT_ANNOUNCEMENT_CONFIG.tag);
  assert.equal(fallback.headline, DEFAULT_ANNOUNCEMENT_CONFIG.headline);

  const custom = sanitizeAnnouncementConfig({
    tag: '  admin ruling  ',
    headline: 'Match Awarded by Walkover',
    body: 'Team A advances to playoffs.',
    footerNote: 'STREAM CONTINUES SHORTLY',
    showMatchupStrip: true,
    matchupTimeLabel: '20:00 CET',
  });
  assert.equal(custom.tag, 'ADMIN RULING');
  assert.equal(custom.showMatchupStrip, true);
  assert.equal(custom.matchupTimeLabel, '20:00 CET');
});

test('resolveForfeitSeriesScores computes exact BO1 / BO2 / BO3 / BO5 scores', () => {
  assert.deepEqual(resolveForfeitSeriesScores('BO1', 'teamA'), {
    teamASeriesScore: 1,
    teamBSeriesScore: 0,
  });
  assert.deepEqual(resolveForfeitSeriesScores('BO3', 'teamB'), {
    teamASeriesScore: 0,
    teamBSeriesScore: 2,
  });
  assert.deepEqual(resolveForfeitSeriesScores('BO5', 'teamA'), {
    teamASeriesScore: 3,
    teamBSeriesScore: 0,
  });
  assert.equal(resolveForfeitSeriesScores('BO3', null), null);
  assert.equal(normalizeForfeitWinner('teamA'), 'teamA');
  assert.equal(normalizeForfeitWinner('invalid'), null);
  assert.equal(normalizeForfeitLabel('  forfeit '), 'FORFEIT');
  assert.equal(normalizeForfeitLabel(''), DEFAULT_FORFEIT_LABEL);
});

test('Web Veto SET_FORFEIT is operator-only and immediately locks captain actions', () => {
  const { room } = createWebVetoRoom({
    roomId: 'ROOM43',
    tournamentName: 'TACAM CUP',
    seriesFormat: 'BO3',
    teamA: TEAM_A,
    teamB: TEAM_B,
    mapPool: [
      'de_ancient',
      'de_anubis',
      'de_dust2',
      'de_inferno',
      'de_mirage',
      'de_nuke',
      'de_train',
    ],
  });

  // Captain cannot declare forfeit
  const captainAttempt = applyWebVetoAction(
    room,
    { type: 'SET_FORFEIT', forfeitWinner: 'teamA', forfeitLabel: 'FORFEIT' },
    'TEAM_A',
    1000,
  );
  assert.equal(captainAttempt.ok, false);

  // Operator declares Team A Win by Default
  const operatorSet = applyWebVetoAction(
    room,
    { type: 'SET_FORFEIT', forfeitWinner: 'teamA', forfeitLabel: 'WALKOVER (W/O)' },
    'OPERATOR',
    2000,
  );
  assert.equal(operatorSet.ok, true);
  assert.equal(operatorSet.room.forfeitWinner, 'teamA');
  assert.equal(operatorSet.room.forfeitLabel, 'WALKOVER (W/O)');
  assert.equal(operatorSet.room.phase, 'COMPLETED');
  assert.equal(getCurrentVetoTurn(operatorSet.room, 2000).kind, 'COMPLETED');

  // Captains are blocked from starting coin toss while forfeit is active
  const blockedCoinToss = applyWebVetoAction(
    operatorSet.room,
    { type: 'START_COIN_TOSS' },
    'TEAM_B',
    3000,
  );
  assert.equal(blockedCoinToss.ok, false);

  // Operator clears forfeit
  const operatorClear = applyWebVetoAction(
    operatorSet.room,
    { type: 'SET_FORFEIT', forfeitWinner: null },
    'OPERATOR',
    4000,
  );
  assert.equal(operatorClear.ok, true);
  assert.equal(operatorClear.room.forfeitWinner, null);
  assert.equal(operatorClear.room.phase, 'COIN_TOSS');
});

test('match_history sync persists forfeitWinner, forfeitLabel, and winning series scores', () => {
  const baseDb = createEmptyMatchHistoryDatabase();
  const synced = syncSeriesAndVetoToMatchHistory(baseDb, {
    activeFixtureId: 'fix-43',
    matchConfig: {
      ...DEFAULT_MATCH_CONFIG,
      teamAId: 'team-a',
      teamBId: 'team-b',
      seriesFormat: 'BO3',
      teamASeriesScore: 0,
      teamBSeriesScore: 2,
      forfeitWinner: 'teamB',
      forfeitLabel: 'FORFEIT',
    },
    teams: [TEAM_A, TEAM_B],
    fixtures: [],
  });

  const records = Object.values(synced.series);
  assert.equal(records.length, 1);
  const record = records[0];
  assert.equal(record.forfeitWinner, 'teamB');
  assert.equal(record.forfeitLabel, 'FORFEIT');
  assert.equal(record.winnerTeamId, 'team-b');
  assert.equal(record.isCompleted, true);
  assert.equal(record.scoreB, 2);
});
