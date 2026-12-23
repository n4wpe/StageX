import type {
  BroadcastScene,
  FixtureItem,
  ForfeitWinnerSlot,
  HydratedTeamView,
  MatchConfig,
  SeriesFormat,
} from '../types/stagex';
import { normalizeForfeitLabel, normalizeForfeitWinner } from './defaultData';
import { getSeriesWinsNeeded, resolveForfeitSeriesScores } from './stagexLogic';

export interface SeriesClinchCheckInput {
  seriesFormat: SeriesFormat;
  teamASeriesScore: number;
  teamBSeriesScore: number;
  forfeitWinner?: ForfeitWinnerSlot;
}

export interface SeriesClinchStatus {
  isClinched: boolean;
  winnerSlot: 'teamA' | 'teamB' | null;
  winsNeeded: number;
  teamAScore: number;
  teamBScore: number;
  isForfeit: boolean;
  forfeitLabel: string;
}

/**
 * Evaluates whether a BO1 / BO3 / BO5 series has been clinched via series score or forfeit.
 */
export function evaluateSeriesClinch(
  matchConfig: Pick<
    MatchConfig,
    'seriesFormat' | 'teamASeriesScore' | 'teamBSeriesScore' | 'forfeitWinner' | 'forfeitLabel'
  >,
): SeriesClinchStatus {
  const winsNeeded = getSeriesWinsNeeded(matchConfig.seriesFormat);
  const forfeitWinner = normalizeForfeitWinner(matchConfig.forfeitWinner);
  const forfeitLabel = normalizeForfeitLabel(matchConfig.forfeitLabel);

  if (forfeitWinner) {
    const forfeitScores = resolveForfeitSeriesScores(matchConfig.seriesFormat, forfeitWinner) ?? {
      teamASeriesScore: forfeitWinner === 'teamA' ? winsNeeded : 0,
      teamBSeriesScore: forfeitWinner === 'teamB' ? winsNeeded : 0,
    };
    return {
      isClinched: true,
      winnerSlot: forfeitWinner,
      winsNeeded,
      teamAScore: forfeitScores.teamASeriesScore,
      teamBScore: forfeitScores.teamBSeriesScore,
      isForfeit: true,
      forfeitLabel,
    };
  }

  const teamAScore = Math.max(0, Math.floor(Number(matchConfig.teamASeriesScore) || 0));
  const teamBScore = Math.max(0, Math.floor(Number(matchConfig.teamBSeriesScore) || 0));

  if (teamAScore >= winsNeeded && teamAScore >= teamBScore) {
    return {
      isClinched: true,
      winnerSlot: 'teamA',
      winsNeeded,
      teamAScore,
      teamBScore,
      isForfeit: false,
      forfeitLabel,
    };
  }

  if (teamBScore >= winsNeeded && teamBScore > teamAScore) {
    return {
      isClinched: true,
      winnerSlot: 'teamB',
      winsNeeded,
      teamAScore,
      teamBScore,
      isForfeit: false,
      forfeitLabel,
    };
  }

  return {
    isClinched: false,
    winnerSlot: null,
    winsNeeded,
    teamAScore,
    teamBScore,
    isForfeit: false,
    forfeitLabel,
  };
}

/**
 * Returns 'SERIES_WINNER' when the series is clinched (or a BO1 map finishes),
 * otherwise returns 'FINAL_MAP_SCORE' for intermediate maps in a BO3/BO5 series.
 */
export function resolvePostGameWinnerScene(params: {
  matchConfig: Pick<
    MatchConfig,
    'seriesFormat' | 'teamASeriesScore' | 'teamBSeriesScore' | 'forfeitWinner' | 'forfeitLabel'
  >;
  isMapCompletionEvent?: boolean;
  justWonMapSlot?: 'teamA' | 'teamB' | null;
}): Extract<BroadcastScene, 'SERIES_WINNER' | 'FINAL_MAP_SCORE'> {
  const { matchConfig, isMapCompletionEvent = true, justWonMapSlot = null } = params;
  const clinch = evaluateSeriesClinch(matchConfig);
  if (clinch.isClinched) {
    return 'SERIES_WINNER';
  }

  // In a BO1, completing the single map always clinches the series even if the
  // operator has not yet manually incremented teamASeriesScore / teamBSeriesScore.
  if (isMapCompletionEvent && matchConfig.seriesFormat === 'BO1') {
    return 'SERIES_WINNER';
  }

  // If the current live map winner pushes a team to winsNeeded prior to manual score sync
  if (isMapCompletionEvent && justWonMapSlot) {
    const projectedA = clinch.teamAScore + (justWonMapSlot === 'teamA' ? 1 : 0);
    const projectedB = clinch.teamBScore + (justWonMapSlot === 'teamB' ? 1 : 0);
    if (projectedA >= clinch.winsNeeded || projectedB >= clinch.winsNeeded) {
      return 'SERIES_WINNER';
    }
  }

  return 'FINAL_MAP_SCORE';
}

/**
 * Computes readable foreground ink ('#05070B' or '#FFFFFF') for solid team accent badges.
 */
