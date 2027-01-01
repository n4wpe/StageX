import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, Video } from 'lucide-react';
import { useHudTranslation } from '../../../context/LanguageContext';
import { useStageX } from '../../../context/StageXContext';
import type { HydratedPlayer, PlayerMetadata, TeamMetadata } from '../../../types/stagex';
import { MAP_DISPLAY_NAMES, sanitizePlayerCamConfig } from '../../../utils/defaultData';
import {
  normalizeVdoNinjaCasterEmbedUrl,
  normalizeVdoNinjaEmbedUrl,
  parseVdoNinjaInput,
  parseVdoNinjaMessageEvent,
} from '../../../utils/vdoNinja';
import { PlayerFlag } from '../../shared/PlayerFlag';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { useHudEmbedded } from '../HudModeContext';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Individual Player Cam Scene

const LEGEND_FONT =
  "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

type StreamHealth = 'ready' | 'live' | 'offline';

interface PlayerCamSceneProps {
  isActiveLayer?: boolean;
  livePreviewMuted?: boolean;
}

interface ResolvedSpotlightPlayer {
  steamId64: string;
  alias: string;
  realName: string;
  role: string;
  countryCode: string;
  avatarUrl: string;
  vdoNinjaUrl: string;
  team: TeamMetadata | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  adr: number | null;
  hsPercent: number | null;
  rating: number | null;
}

