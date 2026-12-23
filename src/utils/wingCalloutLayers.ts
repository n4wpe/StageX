import type { TeamSide } from '../types/stagex';
import {
  getWingCalloutSlideEasing,
  WING_CALLOUT_SLIDE_DURATION_MS,
} from './stagexLogic';

export type WingCalloutKind = 'matchpoint' | 'timeout' | 'planting' | 'defusing' | 'win';

export interface WingCalloutState {
  kind: WingCalloutKind;
  alias: string;
  subtitle: string;
  sideColor: string;
  teamSide?: TeamSide;
  hasKit?: boolean;
}

export interface WingCalloutLayerStackState {
  matchpoint: WingCalloutState | null;
  timeout: WingCalloutState | null;
  planting: WingCalloutState | null;
  defusing: WingCalloutState | null;
  win: WingCalloutState | null;
}

export type WingCalloutLayerAnimPhase =
  | 'hidden'
  | 'visible'
  | 'exiting'
  | 'covered_hold';

export const WING_CALLOUT_LAYER_ORDER: readonly WingCalloutKind[] = [
  'matchpoint',
  'timeout',
  'planting',
  'defusing',
  'win',
] as const;

export const WING_CALLOUT_LAYER_Z_INDEX: Record<WingCalloutKind, number> = {
  matchpoint: 2,
  timeout: 3,
  planting: 4,
  defusing: 5,
  win: 6,
};

export interface WingCalloutLayerTransitionInput {
  isActive: boolean;
  coveredByHigherLayer: boolean;
}

export interface WingCalloutLayerTransitionPlan {
  nextPhase: WingCalloutLayerAnimPhase;
  needsRevealRaf: boolean;
  scheduleHoldReset: boolean;
  scheduleExitHidden: boolean;
}

export function isHigherWingCalloutActive(
  kind: WingCalloutKind,
  stack: WingCalloutLayerStackState,
): boolean {
  switch (kind) {
    case 'matchpoint':
      return Boolean(stack.timeout || stack.planting || stack.defusing || stack.win);
    case 'timeout':
      return Boolean(stack.planting || stack.defusing || stack.win);
    case 'planting':
      return Boolean(stack.defusing || stack.win);
    case 'defusing':
      return Boolean(stack.win);
    case 'win':
      return false;
  }
}

export function resolveNextWingCalloutLayerPhase(
  currentPhase: WingCalloutLayerAnimPhase,
  input: WingCalloutLayerTransitionInput,
): WingCalloutLayerTransitionPlan {
  if (input.isActive) {
    if (currentPhase === 'hidden') {
      return {
        nextPhase: 'hidden',
        needsRevealRaf: true,
        scheduleHoldReset: false,
        scheduleExitHidden: false,
      };
    }
    return {
      nextPhase: 'visible',
      needsRevealRaf: false,
      scheduleHoldReset: false,
      scheduleExitHidden: false,
    };
  }

  if (
    input.coveredByHigherLayer &&
    (currentPhase === 'visible' || currentPhase === 'covered_hold')
  ) {
    return {
      nextPhase: 'covered_hold',
      needsRevealRaf: false,
      scheduleHoldReset: true,
      scheduleExitHidden: false,
    };
  }

  if (
    currentPhase === 'visible' ||
    currentPhase === 'covered_hold' ||
    currentPhase === 'exiting'
  ) {
    return {
      nextPhase: 'exiting',
      needsRevealRaf: false,
      scheduleHoldReset: false,
      scheduleExitHidden: true,
    };
  }

  return {
    nextPhase: 'hidden',
    needsRevealRaf: false,
    scheduleHoldReset: false,
    scheduleExitHidden: false,
  };
}

export function computeWingCalloutLayerSlideStyle(
  phase: WingCalloutLayerAnimPhase,
  align: 'left' | 'right',
): {
  shown: boolean;
  transform: string;
  transitionDuration: string;
  transitionTimingFunction: string;
} {
  const hiddenSlideX = align === 'left' ? '100%' : '-100%';
  const shown = phase === 'visible' || phase === 'covered_hold';
  return {
    shown,
    transform: shown
      ? 'translate3d(0%, 0, 0)'
      : `translate3d(${hiddenSlideX}, 0, 0)`,
    transitionDuration:
      phase === 'hidden' ? '0ms' : `${WING_CALLOUT_SLIDE_DURATION_MS}ms`,
    transitionTimingFunction: getWingCalloutSlideEasing(shown),
  };
}

