import React, { useEffect, useRef, useState } from 'react';
import {
  scheduleUnthrottledTimeout,
  triggerUnthrottledReveal,
} from '../../utils/unthrottledTicker';
import { HUD_CUBIC_IN, HUD_CUBIC_OUT } from '../../utils/hudEasingPresets';

export type BladeWipeDirection =
  | 'left-to-right'
  | 'right-to-left'
  | 'top-to-bottom'
  | 'bottom-to-top'
  | 'center-out';

export interface TacticalBladeWipeProps {
  /** Controls entry reveal & exit retraction; stays mounted during exit transition */
  isOpen?: boolean;
  /** Direction the tactical clip-path slices on entry (reverses sharply on exit) */
  direction?: BladeWipeDirection;
  /** Leading 2px glowing edge accent bar color (CT #00D2FF or T #FFB800) */
  accentColor?: string;
  /** Duration in ms (default 520ms with cubic-bezier(0.16, 1, 0.3, 1)) */
  durationMs?: number;
  /** Optional stagger delay in ms */
  delayMs?: number;
  /** Replay entry wipe when key changes */
  triggerKey?: string | number;
  /** Unmount children after exit retraction completes (default false keeps DOM fast) */
  unmountOnExit?: boolean;
  /** Release clip-path and overflow-hidden after entrance settles so child glows/markers at edges never clip */
  allowOverflowWhenRevealed?: boolean;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
  children: React.ReactNode;
}

const EASE_OUT_EXPO = HUD_CUBIC_OUT;

function getClosedMaskTransform(direction: BladeWipeDirection): string {
  switch (direction) {
    case 'right-to-left':
      return 'translate3d(100%, 0, 0)';
    case 'top-to-bottom':
      return 'translate3d(0, -100%, 0)';
    case 'bottom-to-top':
      return 'translate3d(0, 100%, 0)';
    case 'center-out':
      return 'scaleX(0)';
    case 'left-to-right':
    default:
      return 'translate3d(-100%, 0, 0)';
  }
}

function getClosedCounterTransform(direction: BladeWipeDirection): string {
  switch (direction) {
    case 'right-to-left':
      return 'translate3d(-100%, 0, 0)';
    case 'top-to-bottom':
      return 'translate3d(0, 100%, 0)';
    case 'bottom-to-top':
      return 'translate3d(0, -100%, 0)';
    case 'center-out':
      return 'none';
    case 'left-to-right':
    default:
      return 'translate3d(100%, 0, 0)';
  }
}

