import { useEffect, useRef, useState } from 'react';
import type { HudTriggerComponentId } from '../../types/stagex';
import { matchesHudComponentTrigger } from '../../utils/hudComponentTriggers';
import { triggerUnthrottledReveal } from '../../utils/unthrottledTicker';

export function useHudComponentTrigger({
  isVisible,
  component,
  triggerNonce = 0,
  triggerTarget = 'ALL',
}: {
  isVisible: boolean;
  component: Exclude<HudTriggerComponentId, 'ALL'>;
  triggerNonce?: number;
  triggerTarget?: HudTriggerComponentId;
}): {
  isConcealed: boolean;
  skipTransition: boolean;
  triggerKey: number;
} {
  const prevVisibleRef = useRef(isVisible);
  const prevNonceRef = useRef(triggerNonce);
  const cancelRevealRef = useRef<(() => void) | null>(null);

  const [replayingConcealed, setReplayingConcealed] = useState(false);
  const [skipTransition, setSkipTransition] = useState(false);
  const [triggerKey, setTriggerKey] = useState(0);

  useEffect(() => {
    const cancelReveal = () => {
      if (cancelRevealRef.current) {
        cancelRevealRef.current();
        cancelRevealRef.current = null;
      }
    };

    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = isVisible;

    const nonceChanged = triggerNonce !== prevNonceRef.current;
    prevNonceRef.current = triggerNonce;

    if (!isVisible) {
      cancelReveal();
      setSkipTransition(false);
      setReplayingConcealed(false);
      return undefined;
    }

    const triggeredThisComponent =
      nonceChanged && triggerNonce > 0 && matchesHudComponentTrigger(triggerTarget, component);

    if (triggeredThisComponent) {
      setTriggerKey((k) => k + 1);
      if (wasVisible) {
        cancelReveal();
        setSkipTransition(true);
        setReplayingConcealed(true);
        cancelRevealRef.current = triggerUnthrottledReveal(() => {
          cancelRevealRef.current = null;
          setSkipTransition(false);
          setReplayingConcealed(false);
        }, 20);
      }
    }

    return cancelReveal;
  }, [isVisible, component, triggerNonce, triggerTarget]);

  return {
    isConcealed: !isVisible || replayingConcealed,
    skipTransition,
    triggerKey,
  };
}
