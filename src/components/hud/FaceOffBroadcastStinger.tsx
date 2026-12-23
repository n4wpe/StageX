import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import type { LogoColorMode } from '../../types/stagex';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../utils/logoColorMode';
import { buildVerticalRailSceneBgStyle } from '../../utils/hudBgLoader';
import {
  isTwoZoneEslScene,
  resolveFaceOffTeamRosterEntries,
} from '../../utils/stagexLogic';
import { PlayerAvatar } from '../shared/PlayerAvatar';
import { PlayerFlag } from '../shared/PlayerFlag';
import { VerticalWarpText } from '../shared/SquareWarpText';
import { TeamLogo } from '../shared/TeamLogo';
import { useHudEmbedded } from './HudModeContext';
import { scheduleUnthrottledTimeout } from '../../utils/unthrottledTicker';

// TODO: Insert Mockplus SVG/CSS layout here

const MAIN_ZONE_HEIGHT_PX = 988;
const RAIL_TOP_PADDING_PX = 36;
const RAIL_BOTTOM_PADDING_PX = 36;
const RAIL_SIDE_PADDING_PX = 36;
const LOGO_TILE_SIZE_PX = 112;
const TILE_TO_NAME_GAP_PX = 28;
const VERTICAL_NAME_FONT_SIZE_PX = 64;
const MAX_VERTICAL_TEAM_NAME_PX =
  MAIN_ZONE_HEIGHT_PX -
  RAIL_TOP_PADDING_PX -
  LOGO_TILE_SIZE_PX -
  TILE_TO_NAME_GAP_PX -
  RAIL_BOTTOM_PADDING_PX;

const ROSTER_MAX_COLUMN_WIDTH_PX = 460;
const ROSTER_FONT_SIZE_PX = 69.6;
const ROSTER_ROW_GAP_PX = 29.1;
const FLAG_WIDTH_PX = 94.9;
const FLAG_HEIGHT_PX = 57;
const WIPE_SETTLE_MS = 1170;

function resolveMonochromeCrestMode(mode?: LogoColorMode): LogoColorMode {
  return mode ?? 'ORIGINAL';
}

