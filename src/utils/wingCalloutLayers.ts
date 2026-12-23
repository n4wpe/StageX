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
