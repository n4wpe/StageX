import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, Video } from 'lucide-react';
import { useHudTranslation } from '../../../context/LanguageContext';
import { useStageX } from '../../../context/StageXContext';
import type { CasterSlot } from '../../../types/stagex';
import { MAP_DISPLAY_NAMES, sanitizeCasterCamConfig } from '../../../utils/defaultData';
import {
  normalizeVdoNinjaCasterEmbedUrl,
  parseVdoNinjaInput,
  parseVdoNinjaMessageEvent,
} from '../../../utils/vdoNinja';
import { PlayerFlag } from '../../shared/PlayerFlag';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { useHudEmbedded } from '../HudModeContext';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Caster Cam Scene

const LEGEND_FONT =
  "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

type StreamHealth = 'ready' | 'live' | 'offline';

interface CasterCamSceneProps {
  isActiveLayer?: boolean;
  /** Allows the Casters admin preview to mount muted live video iframes without audio echo */
  livePreviewMuted?: boolean;
}

function resolveVisibleCasters(
  casters: readonly CasterSlot[],
  layout: 'SOLO' | 'DUO' | 'TRIO',
): CasterSlot[] {
  const enabled = casters.filter((c) => c.enabled);
  const pool = enabled.length > 0 ? enabled : casters.slice(0, 1);
  if (layout === 'SOLO') return pool.slice(0, 1);
  if (layout === 'DUO') return pool.slice(0, 2);
  if (layout === 'TRIO') return pool.slice(0, Math.min(4, Math.max(3, pool.length)));
  return pool.slice(0, 2);
}