const AutoFitRosterName: React.FC<{
  alias: string;
  side: 'left' | 'right';
  index: number;
}> = ({ alias, side, index }) => {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const [scaleX, setScaleX] = useState(1);

  useLayoutEffect(() => {
    const measure = () => {
      const el = spanRef.current;
      if (!el) return;
      const w = el.scrollWidth;
      if (w > ROSTER_MAX_COLUMN_WIDTH_PX) {
        setScaleX(ROSTER_MAX_COLUMN_WIDTH_PX / w);
      } else {
        setScaleX(1);
      }
    };
    measure();
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [alias]);

  return (
    <span
      ref={spanRef}
      data-testid={`faceoff-roster-${side}-${index}`}
      className="legend-trim"
      style={{
        fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
        fontSize: `calc(${ROSTER_FONT_SIZE_PX}px * var(--stagex-hud-scale-legend, 1))`,
        fontWeight: 700,
        lineHeight: 1,
        letterSpacing: '0.04em',
        color: '#FFFFFF',
        whiteSpace: 'nowrap',
        textTransform: 'uppercase',
        display: 'inline-block',
        transformOrigin: 'center',
        transform: scaleX < 1 ? `scaleX(${scaleX})` : 'none',
      }}
    >
      {alias}
    </span>
  );
};

const VerticalRotatedTeamName: React.FC<{
  teamName: string;
  anchorLeftPx: number;
  testId: string;
}> = ({ teamName, anchorLeftPx, testId }) => {
  const textRef = useRef<HTMLHeadingElement | null>(null);
  const [scaleX, setScaleX] = useState(1);

  useLayoutEffect(() => {
    const measure = () => {
      const el = textRef.current;
      if (!el) return;
      const w = el.scrollWidth;
      if (w > MAX_VERTICAL_TEAM_NAME_PX) {
        setScaleX(MAX_VERTICAL_TEAM_NAME_PX / w);
      } else {
        setScaleX(1);
      }
    };
    measure();
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [teamName]);

  return (
    <h2
      ref={textRef}
      data-testid={testId}
      className="legend-trim m-0 p-0"
      style={{
        position: 'absolute',
        left: `${anchorLeftPx}px`,
        top: `calc(100% - ${RAIL_BOTTOM_PADDING_PX}px)`,
        transformOrigin: 'top left',
        transform: scaleX < 1 ? `rotate(-90deg) scaleX(${scaleX})` : 'rotate(-90deg)',
        writingMode: 'horizontal-tb',
        fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
        fontSize: `calc(${VERTICAL_NAME_FONT_SIZE_PX}px * var(--stagex-hud-scale-legend, 1))`,
        fontWeight: 700,
        lineHeight: 1,
        letterSpacing: '0.05em',
        color: '#FFFFFF',
        whiteSpace: 'nowrap',
        textTransform: 'uppercase',
      }}
    >
      {teamName}
    </h2>
  );
};

export interface FaceOffBroadcastStingerProps {
  playId: string;
  isExiting: boolean;
}

export const FaceOffBroadcastStinger: React.FC<FaceOffBroadcastStingerProps> = ({
  playId,
  isExiting,
}) => {
  const { activeScene, branding, tournament, players, matchConfig, hydratedTeamA, hydratedTeamB } =
    useStageX();
  const isEmbeddedMonitor = useHudEmbedded();
  const enteredFromRailRef = useRef<boolean>(isTwoZoneEslScene(activeScene));
  const [entranceSettled, setEntranceSettled] = useState<boolean>(isEmbeddedMonitor);
  const [tourneyLogoFailed, setTourneyLogoFailed] = useState(false);
  const [organizerLogoFailed, setOrganizerLogoFailed] = useState(false);

  useEffect(() => {
    if (isEmbeddedMonitor) {
      setEntranceSettled(true);
      return;
    }
    setEntranceSettled(false);
    return scheduleUnthrottledTimeout(() => {
      setEntranceSettled(true);
    }, WIPE_SETTLE_MS);
  }, [isEmbeddedMonitor, playId]);

  useEffect(() => {
    setTourneyLogoFailed(false);
  }, [branding.keyArtUrl]);

  useEffect(() => {
    setOrganizerLogoFailed(false);
  }, [branding.organizerLogoUrl]);

  const tournamentLogoUrl = (branding.keyArtUrl || '').trim();
  const tourneyLogoFilter = getLogoColorFilter(branding.tournamentLogoColorMode);
  const organizerLogoUrl = (branding.organizerLogoUrl || '').trim();
  const organizerFilter = getLogoColorFilter(branding.organizerLogoColorMode);

  const seasonLabel = (
    branding.tourneyPanelSeasonLabel ||
    tournament.season ||
    ''
  )
    .trim()
    .toUpperCase();

  const tournamentLabel = (
    branding.tourneyPanelTournamentLabel ||
    branding.tournamentTitle ||
    tournament.name ||
    'STAGEX'
  )
    .trim()
    .toUpperCase();

  const teamALogoBg = resolveTeamLogoBgColor(hydratedTeamA.meta, '#00D2FF');
  const teamBLogoBg = resolveTeamLogoBgColor(hydratedTeamB.meta, '#FFB800');
  const teamAName = (hydratedTeamA.meta.name || 'TEAM A').trim().toUpperCase();
  const teamBName = (hydratedTeamB.meta.name || 'TEAM B').trim().toUpperCase();

  const resolvedTeamAId = (matchConfig.teamAId || hydratedTeamA.meta.id || '').trim();
  const resolvedTeamBId = (matchConfig.teamBId || hydratedTeamB.meta.id || '').trim();

  // Pull directly from configured Players directory first so rosters always render offline without live GSI
  const rosterA = resolveFaceOffTeamRosterEntries({
    teamId: resolvedTeamAId,
    configuredPlayers: players,
    liveHydratedPlayers: hydratedTeamA.players,
    limit: 5,
  });
  const rosterB = resolveFaceOffTeamRosterEntries({
    teamId: resolvedTeamBId,
    configuredPlayers: players,
    liveHydratedPlayers: hydratedTeamB.players,
    limit: 5,
  });

  const leftRailNameLeftPx =
    RAIL_SIDE_PADDING_PX + (LOGO_TILE_SIZE_PX - VERTICAL_NAME_FONT_SIZE_PX) / 2;
  const rightRailNameLeftPx =
    1751 -
    RAIL_SIDE_PADDING_PX -
    LOGO_TILE_SIZE_PX +
    (LOGO_TILE_SIZE_PX - VERTICAL_NAME_FONT_SIZE_PX) / 2;

  const isRailEntrance = !isEmbeddedMonitor && !isExiting && enteredFromRailRef.current;
  const isFirstEntrance = !isEmbeddedMonitor && !isExiting && !enteredFromRailRef.current;
  const exitIntoRail = isTwoZoneEslScene(activeScene);
  const isRailExit = !isEmbeddedMonitor && isExiting && exitIntoRail;
  const isFullExit = !isEmbeddedMonitor && isExiting && !exitIntoRail;

  const activeOuterEntrance = isFirstEntrance && !entranceSettled;
  const activeInnerEntrance = isRailEntrance && !entranceSettled;

  const outerMaskClass = activeOuterEntrance
    ? 'animate-gpu-wipe-in-mask'
    : isFullExit
    ? 'animate-gpu-wipe-out-mask'
    : '';
  const outerCounterClass = activeOuterEntrance
    ? 'animate-gpu-wipe-in-counter'
    : isFullExit
    ? 'animate-gpu-wipe-out-counter'
    : '';

  const innerMaskClass = activeInnerEntrance
    ? 'animate-gpu-wipe-in-mask'
    : isRailExit
    ? 'animate-gpu-wipe-out-mask'
    : '';
  const innerCounterClass = activeInnerEntrance
    ? 'animate-gpu-wipe-in-counter'
    : isRailExit
    ? 'animate-gpu-wipe-out-counter'
    : '';

  const tourneyPanelSweepClass = activeOuterEntrance
    ? 'animate-tourney-panel-sweep'
    : isFullExit
    ? 'animate-tourney-panel-exit'
    : '';

  const keepOuterFrameTransparent = activeInnerEntrance || isRailExit;
  const showOuterLeadingLine = activeOuterEntrance || isFullExit;
  const showInnerLeadingLine = activeInnerEntrance || isRailExit;
  const lineFadeClass = isExiting
    ? 'animate-main-zone-wipe-line-fade-exit'
    : 'animate-main-zone-wipe-line-fade';

  return (
    <div
      data-testid="hud-intro-stinger-overlay"
      data-stinger-kind="BUILTIN"
      data-stinger-variant="FACE_OFF"
      data-stinger-play-id={playId}
      data-stinger-exiting={isExiting ? 'true' : 'false'}
      data-stinger-rail-mode={
        isExiting
          ? exitIntoRail
            ? 'RAIL_TO_RAIL'
            : 'FULL_EXIT'
          : enteredFromRailRef.current
          ? 'RAIL_TO_RAIL'
          : 'FIRST_ENTRY'
      }
      className="pointer-events-none absolute inset-0 z-50 h-[1080px] w-[1920px] overflow-hidden bg-transparent text-[#FFFFFF] select-none"
    >
      {/* OUTER 1920px WIPE CLIPPER: animates ONLY when entering from/exiting to gameplay */}
      <div
        data-testid="faceoff-stinger-main-zone-wipe"
        className={`${outerMaskClass} absolute top-0 bottom-0 -left-[153px] w-[1920px] overflow-hidden`}
      >
        <div className={`${outerCounterClass} absolute inset-0`}>
          {/* FULL-BLEED PURE BLACK BACKDROP FRAME (#000000): transparent during rail-to-rail wipes */}
          <div
            data-testid="faceoff-stinger-main-zone-frame"
            style={{ border: 'none', outline: 'none', boxShadow: 'none' }}
            className={`absolute top-0 bottom-0 left-[153px] w-[1767px] ${
              keepOuterFrameTransparent ? 'bg-transparent' : 'bg-[#000000]'
            }`}
          >
            {/* LEFT MAIN ZONE: 1751 x 988px @ (16, 46), universal 5px corner radius */}
            <div
              data-testid="faceoff-stinger-main-zone"
              style={{ borderRadius: '5px', border: 'none', outline: 'none', boxShadow: 'none' }}
              className="absolute top-[46px] bottom-[46px] left-[16px] w-[1751px] overflow-hidden"
            >
              {/* INNER RAIL-TO-RAIL CURTAIN MASK */}
              <div
                data-testid="faceoff-stinger-rail-mask"
                style={{ borderRadius: '5px' }}
                className={`${innerMaskClass} relative h-full w-full overflow-hidden`}
              >
                <div
                  data-testid="faceoff-stinger-main-zone-bg"
                  data-custom-scene-bg={branding.verticalRailSceneBgUrl?.trim() ? 'true' : 'false'}
                  style={buildVerticalRailSceneBgStyle(branding.verticalRailSceneBgUrl)}
                  className={`${innerCounterClass} relative h-full w-full overflow-hidden`}
                >
                  {/* TOP-CENTER TOURNAMENT EMBLEM */}
                  <div
                    data-testid="faceoff-stinger-tournament-logo"
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-faceoff-vs-pop'
                    } pointer-events-none absolute top-[28px] left-1/2 z-30 flex h-[156px] w-[240px] -translate-x-1/2 items-center justify-center`}
                  >
                    {tournamentLogoUrl && !tourneyLogoFailed && (
                      <img
                        src={tournamentLogoUrl}
                        alt={branding.tournamentTitle || 'Tournament'}
                        referrerPolicy="no-referrer"
                        onError={() => setTourneyLogoFailed(true)}
                        style={tourneyLogoFilter ? { filter: tourneyLogoFilter } : undefined}
                        className="max-h-[156px] max-w-[220px] object-contain"
                      />
                    )}
                  </div>

                  {/* LEFT TEAM IDENTITY RAIL: Accent Tile (112x112) + Vertical Team Name (-90deg) */}
                  <div
                    data-testid="faceoff-stinger-team-a-tile"
                    style={{ backgroundColor: teamALogoBg }}
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-faceoff-tile-left'
                    } absolute top-[36px] left-[36px] z-20 flex h-[112px] w-[112px] items-center justify-center overflow-hidden rounded-[5px] p-3.5 shadow-none`}
                  >
                    <TeamLogo
                      team={hydratedTeamA.meta}
                      size={80}
                      colorModeOverride={resolveMonochromeCrestMode(
                        hydratedTeamA.meta.logoColorMode,
                      )}
                    />
                  </div>
                  <div
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-faceoff-rail-up'
                    } pointer-events-none absolute inset-0 z-20`}
                  >
                    <VerticalRotatedTeamName
                      teamName={teamAName}
                      anchorLeftPx={leftRailNameLeftPx}
                      testId="faceoff-stinger-team-a-name"
                    />
                  </div>

                  {/* TEAM A COUNTRY FLAG (94.9px x 57px): Directly to the right of Team A Accent Tile, top-aligned */}
                  <div
                    data-testid="faceoff-stinger-flag-a-wrap"
                    style={{
                      position: 'absolute',
                      top: '36px',
                      left: '168px',
                      width: `${FLAG_WIDTH_PX}px`,
                      height: `${FLAG_HEIGHT_PX}px`,
                    }}
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-faceoff-tile-left'
                    } z-20 overflow-hidden rounded-[5px] shadow-none`}
                  >
                    <PlayerFlag
                      countryCode={hydratedTeamA.meta.country}
                      cdnWidth={160}
                      alt={`${teamAName} Flag`}
                      testId="faceoff-stinger-flag-a"
                      className="h-[57px] w-[94.9px] object-cover"
                    />
                  </div>

                  {/* RIGHT TEAM IDENTITY RAIL: Accent Tile (112x112) + Vertical Team Name (-90deg) */}
                  <div
                    data-testid="faceoff-stinger-team-b-tile"
                    style={{ backgroundColor: teamBLogoBg }}
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-faceoff-tile-right'
                    } absolute top-[36px] right-[36px] z-20 flex h-[112px] w-[112px] items-center justify-center overflow-hidden rounded-[5px] p-3.5 shadow-none`}
                  >
                    <TeamLogo
                      team={hydratedTeamB.meta}
                      size={80}
                      colorModeOverride={resolveMonochromeCrestMode(
                        hydratedTeamB.meta.logoColorMode,
                      )}
                    />
                  </div>
                  <div
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-faceoff-rail-up'
                    } pointer-events-none absolute inset-0 z-20`}
                  >
                    <VerticalRotatedTeamName
                      teamName={teamBName}
                      anchorLeftPx={rightRailNameLeftPx}
                      testId="faceoff-stinger-team-b-name"
                    />
                  </div>

                  {/* TEAM B COUNTRY FLAG (94.9px x 57px): Directly to the left of Team B Accent Tile, top-aligned */}
                  <div
                    data-testid="faceoff-stinger-flag-b-wrap"
                    style={{
                      position: 'absolute',
                      top: '36px',
                      right: '168px',
                      width: `${FLAG_WIDTH_PX}px`,
                      height: `${FLAG_HEIGHT_PX}px`,
                    }}
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-faceoff-tile-right'
                    } z-20 overflow-hidden rounded-[5px] shadow-none`}
                  >
                    <PlayerFlag
                      countryCode={hydratedTeamB.meta.country}
                      cdnWidth={160}
                      alt={`${teamBName} Flag`}
                      testId="faceoff-stinger-flag-b"
                      className="h-[57px] w-[94.9px] object-cover"
                    />
                  </div>

                  {/* TEAM A STACKED 5-PLAYER ROSTER WITH UNIFIED AVATARS */}
                  <div
                    data-testid="faceoff-stinger-roster-a"
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: '168px',
                      width: '588px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      rowGap: `${ROSTER_ROW_GAP_PX}px`,
                    }}
                    className="z-20"
                  >
                    {rosterA.map((entry, idx) => (
                      <div
                        key={`a-${idx}-${entry.steamId64}-${entry.alias}`}
                        style={
                          isEmbeddedMonitor ? undefined : { animationDelay: `${160 + idx * 45}ms` }
                        }
                        className={`${
                          isEmbeddedMonitor ? '' : 'animate-faceoff-roster-item'
                        } flex items-center justify-center gap-5`}
                      >
                        <PlayerAvatar
                          testId={`faceoff-roster-left-${idx}-avatar`}
                          avatarUrl={entry.avatarUrl}
                          alt={entry.alias}
                          className="h-[58px] w-[58px] shrink-0 overflow-hidden rounded-[5px] border border-white/15 bg-[#091224]"
                          iconClassName="h-[32px] w-[32px] text-white/25"
                        />
                        <AutoFitRosterName alias={entry.alias} side="left" index={idx} />
                      </div>
                    ))}
                  </div>

                  {/* TEAM B STACKED 5-PLAYER ROSTER WITH UNIFIED AVATARS */}
                  <div
                    data-testid="faceoff-stinger-roster-b"
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      right: '168px',
                      width: '588px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      rowGap: `${ROSTER_ROW_GAP_PX}px`,
                    }}
                    className="z-20"
                  >
                    {rosterB.map((entry, idx) => (
                      <div
                        key={`b-${idx}-${entry.steamId64}-${entry.alias}`}
                        style={
                          isEmbeddedMonitor ? undefined : { animationDelay: `${160 + idx * 45}ms` }
                        }
                        className={`${
                          isEmbeddedMonitor ? '' : 'animate-faceoff-roster-item'
                        } flex items-center justify-center gap-5`}
                      >
                        <AutoFitRosterName alias={entry.alias} side="right" index={idx} />
                        <PlayerAvatar
                          testId={`faceoff-roster-right-${idx}-avatar`}
                          avatarUrl={entry.avatarUrl}
                          alt={entry.alias}
                          className="h-[58px] w-[58px] shrink-0 overflow-hidden rounded-[5px] border border-white/15 bg-[#091224]"
                          iconClassName="h-[32px] w-[32px] text-white/25"
                        />
                      </div>
                    ))}
                  </div>

                  {/* CENTER TOWERING BROADCAST YELLOW (#FFEE00) STACKED V / S */}
                  <div
                    data-testid="faceoff-stinger-center-vs"
                    className="pointer-events-none absolute top-1/2 left-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
                  >
                    <div
                      className={`${
                        isEmbeddedMonitor ? '' : 'animate-faceoff-vs-pop'
                      } flex flex-col items-center justify-center text-center`}
                    >
                      <span
                        style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
                        className="legend-trim block text-[216px] font-bold uppercase leading-[0.86] text-[#FFEE00]"
                      >
                        V
                      </span>
                      <span
                        style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
                        className="legend-trim mt-[6px] block text-[216px] font-bold uppercase leading-[0.86] text-[#FFEE00]"
                      >
                        S
                      </span>
                    </div>
                  </div>
                </div>

                {/* 1pt (1.33px) White Leading-Edge Wipe Line for Rail-to-Rail Entrance / Exit */}
                {showInnerLeadingLine && (
                  <div
                    data-testid="faceoff-wipe-leading-line"
                    aria-hidden="true"
                    style={{
                      width: '1.33px',
                      backgroundColor: '#FFFFFF',
                      boxShadow: 'none',
                    }}
                    className={`${lineFadeClass} pointer-events-none absolute top-0 bottom-0 right-0 z-40`}
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 1pt (1.33px) White Leading-Edge Wipe Line for First-Entry / Full-Exit */}
        {showOuterLeadingLine && (
          <div
            data-testid="faceoff-wipe-leading-line"
            aria-hidden="true"
            style={{
              width: '1.33px',
              backgroundColor: '#FFFFFF',
              boxShadow: 'none',
            }}
            className={`${lineFadeClass} pointer-events-none absolute top-[46px] bottom-[46px] right-0 z-40`}
          />
        )}
      </div>

      {/* RIGHT-EDGE TOURNEY PANEL: 153 x 1080px solid #000000 flushed right:0 top:0, stationary on rail-to-rail cuts */}
      <aside
        data-testid="faceoff-stinger-tourney-panel"
        style={{
          backgroundColor: '#000000',
          border: 'none',
          outline: 'none',
          boxShadow: 'none',
        }}
        className={`${tourneyPanelSweepClass} absolute top-0 right-0 z-30 flex h-[1080px] w-[153px] flex-col items-center justify-between py-[52px]`}
      >
        <div className="flex flex-1 items-start justify-center overflow-visible pt-2">
          {seasonLabel && (
            <VerticalWarpText
              text={seasonLabel}
              testId="faceoff-tourney-season"
              availableHeightPx={340}
              endPaddingPx={4}
              style={{
                fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
              }}
              className="legend-trim text-[21px] font-bold uppercase leading-none tracking-[4px] text-[#FFFFFF]/85"
            />
          )}
        </div>

        <div className="my-4 flex flex-[1.4] items-center justify-center overflow-visible">
          <VerticalWarpText
            text={tournamentLabel}
            testId="faceoff-tourney-title"
            availableHeightPx={420}
            endPaddingPx={4}
            style={{
              fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
            }}
            className="legend-trim text-[21px] font-bold uppercase leading-none tracking-[4px] text-[#FFFFFF]"
          />
        </div>

        <div
          data-testid="faceoff-tourney-organizer-logo"
          className="flex h-[96px] w-[108px] shrink-0 items-center justify-center overflow-hidden pb-1"
        >
          {organizerLogoUrl && !organizerLogoFailed && (
            <img
              src={organizerLogoUrl}
              alt="Tournament Organizer"
              referrerPolicy="no-referrer"
              onError={() => setOrganizerLogoFailed(true)}
              style={organizerFilter ? { filter: organizerFilter } : undefined}
              className="max-h-[82px] max-w-[96px] object-contain"
            />
          )}
        </div>
      </aside>
    </div>
  );
};
