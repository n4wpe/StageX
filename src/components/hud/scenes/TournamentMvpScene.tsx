import React, { useMemo } from 'react';
import { User } from 'lucide-react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import { sanitizeTournamentMvpConfig } from '../../../utils/defaultData';
import {
  aggregateTournamentMvpCandidates,
  buildTournamentMvpConfigFromCandidate,
} from '../../../utils/championsAndMvpLogic';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { useHudEmbedded } from '../HudModeContext';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Tournament MVP Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

interface StatTileSpec {
  id: string;
  label: string;
  value: string;
  highlight?: boolean;
}

export function TournamentMvpScene() {
  const { hud } = useHudTranslation();
  const { sceneSettings, teams, players, matchHistory, live } = useStageX();
  const embedded = useHudEmbedded();

  const effectiveMvp = useMemo(() => {
    const saved = sanitizeTournamentMvpConfig(sceneSettings.tournamentMvp);
    if (saved.playerId || saved.alias !== 'MVP PLAYER' || saved.updatedAtMs) {
      return saved;
    }
    const candidates = aggregateTournamentMvpCandidates({
      teams,
      players,
      matchHistory,
      live,
    });
    if (candidates.length > 0) {
      return buildTournamentMvpConfigFromCandidate(candidates[0]);
    }
    return saved;
  }, [sceneSettings.tournamentMvp, teams, players, matchHistory, live]);

  const mvpTeam = useMemo(() => {
    const found = teams.find((t) => t.id === effectiveMvp.teamId);
    if (found) return found;
    return {
      id: effectiveMvp.teamId || 'mvp-team',
      name: effectiveMvp.teamName || 'CHAMPION TEAM',
      shortName: (effectiveMvp.teamName || 'MVP').slice(0, 4).toUpperCase(),
      logoUrl: '',
      logoColorMode: 'ORIGINAL' as const,
      primaryColor: '#FFEE00',
      country: '',
    };
  }, [teams, effectiveMvp.teamId, effectiveMvp.teamName]);

  const displayTeamName = (effectiveMvp.teamName || mvpTeam.name || 'CHAMPION TEAM')
    .trim()
    .toUpperCase();
  const displayAlias = (effectiveMvp.alias || 'MVP PLAYER').trim().toUpperCase();
  const teamLogoBg = resolveTeamLogoBgColor(mvpTeam, '#FFEE00');
  const animate = !embedded;

  const leftColumnStats: StatTileSpec[] = [
    { id: 'rating2', label: 'RATING 2.0', value: effectiveMvp.rating2, highlight: true },
    { id: 'adr', label: 'ADR', value: effectiveMvp.adr },
    { id: 'kdRatio', label: 'K/D RATIO', value: effectiveMvp.kdRatio },
  ];

  const rightColumnStats: StatTileSpec[] = [
    { id: 'kills', label: 'KILLS', value: effectiveMvp.kills },
    { id: 'hsPct', label: 'HEADSHOT %', value: effectiveMvp.hsPct },
    { id: 'mapsPlayed', label: 'MAPS PLAYED', value: effectiveMvp.mapsPlayed },
  ];

  return (
    <IemArenaShell
      testId="scene-tournament-mvp"
      verticalTitle={hud.scenes.tournamentMvp}
      verticalSubtitle="MVP AWARD"
      railTestId="mvp-right-identity-strip"
    >
      <div className="stagex-tournament-mvp-wrapper flex h-full w-full flex-col justify-between gap-6">
        {/* Main 2-Column Split: Left MVP Portrait Frame + Right 2x3 Obsidian Glass Stat Grid */}
        <main className="grid min-h-0 flex-1 grid-cols-[520px_minmax(0,1fr)] items-stretch gap-8">
          {/* LEFT HERO SHOWCASE */}
          <section
            data-testid="mvp-hero-showcase"
            style={animate ? { animationDelay: '160ms' } : undefined}
            className={`relative flex h-full min-h-0 flex-col overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 backdrop-blur-[6px] ${
              animate ? 'animate-mvp-portrait-in' : ''
            }`}
          >
            <div className="absolute inset-x-0 top-0 z-10 h-[4px] bg-[#FFEE00]" />

            {/* MVP Portrait Frame */}
            <div className="relative flex min-h-0 flex-1 items-end justify-center overflow-hidden bg-[#050A16]/45">
              {effectiveMvp.portraitUrl ? (
                <img
                  data-testid="mvp-portrait-img"
                  src={effectiveMvp.portraitUrl}
                  alt={displayAlias}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-top"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-white/15">
                  <User className="h-[180px] w-[180px]" strokeWidth={1.25} />
                </div>
              )}

              {/* Solid Team Accent Crest Top-Left */}
              <div
                data-testid="mvp-team-logo-tile"
                style={{ backgroundColor: teamLogoBg }}
                className="absolute left-5 top-5 flex h-[88px] w-[88px] items-center justify-center overflow-hidden rounded-[5px] p-2.5"
              >
                <TeamLogo
                  team={mvpTeam}
                  size={66}
                  colorModeOverride={mvpTeam.logoColorMode ?? 'ORIGINAL'}
                />
              </div>
            </div>

            {/* Alias + Team Name Footer */}
            <div className="flex h-[132px] shrink-0 flex-col justify-center gap-2.5 border-t border-white/12 px-7">
              <SquareWarpText
                text={displayAlias}
                align="left"
                availableWidthPx={464}
                sidePaddingPx={2}
                containerClassName="w-full"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[54px] font-bold uppercase tracking-[0.03em] text-white"
                innerClassName="optical-legend"
              />
              <SquareWarpText
                testId="mvp-team-name"
                text={displayTeamName}
                align="left"
                availableWidthPx={464}
                sidePaddingPx={2}
                containerClassName="w-full"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[22px] font-bold uppercase leading-none tracking-[0.1em] text-[#FFEE00]"
                innerClassName="optical-legend"
              />
            </div>
          </section>

          {/* RIGHT 2x3 OBSIDIAN GLASS STAT GRID */}
          <section
            data-testid="mvp-stats-breakdown"
            className="grid h-full min-h-0 grid-cols-2 gap-5"
          >
            {/* Left Column: RATING 2.0, ADR, K/D RATIO */}
            <div data-testid="mvp-stats-col-left" className="grid grid-rows-3 gap-5">
              {leftColumnStats.map((stat, idx) => (
                <article
                  key={stat.id}
                  data-testid={`mvp-stat-${stat.id}`}
                  style={animate ? { animationDelay: `${260 + idx * 100}ms` } : undefined}
                  className={`relative flex flex-col justify-between overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 py-7 backdrop-blur-[6px] ${
                    animate ? 'animate-champ-card-rise' : ''
                  }`}
                >
                  {stat.highlight && (
                    <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />
                  )}
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className={`legend-trim text-[20px] font-bold uppercase leading-none tracking-[0.14em] ${
                      stat.highlight ? 'text-[#FFEE00]' : 'text-white/60'
                    }`}
                  >
                    {stat.label}
                  </span>
                  <span
                    data-testid={`mvp-stat-value-${stat.id}`}
                    style={{ fontFamily: LEGEND_FONT }}
                    className={`legend-trim text-[78px] font-bold leading-none tracking-[0.02em] tabular-nums ${
                      stat.highlight ? 'text-[#FFEE00]' : 'text-white'
                    }`}
                  >
                    {stat.value}
                  </span>
                </article>
              ))}
            </div>

            {/* Right Column: KILLS, HEADSHOT %, MAPS PLAYED */}
            <div data-testid="mvp-stats-col-right" className="grid grid-rows-3 gap-5">
              {rightColumnStats.map((stat, idx) => (
                <article
                  key={stat.id}
                  data-testid={`mvp-stat-${stat.id}`}
                  style={animate ? { animationDelay: `${320 + idx * 100}ms` } : undefined}
                  className={`relative flex flex-col justify-between overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 py-7 backdrop-blur-[6px] ${
                    animate ? 'animate-champ-card-rise' : ''
                  }`}
                >
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[20px] font-bold uppercase leading-none tracking-[0.14em] text-white/60"
                  >
                    {stat.label}
                  </span>
                  <span
                    data-testid={`mvp-stat-value-${stat.id}`}
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[78px] font-bold leading-none tracking-[0.02em] text-white tabular-nums"
                  >
                    {stat.value}
                  </span>
                </article>
              ))}
            </div>
          </section>
        </main>
      </div>
    </IemArenaShell>
  );
}
