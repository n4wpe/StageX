import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoundHistoryBarModel,
  buildTimeoutPipsModel,
  resolveLeftTeamSideForRound,
} from './roundHistoryBarLogic';

test('buildTimeoutPipsModel marks used pips first (dim) and remaining pips solid white', () => {
  const twoOfThree = buildTimeoutPipsModel(2, 3);
  assert.equal(twoOfThree.maxTimeouts, 3);
  assert.equal(twoOfThree.remaining, 2);
  assert.equal(twoOfThree.used, 1);
  assert.deepEqual(
    twoOfThree.pips.map((p) => p.isRemaining),
    [false, true, true],
  );

  const fourOfFour = buildTimeoutPipsModel(4, 4);
  assert.deepEqual(
    fourOfFour.pips.map((p) => p.isRemaining),
    [true, true, true, true],
  );

  const zeroOfFour = buildTimeoutPipsModel(0, 4);
  assert.deepEqual(
    zeroOfFour.pips.map((p) => p.isRemaining),
    [false, false, false, false],
  );
});

test('buildRoundHistoryBarModel builds 24-round MR12 grid (12 | SIDE SWAP | 12) with accurate halftime side-swap attribution', () => {
  // Currently Round 15 (14 completed rounds): Left Team is T in 2nd half (was CT in 1st half)
  const roundWins: Record<string, string> = {};
  for (let r = 1; r <= 12; r += 1) {
    roundWins[String(r)] = r === 8 ? 't_win_bomb' : 'ct_win_elimination';
  }
  // 2nd half (Left Team is now T): Left wins R13 by bomb, R14 by elimination
  roundWins['13'] = 't_win_bomb';
  roundWins['14'] = 't_win_elimination';

  const model = buildRoundHistoryBarModel({
    roundWins,
    leftTeamSide: 'T',
    leftScore: 13,
    rightScore: 1,
    halftimeFormat: 'CS2_MR12',
    ctTimeoutsRemaining: 2,
    tTimeoutsRemaining: 3,
    maxTimeouts: 4,
  });

  assert.equal(model.mode, 'MR12');
  assert.equal(model.overtimeNumber, null);
  assert.equal(model.firstHalfCells.length, 12);
  assert.equal(model.secondHalfCells.length, 12);
  assert.equal(model.columnWidthPx, 20);

  // R1..R7 and R9..R12 were CT wins -> Left Team (top row)
  assert.equal(model.firstHalfCells[0].winnerTeam, 'left');
  assert.equal(model.firstHalfCells[0].winnerSide, 'CT');
  // R8 was T win -> Right Team (bottom row)
  assert.equal(model.firstHalfCells[7].winnerTeam, 'right');
  assert.equal(model.firstHalfCells[7].winnerSide, 'T');
  assert.equal(model.firstHalfCells[7].reason, 'BOMB');

  // R13..R14 were T wins in H2 -> Left Team (now T!)
  assert.equal(model.secondHalfCells[0].roundNumber, 13);
  assert.equal(model.secondHalfCells[0].winnerTeam, 'left');
  assert.equal(model.secondHalfCells[0].winnerSide, 'T');
  assert.equal(model.secondHalfCells[0].reason, 'BOMB');
  assert.equal(model.secondHalfCells[1].roundNumber, 14);
  assert.equal(model.secondHalfCells[1].winnerTeam, 'left');
  assert.equal(model.secondHalfCells[2].isPlayed, false);

  // Timeout pips map current Left Team (T -> 3) and Right Team (CT -> 2)
  assert.equal(model.leftTimeoutPips.remaining, 3);
  assert.equal(model.rightTimeoutPips.remaining, 2);
});

