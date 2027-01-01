import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import { useHudTranslation } from '../../context/LanguageContext';
import { SquareWarpText } from '../shared/SquareWarpText';
import type { LiveGsiTelemetry, TeamSide, WorldVec3 } from '../../types/stagex';
import { MAP_DISPLAY_NAMES } from '../../utils/defaultData';
import { resolveVetoMapPickTeam } from '../../utils/mapVetoLogic';
import {
  MINIMAP_GRENADE_ICON_SVG_SIZE_HUD,
  MINIMAP_GRENADE_ICON_SVG_SIZE_STANDALONE,
  SMOKE_BLOOM_DURATION_MS,
  buildRadarPreviewShowcaseFrame,
  buildSmoothSvgTrailPath,
  computeFlameCentroid,
  computeSmokeBloomProgress,
  computeSmokeDissipationOpacity,
  computeSmokeRightWipeProgress,
  createInitialMinimapGrenadeTracker,
  purgeStaleMinimapGrenades,
  resolveDecoyVisualMeta,
  resolveFirebombVariant,
  resolveGrenadeTrailPoints,
  resolveProjectileTeamTint,
  resolveSmokeVisualMeta,
  stepMinimapGrenadeTracker,
  type MinimapGrenadeTrackerState,
} from '../../utils/minimapGrenades';
import {
  CT_TRACER_COLOR,
  MUZZLE_FLASH_COLOR,
  T_TRACER_COLOR,
  createInitialMinimapGunshotTracker,
  purgeExpiredMinimapGunshots,
  stepMinimapGunshotTracker,
  type MinimapGunshotTrackerState,
} from '../../utils/minimapGunshots';
import {
  createInitialMinimapDeathMarkerTracker,
  resolveDeathMarkerColor,
  stepMinimapDeathMarkerTracker,
  type MinimapDeathMarkerTrackerState,
} from '../../utils/minimapDeathMarkers';
import {
  computeMinimapHotZoneTransform,
  resolveMinimapPlayerCircleGeometry,
} from '../../utils/minimapAutoZoom';
import {
  advanceMinimapSmoothPlayers,
  advanceMinimapSmoothPoints,
  syncMinimapSmoothPlayers,
  syncMinimapSmoothPoints,
  type MinimapPlayerMotionInput,
  type MinimapSmoothPlayerState,
  type MinimapSmoothPointInput,
  type MinimapSmoothPointState,
} from '../../utils/minimapPlayerMotion';
import { HUD_EASE_OUT } from '../../utils/hudEasingPresets';
import {
  computeLookAngleDeg,
  computeRadarViewportFit,
  resolveEntityRadarLevel,
  resolveMapRadarConfig,
  worldRadiusToRadarPx,
  worldToRadarContainerPx,
  type RadarDeckLevel,
} from '../../utils/radarCalibration';
import type { NormalizedPlayer } from '../../utils/gsiDataHandler';
import {
  advanceVirtualTimescaleClock,
  clampHostTimescale,
  createVirtualTimescaleClock,
  resolveRadarHeaderMeta,
  scaleDurationMs,
} from '../../utils/stagexLogic';
import { useHudWindowBackground } from '../../utils/hudBgLoader';
import {
  DEFAULT_HUD_THEME_CONFIG,
  resolveHudTheme,
} from '../../utils/hudTheme';
import { resolveHudFonts } from '../../utils/hudFonts';
import { useHudFontsMetrics } from '../../utils/useHudFontsMetrics';
import {
  scheduleUnthrottledTimeout,
  subscribeUnthrottledInterval,
} from '../../utils/unthrottledTicker';

export interface BroadcastMinimapProps {
  /** Target pixel width of the radar container (default 349px for 1920x1080 HUD) */
  sizePx?: number;
  /** Optional maximum total pixel height (header + radar canvas) for tall maps in constrained viewports */
  maxHeightPx?: number;
  /** Override minimap mode ('CUSTOM' | 'CUTOUT'); defaults to overlayFlags.minimapMode ?? 'CUSTOM' */
  modeOverride?: 'CUSTOM' | 'CUTOUT';
  /** True when rendered on the standalone /minimap route */
  standalone?: boolean;
  /** Optional preview-only sample Molotov, Incendiary, and Decoy grenades when live GSI grenades are empty */
  previewUtilitySamples?: boolean;
  /** Pause master 1920x1080 coordinate measurement when parent wrapper is slid off-screen */
  pauseMasterBgMeasure?: boolean;
  /** Hide top "Playing on ... | Picked by ..." header bar so radar flushes with upper edge (Replay mode) */
  hideHeaderBar?: boolean;
  /** Optional map name override (e.g. Caster map selector preview) */
  mapOverride?: string;
  /** Force 'upper' or 'lower' radar deck on two-level maps (de_nuke, de_vertigo, de_train) */
  levelOverride?: RadarDeckLevel;
  /** Filter entities (players, grenades, deaths, gunshots, C4) to a specific vertical deck */
  levelFilter?: 'all' | RadarDeckLevel;
  /** Optional player roster override (e.g. Caster offline preview) */
  playersOverride?: NormalizedPlayer[];
  /** Optional C4 override (e.g. Caster offline preview) */
  c4Override?: { state: string; position?: WorldVec3 | null } | null;
  /** Optional click handler for player dots (used on Caster Desk to switch POV directly from radar) */
  onSelectPlayer?: (player: NormalizedPlayer) => void;
}

const SVG_VIEWBOX_SIZE = 1000;
const RADAR_C4_ICON_SIZE = 44;

