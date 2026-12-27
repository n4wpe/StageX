import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import type { NormalizedPlayer } from '../../utils/gsiDataHandler';
import { computeFlashOpacity } from '../../utils/stagexLogic';
import { getFlagCdnUrl } from '../../utils/flagsApiCountries';
import {
  resolvePlayerUtilityLoadout,
  resolveSidebarGrenadeActiveState,
} from '../../utils/sidebarWeapons';
import { resolveVpkIconFilename } from '../../utils/vpkIcons';
import { PlayerFlag } from '../shared/PlayerFlag';
import { PlayerAvatar, TeamLogoAccentPlaceholder } from '../shared/PlayerAvatar';
import { SquareWarpText } from '../shared/SquareWarpText';
import { UploadedWeaponIcon } from '../shared/UploadedWeaponIcon';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../utils/logoColorMode';
import {
  deriveSideGradientMiddleColor,
  hexWithOpacityPct,
  resolveHudTheme,
  resolveThemedSideVerticalGradient,
} from '../../utils/hudTheme';
import { useTimeoutHudChoreography } from '../../utils/timeoutHudChoreography';
import {
  HUD_COMPONENT_TRIGGER_DURATION_MS,
  HUD_COMPONENT_TRIGGER_EASE,
} from '../../utils/hudComponentTriggers';
import { HUD_CUBIC_EASE, HUD_CUBIC_OUT } from '../../utils/hudEasingPresets';
import { useHudComponentTrigger } from './useHudComponentTrigger';
import { buildDemoHudRoster } from '../../utils/demoHudPlayers';
import { useHudDemoPreview, useHudEmbedded } from './HudModeContext';
import { HudComponentAnchor } from './HudComponentAnchor';
import { VdoNinjaCamFrame } from './VdoNinjaCamFrame';
import {
  analyzeLoadedAvatarImage,
  computeFocusedAvatarImgStyle,
  type AvatarFramingAnalysis,
} from '../../utils/avatarFraming';

// TODO: Insert Mockplus SVG/CSS layout here - Compact Centered 330px Focused Player Card (11px bottom margin, CT-middle -> T-middle gradient-stroked Avatar Placeholder with bottom-right 20px Ammo + Utility icons, 330x43 CT/T HP-Name-Flag Row with 30px White Text, 26x16 Flag, Red HP-Loss Ghost & Black Behind Layer)

export const FOCUSED_CARD_WIDTH_PX = 330;
export const FOCUSED_NAMEPLATE_HEIGHT_PX = 43;
export const FOCUSED_AVATAR_HEIGHT_PX = 185;
export const FOCUSED_AVATAR_BORDER_PX = 5;
export const FOCUSED_CARD_BOTTOM_MARGIN_PX = 11;

const FOCUSED_AVATAR_INNER_WIDTH_PX = FOCUSED_CARD_WIDTH_PX - FOCUSED_AVATAR_BORDER_PX * 2;
const FOCUSED_AVATAR_INNER_HEIGHT_PX = FOCUSED_AVATAR_HEIGHT_PX - FOCUSED_AVATAR_BORDER_PX * 2;

const HP_GHOST_HOLD_MS = 1000;
const HP_GHOST_TRANSITION = `transform 320ms ${HUD_CUBIC_OUT} ${HP_GHOST_HOLD_MS}ms`;

const ZERO_METRIC_TRIM_STYLE: React.CSSProperties = {
  lineHeight: 1,
  padding: 0,
  margin: 0,
  textBoxTrim: 'trim-both',
  textBoxEdge: 'cap alphabetic',
};

const NO_AMMO_KEYS = new Set([
  'knife',
  'knife_t',
  'ctdefaultknife',
  'bayonet',
  'hegrenade',
  'smokegrenade',
  'flashbang',
  'molotov',
  'incendiarygrenade',
  'decoy',
  'c4',
  'planted_c4',
  'taser',
  'zeusx27',
]);

export interface FocusedPlayerCardProps {
  replayMinimalMode?: boolean;
  hideSponsorBar?: boolean;
}