test('buildRoundHistoryBarModel adapts cleanly to 30-round MR15 grid (15 | SIDE SWAP | 15)', () => {
  const roundWins: Record<string, string> = {};
  for (let r = 1; r <= 15; r += 1) {
    roundWins[String(r)] = r <= 9 ? 'ct_win_defuse' : 't_win_elimination';
  }
  roundWins['16'] = 't_win_bomb';

  const model = buildRoundHistoryBarModel({
    roundWins,
    leftTeamSide: 'T',
    leftScore: 10,
    rightScore: 6,
    halftimeFormat: 'CSGO_MR15',
    ctTimeoutsRemaining: 3,
    tTimeoutsRemaining: 1,
    maxTimeouts: 3,
  });

  assert.equal(model.mode, 'MR15');
  assert.equal(model.firstHalfCells.length, 15);
  assert.equal(model.secondHalfCells.length, 15);
  assert.equal(model.firstHalfCells[14].roundNumber, 15);
  assert.equal(model.secondHalfCells[0].roundNumber, 16);
  assert.equal(model.secondHalfCells[14].roundNumber, 30);
  assert.equal(model.columnWidthPx, 19);
  assert.equal(model.firstHalfCells[0].winnerTeam, 'left');
  assert.equal(model.firstHalfCells[0].reason, 'DEFUSE');
  assert.equal(model.secondHalfCells[0].winnerTeam, 'left');
  assert.equal(model.secondHalfCells[0].winnerSide, 'T');
});

test('buildRoundHistoryBarModel shows ONLY 6 OT rounds (3 | SIDE SWAP | 3) in MR12 and MR15 overtime', () => {
  // MR12 tied 12-12 -> OT1 shows rounds 25..27 | SIDE SWAP | 28..30
  const mr12OtStart = buildRoundHistoryBarModel({
    roundWins: {},
    leftTeamSide: 'CT',
    leftScore: 12,
    rightScore: 12,
    halftimeFormat: 'CS2_MR12',
    ctTimeoutsRemaining: 1,
    tTimeoutsRemaining: 1,
    maxTimeouts: 4,
  });
  assert.equal(mr12OtStart.mode, 'OT');
  assert.equal(mr12OtStart.overtimeNumber, 1);
  assert.deepEqual(
    mr12OtStart.firstHalfCells.map((c) => c.roundNumber),
    [25, 26, 27],
  );
  assert.deepEqual(
    mr12OtStart.secondHalfCells.map((c) => c.roundNumber),
    [28, 29, 30],
  );

  // MR12 OT1 mid-2nd-half (14-14, 28 completed rounds -> Left Team is now T after R27 swap, was CT in R25..R27)
  const ot1Wins: Record<string, string> = {
    '25': 'ct_win_elimination', // Left (CT) won
    '26': 't_win_bomb', // Right (T) won
    '27': 'ct_win_time', // Left (CT) won
    '28': 'ct_win_defuse', // Right (now CT) won
  };
  const mr12Ot1Mid = buildRoundHistoryBarModel({
    roundWins: ot1Wins,
    leftTeamSide: 'T',
    leftScore: 14,
    rightScore: 14,
    halftimeFormat: 'CS2_MR12',
    ctTimeoutsRemaining: 1,
    tTimeoutsRemaining: 2,
    maxTimeouts: 4,
  });
  assert.equal(mr12Ot1Mid.mode, 'OT');
  assert.equal(mr12Ot1Mid.overtimeNumber, 1);
  assert.equal(mr12Ot1Mid.firstHalfCells[0].winnerTeam, 'left');
  assert.equal(mr12Ot1Mid.firstHalfCells[1].winnerTeam, 'right');
  assert.equal(mr12Ot1Mid.firstHalfCells[2].winnerTeam, 'left');
  assert.equal(mr12Ot1Mid.firstHalfCells[2].reason, 'TIME');
  assert.equal(mr12Ot1Mid.secondHalfCells[0].winnerTeam, 'right');
  assert.equal(mr12Ot1Mid.secondHalfCells[0].reason, 'DEFUSE');
  assert.equal(mr12Ot1Mid.secondHalfCells[1].isPlayed, false);

  // MR12 OT1 ended 16-14 (match over, NOT tied) -> STILL displays OT1 (25..30), not empty OT2
  const mr12Ot1Finished = buildRoundHistoryBarModel({
    roundWins: { ...ot1Wins, '29': 't_win_elimination', '30': 't_win_bomb' },
    leftTeamSide: 'T',
    leftScore: 16,
    rightScore: 14,
    halftimeFormat: 'CS2_MR12',
    mapPhase: 'gameover',
    ctTimeoutsRemaining: 0,
    tTimeoutsRemaining: 1,
    maxTimeouts: 4,
  });
  assert.equal(mr12Ot1Finished.overtimeNumber, 1);
  assert.deepEqual(
    mr12Ot1Finished.secondHalfCells.map((c) => c.roundNumber),
    [28, 29, 30],
  );
  assert.equal(mr12Ot1Finished.secondHalfCells[2].winnerTeam, 'left');

  // MR12 OT1 tied 15-15 -> advances to OT2 (31..33 | SIDE SWAP | 34..36)
  const mr12Ot2Start = buildRoundHistoryBarModel({
    roundWins: { ...ot1Wins, '29': 't_win_elimination', '30': 'ct_win_defuse' },
    leftTeamSide: 'T',
    leftScore: 15,
    rightScore: 15,
    halftimeFormat: 'CS2_MR12',
    ctTimeoutsRemaining: 1,
    tTimeoutsRemaining: 1,
    maxTimeouts: 4,
  });
  assert.equal(mr12Ot2Start.overtimeNumber, 2);
  assert.deepEqual(
    mr12Ot2Start.firstHalfCells.map((c) => c.roundNumber),
    [31, 32, 33],
  );
  assert.deepEqual(
    mr12Ot2Start.secondHalfCells.map((c) => c.roundNumber),
    [34, 35, 36],
  );

  // MR15 tied 15-15 -> OT1 shows rounds 31..33 | SIDE SWAP | 34..36
  const mr15OtStart = buildRoundHistoryBarModel({
    roundWins: {},
    leftTeamSide: 'T',
    leftScore: 15,
    rightScore: 15,
    halftimeFormat: 'CSGO_MR15',
    ctTimeoutsRemaining: 2,
    tTimeoutsRemaining: 2,
    maxTimeouts: 4,
  });
  assert.equal(mr15OtStart.mode, 'OT');
  assert.equal(mr15OtStart.overtimeNumber, 1);
  assert.deepEqual(
    mr15OtStart.firstHalfCells.map((c) => c.roundNumber),
    [31, 32, 33],
  );
  assert.deepEqual(
    mr15OtStart.secondHalfCells.map((c) => c.roundNumber),
    [34, 35, 36],
  );
});

