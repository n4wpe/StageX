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
const TEAMS_PER_PAGE = 9;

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
      <div className="stagex-tournament-info-wrapper flex h-full w-full flex-col justify-between gap-[28px]">
        {/* Top Broadcast Title + Unified 4-Column Key Facts Strip */}
        <header className="flex flex-col gap-[22px]">
          <SquareWarpText
            text={tournamentName}
            align="left"
            sidePaddingPx={0}
            containerClassName="w-full"
            style={{ fontFamily: LEGEND_FONT }}
            className="legend-trim text-[62px] font-bold uppercase tracking-[0.04em] text-white"
            innerClassName="optical-legend"
          />

          <div
            data-testid="tournament-info-metadata-row"
            className="grid grid-cols-4 divide-x divide-white/12 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 backdrop-blur-[6px]"
          >
            {metadataItems.map((item, idx) => (
              <div
                key={item.label}
                className="flex flex-col items-start gap-[8px] px-[26px] py-[20px]"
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

        {/* Attending Teams Matrix (3x3 Clean Glass Tiles) */}
        <section className="my-auto flex flex-col gap-[18px]">
          <div className="flex items-center justify-between border-b border-white/12 pb-[12px]">
            <span
              data-testid="tournament-info-attending-badge"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[20px] font-bold uppercase tracking-[0.18em] text-[#FFEE00]"
            >
              ATTENDING TEAMS
            </span>
          </div>

          {currentTeams.length === 0 ? (
            <div className="flex h-[340px] items-center justify-center rounded-[5px] border border-white/10 bg-[#050A16]/52 backdrop-blur-[6px]">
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
              className="grid w-full grid-cols-3 gap-[18px]"
            >
              {currentTeams.map((team) => {
                const bg = resolveTeamLogoBgColor(team, '#0086F8');
                return (
                  <div
                    key={team.id}
                    data-testid={`tournament-team-item-${team.id}`}
                    className="flex h-[96px] min-w-0 items-center gap-[20px] overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 pr-[22px] backdrop-blur-[6px]"
                  >
                    <div
                      style={{ backgroundColor: bg }}
                      className="flex h-full w-[96px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-[14px]"
                    >
                      <TeamLogo
                        team={team}
                        size={58}
                        colorModeOverride={team.logoColorMode ?? 'ORIGINAL'}
                      />
                    </div>
                    <SquareWarpText
                      text={team.name}
                      align="left"
                      sidePaddingPx={0}
                      containerClassName="min-w-0 flex-1"
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[30px] font-bold uppercase tracking-[0.04em] text-white"
                      innerClassName="optical-legend"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Pagination (only when multiple pages) */}
        <div
          data-testid="tournament-info-pagination"
          className="flex min-h-[34px] items-center justify-end gap-2"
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
                  className={`legend-trim flex h-[34px] w-[34px] items-center justify-center rounded-[5px] text-[17px] font-bold tabular-nums transition-colors ${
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
