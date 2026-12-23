import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import { useHudTranslation } from '../../context/LanguageContext';
import type {
  SponsorLogoItem,
  TacticalTimeoutState,
  TeamSide,
  TimeoutCallingSide,
} from '../../types/stagex';
import type { NormalizedPlayer } from '../../utils/gsiDataHandler';
import {
  resolvePlayerUtilityLoadout,
  resolveSidebarWeaponSlots,
} from '../../utils/sidebarWeapons';
import { formatMoneyUsd, resolveTeamFullName } from '../../utils/stagexLogic';
import {
  computeDualTeamTimeoutEconomy,
  TACTICAL_TIMEOUT_MAX_COUNT,
  TACTICAL_TIMEOUT_UPPER_LIMIT,
} from '../../utils/tacticalTimeoutLogic';
import {
  resolveGsiTimeoutSide,
  TIMEOUT_DOCK_ENTER_DELAY_MS,
  TIMEOUT_DOCK_EXIT_DELAY_MS,
  TIMEOUT_LAYER_ENTER_DURATION_MS,
  TIMEOUT_LAYER_EXIT_DURATION_MS,
  TIMEOUT_SMOOTH_EASE,
  TIMEOUT_UNMOUNT_GRACE_MS,
} from '../../utils/timeoutHudChoreography';
import { getLogoColorFilter } from '../../utils/logoColorMode';
import type { HudThemeConfig } from '../../types/stagex';
import {
  hexWithOpacityPct,
  resolveHudTheme,
  resolveThemedSideColors,
  resolveThemedSideVerticalGradient,
} from '../../utils/hudTheme';
import { SquareWarpText } from '../shared/SquareWarpText';
import {
  scheduleUnthrottledTimeout,
  triggerUnthrottledReveal,
} from '../../utils/unthrottledTicker';
import { UploadedWeaponIcon } from '../shared/UploadedWeaponIcon';
import { HudComponentAnchor } from './HudComponentAnchor';

interface TimeoutRosterRowProps {
  player: NormalizedPlayer;
  side: TeamSide;
  align: 'left' | 'right';
  rowIndex: number;
  hudTheme: HudThemeConfig;
}

