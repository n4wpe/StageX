import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import { useHudTranslation } from '../../../context/LanguageContext';
import { useStageX } from '../../../context/StageXContext';
import type { HydratedPlayer, PlayerMetadata, TeamMetadata } from '../../../types/stagex';
import { MAP_DISPLAY_NAMES, sanitizeTeamCamConfig } from '../../../utils/defaultData';
import {
  normalizeVdoNinjaEmbedUrl,
  parseVdoNinjaInput,
  parseVdoNinjaMessageEvent,
} from '../../../utils/vdoNinja';
import { PlayerFlag } from '../../shared/PlayerFlag';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { useHudEmbedded } from '../HudModeContext';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Team Cam Scene (3+2 Pyramid / 5-Row)

const LEGEND_FONT =
  "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

type StreamHealth = 'ready' | 'live' | 'offline';

interface TeamCamSceneProps {
  isActiveLayer?: boolean;
  livePreviewMuted?: boolean;
}

interface TeamCamTileData {
  key: string;
  steamId64: string;
  alias: string;
  realName: string;
  role: string;
  countryCode: string;
  avatarUrl: string;
  vdoNinjaUrl: string;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  adr: number | null;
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

function toTileFromHydrated(p: HydratedPlayer): TeamCamTileData {
  return {
    key: p.steamId64 || p.alias,
    steamId64: p.steamId64,
    alias: p.alias || p.name || 'PLAYER',
    realName: p.realName || '',
    role: p.role || '',
    countryCode: p.countryCode || p.country || '',
    avatarUrl: p.avatarUrl || '',
    vdoNinjaUrl: p.vdoNinjaUrl || '',
    kills: Number.isFinite(p.kills) ? p.kills : null,
    deaths: Number.isFinite(p.deaths) ? p.deaths : null,
    assists: Number.isFinite(p.assists) ? p.assists : null,
    adr: Number.isFinite(p.adr) && p.adr > 0 ? Math.round(p.adr) : null,
  };
}

function toTileFromMetadata(p: PlayerMetadata): TeamCamTileData {
  return {
    key: p.steamId64 || p.alias,
    steamId64: p.steamId64,
    alias: p.alias || 'PLAYER',
    realName: p.realName || '',
    role: p.role || '',
    countryCode: p.countryCode || p.country || '',
    avatarUrl: p.avatarUrl || '',
    vdoNinjaUrl: p.vdoNinjaUrl || '',
    kills: typeof p.statKills === 'number' && p.statKills > 0 ? p.statKills : null,
    deaths: typeof p.statDeaths === 'number' && p.statDeaths > 0 ? p.statDeaths : null,
    assists: null,
    adr: typeof p.statAdr === 'number' && p.statAdr > 0 ? Math.round(p.statAdr) : null,
  };
}

export function TeamCamScene({
  isActiveLayer = true,
  livePreviewMuted = false,
}: TeamCamSceneProps) {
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
    () => sanitizeTeamCamConfig(sceneSettings.teamCam),
    [sceneSettings.teamCam],
  );

  // Resolve which team's 5 player cams to feature
  const resolvedTeam = useMemo<{
    meta: TeamMetadata;
    tiles: TeamCamTileData[];
    roundScore: number;
    seriesScore: number;
    sideLabel: string;
  }>(() => {
    const pickHydrated = (which: 'A' | 'B') => {
      const target = which === 'A' ? hydratedTeamA : hydratedTeamB;
      const liveTiles = target.players.slice(0, 5).map(toTileFromHydrated);
      const seen = new Set(liveTiles.map((t) => t.steamId64).filter(Boolean));
      const rosterFill = players
        .filter((p) => p.teamId === target.meta.id && !seen.has(p.steamId64))
        .map(toTileFromMetadata);
      const combined = [...liveTiles, ...rosterFill].slice(0, 5);
      return {
        meta: target.meta,
        tiles: combined,
        roundScore: target.roundScore,
        seriesScore: target.seriesScore,
        sideLabel: target.side,
      };
    };

    if (config.targetMode === 'TEAM_B') {
      return pickHydrated('B');
    }

    if (config.targetMode === 'AUTO_WINNER') {
      const winSide = live.round.winTeam;
      if (winSide && hydratedTeamB.side === winSide) {
        return pickHydrated('B');
      }
      if (winSide && hydratedTeamA.side === winSide) {
        return pickHydrated('A');
      }
      if (hydratedTeamB.roundScore > hydratedTeamA.roundScore) {
        return pickHydrated('B');
      }
      return pickHydrated('A');
    }

    if (config.targetMode === 'CUSTOM' && config.customTeamId) {
      if (config.customTeamId === hydratedTeamA.meta.id) return pickHydrated('A');
      if (config.customTeamId === hydratedTeamB.meta.id) return pickHydrated('B');
      const foundTeam = teams.find((t) => t.id === config.customTeamId);
      if (foundTeam) {
        const roster = players
          .filter((p) => p.teamId === foundTeam.id)
          .slice(0, 5)
          .map(toTileFromMetadata);
        return {
          meta: foundTeam,
          tiles: roster,
          roundScore: 0,
          seriesScore: 0,
          sideLabel: '',
        };
      }
    }

    return pickHydrated('A');
  }, [
    config.targetMode,
    config.customTeamId,
    hydratedTeamA,
    hydratedTeamB,
    live.round.winTeam,
    teams,
    players,
  ]);