export const TacticalBladeWipe: React.FC<TacticalBladeWipeProps> = ({
  isOpen = true,
  direction = 'left-to-right',
  accentColor = '#00D2FF',
  durationMs = 520,
  delayMs = 0,
  triggerKey,
  unmountOnExit = false,
  allowOverflowWhenRevealed = false,
  className = '',
  style,
  testId,
  children,
}) => {
  const [shouldRender, setShouldRender] = useState<boolean>(isOpen);
  const [revealed, setRevealed] = useState<boolean>(false);
  const [bladeVisible, setBladeVisible] = useState<boolean>(false);
  const [overflowReleased, setOverflowReleased] = useState<boolean>(false);
  const cancelExitRef = useRef<(() => void) | null>(null);
  const cancelBladeRef = useRef<(() => void) | null>(null);
  const cancelOverflowRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (cancelExitRef.current) {
      cancelExitRef.current();
      cancelExitRef.current = null;
    }
    if (cancelBladeRef.current) {
      cancelBladeRef.current();
      cancelBladeRef.current = null;
    }
    if (cancelOverflowRef.current) {
      cancelOverflowRef.current();
      cancelOverflowRef.current = null;
    }

    if (isOpen) {
      setShouldRender(true);
      setRevealed(false);
      setBladeVisible(true);
      setOverflowReleased(false);
      const cancelReveal = triggerUnthrottledReveal(() => {
        setRevealed(true);
      });
      cancelBladeRef.current = scheduleUnthrottledTimeout(() => {
        setBladeVisible(false);
      }, durationMs + delayMs + 40);
      if (allowOverflowWhenRevealed) {
        cancelOverflowRef.current = scheduleUnthrottledTimeout(() => {
          setOverflowReleased(true);
        }, durationMs + delayMs + 20);
      }

      return () => {
        cancelReveal();
        if (cancelBladeRef.current) {
          cancelBladeRef.current();
          cancelBladeRef.current = null;
        }
        if (cancelOverflowRef.current) {
          cancelOverflowRef.current();
          cancelOverflowRef.current = null;
        }
      };
    }

    setOverflowReleased(false);
    setRevealed(false);
    setBladeVisible(true);
    cancelBladeRef.current = scheduleUnthrottledTimeout(() => {
      setBladeVisible(false);
    }, durationMs + 40);

    if (unmountOnExit) {
      cancelExitRef.current = scheduleUnthrottledTimeout(() => {
        setShouldRender(false);
      }, durationMs + 40);
    }

    return () => {
      if (cancelExitRef.current) {
        cancelExitRef.current();
        cancelExitRef.current = null;
      }
      if (cancelBladeRef.current) {
        cancelBladeRef.current();
        cancelBladeRef.current = null;
      }
      if (cancelOverflowRef.current) {
        cancelOverflowRef.current();
        cancelOverflowRef.current = null;
      }
    };
  }, [isOpen, triggerKey, durationMs, delayMs, unmountOnExit, allowOverflowWhenRevealed]);

  if (unmountOnExit && !shouldRender) {
    return null;
  }

  const bladeBarPositionStyle: React.CSSProperties =
    direction === 'left-to-right'
      ? { top: 0, bottom: 0, right: 0, width: '2px' }
      : direction === 'right-to-left'
      ? { top: 0, bottom: 0, left: 0, width: '2px' }
      : direction === 'top-to-bottom'
      ? { left: 0, right: 0, bottom: 0, height: '2px' }
      : { left: 0, right: 0, top: 0, height: '2px' };

  const shouldReleaseOverflow = allowOverflowWhenRevealed && revealed && overflowReleased;
  const isSettled = revealed && !bladeVisible;
  const activeEase = revealed ? EASE_OUT_EXPO : HUD_CUBIC_IN;
  const maskTransition = `transform ${durationMs}ms ${activeEase} ${delayMs}ms, opacity ${durationMs}ms ${activeEase} ${delayMs}ms`;

  return (
    <div
      data-testid={testId}
      data-wipe-open={String(isOpen)}
      data-wipe-direction={direction}
      style={style}
      className={`relative ${shouldReleaseOverflow ? 'overflow-visible' : 'overflow-hidden'} ${className}`}
    >
      {/* Pure GPU Counter-Translate Mask (0 clip-path) */}
      <div
        style={{
          transform: revealed
            ? direction === 'center-out'
              ? 'scaleX(1)'
              : 'translate3d(0%, 0, 0)'
            : getClosedMaskTransform(direction),
          transformOrigin: 'center center',
          opacity: revealed ? 1 : 0,
          transition: maskTransition,
          willChange: isSettled ? 'auto' : 'transform, opacity',
          backfaceVisibility: 'hidden',
        }}
        className={`relative h-full w-full ${shouldReleaseOverflow ? 'overflow-visible' : 'overflow-hidden'}`}
      >
        <div
          style={{
            transform: revealed ? 'translate3d(0%, 0, 0)' : getClosedCounterTransform(direction),
            transition:
              direction === 'center-out'
                ? undefined
                : `transform ${durationMs}ms ${activeEase} ${delayMs}ms`,
            willChange: isSettled ? 'auto' : 'transform',
            backfaceVisibility: 'hidden',
          }}
          className="h-full w-full"
        >
          {children}
        </div>

        {/* Pixel-locked 2px Leading Edge Accent Bar (strictly GPU transform/opacity) */}
        {direction !== 'center-out' && bladeVisible && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              zIndex: 50,
              opacity: bladeVisible ? 1 : 0,
              transition: `opacity 360ms ${HUD_CUBIC_OUT}`,
            }}
          >
            <div
              style={{
                position: 'absolute',
                ...bladeBarPositionStyle,
                backgroundColor: accentColor,
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