export interface BuildWingCalloutLayerStackInput {
  winsRound: boolean;
  isActivelyPlanting: boolean;
  isActivelyDefusing: boolean;
  teamSide: TeamSide;
  sideColor: string;
  planterAlias: string;
  defuserAlias: string;
  defuserHasKit: boolean;
  tacticalTimeout?: { topLine: string; bottomLine: string } | null;
  matchPoint: { labelTop: string; labelBottom: string } | null;
}

export function buildWingCalloutLayerStack(
  input: BuildWingCalloutLayerStackInput,
): WingCalloutLayerStackState {
  const win: WingCalloutState | null = input.winsRound
    ? {
        kind: 'win',
        alias: 'WINS THE',
        subtitle: 'ROUND',
        sideColor: input.sideColor,
        teamSide: input.teamSide,
      }
    : null;

  const planting: WingCalloutState | null =
    !input.winsRound && input.isActivelyPlanting && input.teamSide === 'T'
      ? {
          kind: 'planting',
          alias: input.planterAlias.toUpperCase(),
          subtitle: 'IS PLANTING',
          sideColor: input.sideColor,
          teamSide: 'T',
        }
      : null;

  const defusing: WingCalloutState | null =
    !input.winsRound && input.isActivelyDefusing && input.teamSide === 'CT'
      ? {
          kind: 'defusing',
          alias: input.defuserAlias.toUpperCase(),
          subtitle: 'IS DEFUSING',
          sideColor: input.sideColor,
          teamSide: 'CT',
          hasKit: input.defuserHasKit,
        }
      : null;

  const timeout: WingCalloutState | null =
    !win && !planting && !defusing && input.tacticalTimeout
      ? {
          kind: 'timeout',
          alias: input.tacticalTimeout.topLine,
          subtitle: input.tacticalTimeout.bottomLine,
          sideColor: input.sideColor,
          teamSide: input.teamSide,
        }
      : null;

  const matchpoint: WingCalloutState | null =
    !win && !planting && !defusing && !timeout && input.matchPoint
      ? {
          kind: 'matchpoint',
          alias: input.matchPoint.labelTop,
          subtitle: input.matchPoint.labelBottom,
          sideColor: input.sideColor,
          teamSide: input.teamSide,
        }
      : null;

  return {
    matchpoint,
    timeout,
    planting,
    defusing,
    win,
  };
}

export interface ResolveRoundWinWingsInput {
  leftTeamSide: TeamSide;
  rightTeamSide: TeamSide;
  isMatchEndHold: boolean;
  isMatchEndRetracting: boolean;
  isMatchEndBanner: boolean;
  matchEndRoundWinSide: 'left' | 'right' | null;
  previewRoundWinSide: 'left' | 'right' | null;
  isRoundOver: boolean;
  winTeam: TeamSide | string | null | undefined;
  isDefusedLive: boolean;
  isExplodedLive: boolean;
  winReason?: string | null;
}

export interface ResolveRoundWinWingsResult {
  winningWing: 'left' | 'right' | null;
  winningTeamSide: TeamSide | null;
  leftWinsRound: boolean;
  rightWinsRound: boolean;
}

/**
 * Resolves at most ONE winning scoreboard wing ('left' | 'right' | null) so
 * "WINS THE ROUND" can never slide out on both teams simultaneously during
 * bomb defusals, explosions, side swaps, conflicting GSI fields, or previews.
 */
