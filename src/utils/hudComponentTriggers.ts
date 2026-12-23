import type { HudTriggerComponentId, OverlayFlags } from '../types/stagex';
import { HUD_CUBIC_IN, HUD_CUBIC_OUT } from './hudEasingPresets';

export const PLAYER_CARD_ENTRY_DELAY_STEP_MS = 75;
export const PLAYER_CARD_ENTRY_DURATION_MS = 480;
export const PLAYER_CARD_EXIT_DURATION_MS = 360;
export const HUD_COMPONENT_TRIGGER_DURATION_MS = 450;
export const HUD_COMPONENT_TRIGGER_EASE = HUD_CUBIC_OUT;
export const HUD_COMPONENT_TRIGGER_EXIT_EASE = HUD_CUBIC_IN;

export interface PlayerCardRowEntryTransition {
  durationMs: number;
  delayMs: number;
}

export function computePlayerCardRowEntryTransition({
  rowIndex,
  isConcealed,
  skipEntranceTransition,
  stepDelayMs = PLAYER_CARD_ENTRY_DELAY_STEP_MS,
  entryDurationMs = PLAYER_CARD_ENTRY_DURATION_MS,
  exitDurationMs = PLAYER_CARD_EXIT_DURATION_MS,
}: {
  rowIndex: number;
  isConcealed: boolean;
  skipEntranceTransition: boolean;
  stepDelayMs?: number;
  entryDurationMs?: number;
  exitDurationMs?: number;
}): PlayerCardRowEntryTransition {
  if (skipEntranceTransition) {
    return { durationMs: 0, delayMs: 0 };
  }
  if (isConcealed) {
    return { durationMs: exitDurationMs, delayMs: 0 };
  }
  const safeIndex = Number.isFinite(rowIndex) && rowIndex > 0 ? Math.floor(rowIndex) : 0;
  return {
    durationMs: entryDurationMs,
    delayMs: safeIndex * stepDelayMs,
  };
}

export function matchesHudComponentTrigger(
  triggerTarget: HudTriggerComponentId | undefined,
  component: Exclude<HudTriggerComponentId, 'ALL'>,
): boolean {
  const target = triggerTarget ?? 'ALL';
  return target === 'ALL' || target === component;
}

export interface ResolvedHudComponentVisibility {
  showScoreboard: boolean;
  showPlayerCards: boolean;
  showFocusedPlayer: boolean;
  showRadar: boolean;
  showTopRightPanel: boolean;
  showKillfeed: boolean;
  showLowerThird: boolean;
}

export function resolveHudComponentVisibility(
  flags?: Partial<OverlayFlags> | null,
): ResolvedHudComponentVisibility {
  return {
    showScoreboard: flags?.showScoreboard ?? true,
    showPlayerCards: flags?.showPlayerCards ?? true,
    showFocusedPlayer: flags?.showFocusedPlayer ?? true,
    showRadar: flags?.showRadar ?? true,
    showTopRightPanel: flags?.showTopRightPanel ?? true,
    showKillfeed: flags?.showKillfeed ?? true,
    showLowerThird: flags?.showLowerThird ?? false,
  };
}

export function buildTriggerHudComponentPatch(
  prevFlags: Partial<OverlayFlags> | null | undefined,
  component: HudTriggerComponentId,
): Partial<OverlayFlags> {
  const nextNonce = Math.max(0, Math.floor(prevFlags?.hudTriggerNonce ?? 0)) + 1;
  const basePatch: Partial<OverlayFlags> = {
    hudTriggerNonce: nextNonce,
    hudTriggerTarget: component,
  };

  switch (component) {
    case 'ALL':
      return {
        ...basePatch,
        showScoreboard: true,
        showPlayerCards: true,
        showFocusedPlayer: true,
        showRadar: true,
        showTopRightPanel: true,
        showKillfeed: true,
      };
    case 'SCOREBOARD':
      return { ...basePatch, showScoreboard: true };
    case 'PLAYER_CARDS':
      return { ...basePatch, showPlayerCards: true };
    case 'FOCUSED_PLAYER':
      return { ...basePatch, showFocusedPlayer: true };
    case 'RADAR':
      return { ...basePatch, showRadar: true };
    case 'TOP_RIGHT':
      return { ...basePatch, showTopRightPanel: true };
    case 'KILLFEED':
      return { ...basePatch, showKillfeed: true };
    case 'LOWER_THIRD':
      return { ...basePatch, showLowerThird: true };
    default:
      return basePatch;
  }
}

export function buildHideAllHudComponentsPatch(): Partial<OverlayFlags> {
  return {
    showScoreboard: false,
    showPlayerCards: false,
    showFocusedPlayer: false,
    showRadar: false,
    showTopRightPanel: false,
    showKillfeed: false,
    showLowerThird: false,
  };
}