test('resolveLeftTeamSideForRound preserves pre-swap side during halftime round over', () => {
  // Round 12 just finished (phase='over'), sides have NOT swapped yet -> Left is still on H1 side (CT)
  assert.equal(
    resolveLeftTeamSideForRound({
      roundNumber: 12,
      totalCompletedRounds: 12,
      currentLeftTeamSide: 'CT',
      halftimeFormat: 'CS2_MR12',
      roundPhase: 'over',
    }),
    'CT',
  );
  // Once Round 13 freezetime begins, sides HAVE swapped -> Left is now T, so Round 12 was CT
  assert.equal(
    resolveLeftTeamSideForRound({
      roundNumber: 12,
      totalCompletedRounds: 12,
      currentLeftTeamSide: 'T',
      halftimeFormat: 'CS2_MR12',
      roundPhase: 'freezetime',
    }),
    'CT',
  );
});

test('mergeGsiRoundWins handles CS2 regulation-frozen round_wins (1..24) during overtime without wiping OT rounds', async () => {
  const { mergeGsiRoundWins } = await import('./tacticalTimeoutLogic');
  const reg24: Record<string, string> = {};
  for (let r = 1; r <= 24; r += 1) {
    reg24[String(r)] = r % 2 === 0 ? 't_win_elimination' : 'ct_win_elimination';
  }

  // R25 finishes (13-12) while CS2 keeps sending frozen 1..24 round_wins
  const afterR25Over = mergeGsiRoundWins({
    previousRoundWins: reg24,
    incomingRoundWins: reg24,
    ctScore: 13,
    tScore: 12,
    prevCtScore: 12,
    prevTScore: 12,
    roundPhase: 'over',
    winTeam: 'CT',
    bombState: 'defused',
    halftimeFormat: 'CS2_MR12',
  });
  assert.equal(afterR25Over['25'], 'ct_win_defuse');

  // Next freezetime tick (R26): CS2 STILL sends frozen 1..24 -> R25 must NOT be wiped!
  const onR26Freeze = mergeGsiRoundWins({
    previousRoundWins: afterR25Over,
    incomingRoundWins: reg24,
    ctScore: 13,
    tScore: 12,
    prevCtScore: 13,
    prevTScore: 12,
    roundPhase: 'freezetime',
    winTeam: null,
    halftimeFormat: 'CS2_MR12',
  });
  assert.equal(onR26Freeze['25'], 'ct_win_defuse');

  // R26 finishes by CT time-out (alive T + no defuse)
  const afterR26Over = mergeGsiRoundWins({
    previousRoundWins: onR26Freeze,
    incomingRoundWins: reg24,
    ctScore: 14,
    tScore: 12,
    prevCtScore: 13,
    prevTScore: 12,
    roundPhase: 'over',
    winTeam: 'CT',
    bombState: null,
    hasAliveTerrorist: true,
    halftimeFormat: 'CS2_MR12',
  });
  assert.equal(afterR26Over['25'], 'ct_win_defuse');
  assert.equal(afterR26Over['26'], 'ct_win_time');

  // R27 'over' tick missed -> jumps straight to R28 freezetime AFTER OT half swap (14-12 -> swapped 12-15 -> CT won R27)
  const afterMissedR27Swap = mergeGsiRoundWins({
    previousRoundWins: afterR26Over,
    incomingRoundWins: reg24,
    ctScore: 12,
    tScore: 15,
    prevCtScore: 14,
    prevTScore: 12,
    roundPhase: 'freezetime',
    winTeam: null,
    halftimeFormat: 'CS2_MR12',
  });
  assert.equal(afterMissedR27Swap['27'], 'ct_win_elimination');

  const barModel = buildRoundHistoryBarModel({
    roundWins: afterMissedR27Swap,
    leftTeamSide: 'T', // Left team was CT in R25..R27, now T in R28
    leftScore: 15,
    rightScore: 12,
    halftimeFormat: 'CS2_MR12',
    roundPhase: 'freezetime',
    ctTimeoutsRemaining: 1,
    tTimeoutsRemaining: 1,
    maxTimeouts: 4,
  });
  assert.equal(barModel.mode, 'OT');
  assert.equal(barModel.overtimeNumber, 1);
  assert.equal(barModel.firstHalfCells[0].winnerTeam, 'left');
  assert.equal(barModel.firstHalfCells[0].reason, 'DEFUSE');
  assert.equal(barModel.firstHalfCells[1].winnerTeam, 'left');
  assert.equal(barModel.firstHalfCells[1].reason, 'TIME');
  assert.equal(barModel.firstHalfCells[2].winnerTeam, 'left');
  assert.equal(barModel.firstHalfCells[2].reason, 'ELIMINATION');
  assert.equal(barModel.secondHalfCells[0].isPlayed, false);
});

