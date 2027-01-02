import React, { useEffect, useState } from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import { TOURNAMENT_FORMAT_LABELS } from '../../../utils/defaultData';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';
import { subscribeUnthrottledInterval } from '../../../utils/unthrottledTicker';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Tournament Overview Scene

const LEGEND_FONT =
  "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";
const TEAMS_PER_PAGE = 16;

export function TournamentInfoScene() {
  const { hud } = useHudTranslation();
  const { tournament, teams, branding } = useStageX();

  const totalPages = Math.max(1, Math.ceil(teams.length / TEAMS_PER_PAGE));
  const [pageIdx, setPageIdx] = useState(0);

  useEffect(() => {
    setPageIdx((curr) => (curr >= totalPages ? 0 : curr));
  }, [totalPages]);

  useEffect(() => {
    if (totalPages <= 1) return;
    return subscribeUnthrottledInterval(() => {
      setPageIdx((prev) => (prev + 1) % totalPages);
    }, 8000);
  }, [totalPages]);

  const currentTeams = teams.slice(
    pageIdx * TEAMS_PER_PAGE,
    pageIdx * TEAMS_PER_PAGE + TEAMS_PER_PAGE,
  );

  const tournamentName = (
    branding.tournamentTitle ||
    tournament.name ||
    'STAGEX CHAMPIONSHIP'
  ).trim();

  const metadataItems = [
    { label: 'PRIZE POOL', value: tournament.prizePool?.trim() || 'TBA' },
    { label: 'FORMAT', value: TOURNAMENT_FORMAT_LABELS[tournament.format] },
    { label: 'DATES', value: tournament.dates?.trim() || 'TBA' },
    { label: 'LOCATION', value: tournament.location?.trim() || 'TBA' },
  ];

  return (
    <IemArenaShell
      testId="scene-tournament-info"
      verticalTitle={hud.scenes.tournamentInfo}
      verticalSubtitle={tournament.season || 'OVERVIEW'}
      railTestId="tournament-info-tourney-panel"
    >
      <div className="stagex-tournament-info-wrapper flex h-full w-full flex-col justify-between gap-[20px]">
        {/* Top Broadcast Title + Unified 4-Column Key Facts Strip */}
        <header className="flex shrink-0 flex-col gap-[16px]">
          <SquareWarpText
            text={tournamentName}
            align="left"
            sidePaddingPx={0}
            containerClassName="w-full"
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim text-[58px] font-bold uppercase tracking-[0.04em] text-white"
            innerClassName="optical-legend"
          />

          <div
            data-testid="tournament-info-metadata-row"
            className="grid grid-cols-4 divide-x divide-white/12 overflow-hidden rounded-none border border-white/12 bg-[#050A16]/62 backdrop-blur-[6px]"
          >
            {metadataItems.map((item, idx) => (
              <div
                key={item.label}
                className="flex flex-col items-start gap-[6px] px-[22px] py-[16px]"
              >
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[14px] font-bold uppercase tracking-[0.2em] text-white/50"
                >
                  {item.label}
                </span>
                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className={`legend-trim text-[28px] font-bold uppercase tracking-[0.04em] tabular-nums ${
                    idx === 0 ? 'text-[#FFEE00]' : 'text-white'
                  }`}
                >
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        </header>

        {/* Attending Teams Matrix (Adaptive Grid Filling Full Remaining Height) */}
        <section className="flex min-h-0 flex-1 flex-col gap-[14px]">
          <div className="flex shrink-0 items-center justify-between border-b border-white/12 pb-[10px]">
            <span
              data-testid="tournament-info-attending-badge"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[20px] font-bold uppercase tracking-[0.18em] text-[#FFEE00]"
            >
              ATTENDING TEAMS
            </span>
            {teams.length > 0 && (
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[16px] font-bold uppercase tracking-[0.16em] text-white/55 tabular-nums"
              >
                {teams.length} TEAMS
              </span>
            )}
          </div>

          {currentTeams.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-none border border-white/10 bg-[#050A16]/52 backdrop-blur-[6px]">
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[26px] font-bold uppercase tracking-[0.16em] text-white/50"
              >
                NO TEAMS REGISTERED
              </span>
            </div>
          ) : (
            <div
              data-testid="tournament-info-teams-grid"
              style={{
                gridTemplateColumns: `repeat(${
                  currentTeams.length <= 4 ? 2 : currentTeams.length <= 9 ? 3 : 4
                }, minmax(0, 1fr))`,
              }}
              className="grid min-h-0 flex-1 gap-[14px]"
            >
              {currentTeams.map((team) => {
                const bg = resolveTeamLogoBgColor(team, '#0086F8');
                const compactTile = currentTeams.length > 9;
                return (
                  <div
                    key={team.id}
                    data-testid={`tournament-team-item-${team.id}`}
                    className="flex min-h-[84px] min-w-0 items-center gap-[16px] overflow-hidden rounded-none border border-white/12 bg-[#050A16]/62 pr-[18px] backdrop-blur-[6px]"
                  >
                    <div
                      style={{ backgroundColor: bg }}
                      className={`flex h-full shrink-0 items-center justify-center overflow-hidden rounded-none ${
                        compactTile ? 'w-[84px] p-[12px]' : 'w-[104px] p-[14px]'
                      }`}
                    >
                      <TeamLogo
                        team={team}
                        size={compactTile ? 52 : 64}
                        colorModeOverride={team.logoColorMode ?? 'ORIGINAL'}
                      />
                    </div>
                    <SquareWarpText
                      text={team.name}
                      align="left"
                      sidePaddingPx={0}
                      containerClassName="min-w-0 flex-1"
                      style={{ fontFamily: LEGEND_FONT }}
                      className={`legend-trim font-bold uppercase tracking-[0.04em] text-white ${
                        compactTile ? 'text-[26px]' : 'text-[32px]'
                      }`}
                      innerClassName="optical-legend"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Pagination (only takes height when multiple pages exist) */}
        <div
          data-testid="tournament-info-pagination"
          className={totalPages > 1 ? 'flex shrink-0 items-center justify-end gap-2' : 'hidden'}
        >
          {totalPages > 1 &&
            Array.from({ length: totalPages }, (_, idx) => {
              const isActive = idx === pageIdx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPageIdx(idx)}
                  style={{ fontFamily: LEGEND_FONT }}
                  className={`legend-trim flex h-[34px] w-[34px] items-center justify-center rounded-none text-[17px] font-bold tabular-nums transition-colors ${
                    isActive
                      ? 'bg-[#FFEE00] text-[#05070B]'
                      : 'border border-white/15 bg-transparent text-white/60 hover:text-white'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
        </div>
      </div>
    </IemArenaShell>
  );
}
