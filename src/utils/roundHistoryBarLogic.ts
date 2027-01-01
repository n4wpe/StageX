import type {
  HalftimeFormat,
  RoundHistoryEntry,
  RoundWinCondition,
  TeamSide,
} from '../types/stagex';
import {
  clampTimeoutCount,
  parseRoundHistory,
  TACTICAL_TIMEOUT_MAX_COUNT,
  TACTICAL_TIMEOUT_UPPER_LIMIT,
} from './tacticalTimeoutLogic';

export type RoundHistoryBarMode = 'MR12' | 'MR15' | 'OT';
export type RoundHistoryPreviewMode = 'AUTO' | RoundHistoryBarMode;

export interface RoundHistoryCellModel {
  roundNumber: number;
  isPlayed: boolean;
  winnerTeam: 'left' | 'right' | null;
  winnerSide: TeamSide | null;
  reason: RoundWinCondition | null;
}

export interface TimeoutPipItem {
  index: number;
  isRemaining: boolean;
}

export interface RoundHistoryTimeoutPipsModel {
  maxTimeouts: number;
  remaining: number;
  used: number;
  pips: TimeoutPipItem[];
}

export interface RoundHistoryBarModel {
  mode: RoundHistoryBarMode;
  halftimeFormat: HalftimeFormat;
  overtimeNumber: number | null;
  firstHalfCells: RoundHistoryCellModel[];
  secondHalfCells: RoundHistoryCellModel[];
  columnWidthPx: number;
  columnGapPx: number;
  dividerGapPx: number;
  leftTimeoutPips: RoundHistoryTimeoutPipsModel;
  rightTimeoutPips: RoundHistoryTimeoutPipsModel;
}

export function buildTimeoutPipsModel(
  remainingTimeouts: number,
  maxTimeouts = TACTICAL_TIMEOUT_MAX_COUNT,
): RoundHistoryTimeoutPipsModel {
  const safeMax = Math.max(
    1,
    Math.min(TACTICAL_TIMEOUT_UPPER_LIMIT, Math.round(maxTimeouts || TACTICAL_TIMEOUT_MAX_COUNT)),
  );
  const safeRemaining = clampTimeoutCount(remainingTimeouts, safeMax);
  const used = Math.max(0, safeMax - safeRemaining);

  // Used pips render first at 50% opacity, remaining pips render solid white (matching Figma spec)
  const pips: TimeoutPipItem[] = [];
  for (let i = 0; i < safeMax; i += 1) {
    pips.push({
      index: i,
      isRemaining: i >= used,
    });
  }

  return {
    maxTimeouts: safeMax,
    remaining: safeRemaining,
    used,
    pips,
  };
}

function getHalfParityForRound(roundNumber: number, halfLength: number): number {
  const safeRound = Math.max(1, roundNumber);
  const regMax = halfLength * 2;
  if (safeRound <= halfLength) return 0; // 1st half
  if (safeRound <= regMax) return 1; // 2nd half
  // OT halves are 3 rounds each; 1st OT half stays on 2nd-half side (parity 1), 2nd OT half flips (parity 0)
  const otOffset = safeRound - regMax - 1;
  const otHalfIndex = Math.floor(otOffset / 3);
  return (1 + otHalfIndex) % 2;
}

/**
 * Resolves which side (CT/T) the Left Team played during a specific historical round,
 * accounting for MR12/MR15 halftime swaps, 3-round OT swaps, gameover lock, and round-over pre-swap moments.
 */
export function resolveLeftTeamSideForRound(params: {
  roundNumber: number;
  totalCompletedRounds: number;
  currentLeftTeamSide: TeamSide;
  halftimeFormat: HalftimeFormat;
  mapPhase?: string;
  roundPhase?: string;
}): TeamSide {
  const halfLength = params.halftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const regMax = halfLength * 2;
  const completed = Math.max(0, Math.round(params.totalCompletedRounds));
  const mapPhase = (params.mapPhase ?? '').trim().toLowerCase();
  const roundPhase = (params.roundPhase ?? '').trim().toLowerCase();

  const isAtPreSwapBoundary =
    roundPhase === 'over' &&
    completed > 0 &&
    (completed === halfLength || (completed > regMax && (completed - regMax) % 3 === 0));

  const referenceRound =
    completed > 0 && (mapPhase === 'gameover' || isAtPreSwapBoundary)
      ? completed
      : Math.max(1, completed + 1);

  const currentParity = getHalfParityForRound(referenceRound, halfLength);
  const targetParity = getHalfParityForRound(params.roundNumber, halfLength);

  if (currentParity === targetParity) {
    return params.currentLeftTeamSide;
  }
  return params.currentLeftTeamSide === 'CT' ? 'T' : 'CT';
}

