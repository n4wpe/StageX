import React from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import {
  computeTeamMetrics,
  TEAM_STAT_METRIC_OPTIONS,
} from '../../../utils/matchHistoryTracker';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Team Stats Scene (6 Configurable Metrics)

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";
const TEAM_METRIC_MAP = new Map(TEAM_STAT_METRIC_OPTIONS.map((m) => [m.key, m]));

export function TeamStatsScene() {
  const { hud } = useHudTranslation();
  const {
    teams,
    players,
    fixtures,
    matchConfig,
    activeFixtureId,
    live,
    sceneSettings,
    matchHistory,
  } = useStageX();

  const targetTeamId =
    sceneSettings.teamStatsTeamId || matchConfig.teamAId || teams[0]?.id || '';

  const computed = computeTeamMetrics({
    matchHistory,
    teamId: targetTeamId,
    scope: sceneSettings.statsScope,
    teams,
    players,
    matchConfig,
    fixtures,
    live,
    activeFixtureId,
  });

  const team = computed.team;
  const teamName = (team?.name || 'TEAM STATS').toUpperCase();
  const teamBg = team ? resolveTeamLogoBgColor(team, '#0086F8') : '#0086F8';
  const roster = players.filter((p) => p.teamId === team?.id).slice(0, 5);
  const scopeLabel =
    sceneSettings.statsScope === 'CURRENT_MATCH' ? 'CURRENT MATCH' : 'CURRENT TOURNAMENT';

  return (
    <IemArenaShell
      testId="scene-team-stats"
      verticalTitle={hud.scenes.teamStats}
      verticalSubtitle={scopeLabel}
      railTestId="team-stats-right-rail"
    >
      <div className="flex h-full w-full flex-col justify-between gap-7">
        {/* Top Team Identity Glass Header */}
        <section className="relative flex items-center gap-8 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 py-6 backdrop-blur-[6px]">
          <div
            style={{ backgroundColor: teamBg }}
            className="absolute inset-x-0 top-0 h-[4px]"
          />

          <div
            data-testid="team-stats-crest"
            style={{ width: '164px', height: '164px', backgroundColor: teamBg }}
            className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
          >
            {team ? (
              <TeamLogo
                team={team}
                size={112}
                colorModeOverride={team.logoColorMode ?? 'ORIGINAL'}
              />
            ) : (
              <span
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[44px] font-bold uppercase text-white"
              >
                TM
              </span>
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col items-start gap-4">
            <SquareWarpText
              testId="team-stats-name"
              text={teamName}
              align="left"
              sidePaddingPx={2}
              containerClassName="w-full"
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[82px] font-bold uppercase tracking-[-0.02em] text-white"
              innerClassName="optical-legend"
            />

            {roster.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/10 pt-3.5 w-full">
                {roster.map((player, idx) => (
                  <React.Fragment key={player.steamId64}>
                    {idx > 0 && (
                      <span className="text-[18px] font-bold text-white/25" aria-hidden="true">
                        ·
                      </span>
                    )}
                    <span
                      style={{
                        fontFamily: LEGEND_FONT,
                        lineHeight: 1.15,
                        overflow: 'visible',
                      }}
                      className="text-[22px] font-bold uppercase tracking-[0.06em] text-white/85"
                    >
                      {player.alias.toUpperCase()}
                    </span>
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 2x3 Obsidian Glass Metric Grid */}
        <div
          data-testid="team-stats-grid"
          className="my-auto grid flex-1 grid-cols-2 grid-rows-3 gap-5"
        >
          {sceneSettings.teamStatsMetrics.slice(0, 6).map((metricKey, idx) => {
            const desc = TEAM_METRIC_MAP.get(metricKey);
            const val = computed.metrics[metricKey] ?? { formatted: '—', numericValue: null };
            const isPrimary = idx === 0;

            return (
              <div
                key={`${metricKey}-${idx}`}
                data-testid={`team-stats-slot-${idx}`}
                className="relative flex items-center justify-between gap-6 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 py-5 backdrop-blur-[6px]"
              >
                {isPrimary && (
                  <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />
                )}

                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className={`legend-trim pr-3 text-[25px] font-bold uppercase tracking-[0.07em] ${
                    isPrimary ? 'text-[#FFEE00]' : 'text-white/75'
                  }`}
                >
                  {desc?.shortLabel ?? metricKey}
                </span>

                <SquareWarpText
                  text={val.formatted}
                  align="right"
                  availableWidthPx={330}
                  sidePaddingPx={4}
                  style={{ fontFamily: LEGEND_FONT }}
                  className={`legend-trim text-[66px] font-bold leading-none tabular-nums ${
                    isPrimary ? 'text-[#FFEE00]' : 'text-white'
                  }`}
                  innerClassName="optical-legend"
                />
              </div>
            );
          })}
        </div>
      </div>
    </IemArenaShell>
  );
}