test('mergeGsiRoundWins and buildRoundHistoryBarModel remap CS2 per-OT relative round_wins ("1".."6") in OT1 & OT2', async () => {
  const { mergeGsiRoundWins } = await import('./tacticalTimeoutLogic');

  // OT1 (14-13, 3 OT rounds completed): CS2 sends {"1", "2", "3"} instead of {"25", "26", "27"}
  const mergedOt1 = mergeGsiRoundWins({
    previousRoundWins: {},
    incomingRoundWins: {
      '1': 'ct_win_elimination',
      '2': 't_win_bomb',
      '3': 'ct_win_defuse',
    },
    ctScore: 14,
    tScore: 13,
    roundPhase: 'freezetime',
    halftimeFormat: 'CS2_MR12',
  });
  assert.equal(mergedOt1['25'], 'ct_win_elimination');
  assert.equal(mergedOt1['26'], 't_win_bomb');
  assert.equal(mergedOt1['27'], 'ct_win_defuse');

  // Defensive path: passing raw OT-relative {"1", "2"} directly to buildRoundHistoryBarModel in OT2 (16-16 -> R31..R32)
  const directOt2 = buildRoundHistoryBarModel({
    roundWins: {
      '1': 't_win_bomb',
      '2': 'ct_win_defuse',
    },
    leftTeamSide: 'T',
    leftScore: 16,
    rightScore: 16,
    halftimeFormat: 'CS2_MR12',
    roundPhase: 'freezetime',
    ctTimeoutsRemaining: 1,
    tTimeoutsRemaining: 1,
    maxTimeouts: 4,
  });
  assert.equal(directOt2.mode, 'OT');
  assert.equal(directOt2.overtimeNumber, 2);
  assert.equal(directOt2.firstHalfCells[0].roundNumber, 31);
  assert.equal(directOt2.firstHalfCells[0].isPlayed, true);
  assert.equal(directOt2.firstHalfCells[0].winnerTeam, 'left');
  assert.equal(directOt2.firstHalfCells[0].reason, 'BOMB');
  assert.equal(directOt2.firstHalfCells[1].roundNumber, 32);
  assert.equal(directOt2.firstHalfCells[1].isPlayed, true);
  assert.equal(directOt2.firstHalfCells[1].winnerTeam, 'right');
  assert.equal(directOt2.firstHalfCells[1].reason, 'DEFUSE');
  assert.equal(directOt2.firstHalfCells[2].isPlayed, false);

  // Stale OT1 {"1".."6"} lingering when OT2 R1 finishes (16-15, otCompletedInPeriod=1) must NOT overwrite R31..R36
  const staleOt1Guard = mergeGsiRoundWins({
    previousRoundWins: { '25': 'ct_win_elimination', '30': 't_win_bomb' },
    incomingRoundWins: {
      '1': 'ct_win_elimination',
      '2': 'ct_win_elimination',
      '3': 'ct_win_elimination',
      '4': 't_win_elimination',
      '5': 't_win_elimination',
      '6': 't_win_bomb',
    },
    ctScore: 16,
    tScore: 15,
    prevCtScore: 15,
    prevTScore: 15,
    roundPhase: 'over',
    winTeam: 'CT',
    bombState: 'defused',
    halftimeFormat: 'CS2_MR12',
  });
  assert.equal(staleOt1Guard['31'], 'ct_win_defuse');
  assert.equal(staleOt1Guard['32'], undefined);
  assert.equal(staleOt1Guard['36'], undefined);
});

