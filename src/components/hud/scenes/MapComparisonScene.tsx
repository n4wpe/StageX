import React from 'react';
import { useHudTranslation } from '../../../context/LanguageContext';
import { useStageX } from '../../../context/StageXContext';
import { MAP_DISPLAY_NAMES } from '../../../utils/defaultData';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import {
  computeTeamMetrics,
  TEAM_STAT_METRIC_OPTIONS,
  type StatComparisonDirection,
} from '../../../utils/matchHistoryTracker';
import { normalizeMapKey } from '../../../utils/stagexLogic';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Map Comparison Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";
const TEAM_METRIC_MAP = new Map(TEAM_STAT_METRIC_OPTIONS.map((m) => [m.key, m]));

function formatActiveMapTitle(rawMap: string): string {
  const key = normalizeMapKey(rawMap);
  if (key && MAP_DISPLAY_NAMES[key]) return MAP_DISPLAY_NAMES[key].toUpperCase();
  return (rawMap || 'MIRAGE')
    .replace(/^workshop\/\d+\//i, '')
    .replace(/^(de_|cs_)/i, '')
    .replace(/_/g, ' ')
    .trim()
    .toUpperCase();
}

function resolveComparisonWinner(
  valA: number | null,
  valB: number | null,
  dir: StatComparisonDirection,
): 'A' | 'B' | null {
  if (dir === 'NONE' || valA === null || valB === null) return null;
  if (Math.abs(valA - valB) < 0.0001) return null;
  if (dir === 'HIGH') return valA > valB ? 'A' : 'B';
  return valA < valB ? 'A' : 'B';
}

function resolveOutwardBarPercentages(valA: number | null, valB: number | null): { pctA: number; pctB: number } {
  if (valA === null || valB === null) {
    return { pctA: valA !== null ? 55 : 0, pctB: valB !== null ? 55 : 0 };
  }
  const absA = Math.abs(valA);
  const absB = Math.abs(valB);
  const maxVal = Math.max(absA, absB, 0.0001);
  return {
    pctA: Math.max(12, Math.min(100, Math.round((absA / maxVal) * 100))),
    pctB: Math.max(12, Math.min(100, Math.round((absB / maxVal) * 100))),
  };
}

export function MapComparisonScene() {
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
  const { hud } = useHudTranslation();

  const rawMapName =
    live.map.name ||
    matchConfig.vetoSteps.find((s) => s.status === 'LIVE')?.mapName ||
    matchConfig.currentMapName ||
    'de_mirage';
  const normMap = normalizeMapKey(rawMapName) || 'de_mirage';
  const mapTitle = formatActiveMapTitle(normMap);

  const teamAId = sceneSettings.teamCompareIdA || matchConfig.teamAId || teams[0]?.id || '';
  const teamBId =
    sceneSettings.teamCompareIdB ||
    matchConfig.teamBId ||
    teams.find((t) => t.id !== teamAId)?.id ||
    teams[0]?.id ||
    '';

  const compA = computeTeamMetrics({
    matchHistory,
    teamId: teamAId,
    scope: sceneSettings.statsScope,
    teams,
    players,
    matchConfig,
    fixtures,
    live,
    activeFixtureId,
    mapNameFilter: normMap,
  });

  const compB = computeTeamMetrics({
    matchHistory,
    teamId: teamBId,
    scope: sceneSettings.statsScope,
    teams,
    players,
    matchConfig,
    fixtures,
    live,
    activeFixtureId,
    mapNameFilter: normMap,
  });

  const teamABg = compA.team ? resolveTeamLogoBgColor(compA.team, '#0086F8') : '#0086F8';
  const teamBBg = compB.team ? resolveTeamLogoBgColor(compB.team, '#BF8008') : '#BF8008';

  const teamAName = (compA.team?.name || 'TEAM A').toUpperCase();
  const teamBName = (compB.team?.name || 'TEAM B').toUpperCase();
  const scopeLabel =
    sceneSettings.statsScope === 'CURRENT_MATCH' ? 'CURRENT MATCH' : 'CURRENT TOURNAMENT';

  return (
    <IemArenaShell
      testId="scene-map-comparison"
      verticalTitle="MAP COMPARISON"
      verticalSubtitle={mapTitle}
      railTestId="map-compare-right-rail"
    >
      <div className="flex h-full w-full flex-col justify-between gap-6">
        {/* Top Team vs Team Map Identity Bar */}
        <section className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-6 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 py-5 backdrop-blur-[6px]">
          <div
            style={{ backgroundColor: teamABg }}
            className="absolute left-0 top-0 h-[3px] w-1/2"
          />
          <div
            style={{ backgroundColor: teamBBg }}
            className="absolute right-0 top-0 h-[3px] w-1/2"
          />

          {/* Team A Tile + Name */}
          <div className="flex min-w-0 items-center justify-end gap-6">
            <div className="flex min-w-0 flex-1 items-center justify-end">
              <SquareWarpText
                testId="map-compare-team-a-name"
                text={teamAName}
                align="right"
                availableWidthPx={340}
                sidePaddingPx={2}
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[48px] font-bold uppercase tracking-[-0.01em] text-white"
                innerClassName="optical-legend"
              />
            </div>

            <div
              data-testid="map-compare-team-a-tile"
              style={{ width: '128px', height: '128px', backgroundColor: teamABg }}
              className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
            >
              {compA.team ? (
                <TeamLogo
                  team={compA.team}
                  size={88}
                  colorModeOverride={compA.team.logoColorMode ?? 'ORIGINAL'}
                />
              ) : (
                <span className="legend-trim text-[36px] font-bold text-white">A</span>
              )}
            </div>
          </div>

          {/* Center VS + Scope Line */}
          <div className="flex flex-col items-center justify-center gap-2 px-6">
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[66px] font-bold uppercase leading-none text-[#FFEE00]"
            >
              {hud.overlays.vs}
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[15px] font-bold uppercase tracking-[0.18em] text-white/65"
            >
              {scopeLabel}
            </span>
          </div>

          {/* Team B Tile + Name */}
          <div className="flex min-w-0 items-center justify-start gap-6">
            <div
              data-testid="map-compare-team-b-tile"
              style={{ width: '128px', height: '128px', backgroundColor: teamBBg }}
              className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
            >
              {compB.team ? (
                <TeamLogo
                  team={compB.team}
                  size={88}
                  colorModeOverride={compB.team.logoColorMode ?? 'ORIGINAL'}
                />
              ) : (
                <span className="legend-trim text-[36px] font-bold text-white">B</span>
              )}
            </div>

            <div className="flex min-w-0 flex-1 items-center justify-start">
              <SquareWarpText
                testId="map-compare-team-b-name"
                text={teamBName}
                align="left"
                availableWidthPx={340}
                sidePaddingPx={2}
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[48px] font-bold uppercase tracking-[-0.01em] text-white"
                innerClassName="optical-legend"
              />
            </div>
          </div>
        </section>

        {/* 6-Row Proportional Map Comparison Matrix */}
        <div
          data-testid="map-compare-rows"
          className="my-auto flex flex-1 flex-col justify-between divide-y divide-white/10 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 backdrop-blur-[6px]"
        >
          {sceneSettings.mapCompareMetrics.slice(0, 6).map((metricKey, idx) => {
            const desc = TEAM_METRIC_MAP.get(metricKey);
            const valA = compA.metrics[metricKey] ?? { formatted: '—', numericValue: null };
            const valB = compB.metrics[metricKey] ?? { formatted: '—', numericValue: null };
            const winner = resolveComparisonWinner(
              valA.numericValue,
              valB.numericValue,
              desc?.higherIsBetter ?? 'HIGH',
            );
            const { pctA, pctB } = resolveOutwardBarPercentages(valA.numericValue, valB.numericValue);

            return (
              <div
                key={`${metricKey}-${idx}`}
                data-testid={`map-compare-row-${idx}`}
                className="grid flex-1 grid-cols-[190px_1fr_290px_1fr_190px] items-center gap-5"
              >
                {/* Team A Value */}
                <div className="flex justify-end">
                  <SquareWarpText
                    text={valA.formatted}
                    align="right"
                    availableWidthPx={188}
                    sidePaddingPx={2}
                    style={{ fontFamily: LEGEND_FONT }}
                    className={`legend-trim text-[44px] font-bold leading-none tabular-nums ${
                      winner === 'A' ? 'text-[#FFEE00]' : 'text-white/85'
                    }`}
                    innerClassName="optical-legend"
                  />
                </div>

                {/* Outward Bar A */}
                <div className="flex h-[10px] w-full justify-end overflow-hidden rounded-[5px] bg-white/8">
                  <div
                    style={{
                      width: `${pctA}%`,
                      backgroundColor: winner === 'A' ? '#FFEE00' : teamABg,
                      opacity: winner === 'A' ? 1 : 0.65,
                    }}
                    className="h-full rounded-[5px] transition-all duration-300"
                  />
                </div>

                {/* Center Metric Label */}
                <div className="flex items-center justify-center text-center">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[21px] font-bold uppercase tracking-[0.09em] text-white"
                  >
                    {desc?.shortLabel ?? metricKey}
                  </span>
                </div>

                {/* Outward Bar B */}
                <div className="flex h-[10px] w-full justify-start overflow-hidden rounded-[5px] bg-white/8">
                  <div
                    style={{
                      width: `${pctB}%`,
                      backgroundColor: winner === 'B' ? '#FFEE00' : teamBBg,
                      opacity: winner === 'B' ? 1 : 0.65,
                    }}
                    className="h-full rounded-[5px] transition-all duration-300"
                  />
                </div>

                {/* Team B Value */}
                <div className="flex justify-start">
                  <SquareWarpText
                    text={valB.formatted}
                    align="left"
                    availableWidthPx={188}
                    sidePaddingPx={2}
                    style={{ fontFamily: LEGEND_FONT }}
                    className={`legend-trim text-[44px] font-bold leading-none tabular-nums ${
                      winner === 'B' ? 'text-[#FFEE00]' : 'text-white/85'
                    }`}
                    innerClassName="optical-legend"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </IemArenaShell>
  );
}
