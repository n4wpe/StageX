import { useEffect, useRef, useState } from 'react';
import { useStageX } from '../context/StageXContext';
import type { TacticalTimeoutState, TimeoutCallingSide } from '../types/stagex';
import { scheduleUnthrottledTimeout } from './unthrottledTicker';
import { HUD_CUBIC_IN, HUD_CUBIC_OUT } from './hudEasingPresets';

export const TIMEOUT_SMOOTH_EASE = HUD_CUBIC_OUT;
export const TIMEOUT_EXIT_EASE = HUD_CUBIC_IN;

// Smooth HUD exit/return choreography timings
export const HUD_HIDE_DURATION_MS = 450;
export const HUD_RETURN_DELAY_MS = 120;
export const HUD_RETURN_SETTLE_MS = HUD_RETURN_DELAY_MS + HUD_HIDE_DURATION_MS + 40;

// Tactical Timeout layered takeover timings (Dock -> Match Header -> Floating Callout, 100ms staggers)
export const TIMEOUT_LAYER_ENTER_DURATION_MS = 500;
export const TIMEOUT_LAYER_EXIT_DURATION_MS = 420;

export const TIMEOUT_DOCK_ENTER_DELAY_MS = 80;
export const TIMEOUT_HEADER_ENTER_DELAY_MS = 180;
export const TIMEOUT_CALLOUT_ENTER_DELAY_MS = 280;

export const TIMEOUT_CALLOUT_EXIT_DELAY_MS = 0;
export const TIMEOUT_HEADER_EXIT_DELAY_MS = 90;
export const TIMEOUT_DOCK_EXIT_DELAY_MS = 180;

export const TIMEOUT_UNMOUNT_GRACE_MS =
  TIMEOUT_DOCK_EXIT_DELAY_MS + TIMEOUT_LAYER_EXIT_DURATION_MS + 40;

export function resolveGsiTimeoutSide(
  phaseCountdownType?: string | null,
  roundPhase?: string | null,
): TimeoutCallingSide | null {
  const phaseType = (phaseCountdownType ?? '').trim().toLowerCase();
  const roundType = (roundPhase ?? '').trim().toLowerCase();

  if (
    phaseType === 'admin_pause' ||
    phaseType === 'admin_paused' ||
    roundType === 'admin_pause' ||
    roundType === 'admin_paused'
  ) {
    return 'ADMIN_PAUSE';
  }
  if (
    phaseType === 'paused' ||
    phaseType === 'pause' ||
    roundType === 'paused' ||
    roundType === 'pause'
  ) {
    return 'PAUSED';
  }
  if (phaseType === 'timeout_ct' || roundType === 'timeout_ct') {
    return 'CT';
  }
  if (phaseType === 'timeout_t' || roundType === 'timeout_t') {
    return 'T';
  }
  return null;
}

export function isTimeoutTakeoverActive(
  timeoutState: Pick<TacticalTimeoutState, 'isActive'> | null | undefined,
  round: { phase?: string | null; phaseCountdownType?: string | null } | null | undefined,
): boolean {
  if (timeoutState?.isActive) return true;
  return resolveGsiTimeoutSide(round?.phaseCountdownType, round?.phase) !== null;
}

export function resolveTimeoutCalloutWing(
  callingSide: TimeoutCallingSide | null | undefined,
  rightTeamSide: 'CT' | 'T',
): 'left' | 'right' {
  if (
    callingSide &&
    callingSide !== 'PAUSED' &&
    callingSide !== 'ADMIN_PAUSE' &&
    callingSide === rightTeamSide
  ) {
    return 'right';
  }
  return 'left';
}

export interface TimeoutHudTransitionConfig {
  durationMs: number;
  delayMs: number;
  easing: string;
}

export function computeTimeoutHudTransition(
  standardHudHidden: boolean,
  standardHudReturnDelayMs: number,
): TimeoutHudTransitionConfig {
  return {
    durationMs: HUD_HIDE_DURATION_MS,
    delayMs: standardHudHidden ? 0 : standardHudReturnDelayMs,
    easing: standardHudHidden ? TIMEOUT_EXIT_EASE : TIMEOUT_SMOOTH_EASE,
  };
}

export interface TimeoutHudChoreographyState {
  isTimeoutActive: boolean;
  standardHudHidden: boolean;
  standardHudReturnDelayMs: number;
}

export function useTimeoutHudChoreography(): TimeoutHudChoreographyState {
  const { timeoutState, live, overlayFlags } = useStageX();
  const isPauseBugManualActive =
    Boolean(overlayFlags.pauseBugMode) && overlayFlags.pauseBugMode !== 'OFF';
  const isTimeoutActive =
    isTimeoutTakeoverActive(timeoutState, live.round) || isPauseBugManualActive;

  const prevActiveRef = useRef<boolean>(isTimeoutActive);
  const cancelReturnTimerRef = useRef<(() => void) | null>(null);
  const [isReturningFromTimeout, setIsReturningFromTimeout] = useState(false);

  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = isTimeoutActive;

    if (isTimeoutActive) {
      if (cancelReturnTimerRef.current) {
        cancelReturnTimerRef.current();
        cancelReturnTimerRef.current = null;
      }
      setIsReturningFromTimeout(false);
      return;
    }

    if (wasActive && !isTimeoutActive) {
      setIsReturningFromTimeout(true);
      if (cancelReturnTimerRef.current) {
        cancelReturnTimerRef.current();
      }
      cancelReturnTimerRef.current = scheduleUnthrottledTimeout(() => {
        cancelReturnTimerRef.current = null;
        setIsReturningFromTimeout(false);
      }, HUD_RETURN_SETTLE_MS);
    }
  }, [isTimeoutActive]);

  useEffect(() => {
    return () => {
      if (cancelReturnTimerRef.current) {
        cancelReturnTimerRef.current();
        cancelReturnTimerRef.current = null;
      }
    };
  }, []);

  return {
    isTimeoutActive,
    standardHudHidden: isTimeoutActive,
    standardHudReturnDelayMs: !isTimeoutActive && isReturningFromTimeout ? HUD_RETURN_DELAY_MS : 0,
  };
}