function computeMonogram(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export function PlayerCamScene({
  isActiveLayer = true,
  livePreviewMuted = false,
}: PlayerCamSceneProps) {
  const {
    sceneSettings,
    hydratedTeamA,
    hydratedTeamB,
    teams,
    players,
    matchConfig,
    live,
  } = useStageX();
  const { hud } = useHudTranslation();
  const embedded = useHudEmbedded();

  const config = useMemo(
    () => sanitizePlayerCamConfig(sceneSettings.playerCam),
    [sceneSettings.playerCam],
  );

  const resolvedPlayer = useMemo<ResolvedSpotlightPlayer>(() => {
    const allLive: Array<{ player: HydratedPlayer; team: TeamMetadata }> = [
      ...hydratedTeamA.players.map((p) => ({ player: p, team: hydratedTeamA.meta })),
      ...hydratedTeamB.players.map((p) => ({ player: p, team: hydratedTeamB.meta })),
    ];

    const findTeamById = (teamId?: string | null): TeamMetadata | null => {
      if (!teamId) return null;
      if (hydratedTeamA.meta.id === teamId) return hydratedTeamA.meta;
      if (hydratedTeamB.meta.id === teamId) return hydratedTeamB.meta;
      return teams.find((t) => t.id === teamId) ?? null;
    };

    const fromHydrated = (entry: { player: HydratedPlayer; team: TeamMetadata }): ResolvedSpotlightPlayer => {
      const dbMeta = players.find((p) => p.steamId64 === entry.player.steamId64);
      return {
        steamId64: entry.player.steamId64,
        alias: entry.player.alias || entry.player.name || 'PLAYER',
        realName: entry.player.realName || dbMeta?.realName || '',
        role: entry.player.role || dbMeta?.role || '',
        countryCode: entry.player.countryCode || entry.player.country || dbMeta?.country || '',
        avatarUrl: entry.player.avatarUrl || dbMeta?.avatarUrl || '',
        vdoNinjaUrl: entry.player.vdoNinjaUrl || dbMeta?.vdoNinjaUrl || '',
        team: entry.team,
        kills: Number.isFinite(entry.player.kills) ? entry.player.kills : null,
        deaths: Number.isFinite(entry.player.deaths) ? entry.player.deaths : null,
        assists: Number.isFinite(entry.player.assists) ? entry.player.assists : null,
        adr:
          Number.isFinite(entry.player.adr) && entry.player.adr > 0
            ? Math.round(entry.player.adr)
            : typeof dbMeta?.statAdr === 'number' && dbMeta.statAdr > 0
            ? Math.round(dbMeta.statAdr)
            : null,
        hsPercent:
          Number.isFinite(entry.player.hsPercent) && entry.player.hsPercent > 0
            ? Math.round(entry.player.hsPercent)
            : typeof dbMeta?.statHsPercent === 'number' && dbMeta.statHsPercent > 0
            ? Math.round(dbMeta.statHsPercent)
            : null,
        rating:
          typeof dbMeta?.statRating === 'number' && dbMeta.statRating > 0
            ? dbMeta.statRating
            : null,
      };
    };

    const fromMeta = (meta: PlayerMetadata): ResolvedSpotlightPlayer => ({
      steamId64: meta.steamId64,
      alias: meta.alias || 'PLAYER',
      realName: meta.realName || '',
      role: meta.role || '',
      countryCode: meta.countryCode || meta.country || '',
      avatarUrl: meta.avatarUrl || '',
      vdoNinjaUrl: meta.vdoNinjaUrl || '',
      team: findTeamById(meta.teamId),
      kills: typeof meta.statKills === 'number' && meta.statKills > 0 ? meta.statKills : null,
      deaths: typeof meta.statDeaths === 'number' && meta.statDeaths > 0 ? meta.statDeaths : null,
      assists: null,
      adr: typeof meta.statAdr === 'number' && meta.statAdr > 0 ? Math.round(meta.statAdr) : null,
      hsPercent:
        typeof meta.statHsPercent === 'number' && meta.statHsPercent > 0
          ? Math.round(meta.statHsPercent)
          : null,
      rating:
        typeof meta.statRating === 'number' && meta.statRating > 0 ? meta.statRating : null,
    });

    // 1. Auto-follow currently observed player when enabled
    if (config.targetMode === 'FOLLOW_OBSERVED' && live.focusedSteamId64) {
      const liveObserved = allLive.find((e) => e.player.steamId64 === live.focusedSteamId64);
      if (liveObserved) return fromHydrated(liveObserved);
      const dbObserved = players.find((p) => p.steamId64 === live.focusedSteamId64);
      if (dbObserved) return fromMeta(dbObserved);
    }

    // 2. Explicit selected player
    if (config.steamId64) {
      const liveMatch = allLive.find((e) => e.player.steamId64 === config.steamId64);
      if (liveMatch) return fromHydrated(liveMatch);
      const dbMatch = players.find((p) => p.steamId64 === config.steamId64);
      if (dbMatch) return fromMeta(dbMatch);
    }

    // 3. Fallback: first live player -> first Team A/B player -> first registered player
    if (allLive.length > 0) return fromHydrated(allLive[0]);
    const teamRoster = players.find(
      (p) => p.teamId === hydratedTeamA.meta.id || p.teamId === hydratedTeamB.meta.id,
    );
    if (teamRoster) return fromMeta(teamRoster);
    if (players.length > 0) return fromMeta(players[0]);

    return {
      steamId64: '',
      alias: hud.playerCam.noPlayerSelected,
      realName: '',
      role: '',
      countryCode: '',
      avatarUrl: '',
      vdoNinjaUrl: '',
      team: hydratedTeamA.meta,
      kills: null,
      deaths: null,
      assists: null,
      adr: null,
      hsPercent: null,
      rating: null,
    };
  }, [
    config.targetMode,
    config.steamId64,
    live.focusedSteamId64,
    hydratedTeamA,
    hydratedTeamB,
    teams,
    players,
    hud.playerCam.noPlayerSelected,
  ]);

  const shouldMountLiveIframe =
    (isActiveLayer && !embedded) || (embedded && livePreviewMuted);
  const forceMutedIframe = embedded || !isActiveLayer;
  const isAudioOnAir = config.enableAudio && config.volume > 0;

  const embedUrl = useMemo(() => {
    if (!resolvedPlayer.vdoNinjaUrl) return '';
    if (config.enableAudio) {
      return normalizeVdoNinjaCasterEmbedUrl(resolvedPlayer.vdoNinjaUrl, {
        audioEnabled: true,
        volume: config.volume,
        mutedPreview: forceMutedIframe,
      });
    }
    return normalizeVdoNinjaEmbedUrl(resolvedPlayer.vdoNinjaUrl);
  }, [resolvedPlayer.vdoNinjaUrl, config.enableAudio, config.volume, forceMutedIframe]);

  const streamId = useMemo(() => {
    const parsed = embedUrl ? parseVdoNinjaInput(embedUrl) : null;
    return parsed?.streamId ?? '';
  }, [embedUrl]);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [streamHealth, setStreamHealth] = useState<StreamHealth>(() =>
    embedUrl ? 'ready' : 'offline',
  );
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [resolvedPlayer.avatarUrl]);

  useEffect(() => {
    setStreamHealth(embedUrl ? 'ready' : 'offline');
  }, [embedUrl]);

  useEffect(() => {
    if (!shouldMountLiveIframe || !embedUrl) return;
    const handleMessage = (event: MessageEvent) => {
      const signal = parseVdoNinjaMessageEvent(event.data);
      if (!signal) return;
      const matchesSource =
        Boolean(event.source) && iframeRef.current?.contentWindow === event.source;
      const matchesStream =
        Boolean(signal.streamId) &&
        signal.streamId!.toLowerCase() === streamId.toLowerCase();
      if (!matchesSource && !matchesStream) return;
      setStreamHealth(signal.status);
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [shouldMountLiveIframe, embedUrl, streamId]);

  const teamAccent = resolvedPlayer.team?.primaryColor || '#FFEE00';
  const sceneTitle = config.titleOverride || resolvedPlayer.alias || hud.playerCam.title;
  const sceneSubtitle = config.subtitleOverride || hud.playerCam.subtitle;
  const hasAvatar = Boolean(resolvedPlayer.avatarUrl) && !avatarFailed;

  const activeMapKey = live.map.name || matchConfig.currentMapName || '';
  const mapLabel = (MAP_DISPLAY_NAMES[activeMapKey] ?? activeMapKey.replace(/^de_/, '')).toUpperCase();
  const seriesScoreA = matchConfig.teamASeriesScore ?? 0;
  const seriesScoreB = matchConfig.teamBSeriesScore ?? 0;
  const hasRoundScore = hydratedTeamA.roundScore > 0 || hydratedTeamB.roundScore > 0;

  const statItems: Array<{ label: string; value: string }> = [];
  if (resolvedPlayer.kills !== null && resolvedPlayer.deaths !== null) {
    statItems.push({
      label: hud.playerCam.kdLabel,
      value:
        resolvedPlayer.assists !== null
          ? `${resolvedPlayer.kills}-${resolvedPlayer.deaths}-${resolvedPlayer.assists}`
          : `${resolvedPlayer.kills}-${resolvedPlayer.deaths}`,
    });
  }
  if (resolvedPlayer.adr !== null) {
    statItems.push({ label: hud.playerCam.adrLabel, value: String(resolvedPlayer.adr) });
  }
  if (resolvedPlayer.hsPercent !== null) {
    statItems.push({ label: hud.playerCam.hsLabel, value: `${resolvedPlayer.hsPercent}%` });
  }
  if (resolvedPlayer.rating !== null) {
    statItems.push({
      label: hud.playerCam.ratingLabel,
      value: resolvedPlayer.rating.toFixed(2),
    });
  }

  const stageBody = (
    <div className="stagex-player-cam-wrapper flex h-full w-full flex-col justify-between gap-[20px] py-[4px]">
      {/* Hero Individual Player Camera Card */}
      <div className="my-auto flex w-full items-center justify-center">
        <article
          data-testid="player-cam-hero-card"
          data-steam-id={resolvedPlayer.steamId64}
          data-audio-enabled={String(isAudioOnAir)}
          className="flex w-full max-w-[1260px] flex-col overflow-hidden border border-white/15 bg-[#050A16]/92"
        >
          {/* Team Accent Top Rule */}
          <div className="h-[4px] w-full shrink-0" style={{ backgroundColor: teamAccent }} />

          {/* 16:9 Hero Camera Viewport */}
          <div className="relative aspect-[16/9] max-h-[670px] w-full overflow-hidden bg-[#040813]">
            {/* Standby / Portrait Fallback */}
            <div
              style={{
                background:
                  'radial-gradient(ellipse 75% 70% at 50% 42%, rgba(255, 238, 0, 0.08) 0%, rgba(4, 8, 19, 0.96) 72%)',
              }}
              className="absolute inset-0 flex flex-col items-center justify-center"
            >
              {hasAvatar ? (
                <img
                  src={resolvedPlayer.avatarUrl}
                  alt={resolvedPlayer.alias}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-full w-full object-cover object-top opacity-85"
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-[16px] px-[24px] text-center">
                  <div className="flex h-[96px] w-[96px] items-center justify-center border border-white/15 bg-[#0A1328]/90">
                    {embedUrl ? (
                      <Video className="h-[38px] w-[38px] text-[#FFEE00]" />
                    ) : (
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="text-[36px] font-bold uppercase tracking-[0.06em] text-white/80"
                      >
                        {computeMonogram(resolvedPlayer.alias)}
                      </span>
                    )}
                  </div>
                  <div className="space-y-[6px]">
                    <div
                      style={{ fontFamily: LEGEND_FONT }}
                      className="text-[20px] font-bold uppercase tracking-[0.12em] text-white/85"
                    >
                      {embedUrl
                        ? embedded && !livePreviewMuted
                          ? hud.playerCam.camLinked
                          : hud.playerCam.awaitingFeed
                        : hud.playerCam.noCamLinked}
                    </div>
                    {streamId && (
                      <div className="font-mono text-[13px] uppercase tracking-[0.08em] text-white/55">
                        {streamId}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Live VDO.Ninja Player Camera Iframe */}
            {shouldMountLiveIframe && embedUrl && (
              <iframe
                key={`${resolvedPlayer.steamId64}::${embedUrl}`}
                ref={iframeRef}
                data-testid="player-cam-vdo-iframe"
                data-stream-health={streamHealth}
                data-audio-on={String(isAudioOnAir && !forceMutedIframe)}
                src={embedUrl}
                title={`Player camera ${resolvedPlayer.alias}`}
                allow={
                  config.enableAudio
                    ? 'autoplay; camera; microphone; fullscreen; picture-in-picture'
                    : 'autoplay; camera; fullscreen; picture-in-picture'
                }
                referrerPolicy="no-referrer"
                loading="eager"
                tabIndex={-1}
                onError={() => setStreamHealth('offline')}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  border: 'none',
                  backgroundColor: 'transparent',
                  opacity: streamHealth === 'offline' ? 0 : 1,
                  pointerEvents: 'none',
                  zIndex: 4,
                }}
              />
            )}
          </div>

          {/* Broadcast Lower-Third Nameplate + Optional Stats Strip */}
          <div
            data-testid="player-cam-nameplate"
            className="flex items-center justify-between gap-[24px] border-t border-white/15 bg-[#050A16]/96 px-[28px] py-[18px]"
          >
            <div className="flex min-w-0 items-center gap-[18px]">
              {resolvedPlayer.team && (
                <TeamLogo team={resolvedPlayer.team} size={50} />
              )}
              <div className="min-w-0 flex flex-col gap-[4px]">
                <div className="flex items-center gap-[12px]">
                  {resolvedPlayer.countryCode && (
                    <PlayerFlag
                      countryCode={resolvedPlayer.countryCode}
                      className="h-[24px] w-[36px] shrink-0 object-cover"
                      cdnWidth={80}
                    />
                  )}
                  <SquareWarpText
                    text={resolvedPlayer.alias}
                    align="left"
                    availableWidthPx={560}
                    style={{
                      fontFamily: LEGEND_FONT,
                      fontSize: 'calc(40px * var(--stagex-hud-scale-legend, 1))',
                      lineHeight: 1.02,
                    }}
                    className="legend-trim font-bold uppercase tracking-[0.04em] text-white"
                  />
                </div>

                <div className="flex items-center gap-[10px] text-[15px] font-medium uppercase tracking-[0.08em] text-[#CBD5E1] whitespace-nowrap overflow-hidden">
                  {resolvedPlayer.realName && (
                    <span className="truncate">{resolvedPlayer.realName}</span>
                  )}
                  {resolvedPlayer.realName && (resolvedPlayer.team?.name || resolvedPlayer.role) && (
                    <span aria-hidden="true" className="text-[#FFEE00]/75">·</span>
                  )}
                  {resolvedPlayer.team?.name && (
                    <span className="truncate text-[#FFEE00]">{resolvedPlayer.team.name}</span>
                  )}
                  {resolvedPlayer.team?.name && resolvedPlayer.role && (
                    <span aria-hidden="true" className="text-white/40">·</span>
                  )}
                  {resolvedPlayer.role && (
                    <span className="truncate text-white/75">{resolvedPlayer.role}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Live Stats Strip & Interview Audio Status */}
            <div className="flex shrink-0 items-center gap-[22px]">
              {config.showStats && statItems.length > 0 && (
                <div
                  data-testid="player-cam-stats-strip"
                  className="flex items-center divide-x divide-white/15 border border-white/15 bg-[#0A1328]/85"
                >
                  {statItems.map((item) => (
                    <div
                      key={item.label}
                      className="flex flex-col items-center px-[18px] py-[8px]"
                    >
                      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-white/55">
                        {item.label}
                      </span>
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="mt-[2px] text-[24px] font-bold leading-none text-[#FFEE00] tabular-nums"
                      >
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {config.enableAudio && (
                <span
                  className={`inline-flex items-center gap-[6px] font-mono text-[13px] font-bold uppercase tracking-[0.08em] ${
                    isAudioOnAir ? 'text-[#FFEE00]' : 'text-rose-400'
                  }`}
                >
                  {isAudioOnAir ? (
                    <Mic className="h-[16px] w-[16px]" />
                  ) : (
                    <MicOff className="h-[16px] w-[16px]" />
                  )}
                  <span>
                    {isAudioOnAir ? hud.casterCam.audioOn : hud.casterCam.audioMuted}
                  </span>
                </span>
              )}
            </div>
          </div>
        </article>
      </div>

      {/* Optional Bottom Live Match Score Bar */}
      {config.showMatchBar && (
        <footer
          data-testid="player-cam-match-bar"
          className="flex h-[68px] w-full shrink-0 items-center justify-between border border-white/15 bg-[#050A16]/88 px-[32px]"
        >
          <div className="flex min-w-0 flex-1 items-center gap-[16px]">
            <TeamLogo team={hydratedTeamA.meta} size={42} />
            <SquareWarpText
              text={hydratedTeamA.meta.name}
              align="left"
              availableWidthPx={360}
              style={{
                fontFamily: LEGEND_FONT,
                fontSize: 'calc(24px * var(--stagex-hud-scale-legend, 1))',
                lineHeight: 1.05,
              }}
              className="legend-trim font-bold uppercase tracking-[0.04em] text-white"
            />
          </div>

          <div className="flex shrink-0 items-center gap-[22px] px-[24px]">
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="text-[34px] font-bold leading-none text-[#FFEE00] tabular-nums"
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
              className="text-[34px] font-bold leading-none text-[#FFEE00] tabular-nums"
            >
              {hasRoundScore ? hydratedTeamB.roundScore : seriesScoreB}
            </span>
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-end gap-[16px]">
            <SquareWarpText
              text={hydratedTeamB.meta.name}
              align="right"
              availableWidthPx={360}
              style={{
                fontFamily: LEGEND_FONT,
                fontSize: 'calc(24px * var(--stagex-hud-scale-legend, 1))',
                lineHeight: 1.05,
              }}
              className="legend-trim font-bold uppercase tracking-[0.04em] text-white"
            />
            <TeamLogo team={hydratedTeamB.meta} size={42} />
          </div>
        </footer>
      )}
    </div>
  );

  if (config.transparentBackground) {
    return (
      <section
        data-testid="scene-player-cam"
        data-transparent-mode="true"
        className="flex h-[1080px] w-[1920px] flex-col justify-center bg-transparent px-[160px] py-[72px]"
      >
        {stageBody}
      </section>
    );
  }

  return (
    <IemArenaShell
      testId="scene-player-cam"
      verticalTitle={sceneTitle}
      verticalSubtitle={sceneSubtitle}
      railTestId="player-cam-tourney-panel"
    >
      {stageBody}
    </IemArenaShell>
  );
}
