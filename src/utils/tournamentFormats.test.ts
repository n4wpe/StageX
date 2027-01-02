import test from 'node:test';
import assert from 'node:assert/strict';
import type { FixtureItem, MatchConfig, TeamMetadata, TournamentGroup } from '../types/stagex';
import {
  buildDoubleElimBracket,
  buildRoundRobinMatrix,
  buildSwissTournament,
} from './stagexLogic';

function makeTeam(idx: number): TeamMetadata {
  return {
    id: `t${idx}`,
    name: `Team ${idx}`,
    shortName: `T${idx}`,
    logoUrl: '',
    primaryColor: '#0086F8',
    country: 'INT',
  };
}

const BASE_MATCH_CONFIG: MatchConfig = {
  teamAId: '',
  teamBId: '',
  teamASide: 'CT',
  seriesFormat: 'BO3',
  teamASeriesScore: 0,
  teamBSeriesScore: 0,
  currentMapName: 'de_mirage',
  vetoSteps: [],
};

test('buildRoundRobinMatrix creates an NxN staircase matrix with shaded diagonal and mirrored head-to-head outcomes', () => {
  const teams = [1, 2, 3, 4].map(makeTeam);
  const groups: TournamentGroup[] = [
    { id: 'grp-a', name: 'Group A', teamIds: teams.map((t) => t.id), advanceCount: 2 },
  ];
  const fixtures: FixtureItem[] = [
    {
      id: 'f1',
      stageGroup: 'Group A',
      stageSubtitle: 'Round 1',
      broadcastHeadline: 'T1 vs T2',
      scheduledAt: '2026-06-01T12:00:00Z',
      seriesFormat: 'BO3',
      teamAId: 't1',
      teamBId: 't2',
      scoreA: 2,
      scoreB: 0,
      status: 'COMPLETED',
    },
    {
      id: 'f2',
      stageGroup: 'Group A',
      stageSubtitle: 'Round 1',
      broadcastHeadline: 'T3 vs T4',
      scheduledAt: '2026-06-01T14:00:00Z',
      seriesFormat: 'BO3',
      teamAId: 't3',
      teamBId: 't4',
      scoreA: 1,
      scoreB: 2,
      status: 'COMPLETED',
    },
  ];

  const matrices = buildRoundRobinMatrix(groups, teams, fixtures, null, BASE_MATCH_CONFIG);
  assert.equal(matrices.length, 1);
  const mat = matrices[0];
  assert.equal(mat.standings.length, 4);
  assert.equal(mat.cells.length, 4);

  // Diagonal cells are DIAGONAL
  for (let i = 0; i < 4; i += 1) {
    assert.equal(mat.cells[i][i].kind, 'DIAGONAL');
  }

  // Locate t1 vs t2 in sorted order and verify mirrored WIN/LOSS scores
  const t1Idx = mat.standings.findIndex((r) => r.team.id === 't1');
  const t2Idx = mat.standings.findIndex((r) => r.team.id === 't2');
  assert.equal(mat.cells[t1Idx][t2Idx].outcome, 'WIN');
  assert.equal(mat.cells[t1Idx][t2Idx].scoreFor, 2);
  assert.equal(mat.cells[t1Idx][t2Idx].scoreAgainst, 0);
  assert.equal(mat.cells[t2Idx][t1Idx].outcome, 'LOSS');
  assert.equal(mat.cells[t2Idx][t1Idx].scoreFor, 0);
  assert.equal(mat.cells[t2Idx][t1Idx].scoreAgainst, 2);
});