export const BroadcastMinimap: React.FC<BroadcastMinimapProps> = ({
  sizePx = 349,
  maxHeightPx,
  modeOverride,
  standalone = false,
  previewUtilitySamples = false,
  pauseMasterBgMeasure = false,
  hideHeaderBar = false,
  mapOverride,
  levelOverride,
  levelFilter = 'all',
  playersOverride,
  c4Override,
  onSelectPlayer,
}) => {
  const {
    live,
    matchConfig,
    teams,
    hydratedTeamA,
    hydratedTeamB,
    webVetoRoom,
    overlayFlags,
    normalizedHud,
    branding,
    subscribeLiveTelemetry,
  } = useStageX();
  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);
  const hudFonts = useMemo(() => resolveHudFonts(branding), [branding]);
  const hudFontMetrics = useHudFontsMetrics(hudFonts);
  const mapHeaderBg = useHudWindowBackground({
    fallbackColor: hudTheme.mapInfoBgColor,
    masterHudBgUrl: branding.masterHudBgUrl,
    watchDeps: [pauseMasterBgMeasure, hideHeaderBar],
    pauseMeasure: pauseMasterBgMeasure,
    enabled: !standalone && !hideHeaderBar,
  });
  const svgInstanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const activeMode: 'CUSTOM' | 'CUTOUT' =
    modeOverride ?? overlayFlags.minimapMode ?? 'CUSTOM';

  const rawMapName = mapOverride || live.map.name || matchConfig.currentMapName || 'de_mirage';
  const sourcePlayers = playersOverride ?? normalizedHud.players1To10;
  const focusedZ =
    sourcePlayers.find((p) => p.isSpectated)?.position?.z ??
    normalizedHud.focusedPlayer?.position?.z;

  const radarConfig = useMemo(
    () => resolveMapRadarConfig(rawMapName, focusedZ, levelOverride),
    [rawMapName, focusedZ, levelOverride],
  );
  const {
    normalizedMapName: normalizedMap,
    imageUrl: radarAssetUrl,
    calibration,
    hasLowerDeck,
  } = radarConfig;

  const matchesLevelFilter = (pt: WorldVec3 | undefined | null): boolean => {
    if (!levelFilter || levelFilter === 'all' || !hasLowerDeck) return true;
    return resolveEntityRadarLevel(pt?.z, calibration) === levelFilter;
  };

  const mapDisplayName = (
    MAP_DISPLAY_NAMES[normalizedMap] ??
    normalizedMap.replace(/^de_/, '').toUpperCase()
  )
    .replace(/\s*\((?:lower|upper)\)\s*$/i, '')
    .replace(/_(?:lower|upper)$/i, '')
    .trim();

  const vetoMatchContext = useMemo(
    () => ({
      teamAId: matchConfig.teamAId,
      teamBId: matchConfig.teamBId,
      teamAMeta: hydratedTeamA.meta,
      teamBMeta: hydratedTeamB.meta,
      roomTeamAId: webVetoRoom?.teamA.id,
      roomTeamBId: webVetoRoom?.teamB.id,
    }),
    [
      matchConfig.teamAId,
      matchConfig.teamBId,
      hydratedTeamA.meta,
      hydratedTeamB.meta,
      webVetoRoom?.teamA.id,
      webVetoRoom?.teamB.id,
    ],
  );

  const headerMeta = useMemo(
    () => resolveRadarHeaderMeta(rawMapName, matchConfig.vetoSteps, teams, vetoMatchContext),
    [rawMapName, matchConfig.vetoSteps, teams, vetoMatchContext],
  );

  const toSvgCoords = (pt: WorldVec3 | undefined | null) => {
    if (!pt) return null;
    return worldToRadarContainerPx(
      pt.x,
      pt.y,
      calibration,
      SVG_VIEWBOX_SIZE,
      8,
      pt.z,
    );
  };

  const allAlivePlayers = useMemo(
    () =>
      sourcePlayers
        .filter((p) => p.isAlive && p.position)
        .sort((a, b) => (a.isSpectated === b.isSpectated ? 0 : a.isSpectated ? 1 : -1)),
    [sourcePlayers],
  );

  // Alive players filtered to this deck (when levelFilter is active) and sorted so spectated player renders on top
  const alivePlayers = useMemo(() => {
    if (!levelFilter || levelFilter === 'all' || !hasLowerDeck) {
      return allAlivePlayers;
    }
    return allAlivePlayers.filter(
      (p) => resolveEntityRadarLevel(p.position?.z, calibration) === levelFilter,
    );
  }, [allAlivePlayers, levelFilter, hasLowerDeck, calibration]);

  const usingPreviewUtilitySamples =
    previewUtilitySamples && normalizedHud.grenades.length === 0;

  const playerSideBySteamId = useMemo(() => {
    const map = new Map<string, TeamSide>();
    for (const p of sourcePlayers) {
      map.set(p.steamId64, p.teamSide);
    }
    if (usingPreviewUtilitySamples) {
      map.set('preview-ct', 'CT');
      map.set('preview-t', 'T');
    }
    return map;
  }, [sourcePlayers, usingPreviewUtilitySamples]);

  const rawC4State = c4Override ? c4Override.state : normalizedHud.c4.state;
  const rawC4Position = c4Override ? c4Override.position ?? null : normalizedHud.c4.position ?? null;
  const isC4PlantedOrDefusing =
    rawC4State === 'planted' || rawC4State === 'defusing';
  const isC4Planting = rawC4State === 'planting';
  const isC4Finished = rawC4State === 'defused' || rawC4State === 'exploded';

  // Detect alive Terrorist actively carrying weapon_c4 across either deck (reverts to T Amber once dropped or planted)
  const c4Carrier = useMemo(
    () =>
      isC4PlantedOrDefusing || isC4Finished
        ? null
        : allAlivePlayers.find((p) => p.teamSide === 'T' && p.hasBomb) ?? null,
    [allAlivePlayers, isC4PlantedOrDefusing, isC4Finished],
  );

  const c4WorldPosition: WorldVec3 | null = useMemo(() => {
    // Hide standalone radar C4 icon whenever an alive player is actively carrying the bomb
    if (c4Carrier && !isC4PlantedOrDefusing) {
      return null;
    }
    let candidate: WorldVec3 | null = null;
    if (isC4PlantedOrDefusing) {
      candidate = rawC4Position;
    } else if (!isC4Finished && !isC4Planting && rawC4Position) {
      candidate = rawC4Position;
    }
    if (!candidate) return null;
    if (levelFilter && levelFilter !== 'all' && hasLowerDeck) {
      if (resolveEntityRadarLevel(candidate.z, calibration) !== levelFilter) {
        return null;
      }
    }
    return candidate;
  }, [
    c4Carrier,
    isC4PlantedOrDefusing,
    isC4Finished,
    isC4Planting,
    rawC4Position,
    levelFilter,
    hasLowerDeck,
    calibration,
  ]);

  const c4SvgPos = toSvgCoords(c4WorldPosition);
  const isCutout = activeMode === 'CUTOUT';

  // Stateful tracker for once-per-ID flash/HE detonations and 450ms smoke bloom starts
  const grenadeTrackerRef = useRef<MinimapGrenadeTrackerState>(
    createInitialMinimapGrenadeTracker(),
  );
  const [trackerState, setTrackerState] = useState<MinimapGrenadeTrackerState>(
    grenadeTrackerRef.current,
  );
  // Stateful tracker for real-time firearm gunshots (120ms muzzle flash + 150ms directional tracer)
  const gunshotTrackerRef = useRef<MinimapGunshotTrackerState>(
    createInitialMinimapGunshotTracker(),
  );
  const [gunshotState, setGunshotState] = useState<MinimapGunshotTrackerState>(
    gunshotTrackerRef.current,
  );
  // Stateful round-scoped tracker for flat team-colored "X" death markers
  const deathMarkerTrackerRef = useRef<MinimapDeathMarkerTrackerState>(
    createInitialMinimapDeathMarkerTracker(),
  );
  const [deathMarkerState, setDeathMarkerState] = useState<MinimapDeathMarkerTrackerState>(
    deathMarkerTrackerRef.current,
  );
  const hostTimescale = clampHostTimescale(live.round.hostTimescale, 1);
  const virtualClockRef = useRef(
    createVirtualTimescaleClock(
      typeof performance !== 'undefined' ? performance.now() : Date.now(),
    ),
  );
  const readVirtualNowMs = () => {
    const realNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return advanceVirtualTimescaleClock(virtualClockRef.current, realNow, hostTimescale);
  };
  const [animNowMs, setAnimNowMs] = useState<number>(() => virtualClockRef.current.virtualMs);

  const isLowOverheadBroadcast =
    typeof window !== 'undefined' &&
    (() => {
      const params = new URLSearchParams(window.location.search);
      return params.get('overlay') === 'true' || params.get('obs') === 'true';
    })();

  useEffect(() => {
    if (usingPreviewUtilitySamples) return;
    const now = readVirtualNowMs();
    const prev = grenadeTrackerRef.current;
    const next = stepMinimapGrenadeTracker(
      prev,
      normalizedHud.grenades,
      normalizedHud.round.phase,
      now,
    );
    grenadeTrackerRef.current = next;
    const hasVisualGrenadeState = (st: typeof next) =>
      st.activeDetonations.length > 0 ||
      st.exitingSmokes.length > 0 ||
      st.exitingInfernos.length > 0 ||
      st.fadingTrails.length > 0 ||
      st.visibleAirborneFlashHe.length > 0 ||
      st.activeDecoys.length > 0 ||
      st.airborneById.size > 0 ||
      st.smokeBloomStartMsById.size > 0 ||
      st.prevActiveSmokes.size > 0 ||
      st.prevActiveInfernos.size > 0;
    if (hasVisualGrenadeState(prev) || hasVisualGrenadeState(next)) {
      setTrackerState(next);
      setAnimNowMs(now);
    }
  }, [normalizedHud.grenades, normalizedHud.round.phase, usingPreviewUtilitySamples, live.updatedAt, hostTimescale]);

  useEffect(() => {
    const now = readVirtualNowMs();
    const prev = gunshotTrackerRef.current;
    const next = stepMinimapGunshotTracker(
      prev,
      normalizedHud.players1To10,
      {
        mapName: normalizedHud.normalizedMapName,
        round: normalizedHud.map.round,
        ctScore: normalizedHud.map.ctScore,
        tScore: normalizedHud.map.tScore,
        roundPhase: normalizedHud.round.phase,
      },
      now,
    );
    gunshotTrackerRef.current = next;
    if (prev.activeGunshots.length > 0 || next.activeGunshots.length > 0) {
      setGunshotState(next);
      setAnimNowMs(now);
    }
  }, [
    normalizedHud.players1To10,
    normalizedHud.normalizedMapName,
    normalizedHud.map.round,
    normalizedHud.map.ctScore,
    normalizedHud.map.tScore,
    normalizedHud.round.phase,
    live.updatedAt,
    hostTimescale,
  ]);

  useEffect(() => {
    const now = readVirtualNowMs();
    const prev = deathMarkerTrackerRef.current;
    const next = stepMinimapDeathMarkerTracker(
      prev,
      normalizedHud.players1To10,
      {
        mapName: normalizedHud.normalizedMapName,
        mapPhase: normalizedHud.map.phase,
        round: normalizedHud.map.round,
        ctScore: normalizedHud.map.ctScore,
        tScore: normalizedHud.map.tScore,
        roundPhase: normalizedHud.round.phase,
      },
      now,
    );
    deathMarkerTrackerRef.current = next;
    if (
      prev.deathMarkers.length !== next.deathMarkers.length ||
      prev.nextSeq !== next.nextSeq
    ) {
      setDeathMarkerState(next);
    }
  }, [
    normalizedHud.players1To10,
    normalizedHud.normalizedMapName,
    normalizedHud.map.phase,
    normalizedHud.map.round,
    normalizedHud.map.ctScore,
    normalizedHud.map.tScore,
    normalizedHud.round.phase,
    live.updatedAt,
  ]);

  // Safety sweep timer guarantees completed 150ms gunshots are purged scaled by host_timescale
  useEffect(() => {
    if (gunshotState.activeGunshots.length === 0) return;
    const now = readVirtualNowMs();
    let maxRemainingVirtualMs = 0;
    for (const ev of gunshotState.activeGunshots) {
      const rem = ev.startedAtMs + ev.tracerDurationMs - now;
      if (rem > maxRemainingVirtualMs) maxRemainingVirtualMs = rem;
    }
    const delayMs = Math.max(16, scaleDurationMs(maxRemainingVirtualMs, hostTimescale) + 12);
    return scheduleUnthrottledTimeout(() => {
      const sweepNow = readVirtualNowMs();
      const { state: purgedShots, changed } = purgeExpiredMinimapGunshots(
        gunshotTrackerRef.current,
        sweepNow,
      );
      if (changed) {
        gunshotTrackerRef.current = purgedShots;
        setGunshotState(purgedShots);
        setAnimNowMs(sweepNow);
      }
    }, delayMs);
  }, [gunshotState.activeGunshots, hostTimescale]);

  const hasActiveSmokeBloom = useMemo(() => {
    for (const startedAt of trackerState.smokeBloomStartMsById.values()) {
      if (animNowMs - startedAt < SMOKE_BLOOM_DURATION_MS) return true;
    }
    return false;
  }, [trackerState.smokeBloomStartMsById, animNowMs]);

  const hasActiveAnimation =
    usingPreviewUtilitySamples ||
    trackerState.activeDetonations.length > 0 ||
    trackerState.exitingSmokes.length > 0 ||
    trackerState.exitingInfernos.length > 0 ||
    trackerState.fadingTrails.length > 0 ||
    hasActiveSmokeBloom ||
    trackerState.airborneById.size > 0 ||
    gunshotState.activeGunshots.length > 0;

  useEffect(() => {
    if (!hasActiveAnimation) return;

    const tick = () => {
      const now = readVirtualNowMs();
      if (!usingPreviewUtilitySamples) {
        const prev = grenadeTrackerRef.current;
        const { state: purged, changed } = purgeStaleMinimapGrenades(
          prev,
          normalizedHud.round.phase,
          now,
        );
        if (changed) {
          grenadeTrackerRef.current = purged;
          setTrackerState(purged);
        }
      }

      const { state: purgedShots, changed: shotsChanged } = purgeExpiredMinimapGunshots(
        gunshotTrackerRef.current,
        now,
      );
      if (shotsChanged) {
        gunshotTrackerRef.current = purgedShots;
        setGunshotState(purgedShots);
      }

      setAnimNowMs(now);
    };

    tick();
    return subscribeUnthrottledInterval(tick, isLowOverheadBroadcast ? 25 : 16);
  }, [hasActiveAnimation, usingPreviewUtilitySamples, normalizedHud.round.phase, hostTimescale, isLowOverheadBroadcast]);

  const previewShowcaseFrame = useMemo(
    () =>
      usingPreviewUtilitySamples
        ? buildRadarPreviewShowcaseFrame(calibration, animNowMs)
        : null,
    [usingPreviewUtilitySamples, calibration, animNowMs],
  );

  const rawEffectiveGrenades = previewShowcaseFrame
    ? previewShowcaseFrame.grenades
    : normalizedHud.grenades;

  const effectiveGrenades = useMemo(() => {
    if (!levelFilter || levelFilter === 'all' || !hasLowerDeck) {
      return rawEffectiveGrenades;
    }
    return rawEffectiveGrenades.filter((g) => {
      const refPt = g.position ?? g.flames?.[0];
      return resolveEntityRadarLevel(refPt?.z, calibration) === levelFilter;
    });
  }, [rawEffectiveGrenades, levelFilter, hasLowerDeck, calibration]);

  const effectiveAirborneFlashHe = useMemo(() => {
    const base = previewShowcaseFrame
      ? previewShowcaseFrame.grenades
          .filter((g): g is typeof g & { type: 'flash' | 'he'; position: WorldVec3 } =>
            (g.type === 'flash' || g.type === 'he') && Boolean(g.position),
          )
          .map((g) => ({
            id: g.id,
            type: g.type,
            position: g.position,
            velocity: g.velocity,
            ownerSteamId64: g.ownerSteamId64,
          }))
      : trackerState.visibleAirborneFlashHe;
    if (!levelFilter || levelFilter === 'all' || !hasLowerDeck) return base;
    return base.filter((g) => resolveEntityRadarLevel(g.position?.z, calibration) === levelFilter);
  }, [previewShowcaseFrame, trackerState.visibleAirborneFlashHe, levelFilter, hasLowerDeck, calibration]);

  const effectiveDecoys = useMemo(() => {
    const base = previewShowcaseFrame
      ? previewShowcaseFrame.grenades
          .filter((g): g is typeof g & { type: 'decoy'; position: WorldVec3 } =>
            g.type === 'decoy' && Boolean(g.position),
          )
          .map((g) => ({
            id: g.id,
            position: g.position,
            ownerSteamId64: g.ownerSteamId64,
            startedAtMs: 0,
          }))
      : trackerState.activeDecoys;
    if (!levelFilter || levelFilter === 'all' || !hasLowerDeck) return base;
    return base.filter((d) => resolveEntityRadarLevel(d.position?.z, calibration) === levelFilter);
  }, [previewShowcaseFrame, trackerState.activeDecoys, levelFilter, hasLowerDeck, calibration]);

  const effectiveDetonations = useMemo(() => {
    const base = previewShowcaseFrame
      ? previewShowcaseFrame.detonations
      : trackerState.activeDetonations;
    if (!levelFilter || levelFilter === 'all' || !hasLowerDeck) return base;
    return base.filter((ev) => resolveEntityRadarLevel(ev.position?.z, calibration) === levelFilter);
  }, [previewShowcaseFrame, trackerState.activeDetonations, levelFilter, hasLowerDeck, calibration]);

  const effectiveTrailsById = previewShowcaseFrame
    ? previewShowcaseFrame.trailsById
    : trackerState.airborneTrailsById;

  const effectiveFadingTrails = useMemo(() => {
    const base = previewShowcaseFrame
      ? previewShowcaseFrame.fadingTrails
      : trackerState.fadingTrails;
    if (!levelFilter || levelFilter === 'all' || !hasLowerDeck) return base;
    return base.filter((tr) => {
      const tip = tr.points[tr.points.length - 1];
      return resolveEntityRadarLevel(tip?.z, calibration) === levelFilter;
    });
  }, [previewShowcaseFrame, trackerState.fadingTrails, levelFilter, hasLowerDeck, calibration]);

  const smokeFullRadius = Math.max(
    30,
    worldRadiusToRadarPx(144, calibration, SVG_VIEWBOX_SIZE),
  );
  const infernoFlameRadius = Math.max(
    26,
    worldRadiusToRadarPx(110, calibration, SVG_VIEWBOX_SIZE),
  );

  // Permanent 1.0x centered full-map overview constants scaled for HUD (r=25) vs Standalone /minimap (r=16)
  const {
    circleRadius,
    slotFontSize,
    strokeWidth: playerStrokeWidth,
    triTipY,
    triBaseY,
    triHalfW,
    triStrokeWidth,
  } = resolveMinimapPlayerCircleGeometry(standalone);

  // Format ESL Cologne 2022 top-left map header: "Playing on [Map] | Picked by [Team]" / "Decider"
  // Always strip "(Lower)" / "(Upper)" / "_lower" / "_upper" suffixes cleanly
  const titleCaseMapName = useMemo(() => {
    const raw = (MAP_DISPLAY_NAMES[normalizedMap] ?? normalizedMap.replace(/^de_/, ''))
      .replace(/\s*\((?:lower|upper)\)\s*$/i, '')
      .replace(/_(?:lower|upper)$/i, '')
      .trim();
    return raw
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }, [normalizedMap]);

  const { hud, format } = useHudTranslation();
  const mapPickInfo = useMemo(() => {
    const resolved = resolveVetoMapPickTeam({
      mapName: rawMapName || normalizedMap,
      vetoSteps: matchConfig.vetoSteps,
      teams,
      matchContext: vetoMatchContext,
    });
    if (resolved.kind === 'NONE') {
      return { label: '', isDecider: false };
    }
    if (resolved.kind === 'DECIDER') {
      return { label: hud.minimap.decider, isDecider: true };
    }
    const picker = resolved.team;
    if (!picker) return { label: '', isDecider: false };
    const pickerName = (picker.name || picker.shortName || '').trim();
    return {
      label: pickerName ? format(hud.minimap.pickedBy, { team: pickerName }) : '',
      isDecider: false,
    };
  }, [
    rawMapName,
    normalizedMap,
    matchConfig.vetoSteps,
    teams,
    vetoMatchContext,
    hud.minimap.decider,
    hud.minimap.pickedBy,
    format,
  ]);

  const headerHeightPx = hideHeaderBar ? 0 : standalone ? 36 : 24;
  const headerTextClass = standalone ? 'text-[22px]' : 'calps-cap-115';
  const headerRadarGapPx = hideHeaderBar ? 0 : 8;
  const maxCanvasHeightPx =
    typeof maxHeightPx === 'number' && Number.isFinite(maxHeightPx)
      ? Math.max(120, maxHeightPx - headerHeightPx - headerRadarGapPx)
      : undefined;

  const viewportFit = useMemo(
    () => computeRadarViewportFit(rawMapName, sizePx, maxCanvasHeightPx, levelOverride),
    [rawMapName, sizePx, maxCanvasHeightPx, levelOverride],
  );

  const rawAutoZoom = useMemo(() => {
    const aliveSvgPoints = alivePlayers
      .map((p) => {
        const pt = toSvgCoords(p.position);
        if (!pt) return null;
        return {
          steamId64: p.steamId64,
          teamSide: p.teamSide,
          x: pt.x,
          y: pt.y,
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);
    const c4Svg = c4WorldPosition ? toSvgCoords(c4WorldPosition) : null;
    return computeMinimapHotZoneTransform({
      enabled: Boolean(overlayFlags.radarAutoZoom) && !isCutout,
      roundPhase: live.round.phase,
      alivePlayers: aliveSvgPoints,
      c4SvgPos: c4Svg,
      c4State: (rawC4State as 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded' | undefined),
      baseZoom: viewportFit.scale,
      baseTranslateXPx: viewportFit.translateXPx,
      baseTranslateYPx: viewportFit.translateYPx,
      maxZoom: overlayFlags.radarAutoZoomMax ?? 1.85,
      canvasWidthPx: viewportFit.widthPx,
      canvasHeightPx: viewportFit.heightPx,
    });
  }, [
    alivePlayers,
    c4WorldPosition,
    overlayFlags.radarAutoZoom,
    overlayFlags.radarAutoZoomMax,
    isCutout,
    live.round.phase,
    rawC4State,
    viewportFit.scale,
    viewportFit.translateXPx,
    viewportFit.translateYPx,
    viewportFit.widthPx,
    viewportFit.heightPx,
    calibration,
  ]);

  // Deadband hysteresis prevents 1px player steps from constantly restarting the 650ms
  // auto-zoom CSS transition and thrashing marker radii when radarAutoZoom is enabled.
  const stableAutoZoomRef = useRef<{
    viewportKey: string;
    result: typeof rawAutoZoom;
  } | null>(null);
  const autoZoomViewportKey = `${Boolean(overlayFlags.radarAutoZoom)}:${isCutout}:${viewportFit.widthPx}:${viewportFit.heightPx}:${viewportFit.scale.toFixed(4)}:${viewportFit.translateXPx.toFixed(1)}:${viewportFit.translateYPx.toFixed(1)}`;
  const prevStableZoom = stableAutoZoomRef.current;
  const shouldAdoptRawZoom =
    !prevStableZoom ||
    prevStableZoom.viewportKey !== autoZoomViewportKey ||
    !overlayFlags.radarAutoZoom ||
    prevStableZoom.result.isHotZoneActive !== rawAutoZoom.isHotZoneActive ||
    Math.abs(prevStableZoom.result.totalScale - rawAutoZoom.totalScale) >= 0.015 ||
    Math.abs(prevStableZoom.result.finalTranslateXPx - rawAutoZoom.finalTranslateXPx) >= 3 ||
    Math.abs(prevStableZoom.result.finalTranslateYPx - rawAutoZoom.finalTranslateYPx) >= 3;
  const autoZoom = shouldAdoptRawZoom ? rawAutoZoom : prevStableZoom.result;
  if (shouldAdoptRawZoom) {
    stableAutoZoomRef.current = { viewportKey: autoZoomViewportKey, result: rawAutoZoom };
  }

  const invViewportScale = (1 / viewportFit.scale) * autoZoom.markerScale;

  const containerWidthPx = isCutout ? sizePx : viewportFit.widthPx;
  const canvasHeightPx = isCutout ? sizePx : viewportFit.heightPx;
  const totalHeightPx = canvasHeightPx + headerHeightPx + headerRadarGapPx;

  const effectiveCircleRadius = circleRadius * invViewportScale;
  const effectiveSlotFontSize =
    slotFontSize * invViewportScale * hudFontMetrics.legend.effectiveScale;
  const effectivePlayerStrokeWidth =
    (1.5 / Math.max(1, viewportFit.widthPx)) * SVG_VIEWBOX_SIZE * invViewportScale;
  const spectatedWhiteRingSvgStroke =
    (1.75 / Math.max(1, viewportFit.widthPx)) * SVG_VIEWBOX_SIZE * invViewportScale;
  const effectiveTriTipY = triTipY * invViewportScale;
  const effectiveTriBaseY = triBaseY * invViewportScale;
  const effectiveTriHalfW = triHalfW * invViewportScale;
  const effectiveTriStrokeWidth = triStrokeWidth * invViewportScale;
  const effectiveC4IconSize = RADAR_C4_ICON_SIZE * invViewportScale;
  const screenPxToSvg =
    (SVG_VIEWBOX_SIZE / Math.max(1, viewportFit.widthPx)) * invViewportScale;
  const deathXHalfSvg = ((standalone ? 12 : 11) / 2) * screenPxToSvg;
  const deathXStrokeSvg = (standalone ? 2.5 : 2.25) * screenPxToSvg;
  const grenadeIconBaseSvg =
    (standalone
      ? MINIMAP_GRENADE_ICON_SVG_SIZE_STANDALONE
      : MINIMAP_GRENADE_ICON_SVG_SIZE_HUD) * invViewportScale;

  // True 60+ FPS frame-rate-independent imperative rAF interpolation engine for player markers,
  // directional pointers, spectated glow, and airborne grenades (zero CSS-transition restart jitter,
  // zero React re-renders per frame, fed directly by unthrottled 30-50Hz GSI telemetry).
  const smoothPlayersRef = useRef<Map<string, MinimapSmoothPlayerState>>(new Map());
  const smoothPlayerRoundKeyRef = useRef<string>('');
  const smoothGrenadesRef = useRef<Map<string, MinimapSmoothPointState>>(new Map());
  const smoothGrenadeRoundKeyRef = useRef<string>('');
  const playerGroupElsRef = useRef<Map<string, SVGGElement>>(new Map());
  const playerPointerElsRef = useRef<Map<string, SVGPolygonElement>>(new Map());
  const spectatedGlowElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const grenadeBadgeElsRef = useRef<Map<string, { el: HTMLDivElement; iconSizePx: number }>>(
    new Map(),
  );
  const motionRafIdRef = useRef<number | null>(null);
  const motionLastFrameMsRef = useRef<number>(0);
  const lastSyncedUpdatedAtRef = useRef<number>(0);

  const layoutMetricsRef = useRef({
    widthPx: viewportFit.widthPx,
    invViewportScale,
    hostTimescale,
  });
  layoutMetricsRef.current = {
    widthPx: viewportFit.widthPx,
    invViewportScale,
    hostTimescale,
  };

  const toSvgCoordsRef = useRef(toSvgCoords);
  toSvgCoordsRef.current = toSvgCoords;
  const matchesLevelFilterRef = useRef(matchesLevelFilter);
  matchesLevelFilterRef.current = matchesLevelFilter;
  const smoothContextMetaRef = useRef({
    normalizedMap,
    forceSnap: Boolean(previewShowcaseFrame),
    hasPlayersOverride: Boolean(playersOverride),
  });
  smoothContextMetaRef.current = {
    normalizedMap,
    forceSnap: Boolean(previewShowcaseFrame),
    hasPlayersOverride: Boolean(playersOverride),
  };

  const applySmoothTransformsToDom = useCallback(() => {
    const { widthPx, invViewportScale: curInvScale } = layoutMetricsRef.current;
    const svgToStage = widthPx / SVG_VIEWBOX_SIZE;

    smoothPlayersRef.current.forEach((st, steamId64) => {
      const groupEl = playerGroupElsRef.current.get(steamId64);
      if (groupEl) {
        groupEl.setAttribute('transform', `translate(${st.x.toFixed(2)}, ${st.y.toFixed(2)})`);
      }
      const pointerEl = playerPointerElsRef.current.get(steamId64);
      if (pointerEl) {
        pointerEl.setAttribute('transform', `rotate(${st.headingDeg.toFixed(2)})`);
      }
      const glowEl = spectatedGlowElsRef.current.get(steamId64);
      if (glowEl) {
        const stageX = st.x * svgToStage;
        const stageY = st.y * svgToStage;
        glowEl.style.transform = `translate3d(${stageX.toFixed(2)}px, ${stageY.toFixed(2)}px, 0) translate(-50%, -50%) scale(${curInvScale.toFixed(4)})`;
      }
    });

    grenadeBadgeElsRef.current.forEach((meta, grenadeId) => {
      const pt = smoothGrenadesRef.current.get(grenadeId);
      if (!pt) return;
      const gx = pt.x * svgToStage - meta.iconSizePx / 2;
      const gy = pt.y * svgToStage - meta.iconSizePx / 2;
      meta.el.style.transform = `translate3d(${gx.toFixed(2)}px, ${gy.toFixed(2)}px, 0)`;
    });
  }, []);

  const ensureMotionLoopRunning = useCallback(() => {
    if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') {
      return;
    }
    if (motionRafIdRef.current !== null) return;
    motionLastFrameMsRef.current =
      typeof performance !== 'undefined' ? performance.now() : Date.now();

    const stepFrame = (frameNowMs: number) => {
      motionRafIdRef.current = null;
      const prevMs = motionLastFrameMsRef.current || frameNowMs;
      const dtMs = Math.max(0, frameNowMs - prevMs);
      motionLastFrameMsRef.current = frameNowMs;

      const scale = layoutMetricsRef.current.hostTimescale;
      const playersMoving = advanceMinimapSmoothPlayers(smoothPlayersRef.current, dtMs, scale);
      const grenadesMoving = advanceMinimapSmoothPoints(smoothGrenadesRef.current, dtMs, scale);
      applySmoothTransformsToDom();

      if (playersMoving || grenadesMoving) {
        motionRafIdRef.current = requestAnimationFrame(stepFrame);
      }
    };

    motionRafIdRef.current = requestAnimationFrame(stepFrame);
  }, [applySmoothTransformsToDom]);

  useEffect(() => {
    return () => {
      if (motionRafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(motionRafIdRef.current);
        motionRafIdRef.current = null;
      }
    };
  }, []);

  // Unthrottled 30-50Hz live telemetry feed straight into the 60fps imperative motion loop
  // so OBS (?obs=true) and Overlay (?overlay=true) glide smoothly with zero extra React renders.
  useEffect(() => {
    if (!subscribeLiveTelemetry) return;
    return subscribeLiveTelemetry((nextLive: LiveGsiTelemetry) => {
      const meta = smoothContextMetaRef.current;
      if (meta.forceSnap || meta.hasPlayersOverride) return;

      const incomingTs = nextLive.updatedAt ?? 0;
      if (incomingTs > 0) {
        lastSyncedUpdatedAtRef.current = Math.max(lastSyncedUpdatedAtRef.current, incomingTs);
      }

      const mapKey = (nextLive.map.name || meta.normalizedMap || 'de_mirage').toLowerCase();
      const roundKey = `${mapKey}:${nextLive.map.round}:${nextLive.map.phase === 'warmup' ? 'w' : 'm'}`;
      const toSvg = toSvgCoordsRef.current;
      const levelOk = matchesLevelFilterRef.current;

      const playerInputs: MinimapPlayerMotionInput[] = [];
      for (let i = 0; i < nextLive.players.length; i += 1) {
        const p = nextLive.players[i];
        if (p.hp <= 0 || !p.position || !levelOk(p.position)) continue;
        const pos = toSvg(p.position);
        if (!pos) continue;
        const hasForward = Boolean(p.forward && (p.forward.x !== 0 || p.forward.y !== 0));
        playerInputs.push({
          steamId64: p.steamId64,
          x: pos.x,
          y: pos.y,
          headingDeg: hasForward ? computeLookAngleDeg(p.forward) : 0,
        });
      }

      const pSync = syncMinimapSmoothPlayers(
        smoothPlayersRef.current,
        smoothPlayerRoundKeyRef.current,
        roundKey,
        playerInputs,
        false,
      );
      smoothPlayerRoundKeyRef.current = pSync.roundContextKey;

      const grenadeInputs: MinimapSmoothPointInput[] = [];
      const rawGrenades = nextLive.grenades ?? [];
      for (let i = 0; i < rawGrenades.length; i += 1) {
        const g = rawGrenades[i];
        const refPt = g.position ?? g.flames?.[0];
        if (!refPt || !levelOk(refPt)) continue;
        const pos = toSvg(refPt);
        if (!pos) continue;
        grenadeInputs.push({ id: g.id, x: pos.x, y: pos.y });
      }
      const gSync = syncMinimapSmoothPoints(
        smoothGrenadesRef.current,
        smoothGrenadeRoundKeyRef.current,
        roundKey,
        grenadeInputs,
        false,
      );
      smoothGrenadeRoundKeyRef.current = gSync.roundContextKey;

      if (pSync.hasMotion || gSync.hasMotion) {
        ensureMotionLoopRunning();
      } else {
        applySmoothTransformsToDom();
      }
    });
  }, [subscribeLiveTelemetry, ensureMotionLoopRunning, applySmoothTransformsToDom]);

  const playerRoundContextKey = `${normalizedMap}:${normalizedHud.map.round}:${normalizedHud.map.phase === 'warmup' ? 'w' : 'm'}`;
  const playerMotionInputs = useMemo<MinimapPlayerMotionInput[]>(
    () =>
      alivePlayers
        .map((player) => {
          const pos = toSvgCoords(player.position);
          if (!pos) return null;
          const hasForward = Boolean(
            player.forward && (player.forward.x !== 0 || player.forward.y !== 0),
          );
          return {
            steamId64: player.steamId64,
            x: pos.x,
            y: pos.y,
            headingDeg: hasForward ? computeLookAngleDeg(player.forward) : 0,
          };
        })
        .filter((entry): entry is MinimapPlayerMotionInput => entry !== null),
    [alivePlayers, calibration],
  );

  const airborneGrenadeMotionInputs = useMemo<MinimapSmoothPointInput[]>(() => {
    const pts: MinimapSmoothPointInput[] = [];
    const seen = new Set<string>();
    const pushPoint = (id: string, worldPos: WorldVec3 | undefined) => {
      if (!worldPos || seen.has(id)) return;
      const svgPos = toSvgCoords(worldPos);
      if (!svgPos) return;
      seen.add(id);
      pts.push({ id, x: svgPos.x, y: svgPos.y });
    };
    for (const g of effectiveGrenades) {
      if (g.type === 'inferno' || g.type === 'firebomb') {
        if (g.flames && g.flames.length > 0) continue;
        pushPoint(g.id, g.position);
      } else if (g.type === 'smoke') {
        if ((g.effectTimeSec ?? 0) > 0) continue;
        pushPoint(g.id, g.position ?? g.flames?.[0]);
      }
    }
    for (const g of effectiveAirborneFlashHe) {
      pushPoint(g.id, g.position);
    }
    for (const d of effectiveDecoys) {
      pushPoint(d.id, d.position);
    }
    return pts;
  }, [effectiveGrenades, effectiveAirborneFlashHe, effectiveDecoys, calibration]);

  // Synchronize React state changes (initial mount, preview showcase, overrides, layout/zoom resize)
  // while never overwriting fresher targets already delivered by subscribeLiveTelemetry.
  const liveUpdatedAtMs = live.updatedAt ?? 0;
  useLayoutEffect(() => {
    const forceSnap = Boolean(previewShowcaseFrame);
    const contextChanged =
      smoothPlayerRoundKeyRef.current !== '' &&
      smoothPlayerRoundKeyRef.current !== playerRoundContextKey;
    const isFreshEnough =
      forceSnap ||
      Boolean(playersOverride) ||
      contextChanged ||
      smoothPlayersRef.current.size === 0 ||
      liveUpdatedAtMs === 0 ||
      liveUpdatedAtMs >= lastSyncedUpdatedAtRef.current;

    if (isFreshEnough) {
      if (liveUpdatedAtMs > 0 && !forceSnap && !playersOverride) {
        lastSyncedUpdatedAtRef.current = liveUpdatedAtMs;
      }
      const pSync = syncMinimapSmoothPlayers(
        smoothPlayersRef.current,
        smoothPlayerRoundKeyRef.current,
        playerRoundContextKey,
        playerMotionInputs,
        forceSnap,
      );
      smoothPlayerRoundKeyRef.current = pSync.roundContextKey;

      const gSync = syncMinimapSmoothPoints(
        smoothGrenadesRef.current,
        smoothGrenadeRoundKeyRef.current,
        playerRoundContextKey,
        airborneGrenadeMotionInputs,
        forceSnap,
      );
      smoothGrenadeRoundKeyRef.current = gSync.roundContextKey;

      applySmoothTransformsToDom();

      if (!forceSnap && (pSync.hasMotion || gSync.hasMotion)) {
        ensureMotionLoopRunning();
      }
    } else {
      applySmoothTransformsToDom();
    }
  }, [
    previewShowcaseFrame,
    playersOverride,
    liveUpdatedAtMs,
    playerRoundContextKey,
    playerMotionInputs,
    airborneGrenadeMotionInputs,
    viewportFit.widthPx,
    invViewportScale,
    applySmoothTransformsToDom,
    ensureMotionLoopRunning,
  ]);

  return (
    <div
      data-testid="hud-minimap-container"
      data-minimap-mode={activeMode}
      style={{
        width: `${containerWidthPx}px`,
        height: `${totalHeightPx}px`,
        gap: `${headerRadarGapPx}px`,
      }}
      className="relative flex flex-col gap-[8px] select-none overflow-visible rounded-none border-0 bg-transparent shadow-none"
    >
      {/* Map Header Bar ("Playing on [Map] | Picked by [Team]") strictly matching radar width with 8px gap below */}
      {!hideHeaderBar && (
      <div
        data-testid="minimap-header-bar"
        style={{ height: `${headerHeightPx}px`, boxShadow: 'none' }}
        className="pointer-events-none relative z-30 flex w-full shrink-0 items-center justify-center gap-1.5 overflow-visible rounded-none border-0 px-2 shadow-none"
      >
        <div
          ref={mapHeaderBg.ref}
          aria-hidden="true"
          style={{
            ...mapHeaderBg.style,
            opacity: hudTheme.overlaysBgOpacity / 100,
            boxShadow: 'none',
          }}
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-none"
        />
        <SquareWarpText
          text={format(hud.minimap.playingOn, { map: titleCaseMapName })}
          align="right"
          sidePaddingPx={2}
          testId="minimap-header-left"
          containerClassName="relative z-10 min-w-0 max-w-[52%]"
          className={`font-calps ${headerTextClass} font-normal tracking-[0.01em] text-[#FFFFFF]`}
          innerClassName="optical-calps"
        />

        {isCutout ? (
          <>
            <span aria-hidden="true" className={`relative z-10 shrink-0 font-calps ${headerTextClass} font-normal text-white/40`}>
              <span className="optical-calps">|</span>
            </span>
            <SquareWarpText
              text={hud.minimap.obsCutout}
              align="left"
              sidePaddingPx={2}
              testId="minimap-header-right"
              containerClassName="relative z-10 min-w-0 max-w-[44%]"
              className={`font-calps ${headerTextClass} font-normal text-[#FFFFFF]`}
              innerClassName="optical-calps"
            />
          </>
        ) : mapPickInfo.label ? (
          <>
            <span aria-hidden="true" className={`relative z-10 shrink-0 font-calps ${headerTextClass} font-normal text-white/40`}>
              <span className="optical-calps">|</span>
            </span>
            <SquareWarpText
              text={mapPickInfo.label}
              align="left"
              sidePaddingPx={2}
              testId="minimap-header-right"
              containerClassName="relative z-10 min-w-0 max-w-[44%]"
              style={mapPickInfo.isDecider ? { color: hudTheme.mapInfoAccentColor } : undefined}
              className={`font-calps ${headerTextClass} font-normal tracking-[0.01em] ${
                mapPickInfo.isDecider ? '' : 'text-[#FFFFFF]'
              }`}
              innerClassName="optical-calps"
            />
          </>
        ) : headerMeta.rightLabel ? (
          <>
            <span aria-hidden="true" className={`relative z-10 shrink-0 font-calps ${headerTextClass} font-normal text-white/40`}>
              <span className="optical-calps">|</span>
            </span>
            <SquareWarpText
              text={headerMeta.rightLabel}
              align="left"
              sidePaddingPx={2}
              testId="minimap-header-right"
              containerClassName="relative z-10 min-w-0 max-w-[44%]"
              className={`font-calps ${headerTextClass} font-normal text-[#FFFFFF]`}
              innerClassName="optical-calps"
            />
          </>
        ) : null}
      </div>
      )}

      {/* CUSTOM MINIMAP MODE: Edge-to-Edge Uniformly Scaled Transparent Radar matching Header Width */}
      {!isCutout && (
        <div
          data-testid="minimap-radar-canvas"
          style={{
            width: `${viewportFit.widthPx}px`,
            height: `${viewportFit.heightPx}px`,
          }}
          className={`relative shrink-0 rounded-none bg-transparent ${
            autoZoom.isHotZoneActive || (levelOverride && hasLowerDeck)
              ? 'overflow-hidden'
              : 'overflow-visible'
          }`}
        >
          <div
            data-testid="minimap-radar-stage"
            data-auto-zoom-active={autoZoom.isHotZoneActive ? 'true' : 'false'}
            data-hot-zone-zoom={autoZoom.hotZoneZoom.toFixed(2)}
            data-total-scale={autoZoom.totalScale.toFixed(4)}
            data-fit-width={viewportFit.widthPx}
            data-fit-height={viewportFit.heightPx}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: `${viewportFit.widthPx}px`,
              height: `${viewportFit.widthPx}px`,
              transform: `translate3d(${autoZoom.finalTranslateXPx}px, ${autoZoom.finalTranslateYPx}px, 0) scale(${autoZoom.totalScale})`,
              transformOrigin: '0 0',
              transition: overlayFlags.radarAutoZoom
                ? `transform 650ms ${HUD_EASE_OUT}`
                : undefined,
              willChange: overlayFlags.radarAutoZoom ? 'transform' : undefined,
            }}
            className="aspect-square"
          >
            {/* Calibrated Map Radar Overview PNG */}
            <img
              src={radarAssetUrl}
              alt={mapDisplayName}
              draggable={false}
              className="pointer-events-none absolute inset-0 z-0 h-full w-full object-contain opacity-100"
            />

            {/* Layer A (z-[8]): Volumetric Two-Layer Smoke Clouds & Organic Flickering Fire Spread (Zero Outlines/Borders; STRICTLY BELOW players & C4) */}
            <div
              data-testid="minimap-area-utility-layer"
              className="pointer-events-none absolute inset-0 z-[8] overflow-visible"
            >
              {/* Layered Organic Molotov & Incendiary Fire Spread (zero outline/border) */}
              {effectiveGrenades.map((g) => {
                if (g.type !== 'inferno' && g.type !== 'firebomb') return null;
                const hasFlames = Boolean(g.flames && g.flames.length > 0);
                if (!hasFlames) return null;

                const fireMeta = resolveFirebombVariant(
                  g,
                  playerSideBySteamId,
                  trackerState.recentFireSubTypeByOwner,
                );
                const isIncendiary = fireMeta.variant === 'incgrenade';
                const svgToStage = viewportFit.widthPx / SVG_VIEWBOX_SIZE;
                const flameDiameterPx = infernoFlameRadius * 2.15 * svgToStage;

                return (
                  <div
                    key={`fire-field-${g.id}`}
                    data-testid={`minimap-fire-field-${g.id}`}
                    data-fire-variant={fireMeta.variant}
                    data-fire-side={fireMeta.accentSide}
                    className="pointer-events-none absolute inset-0"
                  >
                    {g.flames!.map((fPt, fIdx) => {
                      const fSvg = toSvgCoords(fPt);
                      if (!fSvg) return null;
                      const fx = fSvg.x * svgToStage;
                      const fy = fSvg.y * svgToStage;
                      const staggerDelayMs = Math.min(180, fIdx * 24);
                      const flickerDelayMs = (fIdx * 170) % 900;
                      return (
                        <div
                          key={`${g.id}-heat-${fIdx}`}
                          className={previewShowcaseFrame ? '' : 'animate-minimap-fire-pop'}
                          style={{
                            position: 'absolute',
                            left: `${fx}px`,
                            top: `${fy}px`,
                            width: `${flameDiameterPx}px`,
                            height: `${flameDiameterPx}px`,
                            ...(previewShowcaseFrame
                              ? { transform: 'translate(-50%, -50%)' }
                              : { animationDelay: `${staggerDelayMs}ms` }),
                            borderRadius: '9999px',
                            background: isIncendiary
                              ? 'radial-gradient(circle, rgba(255, 134, 34, 0.78) 0%, rgba(240, 68, 22, 0.58) 42%, rgba(205, 36, 16, 0.26) 72%, rgba(160, 20, 10, 0) 100%)'
                              : 'radial-gradient(circle, rgba(255, 114, 22, 0.8) 0%, rgba(235, 52, 14, 0.6) 44%, rgba(186, 26, 10, 0.28) 72%, rgba(150, 16, 6, 0) 100%)',
                            border: 'none',
                            outline: 'none',
                            boxShadow: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <div
                            aria-hidden="true"
                            className="animate-minimap-fire-flicker"
                            style={{
                              width: '62%',
                              height: '62%',
                              borderRadius: '9999px',
                              animationDelay: `${flickerDelayMs}ms`,
                              background: isIncendiary
                                ? 'radial-gradient(circle, rgba(255, 253, 224, 0.92) 0%, rgba(255, 198, 66, 0.68) 44%, rgba(255, 118, 24, 0) 100%)'
                                : 'radial-gradient(circle, rgba(255, 244, 178, 0.9) 0%, rgba(255, 176, 32, 0.68) 46%, rgba(255, 92, 16, 0) 100%)',
                              border: 'none',
                              outline: 'none',
                              boxShadow: 'none',
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {/* Exiting Molotov / Incendiary Fires (soft cooling radial ember fade-out over 280ms) */}
              {!previewShowcaseFrame &&
                trackerState.exitingInfernos.map((exFire) => {
                  const centroidWorld = computeFlameCentroid(exFire.flames) ?? exFire.position;
                  if (!matchesLevelFilter(centroidWorld)) return null;
                  const centroidSvg = toSvgCoords(centroidWorld);
                  if (!centroidSvg) return null;
                  const svgToStage = viewportFit.widthPx / SVG_VIEWBOX_SIZE;
                  const flameDiameterPx = infernoFlameRadius * 2.15 * svgToStage;
                  const perimeterDiameterPx = infernoFlameRadius * 2.65 * svgToStage;
                  const cx = centroidSvg.x * svgToStage;
                  const cy = centroidSvg.y * svgToStage;

                  return (
                    <div
                      key={`fire-exit-${exFire.id}`}
                      data-testid={`minimap-fire-exit-${exFire.id}`}
                      className="animate-minimap-fire-exit pointer-events-none absolute"
                      style={{
                        left: `${cx - perimeterDiameterPx / 2}px`,
                        top: `${cy - perimeterDiameterPx / 2}px`,
                        width: `${perimeterDiameterPx}px`,
                        height: `${perimeterDiameterPx}px`,
                        border: 'none',
                        boxShadow: 'none',
                      }}
                    >
                      {exFire.flames.map((fPt, fIdx) => {
                        const fSvg = toSvgCoords(fPt);
                        if (!fSvg) return null;
                        const relX = fSvg.x * svgToStage - (cx - perimeterDiameterPx / 2);
                        const relY = fSvg.y * svgToStage - (cy - perimeterDiameterPx / 2);
                        return (
                          <div
                            key={`${exFire.id}-exit-heat-${fIdx}`}
                            style={{
                              position: 'absolute',
                              left: `${relX - flameDiameterPx / 2}px`,
                              top: `${relY - flameDiameterPx / 2}px`,
                              width: `${flameDiameterPx}px`,
                              height: `${flameDiameterPx}px`,
                              borderRadius: '9999px',
                              background:
                                'radial-gradient(circle, rgba(255, 128, 32, 0.62) 0%, rgba(215, 44, 14, 0.42) 50%, rgba(160, 20, 8, 0) 100%)',
                              border: 'none',
                              boxShadow: 'none',
                            }}
                          />
                        );
                      })}
                    </div>
                  );
                })}

              {/* Two-Layer Volumetric Smoke Clouds: Dense Front Layer Wiping Out Left-to-Right Revealing Soft Translucent Behind Layer (Zero Outlines) */}
              {effectiveGrenades.map((g) => {
                if (g.type !== 'smoke') return null;
                const isBloomed = (g.effectTimeSec ?? 0) > 0;
                if (!isBloomed) return null;
                const smokePos = toSvgCoords(g.position) ?? toSvgCoords(g.flames?.[0]);
                if (!smokePos) return null;

                const smokeMeta = resolveSmokeVisualMeta(g, playerSideBySteamId);
                const dissipationOpacity = computeSmokeDissipationOpacity(g.effectTimeSec);
                const rightWipeProgress = computeSmokeRightWipeProgress(g.effectTimeSec);
                const wipePct = (rightWipeProgress * 100).toFixed(2);
                const bloomStartedAt = trackerState.smokeBloomStartMsById.get(g.id);
                const bloomProgress = previewShowcaseFrame
                  ? Math.min(1, Math.max(0, ((g.effectTimeSec ?? 1) - 0.35) / 0.65))
                  : computeSmokeBloomProgress(bloomStartedAt, animNowMs);
                const svgToStage = viewportFit.widthPx / SVG_VIEWBOX_SIZE;
                const cloudDiameterPx = smokeFullRadius * 2.12 * svgToStage;
                const cx = smokePos.x * svgToStage;
                const cy = smokePos.y * svgToStage;
                const safeId = `${svgInstanceId}-smk-${g.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

                // Subtle team-tinted atmospheric palette (zero border/outline)
                const backCoreHex =
                  smokeMeta.side === 'CT'
                    ? '#BEE6FF'
                    : smokeMeta.side === 'T'
                    ? '#F6DFB8'
                    : '#D8E1EC';
                const backEdgeHex =
                  smokeMeta.side === 'CT'
                    ? '#7EBCE2'
                    : smokeMeta.side === 'T'
                    ? '#D7BA8B'
                    : '#9EB0C4';
                const frontCrownHex =
                  smokeMeta.side === 'CT'
                    ? '#F2FAFF'
                    : smokeMeta.side === 'T'
                    ? '#FFF9EE'
                    : '#F6F9FC';
                const frontBodyHex =
                  smokeMeta.side === 'CT'
                    ? '#CDE6F7'
                    : smokeMeta.side === 'T'
                    ? '#EAE0CE'
                    : '#DCE3EC';
                const frontRimHex =
                  smokeMeta.side === 'CT'
                    ? '#93C4E2'
                    : smokeMeta.side === 'T'
                    ? '#C8B99E'
                    : '#A9B8C9';

                return (
                  <div
                    key={`smoke-cloud-${g.id}`}
                    data-testid={`minimap-smoke-cloud-${g.id}`}
                    data-smoke-side={smokeMeta.side ?? 'NEUTRAL'}
                    data-smoke-opacity={dissipationOpacity}
                    data-smoke-wipe={rightWipeProgress}
                    className={previewShowcaseFrame ? '' : 'animate-minimap-smoke-bloom'}
                    style={{
                      position: 'absolute',
                      left: `${cx}px`,
                      top: `${cy}px`,
                      width: `${cloudDiameterPx}px`,
                      height: `${cloudDiameterPx}px`,
                      ...(previewShowcaseFrame
                        ? {
                            transform: `translate(-50%, -50%) scale(${(0.28 + 0.72 * bloomProgress).toFixed(3)})`,
                          }
                        : {}),
                      opacity: dissipationOpacity,
                      transition: 'opacity 320ms ease-out',
                      border: 'none',
                      outline: 'none',
                      boxShadow: 'none',
                      overflow: 'visible',
                    }}
                  >
                    {/* Initial Volumetric Bloom Mist Expansion Wave (first 350ms) */}
                    {bloomProgress < 0.99 && (
                      <div
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          inset: 0,
                          borderRadius: '9999px',
                          transform: `scale(${(0.45 + 0.85 * bloomProgress).toFixed(3)})`,
                          opacity: Math.max(0, (1 - bloomProgress) * 0.62),
                          background: `radial-gradient(circle, rgba(255,255,255,0) 42%, ${frontCrownHex} 76%, rgba(255,255,255,0) 100%)`,
                          border: 'none',
                        }}
                      />
                    )}

                    {/* BEHIND LAYER: Persistent Translucent Base Volumetric Cloud (remains visible as front layer wipes out) */}
                    <svg
                      data-testid={`minimap-smoke-back-layer-${g.id}`}
                      viewBox="0 0 100 100"
                      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                      style={{ opacity: 0.44 }}
                      aria-hidden="true"
                    >
                      <defs>
                        <radialGradient id={`${safeId}-back`} cx="48%" cy="46%" r="52%">
                          <stop offset="0%" stopColor={backCoreHex} stopOpacity="0.92" />
                          <stop offset="68%" stopColor={backEdgeHex} stopOpacity="0.72" />
                          <stop offset="89%" stopColor={backEdgeHex} stopOpacity="0.34" />
                          <stop offset="100%" stopColor={backEdgeHex} stopOpacity="0" />
                        </radialGradient>
                      </defs>
                      <circle cx="50" cy="50" r="46" fill={`url(#${safeId}-back)`} />
                      <circle cx="34" cy="42" r="28" fill={`url(#${safeId}-back)`} opacity="0.72" />
                      <circle cx="67" cy="44" r="27" fill={`url(#${safeId}-back)`} opacity="0.7" />
                      <circle cx="48" cy="31" r="26" fill={`url(#${safeId}-back)`} opacity="0.68" />
                      <circle cx="40" cy="66" r="26" fill={`url(#${safeId}-back)`} opacity="0.68" />
                      <circle cx="64" cy="65" r="25" fill={`url(#${safeId}-back)`} opacity="0.68" />
                    </svg>

                    {/* FRONT LAYER: Dense Sculpted Volumetric Cloud Wiping Out Left-to-Right Over 18s */}
                    <div
                      data-testid={`minimap-smoke-front-layer-${g.id}`}
                      data-smoke-wipe-pct={wipePct}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        opacity: Math.max(0, Math.min(1, 1 - (Number(wipePct) || 0) / 100)),
                        transform: `scale(${(1 - ((Number(wipePct) || 0) / 100) * 0.14).toFixed(3)})`,
                        transition: previewShowcaseFrame ? 'none' : 'opacity 180ms linear, transform 180ms linear',
                        border: 'none',
                        outline: 'none',
                      }}
                    >
                      <svg
                        viewBox="0 0 100 100"
                        className="pointer-events-none h-full w-full overflow-visible"
                        style={{ opacity: 0.9 }}
                        aria-hidden="true"
                      >
                        <defs>
                          <radialGradient id={`${safeId}-front-base`} cx="45%" cy="42%" r="54%">
                            <stop offset="0%" stopColor={frontCrownHex} stopOpacity="0.96" />
                            <stop offset="56%" stopColor={frontBodyHex} stopOpacity="0.9" />
                            <stop offset="84%" stopColor={frontRimHex} stopOpacity="0.62" />
                            <stop offset="100%" stopColor={frontRimHex} stopOpacity="0" />
                          </radialGradient>
                          <radialGradient id={`${safeId}-front-puff`} cx="42%" cy="38%" r="55%">
                            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
                            <stop offset="52%" stopColor={frontBodyHex} stopOpacity="0.76" />
                            <stop offset="100%" stopColor={frontRimHex} stopOpacity="0" />
                          </radialGradient>
                        </defs>
                        <circle cx="50" cy="50" r="46" fill={`url(#${safeId}-front-base)`} />
                        <circle cx="33" cy="43" r="29" fill={`url(#${safeId}-front-puff)`} />
                        <circle cx="66" cy="42" r="28" fill={`url(#${safeId}-front-puff)`} />
                        <circle cx="50" cy="30" r="27" fill={`url(#${safeId}-front-puff)`} />
                        <circle cx="39" cy="66" r="27" fill={`url(#${safeId}-front-base)`} opacity="0.85" />
                        <circle cx="63" cy="64" r="26" fill={`url(#${safeId}-front-base)`} opacity="0.85" />
                        <circle cx="48" cy="48" r="24" fill={`url(#${safeId}-front-puff)`} opacity="0.78" />
                      </svg>
                    </div>
                  </div>
                );
              })}

              {/* Exiting Smoke Clouds (soft atmospheric expansion & mist fade over 250ms) */}
              {!previewShowcaseFrame &&
                trackerState.exitingSmokes.map((exSmoke) => {
                  if (!matchesLevelFilter(exSmoke.position)) return null;
                  const smokePos = toSvgCoords(exSmoke.position);
                  if (!smokePos) return null;
                  const svgToStage = viewportFit.widthPx / SVG_VIEWBOX_SIZE;
                  const cloudDiameterPx = smokeFullRadius * 2.12 * svgToStage;
                  const cx = smokePos.x * svgToStage;
                  const cy = smokePos.y * svgToStage;

                  return (
                    <div
                      key={`smoke-exit-${exSmoke.id}`}
                      data-testid={`minimap-smoke-exit-${exSmoke.id}`}
                      className="animate-minimap-smoke-exit pointer-events-none"
                      style={{
                        position: 'absolute',
                        left: `${cx}px`,
                        top: `${cy}px`,
                        width: `${cloudDiameterPx}px`,
                        height: `${cloudDiameterPx}px`,
                        borderRadius: '9999px',
                        background:
                          'radial-gradient(circle, rgba(226, 232, 240, 0.56) 0%, rgba(203, 213, 225, 0.36) 62%, rgba(203, 213, 225, 0) 100%)',
                        border: 'none',
                        boxShadow: 'none',
                      }}
                    />
                  );
                })}
            </div>

            {/* Layer B (z-[12]): Spectated Player Outer Luminous Glow Layer (sits cleanly beneath SVG circle + white ring) */}
            {alivePlayers.map((player) => {
              if (!player.isSpectated) return null;
              const pos = toSvgCoords(player.position);
              if (!pos) return null;
              const screenDiameterPx =
                ((circleRadius * 2) / SVG_VIEWBOX_SIZE) * viewportFit.widthPx;
              const teamGlowRgba =
                player.teamSide === 'CT'
                  ? 'rgba(42, 118, 176, 0.7)'
                  : 'rgba(167, 119, 21, 0.7)';

              return (
                <div
                  key={`spectated-glow-${player.steamId64}`}
                  data-testid={`minimap-spectated-glow-${player.canonicalSlot}`}
                  aria-hidden="true"
                  ref={(el) => {
                    if (el) {
                      spectatedGlowElsRef.current.set(player.steamId64, el);
                      const cur = smoothPlayersRef.current.get(player.steamId64);
                      const sx = ((cur?.x ?? pos.x) / SVG_VIEWBOX_SIZE) * viewportFit.widthPx;
                      const sy = ((cur?.y ?? pos.y) / SVG_VIEWBOX_SIZE) * viewportFit.widthPx;
                      el.style.transform = `translate3d(${sx.toFixed(2)}px, ${sy.toFixed(2)}px, 0) translate(-50%, -50%) scale(${invViewportScale.toFixed(4)})`;
                    } else {
                      spectatedGlowElsRef.current.delete(player.steamId64);
                    }
                  }}
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: `${screenDiameterPx}px`,
                    height: `${screenDiameterPx}px`,
                    willChange: 'transform',
                    borderRadius: '9999px',
                    boxShadow: `0 0 10px 3px rgba(255, 255, 255, 0.85), 0 0 18px 5px ${teamGlowRgba}`,
                    pointerEvents: 'none',
                    zIndex: 12,
                  }}
                />
              );
            })}

            {/* Layer C (z-[15]): Reworked Smooth Curved Grenade Trajectories & Bigger Zero-Outline Team-Tinted Icons */}
            <div
              data-testid="minimap-grenade-badges-layer"
              className="pointer-events-none absolute inset-0 z-[15] overflow-visible"
            >
              {/* Smooth Curved Trajectory Arcs for Active In-Flight Projectiles + Gracefully Fading Post-Landing Arcs */}
              <svg
                data-testid="minimap-grenade-trails-layer"
                viewBox={`0 0 ${SVG_VIEWBOX_SIZE} ${SVG_VIEWBOX_SIZE}`}
                overflow="visible"
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                aria-hidden="true"
              >
                {(() => {
                  type RenderedTrailItem = {
                    key: string;
                    id: string;
                    svgPts: Array<{ x: number; y: number }>;
                    color: string;
                    fadeAlpha: number;
                    isActive: boolean;
                  };

                  const renderedTrails: RenderedTrailItem[] = [];
                  const activeTrailIds = new Set<string>();

                  const pushActiveTrail = (
                    id: string,
                    position: WorldVec3,
                    velocity: WorldVec3 | undefined,
                    color: string,
                  ) => {
                    const worldPts = resolveGrenadeTrailPoints(
                      id,
                      position,
                      velocity,
                      effectiveTrailsById,
                    );
                    if (worldPts.length < 2) return;
                    const svgPts = worldPts
                      .map((pt) => toSvgCoords(pt))
                      .filter((pt): pt is { x: number; y: number } => Boolean(pt));
                    if (svgPts.length < 2) return;
                    activeTrailIds.add(id);
                    renderedTrails.push({
                      key: `active-${id}`,
                      id,
                      svgPts,
                      color,
                      fadeAlpha: 1,
                      isActive: true,
                    });
                  };

                  for (const g of effectiveGrenades) {
                    if (g.type === 'inferno' || g.type === 'firebomb') {
                      if ((g.flames && g.flames.length > 0) || !g.position) continue;
                      if (!previewShowcaseFrame && trackerState.expiredAirborneIds.has(g.id)) continue;
                      const fireMeta = resolveFirebombVariant(
                        g,
                        playerSideBySteamId,
                        trackerState.recentFireSubTypeByOwner,
                      );
                      const tint = resolveProjectileTeamTint(
                        g.ownerSteamId64,
                        playerSideBySteamId,
                        fireMeta.accentSide,
                      );
                      pushActiveTrail(g.id, g.position, g.velocity, tint.color);
                    } else if (g.type === 'smoke') {
                      if ((g.effectTimeSec ?? 0) > 0 || !g.position) continue;
                      if (!previewShowcaseFrame && trackerState.expiredAirborneIds.has(g.id)) continue;
                      const tint = resolveProjectileTeamTint(g.ownerSteamId64, playerSideBySteamId);
                      pushActiveTrail(g.id, g.position, g.velocity, tint.color);
                    } else if (g.type === 'decoy') {
                      if (!g.position || !effectiveTrailsById.has(g.id)) continue;
                      const tint = resolveProjectileTeamTint(g.ownerSteamId64, playerSideBySteamId);
                      pushActiveTrail(g.id, g.position, g.velocity, tint.color);
                    }
                  }

                  for (const g of effectiveAirborneFlashHe) {
                    const tint = resolveProjectileTeamTint(g.ownerSteamId64, playerSideBySteamId);
                    pushActiveTrail(g.id, g.position, g.velocity, tint.color);
                  }

                  if (!previewShowcaseFrame) {
                    for (const g of effectiveGrenades) {
                      if ((g.type !== 'he' && g.type !== 'flash') || !g.position) continue;
                      if ((g.effectTimeSec ?? 0) > 0) continue;
                      if (
                        activeTrailIds.has(g.id) ||
                        trackerState.expiredAirborneIds.has(g.id) ||
                        trackerState.triggeredDetonationIds.has(g.id)
                      ) {
                        continue;
                      }
                      const tint = resolveProjectileTeamTint(g.ownerSteamId64, playerSideBySteamId);
                      pushActiveTrail(g.id, g.position, g.velocity, tint.color);
                    }
                  }

                  for (const tr of effectiveFadingTrails) {
                    if (activeTrailIds.has(tr.id)) continue;
                    const rawProgress = Math.min(
                      1,
                      Math.max(0, (animNowMs - tr.startedAtMs) / tr.durationMs),
                    );
                    if (rawProgress >= 1) continue;
                    const fadeAlpha = Math.pow(1 - rawProgress, 1.55);
                    const svgPts = tr.points
                      .map((pt) => toSvgCoords(pt))
                      .filter((pt): pt is { x: number; y: number } => Boolean(pt));
                    if (svgPts.length < 2) continue;
                    const fallbackSide =
                      tr.subType === 'incgrenade'
                        ? 'CT'
                        : tr.subType === 'molotov'
                        ? 'T'
                        : null;
                    const tint = resolveProjectileTeamTint(
                      tr.ownerSteamId64,
                      playerSideBySteamId,
                      fallbackSide,
                    );
                    renderedTrails.push({
                      key: `fading-${tr.id}`,
                      id: tr.id,
                      svgPts,
                      color: tint.color,
                      fadeAlpha,
                      isActive: false,
                    });
                  }

                  const glowStrokeW = (standalone ? 8.2 : 12.2) * invViewportScale;
                  const coreStrokeW = (standalone ? 3.8 : 5.6) * invViewportScale;
                  const headDotR = (standalone ? 3.2 : 4.8) * invViewportScale;

                  return (
                    <>
                      <defs>
                        {renderedTrails.map((item) => {
                          const start = item.svgPts[0];
                          const end = item.svgPts[item.svgPts.length - 1];
                          const dx = end.x - start.x;
                          const dy = end.y - start.y;
                          const isDegenerate = Math.hypot(dx, dy) < 0.5;
                          const gradId = `${svgInstanceId}-trail-${item.key.replace(/[^a-zA-Z0-9_-]/g, '')}`;
                          return (
                            <linearGradient
                              key={gradId}
                              id={gradId}
                              gradientUnits="userSpaceOnUse"
                              x1={start.x}
                              y1={start.y}
                              x2={isDegenerate ? end.x + 1 : end.x}
                              y2={end.y}
                            >
                              <stop offset="0%" stopColor={item.color} stopOpacity={0} />
                              <stop
                                offset="32%"
                                stopColor={item.color}
                                stopOpacity={0.58 * item.fadeAlpha}
                              />
                              <stop
                                offset="82%"
                                stopColor={item.color}
                                stopOpacity={0.94 * item.fadeAlpha}
                              />
                              <stop
                                offset="100%"
                                stopColor="#FFFFFF"
                                stopOpacity={0.98 * item.fadeAlpha}
                              />
                            </linearGradient>
                          );
                        })}
                      </defs>
                      {renderedTrails.map((item) => {
                        const pathD = buildSmoothSvgTrailPath(item.svgPts);
                        if (!pathD) return null;
                        const gradId = `${svgInstanceId}-trail-${item.key.replace(/[^a-zA-Z0-9_-]/g, '')}`;
                        const head = item.svgPts[item.svgPts.length - 1];
                        return (
                          <g
                            key={item.key}
                            data-testid={`minimap-grenade-trail-${item.id}`}
                            data-trail-fading={String(!item.isActive)}
                          >
                            {/* Soft luminous outer trajectory ribbon */}
                            <path
                              d={pathD}
                              fill="none"
                              stroke={`url(#${gradId})`}
                              strokeWidth={glowStrokeW}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              opacity={0.28 * item.fadeAlpha}
                            />
                            {/* Crisp vibrant trajectory arc */}
                            <path
                              d={pathD}
                              fill="none"
                              stroke={`url(#${gradId})`}
                              strokeWidth={coreStrokeW}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              opacity={0.95 * item.fadeAlpha}
                            />
                            {/* Subtle bright leading spark right beneath active airborne grenade */}
                            {item.isActive && (
                              <circle
                                cx={head.x}
                                cy={head.y}
                                r={headDotR}
                                fill="#FFFFFF"
                                opacity={0.78}
                              />
                            )}
                          </g>
                        );
                      })}
                    </>
                  );
                })()}
              </svg>

              {/* Molotov & Incendiary Airborne Projectiles (bigger, strictly zero outline/border/shadow) */}
              {effectiveGrenades.map((g) => {
                if (g.type !== 'inferno' && g.type !== 'firebomb') return null;
                const hasFlames = Boolean(g.flames && g.flames.length > 0);
                if (hasFlames) return null;
                if (!previewShowcaseFrame && trackerState.expiredAirborneIds.has(g.id)) {
                  return null;
                }
                const posSvg = toSvgCoords(g.position);
                if (!posSvg) return null;

                const fireMeta = resolveFirebombVariant(
                  g,
                  playerSideBySteamId,
                  trackerState.recentFireSubTypeByOwner,
                );
                const tint = resolveProjectileTeamTint(
                  g.ownerSteamId64,
                  playerSideBySteamId,
                  fireMeta.accentSide,
                );
                const svgToStage = viewportFit.widthPx / SVG_VIEWBOX_SIZE;
                const iconSizePx = grenadeIconBaseSvg * 1.06 * svgToStage;

                return (
                  <div
                    key={`fire-badge-${g.id}`}
                    data-testid={`minimap-grenade-${g.id}`}
                    data-fire-variant={fireMeta.variant}
                    data-fire-side={fireMeta.accentSide}
                    data-projectile-tint={tint.color}
                    ref={(el) => {
                      if (el) {
                        grenadeBadgeElsRef.current.set(g.id, { el, iconSizePx });
                        const cur = smoothGrenadesRef.current.get(g.id);
                        const gx = (cur?.x ?? posSvg.x) * svgToStage - iconSizePx / 2;
                        const gy = (cur?.y ?? posSvg.y) * svgToStage - iconSizePx / 2;
                        el.style.transform = `translate3d(${gx.toFixed(2)}px, ${gy.toFixed(2)}px, 0)`;
                      } else {
                        grenadeBadgeElsRef.current.delete(g.id);
                      }
                    }}
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: `${iconSizePx}px`,
                      height: `${iconSizePx}px`,
                      willChange: 'transform',
                      border: 'none',
                      outline: 'none',
                      boxShadow: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      data-testid={`minimap-grenade-icon-${g.id}`}
                      aria-label={fireMeta.variant}
                      style={{
                        width: '100%',
                        height: '100%',
                        backgroundColor: tint.color,
                        WebkitMaskImage: `url(${fireMeta.iconUrl})`,
                        maskImage: `url(${fireMeta.iconUrl})`,
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                        WebkitMaskPosition: 'center',
                        maskPosition: 'center',
                        WebkitMaskSize: 'contain',
                        maskSize: 'contain',
                        border: 'none',
                        outline: 'none',
                        boxShadow: 'none',
                      }}
                    />
                  </div>
                );
              })}

              {/* Smoke Airborne Projectiles (bigger, strictly zero outline/border/shadow, hidden on bloom) */}
              {effectiveGrenades.map((g) => {
                if (g.type !== 'smoke') return null;
                const isBloomed = (g.effectTimeSec ?? 0) > 0;
                if (isBloomed) return null;
                if (!previewShowcaseFrame && trackerState.expiredAirborneIds.has(g.id)) {
                  return null;
                }
                const smokePos = toSvgCoords(g.position) ?? toSvgCoords(g.flames?.[0]);
                if (!smokePos) return null;

                const tint = resolveProjectileTeamTint(g.ownerSteamId64, playerSideBySteamId);
                const svgToStage = viewportFit.widthPx / SVG_VIEWBOX_SIZE;
                const iconSizePx = grenadeIconBaseSvg * svgToStage;

                return (
                  <div
                    key={`smoke-badge-${g.id}`}
                    data-testid={`minimap-grenade-${g.id}`}
                    data-projectile-tint={tint.color}
                    ref={(el) => {
                      if (el) {
                        grenadeBadgeElsRef.current.set(g.id, { el, iconSizePx });
                        const cur = smoothGrenadesRef.current.get(g.id);
                        const gx = (cur?.x ?? smokePos.x) * svgToStage - iconSizePx / 2;
                        const gy = (cur?.y ?? smokePos.y) * svgToStage - iconSizePx / 2;
                        el.style.transform = `translate3d(${gx.toFixed(2)}px, ${gy.toFixed(2)}px, 0)`;
                      } else {
                        grenadeBadgeElsRef.current.delete(g.id);
                      }
                    }}
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: `${iconSizePx}px`,
                      height: `${iconSizePx}px`,
                      willChange: 'transform',
                      border: 'none',
                      outline: 'none',
                      boxShadow: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      data-testid={`minimap-grenade-icon-${g.id}`}
                      aria-label="smoke"
                      style={{
                        width: '100%',
                        height: '100%',
                        backgroundColor: tint.color,
                        WebkitMaskImage: 'url(/icons/smokegrenade.svg)',
                        maskImage: 'url(/icons/smokegrenade.svg)',
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                        WebkitMaskPosition: 'center',
                        maskPosition: 'center',
                        WebkitMaskSize: 'contain',
                        maskSize: 'contain',
                        border: 'none',
                        outline: 'none',
                        boxShadow: 'none',
                      }}
                    />
                  </div>
                );
              })}

              {/* Airborne Flashbangs & HE Grenades (bigger, strictly zero outline/border/shadow) */}
              {effectiveAirborneFlashHe.map((g) => {
                const gPos = toSvgCoords(g.position);
                if (!gPos) return null;

                const isFlash = g.type === 'flash';
                const tint = resolveProjectileTeamTint(g.ownerSteamId64, playerSideBySteamId);
                const svgToStage = viewportFit.widthPx / SVG_VIEWBOX_SIZE;
                const iconSizePx = grenadeIconBaseSvg * (isFlash ? 1.0 : 1.06) * svgToStage;
                const iconUrl = isFlash ? '/icons/flashbang.svg' : '/icons/hegrenade.svg';

                return (
                  <div
                    key={`airborne-badge-${g.id}`}
                    data-testid={`minimap-airborne-${g.type}-${g.id}`}
                    data-projectile-tint={tint.color}
                    ref={(el) => {
                      if (el) {
                        grenadeBadgeElsRef.current.set(g.id, { el, iconSizePx });
                        const cur = smoothGrenadesRef.current.get(g.id);
                        const gx = (cur?.x ?? gPos.x) * svgToStage - iconSizePx / 2;
                        const gy = (cur?.y ?? gPos.y) * svgToStage - iconSizePx / 2;
                        el.style.transform = `translate3d(${gx.toFixed(2)}px, ${gy.toFixed(2)}px, 0)`;
                      } else {
                        grenadeBadgeElsRef.current.delete(g.id);
                      }
                    }}
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: `${iconSizePx}px`,
                      height: `${iconSizePx}px`,
                      willChange: 'transform',
                      border: 'none',
                      outline: 'none',
                      boxShadow: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      data-testid={`minimap-grenade-icon-${g.id}`}
                      aria-label={isFlash ? 'flashbang' : 'hegrenade'}
                      style={{
                        width: '100%',
                        height: '100%',
                        backgroundColor: tint.color,
                        WebkitMaskImage: `url(${iconUrl})`,
                        maskImage: `url(${iconUrl})`,
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                        WebkitMaskPosition: 'center',
                        maskPosition: 'center',
                        WebkitMaskSize: 'contain',
                        maskSize: 'contain',
                        border: 'none',
                        outline: 'none',
                        boxShadow: 'none',
                      }}
                    />
                  </div>
                );
              })}

              {/* Active Decoy Grenades (bigger, strictly zero outline/border/shadow) */}
              {effectiveDecoys.map((decoy) => {
                const dPos = toSvgCoords(decoy.position);
                if (!dPos) return null;
                const decoyMeta = resolveDecoyVisualMeta(decoy, playerSideBySteamId);
                const tint = resolveProjectileTeamTint(
                  decoy.ownerSteamId64,
                  playerSideBySteamId,
                  decoyMeta.side,
                );
                const svgToStage = viewportFit.widthPx / SVG_VIEWBOX_SIZE;
                const iconSizePx = grenadeIconBaseSvg * svgToStage;

                return (
                  <div
                    key={`decoy-flat-${decoy.id}`}
                    data-testid={`minimap-decoy-${decoy.id}`}
                    data-decoy-side={decoyMeta.side ?? 'NEUTRAL'}
                    data-projectile-tint={tint.color}
                    ref={(el) => {
                      if (el) {
                        grenadeBadgeElsRef.current.set(decoy.id, { el, iconSizePx });
                        const cur = smoothGrenadesRef.current.get(decoy.id);
                        const gx = (cur?.x ?? dPos.x) * svgToStage - iconSizePx / 2;
                        const gy = (cur?.y ?? dPos.y) * svgToStage - iconSizePx / 2;
                        el.style.transform = `translate3d(${gx.toFixed(2)}px, ${gy.toFixed(2)}px, 0)`;
                      } else {
                        grenadeBadgeElsRef.current.delete(decoy.id);
                      }
                    }}
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: `${iconSizePx}px`,
                      height: `${iconSizePx}px`,
                      willChange: 'transform',
                      border: 'none',
                      outline: 'none',
                      boxShadow: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      data-testid={`minimap-decoy-icon-${decoy.id}`}
                      aria-label="decoy"
                      style={{
                        width: '100%',
                        height: '100%',
                        backgroundColor: tint.color,
                        WebkitMaskImage: `url(${decoyMeta.iconUrl})`,
                        maskImage: `url(${decoyMeta.iconUrl})`,
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                        WebkitMaskPosition: 'center',
                        maskPosition: 'center',
                        WebkitMaskSize: 'contain',
                        maskSize: 'contain',
                        border: 'none',
                        outline: 'none',
                        boxShadow: 'none',
                      }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Layer D (z-20): Native SVG Overlay — C4, Alive Players, Gunshots, and Flat Borderless Detonation Fills */}
            <svg
              data-testid="minimap-svg-overlay"
              viewBox={`0 0 ${SVG_VIEWBOX_SIZE} ${SVG_VIEWBOX_SIZE}`}
              overflow="visible"
              className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible"
            >
              <defs>
                {/* CT & T Vertical Gradients for Minimap Player Circles */}
                <linearGradient id={`${svgInstanceId}-circle-ct-grad`} x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor={hudTheme.ctTopColor} />
                  <stop offset="100%" stopColor={hudTheme.ctBottomColor} />
                </linearGradient>
                <linearGradient id={`${svgInstanceId}-circle-t-grad`} x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor={hudTheme.tTopColor} />
                  <stop offset="100%" stopColor={hudTheme.tBottomColor} />
                </linearGradient>
                {/* Soft luminous aura halo gradients for dropped / planted C4 */}
                <radialGradient id={`${svgInstanceId}-c4-dropped-halo`} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FFB800" stopOpacity="0.65" />
                  <stop offset="55%" stopColor="#FFB800" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#FFB800" stopOpacity="0" />
                </radialGradient>
                <radialGradient id={`${svgInstanceId}-c4-planted-halo`} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FF2A4B" stopOpacity="0.78" />
                  <stop offset="55%" stopColor="#FF2A4B" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#FF2A4B" stopOpacity="0" />
                </radialGradient>
                {/* Flat Amber tint for dropped C4 */}
                <filter id={`${svgInstanceId}-c4-dropped-filter`} x="-20%" y="-20%" width="140%" height="140%">
                  <feFlood floodColor="#FFB800" floodOpacity="1" result="amberColor" />
                  <feComposite in="amberColor" in2="SourceAlpha" operator="in" />
                </filter>
                {/* Flat Crimson Red tint for actively planted C4 */}
                <filter id={`${svgInstanceId}-c4-planted-filter`} x="-20%" y="-20%" width="140%" height="140%">
                  <feFlood floodColor="#FF2A4B" floodOpacity="1" result="redColor" />
                  <feComposite in="redColor" in2="SourceAlpha" operator="in" />
                </filter>
                {/* Gunshot muzzle flash white-gold glow (#FFF3C4) — skip CPU Gaussian blur on OBS/overlay */}
                {!isLowOverheadBroadcast && (
                  <filter id={`${svgInstanceId}-muzzle-glow`} x="-120%" y="-120%" width="340%" height="340%">
                    <feGaussianBlur stdDeviation="2.8" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                )}
                {/* CT directional bullet tracer gradient (white-tinted core -> Electric Cyan #00D2FF -> transparent tip) */}
                <linearGradient id={`${svgInstanceId}-tracer-ct`} x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
                  <stop offset="22%" stopColor={CT_TRACER_COLOR} stopOpacity="0.94" />
                  <stop offset="68%" stopColor={CT_TRACER_COLOR} stopOpacity="0.46" />
                  <stop offset="100%" stopColor={CT_TRACER_COLOR} stopOpacity="0" />
                </linearGradient>
                {/* T directional bullet tracer gradient (white-tinted core -> Tactical Amber #FFB800 -> transparent tip) */}
                <linearGradient id={`${svgInstanceId}-tracer-t`} x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
                  <stop offset="22%" stopColor={T_TRACER_COLOR} stopOpacity="0.94" />
                  <stop offset="68%" stopColor={T_TRACER_COLOR} stopOpacity="0.46" />
                  <stop offset="100%" stopColor={T_TRACER_COLOR} stopOpacity="0" />
                </linearGradient>
                {/* Bright white-tinted inner tracer core fading cleanly to tip */}
                <linearGradient id={`${svgInstanceId}-tracer-core`} x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
                  <stop offset="38%" stopColor={MUZZLE_FLASH_COLOR} stopOpacity="0.82" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                </linearGradient>
                {/* Photonic Flashbang Pop Bloom Gradient (zero border) */}
                <radialGradient id={`${svgInstanceId}-flash-bloom`} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
                  <stop offset="32%" stopColor="#FFF7C8" stopOpacity="0.86" />
                  <stop offset="66%" stopColor="#FFFFFF" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                </radialGradient>
                {/* Volumetric HE Fireball Gradient (white-hot -> molten gold -> fiery crimson -> transparent) */}
                <radialGradient id={`${svgInstanceId}-he-fireball`} cx="48%" cy="46%" r="52%">
                  <stop offset="0%" stopColor="#FFFCE6" stopOpacity="0.96" />
                  <stop offset="28%" stopColor="#FFC136" stopOpacity="0.9" />
                  <stop offset="58%" stopColor="#FF4F1F" stopOpacity="0.76" />
                  <stop offset="84%" stopColor="#B91C1C" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#7F1D1D" stopOpacity="0" />
                </radialGradient>
                {/* Soft Borderless HE Concussive Thermal Pressure Wave */}
                <radialGradient id={`${svgInstanceId}-he-shockwave`} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FF9636" stopOpacity="0" />
                  <stop offset="56%" stopColor="#FF8A2B" stopOpacity="0.06" />
                  <stop offset="78%" stopColor="#FF6B24" stopOpacity="0.46" />
                  <stop offset="92%" stopColor="#FF451C" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#FF451C" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Flat Team-Colored "X" Death Markers (CT #5CC8FF / T #FFB830; zero shadows/rings; layered strictly beneath alive players) */}
              <g data-testid="minimap-death-markers-layer">
                {deathMarkerState.deathMarkers.map((marker) => {
                  if (!matchesLevelFilter(marker.position)) return null;
                  const dPos = toSvgCoords(marker.position);
                  if (!dPos) return null;
                  const strokeColor = resolveDeathMarkerColor(marker.teamSide);
                  return (
                    <g
                      key={marker.id}
                      data-testid={`minimap-death-marker-${marker.steamId64}`}
                      data-team={marker.teamSide}
                      data-color={strokeColor}
                      transform={`translate(${dPos.x}, ${dPos.y})`}
                    >
                      <g className="animate-minimap-death-x-pop">
                        <line
                          x1={-deathXHalfSvg}
                          y1={-deathXHalfSvg}
                          x2={deathXHalfSvg}
                          y2={deathXHalfSvg}
                          stroke={strokeColor}
                          strokeWidth={deathXStrokeSvg}
                          strokeLinecap="square"
                        />
                        <line
                          x1={deathXHalfSvg}
                          y1={-deathXHalfSvg}
                          x2={-deathXHalfSvg}
                          y2={deathXHalfSvg}
                          stroke={strokeColor}
                          strokeWidth={deathXStrokeSvg}
                          strokeLinecap="square"
                        />
                      </g>
                    </g>
                  );
                })}
              </g>

              {/* C4 Bomb Icon (/icons/c4.svg) strictly when dropped (#FFB800) or planted (#FF2A4B) */}
              {c4SvgPos && (
                <g>
                  <circle
                    cx={c4SvgPos.x}
                    cy={c4SvgPos.y}
                    r={effectiveC4IconSize * (isC4PlantedOrDefusing ? 1.35 : 1.05)}
                    fill={
                      isC4PlantedOrDefusing
                        ? `url(#${svgInstanceId}-c4-planted-halo)`
                        : `url(#${svgInstanceId}-c4-dropped-halo)`
                    }
                  />
                  <image
                    data-testid="minimap-c4-marker"
                    data-c4-visual-state={isC4PlantedOrDefusing ? 'planted' : 'dropped'}
                    href="/icons/c4.svg"
                    x={c4SvgPos.x - effectiveC4IconSize / 2}
                    y={c4SvgPos.y - effectiveC4IconSize / 2}
                    width={effectiveC4IconSize}
                    height={effectiveC4IconSize}
                    preserveAspectRatio="xMidYMid meet"
                    filter={
                      isC4PlantedOrDefusing
                        ? `url(#${svgInstanceId}-c4-planted-filter)`
                        : `url(#${svgInstanceId}-c4-dropped-filter)`
                    }
                  />
                </g>
              )}

              {/* Alive Player Markers (CT/T Vertical Gradients, Crimson #FF2A4B Bomb Carrier, #FFFFFF ESL Legend Digits, Spectated White Ring) */}
              {alivePlayers.map((player) => {
                const pos = toSvgCoords(player.position);
                if (!pos) return null;

                const isCt = player.teamSide === 'CT';
                const isCarrier = Boolean(c4Carrier && c4Carrier.steamId64 === player.steamId64);
                const circleFill = isCarrier
                  ? '#FF2A4B'
                  : isCt
                  ? `url(#${svgInstanceId}-circle-ct-grad)`
                  : `url(#${svgInstanceId}-circle-t-grad)`;
                const pointerFill = player.isSpectated
                  ? '#FFFFFF'
                  : isCarrier
                  ? '#FF2A4B'
                  : isCt
                  ? hudTheme.ctBottomColor
                  : hudTheme.tBottomColor;
                const slotTextColor = '#FFFFFF';
                const hasForward = Boolean(
                  player.forward && (player.forward.x !== 0 || player.forward.y !== 0),
                );
                const headingDeg = hasForward ? computeLookAngleDeg(player.forward) : 0;

                return (
                  <g
                    key={player.steamId64}
                    data-testid={`minimap-player-${player.canonicalSlot}`}
                    data-bomb-carrier={String(isCarrier)}
                    data-spectated={String(Boolean(player.isSpectated))}
                    ref={(el) => {
                      if (el) {
                        playerGroupElsRef.current.set(player.steamId64, el);
                        const cur = smoothPlayersRef.current.get(player.steamId64);
                        const x = cur?.x ?? pos.x;
                        const y = cur?.y ?? pos.y;
                        el.setAttribute('transform', `translate(${x.toFixed(2)}, ${y.toFixed(2)})`);
                      } else {
                        playerGroupElsRef.current.delete(player.steamId64);
                      }
                    }}
                    className={onSelectPlayer ? 'pointer-events-auto cursor-pointer' : undefined}
                    onClick={
                      onSelectPlayer
                        ? (event) => {
                            event.stopPropagation();
                            onSelectPlayer(player);
                          }
                        : undefined
                    }
                  >
                    {onSelectPlayer && (
                      <>
                        <title>{`Watch [${player.hotkeyLabel}] ${player.alias}`}</title>
                        <circle cx={0} cy={0} r={effectiveCircleRadius * 1.45} fill="transparent" />
                      </>
                    )}
                    {/* Scaled directional pointer */}
                    {hasForward && (
                      <polygon
                        points={`0,${effectiveTriTipY} -${effectiveTriHalfW},${effectiveTriBaseY} ${effectiveTriHalfW},${effectiveTriBaseY}`}
                        ref={(el) => {
                          if (el) {
                            playerPointerElsRef.current.set(player.steamId64, el);
                            const cur = smoothPlayersRef.current.get(player.steamId64);
                            const deg = cur?.headingDeg ?? headingDeg;
                            el.setAttribute('transform', `rotate(${deg.toFixed(2)})`);
                          } else {
                            playerPointerElsRef.current.delete(player.steamId64);
                          }
                        }}
                        fill={pointerFill}
                        stroke="#0B0E14"
                        strokeWidth={effectiveTriStrokeWidth}
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Player Circle (crisp 1.5px solid white outline on every CT/T/bomb dot) */}
                    <circle
                      data-testid={`minimap-player-dot-${player.canonicalSlot}`}
                      cx={0}
                      cy={0}
                      r={effectiveCircleRadius}
                      fill={circleFill}
                      stroke="#FFFFFF"
                      strokeWidth={
                        player.isSpectated
                          ? spectatedWhiteRingSvgStroke
                          : effectivePlayerStrokeWidth
                      }
                    />

                    {/* Crisp 1.75px white border ring around currently spectated player */}
                    {player.isSpectated && (
                      <circle
                        data-testid={`minimap-spectated-ring-${player.canonicalSlot}`}
                        cx={0}
                        cy={0}
                        r={effectiveCircleRadius}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth={spectatedWhiteRingSvgStroke}
                      />
                    )}

                    {/* Centered slot number (1-5 CT, 6-0 T) rendered strictly in ESL Legend Regular (#FFFFFF) */}
                    <text
                      data-testid={`minimap-player-slot-text-${player.canonicalSlot}`}
                      x={0}
                      y={0}
                      dy="0em"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill={slotTextColor}
                      fontSize={effectiveSlotFontSize}
                      fontWeight={400}
                      fontFamily="var(--stagex-hud-font-legend, 'Legend', sans-serif)"
                      style={
                        {
                          fontVariantNumeric: 'tabular-nums',
                          lineHeight: 1,
                          textBoxTrim: 'trim-both',
                          textBoxEdge: 'cap alphabetic',
                        } as React.CSSProperties
                      }
                    >
                      {player.hotkeyLabel}
                    </text>
                  </g>
                );
              })}

              {/* Real-Time Gunshot Muzzle Flashes (120ms #FFF3C4) & Directional Bullet Tracers (150ms CT #00D2FF / T #FFB800) */}
              {gunshotState.activeGunshots.map((shot) => {
                if (!matchesLevelFilter(shot.position)) return null;
                const shotPos = toSvgCoords(shot.position);
                if (!shotPos) return null;

                const elapsedMs = animNowMs - shot.startedAtMs;
                if (elapsedMs >= shot.tracerDurationMs) return null;

                const tracerProgress = Math.min(1, Math.max(0, elapsedMs / shot.tracerDurationMs));
                const tracerEase = 1 - Math.pow(1 - tracerProgress, 3);
                const tracerOpacity = Math.max(0, Math.pow(1 - tracerProgress, 1.2));

                const muzzleProgress = Math.max(0, elapsedMs / shot.muzzleDurationMs);
                const showMuzzle = muzzleProgress < 1;
                const muzzleEase = showMuzzle ? 1 - Math.pow(1 - muzzleProgress, 2) : 1;
                const muzzleOpacity = showMuzzle ? Math.max(0, 1 - muzzleProgress) : 0;

                const shotHeadingDeg = computeLookAngleDeg(shot.forward);
                const barrelY = effectiveTriTipY;

                const maxTracerLen = (standalone ? 155 : 195) * invViewportScale;
                const curTracerLen = maxTracerLen * (0.38 + 0.62 * tracerEase);
                const tipY = barrelY - curTracerLen;
                const baseHalfW = (standalone ? 2.6 : 3.6) * invViewportScale;
                const coreHalfW = (standalone ? 1.15 : 1.6) * invViewportScale;
                const tracerTipHalfW = 0.45 * invViewportScale;
                const coreTipHalfW = 0.25 * invViewportScale;
                const coreTipY = barrelY - curTracerLen * 0.68;

                const ringR =
                  ((standalone ? 4.2 : 6.2) + muzzleEase * (standalone ? 9.5 : 13.5)) *
                  invViewportScale;
                const arcSpreadX = ringR * 0.866;
                const arcOffsetY = ringR * 0.5;
                const flashCoreR =
                  (standalone ? 3.2 : 4.6) * (1 - muzzleProgress * 0.45) * invViewportScale;

                return (
                  <g
                    key={shot.id}
                    data-testid={`minimap-gunshot-${shot.id}`}
                    data-team={shot.teamSide}
                    data-muzzle-active={String(showMuzzle)}
                    transform={`translate(${shotPos.x}, ${shotPos.y}) rotate(${shotHeadingDeg})`}
                  >
                    {/* Sleek tapered team-colored directional tracer streak */}
                    <polygon
                      points={`${-baseHalfW},${barrelY} ${baseHalfW},${barrelY} ${tracerTipHalfW},${tipY} ${-tracerTipHalfW},${tipY}`}
                      fill={
                        shot.teamSide === 'CT'
                          ? `url(#${svgInstanceId}-tracer-ct)`
                          : `url(#${svgInstanceId}-tracer-t)`
                      }
                      opacity={tracerOpacity}
                    />
                    {/* Bright white-tinted inner tracer core */}
                    <polygon
                      points={`${-coreHalfW},${barrelY} ${coreHalfW},${barrelY} ${coreTipHalfW},${coreTipY} ${-coreTipHalfW},${coreTipY}`}
                      fill={`url(#${svgInstanceId}-tracer-core)`}
                      opacity={tracerOpacity}
                    />

                    {/* Crisp glowing white-gold (#FFF3C4) muzzle flash ring & forward arc (120ms) */}
                    {showMuzzle && (
                      <g
                        opacity={muzzleOpacity}
                        filter={isLowOverheadBroadcast ? undefined : `url(#${svgInstanceId}-muzzle-glow)`}
                      >
                        <circle
                          cx={0}
                          cy={barrelY}
                          r={ringR * 0.72}
                          fill="none"
                          stroke={MUZZLE_FLASH_COLOR}
                          strokeWidth={
                            (standalone ? 1.4 : 2.0) *
                            (1 - muzzleProgress * 0.45) *
                            invViewportScale
                          }
                          opacity={0.78}
                        />
                        <path
                          d={`M ${-arcSpreadX} ${barrelY - arcOffsetY} A ${ringR} ${ringR} 0 0 1 ${arcSpreadX} ${barrelY - arcOffsetY}`}
                          fill="none"
                          stroke={MUZZLE_FLASH_COLOR}
                          strokeWidth={
                            (standalone ? 2.4 : 3.4) *
                            (1 - muzzleProgress * 0.4) *
                            invViewportScale
                          }
                          strokeLinecap="round"
                        />
                        <circle
                          cx={0}
                          cy={barrelY}
                          r={Math.max(1.2 * invViewportScale, flashCoreR)}
                          fill="#FFFFFF"
                          stroke={MUZZLE_FLASH_COLOR}
                          strokeWidth={(standalone ? 1.1 : 1.5) * invViewportScale}
                        />
                      </g>
                    )}
                  </g>
                );
              })}
              {/* Photonic Flashbang Starburst Pop (350ms) & Multi-Layered Concussive HE Fireball + Ember Sparks (450ms) — Zero Outlines */}
              {effectiveDetonations.map((ev) => {
                const pos = toSvgCoords(ev.position);
                if (!pos) return null;
                const rawProgress = Math.min(
                  1,
                  Math.max(0, (animNowMs - ev.startedAtMs) / ev.durationMs),
                );
                if (rawProgress >= 1) return null;

                const eased = 1 - Math.pow(1 - rawProgress, 2.4);
                const fastSnap = 1 - Math.pow(1 - rawProgress, 3.6);
                const isFlash = ev.type === 'flash';

                if (isFlash) {
                  const bloomOpacity = Math.max(0, Math.pow(1 - rawProgress, 1.25));
                  const starOpacity = Math.max(0, Math.pow(1 - rawProgress, 1.45));
                  const bloomR = (26 + 56 * eased) * invViewportScale;
                  const longRay = (22 + 64 * fastSnap) * invViewportScale;
                  const shortRay = (14 + 38 * fastSnap) * invViewportScale;
                  const rayHalfW = Math.max(1.8, (8.2 * (1 - rawProgress * 0.52))) * invViewportScale;
                  const diagHalfW = rayHalfW * 0.68;
                  const coreR = (18 * (1 - rawProgress * 0.4)) * invViewportScale;
                  const spinDeg = rawProgress * 16;

                  return (
                    <g
                      key={`detonation-${ev.id}`}
                      data-testid={`minimap-detonation-flash-${ev.id}`}
                      transform={`translate(${pos.x}, ${pos.y})`}
                    >
                      {/* Soft radiant photonic bloom */}
                      <circle
                        cx={0}
                        cy={0}
                        r={bloomR}
                        fill={`url(#${svgInstanceId}-flash-bloom)`}
                        opacity={bloomOpacity}
                        stroke="none"
                      />
                      {/* Crisp 8-point tapered starburst flare (zero stroke) */}
                      <g transform={`rotate(${spinDeg.toFixed(2)})`} opacity={starOpacity}>
                        {[0, 90].map((deg) => (
                          <polygon
                            key={`cardinal-${deg}`}
                            points={`0,${-longRay} ${rayHalfW},0 0,${longRay} ${-rayHalfW},0`}
                            transform={`rotate(${deg})`}
                            fill="#FFFFFF"
                            stroke="none"
                          />
                        ))}
                        {[45, 135].map((deg) => (
                          <polygon
                            key={`diag-${deg}`}
                            points={`0,${-shortRay} ${diagHalfW},0 0,${shortRay} ${-diagHalfW},0`}
                            transform={`rotate(${deg})`}
                            fill="#FFF7C8"
                            opacity={0.9}
                            stroke="none"
                          />
                        ))}
                      </g>
                      {/* Blinding white-hot center flare */}
                      <circle
                        cx={0}
                        cy={0}
                        r={coreR}
                        fill="#FFFFFF"
                        opacity={Math.max(0, 1 - rawProgress * 1.15)}
                        stroke="none"
                      />
                    </g>
                  );
                }

                // Multi-layered HE Grenade Explosion: thermal pressure wave + organic multi-lobe fireball + streaking embers
                const blastOpacity = Math.max(0, Math.pow(1 - rawProgress, 1.15));
                const waveR = (24 + 84 * eased) * invViewportScale;
                const mainR = (18 + 48 * fastSnap) * invViewportScale;
                const puffOffset = (10 + 24 * eased) * invViewportScale;
                const puffR = (12 + 24 * eased) * invViewportScale;
                const coreOpacity = Math.max(0, 1 - rawProgress * 2.2);
                const sparkStart = (14 + 34 * eased) * invViewportScale;
                const sparkEnd = (24 + 58 * eased) * invViewportScale;
                const sparkStrokeW = Math.max(1.4, (4.2 * (1 - rawProgress * 0.65))) * invViewportScale;

                return (
                  <g
                    key={`detonation-${ev.id}`}
                    data-testid={`minimap-detonation-he-${ev.id}`}
                    transform={`translate(${pos.x}, ${pos.y})`}
                  >
                    {/* Expanding soft thermal pressure wave (zero stroke) */}
                    <circle
                      cx={0}
                      cy={0}
                      r={waveR}
                      fill={`url(#${svgInstanceId}-he-shockwave)`}
                      opacity={Math.max(0, (1 - rawProgress) * 0.92)}
                      stroke="none"
                    />
                    {/* Multi-lobe organic volumetric fireball */}
                    <g opacity={blastOpacity}>
                      <circle
                        cx={-puffOffset * 0.72}
                        cy={-puffOffset * 0.56}
                        r={puffR * 0.94}
                        fill={`url(#${svgInstanceId}-he-fireball)`}
                        opacity={0.78}
                        stroke="none"
                      />
                      <circle
                        cx={puffOffset * 0.78}
                        cy={-puffOffset * 0.42}
                        r={puffR * 0.88}
                        fill={`url(#${svgInstanceId}-he-fireball)`}
                        opacity={0.76}
                        stroke="none"
                      />
                      <circle
                        cx={puffOffset * 0.52}
                        cy={puffOffset * 0.74}
                        r={puffR * 0.92}
                        fill={`url(#${svgInstanceId}-he-fireball)`}
                        opacity={0.76}
                        stroke="none"
                      />
                      <circle
                        cx={-puffOffset * 0.62}
                        cy={puffOffset * 0.68}
                        r={puffR * 0.86}
                        fill={`url(#${svgInstanceId}-he-fireball)`}
                        opacity={0.74}
                        stroke="none"
                      />
                      <circle
                        cx={0}
                        cy={0}
                        r={mainR}
                        fill={`url(#${svgInstanceId}-he-fireball)`}
                        stroke="none"
                      />
                    </g>
                    {/* 8 fast radial molten ember sparks streaking outward */}
                    <g opacity={Math.max(0, Math.pow(1 - rawProgress, 1.35))}>
                      {[12, 58, 102, 148, 194, 238, 284, 330].map((deg, idx) => {
                        const rad = (deg * Math.PI) / 180;
                        const lenScale = idx % 2 === 0 ? 1.0 : 0.78;
                        const x1 = Math.cos(rad) * sparkStart * lenScale;
                        const y1 = Math.sin(rad) * sparkStart * lenScale;
                        const x2 = Math.cos(rad) * sparkEnd * lenScale;
                        const y2 = Math.sin(rad) * sparkEnd * lenScale;
                        return (
                          <line
                            key={`ember-${deg}`}
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke={idx % 2 === 0 ? '#FFE680' : '#FF7E26'}
                            strokeWidth={sparkStrokeW}
                            strokeLinecap="round"
                          />
                        );
                      })}
                    </g>
                    {/* Brief white-hot ignition core flash */}
                    {coreOpacity > 0.01 && (
                      <circle
                        cx={0}
                        cy={0}
                        r={mainR * 0.44}
                        fill="#FFFCE6"
                        opacity={coreOpacity}
                        stroke="none"
                      />
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
};
