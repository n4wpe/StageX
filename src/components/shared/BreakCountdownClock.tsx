import React, { useEffect, useState } from 'react';
import type { BreakTimerState } from '../../types/stagex';
import { computeBreakRemainingSeconds, formatCountdown } from '../../utils/stagexLogic';
import { subscribeUnthrottledInterval } from '../../utils/unthrottledTicker';

interface BreakCountdownClockProps {
  timer: Pick<BreakTimerState, 'isRunning' | 'startedAtMs' | 'pausedRemainingSeconds'>;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
}

export const BreakCountdownClock = React.memo(function BreakCountdownClock({
  timer,
  className,
  style,
  testId,
}: BreakCountdownClockProps) {
  const [remaining, setRemaining] = useState<number>(() =>
    computeBreakRemainingSeconds(timer, Date.now()),
  );

  useEffect(() => {
    setRemaining(computeBreakRemainingSeconds(timer, Date.now()));
    if (!timer.isRunning || timer.startedAtMs === null) {
      return;
    }

    return subscribeUnthrottledInterval(() => {
      setRemaining(computeBreakRemainingSeconds(timer, Date.now()));
    }, 250);
  }, [timer.isRunning, timer.startedAtMs, timer.pausedRemainingSeconds]);

  return (
    <span data-testid={testId} style={style} className={className}>
      {formatCountdown(remaining)}
    </span>
  );
});