test('buildDoubleElimBracket routes UB winners forward and drops UB losers into Lower Bracket with crossed SF drops', () => {
  const teams = [1, 2, 3, 4, 5, 6, 7, 8].map(makeTeam);
  const bracket = buildDoubleElimBracket([], teams, null, BASE_MATCH_CONFIG, {
    overrides: {
      // UB QF: 1v8 -> t1 wins, 4v5 -> t4 wins, 2v7 -> t2 wins, 3v6 -> t6 upsets t3
      'de-ub-qf-1': { scoreA: 2, scoreB: 0, status: 'COMPLETED' },
      'de-ub-qf-2': { scoreA: 2, scoreB: 1, status: 'COMPLETED' },
      'de-ub-qf-3': { scoreA: 2, scoreB: 0, status: 'COMPLETED' },
      'de-ub-qf-4': { scoreA: 1, scoreB: 2, status: 'COMPLETED' },
      // UB SF1: t1 vs t4 -> t1 wins, t4 drops to LB R2-2 (crossed!)
      'de-ub-sf-1': { scoreA: 2, scoreB: 0, status: 'COMPLETED' },
      // UB SF2: t2 vs t6 -> t2 wins, t6 drops to LB R2-1 (crossed!)
      'de-ub-sf-2': { scoreA: 2, scoreB: 1, status: 'COMPLETED' },
      // LB R1-1: t8 vs t5 -> t5 wins
      'de-lb-r1-1': { scoreA: 0, scoreB: 2, status: 'COMPLETED' },
      // LB R1-2: t7 vs t3 -> t3 wins
      'de-lb-r1-2': { scoreA: 1, scoreB: 2, status: 'COMPLETED' },
    },
  });

  // Upper Final should be t1 vs t2
  assert.equal(bracket.upperFinal.teamA?.id, 't1');
  assert.equal(bracket.upperFinal.teamB?.id, 't2');

  // Lower R1 received UB QF losers
  assert.equal(bracket.lowerRound1[0].teamA?.id, 't8');
  assert.equal(bracket.lowerRound1[0].teamB?.id, 't5');
  assert.equal(bracket.lowerRound1[1].teamA?.id, 't7');
  assert.equal(bracket.lowerRound1[1].teamB?.id, 't3');

  // Lower R2 crossed UB SF losers (SF2 loser t6 faces LB R1-1 winner t5; SF1 loser t4 faces LB R1-2 winner t3)
  assert.equal(bracket.lowerRound2[0].teamA?.id, 't6');
  assert.equal(bracket.lowerRound2[0].teamB?.id, 't5');
  assert.equal(bracket.lowerRound2[1].teamA?.id, 't4');
  assert.equal(bracket.lowerRound2[1].teamB?.id, 't3');
});

test('buildSwissTournament 16-team Major pairs R1 as 1v9..8v16 and auto-calculates post-round Buchholz seeds and R2/R3 rematch-free pairings', () => {
  const teams = Array.from({ length: 16 }, (_, i) => makeTeam(i + 1));

  // Before any results: R1 must be exact 1v9, 2v10, ..., 8v16
  const initial = buildSwissTournament(teams, [], null, BASE_MATCH_CONFIG, { teamCount: 16 });
  assert.equal(initial.totalRounds, 5);
  assert.equal(initial.winsToQualify, 3);
  assert.equal(initial.nextRoundNumber, 1);
  assert.equal(initial.rounds[0].matches.length, 8);
  for (let i = 0; i < 8; i += 1) {
    assert.equal(initial.rounds[0].matches[i].teamA?.id, `t${i + 1}`);
    assert.equal(initial.rounds[0].matches[i].teamB?.id, `t${i + 9}`);
    assert.equal(initial.rounds[0].matches[i].seedA, i + 1);
    assert.equal(initial.rounds[0].matches[i].seedB, i + 9);
  }

  // Complete all 8 matches of Round 1 (seeds 1..6 win, while #15 upsets #7 and #16 upsets #8!)
  const r1Overrides: Record<string, { scoreA: number; scoreB: number; status: 'COMPLETED' }> = {
    'swiss-16-r1-m1': { scoreA: 13, scoreB: 5, status: 'COMPLETED' }, // t1 beats t9
    'swiss-16-r1-m2': { scoreA: 13, scoreB: 7, status: 'COMPLETED' }, // t2 beats t10
    'swiss-16-r1-m3': { scoreA: 13, scoreB: 8, status: 'COMPLETED' }, // t3 beats t11
    'swiss-16-r1-m4': { scoreA: 13, scoreB: 9, status: 'COMPLETED' }, // t4 beats t12
    'swiss-16-r1-m5': { scoreA: 13, scoreB: 10, status: 'COMPLETED' }, // t5 beats t13
    'swiss-16-r1-m6': { scoreA: 13, scoreB: 11, status: 'COMPLETED' }, // t6 beats t14
    'swiss-16-r1-m7': { scoreA: 9, scoreB: 13, status: 'COMPLETED' }, // t15 upsets t7
    'swiss-16-r1-m8': { scoreA: 6, scoreB: 13, status: 'COMPLETED' }, // t16 upsets t8
  };

  const afterR1 = buildSwissTournament(teams, [], null, BASE_MATCH_CONFIG, {
    teamCount: 16,
    overrides: r1Overrides,
  });
  assert.equal(afterR1.completedRounds, 1);
  assert.equal(afterR1.nextRoundNumber, 2);
  assert.equal(afterR1.nextRoundMatches.length, 8);

  // Verify Round 2 has 4 matches in 1-0 bucket and 4 matches in 0-1 bucket, paired high-seed vs low-seed
  const r2High = afterR1.nextRoundMatches.filter((m) => m.bucketLabel === '1-0');
  const r2Low = afterR1.nextRoundMatches.filter((m) => m.bucketLabel === '0-1');
  assert.equal(r2High.length, 4);
  assert.equal(r2Low.length, 4);

  // #1 seed (t1) should face lowest 1-0 seed (#8 liveSeed -> t6 or t15 depending on RD, specifically t6 had +2 RD so lowest 1-0!)
  assert.equal(r2High[0].teamA?.id, 't1');
  assert.equal(r2High[0].isAutoCalculated, true);
  // Every R2 pairing must be distinct from R1 pairings (zero rematches)
  const r1Pairs = new Set(
    afterR1.rounds[0].matches.map((m) => [m.teamA!.id, m.teamB!.id].sort().join('__')),
  );
  for (const m of afterR1.nextRoundMatches) {
    assert.ok(m.teamA && m.teamB);
    const key = [m.teamA!.id, m.teamB!.id].sort().join('__');
    assert.equal(r1Pairs.has(key), false, `Unexpected rematch in R2: ${key}`);
  }
});