function computeCasterMonogram(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export function CasterCamScene({
  isActiveLayer = true,
  livePreviewMuted = false,
}: CasterCamSceneProps) {
  const {
    sceneSettings,
    hydratedTeamA,
    hydratedTeamB,
    matchConfig,
    live,
  } = useStageX();
  const { hud } = useHudTranslation();
  const embedded = useHudEmbedded();

  const config = useMemo(
    () => sanitizeCasterCamConfig(sceneSettings.casterCam),
    [sceneSettings.casterCam],
  );

  const visibleCasters = useMemo(
    () => resolveVisibleCasters(config.casters, config.layout),
    [config.casters, config.layout],
  );

  const shouldMountLiveIframes =
    (isActiveLayer && !embedded) || (embedded && livePreviewMuted);
  const forceMutedIframes = embedded || !isActiveLayer;

  const iframeRefs = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const [streamStatusById, setStreamStatusById] = useState<Record<string, StreamHealth>>({});

  const casterEntries = useMemo(() => {
    return visibleCasters.map((caster) => {
      const embedUrl = caster.vdoNinjaUrl
        ? normalizeVdoNinjaCasterEmbedUrl(caster.vdoNinjaUrl, {
            defaultRoom: config.roomName,
            audioEnabled: caster.audioEnabled,
            volume: caster.volume,
            mutedPreview: forceMutedIframes,
          })
        : '';
      const parsed = embedUrl ? parseVdoNinjaInput(embedUrl) : null;
      return {
        caster,
        embedUrl,
        streamId: parsed?.streamId ?? '',
      };
    });
  }, [visibleCasters, config.roomName, forceMutedIframes]);

  const entrySignature = useMemo(
    () => casterEntries.map((e) => `${e.caster.id}=${e.embedUrl}`).join('|'),
    [casterEntries],
  );

  useEffect(() => {
    setStreamStatusById((prev) => {
      const next: Record<string, StreamHealth> = {};
      for (const entry of casterEntries) {
        next[entry.caster.id] = entry.embedUrl ? prev[entry.caster.id] ?? 'ready' : 'offline';
      }
      return next;
    });
  }, [entrySignature, casterEntries]);

  useEffect(() => {
    if (!shouldMountLiveIframes || casterEntries.length === 0) return;

    const handleMessage = (event: MessageEvent) => {
      const signal = parseVdoNinjaMessageEvent(event.data);
      if (!signal) return;

      let matchedId: string | null = null;
      if (event.source) {
        for (const [casterId, iframeEl] of iframeRefs.current.entries()) {
          if (iframeEl.contentWindow === event.source) {
            matchedId = casterId;
            break;
          }
        }
      }

      if (!matchedId && signal.streamId) {
        const lower = signal.streamId.toLowerCase();
        const found = casterEntries.find((e) => e.streamId.toLowerCase() === lower);
        if (found) matchedId = found.caster.id;
      }

      if (!matchedId) return;
      setStreamStatusById((prev) => {
        if (prev[matchedId!] === signal.status) return prev;
        return { ...prev, [matchedId!]: signal.status };
      });
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [shouldMountLiveIframes, casterEntries]);

  const deskTitle = config.deskTitle || hud.casterCam.deskTitle;
  const deskSubtitle = config.deskSubtitle || hud.casterCam.deskSubtitle;

  const count = casterEntries.length;
  const isSolo = count === 1;
  const isTrio = count === 3;
  const isQuad = count >= 4;

  const gridClass = isSolo
    ? 'grid-cols-1 max-w-[1160px] mx-auto'
    : isTrio
    ? 'grid-cols-3 gap-[22px]'
    : isQuad
    ? 'grid-cols-2 gap-[20px] max-w-[1320px] mx-auto'
    : 'grid-cols-2 gap-[28px]';

  const frameAspectClass = isQuad
    ? 'aspect-[16/9] max-h-[300px]'
    : isTrio
    ? 'aspect-[4/3]'
    : 'aspect-[16/9]';

  const nameplateWidthPx = isSolo ? 960 : isTrio ? 370 : 540;

  const activeMapKey = live.map.name || matchConfig.currentMapName || '';
  const mapLabel = (MAP_DISPLAY_NAMES[activeMapKey] ?? activeMapKey.replace(/^de_/, '')).toUpperCase();
  const seriesScoreA = matchConfig.teamASeriesScore ?? 0;
  const seriesScoreB = matchConfig.teamBSeriesScore ?? 0;
  const hasRoundScore = hydratedTeamA.roundScore > 0 || hydratedTeamB.roundScore > 0;

  return (
    <IemArenaShell
      testId="scene-caster-cam"
      verticalTitle={deskTitle}
      verticalSubtitle={deskSubtitle}
      railTestId="caster-cam-tourney-panel"
    >
      <div className="stagex-caster-cam-wrapper flex h-full w-full flex-col justify-between gap-[24px] py-[4px]">
        {/* Main Caster Camera Grid */}
        <div className="my-auto flex w-full items-center justify-center">
          <div className={`grid w-full items-stretch ${gridClass}`}>
            {casterEntries.map(({ caster, embedUrl, streamId }) => {
              const health = streamStatusById[caster.id] ?? (embedUrl ? 'ready' : 'offline');
              const isAudioActive = caster.audioEnabled && caster.volume > 0;
              const showIframe = shouldMountLiveIframes && Boolean(embedUrl);

              return (
                <article
                  key={caster.id}
                  data-testid={`caster-cam-slot-${caster.id}`}
                  data-audio-enabled={String(isAudioActive)}
                  data-stream-id={streamId}
                  className="flex flex-col overflow-hidden rounded-none border border-white/15 bg-[#050A16]/85"
                >
                  {/* Sharp ESL Broadcast Gold Top Accent Rule */}
                  <div className="h-[3px] w-full shrink-0 bg-[#FFEE00]" />

                  {/* Camera Feed Viewport */}
                  <div
                    className={`relative w-full overflow-hidden bg-[#040813] ${frameAspectClass}`}
                  >
                    {/* Studio Standby Slate behind transparent VDO.Ninja feed */}
                    <div
                      style={{
                        background:
                          'radial-gradient(ellipse 75% 70% at 50% 42%, rgba(255, 238, 0, 0.08) 0%, rgba(4, 8, 19, 0.96) 72%)',
                      }}
                      className="absolute inset-0 flex flex-col items-center justify-center gap-[14px] px-[24px] text-center"
                    >
                      <div className="flex h-[76px] w-[76px] items-center justify-center border border-white/15 bg-[#0A1328]/90">
                        {embedUrl ? (
                          <Video className="h-[32px] w-[32px] text-[#FFEE00]" />
                        ) : (
                          <span
                            style={{ fontFamily: LEGEND_FONT }}
                            className="text-[28px] font-bold uppercase tracking-[0.06em] text-white/75"
                          >
                            {computeCasterMonogram(caster.name)}
                          </span>
                        )}
                      </div>

                      <div className="space-y-[6px]">
                        <div
                          style={{ fontFamily: LEGEND_FONT }}
                          className="text-[18px] font-bold uppercase tracking-[0.12em] text-white/85"
                        >
                          {embedUrl
                            ? embedded && !livePreviewMuted
                              ? hud.casterCam.liveStream
                              : hud.casterCam.awaitingFeed
                            : hud.casterCam.noFeedLinked}
                        </div>

                        <div className="flex items-center justify-center gap-[10px] font-mono text-[13px] uppercase tracking-[0.08em] text-white/55 tabular-nums">
                          {streamId && <span>{streamId}</span>}
                          {streamId && <span aria-hidden="true">·</span>}
                          <span className="inline-flex items-center gap-[6px]">
                            {isAudioActive ? (
                              <Mic className="h-[13px] w-[13px] text-[#FFEE00]" />
                            ) : (
                              <MicOff className="h-[13px] w-[13px] text-rose-400" />
                            )}
                            <span>
                              {isAudioActive
                                ? `${hud.casterCam.audioOn} ${caster.volume}%`
                                : hud.casterCam.audioMuted}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Real VDO.Ninja Live WebRTC Iframe (AUDIO ON when live on /hud or /hud?obs=true) */}
                    {showIframe && (
                      <iframe
                        key={`${caster.id}::${embedUrl}`}
                        ref={(el) => {
                          if (el) {
                            iframeRefs.current.set(caster.id, el);
                          } else {
                            iframeRefs.current.delete(caster.id);
                          }
                        }}
                        data-testid={`caster-vdo-iframe-${caster.id}`}
                        data-stream-health={health}
                        data-audio-on={String(isAudioActive && !forceMutedIframes)}
                        src={embedUrl}
                        title={`Caster camera ${caster.name}`}
                        allow="autoplay; camera; microphone; fullscreen; picture-in-picture"
                        referrerPolicy="no-referrer"
                        loading="eager"
                        tabIndex={-1}
                        onError={() => {
                          setStreamStatusById((prev) => ({
                            ...prev,
                            [caster.id]: 'offline',
                          }));
                        }}
                        style={{
                          position: 'absolute',
                          inset: 0,
                          width: '100%',
                          height: '100%',
                          border: 'none',
                          backgroundColor: 'transparent',
                          opacity: health === 'offline' ? 0 : 1,
                          pointerEvents: 'none',
                          zIndex: 4,
                        }}
                      />
                    )}
                  </div>

                  {/* Broadcast Lower-Third Nameplate */}
                  {config.showLowerThirds && (
                    <div
                      data-testid={`caster-nameplate-${caster.id}`}
                      className="flex items-center justify-between gap-[16px] border-t border-white/15 bg-[#050A16]/95 px-[22px] py-[14px]"
                    >
                      <div className="flex min-w-0 items-center gap-[14px]">
                        {caster.countryCode && (
                          <PlayerFlag
                            countryCode={caster.countryCode}
                            className="h-[24px] w-[36px] shrink-0 object-cover"
                            cdnWidth={80}
                          />
                        )}
                        <div className="min-w-0 flex flex-col gap-[3px]">
                          <SquareWarpText
                            text={caster.name}
                            align="left"
                            availableWidthPx={nameplateWidthPx}
                            sidePaddingPx={2}
                            style={{
                              fontFamily: LEGEND_FONT,
                              fontSize: isTrio
                                ? 'calc(28px * var(--stagex-hud-scale-legend, 1))'
                                : 'calc(34px * var(--stagex-hud-scale-legend, 1))',
                              lineHeight: 1.05,
                            }}
                            className="legend-trim font-bold uppercase tracking-[0.04em] text-white"
                          />
                          {(caster.role || caster.handle) && (
                            <div className="flex items-center gap-[10px] text-[15px] font-medium uppercase tracking-[0.08em] text-[#CBD5E1] whitespace-nowrap overflow-hidden">
                              {caster.role && <span className="truncate">{caster.role}</span>}
                              {caster.role && caster.handle && (
                                <span aria-hidden="true" className="text-[#FFEE00]/75">
                                  ·
                                </span>
                              )}
                              {caster.handle && (
                                <span className="truncate text-[#FFEE00]">{caster.handle}</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {!isAudioActive && (
                        <span
                          className="inline-flex shrink-0 items-center gap-[6px] font-mono text-[13px] font-bold uppercase tracking-[0.08em] text-rose-400"
                          title={hud.casterCam.audioMuted}
                        >
                          <MicOff className="h-[16px] w-[16px]" />
                          <span>{hud.casterCam.audioMuted}</span>
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>

        {/* Bottom Live Match Context Bar */}
        {config.showMatchBar && (
          <footer
            data-testid="caster-cam-match-bar"
            className="flex h-[74px] w-full shrink-0 items-center justify-between border border-white/15 bg-[#050A16]/88 px-[32px]"
          >
            {/* Team A */}
            <div className="flex min-w-0 flex-1 items-center gap-[16px]">
              <TeamLogo team={hydratedTeamA.meta} size={44} />
              <SquareWarpText
                text={hydratedTeamA.meta.name}
                align="left"
                availableWidthPx={360}
                style={{
                  fontFamily: LEGEND_FONT,
                  fontSize: 'calc(26px * var(--stagex-hud-scale-legend, 1))',
                  lineHeight: 1.05,
                }}
                className="legend-trim font-bold uppercase tracking-[0.04em] text-white"
              />
            </div>

            {/* Center Score & Map Meta */}
            <div className="flex shrink-0 items-center gap-[22px] px-[24px]">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="text-[36px] font-bold leading-none text-[#FFEE00] tabular-nums"
              >
                {hasRoundScore ? hydratedTeamA.roundScore : seriesScoreA}
              </span>
              <div className="flex flex-col items-center gap-[2px] text-center">
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="text-[14px] font-bold uppercase tracking-[0.14em] text-white/90 tabular-nums"
                >
                  {matchConfig.seriesFormat}
                  {hasRoundScore ? ` · ${seriesScoreA}-${seriesScoreB}` : ''}
                </span>
                {mapLabel && (
                  <span className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/60">
                    {mapLabel}
                  </span>
                )}
              </div>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="text-[36px] font-bold leading-none text-[#FFEE00] tabular-nums"
              >
                {hasRoundScore ? hydratedTeamB.roundScore : seriesScoreB}
              </span>
            </div>

            {/* Team B */}
            <div className="flex min-w-0 flex-1 items-center justify-end gap-[16px]">
              <SquareWarpText
                text={hydratedTeamB.meta.name}
                align="right"
                availableWidthPx={360}
                style={{
                  fontFamily: LEGEND_FONT,
                  fontSize: 'calc(26px * var(--stagex-hud-scale-legend, 1))',
                  lineHeight: 1.05,
                }}
                className="legend-trim font-bold uppercase tracking-[0.04em] text-white"
              />
              <TeamLogo team={hydratedTeamB.meta} size={44} />
            </div>
          </footer>
        )}
      </div>
    </IemArenaShell>
  );
}

/**
 * Keeps Caster VDO.Ninja audio streams connected in OBS / live /hud even when cutting away
 * from CASTER_CAM to IN_GAME_HUD, MAP_VETO, or Matchup scenes (when keepAudioAliveOffScene is enabled).
 * Never mounts inside embedded admin previews to avoid operator audio feedback.
 */
export const CasterOffSceneAudioBridge = React.memo(function CasterOffSceneAudioBridge({
  isCasterCamOnAir,
  embedded,
}: {
  isCasterCamOnAir: boolean;
  embedded: boolean;
}) {
  const { sceneSettings } = useStageX();

  const config = useMemo(
    () => sanitizeCasterCamConfig(sceneSettings.casterCam),
    [sceneSettings.casterCam],
  );

  const audioEntries = useMemo(() => {
    if (embedded || isCasterCamOnAir || !config.keepAudioAliveOffScene) {
      return [];
    }
    return config.casters
      .filter((c) => c.enabled && c.audioEnabled && c.volume > 0 && Boolean(c.vdoNinjaUrl))
      .map((caster) => ({
        id: caster.id,
        name: caster.name,
        audioUrl: normalizeVdoNinjaCasterEmbedUrl(caster.vdoNinjaUrl, {
          defaultRoom: config.roomName,
          audioEnabled: true,
          volume: caster.volume,
          audioOnly: true,
        }),
      }))
      .filter((e) => Boolean(e.audioUrl));
  }, [embedded, isCasterCamOnAir, config]);

  if (audioEntries.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="caster-off-scene-audio-bridge"
      aria-hidden="true"
      style={{
        position: 'fixed',
        width: 1,
        height: 1,
        left: -9999,
        top: -9999,
        opacity: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      {audioEntries.map((entry) => (
        <iframe
          key={`audio-${entry.id}::${entry.audioUrl}`}
          data-testid={`caster-audio-bridge-iframe-${entry.id}`}
          src={entry.audioUrl}
          title={`Caster audio ${entry.name}`}
          allow="autoplay; microphone"
          referrerPolicy="no-referrer"
          loading="eager"
          tabIndex={-1}
          style={{ width: 1, height: 1, border: 'none' }}
        />
      ))}
    </div>
  );
});
