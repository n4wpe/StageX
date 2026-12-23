import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSeriesClinch,
  resolveContrastInkForHex,
  resolvePostGameWinnerScene,
  resolveSeriesWinnerViewModel,
} from './seriesWinnerLogic';
import { isTwoZoneEslScene, sanitizeBroadcastScene } from './stagexLogic';
import { resolveSceneMusicCategory } from './phaseAudioAutomation';
import type { HydratedTeamView, MatchConfig } from '../types/stagex';

function makeTeam(id: string, name: string, roundScore = 0): HydratedTeamView {
  return {
    meta: {
      id,
      name,
      shortName: name.slice(0, 4).toUpperCase(),
      logoUrl: '',
      logoColorMode: 'ORIGINAL',
      primaryColor: '#0086F8',
      country: 'US',
    },
    side: 'CT',
    roundScore,
    seriesScore: 0,
    players: [],
  };
}

function makeMatchConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    teamAId: 'team-a',
    teamBId: 'team-b',
    teamASide: 'CT',
    seriesFormat: 'BO3',
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
    currentMapName: 'de_mirage',
    vetoSteps: [],
    forfeitWinner: null,
    forfeitLabel: 'FORFEIT',
    ...overrides,
  };
}

test('SERIES_WINNER is registered as a valid two-zone ESL broadcast scene with WINNER_CELEBRATION audio', () => {
  assert.equal(sanitizeBroadcastScene('SERIES_WINNER'), 'SERIES_WINNER');
  assert.equal(sanitizeBroadcastScene('series_winner'), 'SERIES_WINNER');
  assert.equal(isTwoZoneEslScene('SERIES_WINNER'), true);
  assert.equal(resolveSceneMusicCategory('SERIES_WINNER'), 'WINNER_CELEBRATION');
});

test('evaluateSeriesClinch detects BO1, BO3, BO5 and forfeit series clinches accurately', () => {
  const bo3Mid = evaluateSeriesClinch(
    makeMatchConfig({ seriesFormat: 'BO3', teamASeriesScore: 1, teamBSeriesScore: 1 }),
  );
  assert.equal(bo3Mid.isClinched, false);
  assert.equal(bo3Mid.winnerSlot, null);

  const bo3ClinchA = evaluateSeriesClinch(
    makeMatchConfig({ seriesFormat: 'BO3', teamASeriesScore: 2, teamBSeriesScore: 1 }),
  );
  assert.equal(bo3ClinchA.isClinched, true);
  assert.equal(bo3ClinchA.winnerSlot, 'teamA');

  const bo5ClinchB = evaluateSeriesClinch(
    makeMatchConfig({ seriesFormat: 'BO5', teamASeriesScore: 2, teamBSeriesScore: 3 }),
  );
  assert.equal(bo5ClinchB.isClinched, true);
  assert.equal(bo5ClinchB.winnerSlot, 'teamB');

  const bo1ClinchA = evaluateSeriesClinch(
    makeMatchConfig({ seriesFormat: 'BO1', teamASeriesScore: 1, teamBSeriesScore: 0 }),
  );
  assert.equal(bo1ClinchA.isClinched, true);
  assert.equal(bo1ClinchA.winnerSlot, 'teamA');

  const forfeitB = evaluateSeriesClinch(
    makeMatchConfig({
      seriesFormat: 'BO3',
      teamASeriesScore: 0,
      teamBSeriesScore: 0,
      forfeitWinner: 'teamB',
      forfeitLabel: 'WALKOVER',
    }),
  );
  assert.equal(forfeitB.isClinched, true);
  assert.equal(forfeitB.winnerSlot, 'teamB');
  assert.equal(forfeitB.isForfeit, true);
  assert.equal(forfeitB.teamBScore, 2);
});

test('resolvePostGameWinnerScene picks SERIES_WINNER when clinched and FINAL_MAP_SCORE mid-series', () => {
  // BO3 mid-series (1-0) -> FINAL_MAP_SCORE
  assert.equal(
    resolvePostGameWinnerScene({
      matchConfig: makeMatchConfig({ seriesFormat: 'BO3', teamASeriesScore: 1, teamBSeriesScore: 0 }),
      isMapCompletionEvent: true,
    }),
    'FINAL_MAP_SCORE',
  );

  // BO3 clinched (2-1) -> SERIES_WINNER
  assert.equal(
    resolvePostGameWinnerScene({
      matchConfig: makeMatchConfig({ seriesFormat: 'BO3', teamASeriesScore: 2, teamBSeriesScore: 1 }),
      isMapCompletionEvent: true,
    }),
    'SERIES_WINNER',
  );

  // BO3 projected clinch (1-1 + teamB just won live map) -> SERIES_WINNER
  assert.equal(
    resolvePostGameWinnerScene({
      matchConfig: makeMatchConfig({ seriesFormat: 'BO3', teamASeriesScore: 1, teamBSeriesScore: 1 }),
      isMapCompletionEvent: true,
      justWonMapSlot: 'teamB',
    }),
    'SERIES_WINNER',
  );

  // BO1 map completion -> SERIES_WINNER even before score bump
  assert.equal(
    resolvePostGameWinnerScene({
      matchConfig: makeMatchConfig({ seriesFormat: 'BO1', teamASeriesScore: 0, teamBSeriesScore: 0 }),
      isMapCompletionEvent: true,
    }),
    'SERIES_WINNER',
  );
});

test('resolveSeriesWinnerViewModel builds ESL Rio clinch badges and winner selection', () => {
  const teamA = makeTeam('team-a', 'FAZE CLAN', 13);
  const teamB = makeTeam('team-b', 'NAVI', 11);

  const sweep = resolveSeriesWinnerViewModel({
    teamA,
    teamB,
    matchConfig: makeMatchConfig({ seriesFormat: 'BO3', teamASeriesScore: 2, teamBSeriesScore: 0 }),
  });
  assert.equal(sweep.winnerSlot, 'teamA');
  assert.equal(sweep.clinchBadgeText, '2 - 0 WIN');

  const grandFinal = resolveSeriesWinnerViewModel({
    teamA,
    teamB,
    matchConfig: makeMatchConfig({ seriesFormat: 'BO3', teamASeriesScore: 1, teamBSeriesScore: 2 }),
    activeFixture: {
      id: 'fix-gf',
      teamAId: 'team-a',
      teamBId: 'team-b',
      scheduledAt: '20:00',
      seriesFormat: 'BO3',
      status: 'COMPLETED',
      stageGroup: 'Playoffs',
      stageSubtitle: 'Grand Final',
      broadcastHeadline: 'GRAND FINAL',
      scoreA: 1,
      scoreB: 2,
    },
  });
  assert.equal(grandFinal.winnerSlot, 'teamB');
  assert.equal(grandFinal.clinchBadgeText, 'SERIES CHAMPIONS • 2 - 1');
});

test('resolveContrastInkForHex picks dark ink for bright yellow/white tiles and white ink for dark cobalt', () => {
  assert.equal(resolveContrastInkForHex('#FFE314'), '#05070B');
  assert.equal(resolveContrastInkForHex('#FFFFFF'), '#05070B');
  assert.equal(resolveContrastInkForHex('#030918'), '#FFFFFF');
  assert.equal(resolveContrastInkForHex('#0052CC'), '#FFFFFF');
});
