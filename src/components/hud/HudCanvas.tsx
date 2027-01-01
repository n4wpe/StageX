import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import type { BroadcastScene, HudPreviewBackdrop } from '../../types/stagex';
import type { MapVetoOverlayLifecycle } from '../../utils/mapVetoLogic';
import {
  clampHostTimescale,
  computeHudViewportScale,
  isTwoZoneEslScene,
  resolveDisplayedHudScene,
  resolveSceneWipeTransitionMode,
  resolveVerticalRailTransitionKind,
  type HudViewportScaleMetrics,
  type VerticalRailTransitionKind,
} from '../../utils/stagexLogic';
import {
  CLUTCH_1V1_ENTRY_DELAY_MS,
  INACTIVE_CLUTCH_1V1_LATCH,
  resolveClutch1v1LatchState,
  type Clutch1v1LatchState,
} from '../../utils/clutchLayoutLogic';
import { buildDemoHudRoster } from '../../utils/demoHudPlayers';
import { buildHudThemeCssVars, resolveHudTheme } from '../../utils/hudTheme';
import {
  buildHudFontCssVars,
  hasCustomHudFonts,
  hasCustomHudFontScales,
  resolveHudFonts,
} from '../../utils/hudFonts';
import { getLogoColorFilter } from '../../utils/logoColorMode';
import { VerticalWarpText } from '../shared/SquareWarpText';
import { BroadcastOverlays } from './BroadcastOverlays';
import { CustomKillfeed } from './CustomKillfeed';
import { FocusedPlayerCard } from './FocusedPlayerCard';
import { HudAudioStingerLayer } from './HudAudioStingerLayer';
import { HudOperatorTestDock } from './HudOperatorTestDock';
import {
  HudDemoPreviewProvider,
  HudEmbeddedProvider,
  HudLayoutScaleProvider,
  type HudDemoBombPreview,
  type HudDemoPhasePreview,
} from './HudModeContext';
import { PauseLowerThirdBug } from './PauseLowerThirdBug';
import { RoundHistoryBar } from './RoundHistoryBar';
import { FreezetimeStatPanels } from './FreezetimeStatPanels';
import { OverlayDemoTimescalePanel } from './OverlayDemoTimescalePanel';
import { OverlayObsCompanionPanel } from './OverlayObsCompanionPanel';
import { PlayerSidebars } from './PlayerSidebars';
import { TimeoutOverlay } from './TimeoutOverlay';
import { TopScoreboard } from './TopScoreboard';
import { AnnouncementScene } from './scenes/AnnouncementScene';
import { CasterCamScene, CasterOffSceneAudioBridge } from './scenes/CasterCamScene';
import { ChampionsScene } from './scenes/ChampionsScene';
import { DynamicComposedScene } from './scenes/DynamicComposedScene';
import { FixturesScene } from './scenes/FixturesScene';
import { MapComparisonScene } from './scenes/MapComparisonScene';
import { MapScoreMonumentScene } from './scenes/MapScoreMonumentScene';
import { MapVetoScene } from './scenes/MapVetoScene';
import { MatchupScene } from './scenes/MatchupScene';
import { MatchSummaryScene } from './scenes/MatchSummaryScene';
import { PlayerCamScene } from './scenes/PlayerCamScene';
import { PlayerComparisonScene } from './scenes/PlayerComparisonScene';
import { PlayerStatsScene } from './scenes/PlayerStatsScene';
import { PostMapScene } from './scenes/PostMapScene';
import { PostMatchScene } from './scenes/PostMatchScene';
import { SeriesWinnerScene } from './scenes/SeriesWinnerScene';
import { StandingsBracketScene } from './scenes/StandingsBracketScene';
import { StartingSoonScene } from './scenes/StartingSoonScene';
import { TeamCamScene } from './scenes/TeamCamScene';
import { TeamStatsScene } from './scenes/TeamStatsScene';
import { ThanksForWatchingScene } from './scenes/ThanksForWatchingScene';
import { TournamentInfoScene } from './scenes/TournamentInfoScene';
import { TournamentMvpScene } from './scenes/TournamentMvpScene';
import { scheduleUnthrottledTimeout } from '../../utils/unthrottledTicker';

interface HudCanvasProps {
  isObsMode?: boolean;
  backdrop?: HudPreviewBackdrop;
  embedded?: boolean;
  sceneOverride?: BroadcastScene;
  casterLivePreviewMuted?: boolean;
}

const PASS_THROUGH_WIPE_MS = 1050;
// 60ms buffer after IemArenaShell's 1160ms settle so the solid black outer frame paints
// before outgoingScene unmounts (eliminates any 1-frame transparent border flash).
const TWO_ZONE_WIPE_MS = 1220;

/**
 * Minimalist dark obsidian stage backdrop rendered behind legacy non-HUD scenes.
 */
