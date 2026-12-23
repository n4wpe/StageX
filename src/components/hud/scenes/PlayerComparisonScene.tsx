import React from 'react';
import { useHudTranslation } from '../../../context/LanguageContext';
import { useStageX } from '../../../context/StageXContext';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import {
  computePlayerMetrics,
  PLAYER_STAT_METRIC_OPTIONS,
  type StatComparisonDirection,
} from '../../../utils/matchHistoryTracker';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { PlayerAvatar } from '../../shared/PlayerAvatar';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Player Comparison Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";
const PLAYER_METRIC_MAP = new Map(PLAYER_STAT_METRIC_OPTIONS.map((m) => [m.key, m]));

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

export function PlayerComparisonScene() {
  const {
    players,
    teams,
    live,
    matchConfig,
    activeFixtureId,
    sceneSettings,
    matchHistory,
    overlayFlags,
  } = useStageX();
  const { hud } = useHudTranslation();

  const teamAPlayers = players.filter((p) => p.teamId === matchConfig.teamAId);
  const teamBPlayers = players.filter((p) => p.teamId === matchConfig.teamBId);

  const playerAId =
    sceneSettings.playerCompareSteamIdA ||
    teamAPlayers[0]?.steamId64 ||
    players[0]?.steamId64 ||
    '';
  const playerBId =
    sceneSettings.playerCompareSteamIdB ||
    teamBPlayers[0]?.steamId64 ||
    players[1]?.steamId64 ||
    players[0]?.steamId64 ||
    '';

  const compA = computePlayerMetrics({
    matchHistory,
    steamId64: playerAId,
    scope: sceneSettings.statsScope,
    teams,
    players,
    matchConfig,
    live,
    activeFixtureId,
  });

  const compB = computePlayerMetrics({
    matchHistory,
    steamId64: playerBId,
    scope: sceneSettings.statsScope,
    teams,
    players,
    matchConfig,
    live,
    activeFixtureId,
  });

  const teamABg = compA.team ? resolveTeamLogoBgColor(compA.team, '#0086F8') : '#0086F8';
  const teamBBg = compB.team ? resolveTeamLogoBgColor(compB.team, '#BF8008') : '#BF8008';

  const aliasA = (compA.player?.alias ?? 'PLAYER A').toUpperCase();
  const aliasB = (compB.player?.alias ?? 'PLAYER B').toUpperCase();

  const scopeLabel =
    sceneSettings.statsScope === 'CURRENT_MATCH' ? 'CURRENT MATCH' : 'CURRENT TOURNAMENT';

  return (
    <IemArenaShell
      testId="scene-player-comparison"
      verticalTitle={hud.scenes.headToHead}
      verticalSubtitle={scopeLabel}
      railTestId="player-compare-right-rail"
    >
      <div className="flex h-full w-full flex-col justify-between gap-6">
        {/* Top Head-to-Head Identity Bar */}
        <section className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-6 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-7 py-5 backdrop-blur-[6px]">
          <div
            style={{ backgroundColor: teamABg }}
            className="absolute left-0 top-0 h-[3px] w-1/2"
          />
          <div
            style={{ backgroundColor: teamBBg }}
            className="absolute right-0 top-0 h-[3px] w-1/2"
          />

          {/* Player A Identity */}
          <div className="flex min-w-0 items-center justify-end gap-5">
            <PlayerAvatar
              testId="player-compare-avatar-a"
              avatarUrl={compA.player?.avatarUrl}
              alt={aliasA}
              className="h-[96px] w-[96px] shrink-0 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/80"
              iconClassName="h-[50px] w-[50px] text-white/20"
              fallbackMode={overlayFlags.playerAvatarFallback ?? 'SILHOUETTE'}
              teamLogoUrl={compA.team?.logoUrl}
              teamLogoBgColor={teamABg}
              teamLogoFilter={getLogoColorFilter(compA.team?.logoColorMode ?? overlayFlags.mapsPanelLogoMode)}
              teamShortName={compA.team?.displayShortName || compA.team?.shortName}
              logoClassName="h-[64%] w-[64%]"
              tagClassName="text-[20px]"
            />

            <div className="flex min-w-0 flex-1 items-center justify-end">
              <SquareWarpText
                testId="player-compare-alias-a"
                text={aliasA}
                align="right"
                availableWidthPx={310}
                sidePaddingPx={2}
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[58px] font-bold uppercase tracking-[-0.02em] text-white"
                innerClassName="optical-legend"
              />
            </div>

            <div
              style={{ width: '92px', height: '92px', backgroundColor: teamABg }}
              className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
            >
              {compA.team ? (
                <TeamLogo
                  team={compA.team}
                  size={64}
                  colorModeOverride={compA.team.logoColorMode ?? 'ORIGINAL'}
                />
              ) : (
                <span className="legend-trim text-[24px] font-bold text-white">A</span>
              )}
            </div>
          </div>

          {/* Center VS Lockup */}
          <div className="flex items-center justify-center px-5">
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[62px] font-bold uppercase leading-none text-[#FFEE00]"
            >
              {hud.overlays.vs}
            </span>
          </div>

          {/* Player B Identity */}
          <div className="flex min-w-0 items-center justify-start gap-5">
            <div
              style={{ width: '92px', height: '92px', backgroundColor: teamBBg }}
              className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px]"
            >
              {compB.team ? (
                <TeamLogo
                  team={compB.team}
                  size={64}
                  colorModeOverride={compB.team.logoColorMode ?? 'ORIGINAL'}
                />
              ) : (
                <span className="legend-trim text-[24px] font-bold text-white">B</span>
              )}
            </div>

            <div className="flex min-w-0 flex-1 items-center justify-start">
              <SquareWarpText
                testId="player-compare-alias-b"
                text={aliasB}
                align="left"
                availableWidthPx={310}
                sidePaddingPx={2}
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[58px] font-bold uppercase tracking-[-0.02em] text-white"
                innerClassName="optical-legend"
              />
            </div>

            <PlayerAvatar
              testId="player-compare-avatar-b"
              avatarUrl={compB.player?.avatarUrl}
              alt={aliasB}
              className="h-[96px] w-[96px] shrink-0 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/80"
              iconClassName="h-[50px] w-[50px] text-white/20"
              fallbackMode={overlayFlags.playerAvatarFallback ?? 'SILHOUETTE'}
              teamLogoUrl={compB.team?.logoUrl}
              teamLogoBgColor={teamBBg}
              teamLogoFilter={getLogoColorFilter(compB.team?.logoColorMode ?? overlayFlags.mapsPanelLogoMode)}
              teamShortName={compB.team?.displayShortName || compB.team?.shortName}
              logoClassName="h-[64%] w-[64%]"
              tagClassName="text-[20px]"
            />
          </div>
        </section>

        {/* 6-Row Proportional Head-to-Head Matrix */}
        <div
          data-testid="player-compare-rows"
          className="my-auto flex flex-1 flex-col justify-between divide-y divide-white/10 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 backdrop-blur-[6px]"
        >
          {sceneSettings.playerCompareMetrics.slice(0, 6).map((metricKey, idx) => {
            const desc = PLAYER_METRIC_MAP.get(metricKey);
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
                data-testid={`player-compare-row-${idx}`}
                className="grid flex-1 grid-cols-[150px_1fr_270px_1fr_150px] items-center gap-5"
              >
                {/* Player A Numeric Readout */}
                <div className="flex justify-end">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className={`legend-trim text-[50px] font-bold leading-none tabular-nums ${
                      winner === 'A' ? 'text-[#FFEE00]' : 'text-white/85'
                    }`}
                  >
                    {valA.formatted}
                  </span>
                </div>

                {/* Outward Comparison Bar A (grows right-to-left from center) */}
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
                    className="legend-trim text-[22px] font-bold uppercase tracking-[0.1em] text-white"
                  >
                    {desc?.shortLabel ?? metricKey}
                  </span>
                </div>

                {/* Outward Comparison Bar B (grows left-to-right from center) */}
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

                {/* Player B Numeric Readout */}
                <div className="flex justify-start">
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className={`legend-trim text-[50px] font-bold leading-none tabular-nums ${
                      winner === 'B' ? 'text-[#FFEE00]' : 'text-white/85'
                    }`}
                  >
                    {valB.formatted}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </IemArenaShell>
  );
}