  // Always render 5 slots cleanly (fill empty slots with clean standby cards if roster < 5)
  const paddedTiles = useMemo<TeamCamTileData[]>(() => {
    const out = [...resolvedTeam.tiles];
    while (out.length < 5) {
      const idx = out.length + 1;
      out.push({
        key: `standby-slot-${idx}`,
        steamId64: '',
        alias: `${resolvedTeam.meta.shortName || 'PLAYER'} #${idx}`,
        realName: '',
        role: '',
        countryCode: '',
        avatarUrl: '',
        vdoNinjaUrl: '',
        kills: null,
        deaths: null,
        assists: null,
        adr: null,
      });
    }
    return out;
  }, [resolvedTeam.tiles, resolvedTeam.meta.shortName]);

  const shouldMountLiveIframes =
    (isActiveLayer && !embedded) || (embedded && livePreviewMuted);

  const iframeRefs = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const [streamStatusByKey, setStreamStatusByKey] = useState<Record<string, StreamHealth>>({});
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});

  const camEntries = useMemo(() => {
    return paddedTiles.map((tile) => {
      // Player cams on Team Cam are ALWAYS strictly muted via normalizeVdoNinjaEmbedUrl
      const embedUrl = tile.vdoNinjaUrl ? normalizeVdoNinjaEmbedUrl(tile.vdoNinjaUrl) : '';
      const parsed = embedUrl ? parseVdoNinjaInput(embedUrl) : null;
      return {
        tile,
        embedUrl,
        streamId: parsed?.streamId ?? '',
      };
    });
  }, [paddedTiles]);

  const entrySignature = useMemo(
    () => camEntries.map((e) => `${e.tile.key}=${e.embedUrl}`).join('|'),
    [camEntries],
  );

  useEffect(() => {
    setStreamStatusByKey((prev) => {
      const next: Record<string, StreamHealth> = {};
      for (const entry of camEntries) {
        next[entry.tile.key] = entry.embedUrl ? prev[entry.tile.key] ?? 'ready' : 'offline';
      }
      return next;
    });
  }, [entrySignature, camEntries]);

  useEffect(() => {
    if (!shouldMountLiveIframes || camEntries.length === 0) return;

    const handleMessage = (event: MessageEvent) => {
      const signal = parseVdoNinjaMessageEvent(event.data);
      if (!signal) return;

      let matchedKey: string | null = null;
      if (event.source) {
        for (const [key, iframeEl] of iframeRefs.current.entries()) {
          if (iframeEl.contentWindow === event.source) {
            matchedKey = key;
            break;
          }
        }
      }

      if (!matchedKey && signal.streamId) {
        const lower = signal.streamId.toLowerCase();
        const found = camEntries.find((e) => e.streamId.toLowerCase() === lower);
        if (found) matchedKey = found.tile.key;
      }

      if (!matchedKey) return;
      setStreamStatusByKey((prev) => {
        if (prev[matchedKey!] === signal.status) return prev;
        return { ...prev, [matchedKey!]: signal.status };
      });
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [shouldMountLiveIframes, camEntries]);

  const teamAccent = resolvedTeam.meta.primaryColor || '#FFEE00';
  const sceneTitle = config.titleOverride || resolvedTeam.meta.name || hud.teamCam.title;
  const sceneSubtitle = config.subtitleOverride || hud.teamCam.subtitle;

  const activeMapKey = live.map.name || matchConfig.currentMapName || '';
  const mapLabel = (MAP_DISPLAY_NAMES[activeMapKey] ?? activeMapKey.replace(/^de_/, '')).toUpperCase();
  const seriesScoreA = matchConfig.teamASeriesScore ?? 0;
  const seriesScoreB = matchConfig.teamBSeriesScore ?? 0;
  const hasRoundScore = hydratedTeamA.roundScore > 0 || hydratedTeamB.roundScore > 0;

  const renderCamCell = (
    entry: (typeof camEntries)[number],
    cellClassName: string,
    compact: boolean,
  ) => {
    const { tile, embedUrl, streamId } = entry;
    const health = streamStatusByKey[tile.key] ?? (embedUrl ? 'ready' : 'offline');
    const showIframe = shouldMountLiveIframes && Boolean(embedUrl);
    const hasAvatar = Boolean(tile.avatarUrl) && !failedAvatars[tile.key];
    const hasStats =
      config.showStats && tile.kills !== null && tile.deaths !== null;

    return (
      <article
        key={tile.key}
        data-testid={`team-cam-tile-${tile.steamId64 || tile.key}`}
        data-stream-id={streamId}
        className={`relative overflow-hidden bg-[#050A16] border border-white/15 ${cellClassName}`}
      >
        {/* Top Team Accent Rule */}
        <div
          className="absolute inset-x-0 top-0 z-10 h-[3px]"
          style={{ backgroundColor: teamAccent }}
        />

        {/* Standby / Avatar Fallback Backdrop */}
        <div
          style={{
            background:
              'radial-gradient(ellipse 80% 75% at 50% 42%, rgba(255, 255, 255, 0.06) 0%, rgba(4, 8, 19, 0.96) 76%)',
          }}
          className="absolute inset-0 flex flex-col items-center justify-center"
        >
          {hasAvatar ? (
            <img
              src={tile.avatarUrl}
              alt={tile.alias}
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedAvatars((prev) => ({ ...prev, [tile.key]: true }))
              }
              className="h-full w-full object-cover object-top opacity-85"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-[10px] px-[16px] text-center">
              <div className="flex h-[64px] w-[64px] items-center justify-center border border-white/15 bg-[#0A1328]/90">
                {embedUrl ? (
                  <Video className="h-[26px] w-[26px] text-[#FFEE00]" />
                ) : (
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="text-[24px] font-bold uppercase tracking-[0.06em] text-white/75"
                  >
                    {computeMonogram(tile.alias)}
                  </span>
                )}
              </div>
              <div
                style={{ fontFamily: LEGEND_FONT }}
                className="text-[13px] font-bold uppercase tracking-[0.12em] text-white/60"
              >
                {embedUrl
                  ? embedded && !livePreviewMuted
                    ? hud.teamCam.camLinked
                    : hud.teamCam.awaitingFeed
                  : hud.teamCam.noCamLinked}
              </div>
            </div>
          )}
        </div>

        {/* Live Muted VDO.Ninja Player Webcam Iframe */}
        {showIframe && (
          <iframe
            key={`${tile.key}::${embedUrl}`}
            ref={(el) => {
              if (el) {
                iframeRefs.current.set(tile.key, el);
              } else {
                iframeRefs.current.delete(tile.key);
              }
            }}
            data-testid={`team-cam-vdo-iframe-${tile.steamId64 || tile.key}`}
            data-stream-health={health}
            src={embedUrl}
            title={`Player camera ${tile.alias}`}
            allow="autoplay; camera; fullscreen; picture-in-picture"
            referrerPolicy="no-referrer"
            loading="eager"
            tabIndex={-1}
            onError={() => {
              setStreamStatusByKey((prev) => ({
                ...prev,
                [tile.key]: 'offline',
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

        {/* Measured bottom gradient scrim for legible lower-left nameplate (matching broadcast reference) */}
        {config.showNames && (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-[10px] px-[14px] pb-[10px] pt-[34px]"
            style={{
              background:
                'linear-gradient(180deg, rgba(4,8,19,0) 0%, rgba(4,8,19,0.72) 55%, rgba(4,8,19,0.92) 100%)',
            }}
          >
            <div className="flex min-w-0 items-center gap-[9px]">
              {tile.countryCode && (
                <PlayerFlag
                  countryCode={tile.countryCode}
                  className={compact ? 'h-[15px] w-[22px] shrink-0 object-cover' : 'h-[18px] w-[27px] shrink-0 object-cover'}
                  cdnWidth={80}
                />
              )}
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className={`truncate font-bold uppercase tracking-[0.04em] text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] ${
                  compact ? 'text-[20px] leading-none' : 'text-[24px] leading-none'
                }`}
              >
                {tile.alias}
              </span>
            </div>

            {hasStats && (
              <span className="shrink-0 font-mono text-[13px] font-bold uppercase tracking-[0.06em] text-[#FFEE00] tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                {tile.kills}-{tile.deaths}
                {tile.adr ? ` · ${tile.adr}` : ''}
              </span>
            )}
          </div>
        )}
      </article>
    );
  };

  const isPyramid = config.layout === 'PYRAMID_3_2';
  const topRow = camEntries.slice(0, 3);
  const bottomRow = camEntries.slice(3, 5);

  const stageBody = (
    <div className="stagex-team-cam-wrapper flex h-full w-full flex-col justify-between gap-[20px] py-[4px]">
      {/* Optional Team Identity Header */}
      {config.showTeamHeader && (
        <header
          data-testid="team-cam-header"
          className="flex h-[68px] w-full shrink-0 items-center justify-between border border-white/15 bg-[#050A16]/88 px-[26px]"
        >
          <div className="flex min-w-0 items-center gap-[16px]">
            <div
              className="h-[36px] w-[4px] shrink-0"
              style={{ backgroundColor: teamAccent }}
            />
            <TeamLogo team={resolvedTeam.meta} size={42} />
            <div className="min-w-0 flex items-baseline gap-[14px]">
              <SquareWarpText
                text={resolvedTeam.meta.name}
                align="left"
                availableWidthPx={620}
                style={{
                  fontFamily: LEGEND_FONT,
                  fontSize: 'calc(30px * var(--stagex-hud-scale-legend, 1))',
                  lineHeight: 1.05,
                }}
                className="legend-trim font-bold uppercase tracking-[0.04em] text-white"
              />
              {resolvedTeam.meta.shortName && (
                <span className="font-mono text-[14px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]">
                  {resolvedTeam.meta.shortName}
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-[16px]">
            {resolvedTeam.sideLabel && (
              <span className="font-mono text-[14px] font-bold uppercase tracking-[0.14em] text-white/75">
                {resolvedTeam.sideLabel}
              </span>
            )}
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="text-[18px] font-bold uppercase tracking-[0.12em] text-white/90"
            >
              {sceneSubtitle}
            </span>
          </div>
        </header>
      )}

      {/* 5-Player Camera Grid: 3-Top + 2-Bottom Centered Pyramid (matching reference) OR 5-Across Studio Row */}
      <div className="my-auto flex w-full flex-col items-center justify-center">
        {isPyramid ? (
          <div
            data-testid="team-cam-pyramid-grid"
            className="flex w-full max-w-[1520px] flex-col items-center gap-[18px]"
          >
            {/* Top Row: 3 equal 16:9 cams */}
            <div className="grid w-full grid-cols-3 gap-[12px]">
              {topRow.map((entry) =>
                renderCamCell(entry, 'aspect-[16/9] w-full', false),
              )}
            </div>

            {/* Bottom Row: 2 centered 16:9 cams matching exact top-row cam width (2/3 width of 3-col grid) */}
            <div className="grid w-[66.4%] grid-cols-2 gap-[12px]">
              {bottomRow.map((entry) =>
                renderCamCell(entry, 'aspect-[16/9] w-full', false),
              )}
            </div>
          </div>
        ) : (
          <div
            data-testid="team-cam-row-grid"
            className="grid w-full grid-cols-5 gap-[12px]"
          >
            {camEntries.map((entry) =>
              renderCamCell(entry, 'aspect-[3/4] w-full max-h-[540px]', true),
            )}
          </div>
        )}
      </div>

      {/* Optional Bottom Live Match Score Bar */}
      {config.showMatchBar && (
        <footer
          data-testid="team-cam-match-bar"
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
        data-testid="scene-team-cam"
        data-transparent-mode="true"
        className="flex h-[1080px] w-[1920px] flex-col justify-center bg-transparent px-[140px] py-[72px]"
      >
        {stageBody}
      </section>
    );
  }

  return (
    <IemArenaShell
      testId="scene-team-cam"
      verticalTitle={sceneTitle}
      verticalSubtitle={sceneSubtitle}
      railTestId="team-cam-tourney-panel"
    >
      {stageBody}
    </IemArenaShell>
  );
}
