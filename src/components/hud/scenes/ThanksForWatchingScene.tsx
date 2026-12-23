import React, { useEffect, useState } from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import type { TeamMetadata } from '../../../types/stagex';
import { formatFixtureTimeHHMM, getDayRecapFixtures } from '../../../utils/stagexLogic';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Thanks For Watching Outro Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

const FALLBACK_TEAM: TeamMetadata = {
  id: 'tba',
  name: 'TBA',
  shortName: 'TBA',
  logoUrl: '',
  primaryColor: '#0086F8',
  country: '--',
};

export function ThanksForWatchingScene() {
  const { hud } = useHudTranslation();
  const { fixtures, teams, branding, tournament } = useStageX();
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [branding.keyArtUrl]);

  const teamById = new Map(teams.map((t) => [t.id, t]));
  const { todayResults, upcomingSchedule } = getDayRecapFixtures(fixtures, new Date());

  const recentCompletedFallback =
    todayResults.length > 0
      ? todayResults
      : fixtures.filter((f) => f.status === 'COMPLETED').slice(-4);

  const tournamentTitle = (branding.tournamentTitle || tournament.name || 'STAGEX').toUpperCase();
  const seasonLabel = (tournament.season || 'BROADCAST').toUpperCase();

  return (
    <IemArenaShell
      testId="scene-thanks-for-watching"
      verticalTitle={hud.scenes.thanksForWatching}
      verticalSubtitle={seasonLabel}
      railTestId="thanks-for-watching-right-rail"
    >
      <div className="stagex-thanks-for-watching-wrapper flex h-full w-full flex-col justify-between gap-7">
        {/* TOP TOURNAMENT IDENTITY HEADER */}
        <header className="flex flex-col items-center justify-center gap-3.5 text-center">
          {branding.keyArtUrl && !logoFailed && (
            <img
              src={branding.keyArtUrl}
              alt={tournamentTitle}
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              style={
                getLogoColorFilter(branding.tournamentLogoColorMode)
                  ? { filter: getLogoColorFilter(branding.tournamentLogoColorMode) }
                  : undefined
              }
              className="mb-1 max-h-[76px] max-w-[240px] object-contain"
            />
          )}

          <h2
            style={{
              fontFamily: LEGEND_FONT,
              textShadow: '0 4px 20px rgba(0, 0, 0, 0.4)',
            }}
            className="legend-trim text-[62px] font-bold uppercase leading-none tracking-[0.05em] text-white"
          >
            {tournamentTitle}
          </h2>
        </header>

        {/* TWO BALANCED OBSIDIAN GLASS PANELS: TODAY'S RESULTS | NEXT UP */}
        <div className="my-auto grid min-h-0 flex-1 grid-cols-2 gap-8">
          {/* Column 1: Today's Results */}
          <section
            data-testid="thanks-today-results"
            className="relative flex flex-col gap-5 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 p-7 backdrop-blur-[6px]"
          >
            <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

            <div className="flex items-center border-b border-white/12 pb-3.5">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[24px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
              >
                TODAY&apos;S RESULTS
              </span>
            </div>

            {recentCompletedFallback.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[21px] font-bold uppercase tracking-[0.16em] text-white/45"
                >
                  NO COMPLETED MATCHES TODAY
                </span>
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-white/10">
                {recentCompletedFallback.slice(0, 5).map((fix) => {
                  const tA = teamById.get(fix.teamAId) ?? FALLBACK_TEAM;
                  const tB = teamById.get(fix.teamBId) ?? FALLBACK_TEAM;
                  const sA = fix.scoreA ?? 0;
                  const sB = fix.scoreB ?? 0;
                  const aWon = sA > sB;
                  const bWon = sB > sA;

                  return (
                    <div
                      key={fix.id}
                      data-testid={`thanks-result-row-${fix.id}`}
                      className="flex items-center justify-between gap-4 py-4"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div
                          style={{ backgroundColor: resolveTeamLogoBgColor(tA, '#0086F8') }}
                          className="flex h-[38px] w-[38px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-1.5"
                        >
                          <TeamLogo
                            team={tA}
                            size={26}
                            colorModeOverride={tA.logoColorMode ?? 'ORIGINAL'}
                          />
                        </div>
                        <SquareWarpText
                          text={tA.shortName}
                          align="left"
                          sidePaddingPx={0}
                          containerClassName="min-w-0 flex-1"
                          style={{ fontFamily: LEGEND_FONT }}
                          className={`legend-trim text-[27px] font-bold uppercase ${
                            aWon ? 'text-white' : 'text-white/60'
                          }`}
                          innerClassName="optical-legend"
                        />
                      </div>

                      <div className="flex shrink-0 items-center gap-3 px-4 tabular-nums">
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className={`legend-trim text-[36px] font-bold leading-none ${
                            aWon ? 'text-[#FFEE00]' : 'text-white/60'
                          }`}
                        >
                          {sA}
                        </span>
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim text-[22px] font-bold text-white/30"
                        >
                          –
                        </span>
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className={`legend-trim text-[36px] font-bold leading-none ${
                            bWon ? 'text-[#FFEE00]' : 'text-white/60'
                          }`}
                        >
                          {sB}
                        </span>
                      </div>

                      <div className="flex min-w-0 flex-1 items-center justify-end gap-3 text-right">
                        <SquareWarpText
                          text={tB.shortName}
                          align="right"
                          sidePaddingPx={0}
                          containerClassName="min-w-0 flex-1"
                          style={{ fontFamily: LEGEND_FONT }}
                          className={`legend-trim text-[27px] font-bold uppercase ${
                            bWon ? 'text-white' : 'text-white/60'
                          }`}
                          innerClassName="optical-legend"
                        />
                        <div
                          style={{ backgroundColor: resolveTeamLogoBgColor(tB, '#BF8008') }}
                          className="flex h-[38px] w-[38px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-1.5"
                        >
                          <TeamLogo
                            team={tB}
                            size={26}
                            colorModeOverride={tB.logoColorMode ?? 'ORIGINAL'}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Column 2: Next Up Schedule */}
          <section
            data-testid="thanks-upcoming-schedule"
            className="relative flex flex-col gap-5 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 p-7 backdrop-blur-[6px]"
          >
            <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />

            <div className="flex items-center border-b border-white/12 pb-3.5">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[24px] font-bold uppercase tracking-[0.14em] text-[#FFEE00]"
              >
                {hud.scenes.nextUp}
              </span>
            </div>

            {upcomingSchedule.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[21px] font-bold uppercase tracking-[0.16em] text-white/45"
                >
                  {hud.scenes.seeYouNextDay}
                </span>
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-white/10">
                {upcomingSchedule.slice(0, 5).map((fix) => {
                  const tA = teamById.get(fix.teamAId) ?? FALLBACK_TEAM;
                  const tB = teamById.get(fix.teamBId) ?? FALLBACK_TEAM;
                  const timeStr = formatFixtureTimeHHMM(fix.scheduledAt);

                  return (
                    <div
                      key={fix.id}
                      data-testid={`thanks-upcoming-row-${fix.id}`}
                      className="flex items-center justify-between gap-4 py-4"
                    >
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim w-[86px] shrink-0 text-[25px] font-bold text-[#FFEE00] tabular-nums"
                      >
                        {timeStr}
                      </span>

                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div
                          style={{ backgroundColor: resolveTeamLogoBgColor(tA, '#0086F8') }}
                          className="flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-1"
                        >
                          <TeamLogo
                            team={tA}
                            size={24}
                            colorModeOverride={tA.logoColorMode ?? 'ORIGINAL'}
                          />
                        </div>
                        <SquareWarpText
                          text={tA.shortName}
                          align="left"
                          sidePaddingPx={0}
                          containerClassName="min-w-0 flex-1"
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim text-[27px] font-bold uppercase text-white"
                          innerClassName="optical-legend"
                        />
                        <span
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim px-1 text-[18px] font-bold text-[#FFEE00]"
                        >
                          {hud.scenes.vs}
                        </span>
                        <div
                          style={{ backgroundColor: resolveTeamLogoBgColor(tB, '#BF8008') }}
                          className="flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-1"
                        >
                          <TeamLogo
                            team={tB}
                            size={24}
                            colorModeOverride={tB.logoColorMode ?? 'ORIGINAL'}
                          />
                        </div>
                        <SquareWarpText
                          text={tB.shortName}
                          align="left"
                          sidePaddingPx={0}
                          containerClassName="min-w-0 flex-1"
                          style={{ fontFamily: LEGEND_FONT }}
                          className="legend-trim text-[27px] font-bold uppercase text-white"
                          innerClassName="optical-legend"
                        />
                      </div>

                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim shrink-0 text-[18px] font-bold uppercase tracking-[0.14em] text-white/60 tabular-nums"
                      >
                        {fix.seriesFormat}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </IemArenaShell>
  );
}
