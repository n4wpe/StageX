import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useHudTranslation } from '../../context/LanguageContext';
import { HudComponentAnchor } from './HudComponentAnchor';
import type {
  FocusedPlaceholderFallbackMode,
  HudThemeConfig,
  LogoColorMode,
  PlayerAvatarFallbackMode,
  TeamMetadata,
  TeamSide,
} from '../../types/stagex';
import type { NormalizedPlayer } from '../../utils/gsiDataHandler';
import {
  resolvePlayerUtilityLoadout,
  resolvePlayerZeusState,
  resolveSidebarGrenadeActiveState,
  resolveSidebarWeaponSlots,
  resolveTeamUtilityHeaderTotals,
} from '../../utils/sidebarWeapons';
import {
  computeTimeoutHudTransition,
  useTimeoutHudChoreography,
} from '../../utils/timeoutHudChoreography';
import {
  computePlayerCardRowEntryTransition,
  matchesHudComponentTrigger,
} from '../../utils/hudComponentTriggers';
import {
  HUD_CUBIC_EASE,
  HUD_CUBIC_IN,
  HUD_CUBIC_OUT,
} from '../../utils/hudEasingPresets';
import {
  DeathsEliminationIcon,
  HudSvgMaskIcon,
  InRoundKillCrosshairRing,
  KillsReticleIcon,
} from '../shared/KdaBroadcastIcons';
import { UploadedWeaponIcon } from '../shared/UploadedWeaponIcon';
import { SquareWarpText } from '../shared/SquareWarpText';
import { ChromaKeyVideoCanvas } from '../shared/ChromaKeyVideoCanvas';
import { PlayerAvatar, TeamLogoAccentPlaceholder } from '../shared/PlayerAvatar';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../utils/logoColorMode';
import {
  resolveSidebarStatusVfx,
  SIDEBAR_VFX_ENTER_MS,
  SIDEBAR_VFX_EXIT_MS,
  type SidebarStatusVfxSpec,
} from '../../utils/sidebarStatusVfx';
import {
  hexWithOpacityPct,
  resolveHudTheme,
  resolveThemedSideVerticalGradient,
} from '../../utils/hudTheme';
import { computeProjectedBombDamage } from '../../utils/bombDamageCalc';
import {
  CLUTCH_1V1_ANIM_MS,
  CLUTCH_1V1_CAM_HEIGHT_PX,
  CLUTCH_1V1_CAM_WIDTH_PX,
  CLUTCH_1V1_EASING,
  computeClutch1v1CardOffsets,
} from '../../utils/clutchLayoutLogic';
import { buildDemoHudRoster, DEMO_PLANTED_BOMB_POSITION } from '../../utils/demoHudPlayers';
import { clampHostTimescale, formatMoneyUsd } from '../../utils/stagexLogic';
import {
  normalizeVdoNinjaEmbedUrl,
  parseVdoNinjaInput,
  parseVdoNinjaMessageEvent,
} from '../../utils/vdoNinja';
import { useHudDemoPreview, useHudEmbedded } from './HudModeContext';
import {
  scheduleUnthrottledTimeout,
  triggerUnthrottledReveal,
} from '../../utils/unthrottledTicker';

// TODO: Insert Mockplus SVG/CSS layout here - Compact Two-Row Side Player Bars with Calps Sans/Legend Typography and Freezetime Team Utility Headers

export const SIDEBAR_CARD_BODY_WIDTH_PX = 289;
export const SIDEBAR_DEAD_BODY_WIDTH_PX = 220;
export const SIDEBAR_ROW_HEIGHT_PX = 86.5;
const SIDEBAR_REPLAY_ROW_HEIGHT_PX = 58.5;
export const SIDEBAR_AVATAR_ASPECT_W = 1090;
export const SIDEBAR_AVATAR_ASPECT_H = 994;
export const computeSidebarAvatarWidthPx = (heightPx: number): number =>
  Number(((heightPx * SIDEBAR_AVATAR_ASPECT_W) / SIDEBAR_AVATAR_ASPECT_H).toFixed(2));
export const SIDEBAR_AVATAR_WIDTH_PX = computeSidebarAvatarWidthPx(SIDEBAR_ROW_HEIGHT_PX);
export const SIDEBAR_WIDTH_PX = Number(
  (SIDEBAR_CARD_BODY_WIDTH_PX + SIDEBAR_AVATAR_WIDTH_PX).toFixed(2),
);
export const SIDEBAR_ROW_GAP_PX = 5;
const UTILITY_HEADER_HEIGHT_PX = 70;

function resolveTeamUtilityTier(
  totalUtilityCount: number,
  labels: { no: string; low: string; good: string; great: string; noun: string },
): {
  adjective: string;
  noun: string;
  color: string;
} {
  if (totalUtilityCount <= 0) {
    return { adjective: labels.no, noun: labels.noun, color: '#94A3B8' };
  }
  if (totalUtilityCount <= 6) {
    return { adjective: labels.low, noun: labels.noun, color: '#FFB800' };
  }
  if (totalUtilityCount <= 12) {
    return { adjective: labels.good, noun: labels.noun, color: '#00D2FF' };
  }
  return { adjective: labels.great, noun: labels.noun, color: '#34D399' };
}

interface TeamUtilityHeaderProps {
  players: NormalizedPlayer[];
  side: TeamSide;
  align: 'left' | 'right';
  visible: boolean;
  hudTheme: HudThemeConfig;
  widthPx?: number;
}