test('buildRoundHistoryBarModel holds regulation/OT1 during tying round-over celebration before advancing on next freezetime', () => {
  // R24 just ended 12-12 (roundPhase === 'over'): stay on MR12 to show R24 icon
  const r24Over = buildRoundHistoryBarModel({
    roundWins: { '24': 't_win_bomb' },
    leftTeamSide: 'T',
    leftScore: 12,
    rightScore: 12,
    halftimeFormat: 'CS2_MR12',
    roundPhase: 'over',
    ctTimeoutsRemaining: 1,
    tTimeoutsRemaining: 1,
    maxTimeouts: 4,
  });
  assert.equal(r24Over.mode, 'MR12');
  assert.equal(r24Over.secondHalfCells[11].roundNumber, 24);
  assert.equal(r24Over.secondHalfCells[11].isPlayed, true);

  // R30 just ended 15-15 (roundPhase === 'over'): stay on OT1 (25..30) to show R30 icon
  const r30Over = buildRoundHistoryBarModel({
    roundWins: { '25': 'ct_win_elimination', '30': 't_win_bomb' },
    leftTeamSide: 'T',
    leftScore: 15,
    rightScore: 15,
    halftimeFormat: 'CS2_MR12',
    roundPhase: 'over',
    ctTimeoutsRemaining: 1,
    tTimeoutsRemaining: 1,
    maxTimeouts: 4,
  });
  assert.equal(r30Over.mode, 'OT');
  assert.equal(r30Over.overtimeNumber, 1);
  assert.equal(r30Over.secondHalfCells[2].roundNumber, 30);
  assert.equal(r30Over.secondHalfCells[2].isPlayed, true);
});

