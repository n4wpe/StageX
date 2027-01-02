import React, { useMemo } from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { resolvePostMapViewModel, type PostMapPlayerRow } from '../../../utils/postMapLogic';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Post-Map Scoreboard & Series Maps Scene

const LEGEND_FONT =
  "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

function SideIconBadge({ side }: { side: 'CT' | 'T' }) {
  return (
    <img
      src={side === 'CT' ? '/icons/ct_logo.svg' : '/icons/t_logo.svg'}
      alt={side}
      className="h-[17px] w-[17px] shrink-0 object-contain"
    />
  );
}

function CenterTrophyBackdrop({
  trophyIconUrl,
  keyArtUrl,
  colorFilter,
}: {
  trophyIconUrl: string;
  keyArtUrl: string;
  colorFilter?: string;
}) {
  const assetUrl = trophyIconUrl.trim() || keyArtUrl.trim() || '/nothing.png';
  return (
    <img
      src={assetUrl}
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      style={colorFilter ? { filter: colorFilter } : undefined}
      className="max-h-[280px] max-w-[140px] object-contain opacity-45"
    />
  );
}

interface ScoreboardTableProps {
  rows: PostMapPlayerRow[];
  side: 'LEFT' | 'RIGHT';
  teamAccentColor: string;
  testId: string;
}