function TacticalStageBackdrop({ isVisible }: { isVisible: boolean }) {
  return (
    <div
      data-testid="non-hud-stage-backdrop"
      className={`absolute inset-0 pointer-events-none overflow-hidden select-none transition-opacity duration-[550ms] ${
        isVisible
          ? 'opacity-100 ease-[var(--stagex-ease-out)]'
          : 'opacity-0 ease-[var(--stagex-ease-in)]'
      }`}
      style={{
        background:
          'radial-gradient(circle at 12% 16%, rgba(0, 210, 255, 0.09) 0%, transparent 44%), radial-gradient(circle at 88% 84%, rgba(255, 184, 0, 0.08) 0%, transparent 46%), linear-gradient(160deg, #0B0E14 0%, #0E131D 52%, #121722 100%)',
      }}
    >
      <div
        className="absolute top-0 left-0 right-0 h-[2px]"
        style={{
          background:
            'linear-gradient(90deg, rgba(0, 210, 255, 0.65) 0%, rgba(244, 246, 250, 0.08) 50%, rgba(255, 184, 0, 0.65) 100%)',
        }}
      />
    </div>
  );
}

export function HudCanvas({
  isObsMode = false,
  backdrop = 'MAP_STAGE',
  embedded = false,
  sceneOverride,
  casterLivePreviewMuted = false,
}: HudCanvasProps) {
  const { activeScene, hudMode, branding, tournament, overlayFlags, live, normalizedHud, players, matchConfig } =
    useStageX();
  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);
  const hudFonts = useMemo(() => resolveHudFonts(branding), [branding]);
  const hasCustomFonts = useMemo(() => hasCustomHudFonts(hudFonts), [hudFonts]);
  const hasFontScales = useMemo(() => hasCustomHudFontScales(hudFonts), [hudFonts]);
  const hostTimescale = clampHostTimescale(live.round.hostTimescale, 1);
  const hudCanvasCssVars = useMemo(
    () => ({
      ...buildHudThemeCssVars(hudTheme),
      ...buildHudFontCssVars(hudFonts),
      '--stagex-timescale': String(hostTimescale),
    }),
    [hudTheme, hudFonts, hostTimescale],
  );
  const isOverlayMode = useMemo(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('overlay') === 'true',
    [],
  );
  const showOverlayDemoSpeed = isOverlayMode && (overlayFlags.showOverlayDemoSpeed ?? true);
  const showOverlayObsCompanion = isOverlayMode && (overlayFlags.showOverlayObsCompanion ?? true);
  const hasOverlayCompanionLayer = showOverlayDemoSpeed || showOverlayObsCompanion;
  const [overlayInteractive, setOverlayInteractive] = useState(false);

  useEffect(() => {
    if (!hasOverlayCompanionLayer) {
      setOverlayInteractive(false);
      return undefined;
    }
    const bridge = window.stagexDesktop;
    if (!bridge) return undefined;
    let active = true;
    void bridge.getHudOverlayState?.().then((state) => {
      if (active && state) {
        setOverlayInteractive(Boolean(state.interactive));
      }
    });
    const unsubscribe = bridge.onHudOverlayStateChange?.((state) => {
      setOverlayInteractive(Boolean(state.interactive));
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [hasOverlayCompanionLayer]);

  useEffect(() => {
    if (!overlayInteractive || !hasOverlayCompanionLayer) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        window.stagexDesktop?.setOverlayInteractive?.(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [overlayInteractive, hasOverlayCompanionLayer]);

  const displayedScene = resolveDisplayedHudScene({
    activeScene,
    sceneOverride,
    isOverlayMode,
  });
  const vetoReplayNonce = overlayFlags.vetoReplayNonce ?? 0;
  const isTransparentCenterScene =
    displayedScene === 'IN_GAME_HUD' ||
    displayedScene === 'STARTING_SOON' ||
    displayedScene === 'MAP_VETO';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const obsViewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportMetrics, setViewportMetrics] = useState<HudViewportScaleMetrics>(() => {
    if (typeof window === 'undefined') {
      return computeHudViewportScale(1920, 1080, 0);
    }
    return computeHudViewportScale(
      window.innerWidth,
      window.innerHeight,
      isObsMode || embedded ? 0 : 32,
    );
  });
  const scale = viewportMetrics.scale;

  const [activeLayerScene, setActiveLayerScene] = useState<BroadcastScene>(displayedScene);
  const [outgoingScene, setOutgoingScene] = useState<BroadcastScene | null>(null);
  const [transitionSeq, setTransitionSeq] = useState(0);
  const [mapVetoDismissed, setMapVetoDismissed] = useState(false);
  const [demoCardsEnabled, setDemoCardsEnabled] = useState<boolean>(() => !isObsMode);
  const [demoPhasePreview, setDemoPhasePreview] = useState<HudDemoPhasePreview>('live');
  const [demoBombPreview, setDemoBombPreview] = useState<HudDemoBombPreview>(() =>
    isObsMode ? 'none' : 'planted',
  );
  const [demoExplosionNonce, setDemoExplosionNonce] = useState<number>(0);
  const [demoFocusedSteamId, setDemoFocusedSteamId] = useState<string | null>(null);
  const [demoFlashValue, setDemoFlashValue] = useState<number>(0);
  const [demo1v1Enabled, setDemo1v1Enabled] = useState<boolean>(false);
  const [demo1v1CamsEnabled, setDemo1v1CamsEnabled] = useState<boolean>(true);
  const [clutch1v1Latch, setClutch1v1Latch] = useState<Clutch1v1LatchState>(
    INACTIVE_CLUTCH_1V1_LATCH,
  );

  const isDemoModeActive =
    !isObsMode && demoCardsEnabled && normalizedHud.players1To10.length === 0;

  const isLeftTeamAFor1v1 = normalizedHud.leftTeam === normalizedHud.teamA;
  const demoRosterFor1v1 = useMemo(() => {
    if (!isDemoModeActive) return null;
    return buildDemoHudRoster({
      teamASide: normalizedHud.leftTeam.side,
      teamBSide: normalizedHud.rightTeam.side,
      teamAId: (isLeftTeamAFor1v1 ? matchConfig.teamAId : matchConfig.teamBId) || undefined,
      teamBId: (isLeftTeamAFor1v1 ? matchConfig.teamBId : matchConfig.teamAId) || undefined,
      configuredPlayers: players,
      focusedDemoSteamId: demoFocusedSteamId,
      demoFlashValue,
      demo1v1Enabled: demo1v1Enabled && demoPhasePreview !== 'freezetime',
      mapName: normalizedHud.normalizedMapName || matchConfig.currentMapName,
    });
  }, [
    isDemoModeActive,
    isLeftTeamAFor1v1,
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
    demoPhasePreview,
  ]);

  const effectiveLeftFor1v1 = demoRosterFor1v1
    ? demoRosterFor1v1.teamAPlayers
    : normalizedHud.leftTeam.players;
  const effectiveRightFor1v1 = demoRosterFor1v1
    ? demoRosterFor1v1.teamBPlayers
    : normalizedHud.rightTeam.players;
  const effectiveRoundPhaseFor1v1 = isDemoModeActive
    ? demoPhasePreview === 'freezetime'
      ? 'freezetime'
      : live.round.phase === 'over'
        ? 'over'
        : 'live'
    : normalizedHud.round.phase;
  const effectiveMapPhaseFor1v1 = isDemoModeActive ? 'live' : live.map.phase;
  const is1v1LayoutDisabled =
    hudMode === 'REPLAY' ||
    displayedScene !== 'IN_GAME_HUD' ||
    !(overlayFlags.auto1v1Mode ?? true);

  const nextClutch1v1Target = resolveClutch1v1LatchState({
    previousLatch: clutch1v1Latch,
    leftPlayers: effectiveLeftFor1v1,
    rightPlayers: effectiveRightFor1v1,
    mapPhase: effectiveMapPhaseFor1v1,
    roundPhase: effectiveRoundPhaseFor1v1,
    disabled: is1v1LayoutDisabled,
  });
  const target1v1Active = nextClutch1v1Target.active;
  const target1v1LeftId = nextClutch1v1Target.leftSteamId64;
  const target1v1RightId = nextClutch1v1Target.rightSteamId64;

  useEffect(() => {
    if (!target1v1Active) {
      if (
        clutch1v1Latch.active ||
        clutch1v1Latch.leftSteamId64 !== null ||
        clutch1v1Latch.rightSteamId64 !== null
      ) {
        setClutch1v1Latch(INACTIVE_CLUTCH_1V1_LATCH);
      }
      return undefined;
    }

    if (clutch1v1Latch.active) {
      if (
        clutch1v1Latch.leftSteamId64 !== target1v1LeftId ||
        clutch1v1Latch.rightSteamId64 !== target1v1RightId
      ) {
        setClutch1v1Latch({
          active: true,
          leftSteamId64: target1v1LeftId,
          rightSteamId64: target1v1RightId,
        });
      }
      return undefined;
    }

    // Hold full 5v5 side card rows for 1 second when a 1v1 begins before transitioning to the 1v1 layout.
    // If the duel ends or state changes before 1s elapses, cleanup cancels the pending transition cleanly.
    return scheduleUnthrottledTimeout(() => {
      setClutch1v1Latch({
        active: true,
        leftSteamId64: target1v1LeftId,
        rightSteamId64: target1v1RightId,
      });
    }, CLUTCH_1V1_ENTRY_DELAY_MS);
  }, [
    clutch1v1Latch.active,
    clutch1v1Latch.leftSteamId64,
    clutch1v1Latch.rightSteamId64,
    target1v1Active,
    target1v1LeftId,
    target1v1RightId,
  ]);

  const triggerDemoBombExplosion = useCallback(() => {
    setDemoPhasePreview('live');
    setDemoBombPreview('exploded');
    setDemoExplosionNonce((n) => n + 1);
  }, []);

  const demoPreviewContextValue = useMemo(
    () => ({
      demoCardsEnabled: !isObsMode && demoCardsEnabled,
      setDemoCardsEnabled,
      demoPhasePreview,
      setDemoPhasePreview,
      demoBombPreview: isObsMode ? ('none' as const) : demoBombPreview,
      setDemoBombPreview,
      demoExplosionNonce,
      triggerDemoBombExplosion,
      demoFocusedSteamId,
      setDemoFocusedSteamId,
      demoFlashValue,
      setDemoFlashValue,
      demo1v1Enabled,
      setDemo1v1Enabled,
      demo1v1CamsEnabled,
      setDemo1v1CamsEnabled,
      clutch1v1Latch,
      isObsMode,
      isOverlayMode,
    }),
    [
      isObsMode,
      isOverlayMode,
      demoCardsEnabled,
      demoPhasePreview,
      demoBombPreview,
      demoExplosionNonce,
      triggerDemoBombExplosion,
      demoFocusedSteamId,
      demoFlashValue,
      demo1v1Enabled,
      demo1v1CamsEnabled,
      clutch1v1Latch,
    ],
  );
  const prevVetoReplayNonceRef = useRef<number>(vetoReplayNonce);
  const [activeRailTransitionKind, setActiveRailTransitionKind] =
    useState<VerticalRailTransitionKind>(() =>
      resolveVerticalRailTransitionKind({
        embedded,
        incomingScene: displayedScene,
        outgoingScene: null,
      }),
    );
  const cancelTransitionTimerRef = useRef<(() => void) | null>(null);

  const handleMapVetoLifecycleChange = useCallback((nextLifecycle: MapVetoOverlayLifecycle) => {
    if (nextLifecycle === 'dismissed') {
      setMapVetoDismissed(true);
    } else if (nextLifecycle === 'entering' || nextLifecycle === 'visible') {
      setMapVetoDismissed(false);
    }
  }, []);

  // Explicitly reset Map Veto dismissal only when the producer triggers Show / Replay Map Veto
  useEffect(() => {
    if (vetoReplayNonce !== prevVetoReplayNonceRef.current) {
      prevVetoReplayNonceRef.current = vetoReplayNonce;
      setMapVetoDismissed(false);
    }
  }, [vetoReplayNonce]);

  useEffect(() => {
    if (displayedScene === activeLayerScene) return;

    // Entering MAP_VETO explicitly from Director arms a fresh entrance
    if (displayedScene === 'MAP_VETO') {
      setMapVetoDismissed(false);
    }

    if (embedded) {
      if (cancelTransitionTimerRef.current) {
        cancelTransitionTimerRef.current();
        cancelTransitionTimerRef.current = null;
      }
      setOutgoingScene(null);
      setActiveLayerScene(displayedScene);
      setActiveRailTransitionKind('SETTLED');
      return;
    }

    const nextTransitionKind = resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: displayedScene,
      outgoingScene: activeLayerScene,
    });
    setActiveRailTransitionKind(nextTransitionKind);
    // If leaving MAP_VETO after it already finished exiting & unmounted, never resurrect it in outgoingScene
    setOutgoingScene(activeLayerScene === 'MAP_VETO' && mapVetoDismissed ? null : activeLayerScene);
    setActiveLayerScene(displayedScene);
    setTransitionSeq((n) => n + 1);

    if (cancelTransitionTimerRef.current) {
      cancelTransitionTimerRef.current();
    }
    const transitionMs = isTwoZoneEslScene(displayedScene)
      ? TWO_ZONE_WIPE_MS
      : PASS_THROUGH_WIPE_MS;
    cancelTransitionTimerRef.current = scheduleUnthrottledTimeout(() => {
      cancelTransitionTimerRef.current = null;
      setOutgoingScene(null);
      setActiveRailTransitionKind('SETTLED');
    }, transitionMs);
  }, [displayedScene, activeLayerScene, embedded, mapVetoDismissed]);

  useEffect(() => {
    if (embedded || transitionSeq !== 0 || activeRailTransitionKind === 'SETTLED') {
      return undefined;
    }
    return scheduleUnthrottledTimeout(() => {
      setActiveRailTransitionKind('SETTLED');
    }, TWO_ZONE_WIPE_MS);
  }, [embedded, transitionSeq, activeRailTransitionKind]);

  useEffect(() => {
    return () => {
      if (cancelTransitionTimerRef.current) {
        cancelTransitionTimerRef.current();
      }
    };
  }, []);

  useEffect(() => {
    const updateScale = () => {
      if (isObsMode) {
        const el = obsViewportRef.current;
        const vw = el && el.clientWidth > 0 ? el.clientWidth : window.innerWidth;
        const vh = el && el.clientHeight > 0 ? el.clientHeight : window.innerHeight;
        setViewportMetrics(computeHudViewportScale(vw, vh, 0));
        return;
      }
      const el = containerRef.current;
      if (!el) return;
      const pad = embedded ? 0 : 32;
      setViewportMetrics(computeHudViewportScale(el.clientWidth, el.clientHeight, pad));
    };

    updateScale();
    const ro = new ResizeObserver(updateScale);
    if (isObsMode) {
      if (obsViewportRef.current) {
        ro.observe(obsViewportRef.current);
      }
    } else if (containerRef.current) {
      ro.observe(containerRef.current);
    }
    window.addEventListener('resize', updateScale);
    window.visualViewport?.addEventListener('resize', updateScale);
    document.addEventListener('fullscreenchange', updateScale);
    document.addEventListener('webkitfullscreenchange', updateScale);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateScale);
      window.visualViewport?.removeEventListener('resize', updateScale);
      document.removeEventListener('fullscreenchange', updateScale);
      document.removeEventListener('webkitfullscreenchange', updateScale);
    };
  }, [isObsMode, embedded]);

  const renderSceneContent = (sceneToRender: BroadcastScene, isActiveLayer: boolean) => {
    switch (sceneToRender) {
      case 'STARTING_SOON':
        return (
          <StartingSoonScene
            isPreviewActive={isActiveLayer && sceneToRender === 'STARTING_SOON'}
            previewVisualOnly={embedded || !isActiveLayer}
            isObsMode={isObsMode}
          />
        );
      case 'MAP_VETO':
        if (!isActiveLayer && mapVetoDismissed) {
          return null;
        }
        return (
          <MapVetoScene
            forceDismissed={!isActiveLayer && mapVetoDismissed}
            onLifecycleChange={isActiveLayer ? handleMapVetoLifecycleChange : undefined}
          />
        );
      case 'MATCHUP_VS':
        return <MatchupScene />;
      case 'HALFTIME_SCORE':
        return <MapScoreMonumentScene mode="HALFTIME" />;
      case 'FINAL_MAP_SCORE':
        return <MapScoreMonumentScene mode="FINAL_MAP" />;
      case 'POST_MAP':
        return <PostMapScene />;
      case 'SERIES_WINNER':
        return <SeriesWinnerScene />;
      case 'POST_MATCH_MVP':
        return <PostMatchScene />;
      case 'MATCH_SUMMARY':
        return <MatchSummaryScene />;
      case 'TOURNAMENT_INFO':
        return <TournamentInfoScene />;
      case 'STANDINGS_BRACKET':
        return <StandingsBracketScene />;
      case 'PLAYER_STATS':
        return <PlayerStatsScene />;
      case 'TEAM_STATS':
        return <TeamStatsScene />;
      case 'PLAYER_COMPARISON':
        return <PlayerComparisonScene />;
      case 'MAP_COMPARISON':
        return <MapComparisonScene />;
      case 'FIXTURES':
        return <FixturesScene />;
      case 'ANNOUNCEMENT':
        return <AnnouncementScene />;
      case 'CHAMPIONS':
        return <ChampionsScene />;
      case 'TOURNAMENT_MVP':
        return <TournamentMvpScene />;
      case 'THANKS_FOR_WATCHING':
        return <ThanksForWatchingScene />;
      case 'CASTER_CAM':
        return (
          <CasterCamScene
            isActiveLayer={isActiveLayer}
            livePreviewMuted={casterLivePreviewMuted}
          />
        );
      case 'TEAM_CAM':
        return (
          <TeamCamScene
            isActiveLayer={isActiveLayer}
            livePreviewMuted={casterLivePreviewMuted}
          />
        );
      case 'PLAYER_CAM':
        return (
          <PlayerCamScene
            isActiveLayer={isActiveLayer}
            livePreviewMuted={casterLivePreviewMuted}
          />
        );
      case 'DYNAMIC_SCENE':
        return <DynamicComposedScene />;
      case 'IN_GAME_HUD':
      default: {
        const masterOpacity = hudTheme.masterHudOpacity / 100;
        if (hudMode === 'REPLAY') {
          return (
            <div
              data-testid="scene-replay-minimal-hud"
              data-game-source={live.gameSource}
              style={{ opacity: masterOpacity }}
              className="w-full h-full relative bg-transparent"
            >
              <BroadcastOverlays replayMinimalOnly />
              <CustomKillfeed replayMinimalOnly />
              <TopScoreboard hideMapWinPips hideEyebrowHeader />
              {overlayInteractive && hasOverlayCompanionLayer && (
                <div
                  data-testid="overlay-interact-backdrop"
                  onClick={() => window.stagexDesktop?.setOverlayInteractive?.(false)}
                  className="pointer-events-auto fixed inset-0 z-[34] bg-transparent cursor-default"
                  title="Click anywhere outside panels (or press Esc / Alt+I) to return to CS:GO / CS2"
                />
              )}
              {showOverlayDemoSpeed && <OverlayDemoTimescalePanel />}
              {showOverlayObsCompanion && <OverlayObsCompanionPanel />}
              <PlayerSidebars replayMinimalMode />
              <FocusedPlayerCard replayMinimalMode hideSponsorBar />
            </div>
          );
        }
        return (
          <div
            data-testid="scene-in-game-hud"
            data-game-source={live.gameSource}
            style={{ opacity: masterOpacity }}
            className="w-full h-full relative bg-transparent"
          >
            <BroadcastOverlays />
            <CustomKillfeed />
            <TopScoreboard />
            {overlayInteractive && hasOverlayCompanionLayer && (
              <div
                data-testid="overlay-interact-backdrop"
                onClick={() => window.stagexDesktop?.setOverlayInteractive?.(false)}
                className="pointer-events-auto fixed inset-0 z-[34] bg-transparent cursor-default"
                title="Click anywhere outside panels (or press Esc / Alt+I) to return to CS:GO / CS2"
              />
            )}
            {showOverlayDemoSpeed && <OverlayDemoTimescalePanel />}
            {showOverlayObsCompanion && <OverlayObsCompanionPanel />}
            <PlayerSidebars />
            <FocusedPlayerCard />
            <RoundHistoryBar />
            <FreezetimeStatPanels />
            <TimeoutOverlay />
            <PauseLowerThirdBug />
          </div>
        );
      }
    }
  };

  const activeIsTwoZone = isTwoZoneEslScene(activeLayerScene);
  const outgoingIsTransparent =
    outgoingScene === 'IN_GAME_HUD' ||
    outgoingScene === 'STARTING_SOON' ||
    outgoingScene === 'MAP_VETO';
  const shouldRenderBackdrop =
    !isObsMode &&
    !activeIsTwoZone &&
    (!isTransparentCenterScene || (outgoingScene !== null && !outgoingIsTransparent));
  const isTransitioning = outgoingScene !== null;
  const wipeTransitionMode = resolveSceneWipeTransitionMode({
    embedded,
    incomingScene: activeLayerScene,
    outgoingScene,
  });
  const usePassThroughRailWipe =
    transitionSeq > 0 &&
    wipeTransitionMode === 'PASS_THROUGH_RAIL' &&
    outgoingScene !== null;

  const railSeasonLabel = (
    branding.tourneyPanelSeasonLabel ||
    tournament.season ||
    ''
  )
    .trim()
    .toUpperCase();
  const railTournamentLabel = (
    branding.tourneyPanelTournamentLabel ||
    branding.tournamentTitle ||
    tournament.name ||
    'STAGEX'
  )
    .trim()
    .toUpperCase();
  const railOrganizerUrl = (branding.organizerLogoUrl || '').trim();
  const railOrganizerFilter = getLogoColorFilter(branding.organizerLogoColorMode);

  const isAdaptiveHudStage =
    !embedded &&
    (isObsMode || activeLayerScene === 'IN_GAME_HUD' || outgoingScene === 'IN_GAME_HUD');
  const adaptiveComponentScale = isAdaptiveHudStage ? scale : 1;
  const isAdaptiveComponentLayout = isAdaptiveHudStage && !viewportMetrics.isExact1080p;

  // Always position absolutely even at exact 1920x1080 (OBS default) so outgoing, incoming,
  // pass-through curtain, and stinger layers stack directly at (0, 0) instead of displacing
  // each other down to y=1080 (off-screen below overflow-hidden) during scene transitions.
  const centered1080pBoxStyle: React.CSSProperties = viewportMetrics.isExact1080p
    ? {
        width: 1920,
        height: 1080,
        position: 'absolute',
        top: 0,
        left: 0,
      }
    : {
        width: 1920,
        height: 1080,
        position: 'absolute',
        top: '50%',
        left: '50%',
        transform: `translate(-50%, -50%) scale(${scale})`,
        transformOrigin: 'center center',
      };

  const renderCanvasLayers = (keyPrefix: 'obs' | 'preview', useAdaptiveStage: boolean) => {
    const outgoingIsHud = outgoingScene === 'IN_GAME_HUD';
    const activeIsHud = activeLayerScene === 'IN_GAME_HUD';

    return (
      <HudLayoutScaleProvider
        componentScale={useAdaptiveStage ? scale : 1}
        isAdaptiveLayout={useAdaptiveStage && !viewportMetrics.isExact1080p}
      >
        {shouldRenderBackdrop && <TacticalStageBackdrop isVisible={!isTransparentCenterScene} />}
        <div
          className={
            useAdaptiveStage
              ? 'relative z-10 h-full w-full overflow-hidden'
              : 'relative z-10 h-[1080px] w-[1920px] overflow-hidden'
          }
        >
          {outgoingScene && outgoingScene !== activeLayerScene && (
            <HudEmbeddedProvider embedded={true} railTransitionKind="SETTLED" isTransitioning={false}>
              <div
                key={`${keyPrefix}-out-${outgoingScene}-${transitionSeq}`}
                data-testid="hud-outgoing-scene-layer"
                aria-hidden="true"
                style={useAdaptiveStage && !outgoingIsHud ? centered1080pBoxStyle : undefined}
                className={`pointer-events-none ${
                  useAdaptiveStage && !outgoingIsHud
                    ? 'z-[1]'
                    : 'absolute inset-0 z-[1] h-full w-full'
                }`}
              >
                {usePassThroughRailWipe ? (
                  <div className="animate-passthrough-out h-full w-full">
                    {renderSceneContent(outgoingScene, false)}
                  </div>
                ) : (
                  renderSceneContent(outgoingScene, false)
                )}
              </div>
            </HudEmbeddedProvider>
          )}
          <HudEmbeddedProvider
            embedded={embedded}
            railTransitionKind={activeRailTransitionKind}
            isTransitioning={isTransitioning}
          >
            <div
              key={`${keyPrefix}-in-${activeLayerScene}-${transitionSeq}`}
              data-testid="hud-incoming-scene-layer"
              style={useAdaptiveStage && !activeIsHud ? centered1080pBoxStyle : undefined}
              className={
                useAdaptiveStage && !activeIsHud
                  ? 'z-[2]'
                  : 'absolute inset-0 z-[2] h-full w-full'
              }
            >
              {usePassThroughRailWipe ? (
                <div className="animate-passthrough-in h-full w-full">
                  {renderSceneContent(activeLayerScene, true)}
                </div>
              ) : (
                renderSceneContent(activeLayerScene, true)
              )}
            </div>
          </HudEmbeddedProvider>
          {usePassThroughRailWipe && (
            <div
              style={useAdaptiveStage ? centered1080pBoxStyle : undefined}
              className={
                useAdaptiveStage
                  ? 'pointer-events-none z-40 overflow-visible'
                  : 'pointer-events-none absolute inset-0 z-40'
              }
            >
              <div
                key={`${keyPrefix}-passthrough-rail-${activeLayerScene}-${transitionSeq}`}
                data-testid="passthrough-vertical-rail-wipe"
                aria-hidden="true"
                className="animate-passthrough-curtain pointer-events-none absolute top-0 left-0 z-40 flex h-[1080px] w-[2073px] overflow-hidden"
              >
                <div className="h-[1080px] w-[1920px] bg-[#000000]" />
                <aside
                  style={{ backgroundColor: '#000000', border: 'none', outline: 'none', boxShadow: 'none' }}
                  className="flex h-[1080px] w-[153px] shrink-0 flex-col items-center justify-between py-[52px]"
                >
                  <div className="flex flex-1 items-start justify-center overflow-visible pt-2">
                    {railSeasonLabel && (
                      <VerticalWarpText
                        text={railSeasonLabel}
                        availableHeightPx={340}
                        endPaddingPx={4}
                        style={{
                          fontFamily:
                            "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                        }}
                        className="legend-trim text-[21px] font-bold uppercase leading-none tracking-[4px] text-[#FFFFFF]/85"
                      />
                    )}
                  </div>
                  <div className="my-4 flex flex-[1.4] items-center justify-center overflow-visible">
                    <VerticalWarpText
                      text={railTournamentLabel}
                      availableHeightPx={420}
                      endPaddingPx={4}
                      style={{
                        fontFamily:
                          "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                      }}
                      className="legend-trim text-[21px] font-bold uppercase leading-none tracking-[4px] text-[#FFFFFF]"
                    />
                  </div>
                  <div className="flex h-[96px] w-[108px] shrink-0 items-center justify-center overflow-hidden pb-1">
                    {railOrganizerUrl && (
                      <img
                        src={railOrganizerUrl}
                        alt="Tournament Organizer"
                        referrerPolicy="no-referrer"
                        style={railOrganizerFilter ? { filter: railOrganizerFilter } : undefined}
                        className="max-h-[82px] max-w-[96px] object-contain"
                      />
                    )}
                  </div>
                </aside>
              </div>
            </div>
          )}
        </div>
        {isOverlayMode ? (
          <HudAudioStingerLayer
            previewVisualOnly={embedded}
            isObsMode={keyPrefix === 'obs'}
            audioOnly
          />
        ) : useAdaptiveStage ? (
          <div style={centered1080pBoxStyle} className="pointer-events-none absolute z-50">
            <HudAudioStingerLayer
              previewVisualOnly={embedded}
              isObsMode={keyPrefix === 'obs'}
            />
          </div>
        ) : (
          <HudAudioStingerLayer
            previewVisualOnly={embedded}
            isObsMode={keyPrefix === 'obs'}
          />
        )}
        <CasterOffSceneAudioBridge
          isCasterCamOnAir={activeLayerScene === 'CASTER_CAM' || outgoingScene === 'CASTER_CAM'}
          embedded={embedded}
        />
      </HudLayoutScaleProvider>
    );
  };

  if (isObsMode) {
    return (
      <HudDemoPreviewProvider value={demoPreviewContextValue}>
        <HudEmbeddedProvider
          embedded={embedded}
          railTransitionKind={activeRailTransitionKind}
          isTransitioning={isTransitioning}
        >
          <div
            ref={obsViewportRef}
            data-testid="obs-hud-viewport"
            data-obs-scale={scale.toFixed(4)}
            data-adaptive-stage={isAdaptiveComponentLayout ? 'true' : 'false'}
            className="flex h-screen w-screen items-center justify-center overflow-hidden bg-transparent"
          >
            <div
              style={{
                width: viewportMetrics.adaptiveStageWidthPx,
                height: viewportMetrics.adaptiveStageHeightPx,
              }}
              className="relative shrink-0 overflow-hidden bg-transparent"
            >
              <main
                data-testid="obs-hud-canvas"
                data-stagex-hud-canvas="true"
                data-overlay-mode={isOverlayMode ? 'true' : 'false'}
                data-stagex-hud-scale={String(adaptiveComponentScale)}
                data-stagex-custom-fonts={hasCustomFonts ? 'true' : 'false'}
                data-stagex-font-scaled={hasFontScales ? 'true' : 'false'}
                data-scene={displayedScene}
                data-hud-mode={hudMode}
                data-transitioning={isTransitioning ? 'true' : 'false'}
                data-rail-transition={activeRailTransitionKind}
                style={{
                  ...hudCanvasCssVars,
                  width: viewportMetrics.adaptiveStageWidthPx,
                  height: viewportMetrics.adaptiveStageHeightPx,
                }}
                className="obs-canvas bg-transparent"
              >
                {renderCanvasLayers('obs', true)}
              </main>
            </div>
          </div>
        </HudEmbeddedProvider>
      </HudDemoPreviewProvider>
    );
  }

  const backdropClass = isTransparentCenterScene
    ? backdrop === 'TRANSPARENT_GRID'
      ? 'obs-cutout-preview bg-transparent'
      : 'bg-transparent'
    : 'bg-[#07090E]';

  const previewFrameWidthPx = isAdaptiveHudStage
    ? viewportMetrics.adaptiveStageWidthPx
    : viewportMetrics.scaledWidthPx;
  const previewFrameHeightPx = isAdaptiveHudStage
    ? viewportMetrics.adaptiveStageHeightPx
    : viewportMetrics.scaledHeightPx;

  return (
    <HudDemoPreviewProvider value={demoPreviewContextValue}>
      <HudEmbeddedProvider
        embedded={embedded}
        railTransitionKind={activeRailTransitionKind}
        isTransitioning={isTransitioning}
      >
        <div
          ref={containerRef}
          className={
            embedded
              ? 'w-full aspect-video relative overflow-hidden bg-transparent border border-white/10'
              : `w-full h-screen flex items-center justify-center p-4 overflow-hidden ${
                  isTransparentCenterScene ? 'bg-transparent' : 'bg-[#05080e]'
                }`
          }
        >
          <div
            style={{
              width: previewFrameWidthPx,
              height: previewFrameHeightPx,
            }}
            className={`relative shrink-0 overflow-hidden border border-white/10 ${backdropClass}`}
          >
            <div
              data-testid="hud-preview-canvas"
              data-stagex-hud-canvas="true"
              data-stagex-hud-scale={isAdaptiveHudStage ? String(scale) : undefined}
              data-stagex-custom-fonts={hasCustomFonts ? 'true' : 'false'}
              data-stagex-font-scaled={hasFontScales ? 'true' : 'false'}
              data-scene={displayedScene}
              data-hud-mode={hudMode}
              data-transitioning={isTransitioning ? 'true' : 'false'}
              data-rail-transition={activeRailTransitionKind}
              style={
                isAdaptiveHudStage
                  ? {
                      ...hudCanvasCssVars,
                      width: viewportMetrics.adaptiveStageWidthPx,
                      height: viewportMetrics.adaptiveStageHeightPx,
                    }
                  : {
                      ...hudCanvasCssVars,
                      width: 1920,
                      height: 1080,
                      transform: `scale(${scale})`,
                      transformOrigin: 'top left',
                      position: 'absolute',
                      top: 0,
                      left: 0,
                    }
              }
              className="obs-canvas bg-transparent"
            >
              {renderCanvasLayers('preview', isAdaptiveHudStage)}
            </div>
          </div>
          {!embedded && <HudOperatorTestDock />}
        </div>
      </HudEmbeddedProvider>
    </HudDemoPreviewProvider>
  );
}