export function FocusedPlayerCard({
  replayMinimalMode = false,
}: FocusedPlayerCardProps = {}) {
  const { live, normalizedHud, branding, players, matchConfig, overlayFlags } = useStageX();
  const embedded = useHudEmbedded();
  const {
    demoCardsEnabled,
    demoPhasePreview,
    demoFocusedSteamId,
    demoFlashValue,
    demo1v1Enabled,
    clutch1v1Latch,
    isObsMode,
    isOverlayMode,
  } = useHudDemoPreview();
  const { standardHudHidden } = useTimeoutHudChoreography();
  const effectiveHudHidden = !replayMinimalMode && standardHudHidden;
  const showFocusedPlayer = overlayFlags.showFocusedPlayer ?? true;
  const focusedTrigger = useHudComponentTrigger({
    isVisible: showFocusedPlayer,
    component: 'FOCUSED_PLAYER',
    triggerNonce: overlayFlags.hudTriggerNonce,
    triggerTarget: overlayFlags.hudTriggerTarget,
  });

  const isDemoModeActive =
    !isObsMode && demoCardsEnabled && normalizedHud.players1To10.length === 0;

  const demoRoster = useMemo(() => {
    if (!isDemoModeActive) return null;
    return buildDemoHudRoster({
      teamASide: normalizedHud.teamA.side,
      teamBSide: normalizedHud.teamB.side,
      teamAId: matchConfig.teamAId || undefined,
      teamBId: matchConfig.teamBId || undefined,
      configuredPlayers: players,
      focusedDemoSteamId: demoFocusedSteamId,
      demoFlashValue,
      demo1v1Enabled: demo1v1Enabled && demoPhasePreview !== 'freezetime',
      mapName: normalizedHud.normalizedMapName || matchConfig.currentMapName,
    });
  }, [
    isDemoModeActive,
    normalizedHud.teamA.side,
    normalizedHud.teamB.side,
    normalizedHud.normalizedMapName,
    matchConfig.teamAId,
    matchConfig.teamBId,
    matchConfig.currentMapName,
    players,
    demoFocusedSteamId,
    demoFlashValue,
    demo1v1Enabled,
    demoPhasePreview,
  ]);

  const focusedPlayer = demoRoster ? demoRoster.focusedPlayer : normalizedHud.focusedPlayer;
  const isFreezetime = isDemoModeActive
    ? demoPhasePreview === 'freezetime'
    : live.round.phase === 'freezetime' &&
      live.map.phase !== 'warmup' &&
      live.map.phase !== 'gameover';

  const lastFocusedPlayerRef = useRef<NormalizedPlayer | null>(focusedPlayer);
  if (focusedPlayer) {
    lastFocusedPlayerRef.current = focusedPlayer;
  } else {
    lastFocusedPlayerRef.current = null;
  }
  const displayPlayer = focusedPlayer ?? lastFocusedPlayerRef.current;
  const isCardVisible = Boolean(focusedPlayer) && !isFreezetime && !effectiveHudHidden;
  const suppressVdoCamFrame = !replayMinimalMode && clutch1v1Latch.active;
  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);

  const [avatarFailed, setAvatarFailed] = useState(false);
  const [avatarAnalysis, setAvatarAnalysis] = useState<AvatarFramingAnalysis | null>(null);
  const avatarImgRef = useRef<HTMLImageElement | null>(null);
  const [failedFlagUrl, setFailedFlagUrl] = useState<string | null>(null);
  const [isVdoCamActive, setIsVdoCamActive] = useState(false);

  const currentFlashed = displayPlayer && displayPlayer.isAlive ? displayPlayer.flashed ?? 0 : 0;
  const prevFlashedRef = useRef<number>(currentFlashed);
  const isFlashIncreasing = currentFlashed > prevFlashedRef.current;

  useEffect(() => {
    prevFlashedRef.current = currentFlashed;
  }, [currentFlashed]);

  const hpPercent =
    displayPlayer && displayPlayer.isAlive
      ? Math.max(0, Math.min(100, displayPlayer.hp))
      : 0;
  const prevHpRef = useRef<{ steamId64: string | null; hpPercent: number }>({
    steamId64: displayPlayer?.steamId64 ?? null,
    hpPercent,
  });
  const isPlayerSwitched =
    prevHpRef.current.steamId64 !== (displayPlayer?.steamId64 ?? null);
  const isHpIncreasing = !isPlayerSwitched && hpPercent > prevHpRef.current.hpPercent;

  useEffect(() => {
    prevHpRef.current = {
      steamId64: displayPlayer?.steamId64 ?? null,
      hpPercent,
    };
  }, [displayPlayer?.steamId64, hpPercent]);

  useEffect(() => {
    setAvatarFailed(false);
    setAvatarAnalysis(null);
    const url = displayPlayer?.avatarUrl;
    const img = avatarImgRef.current;
    if (url && img && img.complete && img.naturalWidth > 0) {
      setAvatarAnalysis(analyzeLoadedAvatarImage(url, img));
    }
  }, [displayPlayer?.avatarUrl]);

  const ctMiddleColor = useMemo(
    () => deriveSideGradientMiddleColor(hudTheme.ctTopColor, hudTheme.ctBottomColor),
    [hudTheme.ctTopColor, hudTheme.ctBottomColor],
  );
  const tMiddleColor = useMemo(
    () => deriveSideGradientMiddleColor(hudTheme.tTopColor, hudTheme.tBottomColor),
    [hudTheme.tTopColor, hudTheme.tBottomColor],
  );

  if (!displayPlayer) {
    return (
      <HudComponentAnchor anchor="bottom-center" zIndex={30}>
      <div
        style={{ bottom: `${FOCUSED_CARD_BOTTOM_MARGIN_PX}px`, display: 'none' }}
        className="pointer-events-none absolute left-1/2 z-30 flex w-[330px] -translate-x-1/2 flex-col items-center"
      >
        <div className="relative w-[330px]">
          <VdoNinjaCamFrame
            players={normalizedHud.players1To10}
            focusedPlayer={null}
            isCardVisible={false}
            embedded={embedded}
            suppressCamFrame={suppressVdoCamFrame}
            onCamActiveChange={setIsVdoCamActive}
          />
        </div>
      </div>
      </HudComponentAnchor>
    );
  }

  const sideGradient = resolveThemedSideVerticalGradient(displayPlayer.teamSide, hudTheme);
  const focusedAvatarAccentColor =
    displayPlayer.teamSide === 'CT' ? hudTheme.ctTopColor : hudTheme.tTopColor;
  const focusedTeamMeta =
    displayPlayer.teamSide === normalizedHud.teamA.side
      ? normalizedHud.teamA.meta
      : normalizedHud.teamB.meta;
  const focusedTeamAccentBg = resolveTeamLogoBgColor(
    focusedTeamMeta,
    focusedAvatarAccentColor,
  );
  const focusedTeamLogoFilter = getLogoColorFilter(
    focusedTeamMeta?.logoColorMode ?? overlayFlags.mapsPanelLogoMode,
  );
  const focusedPlaceholderFallback = overlayFlags.focusedPlaceholderFallback ?? 'SILHOUETTE';
  const focusedAvatarImgStyle = computeFocusedAvatarImgStyle(
    avatarAnalysis,
    FOCUSED_AVATAR_INNER_WIDTH_PX,
    FOCUSED_AVATAR_INNER_HEIGHT_PX,
    displayPlayer.avatarFraming,
  );
  const flashOpacity = computeFlashOpacity(currentFlashed);

  const cleanWeapon = resolveVpkIconFilename(displayPlayer.activeWeapon);
  const showAmmo =
    !NO_AMMO_KEYS.has(cleanWeapon) &&
    !cleanWeapon.includes('knife') &&
    !cleanWeapon.includes('grenade');

  const utilityLoadout = resolvePlayerUtilityLoadout(
    displayPlayer.utility,
    displayPlayer.weapons,
  );
  const grenadeActive = resolveSidebarGrenadeActiveState(displayPlayer.activeWeapon);

  const carriedUtilities: Array<{
    slotKey: string;
    weaponKey: 'incgrenade' | 'molotov' | 'smoke' | 'flash' | 'he' | 'decoy';
    isActive: boolean;
  }> = [];
  if (utilityLoadout.incgrenadeCount > 0) {
    carriedUtilities.push({
      slotKey: 'incgrenade',
      weaponKey: 'incgrenade',
      isActive: grenadeActive.incgrenadeActive,
    });
  }
  if (utilityLoadout.molotovCount > 0) {
    carriedUtilities.push({
      slotKey: 'molotov',
      weaponKey: 'molotov',
      isActive: grenadeActive.molotovActive,
    });
  }
  if (utilityLoadout.smokeCount > 0) {
    carriedUtilities.push({
      slotKey: 'smoke',
      weaponKey: 'smoke',
      isActive: grenadeActive.smokeActive,
    });
  }
  if (utilityLoadout.flashCount >= 1) {
    carriedUtilities.push({
      slotKey: 'flash-1',
      weaponKey: 'flash',
      isActive: grenadeActive.flash1Active,
    });
  }
  if (utilityLoadout.flashCount >= 2) {
    carriedUtilities.push({
      slotKey: 'flash-2',
      weaponKey: 'flash',
      isActive: grenadeActive.flash2Active,
    });
  }
  if (utilityLoadout.heCount > 0) {
    carriedUtilities.push({
      slotKey: 'he',
      weaponKey: 'he',
      isActive: grenadeActive.heActive,
    });
  }
  if (utilityLoadout.decoyCount > 0) {
    carriedUtilities.push({
      slotKey: 'decoy',
      weaponKey: 'decoy',
      isActive: grenadeActive.decoyActive,
    });
  }

  const playerCountryRaw = displayPlayer.countryCode ?? displayPlayer.country;
  const resolvedFlagUrl = getFlagCdnUrl(playerCountryRaw);
  const isFlagDisplayed = Boolean(resolvedFlagUrl) && failedFlagUrl !== resolvedFlagUrl;

  // Exact available width for player name inside 330px row:
  // 330px - 20px (10px left/right padding) - 52px (HP box) - 8px (gap) - (isFlagDisplayed ? 34px (8px gap + 26px flag) : 0)
  const nameAvailableWidthPx = isFlagDisplayed ? 216 : 250;

  return (
    <HudComponentAnchor anchor="bottom-center" zIndex={30}>
    <div
      data-testid="hud-focused-player"
      data-focused-steamid={displayPlayer.steamId64}
      style={{ bottom: `${FOCUSED_CARD_BOTTOM_MARGIN_PX}px` }}
      className="stagex-focused-player-wrapper pointer-events-none absolute left-1/2 z-30 flex w-[330px] -translate-x-1/2 flex-col items-center select-none"
    >
      {/* Persistent centered 330px wrapper */}
      <div className="relative w-[330px]">
        {/* Focused Player Component Choreography Wrapper (animates only on component toggle/trigger, zero flicker on player switches) */}
        <div
          data-testid="hud-focused-player-card-choreo"
          data-component-visible={String(!focusedTrigger.isConcealed)}
          style={{
            opacity: focusedTrigger.isConcealed ? 0 : 1,
            transform: focusedTrigger.isConcealed
              ? 'translate3d(0, 48px, 0)'
              : 'translate3d(0, 0, 0)',
            transitionProperty: 'opacity, transform',
            transitionDuration: focusedTrigger.skipTransition
              ? '0ms'
              : `${HUD_COMPONENT_TRIGGER_DURATION_MS}ms`,
            transitionTimingFunction: HUD_COMPONENT_TRIGGER_EASE,
          }}
          className="w-[330px]"
        >
          {/* Static instant-snap Focused Player Card */}
          <div
            data-testid="focused-player-static-shell"
            data-visible={String(isCardVisible)}
            style={{
              display: isCardVisible ? 'flex' : 'none',
              transition: 'none',
              animation: 'none',
            }}
            className="relative w-[330px] flex-col items-stretch overflow-hidden rounded-[5px] shadow-none"
          >
            {/* TOP: Avatar / VDO.Ninja Webcam Placeholder Box with 5px Inline Left->Right CT-Middle to T-Middle Gradient Border + Bottom-Left Utility Icons & Bottom-Right Ammo */}
            <div
              data-testid="focused-player-cam-box"
              data-preview-mode={String(embedded)}
              data-fallback-mode={focusedPlaceholderFallback}
              data-vdo-active={String(isVdoCamActive)}
              style={{
                width: `${FOCUSED_CARD_WIDTH_PX}px`,
                height: isOverlayMode ? '42px' : `${FOCUSED_AVATAR_HEIGHT_PX}px`,
                background: 'transparent',
                backgroundColor: 'transparent',
              }}
              className="relative flex shrink-0 items-end justify-center overflow-hidden rounded-t-[5px] rounded-b-none bg-transparent shadow-none"
            >
              {/* 5px Inline (Inside) Left-to-Right CT Middle -> T Middle Gradient Border (hidden in Open Overlay avatar-free mode) */}
              {!isOverlayMode && (
              <svg
                data-testid="focused-player-avatar-stroke"
                aria-hidden="true"
                viewBox={`0 0 ${FOCUSED_CARD_WIDTH_PX} ${FOCUSED_AVATAR_HEIGHT_PX}`}
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 z-20 h-full w-full"
              >
                <defs>
                  <linearGradient
                    id="focused-player-avatar-stroke-gradient"
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="0%"
                  >
                    <stop offset="0%" stopColor={ctMiddleColor} />
                    <stop offset="100%" stopColor={tMiddleColor} />
                  </linearGradient>
                </defs>
                <path
                  d={`M ${FOCUSED_AVATAR_BORDER_PX / 2} ${FOCUSED_AVATAR_HEIGHT_PX - FOCUSED_AVATAR_BORDER_PX / 2} L ${FOCUSED_AVATAR_BORDER_PX / 2} ${FOCUSED_AVATAR_BORDER_PX / 2 + 3.5} Q ${FOCUSED_AVATAR_BORDER_PX / 2} ${FOCUSED_AVATAR_BORDER_PX / 2} ${FOCUSED_AVATAR_BORDER_PX / 2 + 3.5} ${FOCUSED_AVATAR_BORDER_PX / 2} L ${FOCUSED_CARD_WIDTH_PX - FOCUSED_AVATAR_BORDER_PX / 2 - 3.5} ${FOCUSED_AVATAR_BORDER_PX / 2} Q ${FOCUSED_CARD_WIDTH_PX - FOCUSED_AVATAR_BORDER_PX / 2} ${FOCUSED_AVATAR_BORDER_PX / 2} ${FOCUSED_CARD_WIDTH_PX - FOCUSED_AVATAR_BORDER_PX / 2} ${FOCUSED_AVATAR_BORDER_PX / 2 + 3.5} L ${FOCUSED_CARD_WIDTH_PX - FOCUSED_AVATAR_BORDER_PX / 2} ${FOCUSED_AVATAR_HEIGHT_PX - FOCUSED_AVATAR_BORDER_PX / 2} Z`}
                  fill="none"
                  stroke="url(#focused-player-avatar-stroke-gradient)"
                  strokeWidth={FOCUSED_AVATAR_BORDER_PX}
                />
              </svg>
              )}

              {/* Focused Placeholder Interior: hidden strictly in Open Overlay mode */}
              {!isOverlayMode && (
              <div
                style={{
                  inset: `${FOCUSED_AVATAR_BORDER_PX}px`,
                }}
                className="pointer-events-none absolute z-10 overflow-hidden rounded-t-[3px] rounded-b-none"
              >
                <VdoNinjaCamFrame
                  players={normalizedHud.players1To10}
                  focusedPlayer={displayPlayer}
                  isCardVisible={isCardVisible && !focusedTrigger.isConcealed}
                  embedded={embedded}
                  suppressCamFrame={suppressVdoCamFrame}
                  onCamActiveChange={setIsVdoCamActive}
                />
                {!isVdoCamActive && displayPlayer.avatarUrl && !avatarFailed ? (
                  <div
                    data-testid="focused-player-avatar-bg"
                    style={{ backgroundColor: '#3E4C54' }}
                    className="relative h-full w-full overflow-hidden"
                  >
                    <img
                      ref={avatarImgRef}
                      data-testid="focused-player-avatar"
                      data-avatar-shot={avatarAnalysis?.shotType ?? 'DETECTING'}
                      src={displayPlayer.avatarUrl}
                      alt={displayPlayer.alias}
                      referrerPolicy="no-referrer"
                      onLoad={(e) => {
                        if (displayPlayer.avatarUrl) {
                          setAvatarAnalysis(
                            analyzeLoadedAvatarImage(displayPlayer.avatarUrl, e.currentTarget),
                          );
                        }
                      }}
                      onError={() => setAvatarFailed(true)}
                      style={{
                        ...focusedAvatarImgStyle,
                        opacity: displayPlayer.isAlive ? 1 : 0.42,
                        filter: displayPlayer.isAlive ? 'none' : 'grayscale(1) brightness(0.75)',
                        transition:
                          `opacity 450ms ${HUD_CUBIC_EASE}, filter 450ms ${HUD_CUBIC_EASE}`,
                      }}
                      className={
                        focusedAvatarImgStyle.position === 'absolute'
                          ? 'block'
                          : 'block h-full w-full'
                      }
                    />
                    <div
                      data-testid="focused-player-avatar-accent-overlay"
                      aria-hidden="true"
                      style={{
                        background: `linear-gradient(180deg, transparent 22%, ${hexWithOpacityPct(focusedAvatarAccentColor, 20)} 100%)`,
                        opacity: displayPlayer.isAlive ? 1 : 0,
                        transition: `opacity 450ms ${HUD_CUBIC_EASE}`,
                      }}
                      className="pointer-events-none absolute inset-0"
                    />
                  </div>
                ) : !isVdoCamActive && focusedPlaceholderFallback === 'TEAM_LOGO' ? (
                  <div
                    data-testid="focused-player-fallback-box"
                    className="relative h-full w-full overflow-hidden"
                  >
                    <div
                      style={{
                        opacity: 1,
                        filter: displayPlayer.isAlive ? 'none' : 'grayscale(1) brightness(0.35)',
                        transition: `filter 450ms ${HUD_CUBIC_EASE}`,
                      }}
                      className="h-full w-full"
                    >
                      <TeamLogoAccentPlaceholder
                        testId="focused-player-fallback-team-logo"
                        logoUrl={focusedTeamMeta?.logoUrl}
                        accentColor={focusedTeamAccentBg}
                        logoFilter={focusedTeamLogoFilter}
                        teamShortName={focusedTeamMeta?.displayShortName || focusedTeamMeta?.shortName}
                        alt={focusedTeamMeta?.name || displayPlayer.alias}
                        className="h-full w-full"
                        logoClassName="h-[56%] w-[56%] max-h-[104px] max-w-[170px]"
                        tagClassName="text-[32px]"
                      />
                    </div>
                  </div>
                ) : !isVdoCamActive && focusedPlaceholderFallback === 'SILHOUETTE' ? (
                  <div
                    data-testid="focused-player-fallback-box"
                    style={{
                      backgroundColor: hexWithOpacityPct(
                        hudTheme.cardSurfaceColor,
                        hudTheme.focusedCardBgOpacity,
                        1,
                      ),
                    }}
                    className="relative h-full w-full overflow-hidden"
                  >
                    <div
                      style={{
                        opacity: displayPlayer.isAlive ? 1 : 0.42,
                        filter: displayPlayer.isAlive ? 'none' : 'grayscale(1) brightness(0.75)',
                        transition:
                          `opacity 450ms ${HUD_CUBIC_EASE}, filter 450ms ${HUD_CUBIC_EASE}`,
                      }}
                      className="h-full w-full"
                    >
                      <PlayerAvatar
                        avatarUrl={null}
                        alt={displayPlayer.alias}
                        testId="focused-player-fallback-avatar"
                        className="h-full w-full bg-transparent"
                        iconClassName="h-[58%] w-[58%] text-white/25"
                      />
                    </div>
                    <div
                      data-testid="focused-player-avatar-accent-overlay"
                      aria-hidden="true"
                      style={{
                        background: `linear-gradient(180deg, transparent 22%, ${hexWithOpacityPct(focusedAvatarAccentColor, 20)} 100%)`,
                        opacity: displayPlayer.isAlive ? 1 : 0,
                        transition: `opacity 450ms ${HUD_CUBIC_EASE}`,
                      }}
                      className="pointer-events-none absolute inset-0 z-10"
                    />
                  </div>
                ) : !isVdoCamActive && embedded ? (
                  <div
                    data-testid="focused-player-cam-placeholder-icon"
                    aria-hidden="true"
                    className="flex h-full w-full items-center justify-center text-white/20"
                  >
                    <User className="h-[64px] w-[64px] stroke-[1.5]" />
                  </div>
                ) : null}
              </div>
              )}

              {/* Bottom-Left Corner of Avatar Placeholder: Equally Spaced Utility Icons */}
              {carriedUtilities.length > 0 && (
                <div
                  data-testid="focused-player-utility-row"
                  style={{
                    filter: 'drop-shadow(0 1px 3px rgba(0, 0, 0, 0.9))',
                  }}
                  className="pointer-events-none absolute left-[12px] bottom-[10px] z-30 flex items-center justify-start gap-[6px]"
                >
                  {carriedUtilities.map((util) => (
                    <div
                      key={util.slotKey}
                      className="flex h-[22px] w-[18px] shrink-0 items-center justify-center"
                    >
                      <UploadedWeaponIcon
                        weaponKey={util.weaponKey}
                        isActive
                        style={{
                          maxHeight: '22px',
                          maxWidth: '18px',
                          height: '20px',
                          width: 'auto',
                          objectFit: 'contain',
                          display: 'block',
                          opacity: util.isActive ? 1 : 0.88,
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Bottom-Right Corner of Avatar Placeholder: 30px Bold Bullets / 25px Regular Reserve */}
              {showAmmo && (
                <div
                  data-testid="focused-player-ammo"
                  style={{
                    textShadow: '0 1px 4px rgba(0, 0, 0, 0.92)',
                  }}
                  className="pointer-events-none absolute right-[12px] bottom-[10px] z-30 inline-flex items-baseline text-[#FFFFFF] tabular-nums"
                >
                  <span
                    data-testid="focused-player-ammo-clip"
                    style={{
                      ...ZERO_METRIC_TRIM_STYLE,
                      fontSize: '30px',
                      fontWeight: 700,
                    }}
                    className="font-legend font-bold text-[#FFFFFF] tabular-nums"
                  >
                    {displayPlayer.ammoClip}
                  </span>
                  <span
                    data-testid="focused-player-ammo-reserve"
                    style={{
                      ...ZERO_METRIC_TRIM_STYLE,
                      fontSize: '25px',
                      fontWeight: 400,
                    }}
                    className="ml-[2px] font-legend font-normal text-[#FFFFFF]/85 tabular-nums"
                  >
                    /{displayPlayer.ammoReserve}
                  </span>
                </div>
              )}
            </div>

            {/* BOTTOM: Exact 330x43 HP - Name - Flag Row (Black behind layer, Red HP-loss ghost bar, CT/T Gradient live HP bar, 30px White HP & Name, 26x16 Flag) */}
            <div
              data-testid="focused-player-nameplate"
              data-flag-visible={String(isFlagDisplayed)}
              style={{
                width: `${FOCUSED_CARD_WIDTH_PX}px`,
                height: `${FOCUSED_NAMEPLATE_HEIGHT_PX}px`,
                transition: 'none',
                animation: 'none',
              }}
              className="relative flex shrink-0 items-center overflow-hidden rounded-t-none rounded-b-[5px] border-0 shadow-none"
            >
              {/* Layer 0: Black Behind Layer */}
              <div
                data-testid="focused-player-hp-bg"
                aria-hidden="true"
                style={{
                  backgroundColor: hexWithOpacityPct(
                    hudTheme.cardSurfaceColor,
                    hudTheme.focusedCardBgOpacity,
                    1,
                  ),
                  position: 'absolute',
                  inset: 0,
                  zIndex: 0,
                }}
                className="pointer-events-none"
              />

              {/* Layer 1: Red HP-Loss Ghost Damage Bar (hidden on respawn/heal/switch) */}
              <div
                data-testid="focused-player-hp-ghost"
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  width: '100%',
                  transform: `scaleX(${hpPercent / 100})`,
                  transformOrigin: 'left center',
                  backgroundColor: hudTheme.damageColor,
                  opacity: isPlayerSwitched || isHpIncreasing || hpPercent === 0 ? 0 : 1,
                  transition:
                    isPlayerSwitched || isHpIncreasing || hpPercent === 0
                      ? 'none'
                      : HP_GHOST_TRANSITION,
                  zIndex: 1,
                }}
                className="pointer-events-none"
              />

              {/* Layer 2: Live Draining CT / T Gradient HP Bar */}
              <div
                data-testid="focused-player-hp-bar"
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  width: '100%',
                  transform: `scaleX(${hpPercent / 100})`,
                  transformOrigin: 'left center',
                  background: sideGradient,
                  transition: isPlayerSwitched
                    ? 'none'
                    : isHpIncreasing
                      ? `transform 280ms ${HUD_CUBIC_OUT}`
                      : `transform 160ms ${HUD_CUBIC_OUT}`,
                  zIndex: 2,
                }}
                className="pointer-events-none"
              />

              {/* Layer 3: Flashbang Blind Overlay */}
              {flashOpacity > 0 && (
                <div
                  data-testid="focused-player-flash-overlay"
                  style={{ opacity: flashOpacity }}
                  className={`pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-white/95 transition-opacity ${
                    isFlashIncreasing ? 'duration-[80ms] ease-out' : 'duration-[120ms] linear'
                  }`}
                >
                  <img
                    src="/icons/flashbang_assist.svg"
                    alt="Player Blinded"
                    className="h-7 w-7 object-contain brightness-0"
                  />
                </div>
              )}

              {/* Layer 4: Foreground Flag (26x16, left) - Name (30px ESL Legend) - HP (30px ESL Legend, right corner), vertically centered */}
              <div
                data-testid="focused-player-bottom-bar"
                className="relative z-10 flex h-full w-full items-center gap-[8px] px-[10px]"
              >
                {isFlagDisplayed && (
                  <PlayerFlag
                    countryCode={playerCountryRaw}
                    onImageError={() => setFailedFlagUrl(resolvedFlagUrl)}
                    className="relative z-10 h-[16px] w-[26px] shrink-0 self-center"
                    testId="focused-player-flag"
                  />
                )}

                <div className="flex h-full min-w-0 flex-1 items-center overflow-visible">
                  <SquareWarpText
                    text={displayPlayer.alias}
                    align="left"
                    availableWidthPx={nameAvailableWidthPx}
                    sidePaddingPx={0}
                    testId="focused-player-alias"
                    containerClassName="h-full w-full items-center overflow-visible"
                    style={{
                      ...ZERO_METRIC_TRIM_STYLE,
                      color: '#FFFFFF',
                      fontSize: '30px',
                      textAlign: 'left',
                      transition: 'none',
                      animation: 'none',
                    }}
                    className="font-legend font-bold tracking-[0.02em] text-[#FFFFFF]"
                    innerClassName="optical-legend overflow-visible"
                  />
                </div>

                <span
                  data-testid="focused-player-hp-value"
                  style={{
                    ...ZERO_METRIC_TRIM_STYLE,
                    fontSize: '30px',
                    width: '52px',
                    minWidth: '52px',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                  className="ml-auto flex shrink-0 items-center justify-end font-legend font-bold text-[#FFFFFF] tabular-nums"
                >
                  {displayPlayer.isAlive ? displayPlayer.hp : 0}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    </HudComponentAnchor>
  );
}