export function resolveRoundWinWings(
  input: ResolveRoundWinWingsInput,
): ResolveRoundWinWingsResult {
  if (input.isMatchEndHold) {
    const wing =
      input.matchEndRoundWinSide === 'left' || input.matchEndRoundWinSide === 'right'
        ? input.matchEndRoundWinSide
        : null;
    const winningTeamSide =
      wing === 'left'
        ? input.leftTeamSide
        : wing === 'right'
        ? input.rightTeamSide
        : null;
    return {
      winningWing: wing,
      winningTeamSide,
      leftWinsRound: wing === 'left',
      rightWinsRound: wing === 'right',
    };
  }

  if (input.isMatchEndRetracting || input.isMatchEndBanner) {
    return {
      winningWing: null,
      winningTeamSide: null,
      leftWinsRound: false,
      rightWinsRound: false,
    };
  }

  if (input.previewRoundWinSide === 'left' || input.previewRoundWinSide === 'right') {
    return {
      winningWing: input.previewRoundWinSide,
      winningTeamSide:
        input.previewRoundWinSide === 'left' ? input.leftTeamSide : input.rightTeamSide,
      leftWinsRound: input.previewRoundWinSide === 'left',
      rightWinsRound: input.previewRoundWinSide === 'right',
    };
  }

  const normalizedReason = (input.winReason ?? '').trim().toLowerCase();
  const hasExplicitWinTeam = input.winTeam === 'CT' || input.winTeam === 'T';

  let winningTeamSide: TeamSide | null = null;
  if (normalizedReason === 'bomb_defused' && !input.isExplodedLive) {
    winningTeamSide = 'CT';
  } else if (normalizedReason === 'bomb_exploded' && !input.isDefusedLive) {
    winningTeamSide = 'T';
  } else if (input.isDefusedLive && !input.isExplodedLive) {
    winningTeamSide = 'CT';
  } else if (input.isExplodedLive && !input.isDefusedLive) {
    winningTeamSide = 'T';
  } else if (input.isRoundOver && hasExplicitWinTeam) {
    winningTeamSide = input.winTeam as TeamSide;
  }

  if (!winningTeamSide) {
    return {
      winningWing: null,
      winningTeamSide: null,
      leftWinsRound: false,
      rightWinsRound: false,
    };
  }

  let winningWing: 'left' | 'right' | null = null;
  if (input.leftTeamSide === winningTeamSide && input.rightTeamSide !== winningTeamSide) {
    winningWing = 'left';
  } else if (input.rightTeamSide === winningTeamSide && input.leftTeamSide !== winningTeamSide) {
    winningWing = 'right';
  } else if (input.leftTeamSide === winningTeamSide) {
    // Defensive guard if malformed state ever assigns both sides identically
    winningWing = 'left';
  }

  return {
    winningWing,
    winningTeamSide: winningWing ? winningTeamSide : null,
    leftWinsRound: winningWing === 'left',
    rightWinsRound: winningWing === 'right',
  };
}

export interface ResolveActiveBombWingStatesInput {
  isMatchEndActive: boolean;
  hasRoundWinCallout: boolean;
  isRoundOver: boolean;
  isDefusedLive: boolean;
  isExplodedLive: boolean;
  isPreviewPlanting: boolean;
  isPreviewDefusing: boolean;
  isPlanting: boolean;
  isPlanted: boolean;
  isDefusing: boolean;
}

export interface ResolveActiveBombWingStatesResult {
  isActivelyPlanting: boolean;
  isActivelyDefusing: boolean;
  isBombPlantedLive: boolean;
}

/**
 * Guarantees active planting / defusing wing callouts are suppressed during
 * round-win or match-end celebrations and never slide out on both wings at once.
 */
export function resolveActiveBombWingStates(
  input: ResolveActiveBombWingStatesInput,
): ResolveActiveBombWingStatesResult {
  if (input.isMatchEndActive || input.hasRoundWinCallout) {
    return {
      isActivelyPlanting: false,
      isActivelyDefusing: false,
      isBombPlantedLive: false,
    };
  }

  const canShowLiveBombState =
    !input.isRoundOver && !input.isDefusedLive && !input.isExplodedLive;

  const isActivelyDefusing =
    input.isPreviewDefusing || (canShowLiveBombState && input.isDefusing);
  const isActivelyPlanting =
    !isActivelyDefusing &&
    (input.isPreviewPlanting || (canShowLiveBombState && input.isPlanting));
  const isBombPlantedLive =
    canShowLiveBombState &&
    (input.isPlanted || input.isDefusing || input.isPreviewDefusing);

  return {
    isActivelyPlanting,
    isActivelyDefusing,
    isBombPlantedLive,
  };
}

