import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { User } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import type { NormalizedPlayer } from '../../utils/gsiDataHandler';
import { computeFlashOpacity } from '../../utils/stagexLogic';
import {
  resolvePlayerUtilityLoadout,
  resolvePlayerZeusState,
  resolveSidebarGrenadeActiveState,
} from '../../utils/sidebarWeapons';
import { resolveVpkIconFilename } from '../../utils/vpkIcons';
import { PlayerAvatar, TeamLogoAccentPlaceholder } from '../shared/PlayerAvatar';
import { SquareWarpText } from '../shared/SquareWarpText';
import { UploadedWeaponIcon } from '../shared/UploadedWeaponIcon';
import {
  AssistsHandshakeIcon,
  DeathsEliminationIcon,
  HudSvgMaskIcon,
  KillsReticleIcon,
  resolveKdaIconColor,
} from '../shared/KdaBroadcastIcons';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../utils/logoColorMode';
import {
  buildTeamArtworkGradientMapTables,
  hexWithOpacityPct,
  resolveHudTheme,
  resolveThemedSideColors,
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
import { useHudWindowBackground } from '../../utils/hudBgLoader';

// Figma layout spec: 1920x1080 canvas (sleeker 100px mainbar, no full name)
// Outer bounds: x=604..1315 (w=711), y=812..978 (h=166, bottom=102)
//   #avatar:     rx=0,   ry=0,  w=179, h=166 (no border, sharp 0px corners, rgba(0,0,0,0.8) bg for uploaded avatars)
//   #mainbar_bg: rx=179, ry=66, w=532, h=100 (sharp 0px corners)
//     #LOGOHEADER:           mx=0,   my=0,  w=60,  h=60
//     #IGN:                  mx=70,  my=7,  font=ESL Legend 34px bold
//     #Killcrosshairring:    mx=65,  my=40, w=20,  h=20
//     #KILL:                 mx=89,  my=40, font=ESL Legend 26px
//     #Assisthandshake:      mx=123, my=40, w=30,  h=20
//     #ASSIST:               mx=157, my=40, font=ESL Legend 26px
//     #Deathskull/X:         mx=191, my=40, w=20,  h=20
//     #DEATH:                mx=215, my=40, font=ESL Legend 26px
//     #adr:                  mx=268, my=40, font=Calps Sans 22px
//     #ADRNUM:               mx=303, my=40, font=ESL Legend 26px
//     #HP:                   mx=0..41, my=69, font=ESL Legend 30px
//     #health.svg:           mx=45,  my=72, w=17,  h=17
//     #healthbar:            mx=67,  my=69, w=246, h=22
//     #equipmentrowboundary: mx=369, my=10, minW=73, h=20
//     #utilityrowboundary:   mx=369, my=39, w=163, h=22
//     #reservebullet:        mx=369, my=74, w=16,  h=15
//     #remaininggunbullet:   mx=391, my=69, font=ESL Legend 30px
//     #reservegunbullet:     mx=416, my=77, font=ESL Legend 16px

export const FOCUSED_CARD_WIDTH_PX = 711;
export const FOCUSED_AVATAR_WIDTH_PX = 179;
export const FOCUSED_AVATAR_HEIGHT_PX = 166;
export const FOCUSED_AVATAR_BORDER_PX = 0;
export const FOCUSED_NAMEPLATE_WIDTH_PX = 532;
export const FOCUSED_NAMEPLATE_HEIGHT_PX = 100;
export const FOCUSED_CARD_BOTTOM_MARGIN_PX = 102;

const FOCUSED_UPLOADED_AVATAR_BG_HEX = '#000000';
const FOCUSED_UPLOADED_AVATAR_BG_OPACITY = 0.8;
const FOCUSED_NAME_MAX_WIDTH_PX = 290;
const HP_GHOST_HOLD_MS = 1000;
const HP_GHOST_TRANSITION = `transform 320ms ${HUD_CUBIC_OUT} ${HP_GHOST_HOLD_MS}ms`;

const ZERO_METRIC_TRIM_STYLE: React.CSSProperties = {
  lineHeight: 1,
  padding: 0,
  margin: 0,
  textBoxTrim: 'none',
};

/**
 * Exact ESL Legend optical cap-height crop matching src/index.css (.optical-legend).
 * Avoids Chromium's no-op text-box-trim on inline-flex boxes so 30px -> ~22.2px (flush
 * with the 22px healthbar) and 26px -> ~19.2px (flush with the 20px K/A/D icons).
 */
function legendGlyphStyle(fontSizePx: number): React.CSSProperties {
  return {
    display: 'block',
    fontSize: `${fontSizePx}px`,
    lineHeight: 1,
    padding: 0,
    margin: 0,
    marginTop: '-0.14em',
    marginBottom: '-0.12em',
    textBoxTrim: 'none',
    fontVariantNumeric: 'tabular-nums',
  };
}

const CALPS_OPTICAL_STYLE: React.CSSProperties = {
  display: 'block',
  lineHeight: 1,
  padding: 0,
  margin: 0,
  marginTop: '-0.1em',
  marginBottom: '-0.12em',
  textBoxTrim: 'none',
};

function resolveTileContrastTextColor(hexColor: string): string {
  const clean = hexColor.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return '#FFFFFF';
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.58 ? '#0B0E14' : '#FFFFFF';
}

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
  const { live, normalizedHud, branding, teams, players, matchConfig, overlayFlags } = useStageX();
  const embedded = useHudEmbedded();
  const {
    demoCardsEnabled,
    demoPhasePreview,
    demoFocusedSteamId,
    demoFlashValue,
    demo1v1Enabled,
    clutch1v1Latch,
    isObsMode,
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
  const [teamLogoFailed, setTeamLogoFailed] = useState(false);
  const [avatarAnalysis, setAvatarAnalysis] = useState<AvatarFramingAnalysis | null>(null);
  const avatarImgRef = useRef<HTMLImageElement | null>(null);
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

  const sideTeamMeta = displayPlayer
    ? displayPlayer.teamSide === normalizedHud.teamA.side
      ? normalizedHud.teamA.meta
      : normalizedHud.teamB.meta
    : null;
  const isNeutralSideMeta =
    sideTeamMeta?.id === 'neutral-team-a' || sideTeamMeta?.id === 'neutral-team-b';
  const focusedTeamMeta =
    isNeutralSideMeta && displayPlayer?.teamId
      ? teams.find((t) => t.id === displayPlayer.teamId) ?? sideTeamMeta
      : sideTeamMeta;

  useEffect(() => {
    setTeamLogoFailed(false);
  }, [focusedTeamMeta?.logoUrl]);

  const focusedPlaceholderFallback = overlayFlags.focusedPlaceholderFallback ?? 'SILHOUETTE';
  const focusedCardOpacity = hudTheme.focusedCardBgOpacity / 100;
  const masterHudBgUrl = branding.masterHudBgUrl;
  const filterInstanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ctArtworkFilterId = `stagex-focus-artwork-ct-${filterInstanceId}`;
  const tArtworkFilterId = `stagex-focus-artwork-t-${filterInstanceId}`;
  const ctArtworkTables = useMemo(
    () => buildTeamArtworkGradientMapTables('CT', hudTheme),
    [hudTheme],
  );
  const tArtworkTables = useMemo(
    () => buildTeamArtworkGradientMapTables('T', hudTheme),
    [hudTheme],
  );
  const mainBarBgWindow = useHudWindowBackground({
    fallbackColor: hudTheme.cardSurfaceColor,
    masterHudBgUrl,
    watchDeps: [
      isCardVisible,
      focusedTrigger.isConcealed,
      displayPlayer?.steamId64 ?? '',
      replayMinimalMode,
    ],
    pauseMeasure: !isCardVisible || focusedTrigger.isConcealed,
  });
  const avatarBgWindow = useHudWindowBackground({
    fallbackColor: FOCUSED_UPLOADED_AVATAR_BG_HEX,
    masterHudBgUrl,
    watchDeps: [
      isCardVisible,
      focusedTrigger.isConcealed,
      displayPlayer?.steamId64 ?? '',
      displayPlayer?.avatarUrl ?? '',
      avatarFailed,
      isVdoCamActive,
      focusedPlaceholderFallback,
      replayMinimalMode,
    ],
    pauseMeasure: !isCardVisible || focusedTrigger.isConcealed || isVdoCamActive,
  });

  if (!displayPlayer) {
    return (
      <HudComponentAnchor anchor="bottom-center" zIndex={30}>
        <div
          style={{
            bottom: `${FOCUSED_CARD_BOTTOM_MARGIN_PX}px`,
            width: `${FOCUSED_CARD_WIDTH_PX}px`,
            height: `${FOCUSED_AVATAR_HEIGHT_PX}px`,
            display: 'none',
          }}
          className="pointer-events-none absolute left-1/2 z-30 -translate-x-1/2"
        >
          <div
            style={{
              width: `${FOCUSED_AVATAR_WIDTH_PX}px`,
              height: `${FOCUSED_AVATAR_HEIGHT_PX}px`,
            }}
            className="relative"
          >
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

  const isCt = displayPlayer.teamSide === 'CT';
  const statAccentColor = resolveKdaIconColor(isCt);
  const sideGradient = resolveThemedSideVerticalGradient(displayPlayer.teamSide, hudTheme);
  const focusedSideColor = resolveThemedSideColors(displayPlayer.teamSide, hudTheme).bottom;
  const focusedAvatarAccentColor = isCt ? hudTheme.ctTopColor : hudTheme.tTopColor;
  const focusedLogoHeaderBg = resolveTeamLogoBgColor(focusedTeamMeta, focusedSideColor);
  const focusedLogoTagTextColor = resolveTileContrastTextColor(focusedLogoHeaderBg);
  const focusedTeamLogoFilter = getLogoColorFilter(
    focusedTeamMeta?.logoColorMode ?? overlayFlags.mapsPanelLogoMode,
  );
  const focusedAvatarImgStyle = computeFocusedAvatarImgStyle(
    avatarAnalysis,
    FOCUSED_AVATAR_WIDTH_PX,
    FOCUSED_AVATAR_HEIGHT_PX,
    displayPlayer.avatarFraming,
  );
  const flashOpacity = computeFlashOpacity(currentFlashed);

  const cleanWeapon = resolveVpkIconFilename(displayPlayer.activeWeapon);
  const showAmmo =
    !NO_AMMO_KEYS.has(cleanWeapon) &&
    !cleanWeapon.includes('knife') &&
    !cleanWeapon.includes('grenade');

  const zeusState = resolvePlayerZeusState(displayPlayer.weapons, displayPlayer.activeWeapon);
  const hasObjectiveIcon = isCt ? displayPlayer.hasDefuseKit : displayPlayer.hasBomb;
  const isObjectiveActive = isCt ? false : cleanWeapon === 'c4' || cleanWeapon === 'planted_c4';
  const hasArmorIcon = displayPlayer.isAlive && displayPlayer.armor > 0;
  const hasAnyEquipment = hasArmorIcon || hasObjectiveIcon || zeusState.hasZeus;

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

  const deathIconSrc =
    overlayFlags.broadcastEdition === 'CHINA' ? '/x.svg' : '/icons/elimination.svg';
  const activeArtworkFilterId = isCt ? ctArtworkFilterId : tArtworkFilterId;
  const activeArtworkFilterStyle: React.CSSProperties = {
    filter: `url(#${activeArtworkFilterId})`,
  };
  const teamShortTag = focusedTeamMeta?.displayShortName || focusedTeamMeta?.shortName || '';
  const displayedHp = displayPlayer.isAlive ? displayPlayer.hp : 0;
  const displayedAdr = Math.round(displayPlayer.adr ?? 0);

  return (
    <HudComponentAnchor anchor="bottom-center" zIndex={30}>
      <div
        data-testid="hud-focused-player"
        data-focused-steamid={displayPlayer.steamId64}
        style={{
          bottom: `${FOCUSED_CARD_BOTTOM_MARGIN_PX}px`,
          width: `${FOCUSED_CARD_WIDTH_PX}px`,
        }}
        className="stagex-focused-player-wrapper pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 select-none"
      >
        {/* Perceptual Rec. 709 sRGB SVG Gradient-Map Filters for exact CT / T Focus Card artwork colorization */}
        <svg
          aria-hidden="true"
          width="0"
          height="0"
          focusable="false"
          style={{
            position: 'absolute',
            width: 0,
            height: 0,
            overflow: 'hidden',
            pointerEvents: 'none',
          }}
        >
          <defs>
            <filter
              id={ctArtworkFilterId}
              x="0%"
              y="0%"
              width="100%"
              height="100%"
              colorInterpolationFilters="sRGB"
            >
              <feColorMatrix
                type="matrix"
                values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0"
              />
              <feComponentTransfer>
                <feFuncR type="table" tableValues={ctArtworkTables.tableR} />
                <feFuncG type="table" tableValues={ctArtworkTables.tableG} />
                <feFuncB type="table" tableValues={ctArtworkTables.tableB} />
              </feComponentTransfer>
            </filter>
            <filter
              id={tArtworkFilterId}
              x="0%"
              y="0%"
              width="100%"
              height="100%"
              colorInterpolationFilters="sRGB"
            >
              <feColorMatrix
                type="matrix"
                values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0"
              />
              <feComponentTransfer>
                <feFuncR type="table" tableValues={tArtworkTables.tableR} />
                <feFuncG type="table" tableValues={tArtworkTables.tableG} />
                <feFuncB type="table" tableValues={tArtworkTables.tableB} />
              </feComponentTransfer>
            </filter>
          </defs>
        </svg>
        {/* Choreography wrapper (animates on component toggle/trigger; zero flicker on player switches) */}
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
            width: `${FOCUSED_CARD_WIDTH_PX}px`,
          }}
        >
          {/* Outer Focus Card: exact 711x166, bottom-aligned row of #avatar (179x166) + #mainbar_bg (532x100) */}
          <div
            data-testid="focused-player-static-shell"
            data-visible={String(isCardVisible)}
            style={{
              display: isCardVisible ? 'flex' : 'none',
              width: `${FOCUSED_CARD_WIDTH_PX}px`,
              height: `${FOCUSED_AVATAR_HEIGHT_PX}px`,
              transition: 'none',
              animation: 'none',
            }}
            className="relative flex-row items-end overflow-hidden rounded-none shadow-none"
          >
            {/* LEFT: #avatar (179x166, sharp 0px corners, no stroke) */}
            <div
              data-testid="focused-player-cam-box"
              data-preview-mode={String(embedded)}
              data-fallback-mode={focusedPlaceholderFallback}
              data-vdo-active={String(isVdoCamActive)}
              style={{
                width: `${FOCUSED_AVATAR_WIDTH_PX}px`,
                height: `${FOCUSED_AVATAR_HEIGHT_PX}px`,
                background: 'transparent',
                backgroundColor: 'transparent',
              }}
              className="relative shrink-0 overflow-hidden rounded-none bg-transparent shadow-none"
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
                  style={{ backgroundColor: 'transparent' }}
                  className="relative h-full w-full overflow-hidden rounded-none"
                >
                  <div
                    ref={avatarBgWindow.ref}
                    data-testid="focused-player-avatar-artwork-bg"
                    data-artwork-colorized={
                      avatarBgWindow.isMasterActive ? (isCt ? 'CT' : 'T') : 'none'
                    }
                    aria-hidden="true"
                    style={{
                      ...avatarBgWindow.style,
                      opacity: avatarBgWindow.isMasterActive
                        ? focusedCardOpacity
                        : FOCUSED_UPLOADED_AVATAR_BG_OPACITY,
                      ...(avatarBgWindow.isMasterActive ? activeArtworkFilterStyle : {}),
                    }}
                    className="pointer-events-none absolute inset-0 z-0"
                  />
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
                      transition: `opacity 450ms ${HUD_CUBIC_EASE}, filter 450ms ${HUD_CUBIC_EASE}`,
                    }}
                    className={
                      focusedAvatarImgStyle.position === 'absolute'
                        ? 'z-10 block'
                        : 'relative z-10 block h-full w-full'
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
                    className="pointer-events-none absolute inset-0 z-20"
                  />
                </div>
              ) : !isVdoCamActive && focusedPlaceholderFallback === 'TEAM_LOGO' ? (
                <div
                  data-testid="focused-player-fallback-box"
                  style={{ backgroundColor: 'rgba(0, 0, 0, 0.8)' }}
                  className="relative h-full w-full overflow-hidden rounded-none"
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
                      accentColor={focusedLogoHeaderBg}
                      logoFilter={focusedTeamLogoFilter}
                      teamShortName={teamShortTag}
                      alt={focusedTeamMeta?.name || displayPlayer.alias}
                      className="h-full w-full"
                      logoClassName="h-[58%] w-[58%] max-h-[96px] max-w-[120px]"
                      tagClassName="text-[28px]"
                    />
                  </div>
                </div>
              ) : !isVdoCamActive && focusedPlaceholderFallback === 'SILHOUETTE' ? (
                <div
                  data-testid="focused-player-fallback-box"
                  style={{ backgroundColor: 'transparent' }}
                  className="relative h-full w-full overflow-hidden rounded-none"
                >
                  <div
                    ref={avatarBgWindow.ref}
                    data-testid="focused-player-avatar-artwork-bg"
                    data-artwork-colorized={
                      avatarBgWindow.isMasterActive ? (isCt ? 'CT' : 'T') : 'none'
                    }
                    aria-hidden="true"
                    style={{
                      ...avatarBgWindow.style,
                      opacity: avatarBgWindow.isMasterActive
                        ? focusedCardOpacity
                        : FOCUSED_UPLOADED_AVATAR_BG_OPACITY,
                      ...(avatarBgWindow.isMasterActive ? activeArtworkFilterStyle : {}),
                    }}
                    className="pointer-events-none absolute inset-0 z-0"
                  />
                  <div
                    style={{
                      opacity: displayPlayer.isAlive ? 1 : 0.42,
                      filter: displayPlayer.isAlive ? 'none' : 'grayscale(1) brightness(0.75)',
                      transition: `opacity 450ms ${HUD_CUBIC_EASE}, filter 450ms ${HUD_CUBIC_EASE}`,
                    }}
                    className="relative z-10 h-full w-full"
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
                    className="pointer-events-none absolute inset-0 z-20"
                  />
                </div>
              ) : !isVdoCamActive && embedded ? (
                <div
                  data-testid="focused-player-cam-placeholder-icon"
                  aria-hidden="true"
                  style={{ backgroundColor: 'transparent' }}
                  className="relative flex h-full w-full items-center justify-center rounded-none text-white/20"
                >
                  <div
                    ref={avatarBgWindow.ref}
                    data-testid="focused-player-avatar-artwork-bg"
                    data-artwork-colorized={
                      avatarBgWindow.isMasterActive ? (isCt ? 'CT' : 'T') : 'none'
                    }
                    aria-hidden="true"
                    style={{
                      ...avatarBgWindow.style,
                      opacity: avatarBgWindow.isMasterActive
                        ? focusedCardOpacity
                        : FOCUSED_UPLOADED_AVATAR_BG_OPACITY,
                      ...(avatarBgWindow.isMasterActive ? activeArtworkFilterStyle : {}),
                    }}
                    className="pointer-events-none absolute inset-0 z-0"
                  />
                  <User className="relative z-10 h-[60px] w-[60px] stroke-[1.5]" />
                </div>
              ) : null}
            </div>

            {/* RIGHT: #mainbar_bg (532x100, sharp 0px corners, supports coordinate-locked Master HUD Artwork) */}
            <div
              data-testid="focused-player-nameplate"
              style={{
                width: `${FOCUSED_NAMEPLATE_WIDTH_PX}px`,
                height: `${FOCUSED_NAMEPLATE_HEIGHT_PX}px`,
                backgroundColor: 'transparent',
                transition: 'none',
                animation: 'none',
              }}
              className="relative shrink-0 overflow-hidden rounded-none border-0 shadow-none"
            >
              <div
                ref={mainBarBgWindow.ref}
                data-testid="focused-player-nameplate-bg"
                data-artwork-colorized={
                  mainBarBgWindow.isMasterActive ? (isCt ? 'CT' : 'T') : 'none'
                }
                aria-hidden="true"
                style={{
                  ...mainBarBgWindow.style,
                  opacity: focusedCardOpacity,
                  ...(mainBarBgWindow.isMasterActive ? activeArtworkFilterStyle : {}),
                }}
                className="pointer-events-none absolute inset-0 z-0"
              />
              <div className="relative z-10 h-full w-full">
              {/* #LOGOHEADER (60x60 team logo tile flush at top-left 0,0 with primary-colored bg matching TopScoreboard) */}
              <div
                data-testid="focused-player-team-logo"
                data-logo-bg={focusedLogoHeaderBg}
                style={{
                  left: '0px',
                  top: '0px',
                  width: '60px',
                  height: '60px',
                  backgroundColor: focusedLogoHeaderBg,
                }}
                className="pointer-events-none absolute flex items-center justify-center overflow-hidden rounded-none"
              >
                {focusedTeamMeta?.logoUrl && !teamLogoFailed ? (
                  <img
                    src={focusedTeamMeta.logoUrl}
                    alt={focusedTeamMeta.name || teamShortTag}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    onError={() => setTeamLogoFailed(true)}
                    style={focusedTeamLogoFilter ? { filter: focusedTeamLogoFilter } : undefined}
                    className="h-[42px] w-[42px] object-contain select-none"
                  />
                ) : teamShortTag ? (
                  <SquareWarpText
                    text={teamShortTag}
                    align="center"
                    availableWidthPx={60}
                    sidePaddingPx={5}
                    containerClassName="h-full w-full"
                    style={{ color: focusedLogoTagTextColor }}
                    className="font-legend text-[20px] font-bold uppercase leading-none tracking-normal"
                    innerClassName="optical-legend"
                  />
                ) : null}
              </div>

              {/* #IGN (mx=70, my=7..31, ESL Legend 34px bold uppercase; overflow-visible so Q tails & descenders never crop) */}
              <div
                style={{
                  left: '70px',
                  top: '7px',
                  width: `${FOCUSED_NAME_MAX_WIDTH_PX}px`,
                  height: '24px',
                }}
                className="pointer-events-none absolute flex items-center overflow-visible"
              >
                <SquareWarpText
                  text={displayPlayer.alias}
                  align="left"
                  availableWidthPx={FOCUSED_NAME_MAX_WIDTH_PX}
                  sidePaddingPx={0}
                  testId="focused-player-alias"
                  containerClassName="h-full w-full items-center overflow-visible"
                  style={{
                    ...ZERO_METRIC_TRIM_STYLE,
                    color: '#FFFFFF',
                    fontSize: '34px',
                    textAlign: 'left',
                    transition: 'none',
                    animation: 'none',
                  }}
                  className="font-legend text-[34px] font-bold tracking-[0.01em] text-[#FFFFFF] uppercase"
                  innerClassName="optical-legend"
                />
              </div>

              {/* Stats Row (y=918 -> my=40, h=20; flush with bottom of 60x60 #LOGOHEADER, midline my=50) */}
              {/* K: #Killcrosshairring (mx=65, 20x20) + #KILL (mx=89, 26px) */}
              <div
                data-testid="focused-player-kills"
                style={{ left: '65px', top: '40px', height: '20px' }}
                className="pointer-events-none absolute flex items-center gap-[4px] tabular-nums"
              >
                <KillsReticleIcon color={statAccentColor} sizePx={20} />
                <span
                  style={legendGlyphStyle(26)}
                  className="font-legend text-[26px] font-normal text-[#FFFFFF] tabular-nums"
                >
                  {displayPlayer.kills}
                </span>
              </div>

              {/* A: #Assisthandshake (mx=123, 30x20) + #ASSIST (mx=157, 26px) */}
              <div
                data-testid="focused-player-assists"
                style={{ left: '123px', top: '40px', height: '20px' }}
                className="pointer-events-none absolute flex items-center gap-[4px] tabular-nums"
              >
                <div className="flex h-[20px] w-[30px] shrink-0 items-center justify-center">
                  <AssistsHandshakeIcon color={statAccentColor} sizePx={26} />
                </div>
                <span
                  style={legendGlyphStyle(26)}
                  className="font-legend text-[26px] font-normal text-[#FFFFFF] tabular-nums"
                >
                  {displayPlayer.assists}
                </span>
              </div>

              {/* D: #Deathskull/X (mx=191, 20x20) + #DEATH (mx=215, 26px) */}
              <div
                data-testid="focused-player-deaths"
                style={{ left: '191px', top: '40px', height: '20px' }}
                className="pointer-events-none absolute flex items-center gap-[4px] tabular-nums"
              >
                <DeathsEliminationIcon
                  color={statAccentColor}
                  sizePx={20}
                  iconSrc={deathIconSrc}
                />
                <span
                  style={legendGlyphStyle(26)}
                  className="font-legend text-[26px] font-normal text-[#FFFFFF] tabular-nums"
                >
                  {displayPlayer.deaths}
                </span>
              </div>

              {/* ADR: #adr (mx=268, 22px Calps Sans) + #ADRNUM (mx=303, 26px ESL Legend) */}
              <div
                data-testid="focused-player-adr"
                style={{ left: '268px', top: '40px', height: '20px' }}
                className="pointer-events-none absolute flex items-end gap-[6px] tabular-nums"
              >
                <span
                  style={{
                    ...CALPS_OPTICAL_STYLE,
                    fontSize: '22px',
                    marginBottom: '-0.06em',
                    color: statAccentColor,
                  }}
                  className="font-calps text-[22px] font-normal"
                >
                  ADR
                </span>
                <span
                  style={legendGlyphStyle(26)}
                  className="font-legend text-[26px] font-normal text-[#FFFFFF] tabular-nums"
                >
                  {displayedAdr}
                </span>
              </div>

              {/* Bottom Health Row */}
              {/* #HP (mx=0..41, locked to healthbar band my=69..91, midline my=80) */}
              <div
                style={{
                  left: '0px',
                  top: '69px',
                  width: '41px',
                  height: '22px',
                }}
                className="pointer-events-none absolute flex items-center justify-end"
              >
                <span
                  data-testid="focused-player-hp-value"
                  style={legendGlyphStyle(30)}
                  className="font-legend text-[30px] font-normal text-[#FFFFFF] tabular-nums"
                >
                  {displayedHp}
                </span>
              </div>

              {/* #health.svg (mx=45, centered in healthbar band my=69..91 -> my=72) */}
              <div
                style={{ left: '45px', top: '69px', width: '17px', height: '22px' }}
                className="pointer-events-none absolute flex items-center justify-center"
              >
                <HudSvgMaskIcon
                  src="/icons/health.svg"
                  color="#D9D9D9"
                  widthPx={17}
                  heightPx={17}
                  testId="focused-player-health-icon"
                />
              </div>

              {/* #healthbar (mx=67, my=69, w=246, h=22, sharp 0px corners) */}
              <div
                data-testid="focused-player-hp-bg"
                style={{
                  left: '67px',
                  top: '69px',
                  width: '246px',
                  height: '22px',
                  backgroundColor: 'rgba(255, 255, 255, 0.16)',
                }}
                className="pointer-events-none absolute overflow-hidden rounded-none"
              >
                {/* Red HP-Loss Ghost Damage Bar (hidden on respawn/heal/switch) */}
                <div
                  data-testid="focused-player-hp-ghost"
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: 0,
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
                />
                {/* Live Draining CT / T Gradient HP Bar */}
                <div
                  data-testid="focused-player-hp-bar"
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: 0,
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
                />
              </div>

              {/* Right Column: #equipmentrowboundary (mx=369, my=10, minW=73, h=20) */}
              {hasAnyEquipment && (
                <div
                  data-testid="focused-player-equipment-row"
                  style={{
                    left: '369px',
                    top: '10px',
                    minWidth: '73px',
                    maxWidth: '163px',
                    height: '20px',
                  }}
                  className="pointer-events-none absolute flex items-center justify-start gap-[6px]"
                >
                  {hasArmorIcon && (
                    <HudSvgMaskIcon
                      src={
                        displayPlayer.helmet
                          ? '/icons/kevlar-helmet.svg'
                          : '/icons/kevlar.svg'
                      }
                      color="#D9D9D9"
                      widthPx={17}
                      heightPx={18}
                      testId="focused-player-armor-icon"
                      dataAttributes={{
                        'data-armor-state': displayPlayer.helmet ? 'helmet' : 'kevlar',
                      }}
                    />
                  )}
                  {hasObjectiveIcon && (
                    <UploadedWeaponIcon
                      weaponKey={isCt ? 'defusekit' : 'c4'}
                      isActive={isObjectiveActive || isCt}
                      tintColor={isObjectiveActive ? '#FFFFFF' : '#D9D9D9'}
                      style={{
                        height: '18px',
                        width: '18px',
                        opacity: isCt ? 1 : isObjectiveActive ? 1 : 0.85,
                      }}
                    />
                  )}
                  {zeusState.hasZeus && (
                    <UploadedWeaponIcon
                      weaponKey="zeusx27"
                      isActive={zeusState.isZeusActive}
                      tintColor={zeusState.isZeusActive ? '#FFFFFF' : '#D9D9D9'}
                      style={{
                        height: '18px',
                        width: 'auto',
                        maxWidth: '22px',
                        opacity: zeusState.isZeusActive ? 1 : 0.72,
                      }}
                    />
                  )}
                </div>
              )}

              {/* Right Column: #utilityrowboundary (mx=369, my=39, w=163, h=22) */}
              {carriedUtilities.length > 0 && (
                <div
                  data-testid="focused-player-utility-row"
                  style={{
                    left: '369px',
                    top: '39px',
                    width: '163px',
                    height: '22px',
                  }}
                  className="pointer-events-none absolute flex items-center justify-start gap-[6px]"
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
                          opacity: util.isActive ? 1 : 0.78,
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Right Column: Ammo locked to healthbar band (mx=369, my=69..91, midline my=80) */}
              {showAmmo && (
                <div
                  data-testid="focused-player-ammo"
                  style={{
                    left: '369px',
                    top: '69px',
                    height: '22px',
                  }}
                  className="pointer-events-none absolute flex items-center tabular-nums"
                >
                  {/* Exact #reservebullet SVG geometry (16x15 at mx=369, my=74) */}
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="15"
                    viewBox="0 0 16 15"
                    fill="none"
                    className="mr-[6px] shrink-0"
                  >
                    <rect x="0" y="0" width="11" height="3" fill="#D9D9D9" />
                    <rect x="0" y="4" width="10" height="3" fill="#D9D9D9" />
                    <rect x="0" y="8" width="9" height="3" fill="#D9D9D9" />
                    <rect x="0" y="12" width="8" height="3" fill="#D9D9D9" />
                    <path d="M16 1.5L11 3V0L16 1.5Z" fill="#D9D9D9" />
                    <path d="M15 5.5L10 7V4L15 5.5Z" fill="#D9D9D9" />
                    <path d="M14 9.5L9 11V8L14 9.5Z" fill="#D9D9D9" />
                    <path d="M13 13.5L8 15V12L13 13.5Z" fill="#D9D9D9" />
                  </svg>

                  <div className="flex h-[22px] items-end gap-[4px]">
                    <span
                      data-testid="focused-player-ammo-clip"
                      style={legendGlyphStyle(30)}
                      className="font-legend text-[30px] font-normal text-[#FFFFFF] tabular-nums"
                    >
                      {displayPlayer.ammoClip}
                    </span>
                    <span
                      data-testid="focused-player-ammo-reserve"
                      style={legendGlyphStyle(16)}
                      className="font-legend text-[16px] font-normal text-[#FFFFFF]/85 tabular-nums"
                    >
                      / {displayPlayer.ammoReserve}
                    </span>
                  </div>
                </div>
              )}

              {/* Flashbang Blind Overlay */}
              {flashOpacity > 0 && (
                <div
                  data-testid="focused-player-flash-overlay"
                  style={{ opacity: flashOpacity }}
                  className={`pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-none bg-white/95 transition-opacity ${
                    isFlashIncreasing ? 'duration-[80ms] ease-out' : 'duration-[120ms] linear'
                  }`}
                >
                  <img
                    src="/icons/flashbang_assist.svg"
                    alt="Player Blinded"
                    className="h-9 w-9 object-contain brightness-0"
                  />
                </div>
              )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </HudComponentAnchor>
  );
}
