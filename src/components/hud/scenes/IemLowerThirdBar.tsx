import React, { useEffect, useMemo, useState } from 'react';
import { useHudTranslation } from '../../../context/LanguageContext';
import { useStageX } from '../../../context/StageXContext';
import type { TeamMetadata } from '../../../types/stagex';
import {
  filterSameDayFixtures,
  formatFixtureTimeHHMM,
  getNextHeadlineIndex,
  normalizeSponsorRotationIntervalMs,
} from '../../../utils/stagexLogic';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { BreakCountdownClock } from '../../shared/BreakCountdownClock';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';

const NEUTRAL_TEAM_A: TeamMetadata = {
  id: 'neutral-a',
  name: 'TEAM A',
  shortName: 'TMA',
  logoUrl: '',
  primaryColor: '#00D2FF',
  country: '--',
};

const NEUTRAL_TEAM_B: TeamMetadata = {
  id: 'neutral-b',
  name: 'TEAM B',
  shortName: 'TMB',
  logoUrl: '',
  primaryColor: '#FFB800',
  country: '--',
};

interface IemLowerThirdBarProps {
  mode: 'BREAK' | 'VETO';
  testId?: string;
}

function formatLiveClockHHMM(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Shared 4-Section Bottom Lower-Third Broadcast Desk Bar for Starting Soon / Intermission Break
 * and the Sequential Map Veto Strip. Keeps the upper canvas transparent for live desk cameras.
 */
export const IemLowerThirdBar: React.FC<IemLowerThirdBarProps> = ({
  mode,
  testId = 'starting-soon-lower-third',
}) => {
  const { teams, matchConfig, breakTimer, branding, tournament, fixtures } = useStageX();
  const { hud } = useHudTranslation();

  const teamA = teams.find((t) => t.id === matchConfig.teamAId) ?? teams[0] ?? NEUTRAL_TEAM_A;
  const teamB = teams.find((t) => t.id === matchConfig.teamBId) ?? teams[1] ?? NEUTRAL_TEAM_B;

  const validHeadlines = useMemo(
    () => breakTimer.rotatingHeadlines.map((h) => h.trim()).filter(Boolean),
    [breakTimer.rotatingHeadlines],
  );

  const [headlineIndex, setHeadlineIndex] = useState(0);
  useEffect(() => {
    setHeadlineIndex(0);
  }, [validHeadlines.length]);

  useEffect(() => {
    if (!breakTimer.autoRotateHeadlines || validHeadlines.length <= 1) return;
    const cycleMs = Math.max(2000, (breakTimer.headlineCycleSeconds || 6) * 1000);
    const id = window.setInterval(() => {
      setHeadlineIndex((prev) => getNextHeadlineIndex(prev, validHeadlines.length));
    }, cycleMs);
    return () => window.clearInterval(id);
  }, [breakTimer.autoRotateHeadlines, breakTimer.headlineCycleSeconds, validHeadlines.length]);

  const activeHeadline =
    validHeadlines.length > 0
      ? validHeadlines[headlineIndex % validHeadlines.length]
      : breakTimer.headline.trim() ||
        `${teamA.name} VS ${teamB.name} — ${branding.stageSubtitle || 'LIVE BROADCAST'}`;

  const todayFixtures = useMemo(() => filterSameDayFixtures(fixtures, new Date()), [fixtures]);

  const effectiveTickerItems = useMemo(() => {
    const custom = breakTimer.tickerItems.map((item) => item.trim()).filter(Boolean);
    if (custom.length > 0) return custom;

    if (todayFixtures.length > 0) {
      return todayFixtures.map((f) => {
        const fA = teams.find((t) => t.id === f.teamAId);
        const fB = teams.find((t) => t.id === f.teamBId);
        const timeStr = formatFixtureTimeHHMM(f.scheduledAt);
        const aName = fA?.name || fA?.shortName || 'TBA';
        const bName = fB?.name || fB?.shortName || 'TBA';
        const scorePart =
          f.status === 'COMPLETED'
            ? `${f.scoreA ?? 0}-${f.scoreB ?? 0}`
            : f.status === 'LIVE'
            ? hud.scenes.live
            : `${timeStr}`;
        return `${aName} vs ${bName} (${scorePart}) ${f.seriesFormat}`;
      });
    }

    const fallbackItems: string[] = [];
    if (branding.tournamentTitle || tournament.name) {
      fallbackItems.push((branding.tournamentTitle || tournament.name).trim());
    }
    if (branding.stageSubtitle) {
      fallbackItems.push(branding.stageSubtitle.trim());
    }
    if (breakTimer.subtext.trim()) {
      fallbackItems.push(breakTimer.subtext.trim());
    }
    fallbackItems.push(
      `${teamA.name} vs ${teamB.name} — ${matchConfig.seriesFormat}`,
    );
    return fallbackItems;
  }, [
    breakTimer.tickerItems,
    breakTimer.subtext,
    todayFixtures,
    teams,
    branding.tournamentTitle,
    branding.stageSubtitle,
    tournament.name,
    teamA.name,
    teamB.name,
    matchConfig.seriesFormat,
    hud.scenes.live,
  ]);

  // Sponsor crossfade rotation for VETO mode Section 1
  const sponsorItems = useMemo(() => {
    const list = (branding.sponsorLogos ?? []).filter((s) => Boolean(s.logoUrl));
    if (list.length > 0) return list;
    if (branding.sponsorLogoUrl) {
      return [{ id: 'legacy-sponsor', name: branding.sponsorName || 'Sponsor', logoUrl: branding.sponsorLogoUrl }];
    }
    return [];
  }, [branding.sponsorLogos, branding.sponsorLogoUrl, branding.sponsorName]);

  const [sponsorIdx, setSponsorIdx] = useState(0);
  useEffect(() => {
    setSponsorIdx(0);
  }, [sponsorItems.length]);

  useEffect(() => {
    if (mode !== 'VETO' || sponsorItems.length <= 1) return;
    const intervalMs = normalizeSponsorRotationIntervalMs(branding.sponsorRotationIntervalMs);
    const id = window.setInterval(() => {
      setSponsorIdx((prev) => (prev + 1) % sponsorItems.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [mode, sponsorItems.length, branding.sponsorRotationIntervalMs]);

  // Live HH:MM clock for VETO mode Section 4
  const [liveClock, setLiveClock] = useState(() => formatLiveClockHHMM(new Date()));
  useEffect(() => {
    if (mode !== 'VETO') return;
    setLiveClock(formatLiveClockHHMM(new Date()));
    const id = window.setInterval(() => {
      setLiveClock(formatLiveClockHHMM(new Date()));
    }, 5000);
    return () => window.clearInterval(id);
  }, [mode]);

  const sceneMode = breakTimer.sceneMode ?? 'START';
  const countdownHeaderLabel = (
    breakTimer.statusLabel?.trim() ||
    (sceneMode === 'TECH_BREAK'
      ? 'TECH BREAK'
      : sceneMode === 'BREAK'
      ? 'BREAK ENDS IN'
      : 'SHOW STARTS IN')
  ).toUpperCase();

  const tournamentTitle = (branding.tournamentTitle || tournament.name || 'STAGEX').trim();
  const [tourneyLogoFailed, setTourneyLogoFailed] = useState(false);

  useEffect(() => {
    setTourneyLogoFailed(false);
  }, [branding.keyArtUrl]);

  const activeSponsor = sponsorItems[sponsorIdx % Math.max(1, sponsorItems.length)] ?? null;

  return (
    <div
      data-testid={testId}
      className="animate-swift-slide-up absolute inset-x-[36px] bottom-[28px] z-20 flex h-[108px] items-stretch overflow-hidden rounded-[5px] border-0 bg-[#000000] shadow-none"
    >
      {/* SECTION 1 (Far Left): Tournament Logo (BREAK) or Crossfading Sponsors / CURRENT MATCH (VETO) */}
      <div
        data-testid="starting-soon-brand-block"
        className="relative flex w-[152px] shrink-0 items-center justify-center bg-[#000000] px-2"
      >
        {mode === 'VETO' ? (
          activeSponsor ? (
            <img
              key={activeSponsor.id}
              src={activeSponsor.logoUrl}
              alt={activeSponsor.name || 'Partner'}
              referrerPolicy="no-referrer"
              className="animate-broadcast-in max-h-[76px] max-w-[132px] object-contain"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-1.5 text-center">
              <span className="legend-trim font-legend text-[18px] font-bold uppercase tracking-[0.12em] text-[#00D2FF]">
                <span className="optical-legend">CURRENT</span>
              </span>
              <span className="legend-trim font-legend text-[24px] font-bold uppercase tracking-[0.1em] text-[#F4F6FA]">
                <span className="optical-legend">MATCH</span>
              </span>
            </div>
          )
        ) : branding.keyArtUrl && !tourneyLogoFailed ? (
          <img
            src={branding.keyArtUrl}
            alt={tournamentTitle}
            referrerPolicy="no-referrer"
            onError={() => setTourneyLogoFailed(true)}
            style={
              getLogoColorFilter(branding.tournamentLogoColorMode)
                ? { filter: getLogoColorFilter(branding.tournamentLogoColorMode) }
                : undefined
            }
            className="h-[96px] w-[96px] object-contain"
          />
        ) : (
          <SquareWarpText
            text={tournamentTitle}
            align="center"
            sidePaddingPx={6}
            containerClassName="w-full"
            className="legend-trim font-legend text-[24px] font-bold uppercase tracking-[0.06em] text-[#F4F6FA]"
            innerClassName="optical-legend"
          />
        )}
      </div>

      {/* SECTION 2: Matchup Crest Strip — [Team A Solid Accent Tile] | [Yellow VS] | [Team B Solid Accent Tile] */}
      <div
        data-testid="starting-soon-matchup-strip"
        className="flex w-[268px] shrink-0 items-stretch border-r border-white/12"
      >
        <div
          data-testid="starting-soon-team-a-badge"
          style={{
            backgroundColor: resolveTeamLogoBgColor(teamA, '#00D2FF'),
          }}
          className="relative flex w-[96px] shrink-0 items-center justify-center p-2.5"
        >
          <TeamLogo
            team={teamA}
            size={64}
          />
        </div>

        <div className="flex w-[76px] shrink-0 items-center justify-center border-x border-black/15 bg-[#FFEE00]">
          <span className="legend-trim font-legend text-[28px] font-bold uppercase tracking-[0.08em] text-[#05070B]">
            <span className="optical-legend">{hud.overlays.vs}</span>
          </span>
        </div>

        <div
          data-testid="starting-soon-team-b-badge"
          style={{
            backgroundColor: resolveTeamLogoBgColor(teamB, '#FFB800'),
          }}
          className="relative flex w-[96px] shrink-0 items-center justify-center p-2.5"
        >
          <TeamLogo
            team={teamB}
            size={64}
          />
        </div>
      </div>

      {/* SECTION 3 (Center): ESL Rio 2023 Top White Headline Strip + Bottom Pure Black News Ticker Strip */}
      <div
        data-testid="starting-soon-center-tier"
        className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-none border-0 shadow-none"
      >
        {/* Top White Headline Strip (ESL Legend Bold #0B0E14, 10px horizontal wrap margin, 34.2px glyph height) */}
        <div
          data-testid="starting-soon-headline-banner"
          style={{
            height: '64px',
            paddingLeft: '10px',
            paddingRight: '10px',
            backgroundColor: '#FFFFFF',
          }}
          className="flex w-full items-center overflow-hidden rounded-none border-0 shadow-none"
        >
          <div key={`${headlineIndex}-${activeHeadline}`} className="animate-headline-in flex w-full min-w-0 items-center">
            <SquareWarpText
              testId="starting-soon-headline-text"
              text={activeHeadline}
              align="left"
              sidePaddingPx={0}
              containerClassName="w-full"
              style={{
                fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                fontSize: 'calc(34.2px / var(--legend-cap-ratio, 0.7))',
                height: 'auto',
                minHeight: '34.2px',
                lineHeight: 1,
                color: '#0B0E14',
                textBoxTrim: 'trim-both',
                textBoxEdge: 'cap alphabetic',
              }}
              className="font-legend font-bold uppercase tracking-[0.02em] text-[#0B0E14]"
              innerClassName="optical-legend"
            />
          </div>
        </div>

        {/* Bottom Pure Black News Ticker Strip (#000000, Calps Sans Regular 400, mixed-case #FFFFFF, 28.8px text-box height) */}
        <div
          data-testid="starting-soon-ticker-bar"
          style={{
            height: '44px',
            backgroundColor: '#000000',
          }}
          className="relative flex w-full items-center overflow-hidden rounded-none border-0 shadow-none"
        >
          {breakTimer.showTicker ? (
            <div className="animate-ticker-scroll flex w-max items-center whitespace-nowrap will-change-transform">
              {[0, 1].map((dupIdx) => (
                <div key={dupIdx} className="flex shrink-0 items-center">
                  {effectiveTickerItems.map((item, idx) => (
                    <div key={`${dupIdx}-${idx}`} className="flex shrink-0 items-center">
                      <span
                        aria-hidden="true"
                        style={{
                          fontFamily: "var(--stagex-hud-font-calps, 'Calps Sans', 'Legend', ui-sans-serif, sans-serif)",
                          fontWeight: 400,
                          fontSize: 'calc(28.8px * var(--stagex-hud-scale-calps, 1))',
                          height: 'auto',
                          lineHeight: 1,
                          color: '#FFFFFF',
                        }}
                        className="inline-flex items-center px-[14px] text-[#FFFFFF]"
                      >
                        |
                      </span>
                      <span
                        style={{
                          fontFamily: "var(--stagex-hud-font-calps, 'Calps Sans', 'Legend', ui-sans-serif, sans-serif)",
                          fontWeight: 400,
                          fontSize: 'calc(28.8px * var(--stagex-hud-scale-calps, 1))',
                          height: 'auto',
                          lineHeight: 1,
                          color: '#FFFFFF',
                        }}
                        className="inline-flex items-center text-[#FFFFFF] tabular-nums"
                      >
                        {item}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div
              style={{ paddingLeft: '10px', paddingRight: '10px' }}
              className="flex w-full items-center overflow-hidden"
            >
              <SquareWarpText
                text={
                  breakTimer.subtext.trim() ||
                  `${teamA.name} vs ${teamB.name} — ${branding.stageSubtitle || tournamentTitle}`
                }
                align="left"
                sidePaddingPx={0}
                containerClassName="w-full"
                style={{
                  fontFamily: "var(--stagex-hud-font-calps, 'Calps Sans', 'Legend', ui-sans-serif, sans-serif)",
                  fontWeight: 400,
                  fontSize: 'calc(28.8px * var(--stagex-hud-scale-calps, 1))',
                  height: 'auto',
                  lineHeight: 1.15,
                  color: '#FFFFFF',
                }}
                className="block w-full text-[#FFFFFF]"
              />
            </div>
          )}
        </div>
      </div>

      {/* SECTION 4 (Far Right): Countdown Clock (BREAK) or Live HH:MM Clock (VETO) — Exact ESL Rio 2023 Two-Tier Box */}
      <div
        data-testid="starting-soon-countdown-block"
        style={{
          border: 'none',
          boxShadow: 'none',
          borderRadius: '0px',
        }}
        className="relative flex w-[188px] shrink-0 flex-col overflow-hidden rounded-none border-0 bg-[#000000] shadow-none"
      >
        <div
          data-testid="starting-soon-countdown-label"
          style={{
            height: '40px',
            backgroundColor: '#000000',
            border: 'none',
            boxShadow: 'none',
          }}
          className="flex w-full shrink-0 items-center justify-center overflow-hidden rounded-none border-0 shadow-none"
        >
          <SquareWarpText
            text={mode === 'VETO' ? 'CURRENT TIME' : countdownHeaderLabel}
            align="center"
            availableWidthPx={188}
            sidePaddingPx={8}
            containerClassName="w-full"
            style={{
              fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
              fontSize: 'calc(22.5px / var(--legend-cap-ratio, 0.7))',
              height: 'auto',
              minHeight: '22.5px',
              lineHeight: 1,
              color: '#FFFFFF',
              textBoxTrim: 'trim-both',
              textBoxEdge: 'cap alphabetic',
            }}
            className="legend-trim font-legend font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
            innerClassName="optical-legend"
          />
        </div>

        <div
          style={{
            backgroundColor: '#FFE314',
            border: 'none',
            boxShadow: 'none',
          }}
          className="relative flex flex-1 w-full items-center justify-center overflow-hidden rounded-none border-0 shadow-none"
        >
          {mode === 'VETO' ? (
            <span
              data-testid="veto-current-time-clock"
              style={{
                fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                fontSize: 'calc(51.4px / var(--legend-cap-ratio, 0.7))',
                height: 'auto',
                minHeight: '51.4px',
                lineHeight: 1,
                color: '#0B0E14',
                textBoxTrim: 'trim-both',
                textBoxEdge: 'cap alphabetic',
              }}
              className="legend-trim inline-flex items-center justify-center font-legend font-bold tracking-[0.02em] text-[#0B0E14] tabular-nums"
            >
              {liveClock}
            </span>
          ) : (
            <BreakCountdownClock
              timer={breakTimer}
              testId="starting-soon-countdown-clock"
              style={{
                fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                fontSize: 'calc(51.4px / var(--legend-cap-ratio, 0.7))',
                height: 'auto',
                minHeight: '51.4px',
                lineHeight: 1,
                color: '#0B0E14',
                textBoxTrim: 'trim-both',
                textBoxEdge: 'cap alphabetic',
              }}
              className="legend-trim inline-flex items-center justify-center font-legend font-bold tracking-[0.02em] text-[#0B0E14] tabular-nums"
            />
          )}
        </div>
      </div>
    </div>
  );
};