const TimeoutRosterRow: React.FC<TimeoutRosterRowProps> = React.memo(function TimeoutRosterRow({
  player,
  side,
  align,
  rowIndex,
  hudTheme,
}) {
  const isLeft = align === 'left';
  const sideColors = resolveThemedSideColors(side, hudTheme);
  const sideBaseColor = sideColors.bottom;
  const sideFadeColor = hexWithOpacityPct(sideColors.top, 42);
  const dividerGradient = isLeft
    ? `linear-gradient(90deg, ${sideBaseColor} 0%, ${sideFadeColor} 100%)`
    : `linear-gradient(270deg, ${sideBaseColor} 0%, ${sideFadeColor} 100%)`;

  const { row1Weapon, row2Pistol } = resolveSidebarWeaponSlots(
    player.weapons,
    player.activeWeapon,
  );

  const utilityLoadout = resolvePlayerUtilityLoadout(player.utility, player.weapons);
  const carriesSmoke = utilityLoadout.smokeCount > 0;
  const flashCount = utilityLoadout.flashCount;
  const carriesHe = utilityLoadout.heCount > 0;
  const carriesIncendiary = utilityLoadout.incgrenadeCount > 0;
  const carriesMolotov = utilityLoadout.molotovCount > 0;
  const carriesDecoy = utilityLoadout.decoyCount > 0;

  return (
    <>
      <div
        data-testid={`timeout-roster-row-${player.steamId64}`}
        style={{
          '--timeout-row-height': '32px',
        } as React.CSSProperties}
        className={`relative flex h-[31px] w-[522px] shrink-0 items-center rounded-none border-0 bg-transparent shadow-none ${
          isLeft ? 'flex-row pl-[43px] pr-[14px]' : 'flex-row-reverse pr-[43px] pl-[14px]'
        }`}
      >
        {/* Player Name (Stratum 2 Regular 19px, 126px warp width boundary, 48px from outer edge) */}
        <SquareWarpText
          text={player.alias}
          align={isLeft ? 'left' : 'right'}
          availableWidthPx={126}
          sidePaddingPx={0}
          containerClassName="h-full w-[126px] shrink-0 overflow-visible"
        style={{
          fontSize: 'calc(19px * var(--stagex-hud-scale-stratum, 1))',
          lineHeight: 1.15,
          margin: 0,
          padding: 0,
          overflow: 'visible',
          textBoxTrim: 'none',
        }}
        className="font-stratum font-normal tracking-[0.01em] text-[#FFFFFF]"
        innerClassName="block leading-[1.15] overflow-visible"
      />

      {/* Aligned Loadout Columns (No Kevlar / Kit): [Utility (6px gap)] -12px- [Pistol (20px H)] -11px- [Primary (76x20)] */}
      <div
        className={`flex min-w-0 flex-1 items-center overflow-hidden ${
          isLeft ? 'flex-row justify-end' : 'flex-row-reverse justify-end'
        }`}
      >
        <div
          className={`flex min-w-0 flex-1 items-center gap-[6px] ${
            isLeft
              ? 'mr-[12px] flex-row justify-end'
              : 'ml-[12px] flex-row-reverse justify-end'
          }`}
        >
          {carriesIncendiary && (
            <UploadedWeaponIcon
              weaponKey="incgrenade"
              isActive
              style={{
                height: '17px',
                width: 'auto',
                maxWidth: 'none',
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
              }}
            />
          )}
          {carriesMolotov && (
            <UploadedWeaponIcon
              weaponKey="molotov"
              isActive
              style={{
                height: '17px',
                width: 'auto',
                maxWidth: 'none',
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
              }}
            />
          )}
          {carriesSmoke && (
            <UploadedWeaponIcon
              weaponKey="smoke"
              isActive
              style={{
                height: '17px',
                width: 'auto',
                maxWidth: 'none',
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
              }}
            />
          )}
          {flashCount >= 1 && (
            <UploadedWeaponIcon
              weaponKey="flash"
              isActive
              style={{
                height: '17px',
                width: 'auto',
                maxWidth: 'none',
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
              }}
            />
          )}
          {flashCount >= 2 && (
            <UploadedWeaponIcon
              weaponKey="flash"
              isActive
              style={{
                height: '17px',
                width: 'auto',
                maxWidth: 'none',
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
              }}
            />
          )}
          {carriesHe && (
            <UploadedWeaponIcon
              weaponKey="he"
              isActive
              style={{
                height: '17px',
                width: 'auto',
                maxWidth: 'none',
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
              }}
            />
          )}
          {carriesDecoy && (
            <UploadedWeaponIcon
              weaponKey="decoy"
              isActive
              style={{
                height: '17px',
                width: 'auto',
                maxWidth: 'none',
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
              }}
            />
          )}
        </div>

        {/* Pistol Slot (20px height, 11px margin to Primary 76x20 slot) */}
        <div
          className={`flex h-[20px] w-[34px] shrink-0 items-center overflow-hidden ${
            isLeft ? 'mr-[11px] justify-end' : 'ml-[11px] justify-start'
          }`}
        >
          {row2Pistol && (
            <UploadedWeaponIcon
              weaponKey={row2Pistol}
              isActive
              flipHorizontal={!isLeft}
              style={{
                maxWidth: '34px',
                maxHeight: '20px',
                height: '20px',
                width: 'auto',
                objectFit: 'contain',
              }}
            />
          )}
        </div>

        {/* Primary Weapon Slot (Exact 76x20 boundary) */}
        <div className="flex h-[20px] w-[76px] shrink-0 items-center justify-center overflow-hidden">
          {row1Weapon && (
            <UploadedWeaponIcon
              weaponKey={row1Weapon}
              isActive
              flipHorizontal={!isLeft}
              style={{
                maxWidth: '76px',
                maxHeight: '20px',
                width: 'auto',
                height: 'auto',
                objectFit: 'contain',
              }}
            />
          )}
        </div>
      </div>

      {/* Player Cash ($[Money] in Stratum 2 Regular 19px) */}
      <span
        data-testid={`timeout-roster-money-${player.steamId64}`}
        style={{
          color: '#FFFFFF',
          fontSize: 'calc(19px * var(--stagex-hud-scale-stratum, 1))',
          lineHeight: 1,
          marginTop: 0,
          marginBottom: 0,
          padding: 0,
          textBoxTrim: 'trim-both',
          textBoxEdge: 'cap alphabetic',
        }}
        className={`flex h-full min-w-[70px] shrink-0 items-center font-stratum font-normal tracking-[0.01em] tabular-nums whitespace-nowrap ${
          isLeft ? 'ml-[12px] justify-end text-right' : 'mr-[12px] justify-start text-left'
        }`}
      >
        <span className="optical-stratum">{formatMoneyUsd(player.money)}</span>
      </span>
      </div>
      {rowIndex < 4 && (
        <div
          data-testid={`timeout-roster-divider-${player.steamId64}`}
          style={{ background: dividerGradient }}
          className="h-[3px] w-[522px] shrink-0 rounded-none border-0 shadow-none"
        />
      )}
    </>
  );
});

