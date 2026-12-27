import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { postCs2ConsoleCommand } from '../../services/cs2CommandClient';
import { hexWithOpacityPct, resolveHudTheme } from '../../utils/hudTheme';
import { clampHostTimescale } from '../../utils/stagexLogic';
import { HudComponentAnchor } from './HudComponentAnchor';

export const OVERLAY_DEMO_TIMESCALE_PRESETS: readonly number[] = [0.25, 0.5, 1, 2, 4, 8];

const SMART_OBSERVER_STORAGE_KEY = 'stagex_smart_observer_config_v3';

export function stepOverlayDemoTimescale(currentScale: number, direction: -1 | 1): number {
  const safe = clampHostTimescale(currentScale, 1);
  if (direction > 0) {
    for (const preset of OVERLAY_DEMO_TIMESCALE_PRESETS) {
      if (preset > safe + 0.004) return preset;
    }
    return OVERLAY_DEMO_TIMESCALE_PRESETS[OVERLAY_DEMO_TIMESCALE_PRESETS.length - 1];
  }
  for (let i = OVERLAY_DEMO_TIMESCALE_PRESETS.length - 1; i >= 0; i -= 1) {
    const preset = OVERLAY_DEMO_TIMESCALE_PRESETS[i];
    if (preset < safe - 0.004) return preset;
  }
  return OVERLAY_DEMO_TIMESCALE_PRESETS[0];
}

export function formatOverlayTimescaleLabel(scale: number): string {
  const clamped = clampHostTimescale(scale, 1);
  if (Math.abs(clamped - Math.round(clamped)) < 0.004) {
    return `${Math.round(clamped)}x`;
  }
  return `${Number(clamped.toFixed(2))}x`;
}

function readSavedCommandEndpoint(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(SMART_OBSERVER_STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { commandEndpoint?: unknown } | null;
    if (typeof parsed?.commandEndpoint === 'string' && parsed.commandEndpoint.trim()) {
      return parsed.commandEndpoint.trim();
    }
  } catch {
    // Ignore storage read errors
  }
  return undefined;
}

/**
 * Clickable `demo_timescale` control panel rendered strictly inside the Electron Open Overlay
 * (`overlay=true`). Anchored at the exact `top-[86px]` `314px × 50px` slot directly underneath
 * TopScoreboard where the Freezetime Equipment Value / Loss Bonus panel normally sits.
 * Never rendered on OBS Browser Source (`/hud?obs=true`) or `/hud` preview.
 */