const TeamUtilityHeader: React.FC<TeamUtilityHeaderProps> = ({
  players,
  side,
  align,
  visible,
  hudTheme,
  widthPx = SIDEBAR_WIDTH_PX,
}) => {
  const { hud } = useHudTranslation();
  const sideGradient = resolveThemedSideVerticalGradient(side, hudTheme);

  const totals = useMemo(
    () => resolveTeamUtilityHeaderTotals(players, side),
    [players, side],
  );

  const tier = resolveTeamUtilityTier(totals.totalCount, hud.utility);

  return (
    <div
      data-testid={`hud-team-utility-${side.toLowerCase()}`}
      data-align={align}
      style={{
        width: `${widthPx}px`,
        height: `${UTILITY_HEADER_HEIGHT_PX}px`,
        backgroundColor: hexWithOpacityPct(
          hudTheme.panelSurfaceColor,
          hudTheme.sidebarsBgOpacity,
          1,
        ),
        opacity: visible ? 1 : 0,
        transform: visible ? 'translate3d(0, 0px, 0)' : 'translate3d(0, 12px, 0)',
        transitionProperty: 'opacity, transform',
        transitionDuration: '480ms',
        transitionTimingFunction: visible ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
      }}
      className="pointer-events-none relative flex flex-col overflow-hidden rounded-[5px] border-0 shadow-none select-none"
    >
      <div style={{ background: sideGradient }} className="h-[3px] w-full shrink-0" />
      <div className="flex flex-1 items-center justify-between gap-2 px-3.5">
        {/* Left: Two-Line Utility Status ("Great Utility", "Good Utility", "Low Utility", "No Utility") */}
        <div
          data-testid={`hud-team-utility-status-${side.toLowerCase()}`}
          className="flex min-w-0 max-w-[145px] flex-col items-start justify-center gap-[5px]"
        >
          <SquareWarpText
            text={tier.adjective}
            align="left"
            availableWidthPx={145}
            sidePaddingPx={0}
            containerClassName="w-full"
            style={{ color: tier.color }}
            className="font-calps text-[19px] font-bold leading-none tracking-[0.02em]"
            innerClassName="optical-calps"
          />
          <SquareWarpText
            text={tier.noun}
            align="left"
            availableWidthPx={145}
            sidePaddingPx={0}
            containerClassName="w-full"
            className="font-calps text-[16px] font-normal leading-none tracking-[0.02em] text-[#F4F6FA]/85"
            innerClassName="optical-calps"
          />
        </div>

        {/* Right: Side-Native Grenade Columns (Smoke, T-Molotov / CT-Incendiary combined, Flash, HE) */}
        <div className={`flex items-center ${totals.columns.length > 4 ? 'gap-2' : 'gap-3'}`}>
          {totals.columns.map((item) => (
            <div
              key={item.key}
              data-utility-key={item.key}
              className={`flex min-w-[24px] w-auto flex-col items-center justify-center gap-[4px] ${
                item.count > 0 ? 'opacity-100' : 'opacity-35'
              }`}
            >
              <UploadedWeaponIcon
                weaponKey={item.key}
                isActive
                style={{
                  height: '27px',
                  width: 'auto',
                  maxWidth: 'none',
                  objectFit: 'contain',
                  display: 'block',
                }}
              />
              <span className="font-legend text-[15px] font-normal leading-none text-[#F4F6FA] tabular-nums">
                <span className="optical-legend">X{item.count}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export interface SidePlayerBarProps {
  player: NormalizedPlayer;
  side: TeamSide;
  align: 'left' | 'right';
  hotkey: string;
  isFocused: boolean;
  isFreezetime: boolean;
  isCardConcealed: boolean;
  skipEntranceTransition: boolean;
  rowIndex: number;
  eliminationDurationMs?: number;
  replayMinimalMode?: boolean;
  bombSurvivalStatus?: 'none' | 'survive' | 'die';
  bombShockwaveNonce?: number;
  bombShockwaveDelayMs?: number;
  hostTimescale?: number;
  hudTheme: HudThemeConfig;
  teamMeta?: TeamMetadata | null;
  avatarFallbackMode?: PlayerAvatarFallbackMode;
  mapsPanelLogoMode?: LogoColorMode;
  hideAvatar?: boolean;
  isChinaVersion?: boolean;
  onFocus: () => void;
}

const DEFAULT_ELIMINATION_DURATION_MS = 480;
const HP_GHOST_HOLD_MS = 1000;
const HP_GHOST_TRANSITION = `transform 320ms ${HUD_CUBIC_OUT} ${HP_GHOST_HOLD_MS}ms`;

const ZERO_METRIC_TRIM_STYLE: React.CSSProperties = {
  lineHeight: 1,
  padding: 0,
  margin: 0,
  textBoxTrim: 'trim-both',
  textBoxEdge: 'cap alphabetic',
};

/**
 * Circular pure white crosshair reticle (StageX custom inline SVG)
 * enclosing the bold round-kill count (1..5) mathematically dead-middle inside the ring,
 * anchored on the bottom economy row (Row 3) inner edge on both living and dead player cards.
 */
const RoundKillsCrosshairBadge: React.FC<{ count: number; steamId64: string }> = ({
  count,
  steamId64,
}) => (
  <span
    data-testid={`player-round-kills-badge-${steamId64}`}
    data-round-kills={count}
    aria-label={`${count} kills this round`}
    style={{
      width: '22px',
      height: '22px',
      boxShadow: 'none',
    }}
    className="relative inline-flex shrink-0 items-center justify-center select-none"
  >
    <InRoundKillCrosshairRing
      color="#FFFFFF"
      sizePx={22}
      className="pointer-events-none absolute inset-0"
    />
    <span
      data-testid={`player-round-kills-count-${steamId64}`}
      style={{
        ...ZERO_METRIC_TRIM_STYLE,
        display: 'block',
        fontSize: 'calc(8px / var(--calps-cap-ratio, 0.618))',
        fontVariantNumeric: 'tabular-nums',
        textAlign: 'center',
      }}
      className="relative z-10 font-calps font-bold text-[#FFFFFF] tabular-nums"
    >
      {count}
    </span>
  </span>
);

/**
 * Broadcast Blinded icon rendered outside the inner side of a flashed living player card
 * using the user-supplied /blinded.svg asset with zero background box, border, or drop shadow.
 */
const BlindedPlayerAssetIcon = React.memo(function BlindedPlayerAssetIcon() {
  return (
    <img
      src="/blinded.svg"
      alt=""
      aria-hidden="true"
      draggable={false}
      className="block h-full w-full object-contain select-none pointer-events-none"
    />
  );
});

const SidebarStatusVfxChannel: React.FC<{
  steamId64: string;
  activeSpec: SidebarStatusVfxSpec | null;
  isPrimaryActive: boolean;
  playbackRate: number;
}> = React.memo(({ steamId64, activeSpec, isPrimaryActive, playbackRate }) => {
  const [mountedSpec, setMountedSpec] = useState<SidebarStatusVfxSpec | null>(
    () => activeSpec,
  );
  const [isVisible, setIsVisible] = useState(false);
  const latestActiveSpecRef = useRef<SidebarStatusVfxSpec | null>(activeSpec);
  latestActiveSpecRef.current = activeSpec;
  const cancelExitRef = useRef<(() => void) | null>(null);
  const cancelRevealRef = useRef<(() => void) | null>(null);

  const activeKind = activeSpec?.kind ?? null;
  const mountedKind = mountedSpec?.kind ?? null;

  useEffect(() => {
    if (cancelExitRef.current) {
      cancelExitRef.current();
      cancelExitRef.current = null;
    }
    if (cancelRevealRef.current) {
      cancelRevealRef.current();
      cancelRevealRef.current = null;
    }

    if (activeKind && latestActiveSpecRef.current) {
      setMountedSpec(latestActiveSpecRef.current);
      cancelRevealRef.current = triggerUnthrottledReveal(() => {
        setIsVisible(true);
      });
    } else if (mountedKind) {
      setIsVisible(false);
      cancelExitRef.current = scheduleUnthrottledTimeout(() => {
        setMountedSpec(null);
        cancelExitRef.current = null;
      }, SIDEBAR_VFX_EXIT_MS + 40);
    }

    return () => {
      if (cancelExitRef.current) {
        cancelExitRef.current();
        cancelExitRef.current = null;
      }
      if (cancelRevealRef.current) {
        cancelRevealRef.current();
        cancelRevealRef.current = null;
      }
    };
  }, [activeKind, mountedKind]);

  if (!mountedSpec) {
    return null;
  }

  const isEntering = Boolean(activeSpec) && isVisible;
  const isFire = mountedSpec.kind === 'fire';
  const durationMs = isEntering ? SIDEBAR_VFX_ENTER_MS : SIDEBAR_VFX_EXIT_MS;
  const easing = isEntering ? HUD_CUBIC_OUT : HUD_CUBIC_IN;
  const transform = isEntering
    ? 'translate3d(0px, 0px, 0) scale(1)'
    : isFire
      ? activeSpec
        ? 'translate3d(0px, 12px, 0) scale(1.03)'
        : 'translate3d(0px, 8px, 0) scale(0.98)'
      : activeSpec
        ? 'translate3d(0px, 4px, 0) scale(1.08)'
        : 'translate3d(0px, -6px, 0) scale(1.05)';

  return (
    <div
      data-testid={
        isPrimaryActive
          ? `player-status-vfx-${steamId64}`
          : `player-status-vfx-${mountedSpec.kind}-${steamId64}`
      }
      data-vfx-type={mountedSpec.kind}
      data-vfx-opacity={isEntering ? mountedSpec.opacity : 0}
      data-vfx-phase={isEntering ? 'active' : activeSpec ? 'entering' : 'exiting'}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: isEntering ? 2 : 1,
        opacity: isEntering ? mountedSpec.opacity : 0,
        transform,
        transformOrigin: isFire ? '50% 100%' : '50% 50%',
        transitionProperty: 'opacity, transform',
        transitionDuration: `${durationMs}ms, ${durationMs}ms`,
        transitionTimingFunction: `${easing}, ${easing}`,
      }}
      className="pointer-events-none overflow-hidden"
    >
      <ChromaKeyVideoCanvas
        src={mountedSpec.src}
        chromaKey={mountedSpec.chromaKey}
        muted
        autoPlay
        loop
        playsInline
        preload="auto"
        playbackRate={playbackRate}
        width={mountedSpec.width}
        height={mountedSpec.height}
        className="h-full w-full object-cover object-bottom"
        testId={
          isPrimaryActive
            ? `player-status-vfx-video-${steamId64}`
            : `player-status-vfx-video-${mountedSpec.kind}-${steamId64}`
        }
      />
    </div>
  );
});

export const SidePlayerBar = React.memo(function SidePlayerBar({
  player,
  side,
  align,
  hotkey,
  isFocused,
  isFreezetime,
  isCardConcealed,
  skipEntranceTransition,
  rowIndex,
  eliminationDurationMs = DEFAULT_ELIMINATION_DURATION_MS,
  replayMinimalMode = false,
  bombSurvivalStatus = 'none',
  bombShockwaveNonce = 0,
  bombShockwaveDelayMs = 0,
  hostTimescale = 1,
  hudTheme,
  teamMeta,
  avatarFallbackMode = 'SILHOUETTE',
  mapsPanelLogoMode,
  hideAvatar = false,
  isChinaVersion = false,
  onFocus,
}: SidePlayerBarProps) {
  const { hud } = useHudTranslation();
  const isLeft = align === 'left';
  const isCt = side === 'CT';
  const row2StatColor = player.isAlive ? '#FFFFFF' : '#B9B9BB';
  const eliminationCurve = `${eliminationDurationMs}ms ${HUD_CUBIC_EASE}`;
  const transitionBar = `width ${eliminationCurve}, height ${eliminationCurve}`;
  const rowEntryTransition = computePlayerCardRowEntryTransition({
    rowIndex,
    isConcealed: isCardConcealed,
    skipEntranceTransition,
  });

  const prevFlashedRef = useRef<number>(player.flashed ?? 0);
  const currentFlashed = player.isAlive ? player.flashed ?? 0 : 0;
  const isFlashIncreasing = currentFlashed > prevFlashedRef.current;

  useEffect(() => {
    prevFlashedRef.current = currentFlashed;
  }, [currentFlashed]);

  const blindedOpacity = currentFlashed > 0 ? Math.max(0, Math.min(1, currentFlashed / 255)) : 0;

  const { row1Weapon, row1Active, row2Pistol, row2PistolActive } = resolveSidebarWeaponSlots(
    player.weapons,
    player.activeWeapon,
  );
  const zeusState = resolvePlayerZeusState(player.weapons, player.activeWeapon);
  const grenadeActive = resolveSidebarGrenadeActiveState(player.activeWeapon);

  const utilityLoadout = resolvePlayerUtilityLoadout(player.utility, player.weapons);
  const carriesSmoke = utilityLoadout.smokeCount > 0;
  const flashCount = utilityLoadout.flashCount;
  const carriesHe = utilityLoadout.heCount > 0;
  const carriesIncendiary = utilityLoadout.incgrenadeCount > 0;
  const carriesMolotov = utilityLoadout.molotovCount > 0;
  const carriesDecoy = utilityLoadout.decoyCount > 0;

  const hpPercent = player.isAlive ? Math.max(0, Math.min(100, player.hp)) : 0;
  const prevHpPercentRef = useRef<number>(hpPercent);
  const isHpIncreasing = hpPercent > prevHpPercentRef.current;

  useEffect(() => {
    prevHpPercentRef.current = hpPercent;
  }, [hpPercent]);

  const displayAdr = Math.round(player.adr || 0);
  const roundSpent = Math.max(0, Math.round(player.roundSpent || 0));
  const roundKills = Math.max(0, Math.round(player.roundKills ?? 0));
  const showRoundKills = roundKills > 0;
  const hasObjectiveItem = (isCt && player.hasDefuseKit) || (!isCt && player.hasBomb);
  const activeAliasWidthPx = player.isAlive ? 122 : 142;

  const rowHeightPx = replayMinimalMode
    ? SIDEBAR_REPLAY_ROW_HEIGHT_PX
    : SIDEBAR_ROW_HEIGHT_PX;
  const avatarWidthPx = hideAvatar ? 0 : computeSidebarAvatarWidthPx(rowHeightPx);
  const totalAliveWidthPx = Number((SIDEBAR_CARD_BODY_WIDTH_PX + avatarWidthPx).toFixed(2));
  const totalDeadWidthPx = Number((SIDEBAR_DEAD_BODY_WIDTH_PX + avatarWidthPx).toFixed(2));
  const statusVfx = useMemo(
    () =>
      resolveSidebarStatusVfx({
        isAlive: player.isAlive,
        burning: player.burning,
        smoked: player.smoked,
      }),
    [player.isAlive, player.burning, player.smoked],
  );
  const avatarTeamAccentColor = isCt ? hudTheme.ctTopColor : hudTheme.tTopColor;
  const sidebarTeamAccentBg = resolveTeamLogoBgColor(teamMeta, avatarTeamAccentColor);
  const sidebarTeamLogoFilter = getLogoColorFilter(
    teamMeta?.logoColorMode ?? mapsPanelLogoMode,
  );
  const isShowingTeamLogoAvatar =
    !player.avatarUrl && avatarFallbackMode === 'TEAM_LOGO';

  return (
    <button
      type="button"
      onClick={onFocus}
      data-testid={`player-card-${player.steamId64}`}
      data-slot={player.canonicalSlot}
      data-hotkey={hotkey}
      data-spectated={isFocused ? 'true' : 'false'}
      style={{
        width: `${player.isAlive ? totalAliveWidthPx : totalDeadWidthPx}px`,
        height: `${rowHeightPx}px`,
        transition: transitionBar,
      }}
      className={`stagex-player-card-wrapper relative shrink-0 overflow-visible rounded-[5px] text-left select-none ${
        isFocused && player.isAlive ? 'z-20' : 'z-10'
      }`}
    >
      {/* Crisp Focus Outline Frame smoothly transitioning between spectated side player bars */}
      <div
        data-testid={`player-focus-border-${player.steamId64}`}
        style={{
          borderColor: hudTheme.focusBorderColor,
          opacity: isFocused && player.isAlive ? 1 : 0,
          transition: `opacity ${eliminationCurve}`,
        }}
        className="pointer-events-none absolute -inset-[1.5px] z-30 rounded-[5px] border-2 shadow-none"
      />

      {/* Outer Circular Player Slot Badge (26px x 26px, Team Gradient / Bomb Survival Green or Red-Black Flicker + 2px White Outline, Calps Sans) */}
      {!replayMinimalMode && (
        <div
          data-testid={`observer-hotkey-${hotkey}`}
          data-bomb-survival={player.isAlive ? bombSurvivalStatus : 'none'}
          aria-hidden={isCardConcealed}
          style={{
            background: !player.isAlive
              ? '#232B3A'
              : bombSurvivalStatus === 'die'
                ? '#000000'
                : bombSurvivalStatus === 'survive'
                  ? 'linear-gradient(180deg, #22C55E 0%, #16A34A 100%)'
                  : resolveThemedSideVerticalGradient(side, hudTheme),
            color: player.isAlive ? '#FFFFFF' : '#94A3B8',
            borderColor: player.isAlive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.4)',
            opacity: isCardConcealed ? 0 : 1,
            transform: isCardConcealed ? 'translateY(-50%) scale(0.75)' : 'translateY(-50%) scale(1)',
            transitionProperty: 'background, border-color, color, opacity, transform',
            transitionDuration: `${eliminationDurationMs}ms, ${eliminationDurationMs}ms, ${eliminationDurationMs}ms, ${rowEntryTransition.durationMs}ms, ${rowEntryTransition.durationMs}ms`,
            transitionTimingFunction: isCardConcealed ? HUD_CUBIC_IN : HUD_CUBIC_OUT,
            transitionDelay: `0ms, 0ms, 0ms, ${rowEntryTransition.delayMs}ms, ${rowEntryTransition.delayMs}ms`,
            ...(isLeft ? { left: '-13px' } : { right: '-13px' }),
          }}
          className="pointer-events-none absolute top-1/2 z-40 flex h-[26px] w-[26px] items-center justify-center overflow-hidden rounded-full border-2 font-calps text-[16px] font-bold leading-none tabular-nums shadow-none"
        >
          {player.isAlive && bombSurvivalStatus === 'die' && (
            <span
              data-testid={`observer-hotkey-bomb-flicker-${player.steamId64}`}
              aria-hidden="true"
              style={{
                background: 'linear-gradient(180deg, #FF5252 0%, #EF4444 52%, #DC2626 100%)',
              }}
              className="animate-bomb-loss-pulse pointer-events-none absolute inset-0 rounded-full"
            />
          )}
          <span style={ZERO_METRIC_TRIM_STYLE} className="relative z-10">
            {hotkey}
          </span>
        </div>
      )}

      {/* ESL Rio Relocated Blinded Starburst-Eye Icon (53.4% of live player card height, 22.5px outside inner edge, vertically centered) */}
      {player.isAlive && !isCardConcealed && blindedOpacity > 0 && (
        <div
          data-testid={`flash-overlay-${player.steamId64}`}
          data-flashed={currentFlashed}
          aria-label="Player flash-blinded"
          style={{
            position: 'absolute',
            top: '50%',
            transform: 'translateY(-50%)',
            ...(isLeft ? { left: 'calc(100% + 22.5px)' } : { right: 'calc(100% + 22.5px)' }),
            height: '53.4%',
            aspectRatio: '40 / 33',
            background: 'transparent',
            boxShadow: 'none',
            border: 'none',
            opacity: blindedOpacity,
            transition: `opacity ${isFlashIncreasing ? '80ms ease-out' : '120ms linear'}`,
          }}
          className="pointer-events-none z-40 flex items-center justify-center select-none"
        >
          <BlindedPlayerAssetIcon />
        </div>
      )}

      {/* Pure-GPU Masked 3-Row Bar Body (289px x 86.5px alive <-> 220px x 86.5px dead; Alive BG 100% opacity, Dead BG 100% opacity) */}
      <div className="relative h-full w-full overflow-hidden rounded-[5px] border-0 bg-transparent shadow-none">
        <div
          data-testid={`player-card-wipe-body-${player.steamId64}`}
          data-entry-delay-ms={rowEntryTransition.delayMs}
          data-entry-duration-ms={rowEntryTransition.durationMs}
          style={{
            isolation: 'isolate',
            transform: isCardConcealed
              ? isLeft
                ? 'translate3d(-100%, 0, 0)'
                : 'translate3d(100%, 0, 0)'
              : 'translate3d(0px, 0, 0)',
            opacity: isCardConcealed ? 0 : 1,
            transitionProperty: 'transform, opacity',
            transitionDuration: `${rowEntryTransition.durationMs}ms`,
            transitionTimingFunction: isCardConcealed ? HUD_CUBIC_IN : HUD_CUBIC_OUT,
            transitionDelay: `${rowEntryTransition.delayMs}ms`,
          }}
          className={`relative flex h-full w-full overflow-hidden rounded-[5px] border-0 bg-transparent shadow-none ${
            isLeft ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
        {/* Split Dark Surface Layer: Avatar tile stays 100% opacity; Dead card body (excluding avatar) drops to 85% opacity while all text above remains 100% opaque */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 0,
          }}
          className={`pointer-events-none flex h-full w-full ${
            isLeft ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
          {!hideAvatar && (
            <div
              data-testid={`player-avatar-bg-${player.steamId64}`}
              style={{
                width: `${avatarWidthPx}px`,
                height: '100%',
                flexShrink: 0,
                backgroundColor: hudTheme.cardSurfaceColor,
                opacity: hudTheme.sidebarsBgOpacity / 100,
              }}
            />
          )}
          <div
            data-testid={`player-${player.isAlive ? 'alive' : 'dead'}-bg-${player.steamId64}`}
            style={{
              flex: 1,
              height: '100%',
              backgroundColor: hudTheme.cardSurfaceColor,
              opacity: (player.isAlive ? 1 : 0.85) * (hudTheme.sidebarsBgOpacity / 100),
              transition: `opacity ${eliminationCurve}`,
            }}
          />
        </div>

        {/* Alive-Only Chroma-Keyed Fire (Molly/Incen) / Smoke Status VFX directly in front of the dark backdrop (0.6 opacity, smooth GPU entrance & exit) */}
        <SidebarStatusVfxChannel
          steamId64={player.steamId64}
          activeSpec={statusVfx?.kind === 'smoke' ? statusVfx : null}
          isPrimaryActive={statusVfx?.kind === 'smoke'}
          playbackRate={hostTimescale}
        />
        <SidebarStatusVfxChannel
          steamId64={player.steamId64}
          activeSpec={statusVfx?.kind === 'fire' ? statusVfx : null}
          isPrimaryActive={statusVfx?.kind !== 'smoke'}
          playbackRate={hostTimescale}
        />

        {/* Player Avatar Portrait Tile (hidden when Compact No-Avatar sidebar option is selected) */}
        {!hideAvatar && (
        <div
          data-testid={`player-sidebar-avatar-${player.steamId64}`}
          data-aspect="1090x994"
          style={{
            width: `${avatarWidthPx}px`,
            height: `${rowHeightPx}px`,
            aspectRatio: `${SIDEBAR_AVATAR_ASPECT_W} / ${SIDEBAR_AVATAR_ASPECT_H}`,
            zIndex: 10,
            background: 'transparent',
          }}
          className={`relative z-10 shrink-0 overflow-hidden ${
            isLeft ? 'border-r border-white/[0.08]' : 'border-l border-white/[0.08]'
          }`}
        >
          <div
            data-testid={`player-sidebar-avatar-media-${player.steamId64}`}
            style={{
              opacity: 1,
              filter: player.isAlive ? 'none' : 'grayscale(1) brightness(0.35)',
              transition: `filter ${eliminationCurve}`,
            }}
            className="h-full w-full"
          >
            <PlayerAvatar
              avatarUrl={player.avatarUrl}
              alt={player.alias}
              testId={`player-sidebar-avatar-img-${player.steamId64}`}
              className="h-full w-full bg-transparent"
              iconClassName="h-[62%] w-[62%] text-white/25"
              fallbackMode={avatarFallbackMode}
              teamLogoUrl={teamMeta?.logoUrl}
              teamLogoBgColor={sidebarTeamAccentBg}
              teamLogoFilter={sidebarTeamLogoFilter}
              teamShortName={teamMeta?.displayShortName || teamMeta?.shortName}
              logoClassName="h-[62%] w-[62%]"
              tagClassName="text-[18px]"
            />
          </div>
          {!isShowingTeamLogoAvatar && (
            <div
              data-testid={`player-sidebar-avatar-accent-${player.steamId64}`}
              aria-hidden="true"
              style={{
                background: `linear-gradient(180deg, transparent 22%, ${hexWithOpacityPct(avatarTeamAccentColor, 20)} 100%)`,
                opacity: player.isAlive ? 1 : 0,
                transition: `opacity ${eliminationCurve}`,
              }}
              className="pointer-events-none absolute inset-0 z-10"
            />
          )}
          {/* Zeus x27 (Taser) Corner Badge inside player avatar frame */}
          {player.isAlive && zeusState.hasZeus && (
            <div
              data-testid={`player-zeus-badge-${player.steamId64}`}
              data-active={String(zeusState.isZeusActive)}
              aria-label="Carrying Zeus x27"
              style={{
                opacity: zeusState.isZeusActive ? 1 : 0.62,
                transition: `opacity ${eliminationCurve}`,
                ...(isLeft ? { right: '4px' } : { left: '4px' }),
              }}
              className="stagex-overlay-no-drop-shadow pointer-events-none absolute bottom-[4px] z-20 flex h-[15px] w-[19px] items-center justify-center drop-shadow-[0_1px_2px_rgba(0,0,0,0.92)]"
            >
              <UploadedWeaponIcon
                weaponKey="zeusx27"
                isActive={zeusState.isZeusActive}
                flipHorizontal={!isLeft}
                style={{
                  maxWidth: '19px',
                  maxHeight: '15px',
                  width: 'auto',
                  height: 'auto',
                  objectFit: 'contain',
                  display: 'block',
                }}
              />
            </div>
          )}
        </div>
        )}

        {/* UNIFIED SYMMETRICAL 3-ROW PLAYER BAR (289px x 86.5px alive <-> 220px x 86.5px dead)
            Outer-edge-relative coordinates for Row 1 (Player Name), Row 2 (K/D/ADR), and Row 3 ($Money)
            stay 100% locked on a crisp 56px outer spine (18px pad + 30px outer icon column + 8px gap)
            across Alive and Dead states with zero horizontal or vertical shift. */}
        <div
          data-testid={`player-unified-body-${player.steamId64}`}
          style={{ zIndex: 10 }}
          className="relative z-10 flex h-full min-w-0 flex-1 flex-col"
        >
          {/* Dead Player Outer-Column Elimination Zone (65px x 86px, skull or /x.svg for China version, #B9B9BB @ 100% opacity) */}
          <div
            data-testid={`player-dead-skull-${player.steamId64}`}
            data-broadcast-edition={isChinaVersion ? 'CHINA' : 'WORLD'}
            aria-hidden={player.isAlive}
            style={{
              position: 'absolute',
              top: 0,
              ...(isLeft ? { left: 0 } : { right: 0 }),
              width: '65px',
              height: replayMinimalMode ? `${rowHeightPx}px` : '86px',
              opacity: player.isAlive ? 0 : 1,
              transition: `opacity ${eliminationCurve}`,
            }}
            className="pointer-events-none z-20 flex items-center justify-center"
          >
            <HudSvgMaskIcon
              src={isChinaVersion ? '/x.svg' : '/icons/elimination.svg'}
              color="#B9B9BB"
              widthPx={isChinaVersion ? 30 : 36}
              heightPx={isChinaVersion ? 30 : 38}
              opacity={1}
            />
          </div>

          {/* ROW 1 — TOP TEAM-COLORED HP & NAMEPLATE STRIP (30.5px height, container-type: size for exact cqh ratios) */}
          <div
            data-testid={`player-top-strip-${player.steamId64}`}
            style={{
              containerType: 'size',
              overflowX: 'clip',
              overflowY: 'visible',
            }}
            className="sidebar-top-strip-container relative flex h-[30.5px] w-full shrink-0 items-center bg-transparent"
          >
            {/* Lost-HP Damage Bar: GPU scaleX transform (only visible when taking damage, never flashes on respawn/heal/freezetime) */}
            <div
              data-testid={`player-hp-ghost-${player.steamId64}`}
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 0,
                width: '100%',
                transform: `scaleX(${hpPercent / 100})`,
                transformOrigin: isLeft ? 'left center' : 'right center',
                backgroundColor: hudTheme.damageColor,
                opacity: isHpIncreasing || isFreezetime || hpPercent === 0 ? 0 : 1,
                transition:
                  isHpIncreasing || isFreezetime || hpPercent === 0 ? 'none' : HP_GHOST_TRANSITION,
              }}
              className="pointer-events-none z-0"
            />

            {/* Main Live Draining Team-Colored HP Bar (Full 100% Opacity CT / T 180deg Vertical Gradient) */}
            <div
              data-testid={`player-hp-bar-${player.steamId64}`}
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 0,
                width: '100%',
                transform: `scaleX(${hpPercent / 100})`,
                transformOrigin: isLeft ? 'left center' : 'right center',
                background: resolveThemedSideVerticalGradient(side, hudTheme),
                transition:
                  isFreezetime && isHpIncreasing
                    ? 'none'
                    : isHpIncreasing
                      ? `transform 280ms ${HUD_CUBIC_OUT}`
                      : `transform 160ms ${HUD_CUBIC_OUT}`,
              }}
              className="pointer-events-none z-[1]"
            />

            {/* CS2 Bomb Explosion Red Shockwave Bar: wipes IN from inner edge outwards, then wipes OUT outwards */}
            {bombShockwaveNonce > 0 && (
              <div
                data-testid={`player-bomb-shockwave-mask-${player.steamId64}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-[3] overflow-hidden"
              >
                <div
                  key={`bomb-wave-${player.steamId64}-${bombShockwaveNonce}`}
                  data-testid={`player-bomb-shockwave-${player.steamId64}`}
                  data-shockwave-delay-ms={bombShockwaveDelayMs}
                  style={{
                    background: isLeft
                      ? 'linear-gradient(90deg, #FF7A7A 0%, #EF4444 16%, #DC2626 68%, #991B1B 100%)'
                      : 'linear-gradient(270deg, #FF7A7A 0%, #EF4444 16%, #DC2626 68%, #991B1B 100%)',
                    animationDelay: `${bombShockwaveDelayMs}ms`,
                  }}
                  className={`h-full w-full ${
                    isLeft ? 'animate-bomb-shockwave-left' : 'animate-bomb-shockwave-right'
                  }`}
                />
              </div>
            )}

            <div className="relative z-10 flex h-full w-full items-center overflow-visible">
              {/* Outer-Edge HP (fixed 32px column) + Player Name (flush-left on Left Team, flush-right on Right Team across BOTH living and dead cards; unclipped descenders at line-height: 1.15).
                  Clears the 185px primary weapon on living cards and clears the 65x86 dead skull column on dead cards. */}
              <div
                data-testid={`player-name-zone-${player.steamId64}`}
                data-alive={String(player.isAlive)}
                data-align={align}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  width: !player.isAlive ? '100%' : '185px',
                  maxWidth: !player.isAlive ? '100%' : '185px',
                  justifyContent: isLeft ? 'flex-start' : 'flex-end',
                  overflowX: 'clip',
                  overflowY: 'visible',
                  ...(isLeft
                    ? {
                        left: 0,
                        paddingLeft: player.isAlive ? '18px' : '65px',
                        paddingRight: !player.isAlive ? '12px' : '4px',
                      }
                    : {
                        right: 0,
                        paddingRight: player.isAlive ? '18px' : '65px',
                        paddingLeft: !player.isAlive ? '12px' : '4px',
                      }),
                }}
                className="flex shrink-0 flex-row items-center"
              >
                {isLeft && (
                  <span
                    data-testid={`player-hp-value-${player.steamId64}`}
                    aria-hidden={!player.isAlive}
                    style={{
                      ...ZERO_METRIC_TRIM_STYLE,
                      width: player.isAlive ? '32px' : '0px',
                      minWidth: player.isAlive ? '32px' : '0px',
                      marginRight: player.isAlive ? '6px' : '0px',
                      overflow: player.isAlive ? 'visible' : 'hidden',
                      fontSize: 'calc(57.1917808cqh / var(--calps-cap-ratio, 0.618) - 5px)',
                      height: 'auto',
                      fontVariantNumeric: 'tabular-nums',
                      opacity: player.isAlive ? 1 : 0,
                      transition: `opacity ${eliminationCurve}`,
                    }}
                    className="sidebar-hp-cap-ratio flex shrink-0 items-center justify-center font-calps font-medium text-white tabular-nums"
                  >
                    {player.isAlive ? player.hp : 0}
                  </span>
                )}

                <div
                  data-testid={`player-alias-warp-box-${player.steamId64}`}
                  style={{
                    width: `${activeAliasWidthPx}px`,
                    minWidth: `${activeAliasWidthPx}px`,
                    maxWidth: `${activeAliasWidthPx}px`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: isLeft ? 'flex-start' : 'flex-end',
                    transform: 'translateY(2px)',
                    overflow: 'visible',
                  }}
                >
                  <SquareWarpText
                    text={player.alias}
                    align={isLeft ? 'left' : 'right'}
                    availableWidthPx={activeAliasWidthPx}
                    sidePaddingPx={0}
                    testId={`player-alias-${player.steamId64}`}
                    containerClassName="w-full overflow-visible"
                    style={{
                      fontSize: 'calc(57.1917808cqh / var(--calps-cap-ratio, 0.618) - 6px)',
                      lineHeight: 1.15,
                      textAlign: isLeft ? 'left' : 'right',
                      textBoxTrim: 'none',
                      padding: 0,
                      margin: 0,
                    }}
                    className={`font-calps font-normal tracking-[0.01em] transition-colors duration-300 ${
                      player.isAlive ? 'text-white' : 'text-[#B9B9BB]'
                    }`}
                    innerClassName="sidebar-name-cap-ratio"
                  />
                </div>

                {!isLeft && (
                  <span
                    data-testid={`player-hp-value-${player.steamId64}`}
                    aria-hidden={!player.isAlive}
                    style={{
                      ...ZERO_METRIC_TRIM_STYLE,
                      width: player.isAlive ? '32px' : '0px',
                      minWidth: player.isAlive ? '32px' : '0px',
                      marginLeft: player.isAlive ? '6px' : '0px',
                      overflow: player.isAlive ? 'visible' : 'hidden',
                      fontSize: 'calc(57.1917808cqh / var(--calps-cap-ratio, 0.618) - 5px)',
                      height: 'auto',
                      fontVariantNumeric: 'tabular-nums',
                      opacity: player.isAlive ? 1 : 0,
                      transition: `opacity ${eliminationCurve}`,
                    }}
                    className="sidebar-hp-cap-ratio flex shrink-0 items-center justify-center font-calps font-medium text-white tabular-nums"
                  >
                    {player.isAlive ? player.hp : 0}
                  </span>
                )}
              </div>

              {/* Fixed 102×25px Primary Weapon Boundary locked at 185px from row outer edge,
                  aligned toward the player name side:
                  Left Column:  left: 185px (justify-start)
                  Right Column: right: 185px (justify-end) */}
              {row1Weapon && (
                <div
                  data-testid={`player-footer-gun-slot-${player.steamId64}`}
                  aria-hidden={!player.isAlive}
                  style={{
                    opacity: player.isAlive ? 1 : 0,
                    transition: `opacity ${eliminationCurve}`,
                    width: '102px',
                    maxWidth: '102px',
                    height: '25px',
                    maxHeight: '25px',
                    ...(isLeft ? { left: '185px' } : { right: '185px' }),
                  }}
                  className={`pointer-events-none absolute top-1/2 flex -translate-y-1/2 items-center overflow-hidden ${
                    isLeft ? 'justify-start' : 'justify-end'
                  }`}
                >
                  <UploadedWeaponIcon
                    weaponKey={row1Weapon}
                    isActive={row1Active}
                    flipHorizontal={!isLeft}
                    style={{
                      maxWidth: '102px',
                      maxHeight: '25px',
                      width: 'auto',
                      height: 'auto',
                      objectFit: 'contain',
                      display: 'block',
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* BOTTOM DARK STRIP (56px exact across Row 2 & Row 3 in Live; cropped to 28px Row 2 in Replay) */}
          <div
            data-testid={`player-footer-gear-${player.steamId64}`}
            className={`flex w-full shrink-0 flex-col border-0 bg-transparent ${
              replayMinimalMode ? 'h-[28px]' : 'h-[56px]'
            }`}
          >
            {/* ROW 2 (28px exact):
                [30px Objective Icon (Defuse Kit / C4) directly above Kevlar] -> 20x20px Kill Crosshair Ring + 20x20px Kill Numberbox -> 8px margin -> 20x20 Death Skull + 20x20px Death Numberbox -> 15px margin -> ADR */}
            <div
              data-testid={`player-row-stats-utility-${player.steamId64}`}
              className={`relative flex h-[28px] w-full shrink-0 items-center ${
                isLeft
                  ? player.isAlive
                    ? 'flex-row pl-[56px]'
                    : 'flex-row pl-[65px]'
                  : player.isAlive
                    ? 'flex-row-reverse pr-[56px]'
                    : 'flex-row-reverse pr-[65px]'
              }`}
            >
              {/* Outer Column Objective Icon (Defuse Kit / C4 Icon, centered directly above Row 3 Kevlar icon in white, hidden when dead) */}
              {hasObjectiveItem && (
                <div
                  data-testid={`player-badge-${isCt ? 'defuse' : 'c4'}-${player.steamId64}`}
                  aria-hidden={!player.isAlive}
                  style={{
                    opacity: player.isAlive ? 1 : 0,
                    transition: `opacity ${eliminationCurve}`,
                    width: '30px',
                    ...(isLeft ? { left: '18px' } : { right: '18px' }),
                  }}
                  className="pointer-events-none absolute top-1/2 flex h-[20px] -translate-y-1/2 items-center justify-center rounded-[5px]"
                >
                  <UploadedWeaponIcon
                    weaponKey={isCt ? 'defusekit' : 'c4'}
                    isActive
                    tintColor="#FFFFFF"
                    className="h-[18px] w-[18px]"
                  />
                </div>
              )}
              <div
                data-testid={`player-row2-stats-${player.steamId64}`}
                className="flex shrink-0 flex-row items-center tabular-nums"
              >
                {/* Kills Group: 20x20 ring + 20x20 numberbox */}
                <span className="inline-flex items-center">
                  <KillsReticleIcon
                    testId={`player-kills-icon-${player.steamId64}`}
                    color={row2StatColor}
                    sizePx={20}
                    style={{ opacity: 1 }}
                  />
                  <span
                    data-testid={`player-kills-${player.steamId64}`}
                    style={{
                      ...ZERO_METRIC_TRIM_STYLE,
                      fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                      fontWeight: 400,
                      color: row2StatColor,
                      opacity: 1,
                    }}
                    className="inline-flex h-[20px] min-w-[20px] items-center justify-center font-legend legend-cap-15 font-normal tabular-nums"
                  >
                    {player.kills}
                  </span>
                </span>

                {/* Deaths Group (8px margin from Kill Group): death skull + 20x20 numberbox */}
                <span className="ml-[8px] inline-flex items-center">
                  <span className="inline-flex h-[20px] w-[18px] items-center justify-center">
                    <DeathsEliminationIcon
                      testId={`player-deaths-icon-${player.steamId64}`}
                      color={row2StatColor}
                      sizePx={isChinaVersion ? 14 : 16}
                      iconSrc={isChinaVersion ? '/x.svg' : '/icons/elimination.svg'}
                      style={{ opacity: 1 }}
                    />
                  </span>
                  <span
                    data-testid={`player-deaths-${player.steamId64}`}
                    style={{
                      ...ZERO_METRIC_TRIM_STYLE,
                      fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                      fontWeight: 400,
                      color: row2StatColor,
                      opacity: 1,
                    }}
                    className="inline-flex h-[20px] min-w-[20px] items-center justify-center font-legend legend-cap-15 font-normal tabular-nums"
                  >
                    {player.deaths}
                  </span>
                </span>
              </div>

              {/* Compact (No-Avatar) Sidebar Zeus x27 Badge on Row 2 between K/D and Pistol slot so Zeus x27 is never lost */}
              {hideAvatar && player.isAlive && zeusState.hasZeus && (
                <div
                  data-testid={`player-zeus-badge-${player.steamId64}`}
                  data-active={String(zeusState.isZeusActive)}
                  aria-label="Carrying Zeus x27"
                  style={{
                    position: 'absolute',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    opacity: zeusState.isZeusActive ? 1 : 0.62,
                    transition: `opacity ${eliminationCurve}`,
                    ...(isLeft ? { left: '158px' } : { right: '158px' }),
                  }}
                  className="stagex-overlay-no-drop-shadow pointer-events-none z-20 flex h-[15px] w-[19px] items-center justify-center drop-shadow-[0_1px_2px_rgba(0,0,0,0.92)]"
                >
                  <UploadedWeaponIcon
                    weaponKey="zeusx27"
                    isActive={zeusState.isZeusActive}
                    flipHorizontal={!isLeft}
                    style={{
                      maxWidth: '19px',
                      maxHeight: '15px',
                      width: 'auto',
                      height: 'auto',
                      objectFit: 'contain',
                      display: 'block',
                    }}
                  />
                </div>
              )}

              {/* [Fixed Pistol Box (28x18)] + 4px gap + [4 Fixed Utility Boxes (15x18 each)] starting at 185px from outer card edge, fades cleanly on death */}
              <div
                aria-hidden={!player.isAlive}
                style={{
                  opacity: player.isAlive ? 1 : 0,
                  transition: `opacity ${eliminationCurve}`,
                  ...(isLeft ? { left: '185px' } : { right: '185px' }),
                }}
                className={`pointer-events-none absolute top-1/2 flex -translate-y-1/2 items-center gap-[4px] ${
                  isLeft ? 'flex-row justify-start' : 'flex-row-reverse justify-start'
                }`}
              >
                {player.isAlive && (
                  <div
                    data-testid={`player-secondary-pistol-slot-${player.steamId64}`}
                    data-has-pistol={row2Pistol ? 'true' : 'false'}
                    className="flex h-[18px] w-[28px] shrink-0 items-center justify-center overflow-hidden"
                  >
                    {row2Pistol && (
                      <UploadedWeaponIcon
                        weaponKey={row2Pistol}
                        isActive={row2PistolActive}
                        flipHorizontal={!isLeft}
                        style={{
                          maxWidth: '28px',
                          maxHeight: '17px',
                          width: 'auto',
                          height: 'auto',
                          objectFit: 'contain',
                          display: 'block',
                        }}
                      />
                    )}
                  </div>
                )}

                {player.isAlive && (() => {
                  const carriedUtilities: Array<{
                    slotKey: string;
                    weaponKey: 'incgrenade' | 'molotov' | 'smoke' | 'flash' | 'he' | 'decoy';
                    isActive: boolean;
                  }> = [];
                  if (carriesIncendiary) {
                    carriedUtilities.push({
                      slotKey: 'incgrenade',
                      weaponKey: 'incgrenade',
                      isActive: grenadeActive.incgrenadeActive,
                    });
                  }
                  if (carriesMolotov) {
                    carriedUtilities.push({
                      slotKey: 'molotov',
                      weaponKey: 'molotov',
                      isActive: grenadeActive.molotovActive,
                    });
                  }
                  if (carriesSmoke) {
                    carriedUtilities.push({
                      slotKey: 'smoke',
                      weaponKey: 'smoke',
                      isActive: grenadeActive.smokeActive,
                    });
                  }
                  if (flashCount >= 1) {
                    carriedUtilities.push({
                      slotKey: 'flash-1',
                      weaponKey: 'flash',
                      isActive: grenadeActive.flash1Active,
                    });
                  }
                  if (flashCount >= 2) {
                    carriedUtilities.push({
                      slotKey: 'flash-2',
                      weaponKey: 'flash',
                      isActive: grenadeActive.flash2Active,
                    });
                  }
                  if (carriesHe) {
                    carriedUtilities.push({
                      slotKey: 'he',
                      weaponKey: 'he',
                      isActive: grenadeActive.heActive,
                    });
                  }
                  if (carriesDecoy) {
                    carriedUtilities.push({
                      slotKey: 'decoy',
                      weaponKey: 'decoy',
                      isActive: grenadeActive.decoyActive,
                    });
                  }

                  const fixedUtilitySlots = [0, 1, 2, 3].map((slotIdx) => carriedUtilities[slotIdx] ?? null);

                  return (
                    <div
                      data-testid={`player-footer-utility-slot-${player.steamId64}`}
                      className={`flex shrink-0 items-center justify-start gap-[2px] ${
                        isLeft ? 'flex-row' : 'flex-row-reverse'
                      }`}
                    >
                      {fixedUtilitySlots.map((utilItem, slotIdx) => (
                        <div
                          key={utilItem ? utilItem.slotKey : `empty-util-${slotIdx}`}
                          data-testid={`player-utility-box-${player.steamId64}-${slotIdx}`}
                          data-filled={utilItem ? 'true' : 'false'}
                          className="flex h-[18px] w-[15px] shrink-0 items-center justify-center overflow-hidden"
                        >
                          {utilItem && (
                            <UploadedWeaponIcon
                              weaponKey={utilItem.weaponKey}
                              isActive={utilItem.isActive}
                              style={{
                                maxWidth: '14px',
                                maxHeight: '17px',
                                width: 'auto',
                                height: 'auto',
                                objectFit: 'contain',
                                display: 'block',
                              }}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* ROW 3 (28px exact, cropped off in Replay minimal mode):
                Left Team:  [30px Armor/Helmet column] [$Money] [-$RoundSpent] locked at left: 18px (text at 56px)
                Right Team: [-$RoundSpent] [$Money] [30px Armor/Helmet column] locked at right: 18px (text at 56px)
                Armor hides cleanly when dead while $Money stays locked at exact same 56px outer spine */}
            {!replayMinimalMode && (
            <div
              data-testid={`player-row-economy-${player.steamId64}`}
              className={`relative flex h-[28px] w-full shrink-0 items-center border-0 ${
                isLeft
                  ? player.isAlive
                    ? 'flex-row pl-[18px]'
                    : 'flex-row pl-[65px]'
                  : player.isAlive
                    ? 'flex-row-reverse pr-[18px]'
                    : 'flex-row-reverse pr-[65px]'
              }`}
            >
              <div
                className={`flex shrink-0 items-center font-legend legend-cap-15 font-normal tabular-nums ${
                  isLeft ? 'flex-row' : 'flex-row-reverse'
                }`}
              >
                <span
                  aria-hidden={!player.isAlive || player.armor <= 0}
                  data-testid={`player-armor-slot-${player.steamId64}`}
                  data-armor-state={
                    player.armor > 0 ? (player.helmet ? 'helmet' : 'kevlar') : 'none'
                  }
                  style={{
                    width: player.isAlive ? '30px' : '0px',
                    height: '16px',
                    marginRight: player.isAlive && isLeft ? '8px' : '0px',
                    marginLeft: player.isAlive && !isLeft ? '8px' : '0px',
                    overflow: 'hidden',
                    opacity: player.isAlive ? 1 : 0,
                    transition: `opacity ${eliminationCurve}`,
                  }}
                  className="flex shrink-0 items-center justify-center"
                >
                  {player.armor > 0 && (
                    <HudSvgMaskIcon
                      src={player.helmet ? '/icons/kevlar-helmet.svg' : '/icons/kevlar.svg'}
                      color="#FFFFFF"
                      widthPx={14}
                      heightPx={16}
                      opacity={1}
                      testId={`player-armor-icon-${player.steamId64}`}
                      dataAttributes={{
                        'data-armor-icon': player.helmet ? 'helmet' : 'shield',
                      }}
                    />
                  )}
                </span>

                <span
                  data-testid={`player-money-${player.steamId64}`}
                  style={{
                    ...ZERO_METRIC_TRIM_STYLE,
                    color: player.isAlive ? hudTheme.moneyColor : '#B9B9BB',
                    opacity: 1,
                  }}
                  className="font-legend legend-cap-15 font-normal tabular-nums whitespace-nowrap"
                >
                  {formatMoneyUsd(player.money)}
                </span>
              </div>

              {!player.isAlive && !replayMinimalMode && (
                <span
                  data-testid={`player-adr-${player.steamId64}`}
                  style={{
                    ...ZERO_METRIC_TRIM_STYLE,
                    position: 'absolute',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    ...(isLeft
                      ? { left: showRoundKills ? '126px' : '166px' }
                      : { right: showRoundKills ? '126px' : '166px' }),
                    fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                    fontWeight: 400,
                    color: '#B9B9BB',
                    opacity: 1,
                  }}
                  className="pointer-events-none inline-flex h-[20px] items-center gap-[4px] font-legend legend-cap-15 font-normal tabular-nums whitespace-nowrap"
                >
                  <span style={{ ...ZERO_METRIC_TRIM_STYLE, fontWeight: 400, color: '#B9B9BB', opacity: 1 }}>{hud.overlays.adr}</span>
                  <span style={{ ...ZERO_METRIC_TRIM_STYLE, fontWeight: 400, color: '#B9B9BB', opacity: 1 }}>{displayAdr}</span>
                </span>
              )}

              {isFreezetime && player.isAlive && roundSpent > 0 && (
                <span
                  data-testid={`player-round-spent-${player.steamId64}`}
                  style={{
                    ...ZERO_METRIC_TRIM_STYLE,
                    position: 'absolute',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    ...(isLeft ? { left: '185px' } : { right: '185px' }),
                  }}
                  className="pointer-events-none font-legend legend-cap-15 font-normal text-[#F87171]/90 tabular-nums whitespace-nowrap"
                >
                  -{formatMoneyUsd(roundSpent)}
                </span>
              )}

              {/* Round-Kills Crosshair Badge moved to bottom economy row (Row 3) inner edge to clear long player IDs */}
              {showRoundKills && (
                <div
                  data-testid={`player-round-kills-slot-${player.steamId64}`}
                  style={{
                    position: 'absolute',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    opacity: 1,
                    ...(isLeft ? { right: '12px' } : { left: '12px' }),
                  }}
                  className="pointer-events-none z-20 flex items-center justify-center"
                >
                  <RoundKillsCrosshairBadge count={roundKills} steamId64={player.steamId64} />
                </div>
              )}

            </div>
            )}
          </div>
        </div>
      </div>
      </div>
    </button>
  );
});

interface Clutch1v1CamPoolEntry {
  steamId64: string;
  alias: string;
  streamId: string;
  embedUrl: string;
}

type Clutch1v1CamHealth = 'ready' | 'live' | 'offline';

interface Clutch1v1CamOverlayProps {
  align: 'left' | 'right';
  allPlayers: NormalizedPlayer[];
  activePlayer: NormalizedPlayer | null;
  is1v1Active: boolean;
  isHudHidden: boolean;
  isFreezetime: boolean;
  isDemoModeActive: boolean;
  demo1v1CamsEnabled: boolean;
  embedded: boolean;
  hudTheme: HudThemeConfig;
  teamMeta?: TeamMetadata | null;
  focusedPlaceholderFallback?: FocusedPlaceholderFallbackMode;
  mapsPanelLogoMode?: LogoColorMode;
}

/**
 * 1v1 Broadcast Player Cam (exact 290x174 px, 4px directly beneath the 1v1 side card,
 * 40px from outer viewport edge). Renders live VDO.Ninja feed when configured and online,
 * centered team logo on team primary accent when TEAM_LOGO cam placeholder mode is active,
 * optional Demo Cam preview in Demo mode, or nothing at all if that player has no cam.
 */
const Clutch1v1CamOverlay = React.memo(function Clutch1v1CamOverlay({
  align,
  allPlayers,
  activePlayer,
  is1v1Active,
  isHudHidden,
  isFreezetime,
  isDemoModeActive,
  demo1v1CamsEnabled,
  embedded,
  hudTheme,
  teamMeta,
  focusedPlaceholderFallback = 'SILHOUETTE',
  mapsPanelLogoMode,
}: Clutch1v1CamOverlayProps) {
  const iframeRefs = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const [streamStatusBySteamId, setStreamStatusBySteamId] = useState<
    Record<string, Clutch1v1CamHealth>
  >({});

  const poolEntries = useMemo<Clutch1v1CamPoolEntry[]>(() => {
    const bySteamId = new Map<string, Clutch1v1CamPoolEntry>();
    for (const player of allPlayers) {
      if (!player.steamId64 || !player.vdoNinjaUrl || bySteamId.has(player.steamId64)) continue;
      const embedUrl = normalizeVdoNinjaEmbedUrl(player.vdoNinjaUrl);
      if (!embedUrl) continue;
      const parsed = parseVdoNinjaInput(embedUrl);
      if (!parsed) continue;
      bySteamId.set(player.steamId64, {
        steamId64: player.steamId64,
        alias: player.alias || player.name || 'Player',
        streamId: parsed.streamId,
        embedUrl,
      });
    }
    return Array.from(bySteamId.values()).sort((a, b) =>
      a.steamId64.localeCompare(b.steamId64),
    );
  }, [allPlayers]);

  const poolSignature = useMemo(
    () => poolEntries.map((e) => `${e.steamId64}=${e.embedUrl}`).join('|'),
    [poolEntries],
  );

  useEffect(() => {
    setStreamStatusBySteamId((prev) => {
      const next: Record<string, Clutch1v1CamHealth> = {};
      for (const entry of poolEntries) {
        next[entry.steamId64] = prev[entry.steamId64] ?? 'ready';
      }
      return next;
    });
  }, [poolSignature, poolEntries]);

  useEffect(() => {
    if (embedded || poolEntries.length === 0) return;

    const handleMessage = (event: MessageEvent) => {
      const signal = parseVdoNinjaMessageEvent(event.data);
      if (!signal) return;

      let matchedSteamId: string | null = null;
      if (event.source) {
        for (const [steamId, iframeEl] of iframeRefs.current.entries()) {
          if (iframeEl.contentWindow === event.source) {
            matchedSteamId = steamId;
            break;
          }
        }
      }

      if (!matchedSteamId && signal.streamId) {
        const lowerTarget = signal.streamId.toLowerCase();
        const found = poolEntries.find(
          (entry) => entry.streamId.toLowerCase() === lowerTarget,
        );
        if (found) {
          matchedSteamId = found.steamId64;
        }
      }

      if (!matchedSteamId) return;

      setStreamStatusBySteamId((prev) => {
        if (prev[matchedSteamId!] === signal.status) return prev;
        return {
          ...prev,
          [matchedSteamId!]: signal.status,
        };
      });
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [embedded, poolEntries]);

  const lastCamPlayerRef = useRef<NormalizedPlayer | null>(activePlayer);
  if (activePlayer) {
    lastCamPlayerRef.current = activePlayer;
  } else if (!isDemoModeActive && poolEntries.length === 0) {
    lastCamPlayerRef.current = null;
  }
  const displayCamPlayer = activePlayer ?? lastCamPlayerRef.current;

  const activeEntry = displayCamPlayer
    ? poolEntries.find((entry) => entry.steamId64 === displayCamPlayer.steamId64) ?? null
    : null;
  const activeStatus: Clutch1v1CamHealth = activeEntry
    ? streamStatusBySteamId[activeEntry.steamId64] ?? 'ready'
    : 'offline';

  const hasLiveRealCam = Boolean(activeEntry) && activeStatus !== 'offline';
  const showTeamLogoFallbackCam =
    !hasLiveRealCam &&
    focusedPlaceholderFallback === 'TEAM_LOGO' &&
    Boolean(displayCamPlayer);
  const showDemoPreviewCam =
    !hasLiveRealCam &&
    !showTeamLogoFallbackCam &&
    isDemoModeActive &&
    demo1v1CamsEnabled &&
    Boolean(displayCamPlayer);
  const hasAnyCamContent = hasLiveRealCam || showTeamLogoFallbackCam || showDemoPreviewCam;
  const isCamVisible =
    is1v1Active && !isHudHidden && !isFreezetime && Boolean(activePlayer) && hasAnyCamContent;

  if (
    poolEntries.length === 0 &&
    !(isDemoModeActive && demo1v1CamsEnabled) &&
    focusedPlaceholderFallback !== 'TEAM_LOGO'
  ) {
    return null;
  }

  const offsets = computeClutch1v1CardOffsets(align);
  const hiddenSlideX = align === 'left' ? -32 : 32;

  return (
    <div
      data-testid={`hud-1v1-cam-${align}`}
      data-cam-visible={String(isCamVisible)}
      data-cam-mode={
        hasLiveRealCam
          ? 'live'
          : showTeamLogoFallbackCam
          ? 'team-logo'
          : showDemoPreviewCam
          ? 'demo'
          : 'none'
      }
      aria-hidden={!isCamVisible}
      style={{
        position: 'absolute',
        top: `${offsets.camTopPx}px`,
        ...(align === 'left' ? { left: '20px' } : { right: '20px' }),
        width: `${CLUTCH_1V1_CAM_WIDTH_PX}px`,
        height: `${CLUTCH_1V1_CAM_HEIGHT_PX}px`,
        backgroundColor: hasAnyCamContent ? '#030918' : 'transparent',
        opacity: isCamVisible ? 1 : 0,
        transform: isCamVisible
          ? 'translate3d(0px, 0px, 0)'
          : `translate3d(${hiddenSlideX}px, 0px, 0)`,
        transitionProperty: 'opacity, transform',
        transitionDuration: `${CLUTCH_1V1_ANIM_MS}ms`,
        transitionTimingFunction: CLUTCH_1V1_EASING,
        pointerEvents: 'none',
        overflow: 'hidden',
        zIndex: 25,
      }}
      className="rounded-[5px] border-0 shadow-none select-none"
    >
      {!embedded &&
        poolEntries.map((entry) => {
          const isCurrent =
            isCamVisible && hasLiveRealCam && entry.steamId64 === activeEntry?.steamId64;
          return (
            <iframe
              key={`${entry.steamId64}::${entry.embedUrl}`}
              ref={(el) => {
                if (el) {
                  iframeRefs.current.set(entry.steamId64, el);
                } else {
                  iframeRefs.current.delete(entry.steamId64);
                }
              }}
              data-testid={`hud-1v1-cam-iframe-${entry.streamId}`}
              data-cam-active={String(isCurrent)}
              src={entry.embedUrl}
              title={`1v1 live webcam ${entry.alias}`}
              allow="autoplay; camera; microphone; fullscreen; picture-in-picture"
              referrerPolicy="no-referrer"
              loading="eager"
              tabIndex={-1}
              onError={() => {
                setStreamStatusBySteamId((prev) => ({
                  ...prev,
                  [entry.steamId64]: 'offline',
                }));
              }}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: `${CLUTCH_1V1_CAM_WIDTH_PX}px`,
                height: `${CLUTCH_1V1_CAM_HEIGHT_PX}px`,
                border: 'none',
                backgroundColor: 'transparent',
                opacity: isCurrent ? 1 : 0,
                visibility: isCurrent ? 'visible' : 'hidden',
                pointerEvents: 'none',
                zIndex: isCurrent ? 2 : 0,
              }}
            />
          );
        })}

      {showTeamLogoFallbackCam && displayCamPlayer && (() => {
        const fallbackSideHex =
          displayCamPlayer.teamSide === 'CT' ? hudTheme.ctTopColor : hudTheme.tTopColor;
        const camTeamAccentBg = resolveTeamLogoBgColor(teamMeta, fallbackSideHex);
        const camTeamLogoFilter = getLogoColorFilter(
          teamMeta?.logoColorMode ?? mapsPanelLogoMode,
        );
        return (
          <div
            style={{
              filter: displayCamPlayer.isAlive ? 'none' : 'grayscale(1) brightness(0.35)',
              transition: `filter ${CLUTCH_1V1_ANIM_MS}ms ${CLUTCH_1V1_EASING}`,
            }}
            className="h-full w-full"
          >
            <TeamLogoAccentPlaceholder
              testId={`hud-1v1-cam-team-logo-${align}`}
              logoUrl={teamMeta?.logoUrl}
              accentColor={camTeamAccentBg}
              logoFilter={camTeamLogoFilter}
              teamShortName={teamMeta?.displayShortName || teamMeta?.shortName}
              alt={teamMeta?.name || displayCamPlayer.alias}
              className="h-full w-full"
              logoClassName="h-[58%] w-[58%] max-h-[100px] max-w-[164px]"
              tagClassName="text-[28px]"
            />
          </div>
        );
      })()}

      {((embedded && hasLiveRealCam && activeEntry) || showDemoPreviewCam) && displayCamPlayer && (() => {
        const camAccent =
          displayCamPlayer.teamSide === 'CT' ? hudTheme.ctAccentColor : hudTheme.tAccentColor;
        const camGlow = hexWithOpacityPct(camAccent, 18);
        return (
        <div
          data-testid={`hud-1v1-cam-preview-${align}`}
          style={{
            background: `radial-gradient(circle at 50% 42%, ${camGlow} 0%, #060D1A 68%, #030918 100%)`,
          }}
          className="flex h-full w-full flex-col items-center justify-center gap-2 text-white/85"
        >
          <Video
            style={{
              color: camAccent,
            }}
            className="h-7 w-7 opacity-90"
          />
          <span className="font-legend text-[15px] font-bold uppercase leading-none tracking-[0.06em] text-white">
            <span className="optical-legend">{displayCamPlayer.alias}</span>
          </span>
          <span className="font-calps text-[11px] font-normal uppercase leading-none tracking-[0.12em] text-white/55 tabular-nums">
            {embedded && hasLiveRealCam ? 'VDO.NINJA CAM • 290×174' : '1V1 CAM • 290×174'}
          </span>
        </div>
        );
      })()}
    </div>
  );
});