export function TimeoutOverlay() {
  const { hud } = useHudTranslation();
  const {
    live,
    branding,
    normalizedHud,
    hydratedTeamA,
    hydratedTeamB,
    timeoutState,
  } = useStageX();
  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);

  const [sponsorLogoFailed, setSponsorLogoFailed] = useState(false);
  const [keyArtFailed, setKeyArtFailed] = useState(false);

  const gsiSide: TimeoutCallingSide | null = resolveGsiTimeoutSide(
    live.round.phaseCountdownType,
    live.round.phase,
  );
  const resolvedCallingSide: TimeoutCallingSide | null = timeoutState.isActive
    ? timeoutState.callingSide
    : gsiSide;
  const isActive =
    (timeoutState.isActive || gsiSide !== null) &&
    resolvedCallingSide !== 'PAUSED' &&
    resolvedCallingSide !== 'ADMIN_PAUSE';

  const liveActiveState = useMemo<TacticalTimeoutState>(() => {
    const liveCtRemaining =
      typeof live.map.ctTimeoutsRemaining === 'number' &&
      Number.isFinite(live.map.ctTimeoutsRemaining)
        ? Math.max(0, Math.round(live.map.ctTimeoutsRemaining))
        : timeoutState.ctTimeoutsRemaining;
    const liveTTimeoutsRemaining =
      typeof live.map.tTimeoutsRemaining === 'number' &&
      Number.isFinite(live.map.tTimeoutsRemaining)
        ? Math.max(0, Math.round(live.map.tTimeoutsRemaining))
        : timeoutState.tTimeoutsRemaining;
    const calibratedMax = Math.max(
      1,
      Math.min(
        TACTICAL_TIMEOUT_UPPER_LIMIT,
        Math.max(
          timeoutState.maxTimeouts || TACTICAL_TIMEOUT_MAX_COUNT,
          liveCtRemaining,
          liveTTimeoutsRemaining,
        ),
      ),
    );
    if (timeoutState.isActive) {
      if (timeoutState.source === 'GSI') {
        return {
          ...timeoutState,
          ctTimeoutsRemaining: liveCtRemaining,
          tTimeoutsRemaining: liveTTimeoutsRemaining,
          maxTimeouts: calibratedMax,
        };
      }
      return timeoutState;
    }
    if (!gsiSide) return timeoutState;
    const ctTeam = hydratedTeamA.side === 'CT' ? hydratedTeamA : hydratedTeamB;
    const tTeam = hydratedTeamA.side === 'T' ? hydratedTeamA : hydratedTeamB;
    const endsIn = live.round.phaseEndsInSec > 0 ? live.round.phaseEndsInSec : 30;
    const now = Date.now();
    const isPauseNoTimer = gsiSide === 'PAUSED' || gsiSide === 'ADMIN_PAUSE';
    return {
      ...timeoutState,
      isActive: true,
      callingSide: gsiSide,
      callingTeamName:
        gsiSide === 'ADMIN_PAUSE'
          ? 'ADMIN PAUSE'
          : gsiSide === 'PAUSED'
          ? 'TECHNICAL PAUSE'
          : gsiSide === 'CT'
          ? resolveTeamFullName(ctTeam.meta)
          : resolveTeamFullName(tTeam.meta),
      durationSec: isPauseNoTimer ? 0 : Math.max(30, Math.ceil(endsIn)),
      startedAtMs: now,
      endsAtMs: isPauseNoTimer ? null : now + endsIn * 1000,
      ctTimeoutsRemaining: liveCtRemaining,
      tTimeoutsRemaining: liveTTimeoutsRemaining,
      maxTimeouts: calibratedMax,
      source: 'GSI',
    };
  }, [
    timeoutState,
    gsiSide,
    hydratedTeamA,
    hydratedTeamB,
    live.round.phaseEndsInSec,
    live.map.ctTimeoutsRemaining,
    live.map.tTimeoutsRemaining,
  ]);

  // Preserve last active snapshot during reverse exit retraction
  const snapshotRef = useRef<TacticalTimeoutState>(liveActiveState);
  if (isActive) {
    snapshotRef.current = liveActiveState;
  }
  const activeState = isActive ? liveActiveState : snapshotRef.current;

  // Layered enter / reverse-exit mounting lifecycle
  const [shouldRender, setShouldRender] = useState<boolean>(isActive);
  const [entered, setEntered] = useState<boolean>(false);
  const cancelUnmountRef = useRef<(() => void) | null>(null);
  const cancelRevealRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (cancelUnmountRef.current) {
      cancelUnmountRef.current();
      cancelUnmountRef.current = null;
    }
    if (cancelRevealRef.current) {
      cancelRevealRef.current();
      cancelRevealRef.current = null;
    }

    if (isActive) {
      setShouldRender(true);
      cancelRevealRef.current = triggerUnthrottledReveal(() => {
        setEntered(true);
      });
    } else {
      setEntered(false);
      cancelUnmountRef.current = scheduleUnthrottledTimeout(() => {
        cancelUnmountRef.current = null;
        setShouldRender(false);
      }, TIMEOUT_UNMOUNT_GRACE_MS);
    }

    return () => {
      if (cancelUnmountRef.current) {
        cancelUnmountRef.current();
        cancelUnmountRef.current = null;
      }
      if (cancelRevealRef.current) {
        cancelRevealRef.current();
        cancelRevealRef.current = null;
      }
    };
  }, [isActive]);

  const activeSponsor = useMemo<SponsorLogoItem | null>(() => {
    const list = Array.isArray(branding.sponsorLogos)
      ? branding.sponsorLogos.filter((s) => s.logoUrl)
      : [];
    if (list.length > 0) return list[0];
    if (branding.sponsorLogoUrl) {
      return {
        id: 'legacy-sponsor',
        name: branding.sponsorName || '',
        logoUrl: branding.sponsorLogoUrl,
      };
    }
    return null;
  }, [branding.sponsorLogos, branding.sponsorLogoUrl, branding.sponsorName]);

  useEffect(() => {
    setSponsorLogoFailed(false);
  }, [activeSponsor?.logoUrl]);

  useEffect(() => {
    setKeyArtFailed(false);
  }, [branding.keyArtUrl]);

  const leftTeam = normalizedHud.teamA;
  const rightTeam = normalizedHud.teamB;

  const dualEconomy = useMemo(
    () =>
      computeDualTeamTimeoutEconomy({
        teamAPlayers: leftTeam.players,
        teamBPlayers: rightTeam.players,
        teamASide: leftTeam.side,
        ctConsecutiveRoundLosses: live.map.ctConsecutiveRoundLosses,
        tConsecutiveRoundLosses: live.map.tConsecutiveRoundLosses,
      }),
    [
      leftTeam.players,
      rightTeam.players,
      leftTeam.side,
      live.map.ctConsecutiveRoundLosses,
      live.map.tConsecutiveRoundLosses,
    ],
  );

  if (!shouldRender) {
    return null;
  }

  const teamAAccent =
    leftTeam.side === 'CT' ? hudTheme.ctAccentColor : hudTheme.tAccentColor;
  const teamBAccent =
    rightTeam.side === 'CT' ? hudTheme.ctAccentColor : hudTheme.tAccentColor;

  const callingSide = activeState.callingSide;
  const panelSurface94 = hexWithOpacityPct(
    hudTheme.panelSurfaceColor,
    hudTheme.overlaysBgOpacity,
    1,
  );

  const layerDurationMs = entered
    ? TIMEOUT_LAYER_ENTER_DURATION_MS
    : TIMEOUT_LAYER_EXIT_DURATION_MS;

  const canShowSponsorLogo = Boolean(activeSponsor?.logoUrl) && !sponsorLogoFailed;
  const canShowKeyArt = Boolean(branding.keyArtUrl) && !keyArtFailed;
  const fallbackSponsorText = (
    activeSponsor?.name ||
    branding.sponsorName ||
    branding.tournamentTitle ||
    ''
  ).trim();

  return (
    <HudComponentAnchor anchor="bottom-center" zIndex={40}>
    <div
      data-testid="hud-tactical-timeout-overlay"
      data-visible={String(isActive)}
      data-entered={String(entered)}
      data-calling-side={callingSide ?? ''}
      className="pointer-events-none absolute bottom-[18px] left-1/2 z-40 w-[1838px] -translate-x-1/2 select-none"
    >
      {/* TODO: Insert Mockplus SVG/CSS layout here */}
      {/* LAYER 1: FULL-WIDTH BOTTOM ECONOMY & ROSTER DOCK (1838px = 5 | 522 | 784 | 522 | 5, + 2px #F4F337 bottom line) */}
      <div
        data-testid="timeout-bottom-dock"
        style={{
          transform: entered ? 'translate3d(0px, 0%, 0)' : 'translate3d(0px, 100%, 0)',
          opacity: entered ? 1 : 0,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${layerDurationMs}ms`,
          transitionTimingFunction: TIMEOUT_SMOOTH_EASE,
          transitionDelay: `${
            entered ? TIMEOUT_DOCK_ENTER_DELAY_MS : TIMEOUT_DOCK_EXIT_DELAY_MS
          }ms`,
        }}
        className="relative flex h-[170px] w-[1838px] items-end overflow-hidden rounded-[5px] border-0 bg-transparent shadow-none"
      >
        {/* LEFT OUTER BORDER (5x167px, bottom edge flush with bottom player slot bottom edge) */}
        <div
          data-testid="timeout-outer-border-left"
          style={{ background: resolveThemedSideVerticalGradient(leftTeam.side, hudTheme) }}
          className="mb-[2px] h-[167px] w-[5px] shrink-0 rounded-none border-0 shadow-none"
        />

        {/* LEFT COLUMN (522x167px): Left Team 5-Player Roster with 3px Horizontal Dividers */}
        <div
          data-testid="timeout-roster-left"
          style={{ backgroundColor: panelSurface94 }}
          className="mb-[2px] flex h-[167px] w-[522px] shrink-0 flex-col rounded-none border-0"
        >
          {leftTeam.players.slice(0, 5).map((player, idx) => (
            <TimeoutRosterRow
              key={player.steamId64}
              player={player}
              side={leftTeam.side}
              align="left"
              rowIndex={idx}
              hudTheme={hudTheme}
            />
          ))}
        </div>

        {/* CENTER COLUMN (784x168px): Dual-Team Equipment Value, White Sponsor Logo, Loss Bonus */}
        <div
          data-testid="timeout-dual-economy-card"
          style={{ backgroundColor: panelSurface94 }}
          className="mb-[2px] grid h-[168px] w-[784px] shrink-0 grid-cols-[1fr_240px_1fr] items-center rounded-none border-0 px-10 shadow-none"
        >
          {/* Left Team Economy Summary */}
          <div className="flex flex-col items-center justify-center text-center">
            <span
              style={{ color: teamAAccent }}
              className="font-legend text-[18px] font-normal leading-none tracking-[0.02em]"
            >
              <span className="optical-legend">{hud.timeout.equipmentValue}</span>
            </span>
            <span
              data-testid="timeout-econ-team-a-equip"
              className="mt-[4px] font-legend text-[32px] font-bold leading-none tracking-[0.02em] text-[#FFFFFF] tabular-nums whitespace-nowrap"
            >
              <span className="optical-legend">{formatMoneyUsd(dualEconomy.teamA.equipmentValue)}</span>
            </span>

            <span
              style={{ color: teamAAccent }}
              className="mt-3.5 font-legend text-[18px] font-normal leading-none tracking-[0.02em]"
            >
              <span className="optical-legend">{hud.timeout.lossBonus}</span>
            </span>
            <span
              data-testid="timeout-econ-team-a-loss-bonus"
              className="mt-[4px] font-legend text-[32px] font-bold leading-none tracking-[0.02em] text-[#FFFFFF] tabular-nums whitespace-nowrap"
            >
              <span className="optical-legend">{formatMoneyUsd(dualEconomy.teamA.lossBonus)}</span>
            </span>
          </div>

          {/* Center Tournament Logo (prioritized) -> Sponsor / Title fallback */}
          <div
            data-testid="timeout-center-sponsor-slot"
            className="flex h-full items-center justify-center px-3"
          >
            {canShowKeyArt ? (
              <img
                data-testid="timeout-center-tournament-logo"
                src={branding.keyArtUrl}
                alt={branding.tournamentTitle || 'Tournament Logo'}
                referrerPolicy="no-referrer"
                onError={() => setKeyArtFailed(true)}
                style={
                  getLogoColorFilter(branding.tournamentLogoColorMode)
                    ? { filter: getLogoColorFilter(branding.tournamentLogoColorMode) }
                    : undefined
                }
                className="max-h-[96px] max-w-[208px] object-contain"
              />
            ) : canShowSponsorLogo && activeSponsor ? (
              <img
                src={activeSponsor.logoUrl}
                alt={activeSponsor.name || 'Sponsor'}
                referrerPolicy="no-referrer"
                onError={() => setSponsorLogoFailed(true)}
                style={
                  getLogoColorFilter(branding.sponsorLogoColorMode)
                    ? { filter: getLogoColorFilter(branding.sponsorLogoColorMode) }
                    : undefined
                }
                className="max-h-[64px] max-w-[200px] object-contain"
              />
            ) : fallbackSponsorText ? (
              <SquareWarpText
                text={fallbackSponsorText}
                align="center"
                availableWidthPx={216}
                sidePaddingPx={17.5}
                containerClassName="w-full"
                className="font-legend text-[26px] font-bold uppercase leading-none tracking-[0.1em] text-[#FFFFFF]"
                innerClassName="optical-legend"
              />
            ) : null}
          </div>

          {/* Right Team Economy Summary */}
          <div className="flex flex-col items-center justify-center text-center">
            <span
              style={{ color: teamBAccent }}
              className="font-legend text-[18px] font-normal leading-none tracking-[0.02em]"
            >
              <span className="optical-legend">{hud.timeout.equipmentValue}</span>
            </span>
            <span
              data-testid="timeout-econ-team-b-equip"
              className="mt-[4px] font-legend text-[32px] font-bold leading-none tracking-[0.02em] text-[#FFFFFF] tabular-nums whitespace-nowrap"
            >
              <span className="optical-legend">{formatMoneyUsd(dualEconomy.teamB.equipmentValue)}</span>
            </span>

            <span
              style={{ color: teamBAccent }}
              className="mt-3.5 font-legend text-[18px] font-normal leading-none tracking-[0.02em]"
            >
              <span className="optical-legend">{hud.timeout.lossBonus}</span>
            </span>
            <span
              data-testid="timeout-econ-team-b-loss-bonus"
              className="mt-[4px] font-legend text-[32px] font-bold leading-none tracking-[0.02em] text-[#FFFFFF] tabular-nums whitespace-nowrap"
            >
              <span className="optical-legend">{formatMoneyUsd(dualEconomy.teamB.lossBonus)}</span>
            </span>
          </div>
        </div>

        {/* RIGHT COLUMN (522x167px): Right Team 5-Player Mirrored Roster with 3px Horizontal Dividers */}
        <div
          data-testid="timeout-roster-right"
          style={{ backgroundColor: panelSurface94 }}
          className="mb-[2px] flex h-[167px] w-[522px] shrink-0 flex-col rounded-none border-0"
        >
          {rightTeam.players.slice(0, 5).map((player, idx) => (
            <TimeoutRosterRow
              key={player.steamId64}
              player={player}
              side={rightTeam.side}
              align="right"
              rowIndex={idx}
              hudTheme={hudTheme}
            />
          ))}
        </div>

        {/* RIGHT OUTER BORDER (5x167px, bottom edge flush with bottom player slot bottom edge) */}
        <div
          data-testid="timeout-outer-border-right"
          style={{ background: resolveThemedSideVerticalGradient(rightTeam.side, hudTheme) }}
          className="mb-[2px] h-[167px] w-[5px] shrink-0 rounded-none border-0 shadow-none"
        />

        {/* Bottom 2px Accent Line Spanning Roster Rows (522px) + Sponsor/Econ Bar (784px) + Roster Rows (522px) = 1828px */}
        <div
          data-testid="timeout-bottom-yellow-line"
          style={{ backgroundColor: hudTheme.mapScoreAccentColor }}
          className="pointer-events-none absolute bottom-0 left-[5px] h-[2px] w-[1828px]"
        />
      </div>
    </div>
    </HudComponentAnchor>
  );
}
