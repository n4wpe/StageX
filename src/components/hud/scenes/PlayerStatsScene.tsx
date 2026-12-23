import React from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import {
  computePlayerMetrics,
  PLAYER_STAT_METRIC_OPTIONS,
} from '../../../utils/matchHistoryTracker';
import { getSignatureWeaponLabel, resolveTopSignatureWeapon } from '../../../utils/stagexLogic';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { PlayerAvatar } from '../../shared/PlayerAvatar';
import { TeamLogo } from '../../shared/TeamLogo';
import { UploadedWeaponIcon } from '../../shared/UploadedWeaponIcon';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Glass Player Stats Scene (6 Configurable Metrics)

const LEGEND_FONT = "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";
const METRIC_DESC_MAP = new Map(PLAYER_STAT_METRIC_OPTIONS.map((m) => [m.key, m]));

export function PlayerStatsScene() {
  const { hud } = useHudTranslation();
  const {
    players,
    teams,
    live,
    focusedPlayer,
    matchConfig,
    activeFixtureId,
    sceneSettings,
    matchHistory,
    overlayFlags,
  } = useStageX();

  const selectedMeta =
    players.find((p) => p.steamId64 === sceneSettings.spotlightSteamId64) ??
    (focusedPlayer ? players.find((p) => p.steamId64 === focusedPlayer.steamId64) : undefined) ??
    players[0] ??
    null;

  const targetSteamId = selectedMeta?.steamId64 || focusedPlayer?.steamId64 || '';
  const computed = computePlayerMetrics({
    matchHistory,
    steamId64: targetSteamId,
    scope: sceneSettings.statsScope,
    teams,
    players,
    matchConfig,
    live,
    activeFixtureId,
  });

  const liveMatch = targetSteamId
    ? live.players.find((lp) => lp.steamId64 === targetSteamId)
    : focusedPlayer ?? null;

  const alias = (computed.player?.alias ?? liveMatch?.name ?? 'PLAYER STATS').toUpperCase();
  const team = computed.team;
  const teamBg = team ? resolveTeamLogoBgColor(team, '#0086F8') : '#0086F8';

  const weaponKey =
    sceneSettings.spotlightWeaponKey ||
    resolveTopSignatureWeapon(
      computed.player?.statWeaponKills,
      computed.player?.signatureWeapon || liveMatch?.activeWeapon || 'ak47',
    ) ||
    'ak47';
  const weaponLabel = getSignatureWeaponLabel(weaponKey);

  const scopeLabel =
    sceneSettings.statsScope === 'CURRENT_MATCH' ? 'CURRENT MATCH' : 'CURRENT TOURNAMENT';

  return (
    <IemArenaShell
      testId="scene-player-stats"
      verticalTitle={hud.scenes.playerStats}
      verticalSubtitle={scopeLabel}
      railTestId="player-stats-right-rail"
    >
      <div className="flex h-full w-full flex-col justify-between gap-7">
        {/* Top Identity Glass Header */}
        <section className="relative flex items-center justify-between gap-8 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 py-7 backdrop-blur-[6px]">
          <div
            style={{ backgroundColor: teamBg }}
            className="absolute inset-x-0 top-0 h-[4px]"
          />

          <div className="flex min-w-0 flex-1 items-center gap-7">
            <PlayerAvatar
              testId="player-stats-avatar"
              avatarUrl={computed.player?.avatarUrl}
              alt={alias}
              className="h-[146px] w-[146px] shrink-0 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/80"
              iconClassName="h-[74px] w-[74px] text-white/20"
              fallbackMode={overlayFlags.playerAvatarFallback ?? 'SILHOUETTE'}
              teamLogoUrl={team?.logoUrl}
              teamLogoBgColor={teamBg}
              teamLogoFilter={getLogoColorFilter(team?.logoColorMode ?? overlayFlags.mapsPanelLogoMode)}
              teamShortName={team?.displayShortName || team?.shortName}
              logoClassName="h-[64%] w-[64%]"
              tagClassName="text-[28px]"
            />

            <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
              {team && (
                <div className="flex items-center gap-3.5">
                  <div
                    style={{ backgroundColor: teamBg }}
                    className="flex h-[48px] w-[48px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] p-1.5"
                  >
                    <TeamLogo
                      team={team}
                      size={34}
                      colorModeOverride={team.logoColorMode ?? 'ORIGINAL'}
                    />
                  </div>
                  <span
                    style={{ fontFamily: LEGEND_FONT }}
                    className="legend-trim text-[26px] font-bold uppercase tracking-[0.1em] text-white/85"
                  >
                    {team.name}
                  </span>
                </div>
              )}

              <SquareWarpText
                testId="player-stats-alias"
                text={alias}
                align="left"
                sidePaddingPx={2}
                containerClassName="w-full"
                style={{ fontFamily: LEGEND_FONT }}
                className="legend-trim text-[88px] font-bold uppercase tracking-[-0.02em] text-white"
                innerClassName="optical-legend"
              />
            </div>
          </div>

          {/* Signature Weapon Module */}
          <div className="flex shrink-0 flex-col items-end justify-center gap-2.5 border-l border-white/12 pl-8">
            <div className="flex h-[64px] items-center justify-end">
              <UploadedWeaponIcon weaponKey={weaponKey} isActive className="h-14 w-auto" />
            </div>
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[22px] font-bold uppercase tracking-[0.1em] text-white/85"
            >
              {weaponLabel}
            </span>
          </div>
        </section>

        {/* 2x3 Obsidian Glass Metric Grid */}
        <div
          data-testid="player-stats-grid"
          className="my-auto grid flex-1 grid-cols-2 grid-rows-3 gap-5"
        >
          {sceneSettings.playerStatsMetrics.slice(0, 6).map((metricKey, idx) => {
            const desc = METRIC_DESC_MAP.get(metricKey);
            const val = computed.metrics[metricKey] ?? { formatted: '—', numericValue: null };
            const isPrimary = idx === 0;

            return (
              <div
                key={`${metricKey}-${idx}`}
                data-testid={`player-stats-slot-${idx}`}
                className="relative flex items-center justify-between gap-6 overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 px-8 py-5 backdrop-blur-[6px]"
              >
                {isPrimary && (
                  <div className="absolute inset-x-0 top-0 h-[3px] bg-[#FFEE00]" />
                )}

                <span
                  style={{ fontFamily: LEGEND_FONT }}
                  className={`legend-trim text-[26px] font-bold uppercase tracking-[0.08em] ${
                    isPrimary ? 'text-[#FFEE00]' : 'text-white/75'
                  }`}
                >
                  {desc?.shortLabel ?? metricKey}
                </span>

                <SquareWarpText
                  text={val.formatted}
                  align="right"
                  availableWidthPx={310}
                  sidePaddingPx={2}
                  style={{ fontFamily: LEGEND_FONT }}
                  className={`legend-trim text-[76px] font-bold leading-none tabular-nums ${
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