export interface PlayerSidebarsProps {
  replayMinimalMode?: boolean;
}

export function PlayerSidebars({ replayMinimalMode = false }: PlayerSidebarsProps) {
  const { live, normalizedHud, setFocusedPlayer, players, matchConfig, branding, overlayFlags } =
    useStageX();
  const showPlayerCards = overlayFlags.showPlayerCards ?? true;
  const hudTriggerNonce = overlayFlags.hudTriggerNonce ?? 0;
  const hudTriggerTarget = overlayFlags.hudTriggerTarget ?? 'ALL';
  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);
  const embedded = useHudEmbedded();
  const {
    demoCardsEnabled,
    demoPhasePreview,
    demoBombPreview,
    demoExplosionNonce,
    demoFocusedSteamId,
    setDemoFocusedSteamId,
    demoFlashValue,
    demo1v1Enabled,
    demo1v1CamsEnabled,
    clutch1v1Latch,
    isObsMode,
  } = useHudDemoPreview();
  const isCompactSidebar = overlayFlags.sidebarStyle === 'COMPACT';
  const effectiveSidebarWidthPx = isCompactSidebar
    ? SIDEBAR_CARD_BODY_WIDTH_PX
    : SIDEBAR_WIDTH_PX;
  const { standardHudHidden, standardHudReturnDelayMs } = useTimeoutHudChoreography();
  const effectiveHudHidden = !replayMinimalMode && standardHudHidden;
  const choreoTransition = computeTimeoutHudTransition(
    effectiveHudHidden,
    standardHudReturnDelayMs,
  );
  const [isCardConcealed, setIsCardConcealed] = useState(true);
  const [skipEntranceTransition, setSkipEntranceTransition] = useState(true);
  const isDemoModeActive =
    !isObsMode && demoCardsEnabled && normalizedHud.players1To10.length === 0;
  const effectiveRoundPhase = isDemoModeActive ? demoPhasePreview : normalizedHud.round.phase;
  const prevPhaseRef = useRef(effectiveRoundPhase);
  const prevShowPlayerCardsRef = useRef(showPlayerCards);
  const prevTriggerNonceRef = useRef(hudTriggerNonce);
  const cancelWipeRevealRef = useRef<(() => void) | null>(null);

  const effectiveHostTimescale = clampHostTimescale(live.round.hostTimescale, 1);

  const isFreezetime = isDemoModeActive
    ? demoPhasePreview === 'freezetime'
    : live.round.phase === 'freezetime' &&
      live.map.phase !== 'warmup' &&
      live.map.phase !== 'gameover';

  const isLeftTeamA = normalizedHud.leftTeam === normalizedHud.teamA;
  const demoRoster = useMemo(() => {
    if (!isDemoModeActive) return null;
    return buildDemoHudRoster({
      teamASide: normalizedHud.leftTeam.side,
      teamBSide: normalizedHud.rightTeam.side,
      teamAId: (isLeftTeamA ? matchConfig.teamAId : matchConfig.teamBId) || undefined,
      teamBId: (isLeftTeamA ? matchConfig.teamBId : matchConfig.teamAId) || undefined,
      configuredPlayers: players,
      focusedDemoSteamId: demoFocusedSteamId,
      demoFlashValue,
      demo1v1Enabled: demo1v1Enabled && !isFreezetime,
      mapName: normalizedHud.normalizedMapName || matchConfig.currentMapName,
    });
  }, [
    isDemoModeActive,
    isLeftTeamA,
    normalizedHud.leftTeam.side,
    normalizedHud.rightTeam.side,
    normalizedHud.normalizedMapName,
    matchConfig.teamAId,
    matchConfig.teamBId,
    matchConfig.currentMapName,
    players,
    demoFocusedSteamId,
    demoFlashValue,
    demo1v1Enabled,
    isFreezetime,
  ]);

  const is1v1Active = !replayMinimalMode && clutch1v1Latch.active;
  const [is1v1Transitioning, setIs1v1Transitioning] = useState(false);
  const prev1v1ActiveRef = useRef(is1v1Active);
  const was1v1ActiveRef = useRef(false);

  useEffect(() => {
    if (is1v1Active) {
      was1v1ActiveRef.current = true;
    }
    if (prev1v1ActiveRef.current !== is1v1Active) {
      prev1v1ActiveRef.current = is1v1Active;
      setIs1v1Transitioning(true);
      const cancelTimer = scheduleUnthrottledTimeout(() => {
        setIs1v1Transitioning(false);
        if (!is1v1Active) {
          was1v1ActiveRef.current = false;
        }
      }, CLUTCH_1V1_ANIM_MS + 60);
      return cancelTimer;
    }
    return undefined;
  }, [is1v1Active]);

  const cancelWipeRafs = () => {
    if (cancelWipeRevealRef.current) {
      cancelWipeRevealRef.current();
      cancelWipeRevealRef.current = null;
    }
  };

  const triggerWipeIn = () => {
    cancelWipeRafs();
    setSkipEntranceTransition(true);
    setIsCardConcealed(true);
    cancelWipeRevealRef.current = triggerUnthrottledReveal(() => {
      cancelWipeRevealRef.current = null;
      setSkipEntranceTransition(false);
      setIsCardConcealed(false);
    });
    return cancelWipeRafs;
  };

  useEffect(() => {
    if (!showPlayerCards) {
      setSkipEntranceTransition(true);
      setIsCardConcealed(true);
      return undefined;
    }
    return triggerWipeIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // React to Manager HUD component visibility & explicit Trigger / Replay actions
  useEffect(() => {
    const wasVisible = prevShowPlayerCardsRef.current;
    prevShowPlayerCardsRef.current = showPlayerCards;

    const nonceChanged = hudTriggerNonce !== prevTriggerNonceRef.current;
    prevTriggerNonceRef.current = hudTriggerNonce;

    if (!showPlayerCards) {
      cancelWipeRafs();
      setSkipEntranceTransition(false);
      setIsCardConcealed(true);
      return undefined;
    }

    const revealedFromHidden = !wasVisible && showPlayerCards;
    const explicitTrigger =
      nonceChanged &&
      hudTriggerNonce > 0 &&
      matchesHudComponentTrigger(hudTriggerTarget, 'PLAYER_CARDS');

    if (revealedFromHidden || explicitTrigger) {
      return triggerWipeIn();
    }
    return undefined;
  }, [showPlayerCards, hudTriggerNonce, hudTriggerTarget]);

  // On round restart (Freezetime), restore HP in-place without re-entering cards; only glide back if returning from 1v1
  useEffect(() => {
    const enteredFreezetime =
      effectiveRoundPhase === 'freezetime' && prevPhaseRef.current !== 'freezetime';

    prevPhaseRef.current = effectiveRoundPhase;

    if (enteredFreezetime && showPlayerCards && was1v1ActiveRef.current) {
      was1v1ActiveRef.current = false;
      setIsCardConcealed(false);
      setSkipEntranceTransition(false);
    }
    return undefined;
  }, [effectiveRoundPhase, showPlayerCards]);

  // Screen-left and screen-right rails follow Match tab HUD Team Order (Team A Left, CT Left, or T Left).
  const leftTeamView = demoRoster
    ? { ...normalizedHud.leftTeam, players: demoRoster.teamAPlayers }
    : normalizedHud.leftTeam;
  const rightTeamView = demoRoster
    ? { ...normalizedHud.rightTeam, players: demoRoster.teamBPlayers }
    : normalizedHud.rightTeam;

  const effectiveBombState =
    normalizedHud.c4.state ??
    (isDemoModeActive && !isFreezetime && demoBombPreview !== 'none' ? demoBombPreview : null);
  const effectiveBombPosition =
    normalizedHud.c4.position ?? (isDemoModeActive ? DEMO_PLANTED_BOMB_POSITION : null);
  const effectiveMapName = normalizedHud.normalizedMapName || matchConfig.currentMapName;
  const isBombPlantedOrDefusing =
    !isFreezetime && (effectiveBombState === 'planted' || effectiveBombState === 'defusing');

  const projectedBombDamageBySteamId = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeProjectedBombDamage>> = {};
    if (!isBombPlantedOrDefusing || !effectiveBombPosition) return map;
    const allDisplayed = [...leftTeamView.players, ...rightTeamView.players];
    for (const p of allDisplayed) {
      map[p.steamId64] = computeProjectedBombDamage({
        playerHp: p.hp,
        playerArmor: p.armor,
        isAlive: p.isAlive,
        playerPosition: p.position,
        bombPosition: effectiveBombPosition,
        mapName: effectiveMapName,
      });
    }
    return map;
  }, [
    isBombPlantedOrDefusing,
    effectiveBombPosition,
    effectiveMapName,
    leftTeamView.players,
    rightTeamView.players,
  ]);

  // Latch pre-explosion blast projections so when CS2 GSI flips bombState -> 'exploded'
  // (often on the exact tick close players drop to 0 HP), we still trigger their red shockwave wipe.
  const lastPlantedImpactRef = useRef<
    Record<string, { projectedHpLoss: number; shockwaveDelayMs: number }>
  >({});
  useEffect(() => {
    if (isBombPlantedOrDefusing) {
      const nextLatched: Record<string, { projectedHpLoss: number; shockwaveDelayMs: number }> = {};
      for (const [sid, proj] of Object.entries(projectedBombDamageBySteamId)) {
        if (proj.projectedHpLoss > 0) {
          nextLatched[sid] = {
            projectedHpLoss: proj.projectedHpLoss,
            shockwaveDelayMs: proj.shockwaveDelayMs,
          };
        }
      }
      lastPlantedImpactRef.current = nextLatched;
    } else if (effectiveBombState !== 'exploded') {
      lastPlantedImpactRef.current = {};
    }
  }, [isBombPlantedOrDefusing, effectiveBombState, projectedBombDamageBySteamId]);

  const [activeShockwave, setActiveShockwave] = useState<{
    nonce: number;
    delaysBySteamId: Record<string, number>;
  }>({ nonce: 0, delaysBySteamId: {} });
  const prevBombStateRef = useRef<string | null>(effectiveBombState);
  const prevDemoExplosionNonceRef = useRef<number>(demoExplosionNonce);
  const cancelShockwaveClearRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (cancelShockwaveClearRef.current) {
        cancelShockwaveClearRef.current();
        cancelShockwaveClearRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const transitionedToExploded =
      effectiveBombState === 'exploded' && prevBombStateRef.current !== 'exploded';
    const retriggeredDemoExplosion =
      isDemoModeActive &&
      demoExplosionNonce > 0 &&
      demoExplosionNonce !== prevDemoExplosionNonceRef.current;

    prevBombStateRef.current = effectiveBombState;
    prevDemoExplosionNonceRef.current = demoExplosionNonce;

    if (!transitionedToExploded && !retriggeredDemoExplosion) {
      if (effectiveBombState !== 'exploded') {
        if (cancelShockwaveClearRef.current) {
          cancelShockwaveClearRef.current();
          cancelShockwaveClearRef.current = null;
        }
        setActiveShockwave((prev) =>
          prev.nonce > 0 ? { nonce: 0, delaysBySteamId: {} } : prev,
        );
      }
      return;
    }

    const allDisplayed = [...leftTeamView.players, ...rightTeamView.players];
    const delaysBySteamId: Record<string, number> = {};
    const latched = lastPlantedImpactRef.current;

    if (Object.keys(latched).length > 0) {
      for (const p of allDisplayed) {
        const hit = latched[p.steamId64];
        if (hit && hit.projectedHpLoss > 0) {
          delaysBySteamId[p.steamId64] = hit.shockwaveDelayMs;
        }
      }
    } else if (effectiveBombPosition) {
      for (const p of allDisplayed) {
        const proj = computeProjectedBombDamage({
          playerHp: p.hp,
          playerArmor: p.armor,
          isAlive: p.isAlive,
          playerPosition: p.position,
          bombPosition: effectiveBombPosition,
          mapName: effectiveMapName,
        });
        if (proj.projectedHpLoss > 0) {
          delaysBySteamId[p.steamId64] = proj.shockwaveDelayMs;
        }
      }
    }

    // Fallback when Detonate is triggered manually without bomb/player world coordinates
    if (Object.keys(delaysBySteamId).length === 0) {
      allDisplayed.forEach((p, idx) => {
        if (p.isAlive) {
          delaysBySteamId[p.steamId64] = (idx % 5) * 45;
        }
      });
    }

    setActiveShockwave((prev) => ({
      nonce: prev.nonce + 1,
      delaysBySteamId,
    }));

    if (cancelShockwaveClearRef.current) {
      cancelShockwaveClearRef.current();
    }
    cancelShockwaveClearRef.current = scheduleUnthrottledTimeout(() => {
      cancelShockwaveClearRef.current = null;
      setActiveShockwave({ nonce: 0, delaysBySteamId: {} });
    }, 900);
  }, [
    effectiveBombState,
    demoExplosionNonce,
    isDemoModeActive,
    effectiveBombPosition,
    effectiveMapName,
    leftTeamView.players,
    rightTeamView.players,
  ]);

  const rowHeightPx = replayMinimalMode
    ? SIDEBAR_REPLAY_ROW_HEIGHT_PX
    : SIDEBAR_ROW_HEIGHT_PX;
  const rowStridePx = rowHeightPx + SIDEBAR_ROW_GAP_PX;
  const stackHeightPx = 5 * rowHeightPx + 4 * SIDEBAR_ROW_GAP_PX;
  const use1v1Timing = is1v1Active || is1v1Transitioning;

  const allDisplayedPlayers = useMemo(
    () => [...leftTeamView.players, ...rightTeamView.players],
    [leftTeamView.players, rightTeamView.players],
  );
  const left1v1Player = useMemo(
    () =>
      is1v1Active && clutch1v1Latch.leftSteamId64
        ? leftTeamView.players.find((p) => p.steamId64 === clutch1v1Latch.leftSteamId64) ?? null
        : null,
    [is1v1Active, clutch1v1Latch.leftSteamId64, leftTeamView.players],
  );
  const right1v1Player = useMemo(
    () =>
      is1v1Active && clutch1v1Latch.rightSteamId64
        ? rightTeamView.players.find((p) => p.steamId64 === clutch1v1Latch.rightSteamId64) ?? null
        : null,
    [is1v1Active, clutch1v1Latch.rightSteamId64, rightTeamView.players],
  );

  const renderSidebarSlot = (
    player: NormalizedPlayer,
    idx: number,
    side: TeamSide,
    align: 'left' | 'right',
  ) => {
    const translateY = idx * rowStridePx;
    const bombProj = projectedBombDamageBySteamId[player.steamId64];
    const hasBombPositionProjection = Boolean(
      isBombPlantedOrDefusing &&
      player.isAlive &&
      effectiveBombPosition &&
      player.position,
    );
    const bombSurvivalStatus: 'none' | 'survive' | 'die' = hasBombPositionProjection
      ? bombProj?.isLethal
        ? 'die'
        : 'survive'
      : 'none';
    const shockwaveDelay = activeShockwave.delaysBySteamId[player.steamId64];
    const hasShockwave = activeShockwave.nonce > 0 && shockwaveDelay !== undefined;
    const latchedSteamId =
      align === 'left' ? clutch1v1Latch.leftSteamId64 : clutch1v1Latch.rightSteamId64;
    const is1v1Survivor = is1v1Active && player.steamId64 === latchedSteamId;
    const is1v1HiddenTeammate = is1v1Active && !is1v1Survivor;
    const clutchOffsets = computeClutch1v1CardOffsets(align);

    let slotTranslateX = 0;
    let slotTranslateY = translateY;
    if (is1v1Survivor) {
      slotTranslateX = clutchOffsets.cardTranslateX;
      slotTranslateY = clutchOffsets.cardTranslateY;
    } else if (is1v1HiddenTeammate) {
      slotTranslateX = align === 'left' ? -440 : 440;
    }

    return (
      <div
        key={player.steamId64}
        data-testid={`player-rail-slot-${player.steamId64}`}
        data-visual-slot={idx + 1}
        data-1v1-survivor={is1v1Survivor ? 'true' : 'false'}
        aria-hidden={is1v1HiddenTeammate}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: `${effectiveSidebarWidthPx}px`,
          height: `${rowHeightPx}px`,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: align === 'left' ? 'flex-start' : 'flex-end',
          transform: `translate3d(${slotTranslateX}px, ${slotTranslateY}px, 0) scale(1)`,
          opacity: is1v1HiddenTeammate ? 0 : 1,
          pointerEvents: is1v1HiddenTeammate ? 'none' : 'auto',
          transitionProperty: 'transform, opacity',
          transitionDuration: use1v1Timing ? `${CLUTCH_1V1_ANIM_MS}ms` : '480ms',
          transitionTimingFunction: CLUTCH_1V1_EASING,
          contain: 'layout style',
          zIndex: is1v1Survivor ? 20 : player.isSpectated ? 10 : 1,
        }}
      >
        <SidePlayerBar
          player={player}
          side={side}
          align={align}
          hotkey={player.hotkeyLabel}
          isFocused={player.isSpectated}
          isFreezetime={isFreezetime}
          isCardConcealed={isCardConcealed}
          skipEntranceTransition={skipEntranceTransition}
          rowIndex={idx}
          eliminationDurationMs={use1v1Timing ? CLUTCH_1V1_ANIM_MS : DEFAULT_ELIMINATION_DURATION_MS}
          replayMinimalMode={replayMinimalMode}
          bombSurvivalStatus={bombSurvivalStatus}
          bombShockwaveNonce={hasShockwave ? activeShockwave.nonce : 0}
          bombShockwaveDelayMs={hasShockwave ? shockwaveDelay : 0}
          hostTimescale={effectiveHostTimescale}
          hudTheme={hudTheme}
          teamMeta={align === 'left' ? leftTeamView.meta : rightTeamView.meta}
          avatarFallbackMode={overlayFlags.playerAvatarFallback ?? 'SILHOUETTE'}
          mapsPanelLogoMode={overlayFlags.mapsPanelLogoMode}
          hideAvatar={isCompactSidebar}
          isChinaVersion={overlayFlags.broadcastEdition === 'CHINA'}
          onFocus={() => {
            if (isDemoModeActive) {
              setDemoFocusedSteamId(player.steamId64);
            } else {
              setFocusedPlayer(player.steamId64);
            }
          }}
        />
      </div>
    );
  };

  return (
    <>
      {/* Freezetime Left (Team A) "TEAM UTILITY" Header directly above Left Player Rail */}
      {!replayMinimalMode && (
      <HudComponentAnchor anchor="bottom-left" zIndex={20}>
      <div
        style={{
          bottom: '501.1px',
          transform: effectiveHudHidden
            ? 'translate3d(-440px, 0, 0)'
            : 'translate3d(0, 0, 0)',
          transformOrigin: 'bottom left',
          opacity: effectiveHudHidden ? 0 : 1,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${choreoTransition.durationMs}ms`,
          transitionTimingFunction: choreoTransition.easing,
          transitionDelay: `${choreoTransition.delayMs}ms`,
        }}
        className="pointer-events-none absolute left-[20px] z-20"
      >
        <TeamUtilityHeader
          players={leftTeamView.players}
          side={leftTeamView.side}
          align="left"
          visible={isFreezetime && showPlayerCards}
          hudTheme={hudTheme}
          widthPx={effectiveSidebarWidthPx}
        />
      </div>
      </HudComponentAnchor>
      )}

      {/* Left 5 Players Vertical Stack (Team A Roster, Slots 1..5) — Bottom-Left Outer Edge */}
      <HudComponentAnchor anchor="bottom-left" zIndex={20}>
      <div
        data-testid="hud-sidebar-left"
        data-team-slot="A"
        data-column-side={leftTeamView.side}
        data-sidebar-style={isCompactSidebar ? 'COMPACT' : 'STANDARD'}
        data-1v1-active={is1v1Active ? 'true' : 'false'}
        style={{
          bottom: '38.1px',
          width: `${effectiveSidebarWidthPx}px`,
          height: `${stackHeightPx}px`,
          transform: effectiveHudHidden
            ? 'translate3d(-440px, 0, 0)'
            : 'translate3d(0, 0, 0)',
          transformOrigin: 'bottom left',
          opacity: effectiveHudHidden ? 0 : 1,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${choreoTransition.durationMs}ms`,
          transitionTimingFunction: choreoTransition.easing,
          transitionDelay: `${choreoTransition.delayMs}ms`,
        }}
        className="stagex-sidebar-left-wrapper pointer-events-none absolute left-[20px] z-20"
      >
        {leftTeamView.players.map((player, idx) =>
          renderSidebarSlot(player, idx, leftTeamView.side, 'left'),
        )}
        {!replayMinimalMode && (
          <Clutch1v1CamOverlay
            align="left"
            allPlayers={allDisplayedPlayers}
            activePlayer={left1v1Player}
            is1v1Active={is1v1Active}
            isHudHidden={effectiveHudHidden || !showPlayerCards}
            isFreezetime={isFreezetime}
            isDemoModeActive={isDemoModeActive}
            demo1v1CamsEnabled={demo1v1CamsEnabled}
            embedded={embedded}
            hudTheme={hudTheme}
            teamMeta={leftTeamView.meta}
            focusedPlaceholderFallback={overlayFlags.focusedPlaceholderFallback ?? 'SILHOUETTE'}
            mapsPanelLogoMode={overlayFlags.mapsPanelLogoMode}
          />
        )}
      </div>
      </HudComponentAnchor>

      {/* Freezetime Right (Team B) "TEAM UTILITY" Header directly above Right Player Rail */}
      {!replayMinimalMode && (
      <HudComponentAnchor anchor="bottom-right" zIndex={20}>
      <div
        style={{
          bottom: '501.1px',
          transform: effectiveHudHidden
            ? 'translate3d(440px, 0, 0)'
            : 'translate3d(0, 0, 0)',
          transformOrigin: 'bottom right',
          opacity: effectiveHudHidden ? 0 : 1,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${choreoTransition.durationMs}ms`,
          transitionTimingFunction: choreoTransition.easing,
          transitionDelay: `${choreoTransition.delayMs}ms`,
        }}
        className="pointer-events-none absolute right-[20px] z-20"
      >
        <TeamUtilityHeader
          players={rightTeamView.players}
          side={rightTeamView.side}
          align="right"
          visible={isFreezetime && showPlayerCards}
          hudTheme={hudTheme}
          widthPx={effectiveSidebarWidthPx}
        />
      </div>
      </HudComponentAnchor>
      )}

      {/* Right 5 Players Vertical Stack (Team B Roster, Slots 6..0) — Bottom-Right Outer Edge */}
      <HudComponentAnchor anchor="bottom-right" zIndex={20}>
      <div
        data-testid="hud-sidebar-right"
        data-team-slot="B"
        data-column-side={rightTeamView.side}
        data-sidebar-style={isCompactSidebar ? 'COMPACT' : 'STANDARD'}
        data-1v1-active={is1v1Active ? 'true' : 'false'}
        style={{
          bottom: '38.1px',
          width: `${effectiveSidebarWidthPx}px`,
          height: `${stackHeightPx}px`,
          transform: effectiveHudHidden
            ? 'translate3d(440px, 0, 0)'
            : 'translate3d(0, 0, 0)',
          transformOrigin: 'bottom right',
          opacity: effectiveHudHidden ? 0 : 1,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${choreoTransition.durationMs}ms`,
          transitionTimingFunction: choreoTransition.easing,
          transitionDelay: `${choreoTransition.delayMs}ms`,
        }}
        className="stagex-sidebar-right-wrapper pointer-events-none absolute right-[20px] z-20"
      >
        {rightTeamView.players.map((player, idx) =>
          renderSidebarSlot(player, idx, rightTeamView.side, 'right'),
        )}
        {!replayMinimalMode && (
          <Clutch1v1CamOverlay
            align="right"
            allPlayers={allDisplayedPlayers}
            activePlayer={right1v1Player}
            is1v1Active={is1v1Active}
            isHudHidden={effectiveHudHidden || !showPlayerCards}
            isFreezetime={isFreezetime}
            isDemoModeActive={isDemoModeActive}
            demo1v1CamsEnabled={demo1v1CamsEnabled}
            embedded={embedded}
            hudTheme={hudTheme}
            teamMeta={rightTeamView.meta}
            focusedPlaceholderFallback={overlayFlags.focusedPlaceholderFallback ?? 'SILHOUETTE'}
            mapsPanelLogoMode={overlayFlags.mapsPanelLogoMode}
          />
        )}
      </div>
      </HudComponentAnchor>
    </>
  );
}