function PostMapTeamScoreboard({
  rows,
  side,
  teamAccentColor,
  testId,
}: ScoreboardTableProps) {
  const { hud } = useHudTranslation();
  const isLeft = side === 'LEFT';
  const gridColsClass = isLeft
    ? 'grid-cols-[minmax(0,1.45fr)_110px_82px_98px]'
    : 'grid-cols-[110px_82px_98px_minmax(0,1.45fr)]';

  return (
    <section
      data-testid={testId}
      className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden rounded-none border border-white/12 bg-[#050A16]/62 px-5 py-4 backdrop-blur-[6px]"
    >
      <div
        style={{ backgroundColor: teamAccentColor }}
        className="absolute inset-x-0 top-0 h-[3px]"
      />

      {/* Column Header Line */}
      <div
        className={`grid items-center gap-[8px] border-b border-white/12 pb-3 pt-1 ${gridColsClass}`}
      >
        {isLeft ? (
          <>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim pl-3 text-left text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
            >
              PLAYER
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-center text-[15px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]"
            >
              RATING
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-center text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
            >
              KILLS
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-center text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
            >
              ADR
            </span>
          </>
        ) : (
          <>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-center text-[15px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]"
            >
              RATING
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-center text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
            >
              KILLS
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-center text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
            >
              ADR
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim pr-3 text-right text-[15px] font-bold uppercase tracking-[0.16em] text-white/50"
            >
              PLAYER
            </span>
          </>
        )}
      </div>

      {/* 5-Player Rows */}
      <div className="flex flex-1 flex-col justify-between divide-y divide-white/10">
        {rows.length === 0 ? (
          <div
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim flex h-[280px] items-center justify-center text-[19px] font-bold uppercase tracking-[0.14em] text-white/45"
          >
            {hud.scenes.noPlayerStatsRecorded}
          </div>
        ) : (
          rows.map((row, idx) => {
            const isTop = row.isTopRated;

            const nameCell = (
              <div
                className={`flex h-[58px] min-w-0 items-center px-3 ${
                  isLeft ? 'justify-start text-left' : 'justify-end text-right'
                }`}
              >
                <SquareWarpText
                  testId={`${testId}-player-${idx}-name`}
                  text={row.alias}
                  align={isLeft ? 'left' : 'right'}
                  sidePaddingPx={0}
                  containerClassName="w-full"
                  style={{ fontFamily: LEGEND_FONT }}
                  className={`legend-trim text-[25px] font-bold uppercase tracking-[0.04em] ${
                    isTop ? 'text-[#FFEE00]' : 'text-white'
                  }`}
                />
              </div>
            );

            const ratingCell = (
              <div
                data-testid={`${testId}-player-${idx}-rating`}
                style={{ fontFamily: LEGEND_FONT }}
                className={`legend-trim flex h-[58px] items-center justify-center text-[27px] font-bold tabular-nums ${
                  isTop ? 'text-[#FFEE00]' : 'text-white'
                }`}
              >
                {row.sxRating.toFixed(2)}
              </div>
            );

            const killsCell = (
              <div
                data-testid={`${testId}-player-${idx}-kills`}
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim flex h-[58px] items-center justify-center text-[27px] font-bold text-white tabular-nums"
              >
                {row.kills}
              </div>
            );

            const adrCell = (
              <div
                data-testid={`${testId}-player-${idx}-adr`}
                style={{ fontFamily: LEGEND_FONT }}
                className={`legend-trim flex h-[58px] items-center justify-center text-[27px] font-bold tabular-nums ${
                  isTop ? 'text-[#EEBB26]' : 'text-white/75'
                }`}
              >
                {row.adr.toFixed(1)}
              </div>
            );

            return (
              <div
                key={row.steamId64}
                data-testid={`${testId}-row-${idx}`}
                data-top-rated={isTop ? 'true' : 'false'}
                className={`grid items-center gap-[8px] ${gridColsClass} ${
                  isTop ? 'bg-[#FFEE00]/10' : ''
                }`}
              >
                {isLeft ? (
                  <>
                    {nameCell}
                    {ratingCell}
                    {killsCell}
                    {adrCell}
                  </>
                ) : (
                  <>
                    {ratingCell}
                    {killsCell}
                    {adrCell}
                    {nameCell}
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

export function PostMapScene() {
  const { hud } = useHudTranslation();
  const {
    matchConfig,
    matchHistory,
    hydratedTeamA,
    hydratedTeamB,
    live,
    liveLedger,
    players,
    activeFixtureId,
    branding,
    audioConfig,
    screenshotGameVersion,
  } = useStageX();

  const vm = useMemo(
    () =>
      resolvePostMapViewModel({
        matchConfig,
        matchHistory,
        hydratedTeamA,
        hydratedTeamB,
        live,
        liveLedger,
        players,
        activeFixtureId,
        halftimeFormat: audioConfig.halftimeFormat,
        screenshotGameVersion,
      }),
    [
      matchConfig,
      matchHistory,
      hydratedTeamA,
      hydratedTeamB,
      live,
      liveLedger,
      players,
      activeFixtureId,
      audioConfig.halftimeFormat,
      screenshotGameVersion,
    ],
  );

  const teamALogoBg = resolveTeamLogoBgColor(hydratedTeamA.meta, '#0086F8');
  const teamBLogoBg = resolveTeamLogoBgColor(hydratedTeamB.meta, '#BF8008');
  const trophyFilter = getLogoColorFilter(branding.trophyIconColorMode);
  const teamALeading = vm.seriesScoreA > vm.seriesScoreB;
  const teamBLeading = vm.seriesScoreB > vm.seriesScoreA;

  return (
    <IemArenaShell
      testId="scene-post-map"
      verticalTitle={hud.scenes.postMap}
      verticalSubtitle={vm.justPlayedMapTitle}
      railTestId="post-map-right-rail"
    >
      <div
        data-testid="post-map-stage"
        className="relative flex h-full w-full flex-col justify-between gap-5 overflow-hidden"
      >
        {/* TOP GLASS HEADER: Team A + Opening Duels | Series Score | Team B + Opening Duels */}
        <header
          data-testid="post-map-header"
          className="relative grid w-full shrink-0 grid-cols-[1fr_220px_1fr] items-center gap-6 overflow-hidden rounded-none border border-white/12 bg-[#050A16]/62 px-7 py-4 backdrop-blur-[6px]"
        >
          <div
            style={{ backgroundColor: teamALogoBg }}
            className="absolute left-0 top-0 h-[3px] w-1/2"
          />
          <div
            style={{ backgroundColor: teamBLogoBg }}
            className="absolute right-0 top-0 h-[3px] w-1/2"
          />

          {/* Team A Wing */}
          <div
            data-testid="post-map-team-a-banner"
            className="flex min-w-0 items-center justify-end gap-5 text-right"
          >
            <div className="flex min-w-0 flex-1 flex-col items-end justify-center gap-1.5">
              <SquareWarpText
                text={hydratedTeamA.meta.name}
                align="right"
                sidePaddingPx={2}
                containerClassName="w-full"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[42px] font-bold uppercase tracking-[0.03em] text-white"
                innerClassName="optical-legend"
              />
              <span
                data-testid="post-map-team-a-opening-duels"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[16px] font-bold uppercase tracking-[0.14em] text-white/65 tabular-nums"
              >
                OPENING DUELS {vm.teamAOpeningWon}/{vm.totalOpeningDuels}
              </span>
            </div>

            <div
              style={{ backgroundColor: teamALogoBg }}
              className="flex h-[84px] w-[84px] shrink-0 items-center justify-center overflow-hidden rounded-none p-2.5"
            >
              <TeamLogo
                team={hydratedTeamA.meta}
                size={58}
                colorModeOverride={hydratedTeamA.meta.logoColorMode ?? 'ORIGINAL'}
              />
            </div>
          </div>

          {/* Center Series Score */}
          <div
            data-testid="post-map-series-score-box"
            className="flex shrink-0 flex-col items-center justify-center"
          >
            <div className="flex items-center justify-center gap-3.5 tabular-nums">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className={`legend-trim text-[66px] font-bold leading-none ${
                  teamALeading ? 'text-[#FFEE00]' : 'text-white'
                }`}
              >
                {vm.seriesScoreA}
              </span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[32px] font-bold leading-none text-white/35"
              >
                –
              </span>
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className={`legend-trim text-[66px] font-bold leading-none ${
                  teamBLeading ? 'text-[#FFEE00]' : 'text-white'
                }`}
              >
                {vm.seriesScoreB}
              </span>
            </div>
          </div>

          {/* Team B Wing */}
          <div
            data-testid="post-map-team-b-banner"
            className="flex min-w-0 items-center justify-start gap-5 text-left"
          >
            <div
              style={{ backgroundColor: teamBLogoBg }}
              className="flex h-[84px] w-[84px] shrink-0 items-center justify-center overflow-hidden rounded-none p-2.5"
            >
              <TeamLogo
                team={hydratedTeamB.meta}
                size={58}
                colorModeOverride={hydratedTeamB.meta.logoColorMode ?? 'ORIGINAL'}
              />
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-start justify-center gap-1.5">
              <SquareWarpText
                text={hydratedTeamB.meta.name}
                align="left"
                sidePaddingPx={2}
                containerClassName="w-full"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[42px] font-bold uppercase tracking-[0.03em] text-white"
                innerClassName="optical-legend"
              />
              <span
                data-testid="post-map-team-b-opening-duels"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[16px] font-bold uppercase tracking-[0.14em] text-white/65 tabular-nums"
              >
                OPENING DUELS {vm.teamBOpeningWon}/{vm.totalOpeningDuels}
              </span>
            </div>
          </div>
        </header>

        {/* MIDDLE STRIP: SERIES MAPS */}
        <section
          data-testid="post-map-series-maps-strip"
          className="flex w-full shrink-0 items-stretch justify-center gap-3.5"
        >
          {vm.seriesMaps.slice(0, 5).map((card, idx) => {
            const pickerTeam =
              card.pickerSlot === 'TEAM_B'
                ? hydratedTeamB.meta
                : card.pickerSlot === 'TEAM_A'
                ? hydratedTeamA.meta
                : null;
            const pickerBg = card.pickerSlot === 'TEAM_B' ? teamBLogoBg : teamALogoBg;

            return (
              <div
                key={card.id}
                data-testid={`post-map-card-${idx}`}
                data-map-key={card.mapKey}
                data-just-played={card.isJustPlayed ? 'true' : 'false'}
                className={`relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-none border bg-[#050A16]/72 backdrop-blur-[6px] ${
                  card.isJustPlayed
                    ? 'border-[#FFEE00]'
                    : card.isPlayed
                    ? 'border-white/18'
                    : 'border-white/10'
                }`}
              >
                {card.isJustPlayed && (
                  <div className="absolute inset-x-0 top-0 z-10 h-[3px] bg-[#FFEE00]" />
                )}

                {/* Map Header Bar */}
                <div
                  className={`flex h-[38px] items-center justify-between border-b border-white/10 px-3 ${
                    card.isJustPlayed
                      ? 'bg-[#FFEE00]/12 text-[#FFEE00]'
                      : card.isPlayed
                      ? 'text-white'
                      : 'text-white/45'
                  }`}
                >
                  <SquareWarpText
                    text={card.displayName}
                    align="left"
                    sidePaddingPx={0}
                    containerClassName="min-w-0 flex-1 pr-2"
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[20px] font-bold uppercase tracking-[0.06em]"
                  />
                  {card.isJustPlayed && (
                    <span
                      data-testid="post-map-just-played-badge"
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim shrink-0 text-[12px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
                    >
                      {hud.scenes.justPlayed}
                    </span>
                  )}
                </div>

                {/* Map Screenshot & Score Overlay */}
                <div className="relative h-[98px] w-full overflow-hidden bg-[#050A16]">
                  {card.screenshotUrl && (
                    <img
                      src={card.screenshotUrl}
                      alt={card.displayName}
                      referrerPolicy="no-referrer"
                      className={`h-full w-full object-cover ${
                        card.isUpcoming
                          ? 'grayscale brightness-[0.4] contrast-110'
                          : card.isJustPlayed
                          ? 'brightness-[0.82]'
                          : 'brightness-[0.6]'
                      }`}
                    />
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-b from-[#050A16]/25 via-[#050A16]/40 to-[#050A16]/85"
                  />

                  <div className="absolute inset-0 flex items-center justify-center px-3">
                    {card.defaultWinner ? (
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim rounded-none bg-[#FFEE00] px-3 py-1 text-[20px] font-bold uppercase tracking-[0.06em] text-[#05070B] tabular-nums"
                      >
                        {(card.defaultWinner === 'teamA'
                          ? hydratedTeamA.meta.shortName
                          : hydratedTeamB.meta.shortName) +
                          ' · ' +
                          (card.defaultWinLabel || 'W / FF')}
                      </span>
                    ) : card.scoreA !== null && card.scoreB !== null ? (
                      <span
                        data-testid={`post-map-card-${idx}-score`}
                        style={{
                          fontFamily: LEGEND_FONT,
                          textShadow: '0 2px 10px rgba(0, 0, 0, 0.9)',
                        }}
                        className={`legend-trim text-[44px] font-bold leading-none tracking-[0.04em] tabular-nums ${
                          card.isJustPlayed ? 'text-[#FFEE00]' : 'text-white'
                        }`}
                      >
                        {card.scoreA} – {card.scoreB}
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Bottom Bar: Team A + Side | PICKED / DECIDER | Side + Team B */}
                <div
                  className={`flex h-[34px] items-center justify-between border-t border-white/10 bg-[#050A16]/80 px-2 ${
                    card.isUpcoming ? 'opacity-55 grayscale' : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <div
                      style={{ backgroundColor: teamALogoBg }}
                      className="flex h-[22px] w-[22px] items-center justify-center overflow-hidden rounded-none p-[2px]"
                    >
                      <TeamLogo
                        team={hydratedTeamA.meta}
                        size={16}
                        colorModeOverride={hydratedTeamA.meta.logoColorMode ?? 'ORIGINAL'}
                      />
                    </div>
                    <SideIconBadge side={card.teamAStartingSide} />
                  </div>

                  <div className="flex items-center gap-1.5">
                    {pickerTeam && (
                      <div
                        style={{ backgroundColor: pickerBg }}
                        className="flex h-[19px] w-[19px] items-center justify-center overflow-hidden rounded-none p-[2px]"
                      >
                        <TeamLogo
                          team={pickerTeam}
                          size={13}
                          colorModeOverride={pickerTeam.logoColorMode ?? 'ORIGINAL'}
                        />
                      </div>
                    )}
                    <span
                      style={{ fontFamily: LEGEND_FONT }}
                      className={`legend-trim text-[13px] font-bold uppercase tracking-[0.12em] ${
                        card.isJustPlayed ? 'text-[#FFEE00]' : 'text-white/75'
                      }`}
                    >
                      {card.action === 'DECIDER' ? hud.scenes.decider : hud.scenes.pick}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <SideIconBadge side={card.teamBStartingSide} />
                    <div
                      style={{ backgroundColor: teamBLogoBg }}
                      className="flex h-[22px] w-[22px] items-center justify-center overflow-hidden rounded-none p-[2px]"
                    >
                      <TeamLogo
                        team={hydratedTeamB.meta}
                        size={16}
                        colorModeOverride={hydratedTeamB.meta.logoColorMode ?? 'ORIGINAL'}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        {/* BOTTOM DUAL SCOREBOARD + CENTER TROPHY */}
        <div
          data-testid="post-map-scoreboards"
          className={`relative grid min-h-0 flex-1 items-stretch gap-4 ${
            branding.trophyIconUrl?.trim() || branding.keyArtUrl?.trim()
              ? 'grid-cols-[1fr_84px_1fr]'
              : 'grid-cols-[1fr_1fr]'
          }`}
        >
          <PostMapTeamScoreboard
            rows={vm.teamAPlayers}
            side="LEFT"
            teamAccentColor={teamALogoBg}
            testId="post-map-team-a-table"
          />

          {(branding.trophyIconUrl?.trim() || branding.keyArtUrl?.trim()) && (
            <div className="pointer-events-none flex h-full items-center justify-center">
              <CenterTrophyBackdrop
                trophyIconUrl={branding.trophyIconUrl || ''}
                keyArtUrl={branding.keyArtUrl || ''}
                colorFilter={trophyFilter}
              />
            </div>
          )}

          <PostMapTeamScoreboard
            rows={vm.teamBPlayers}
            side="RIGHT"
            teamAccentColor={teamBLogoBg}
            testId="post-map-team-b-table"
          />
        </div>
      </div>
    </IemArenaShell>
  );
}