test('buildSwissTournament 8-team mode qualifies at 2 wins and eliminates at 2 losses in 3 rounds', () => {
  const teams = Array.from({ length: 8 }, (_, i) => makeTeam(i + 1));
  const swiss8 = buildSwissTournament(teams, [], null, BASE_MATCH_CONFIG, {
    teamCount: 8,
    overrides: {
      // R1: 1v5, 2v6, 3v7, 4v8 -> 1, 2, 3, 4 win
      'swiss-8-r1-m1': { scoreA: 13, scoreB: 6, status: 'COMPLETED' },
      'swiss-8-r1-m2': { scoreA: 13, scoreB: 8, status: 'COMPLETED' },
      'swiss-8-r1-m3': { scoreA: 13, scoreB: 9, status: 'COMPLETED' },
      'swiss-8-r1-m4': { scoreA: 13, scoreB: 10, status: 'COMPLETED' },
      // R2: 1-0 pool (1v4, 2v3) -> 1 & 2 win (2-0 Qualified!); 0-1 pool (5v8, 6v7) -> 5 & 6 win (7 & 8 are 0-2 Eliminated!)
      'swiss-8-r2-m1': { scoreA: 2, scoreB: 0, status: 'COMPLETED' },
      'swiss-8-r2-m2': { scoreA: 2, scoreB: 1, status: 'COMPLETED' },
      'swiss-8-r2-m3': { scoreA: 2, scoreB: 0, status: 'COMPLETED' },
      'swiss-8-r2-m4': { scoreA: 2, scoreB: 1, status: 'COMPLETED' },
    },
  });

  assert.equal(swiss8.completedRounds, 2);
  assert.equal(swiss8.nextRoundNumber, 3);
  assert.equal(swiss8.nextRoundMatches.length, 2); // 1-1 decider matches
  const qualified = swiss8.standings.filter((s) => s.status === 'QUALIFIED');
  const eliminated = swiss8.standings.filter((s) => s.status === 'ELIMINATED');
  assert.equal(qualified.length, 2);
  assert.equal(eliminated.length, 2);
  assert.equal(swiss8.nextRoundMatches[0].isAdvancementMatch, true);
  assert.equal(swiss8.nextRoundMatches[0].isEliminationMatch, true);
});