export function resolveContrastInkForHex(hexColor: string): '#05070B' | '#FFFFFF' {
  const clean = (hexColor || '').trim().replace(/^#/, '');
  let r = 0;
  let g = 0;
  let b = 0;
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    r = Number.parseInt(clean[0] + clean[0], 16);
    g = Number.parseInt(clean[1] + clean[1], 16);
    b = Number.parseInt(clean[2] + clean[2], 16);
  } else if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    r = Number.parseInt(clean.slice(0, 2), 16);
    g = Number.parseInt(clean.slice(2, 4), 16);
    b = Number.parseInt(clean.slice(4, 6), 16);
  } else {
    return '#FFFFFF';
  }
  // Perceived relative luminance (ITU-R BT.709)
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance >= 0.56 ? '#05070B' : '#FFFFFF';
}

export interface SeriesWinnerViewModel {
  winnerSlot: 'teamA' | 'teamB';
  winnerTeam: HydratedTeamView;
  loserTeam: HydratedTeamView;
  winnerSeriesScore: number;
  loserSeriesScore: number;
  clinchBadgeText: string;
  matchContextLabel: string;
  isForfeit: boolean;
}

/**
 * Resolves the winning team, losing team, final series score, and ESL Rio clinch badge text
 * for the Series Winner (VICTORY) broadcast scene.
 */
export function resolveSeriesWinnerViewModel(params: {
  teamA: HydratedTeamView;
  teamB: HydratedTeamView;
  matchConfig: MatchConfig;
  activeFixture?: FixtureItem | null;
}): SeriesWinnerViewModel {
  const { teamA, teamB, matchConfig, activeFixture } = params;
  const clinch = evaluateSeriesClinch(matchConfig);

  let winnerSlot: 'teamA' | 'teamB' = 'teamA';
  let winnerSeriesScore = clinch.teamAScore;
  let loserSeriesScore = clinch.teamBScore;

  if (clinch.winnerSlot) {
    winnerSlot = clinch.winnerSlot;
    winnerSeriesScore = winnerSlot === 'teamA' ? clinch.teamAScore : clinch.teamBScore;
    loserSeriesScore = winnerSlot === 'teamA' ? clinch.teamBScore : clinch.teamAScore;
  } else if (clinch.teamBScore > clinch.teamAScore) {
    winnerSlot = 'teamB';
    winnerSeriesScore = clinch.teamBScore;
    loserSeriesScore = clinch.teamAScore;
  } else if (clinch.teamAScore > clinch.teamBScore) {
    winnerSlot = 'teamA';
    winnerSeriesScore = clinch.teamAScore;
    loserSeriesScore = clinch.teamBScore;
  } else if (teamB.roundScore > teamA.roundScore) {
    winnerSlot = 'teamB';
    winnerSeriesScore = matchConfig.seriesFormat === 'BO1' ? 1 : clinch.teamBScore;
    loserSeriesScore = clinch.teamAScore;
  } else {
    winnerSlot = 'teamA';
    winnerSeriesScore =
      matchConfig.seriesFormat === 'BO1' && teamA.roundScore > teamB.roundScore
        ? 1
        : clinch.teamAScore;
    loserSeriesScore = clinch.teamBScore;
  }

  const winnerTeam = winnerSlot === 'teamA' ? teamA : teamB;
  const loserTeam = winnerSlot === 'teamA' ? teamB : teamA;

  const scoreString = `${winnerSeriesScore} - ${loserSeriesScore}`;
  const stageText = `${activeFixture?.stageGroup ?? ''} ${activeFixture?.stageSubtitle ?? ''}`
    .trim()
    .toUpperCase();
  const isGrandFinal =
    (stageText.includes('GRAND') || stageText.includes('FINAL')) &&
    !stageText.includes('SEMI') &&
    !stageText.includes('QUARTER');

  let clinchBadgeText: string;
  if (clinch.isForfeit) {
    clinchBadgeText = `${scoreString} WIN • ${clinch.forfeitLabel}`;
  } else if (isGrandFinal) {
    clinchBadgeText = `SERIES CHAMPIONS • ${scoreString}`;
  } else if (winnerSeriesScore > 0 || loserSeriesScore > 0) {
    clinchBadgeText =
      loserSeriesScore === 0
        ? `${scoreString} WIN`
        : `SERIES WIN • ${scoreString}`;
  } else {
    clinchBadgeText = 'SERIES WIN';
  }

  const opponentLabel = (loserTeam.meta.name || loserTeam.meta.shortName || 'OPPONENT')
    .trim()
    .toUpperCase();
  const stagePrefix = (activeFixture?.stageSubtitle || activeFixture?.stageGroup || '')
    .trim()
    .toUpperCase();
  const matchContextLabel = stagePrefix
    ? `${stagePrefix} • ${matchConfig.seriesFormat} VS ${opponentLabel}`
    : `${matchConfig.seriesFormat} SERIES VS ${opponentLabel}`;

  return {
    winnerSlot,
    winnerTeam,
    loserTeam,
    winnerSeriesScore,
    loserSeriesScore,
    clinchBadgeText,
    matchContextLabel,
    isForfeit: clinch.isForfeit,
  };
}
