import React, { useMemo } from 'react';
import { useStageX } from '../../../context/StageXContext';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import {
  resolveContrastInkForHex,
  resolveSeriesWinnerViewModel,
} from '../../../utils/seriesWinnerLogic';
import { resolveFaceOffTeamRosterEntries } from '../../../utils/stagexLogic';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { useHudEmbedded } from '../HudModeContext';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Series Winner (VICTORY) Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

export function SeriesWinnerScene() {
  const {
    normalizedHud,
    matchConfig,
    players,
    fixtures,
    activeFixtureId,
  } = useStageX();
  const embedded = useHudEmbedded();

  const activeFixture = useMemo(
    () => fixtures.find((f) => f.id === activeFixtureId) ?? null,
    [fixtures, activeFixtureId],
  );

  const viewModel = useMemo(
    () =>
      resolveSeriesWinnerViewModel({
        teamA: normalizedHud.teamA,
        teamB: normalizedHud.teamB,
        matchConfig,
        activeFixture,
      }),
    [normalizedHud.teamA, normalizedHud.teamB, matchConfig, activeFixture],
  );

  const { winnerTeam, clinchBadgeText, matchContextLabel, winnerSlot } = viewModel;
  const fallbackAccent = winnerSlot === 'teamB' ? '#BF8008' : '#0086F8';
  const winnerLogoBg = resolveTeamLogoBgColor(winnerTeam.meta, fallbackAccent);
  const badgeInkColor = resolveContrastInkForHex(winnerLogoBg);
  const winnerTeamName = (winnerTeam.meta.name || winnerTeam.meta.shortName || 'WINNER')
    .trim()
    .toUpperCase();

  const rosterEntries = useMemo(
    () =>
      resolveFaceOffTeamRosterEntries({
        teamId: winnerTeam.meta.id,
        configuredPlayers: players,
        liveHydratedPlayers: winnerTeam.players,
        limit: 5,
      }),
    [winnerTeam.meta.id, winnerTeam.players, players],
  );

  const animate = !embedded;

  return (
    <IemArenaShell
      testId="scene-series-winner"
      hideVerticalLockup
      dataAttrs={{
        'data-series-winner-slot': winnerSlot,
        'data-series-winner-team': winnerTeamName,
      }}
      railTestId="series-winner-right-identity-strip"
    >
      <div
        data-testid="series-winner-stage"
        className="stagex-series-winner-wrapper relative flex h-full w-full flex-col justify-between overflow-hidden px-[68px] py-[52px] select-none"
      >
        {/* Main Asymmetric 2-Column Victory Monument */}
        <div className="my-auto grid w-full grid-cols-[1.08fr_0.92fr] items-center gap-14">
          {/* LEFT FOCAL MONUMENT: Solid Team Crest + VICTORY + Clinch Context + Giant Team Name */}
          <section className="flex min-w-0 flex-col items-start gap-7">
            <div className="flex items-center gap-8">
              <div
                data-testid="series-winner-logo-tile"
                style={{
                  width: '188px',
                  height: '188px',
                  backgroundColor: winnerLogoBg,
                  ...(animate ? { animationDelay: '120ms' } : {}),
                }}
                className={`flex shrink-0 items-center justify-center overflow-hidden rounded-[5px] ${
                  animate ? 'animate-broadcast-fade-up' : ''
                }`}
              >
                <TeamLogo
                  team={winnerTeam.meta}
                  size={130}
                  colorModeOverride={winnerTeam.meta.logoColorMode ?? 'ORIGINAL'}
                />
              </div>

              <div
                data-testid="series-winner-vertical-victory-box"
                className="flex flex-col items-start gap-3"
              >
                <h1
                  data-testid="series-winner-vertical-victory"
                  style={{
                    fontFamily: LEGEND_FONT,
                    textShadow: '0 6px 28px rgba(0, 0, 0, 0.45)',
                  }}
                  className={`legend-trim m-0 text-[122px] font-bold uppercase leading-none tracking-[0.03em] text-[#FFEE00] ${
                    animate ? 'animate-broadcast-fade-up' : ''
                  }`}
                >
                  VICTORY
                </h1>

                <div className="flex flex-wrap items-center gap-4">
                  <span
                    data-testid="series-winner-clinch-badge"
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim rounded-[5px] bg-[#FFEE00] px-4 py-1.5 text-[22px] font-bold uppercase leading-none tracking-[0.14em] text-[#05070B] tabular-nums"
                  >
                    {clinchBadgeText}
                  </span>

                  <SquareWarpText
                    testId="series-winner-match-context"
                    text={matchContextLabel}
                    align="left"
                    availableWidthPx={360}
                    sidePaddingPx={0}
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[20px] font-bold uppercase leading-none tracking-[0.14em] text-white/75 tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Giant Winning Team Name */}
            <div
              className={`w-full pt-2 ${animate ? 'animate-broadcast-fade-up' : ''}`}
              style={animate ? { animationDelay: '220ms' } : undefined}
            >
              <SquareWarpText
                text={winnerTeamName}
                align="left"
                availableWidthPx={820}
                sidePaddingPx={0}
                testId="series-winner-team-name"
                containerClassName="w-full"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[96px] font-bold uppercase leading-none tracking-[-0.01em] text-white"
                innerClassName="optical-legend"
              />
            </div>

            {/* Crisp Dual-Tone Architectural Rule */}
            <div className="flex w-full items-center pt-1">
              <div className="h-[4px] w-[140px] shrink-0 bg-[#FFEE00]" />
              <div
                style={{ backgroundColor: winnerLogoBg }}
                className="h-[4px] w-[72px] shrink-0"
              />
              <div className="h-[1px] flex-1 bg-white/15" />
            </div>
          </section>

          {/* RIGHT OBSIDIAN GLASS 5-PLAYER ROSTER PANEL */}
          <section
            data-testid="series-winner-identity-panel"
            className="relative flex flex-col overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-9 py-8 backdrop-blur-[6px]"
          >
            <div
              style={{ backgroundColor: winnerLogoBg }}
              className="absolute inset-x-0 top-0 h-[4px]"
            />

            <ol
              data-testid="series-winner-roster-list"
              className="m-0 flex list-none flex-col divide-y divide-white/10 p-0"
            >
              {rosterEntries.map((entry, idx) => (
                <li
                  key={`${entry.steamId64 || entry.alias}-${idx}`}
                  data-testid={`series-winner-roster-row-${idx + 1}`}
                  style={animate ? { animationDelay: `${260 + idx * 80}ms` } : undefined}
                  className={`flex items-center gap-6 py-5 first:pt-2 last:pb-2 ${
                    animate ? 'animate-broadcast-fade-up' : ''
                  }`}
                >
                  <span
                    data-testid={`series-winner-roster-index-${idx + 1}`}
                    style={{
                      backgroundColor: winnerLogoBg,
                      color: badgeInkColor,
                      fontFamily: LEGEND_FONT,
                    }}
                    className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-[5px] text-[32px] font-bold leading-none tabular-nums"
                  >
                    <span className="legend-trim">{idx + 1}</span>
                  </span>

                  <div className="min-w-0 flex-1 overflow-hidden">
                    <SquareWarpText
                      testId={`series-winner-roster-alias-${idx + 1}`}
                      text={entry.alias.toUpperCase()}
                      align="left"
                      availableWidthPx={560}
                      sidePaddingPx={2}
                      containerClassName="w-full"
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[48px] font-bold uppercase tracking-[0.03em] text-white"
                      innerClassName="optical-legend"
                    />
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </IemArenaShell>
  );
}
