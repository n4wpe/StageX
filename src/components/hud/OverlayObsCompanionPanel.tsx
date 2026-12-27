import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Circle,
  Film,
  MousePointerClick,
  Play,
  Plug,
  Radio,
  RotateCcw,
  Save,
  Square,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import {
  clearObsReplayError,
  connectObsReplay,
  fetchObsReplayStatus,
  markObsReplayHighlight,
  playObsReplayClip,
  returnObsToLiveScene,
  saveObsReplayClip,
  setObsRecordActive,
  setObsReplayBufferActive,
  setObsStreamActive,
  type ObsReplayActionResponse,
  type ObsReplayClipContext,
  type ObsReplayStatus,
} from '../../services/obsReplayClient';
import { hexWithOpacityPct, resolveHudTheme } from '../../utils/hudTheme';
import { HudComponentAnchor } from './HudComponentAnchor';

function formatShortTimecode(timecode: string | null | undefined, durationMs: number): string {
  if (timecode && timecode.trim()) {
    // OBS returns HH:MM:SS.mmm — trim milliseconds for compact HUD readout
    return timecode.trim().split('.')[0];
  }
  const totalSec = Math.max(0, Math.floor((durationMs || 0) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

/**
 * Clickable OBS Companion panel rendered strictly inside the Electron Open Overlay
 * (`overlay=true`). Positioned at top-right (`top-[20px] right-[41px]`, compact `286px × 90px`)
 * in the slot vacated by the hidden Players Alive box, clearing `hud-top-right-timeout-choreo`
 * at `top: 122px`. Uses Calps Sans (`font-calps`) and never mounts on OBS Browser Source
 * (`/hud?obs=true`) or `/hud` preview.
 */
export const OverlayObsCompanionPanel: React.FC = () => {
  const { obsReplayStatus, branding, live, matchConfig } = useStageX();
  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);

  const [statusOverride, setStatusOverride] = useState<ObsReplayStatus | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [dispatchFlash, setDispatchFlash] = useState<'idle' | 'ok' | 'error'>('idle');
  const [localError, setLocalError] = useState<string | null>(null);
  const [overlayInteractive, setOverlayInteractive] = useState(false);
  const flashTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    if (!overlayInteractive) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        window.stagexDesktop?.setOverlayInteractive?.(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [overlayInteractive]);

  const effectiveStatus = useMemo<ObsReplayStatus | null>(() => {
    if (!statusOverride) return obsReplayStatus;
    if (!obsReplayStatus) return statusOverride;
    return obsReplayStatus.lastUpdatedAtMs >= statusOverride.lastUpdatedAtMs
      ? obsReplayStatus
      : statusOverride;
  }, [obsReplayStatus, statusOverride]);

  useEffect(() => {
    let active = true;
    void fetchObsReplayStatus().then((status) => {
      if (active && status) {
        setStatusOverride(status);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (
      statusOverride &&
      obsReplayStatus &&
      obsReplayStatus.lastUpdatedAtMs >= statusOverride.lastUpdatedAtMs
    ) {
      setStatusOverride(null);
    }
  }, [obsReplayStatus, statusOverride]);

  useEffect(() => {
    return () => {
      // Always restore click-through if the overlay panel unmounts while hovered
      window.stagexDesktop?.setOverlayIgnoreMouseEvents?.(true);
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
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
    }, kind === 'error' ? 1100 : 360);
  }, []);

  const buildClipContext = useCallback((): ObsReplayClipContext => {
    const focused = live.focusedSteamId64
      ? live.players.find((p) => p.steamId64 === live.focusedSteamId64)
      : undefined;
    return {
      mapName: live.map.name || matchConfig.currentMapName || undefined,
      roundNumber: typeof live.map.round === 'number' ? live.map.round + 1 : undefined,
      focusedPlayerName: focused?.name || undefined,
      focusedPlayerSlot: typeof focused?.observerSlot === 'number' ? focused.observerSlot : null,
      scoreSummary: `${live.map.ctScore} - ${live.map.tScore}`,
    };
  }, [live, matchConfig.currentMapName]);

  const runAction = useCallback(
    async (actionKey: string, runner: () => Promise<ObsReplayActionResponse>) => {
      setBusyAction(actionKey);
      try {
        const res = await runner();
        if (res.status) {
          setStatusOverride(res.status);
        }
        if (res.ok) {
          setLocalError(null);
          triggerFlash('ok');
        } else {
          setLocalError(res.error ?? 'OBS action failed.');
          triggerFlash('error');
        }
        return res;
      } finally {
        setBusyAction(null);
      }
    },
    [triggerFlash],
  );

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

  const connected = Boolean(effectiveStatus?.connected);
  const connecting = Boolean(effectiveStatus?.connecting);
  const recordActive = Boolean(effectiveStatus?.recordActive);
  const streamActive = Boolean(effectiveStatus?.streamActive);
  const bufferActive = Boolean(effectiveStatus?.replayBufferActive);
  const isShowingReplayScene = Boolean(effectiveStatus?.isShowingReplayScene);
  const hasSavedClip = Boolean(effectiveStatus?.lastSavedClip);
  const hasHighlightMark = Boolean(effectiveStatus?.activeHighlightMark);
  const activeError = localError || effectiveStatus?.lastError || null;

  const panelBgColor = hexWithOpacityPct(
    hudTheme.cardSurfaceColor,
    Math.max(hudTheme.overlaysBgOpacity, 92),
    0.94,
  );

  const borderColor =
    dispatchFlash === 'error'
      ? 'rgba(244, 63, 94, 0.85)'
      : dispatchFlash === 'ok'
      ? 'rgba(56, 189, 248, 0.72)'
      : overlayInteractive
      ? 'rgba(56, 189, 248, 0.85)'
      : recordActive || streamActive
      ? 'rgba(244, 63, 94, 0.45)'
      : 'rgba(255, 255, 255, 0.14)';

  const recLabel = recordActive
    ? `Stop ${formatShortTimecode(effectiveStatus?.recordTimecode, effectiveStatus?.recordDurationMs ?? 0)}`
    : 'Start Rec';
  const streamLabel = streamActive
    ? `Stop ${formatShortTimecode(effectiveStatus?.streamTimecode, effectiveStatus?.streamDurationMs ?? 0)}`
    : 'Start Stream';

  return (
    <>
      {overlayInteractive && (
        <div
          data-testid="overlay-interact-backdrop"
          onClick={() => window.stagexDesktop?.setOverlayInteractive?.(false)}
          className="pointer-events-auto fixed inset-0 z-[34] bg-transparent cursor-default"
          title="Click anywhere outside panels (or press Esc / Alt+I) to return to CS:GO / CS2"
        />
      )}
      <HudComponentAnchor anchor="top-right" zIndex={36}>
      <div
        data-testid="overlay-obs-companion-slot"
        className="pointer-events-none absolute top-[20px] right-[41px] z-[36] flex w-[286px] flex-col select-none"
      >
        <div
          data-testid="overlay-obs-companion-panel"
          data-interactive={String(overlayInteractive)}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          style={{
            width: '286px',
            backgroundColor: panelBgColor,
            borderColor,
          }}
          className={`font-calps pointer-events-auto flex flex-col gap-[5px] overflow-hidden rounded-[5px] border px-[8px] py-[6px] transition-colors duration-150 ${
            overlayInteractive
              ? 'shadow-[0_0_0_1px_rgba(56,189,248,0.4),0_8px_22px_rgba(0,0,0,0.55)]'
              : 'shadow-[0_6px_18px_rgba(0,0,0,0.48)]'
          }`}
        >
          {/* Row 1: Connection Status + Cursor Mode Hint + Connect */}
          <div className="flex h-[18px] items-center justify-between gap-[6px]">
            <div
              className="flex min-w-0 items-center gap-[5px]"
              title={activeError ?? (connected ? `Connected to ${effectiveStatus?.url ?? 'OBS'}` : 'OBS WebSocket disconnected')}
            >
              <span
                className={`h-[6px] w-[6px] shrink-0 rounded-full ${
                  connected
                    ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]'
                    : connecting
                    ? 'animate-pulse bg-amber-400'
                    : activeError
                    ? 'bg-rose-400'
                    : 'bg-white/35'
                }`}
              />
              <span className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-white/85 leading-none tabular-nums">
                {connected
                  ? `OBS ${effectiveStatus?.obsVersion || 'LIVE'}`
                  : connecting
                  ? 'CONNECTING'
                  : 'OBS OFFLINE'}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-[4px]">
              {overlayInteractive ? (
                <button
                  type="button"
                  data-testid="overlay-cursor-lock-btn"
                  onClick={() => window.stagexDesktop?.setOverlayInteractive?.(false)}
                  title="Return mouse & focus to CS:GO/CS2 (Esc or Alt+I)"
                  className="flex h-[18px] items-center gap-[3px] rounded-[3px] bg-sky-500 px-[5px] text-[8.5px] font-bold uppercase tracking-[0.06em] text-white hover:bg-sky-400 active:scale-95 cursor-pointer transition-colors"
                >
                  <MousePointerClick className="h-[9px] w-[9px]" />
                  <span>ESC</span>
                </button>
              ) : (
                <span
                  title="Press Alt+I while in borderless CS:GO/CS2 to unlock cursor over overlay panels"
                  className="rounded-[3px] border border-white/10 bg-white/[0.06] px-[4px] py-[2px] text-[8.5px] font-bold uppercase tracking-[0.05em] text-white/50 leading-none tabular-nums"
                >
                  Alt+I
                </span>
              )}
              {recordActive && (
                <span className="flex items-center gap-[3px] rounded-[3px] bg-rose-500/20 px-[4px] py-[2px] text-[9px] font-bold uppercase tracking-[0.06em] text-rose-300 leading-none tabular-nums">
                  <span className="h-[5px] w-[5px] animate-pulse rounded-full bg-rose-400" />
                  REC
                </span>
              )}
              {streamActive && (
                <span className="flex items-center gap-[3px] rounded-[3px] bg-red-500/20 px-[4px] py-[2px] text-[9px] font-bold uppercase tracking-[0.06em] text-red-300 leading-none tabular-nums">
                  <span className="h-[5px] w-[5px] animate-pulse rounded-full bg-red-400" />
                  LIVE
                </span>
              )}
              {!connected && (
                <button
                  type="button"
                  data-testid="overlay-obs-connect-btn"
                  disabled={busyAction !== null || connecting}
                  onClick={() => {
                    if (activeError) {
                      setLocalError(null);
                      void clearObsReplayError().catch(() => undefined);
                    }
                    void runAction('connect', () => connectObsReplay());
                  }}
                  title={activeError ?? 'Connect to OBS WebSocket'}
                  className="flex h-[18px] items-center gap-[3px] rounded-[3px] bg-sky-500/90 px-[6px] text-[9.5px] font-bold uppercase tracking-[0.06em] text-white hover:bg-sky-400 active:scale-95 disabled:opacity-50 cursor-pointer transition-colors"
                >
                  <Plug className="h-[9px] w-[9px]" />
                  {connecting ? '...' : 'Connect'}
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Start/Stop Record & Start/Stop Stream */}
          <div className="grid grid-cols-2 gap-[5px]">
            <button
              type="button"
              data-testid="overlay-obs-record-toggle-btn"
              data-active={String(recordActive)}
              disabled={!connected || busyAction !== null}
              onClick={() => void runAction('record', () => setObsRecordActive(!recordActive))}
              title={recordActive ? 'Stop OBS Recording' : 'Start OBS Recording'}
              className={`flex h-[26px] items-center justify-center gap-[4px] rounded-[4px] border px-[6px] text-[10.5px] font-bold uppercase tracking-[0.04em] leading-none tabular-nums active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer transition-colors ${
                recordActive
                  ? 'border-rose-400/70 bg-rose-600 text-white hover:bg-rose-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                  : 'border-white/15 bg-white/[0.1] text-white hover:bg-white/[0.18]'
              }`}
            >
              {recordActive ? (
                <Square className="h-[9px] w-[9px] shrink-0 fill-current" />
              ) : (
                <Circle className="h-[9px] w-[9px] shrink-0 fill-rose-400 text-rose-400" />
              )}
              <span className="truncate">{busyAction === 'record' ? '...' : recLabel}</span>
            </button>

            <button
              type="button"
              data-testid="overlay-obs-stream-toggle-btn"
              data-active={String(streamActive)}
              disabled={!connected || busyAction !== null}
              onClick={() => void runAction('stream', () => setObsStreamActive(!streamActive))}
              title={streamActive ? 'Stop OBS Stream' : 'Start OBS Stream'}
              className={`flex h-[26px] items-center justify-center gap-[4px] rounded-[4px] border px-[6px] text-[10.5px] font-bold uppercase tracking-[0.04em] leading-none tabular-nums active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer transition-colors ${
                streamActive
                  ? 'border-red-400/70 bg-red-600 text-white hover:bg-red-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                  : 'border-white/15 bg-white/[0.1] text-white hover:bg-white/[0.18]'
              }`}
            >
              {streamActive ? (
                <Square className="h-[9px] w-[9px] shrink-0 fill-current" />
              ) : (
                <Radio className="h-[10px] w-[10px] shrink-0 text-emerald-400" />
              )}
              <span className="truncate">{busyAction === 'stream' ? '...' : streamLabel}</span>
            </button>
          </div>

          {/* Row 3: Compact Replay Buffer Controls */}
          <div className="grid grid-cols-4 gap-[4px]">
            <button
              type="button"
              data-testid="overlay-obs-buffer-toggle-btn"
              data-active={String(bufferActive)}
              disabled={!connected || busyAction !== null}
              onClick={() =>
                void runAction('buffer', () => setObsReplayBufferActive(!bufferActive))
              }
              title={bufferActive ? 'Stop Replay Buffer' : 'Start Replay Buffer'}
              className={`flex h-[22px] items-center justify-center gap-[3px] rounded-[3px] text-[9.5px] font-bold uppercase tracking-[0.04em] leading-none active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer transition-colors ${
                bufferActive
                  ? 'bg-emerald-600/90 text-white hover:bg-emerald-500'
                  : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.16] hover:text-white'
              }`}
            >
              <Film className="h-[9px] w-[9px] shrink-0" />
              <span>Buf</span>
            </button>

            <button
              type="button"
              data-testid="overlay-obs-mark-btn"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction('mark', () => markObsReplayHighlight(buildClipContext()))
              }
              title="Mark highlight start"
              className={`flex h-[22px] items-center justify-center gap-[3px] rounded-[3px] text-[9.5px] font-bold uppercase tracking-[0.04em] leading-none active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer transition-colors ${
                hasHighlightMark
                  ? 'bg-amber-500 text-[#0B0E14] hover:bg-amber-400'
                  : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.16] hover:text-white'
              }`}
            >
              <Bookmark className="h-[9px] w-[9px] shrink-0" />
              <span>Mark</span>
            </button>

            <button
              type="button"
              data-testid="overlay-obs-save-btn"
              disabled={!connected || !bufferActive || busyAction !== null}
              onClick={() =>
                void runAction('save', () =>
                  saveObsReplayClip({ context: buildClipContext() }),
                )
              }
              title="Save replay clip"
              className="flex h-[22px] items-center justify-center gap-[3px] rounded-[3px] bg-sky-500/85 text-[9.5px] font-bold uppercase tracking-[0.04em] text-white leading-none hover:bg-sky-400 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer transition-colors"
            >
              <Save className="h-[9px] w-[9px] shrink-0" />
              <span>Save</span>
            </button>

            {isShowingReplayScene ? (
              <button
                type="button"
                data-testid="overlay-obs-return-live-btn"
                disabled={!connected || busyAction !== null}
                onClick={() => void runAction('live', () => returnObsToLiveScene())}
                title="Return to live scene"
                className="flex h-[22px] items-center justify-center gap-[3px] rounded-[3px] bg-amber-500 text-[9.5px] font-bold uppercase tracking-[0.04em] text-[#0B0E14] leading-none hover:bg-amber-400 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer transition-colors"
              >
                <RotateCcw className="h-[9px] w-[9px] shrink-0" />
                <span>Live</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="overlay-obs-play-btn"
                disabled={!connected || !hasSavedClip || busyAction !== null}
                onClick={() => void runAction('play', () => playObsReplayClip())}
                title="Play last saved replay clip"
                className="flex h-[22px] items-center justify-center gap-[3px] rounded-[3px] bg-emerald-500/85 text-[9.5px] font-bold uppercase tracking-[0.04em] text-white leading-none hover:bg-emerald-400 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer transition-colors"
              >
                <Play className="h-[9px] w-[9px] shrink-0" />
                <span>Play</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </HudComponentAnchor>
    </>
  );
};
