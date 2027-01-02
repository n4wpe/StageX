import React, { useEffect, useMemo, useState } from 'react';
import { useStageX } from '../../../context/StageXContext';
import type { LogoColorMode } from '../../../types/stagex';
import { MAP_DISPLAY_NAMES } from '../../../utils/defaultData';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import {
  normalizeSponsorRotationIntervalMs,
  resolveFaceOffTeamRosterEntries,
} from '../../../utils/stagexLogic';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { IemArenaShell } from './IemArenaShell';
import { subscribeUnthrottledInterval } from '../../../utils/unthrottledTicker';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Matchup VS Scene

const LEGEND_FONT =
  "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

function resolveMonochromeCrestMode(mode?: LogoColorMode): LogoColorMode {
  return mode ?? 'ORIGINAL';
}

export function MatchupScene() {
  const { branding, matchConfig, hydratedTeamA, hydratedTeamB, players } = useStageX();
  const [tourneyLogoFailed, setTourneyLogoFailed] = useState(false);

  useEffect(() => {
    setTourneyLogoFailed(false);
  }, [branding.keyArtUrl]);

  const sponsorItems = useMemo(() => {
    const list = (branding.sponsorLogos ?? []).filter((s) => Boolean(s.logoUrl));
    if (list.length > 0) return list;
    if (branding.sponsorLogoUrl) {
      return [
        {
          id: 'legacy-sponsor',
          name: branding.sponsorName || 'Sponsor',
          logoUrl: branding.sponsorLogoUrl,
        },
      ];
    }
    return [];
  }, [branding.sponsorLogos, branding.sponsorLogoUrl, branding.sponsorName]);

  const [sponsorIdx, setSponsorIdx] = useState(0);
  useEffect(() => {
    setSponsorIdx(0);
  }, [sponsorItems.length]);

  useEffect(() => {
    if (sponsorItems.length <= 1) return;
    const intervalMs = normalizeSponsorRotationIntervalMs(branding.sponsorRotationIntervalMs);
    return subscribeUnthrottledInterval(() => {
      setSponsorIdx((prev) => (prev + 1) % sponsorItems.length);
    }, intervalMs);
  }, [sponsorItems.length, branding.sponsorRotationIntervalMs]);

  const activeSponsor = sponsorItems[sponsorIdx % Math.max(1, sponsorItems.length)] ?? null;
  const tourneyLogoFilter = getLogoColorFilter(branding.tournamentLogoColorMode);
  const sponsorFilter = getLogoColorFilter(branding.sponsorLogoColorMode);

  const teamAColor = resolveTeamLogoBgColor(hydratedTeamA.meta, '#0086F8');
  const teamBColor = resolveTeamLogoBgColor(hydratedTeamB.meta, '#BF8008');
  const mapLabel = (
    MAP_DISPLAY_NAMES[matchConfig.currentMapName] ?? matchConfig.currentMapName
  ).toUpperCase();

  const teamARoster = useMemo(
    () =>
      resolveFaceOffTeamRosterEntries({
        teamId: hydratedTeamA.meta.id,
        configuredPlayers: players,
        liveHydratedPlayers: hydratedTeamA.players,
        limit: 5,
      }),
    [hydratedTeamA.meta.id, hydratedTeamA.players, players],
  );

  const teamBRoster = useMemo(
    () =>
      resolveFaceOffTeamRosterEntries({
        teamId: hydratedTeamB.meta.id,
        configuredPlayers: players,
        liveHydratedPlayers: hydratedTeamB.players,
        limit: 5,
      }),
    [hydratedTeamB.meta.id, hydratedTeamB.players, players],
  );

  const hasSeriesScore =
    (matchConfig.teamASeriesScore ?? 0) > 0 || (matchConfig.teamBSeriesScore ?? 0) > 0;

  const hasTourneyLogo = Boolean(branding.keyArtUrl && !tourneyLogoFailed);
  const hasSponsor = Boolean(activeSponsor);

  return (
    <IemArenaShell
      testId="scene-matchup-vs"
      hideVerticalLockup
      railTestId="matchup-tourney-panel"
    >
      <div className="stagex-matchup-vs-wrapper relative flex h-full w-full flex-col justify-between overflow-hidden px-[34px] py-[26px]">
        {/* Top-Center Tournament Logo (collapses when empty so no dead void appears) */}
        <header
          data-testid="matchup-tournament-logo"
          className={`flex w-full shrink-0 items-center justify-center ${
            hasTourneyLogo ? 'h-[76px]' : 'h-0 overflow-hidden'
          }`}
        >
          {hasTourneyLogo ? (
            <img
              src={branding.keyArtUrl}
              alt={branding.tournamentTitle || 'Tournament'}
              referrerPolicy="no-referrer"
              onError={() => setTourneyLogoFailed(true)}
              style={tourneyLogoFilter ? { filter: tourneyLogoFilter } : undefined}
              className="max-h-[72px] max-w-[220px] object-contain"
            />
          ) : null}
        </header>

        {/* Main 3-Zone Confrontation Stage directly over synced arena background */}
        <main className="my-auto grid w-full grid-cols-[1fr_256px_1fr] items-center gap-[28px]">
          {/* LEFT WING — TEAM A */}
          <section
            data-testid="matchup-team-a-column"
            className="flex min-w-0 flex-col overflow-hidden rounded-none border border-white/12 bg-[#050A16]/62 backdrop-blur-[6px]"
          >
            <div style={{ backgroundColor: teamAColor }} className="h-[4px] w-full" />

            {/* Team A Crest + Name */}
            <div className="flex items-center gap-[26px] border-b border-white/10 px-[32px] py-[28px]">
              <div
                data-testid="matchup-team-a-crest"
                style={{ backgroundColor: teamAColor }}
                className="flex h-[126px] w-[126px] shrink-0 items-center justify-center overflow-hidden rounded-none p-[16px]"
              >
                <TeamLogo
                  team={hydratedTeamA.meta}
                  size={86}
                  colorModeOverride={resolveMonochromeCrestMode(hydratedTeamA.meta.logoColorMode)}
                />
              </div>

              <div className="flex min-w-0 flex-1 items-center">
                <SquareWarpText
                  text={hydratedTeamA.meta.name}
                  align="left"
                  sidePaddingPx={0}
                  containerClassName="w-full"
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[54px] font-bold uppercase leading-none tracking-[0.03em] text-white"
                  innerClassName="optical-legend"
                />
              </div>
            </div>

            {/* Clean 5-Player Roster Lines */}
            <ol className="m-0 flex list-none flex-col divide-y divide-white/8 p-0">
              {teamARoster.map((entry, idx) => (
                <li
                  key={`${entry.steamId64 || entry.alias}-${idx}`}
                  className="flex h-[68px] items-center gap-[20px] px-[32px]"
                >
                  <span
                    style={{ fontFamily: LEGEND_FONT, color: teamAColor }}
                    className="legend-trim w-[24px] shrink-0 text-[20px] font-bold tabular-nums"
                  >
                    {idx + 1}
                  </span>
                  <SquareWarpText
                    text={entry.alias}
                    align="left"
                    sidePaddingPx={0}
                    containerClassName="min-w-0 flex-1"
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[30px] font-bold uppercase tracking-[0.04em] text-white"
                    innerClassName="optical-legend"
                  />
                </li>
              ))}
            </ol>
          </section>

          {/* CENTER FOCAL ANCHOR — VS + FORMAT/MAP */}
          <section
            data-testid="matchup-center-vs"
            className="flex flex-col items-center justify-center gap-[24px] text-center"
          >
            <div className="h-[3px] w-[64px] bg-[#FFEE00]" />

            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[132px] font-bold uppercase leading-none tracking-[0.04em] text-[#FFEE00]"
            >
              VS
            </span>

            {hasSeriesScore && (
              <div
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim flex items-center gap-[18px] text-[48px] font-bold leading-none text-white tabular-nums"
              >
                <span>{matchConfig.teamASeriesScore ?? 0}</span>
                <span className="text-[#FFEE00]">–</span>
                <span>{matchConfig.teamBSeriesScore ?? 0}</span>
              </div>
            )}

            <div className="h-[1px] w-[140px] bg-white/18" />

            <div
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim flex items-center gap-[12px] text-[22px] font-bold uppercase tracking-[0.18em] text-white/85 tabular-nums whitespace-nowrap"
            >
              <span>{matchConfig.seriesFormat}</span>
              <span aria-hidden="true" className="text-[#FFEE00]">
                ·
              </span>
              <span>{mapLabel}</span>
            </div>
          </section>

          {/* RIGHT WING — TEAM B */}
          <section
            data-testid="matchup-team-b-column"
            className="flex min-w-0 flex-col overflow-hidden rounded-none border border-white/12 bg-[#050A16]/62 backdrop-blur-[6px]"
          >
            <div style={{ backgroundColor: teamBColor }} className="h-[4px] w-full" />

            {/* Team B Name + Crest */}
            <div className="flex items-center justify-end gap-[26px] border-b border-white/10 px-[32px] py-[28px] text-right">
              <div className="flex min-w-0 flex-1 items-center justify-end">
                <SquareWarpText
                  text={hydratedTeamB.meta.name}
                  align="right"
                  sidePaddingPx={0}
                  containerClassName="w-full"
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[54px] font-bold uppercase leading-none tracking-[0.03em] text-white"
                  innerClassName="optical-legend"
                />
              </div>

              <div
                data-testid="matchup-team-b-crest"
                style={{ backgroundColor: teamBColor }}
                className="flex h-[126px] w-[126px] shrink-0 items-center justify-center overflow-hidden rounded-none p-[16px]"
              >
                <TeamLogo
                  team={hydratedTeamB.meta}
                  size={86}
                  colorModeOverride={resolveMonochromeCrestMode(hydratedTeamB.meta.logoColorMode)}
                />
              </div>
            </div>

            {/* Clean 5-Player Roster Lines */}
            <ol className="m-0 flex list-none flex-col divide-y divide-white/8 p-0">
              {teamBRoster.map((entry, idx) => (
                <li
                  key={`${entry.steamId64 || entry.alias}-${idx}`}
                  className="flex h-[68px] items-center justify-end gap-[20px] px-[32px] text-right"
                >
                  <SquareWarpText
                    text={entry.alias}
                    align="right"
                    sidePaddingPx={0}
                    containerClassName="min-w-0 flex-1"
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[30px] font-bold uppercase tracking-[0.04em] text-white"
                    innerClassName="optical-legend"
                  />
                  <span
                    style={{ fontFamily: LEGEND_FONT, color: teamBColor }}
                    className="legend-trim w-[24px] shrink-0 text-right text-[20px] font-bold tabular-nums"
                  >
                    {idx + 1}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </main>

        {/* Bottom-Center Quiet Sponsor Mark (collapses when empty so no dead void appears) */}
        <footer
          data-testid="matchup-sponsor-footer"
          className={`flex w-full shrink-0 items-center justify-center ${
            hasSponsor ? 'h-[44px]' : 'h-0 overflow-hidden'
          }`}
        >
          {activeSponsor ? (
            <img
              key={activeSponsor.id}
              src={activeSponsor.logoUrl}
              alt={activeSponsor.name || 'Sponsor'}
              referrerPolicy="no-referrer"
              style={sponsorFilter ? { filter: sponsorFilter } : undefined}
              className="max-h-[38px] max-w-[180px] object-contain opacity-85"
            />
          ) : null}
        </footer>
      </div>
    </IemArenaShell>
  );
}