export function buildDemoRoundWinsForPreview(
  mode: RoundHistoryBarMode,
  currentLeftSide: TeamSide,
): {
  roundWins: Record<string, string>;
  leftScore: number;
  rightScore: number;
  halftimeFormat: HalftimeFormat;
} {
  const flip = (side: TeamSide): TeamSide => (side === 'CT' ? 'T' : 'CT');
  const h1Left = mode === 'OT' ? flip(currentLeftSide) : flip(currentLeftSide);
  const h1Right = flip(h1Left);
  const h2Left = currentLeftSide;
  const h2Right = flip(h2Left);

  const encode = (side: TeamSide, reason: 'elimination' | 'bomb' | 'defuse' | 'time'): string => {
    const prefix = side === 'CT' ? 'ct' : 't';
    if (reason === 'defuse' && side === 'CT') return 'ct_win_defuse';
    if (reason === 'time' && side === 'CT') return 'ct_win_time';
    if (reason === 'bomb' && side === 'T') return 't_win_bomb';
    return `${prefix}_win_elimination`;
  };

  if (mode === 'MR15') {
    const roundWins: Record<string, string> = {};
    // 1st half (15 rounds): 10-5 Left
    const h1Winners: Array<{ side: TeamSide; reason: 'elimination' | 'bomb' | 'defuse' | 'time' }> = [
      { side: h1Left, reason: 'elimination' },
      { side: h1Left, reason: 'defuse' },
      { side: h1Left, reason: 'elimination' },
      { side: h1Right, reason: 'bomb' },
      { side: h1Left, reason: 'time' },
      { side: h1Left, reason: 'elimination' },
      { side: h1Right, reason: 'elimination' },
      { side: h1Left, reason: 'defuse' },
      { side: h1Left, reason: 'elimination' },
      { side: h1Right, reason: 'bomb' },
      { side: h1Left, reason: 'elimination' },
      { side: h1Right, reason: 'elimination' },
      { side: h1Left, reason: 'time' },
      { side: h1Left, reason: 'elimination' },
      { side: h1Right, reason: 'bomb' },
    ];
    h1Winners.forEach((w, idx) => {
      roundWins[String(idx + 1)] = encode(w.side, w.reason);
    });
    // 2nd half (3 rounds played so far): 2-1 Left -> 12-6
    roundWins['16'] = encode(h2Left, 'bomb');
    roundWins['17'] = encode(h2Left, 'elimination');
    roundWins['18'] = encode(h2Right, 'defuse');
    return { roundWins, leftScore: 12, rightScore: 6, halftimeFormat: 'CSGO_MR15' };
  }

  if (mode === 'OT') {
    // MR12 OT1 after 12-12: 4 OT rounds played (2-2 -> 14-14), now in OT1 2nd half on currentLeftSide
    // Rounds 25..27 were OT1 H1 (opposite side of currentLeftSide since we are on R29 = OT1 H2)
    const otH1Left = flip(currentLeftSide);
    const otH1Right = flip(otH1Left);
    const otH2Left = currentLeftSide;
    const otH2Right = flip(otH2Left);
    const roundWins: Record<string, string> = {};
    // Fill regulation 1..24 cleanly as 12-12
    for (let r = 1; r <= 12; r += 1) {
      roundWins[String(r)] = encode(r <= 6 ? currentLeftSide : flip(currentLeftSide), 'elimination');
    }
    for (let r = 13; r <= 24; r += 1) {
      roundWins[String(r)] = encode(r <= 18 ? flip(currentLeftSide) : currentLeftSide, 'elimination');
    }
    // OT1 H1 (R25..R27): Left wins 2, Right wins 1
    roundWins['25'] = encode(otH1Left, 'elimination');
    roundWins['26'] = encode(otH1Right, 'defuse');
    roundWins['27'] = encode(otH1Left, 'bomb');
    // OT1 H2 (R28 played, R29..R30 upcoming): Right wins R28 -> 14-14
    roundWins['28'] = encode(otH2Right, 'elimination');
    return { roundWins, leftScore: 14, rightScore: 14, halftimeFormat: 'CS2_MR12' };
  }

  // Default MR12 preview (13-1 / 14 rounds played, matching the user's Figma mockup)
  const roundWins: Record<string, string> = {};
  const h1Pattern: Array<{ winner: 'left' | 'right'; reason: 'elimination' | 'bomb' | 'defuse' | 'time' }> = [
    { winner: 'left', reason: 'elimination' },
    { winner: 'left', reason: 'defuse' },
    { winner: 'left', reason: 'elimination' },
    { winner: 'left', reason: 'time' },
    { winner: 'left', reason: 'elimination' },
    { winner: 'left', reason: 'defuse' },
    { winner: 'left', reason: 'elimination' },
    { winner: 'right', reason: 'bomb' },
    { winner: 'left', reason: 'elimination' },
    { winner: 'left', reason: 'defuse' },
    { winner: 'left', reason: 'elimination' },
    { winner: 'left', reason: 'time' },
  ];
  h1Pattern.forEach((p, idx) => {
    const side = p.winner === 'left' ? h1Left : h1Right;
    roundWins[String(idx + 1)] = encode(side, p.reason);
  });
  roundWins['13'] = encode(h2Left, 'bomb');
  roundWins['14'] = encode(h2Left, 'elimination');
  return { roundWins, leftScore: 13, rightScore: 1, halftimeFormat: 'CS2_MR12' };
}

