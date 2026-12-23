import React, { useMemo, useState } from 'react';
import { User } from 'lucide-react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import { sanitizeChampionsConfig } from '../../../utils/defaultData';
import { suggestChampionFromTournament } from '../../../utils/championsAndMvpLogic';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { useHudEmbedded } from '../HudModeContext';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Grand Final CHAMPIONS! Scene

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

export function ChampionsScene() {
  const { hud } = useHudTranslation();
  const {
    sceneSettings,
    branding,
    tournament,
    teams,
    players,
    fixtures,
    matchConfig,
    matchHistory,
  } = useStageX();
  const embedded = useHudEmbedded();
  const [logoFailed, setLogoFailed] = useState(false);

  const effectiveConfig = useMemo(() => {
    const saved = sanitizeChampionsConfig(sceneSettings.champions);
    if (saved.teamId || saved.teamNameOverride) {
      return saved;
    }
    return suggestChampionFromTournament({
      teams,
      players,
      fixtures,
      matchConfig,
      matchHistory,
    });
  }, [sceneSettings.champions, teams, players, fixtures, matchConfig, matchHistory]);

  const championTeam = useMemo(() => {
    const found = teams.find((t) => t.id === effectiveConfig.teamId);
    if (found) return found;
    return {
      id: effectiveConfig.teamId || 'champion-team',
      name: effectiveConfig.teamNameOverride || 'CHAMPION TEAM',
      shortName: (effectiveConfig.teamNameOverride || 'WIN').slice(0, 4).toUpperCase(),
      logoUrl: '',
      logoColorMode: 'ORIGINAL' as const,
      primaryColor: '#FFEE00',
      country: '',
    };
  }, [teams, effectiveConfig.teamId, effectiveConfig.teamNameOverride]);

  const runnerUpTeam = useMemo(
    () =>
      effectiveConfig.runnerUpTeamId
        ? teams.find((t) => t.id === effectiveConfig.runnerUpTeamId) ?? null
        : null,
    [teams, effectiveConfig.runnerUpTeamId],
  );

  const displayTeamName = (
    effectiveConfig.teamNameOverride ||
    championTeam.name ||
    'CHAMPION TEAM'
  )
    .trim()
    .toUpperCase();

  const tournamentTitle = (branding.tournamentTitle || tournament.name || 'STAGEX').toUpperCase();
  const tournamentLogoFilter = getLogoColorFilter(branding.tournamentLogoColorMode);
  const teamLogoBg = resolveTeamLogoBgColor(championTeam, '#FFEE00');
  const animate = !embedded;

  return (
    <IemArenaShell
      testId="scene-champions"
      verticalTitle={hud.scenes.champions}
      verticalSubtitle="GRAND FINAL"
      railTestId="champions-right-identity-strip"
    >
      <div className="stagex-champions-wrapper flex h-full w-full flex-col items-center justify-between gap-6">
        {branding.keyArtUrl && !logoFailed && (
          <header
            data-testid="champions-trapezoid-header"
            className="flex items-center justify-center"
          >
            <img
              src={branding.keyArtUrl}
              alt={tournamentTitle}
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              style={tournamentLogoFilter ? { filter: tournamentLogoFilter } : undefined}
              className="max-h-[48px] max-w-[160px] object-contain"
            />
          </header>
        )}

        {/* Center Champion Monument */}
        <section className="flex w-full flex-col items-center justify-center gap-6">
          {/* Oversized CHAMPIONS! Display Title */}
          <div
            className={`flex items-center gap-6 ${animate ? 'animate-champ-slam' : ''}`}
            style={animate ? { animationDelay: '140ms' } : undefined}
          >
            <span aria-hidden="true" className="h-[3px] w-[100px] bg-[#FFEE00]" />
            <h1
              data-testid="champions-headline"
              style={{
                fontFamily: LEGEND_FONT,
                textShadow: '0 6px 28px rgba(0, 0, 0, 0.45)',
              }}
              className="legend-trim m-0 text-[96px] font-bold uppercase leading-none tracking-[0.06em] text-[#FFEE00]"
            >
              {hud.scenes.championsExcl}
            </h1>
            <span aria-hidden="true" className="h-[3px] w-[100px] bg-[#FFEE00]" />
          </div>

          {/* Champion Team Obsidian Glass Hero Banner */}
          <div
            data-testid="champions-hero-team"
            style={animate ? { animationDelay: '280ms' } : undefined}
            className={`relative flex items-center gap-8 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-10 py-6 backdrop-blur-[6px] ${
              animate ? 'animate-champ-wipe' : ''
            }`}
          >
            <div className="absolute inset-x-0 top-0 h-[4px] bg-[#FFEE00]" />

            <div
              data-testid="champions-team-logo-tile"
              style={{ backgroundColor: teamLogoBg }}
              className="flex h-[126px] w-[126px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-3.5"
            >
              <TeamLogo
                team={championTeam}
                size={94}
                colorModeOverride={championTeam.logoColorMode ?? 'ORIGINAL'}
              />
            </div>

            <div className="flex min-w-0 flex-col items-start gap-3">
              <SquareWarpText
                text={displayTeamName}
                align="left"
                availableWidthPx={860}
                sidePaddingPx={4}
                containerClassName="min-w-0"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[68px] font-bold uppercase tracking-[0.03em] text-white"
                innerClassName="optical-legend"
              />

              {effectiveConfig.showSeriesScore && (
                <div
                  data-testid="champions-series-score-pill"
                  className="flex items-center gap-3.5 tabular-nums"
                >
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[24px] font-bold leading-none tracking-[0.06em] text-[#FFEE00]"
                  >
                    {effectiveConfig.seriesScoreLabel}
                  </span>
                  {runnerUpTeam && (
                    <>
                      <span className="text-white/25">·</span>
                      <span
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[18px] font-bold uppercase leading-none tracking-[0.12em] text-white/80"
                      >
                        VS {runnerUpTeam.name.toUpperCase()}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Bottom 5-Player Obsidian Glass Portrait Strip */}
        <section
          data-testid="champions-roster-strip"
          className="grid w-full grid-cols-5 gap-5"
        >
          {effectiveConfig.roster.slice(0, 5).map((slot, idx) => (
            <article
              key={slot.id || `champ-player-${idx}`}
              data-testid={`champions-roster-card-${idx}`}
              style={animate ? { animationDelay: `${380 + idx * 95}ms` } : undefined}
              className={`relative flex flex-col overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 backdrop-blur-[6px] ${
                animate ? 'animate-champ-card-rise' : ''
              }`}
            >
              <div className="absolute inset-x-0 top-0 z-10 h-[3px] bg-[#FFEE00]" />

              <div className="relative flex h-[252px] w-full items-end justify-center overflow-hidden bg-[#050A16]/45">
                {slot.avatarUrl ? (
                  <img
                    src={slot.avatarUrl}
                    alt={slot.alias}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-white/15">
                    <User className="h-[96px] w-[96px]" strokeWidth={1.3} />
                  </div>
                )}
              </div>

              <div className="flex h-[68px] w-full items-center justify-center border-t border-white/10 px-3.5">
                <SquareWarpText
                  text={slot.alias.toUpperCase()}
                  align="center"
                  availableWidthPx={235}
                  sidePaddingPx={4}
                  containerClassName="w-full"
                  style={{ fontFamily: LEGEND_FONT }}
                  className="legend-trim text-[28px] font-bold uppercase tracking-[0.04em] text-white"
                  innerClassName="optical-legend"
                />
              </div>
            </article>
          ))}
        </section>
      </div>
    </IemArenaShell>
  );
}