export const OverlayDemoTimescalePanel: React.FC = () => {
  const { live, branding } = useStageX();
  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);
  const liveTimescale = clampHostTimescale(live.round.hostTimescale, 1);

  const [optimisticScale, setOptimisticScale] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [dispatchFlash, setDispatchFlash] = useState<'idle' | 'ok' | 'error'>('idle');
  const [overlayInteractive, setOverlayInteractive] = useState(false);
  const flashTimerRef = useRef<number | null>(null);
  const optimisticTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const bridge = window.stagexDesktop;
    if (!bridge) return undefined;
    let active = true;
    void bridge.getHudOverlayState?.().then((state) => {
      if (active && state) {
        setOverlayInteractive(Boolean(state.interactive));
      }
    });
    const unsubscribe = bridge.onHudOverlayStateChange?.((state) => {
      setOverlayInteractive(Boolean(state.interactive));
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const effectiveScale = optimisticScale ?? liveTimescale;

  useEffect(() => {
    setOptimisticScale(null);
  }, [liveTimescale]);

  useEffect(() => {
    return () => {
      // Always restore click-through if the overlay panel unmounts while hovered
      window.stagexDesktop?.setOverlayIgnoreMouseEvents?.(true);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      if (optimisticTimerRef.current !== null) window.clearTimeout(optimisticTimerRef.current);
    };
  }, []);

  const triggerFlash = useCallback((kind: 'ok' | 'error') => {
    setDispatchFlash(kind);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setDispatchFlash('idle');
      flashTimerRef.current = null;
    }, kind === 'error' ? 900 : 320);
  }, []);

  const dispatchDemoCommand = useCallback(
    async (cmd: string) => {
      const endpointUrl = readSavedCommandEndpoint();
      const res = await postCs2ConsoleCommand(cmd, {
        endpointUrl,
        source: 'overlay-demo-timescale',
      });
      triggerFlash(res.ok ? 'ok' : 'error');
      return res;
    },
    [triggerFlash],
  );

  const handleSelectTimescale = useCallback(
    (nextScale: number) => {
      const clamped = clampHostTimescale(nextScale, 1);
      setOptimisticScale(clamped);
      if (isPaused) setIsPaused(false);
      if (optimisticTimerRef.current !== null) {
        window.clearTimeout(optimisticTimerRef.current);
      }
      optimisticTimerRef.current = window.setTimeout(() => {
        setOptimisticScale(null);
        optimisticTimerRef.current = null;
      }, 2500);
      void dispatchDemoCommand(`demo_timescale ${clamped}`);
    },
    [dispatchDemoCommand, isPaused],
  );

  const handleTogglePause = useCallback(() => {
    setIsPaused((prev) => !prev);
    void dispatchDemoCommand('demo_togglepause');
  }, [dispatchDemoCommand]);

  const handleMouseEnter = useCallback(() => {
    if (!overlayInteractive) {
      window.stagexDesktop?.setOverlayIgnoreMouseEvents?.(false);
    }
  }, [overlayInteractive]);

  const handleMouseLeave = useCallback(() => {
    if (!overlayInteractive) {
      window.stagexDesktop?.setOverlayIgnoreMouseEvents?.(true);
    }
  }, [overlayInteractive]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (Math.abs(e.deltaY) < 4) return;
      e.preventDefault();
      const next = stepOverlayDemoTimescale(effectiveScale, e.deltaY < 0 ? 1 : -1);
      if (Math.abs(next - effectiveScale) >= 0.004) {
        handleSelectTimescale(next);
      }
    },
    [effectiveScale, handleSelectTimescale],
  );

  const panelBgColor = hexWithOpacityPct(
    hudTheme.cardSurfaceColor,
    Math.max(hudTheme.overlaysBgOpacity, 92),
    0.94,
  );

  const borderColor =
    dispatchFlash === 'error'
      ? 'rgba(244, 63, 94, 0.85)'
      : dispatchFlash === 'ok'
      ? 'rgba(56, 189, 248, 0.7)'
      : overlayInteractive
      ? 'rgba(56, 189, 248, 0.85)'
      : 'rgba(255, 255, 255, 0.14)';

  const isNonStandardSpeed = Math.abs(effectiveScale - 1) >= 0.004;

  return (
    <HudComponentAnchor anchor="top-center" zIndex={35}>
      <div
        data-testid="overlay-demo-timescale-slot"
        className="pointer-events-none absolute top-[86px] left-1/2 z-[35] flex w-[314px] -translate-x-1/2 flex-col select-none"
      >
        {/* Transparent 2px Top Separator Strip (matches Equip Value / Loss Bonus panel) */}
        <div className="h-[2px] w-full shrink-0 bg-transparent" />

        {/* Interactive 314px x 48px Broadcast Control Bar */}
        <div
          data-testid="overlay-demo-timescale-panel"
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onWheel={handleWheel}
          style={{
            width: '314px',
            height: '48px',
            backgroundColor: panelBgColor,
            borderColor,
          }}
          className="font-calps pointer-events-auto flex flex-col overflow-hidden rounded-[5px] border shadow-[0_6px_18px_rgba(0,0,0,0.45)] transition-colors duration-150"
        >
          {/* Row 1: Speed Readout + Step / Pause / Reset Controls */}
          <div className="flex h-[21px] shrink-0 items-center justify-between px-[7px]">
            <div className="flex items-center gap-[5px] min-w-0">
              <span className="text-[9.5px] font-bold uppercase tracking-[0.09em] text-white/65 leading-none">
                DEMO SPEED
              </span>
              <span
                data-testid="overlay-demo-timescale-readout"
                className={`text-[11px] font-bold tabular-nums leading-none ${
                  isPaused
                    ? 'text-amber-400'
                    : isNonStandardSpeed
                    ? 'text-sky-400'
                    : 'text-white'
                }`}
              >
                {isPaused ? 'PAUSED' : formatOverlayTimescaleLabel(effectiveScale)}
              </span>
            </div>

            <div className="flex items-center gap-[3px]">
              <button
                type="button"
                data-testid="overlay-demo-timescale-step-down"
                onClick={() => handleSelectTimescale(stepOverlayDemoTimescale(effectiveScale, -1))}
                title="Slower demo_timescale"
                aria-label="Decrease demo speed"
                className="flex h-[16px] w-[18px] items-center justify-center rounded-[3px] bg-white/10 text-white/85 hover:bg-white/20 hover:text-white active:scale-95 cursor-pointer transition-colors"
              >
                <Minus className="h-[10px] w-[10px]" />
              </button>
              <button
                type="button"
                data-testid="overlay-demo-timescale-pause"
                onClick={handleTogglePause}
                title="demo_togglepause"
                aria-label={isPaused ? 'Resume demo' : 'Pause demo'}
                className={`flex h-[16px] items-center justify-center gap-[2px] rounded-[3px] px-[5px] text-[9px] font-bold uppercase tracking-[0.04em] active:scale-95 cursor-pointer transition-colors ${
                  isPaused
                    ? 'bg-amber-500 text-[#0B0E14] hover:bg-amber-400'
                    : 'bg-white/10 text-white/90 hover:bg-white/20 hover:text-white'
                }`}
              >
                {isPaused ? <Play className="h-[9px] w-[9px]" /> : <Pause className="h-[9px] w-[9px]" />}
              </button>
              <button
                type="button"
                data-testid="overlay-demo-timescale-reset"
                onClick={() => handleSelectTimescale(1)}
                title="demo_timescale 1"
                aria-label="Reset demo speed to 1x"
                className="flex h-[16px] w-[18px] items-center justify-center rounded-[3px] bg-white/10 text-white/85 hover:bg-white/20 hover:text-white active:scale-95 cursor-pointer transition-colors"
              >
                <RotateCcw className="h-[9px] w-[9px]" />
              </button>
              <button
                type="button"
                data-testid="overlay-demo-timescale-step-up"
                onClick={() => handleSelectTimescale(stepOverlayDemoTimescale(effectiveScale, 1))}
                title="Faster demo_timescale"
                aria-label="Increase demo speed"
                className="flex h-[16px] w-[18px] items-center justify-center rounded-[3px] bg-white/10 text-white/85 hover:bg-white/20 hover:text-white active:scale-95 cursor-pointer transition-colors"
              >
                <Plus className="h-[10px] w-[10px]" />
              </button>
            </div>
          </div>

          {/* Subtle 1px Center Divider (matches Equip Value / Loss Bonus panel) */}
          <div className="mx-[8px] h-[1px] shrink-0 bg-white/10" />

          {/* Row 2: 6 One-Click Speed Presets */}
          <div className="grid flex-1 grid-cols-6 gap-[3px] px-[6px] py-[3px]">
            {OVERLAY_DEMO_TIMESCALE_PRESETS.map((preset) => {
              const isActive = !isPaused && Math.abs(effectiveScale - preset) < 0.004;
              return (
                <button
                  key={preset}
                  type="button"
                  data-testid={`overlay-demo-timescale-preset-${preset}`}
                  data-active={String(isActive)}
                  onClick={() => handleSelectTimescale(preset)}
                  title={`demo_timescale ${preset}`}
                  className={`flex items-center justify-center rounded-[3px] text-[10.5px] font-bold leading-none tabular-nums active:scale-95 cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[#0284C7] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                      : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.18] hover:text-white'
                  }`}
                >
                  {formatOverlayTimescaleLabel(preset)}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </HudComponentAnchor>
  );
};