export function buildRoundHistoryBarModel(params: {
  roundWins?: Record<string, string>;
  leftTeamSide: TeamSide;
  leftScore: number;
  rightScore: number;
  halftimeFormat: HalftimeFormat;
  mapPhase?: string;
  roundPhase?: string;
  ctTimeoutsRemaining: number;
  tTimeoutsRemaining: number;
  maxTimeouts: number;
  previewMode?: RoundHistoryPreviewMode;
  allowDemoFallback?: boolean;
}): RoundHistoryBarModel {
  const previewMode = params.previewMode ?? 'AUTO';
  const rawEntries = parseRoundHistory(params.roundWins);

  let effectiveEntries: RoundHistoryEntry[] = rawEntries;
  let effectiveLeftScore = Math.max(0, Math.round(params.leftScore));
  let effectiveRightScore = Math.max(0, Math.round(params.rightScore));
  let effectiveHalftimeFormat: HalftimeFormat = params.halftimeFormat;

  const shouldUsePreviewData =
    previewMode !== 'AUTO' || (rawEntries.length === 0 && Boolean(params.allowDemoFallback));

  if (shouldUsePreviewData) {
    const targetMode: RoundHistoryBarMode =
      previewMode !== 'AUTO'
        ? previewMode
        : params.halftimeFormat === 'CSGO_MR15'
        ? 'MR15'
        : 'MR12';
    const demo = buildDemoRoundWinsForPreview(targetMode, params.leftTeamSide);
    effectiveEntries = parseRoundHistory(demo.roundWins);
    effectiveLeftScore = demo.leftScore;
    effectiveRightScore = demo.rightScore;
    effectiveHalftimeFormat = demo.halftimeFormat;
  }

  const halfLength = effectiveHalftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const regMax = halfLength * 2;
  const totalScore = effectiveLeftScore + effectiveRightScore;
  const normalizedRoundPhase = shouldUsePreviewData
    ? 'freezetime'
    : (params.roundPhase ?? '').trim().toLowerCase();
  const isRoundOverCelebration = normalizedRoundPhase === 'over';

  const maxRawHistoryRound =
    effectiveEntries.length > 0 ? effectiveEntries[effectiveEntries.length - 1].round : 0;

  // Defensive OT-relative normalization: if CS2 sent OT-relative keys ("1".."6" or "1".."N") directly
  // without passing through mergeGsiRoundWins, remap them onto the active OT period so OT cells never render blank.
  if (!shouldUsePreviewData && totalScore > regMax && maxRawHistoryRound > 0 && maxRawHistoryRound <= regMax) {
    const otCompleted = totalScore - regMax;
    const currentOtPeriodIndex = Math.floor((otCompleted - 1) / 6);
    const currentOtPeriodStart = regMax + currentOtPeriodIndex * 6 + 1;
    const otCompletedInPeriod = otCompleted - currentOtPeriodIndex * 6;

    if (
      maxRawHistoryRound <= 6 &&
      effectiveEntries.length <= 6 &&
      maxRawHistoryRound <= otCompletedInPeriod
    ) {
      effectiveEntries = effectiveEntries.map((entry) => ({
        ...entry,
        round: currentOtPeriodStart + (entry.round - 1),
      }));
    } else if (
      currentOtPeriodIndex >= 1 &&
      maxRawHistoryRound > 6 &&
      maxRawHistoryRound <= otCompleted &&
      maxRawHistoryRound < regMax
    ) {
      effectiveEntries = effectiveEntries.map((entry) => ({
        ...entry,
        round: regMax + entry.round,
      }));
    }
  }

  const maxHistoryRound =
    effectiveEntries.length > 0 ? effectiveEntries[effectiveEntries.length - 1].round : 0;
  const totalCompletedRounds = Math.max(totalScore, maxHistoryRound);

  // Stay on regulation view while celebrating the final tying regulation round (e.g. R24 12-12 'over');
  // switch to OT1 once OT freezetime / live starts (or when roundPhase is omitted).
  const isOvertime =
    previewMode === 'OT' ||
    maxHistoryRound > regMax ||
    totalScore > regMax ||
    (!isRoundOverCelebration &&
      totalScore === regMax &&
      effectiveLeftScore === effectiveRightScore &&
      totalScore > 0);

  const mode: RoundHistoryBarMode = isOvertime
    ? 'OT'
    : effectiveHalftimeFormat === 'CSGO_MR15'
    ? 'MR15'
    : 'MR12';

  const entryByRound = new Map<number, RoundHistoryEntry>();
  for (const entry of effectiveEntries) {
    entryByRound.set(entry.round, entry);
  }

  const buildCell = (roundNumber: number): RoundHistoryCellModel => {
    const entry = entryByRound.get(roundNumber);
    if (!entry) {
      return {
        roundNumber,
        isPlayed: false,
        winnerTeam: null,
        winnerSide: null,
        reason: null,
      };
    }

    const leftSideInRound = resolveLeftTeamSideForRound({
      roundNumber,
      totalCompletedRounds,
      currentLeftTeamSide: params.leftTeamSide,
      halftimeFormat: effectiveHalftimeFormat,
      mapPhase: shouldUsePreviewData ? 'live' : params.mapPhase,
      roundPhase: shouldUsePreviewData ? 'freezetime' : params.roundPhase,
    });

    return {
      roundNumber,
      isPlayed: true,
      winnerTeam: entry.winnerSide === leftSideInRound ? 'left' : 'right',
      winnerSide: entry.winnerSide,
      reason: entry.reason,
    };
  };

  let firstHalfStart = 1;
  let firstHalfCount = halfLength;
  let secondHalfStart = halfLength + 1;
  let secondHalfCount = halfLength;
  let overtimeNumber: number | null = null;

  if (mode === 'OT') {
    const otCompleted = Math.max(0, totalCompletedRounds - regMax);
    const isStartingNextOt =
      !isRoundOverCelebration &&
      otCompleted > 0 &&
      otCompleted % 6 === 0 &&
      effectiveLeftScore === effectiveRightScore;
    const otPeriodIndex =
      otCompleted === 0
        ? 0
        : isStartingNextOt
        ? otCompleted / 6
        : Math.floor((otCompleted - 1) / 6);

    overtimeNumber = otPeriodIndex + 1;
    firstHalfStart = regMax + otPeriodIndex * 6 + 1;
    firstHalfCount = 3;
    secondHalfStart = firstHalfStart + 3;
    secondHalfCount = 3;
  }

  const firstHalfCells: RoundHistoryCellModel[] = [];
  for (let i = 0; i < firstHalfCount; i += 1) {
    firstHalfCells.push(buildCell(firstHalfStart + i));
  }

  const secondHalfCells: RoundHistoryCellModel[] = [];
  for (let i = 0; i < secondHalfCount; i += 1) {
    secondHalfCells.push(buildCell(secondHalfStart + i));
  }

  // Exact SVG geometry for MR12 (20px cols, 2px gap, 4px divider gap = 548px),
  // compact 19px cols for MR15 (650px inside 706px), and 32px cols for 6-round OT (232px centered).
  const columnWidthPx = mode === 'OT' ? 32 : mode === 'MR15' ? 19 : 20;
  const columnGapPx = mode === 'OT' ? 3 : 2;
  const dividerGapPx = mode === 'OT' ? 6 : 4;

  const leftRemaining =
    params.leftTeamSide === 'CT' ? params.ctTimeoutsRemaining : params.tTimeoutsRemaining;
  const rightRemaining =
    params.leftTeamSide === 'CT' ? params.tTimeoutsRemaining : params.ctTimeoutsRemaining;

  return {
    mode,
    halftimeFormat: effectiveHalftimeFormat,
    overtimeNumber,
    firstHalfCells,
    secondHalfCells,
    columnWidthPx,
    columnGapPx,
    dividerGapPx,
    leftTimeoutPips: buildTimeoutPipsModel(leftRemaining, params.maxTimeouts),
    rightTimeoutPips: buildTimeoutPipsModel(rightRemaining, params.maxTimeouts),
  };
}
