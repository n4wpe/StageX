import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, MousePointerClick, Trophy } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useHudTranslation } from '../../context/LanguageContext';
import type { SponsorLogoItem } from '../../types/stagex';
import { MAP_DISPLAY_NAMES } from '../../utils/defaultData';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../utils/logoColorMode';
import {
  computeDisplayRoundNumber,
  computeFlashOpacity,
  computeSxRating2Breakdown,
  formatEquipValueUsd,
  formatLossBonusUsd,
  FREEZETIME_IMPACT_DURATION_MS,
  FREEZETIME_SUBPANEL_EXIT_MS,
  isScoreboardMatchPausedState,
  normalizeMapKey,
  OVERTIME_PANEL_SLIDE_MS,
  resolveFreezetimeSubPanelPhase,
  resolveMapScreenshot,
  resolveScoreboardOvertimeInfo,
} from '../../utils/stagexLogic';
import { computeDualTeamTimeoutEconomy } from '../../utils/tacticalTimeoutLogic';
import {
  resolveHudSeriesMapSteps,
  shouldHideHudMapInfoPanels,
} from '../../utils/mapVetoLogic';
import { SquareWarpText } from '../shared/SquareWarpText';
import { TeamLogo } from '../shared/TeamLogo';
import { MapCrestEmblem } from '../shared/MapCrestEmblem';
import { BroadcastMinimap } from './BroadcastMinimap';
import { TacticalBladeWipe } from './TacticalBladeWipe';
import { useHudWindowBackground } from '../../utils/hudBgLoader';
import {
  DEFAULT_HUD_THEME_CONFIG,
  hexToRgbTuple,
  hexWithOpacityPct,
  resolveHudTheme,
  resolveThemedSideVerticalGradient,
} from '../../utils/hudTheme';
import {
  computeTimeoutHudTransition,
  useTimeoutHudChoreography,
} from '../../utils/timeoutHudChoreography';
import {
  HUD_COMPONENT_TRIGGER_DURATION_MS,
  HUD_COMPONENT_TRIGGER_EASE,
} from '../../utils/hudComponentTriggers';
import { HUD_CUBIC_IN, HUD_CUBIC_OUT } from '../../utils/hudEasingPresets';
import { useHudComponentTrigger } from './useHudComponentTrigger';
import { buildDemoHudRoster } from '../../utils/demoHudPlayers';
import { useHudDemoPreview } from './HudModeContext';
import { HudComponentAnchor } from './HudComponentAnchor';
import { scheduleUnthrottledTimeout } from '../../utils/unthrottledTicker';

// TODO: Insert Mockplus SVG/CSS layout here - Top-Left Minimap, Top-Right Freezetime Series Map Stack <-> Players Alive / Clutch, Freezetime 313x290 Impact Player Spotlight Card

const ALIVE_ODOMETER_DURATION_MS = 520;

interface AliveOdometerDigitProps {
  count: number;
  color: string;
  testId: string;
}

const AliveOdometerDigit: React.FC<AliveOdometerDigitProps> = ({ count, color, testId }) => {
  const prevCountRef = useRef<number>(count);
  const clearTimerRef = useRef<(() => void) | null>(null);
  const [rollState, setRollState] = useState<{
    outgoing: number | null;
    incoming: number;
    direction: 'up' | 'down';
    nonce: number;
  }>({
    outgoing: null,
    incoming: count,
    direction: 'down',
    nonce: 0,
  });

  useEffect(() => {
    const prev = prevCountRef.current;
    if (count === prev) return;

    if (clearTimerRef.current !== null) {
      clearTimerRef.current();
      clearTimerRef.current = null;
    }

    const direction: 'up' | 'down' = count < prev ? 'down' : 'up';
    setRollState((cur) => ({
      outgoing: prev,
      incoming: count,
      direction,
      nonce: cur.nonce + 1,
    }));

    clearTimerRef.current = scheduleUnthrottledTimeout(() => {
      setRollState((cur) => ({ ...cur, outgoing: null }));
      clearTimerRef.current = null;
    }, ALIVE_ODOMETER_DURATION_MS + 40);

    prevCountRef.current = count;
  }, [count]);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current !== null) {
        clearTimerRef.current();
      }
    };
  }, []);

  const isRolling = rollState.outgoing !== null;
  const outAnimClass =
    rollState.direction === 'down'
      ? 'animate-alive-odometer-down-out'
      : 'animate-alive-odometer-up-out';
  const inAnimClass =
    rollState.direction === 'down'
      ? 'animate-alive-odometer-down-in'
      : 'animate-alive-odometer-up-in';

  return (
    <div
      data-testid={`${testId}-odometer`}
      data-rolling={String(isRolling)}
      data-direction={rollState.direction}
      className="relative h-full w-full overflow-hidden"
    >
      {isRolling && (
        <span
          key={`out-${rollState.nonce}`}
          data-testid={`${testId}-outgoing`}
          aria-hidden="true"
          style={{ color }}
          className={`${outAnimClass} absolute inset-0 flex items-center justify-center`}
        >
          <span className="font-legend legend-cap-29 font-bold tabular-nums">
            <span className="optical-legend">{rollState.outgoing}</span>
          </span>
        </span>
      )}
      <span
        key={isRolling ? `in-${rollState.nonce}` : 'rest'}
        data-testid={testId}
        style={{ color }}
        className={`${
          isRolling ? inAnimClass : ''
        } absolute inset-0 flex items-center justify-center`}
      >
        <span className="font-legend legend-cap-29 font-bold tabular-nums">
          <span className="optical-legend">{rollState.incoming}</span>
        </span>
      </span>
    </div>
  );
};

function formatCompactMapName(raw: string): string {
  const key = normalizeMapKey(raw);
  if (key && MAP_DISPLAY_NAMES[key]) return MAP_DISPLAY_NAMES[key].toUpperCase();
  return (raw || '')
    .replace(/^workshop\/\d+\//i, '')
    .replace(/^(de_|cs_)/i, '')
    .replace(/\s*\((?:lower|upper)\)\s*$/i, '')
    .replace(/_(?:lower|upper)$/i, '')
    .replace(/_/g, ' ')
    .trim()
    .toUpperCase();
}

const EquipBulletsIcon: React.FC<{ color: string; testId?: string }> = ({ color, testId }) => (
  <svg
    data-testid={testId}
    viewBox="0 0 18 16"
    width={14}
    height={14}
    aria-hidden="true"
    className="h-[14px] w-[14px] shrink-0"
  >
    <path d="M4 1.5C3.15 2.7 2.8 4.1 2.8 5.4V12.5H5.2V5.4C5.2 4.1 4.85 2.7 4 1.5ZM2.8 13.5V14.8H5.2V13.5H2.8Z" fill={color} />
    <path d="M9 1.5C8.15 2.7 7.8 4.1 7.8 5.4V12.5H10.2V5.4C10.2 4.1 9.85 2.7 9 1.5ZM7.8 13.5V14.8H10.2V13.5H7.8Z" fill={color} />
    <path d="M14 1.5C13.15 2.7 12.8 4.1 12.8 5.4V12.5H15.2V5.4C15.2 4.1 14.85 2.7 14 1.5ZM12.8 13.5V14.8H15.2V13.5H12.8Z" fill={color} />
  </svg>
);

const LossBonusCartIcon: React.FC<{ color: string; testId?: string }> = ({ color, testId }) => (
  <svg
    data-testid={testId}
    viewBox="0 0 18 16"
    width={14}
    height={14}
    aria-hidden="true"
    className="h-[14px] w-[14px] shrink-0"
  >
    <path
      d="M1.6 2.4H3.8L5.3 9.7H14.1L15.6 4.4H4.7"
      fill="none"
      stroke={color}
      strokeWidth="1.65"
      strokeLinecap="square"
      strokeLinejoin="miter"
    />
    <circle cx="6.4" cy="13" r="1.4" fill={color} />
    <circle cx="13" cy="13" r="1.4" fill={color} />
  </svg>
);

export interface BroadcastOverlaysProps {
  replayMinimalOnly?: boolean;
}

export const BroadcastOverlays: React.FC<BroadcastOverlaysProps> = ({
  replayMinimalOnly = false,
}) => {
  const { hud, format } = useHudTranslation();
  const {
    live,
    liveLedger,
    overlayFlags,
    normalizedHud,
    matchConfig,
    teams,
    timeoutState,
    branding,
    players,
    screenshotGameVersion,
  } = useStageX();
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
  const radarSizePx = isOverlayMode ? 420 : 349;
  const radarLeftClass = isOverlayMode ? 'left-[28px]' : 'left-[41px]';
  const radarSlideOutPx = isOverlayMode ? -480 : -410;
  const { standardHudHidden, standardHudReturnDelayMs } = useTimeoutHudChoreography();
  const effectiveHudHidden = !replayMinimalOnly && standardHudHidden;
  const choreoTransition = computeTimeoutHudTransition(
    effectiveHudHidden,
    standardHudReturnDelayMs,
  );
  const radarTrigger = useHudComponentTrigger({
    isVisible: replayMinimalOnly || overlayFlags.showRadar,
    component: 'RADAR',
    triggerNonce: overlayFlags.hudTriggerNonce,
    triggerTarget: overlayFlags.hudTriggerTarget,
  });
  const topRightTrigger = useHudComponentTrigger({
    isVisible: overlayFlags.showTopRightPanel ?? true,
    component: 'TOP_RIGHT',
    triggerNonce: overlayFlags.hudTriggerNonce,
    triggerTarget: overlayFlags.hudTriggerTarget,
  });
  const lowerThirdTrigger = useHudComponentTrigger({
    isVisible: overlayFlags.showLowerThird,
    component: 'LOWER_THIRD',
    triggerNonce: overlayFlags.hudTriggerNonce,
    triggerTarget: overlayFlags.hudTriggerTarget,
  });
  const topRightHidden = effectiveHudHidden || topRightTrigger.isConcealed;
  const topRightDurationMs = topRightTrigger.skipTransition
    ? 0
    : !effectiveHudHidden && topRightTrigger.isConcealed
    ? HUD_COMPONENT_TRIGGER_DURATION_MS
    : choreoTransition.durationMs;
  const topRightDelayMs =
    topRightTrigger.skipTransition || topRightTrigger.isConcealed ? 0 : choreoTransition.delayMs;
  const topRightEasing =
    !effectiveHudHidden && topRightTrigger.isConcealed
      ? HUD_COMPONENT_TRIGGER_EASE
      : choreoTransition.easing;
  const [sponsorLogoFailed, setSponsorLogoFailed] = useState(false);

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

  const leftTeamView = demoRoster
    ? { ...normalizedHud.teamA, players: demoRoster.teamAPlayers }
    : normalizedHud.teamA;
  const rightTeamView = demoRoster
    ? { ...normalizedHud.teamB, players: demoRoster.teamBPlayers }
    : normalizedHud.teamB;

  const focusedPlayer = demoRoster ? demoRoster.focusedPlayer : normalizedHud.focusedPlayer;
  const flashOpacity = computeFlashOpacity(focusedPlayer?.flashed);

  const rawLeftAliveCount = leftTeamView.players.filter((p) => p.isAlive).length;
  const rawRightAliveCount = rightTeamView.players.filter((p) => p.isAlive).length;
  const aliveTestOverride = overlayFlags.testPlayersAlivePreview;
  const leftAliveCount =
    aliveTestOverride && typeof aliveTestOverride.left === 'number'
      ? Math.max(0, Math.min(5, Math.floor(aliveTestOverride.left)))
      : rawLeftAliveCount;
  const rightAliveCount =
    aliveTestOverride && typeof aliveTestOverride.right === 'number'
      ? Math.max(0, Math.min(5, Math.floor(aliveTestOverride.right)))
      : rawRightAliveCount;

  const ctAliveCount = leftTeamView.side === 'CT' ? leftAliveCount : rightAliveCount;
  const tAliveCount = leftTeamView.side === 'CT' ? rightAliveCount : leftAliveCount;

  const isFreezetime = isDemoModeActive
    ? demoPhasePreview === 'freezetime'
    : live.round.phase === 'freezetime' &&
      live.map.phase !== 'warmup' &&
      live.map.phase !== 'gameover';

  const displayRound = computeDisplayRoundNumber(live.map.round, live.round.phase);
  const prevRoundNumber = Math.max(1, displayRound - 1);

  const isTimeoutActive =
    timeoutState.isActive ||
    live.round.phaseCountdownType === 'timeout_ct' ||
    live.round.phaseCountdownType === 'timeout_t' ||
    live.round.phaseCountdownType === 'paused' ||
    live.round.phaseCountdownType === 'admin_pause' ||
    live.round.phaseCountdownType === 'admin_paused';

  const isLiveClutchWindow = isDemoModeActive
    ? demoPhasePreview === 'live'
    : live.map.phase !== 'warmup' && live.round.phase === 'live';

  const isClutchSituation =
    clutch1v1Latch.active ||
    (isLiveClutchWindow &&
      ((ctAliveCount === 1 && tAliveCount >= 1) || (tAliveCount === 1 && ctAliveCount >= 1)));

  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);
  const ctSideAccent = hudTheme.ctAccentColor;
  const tSideAccent = hudTheme.tAccentColor;
  const ctSideBottom = hudTheme.ctBottomColor;
  const tSideBottom = hudTheme.tBottomColor;
  const ctVerticalGradient = useMemo(
    () => resolveThemedSideVerticalGradient('CT', hudTheme),
    [hudTheme],
  );
  const tVerticalGradient = useMemo(
    () => resolveThemedSideVerticalGradient('T', hudTheme),
    [hudTheme],
  );
  const overlaysOpacity = hudTheme.overlaysBgOpacity / 100;

  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const leftAliveColor = leftTeamView.side === 'CT' ? ctSideAccent : tSideAccent;
  const rightAliveColor = rightTeamView.side === 'CT' ? ctSideAccent : tSideAccent;
  const leftAliveTestId = leftTeamView.side === 'CT' ? 'hud-ct-alive-count' : 'hud-t-alive-count';
  const rightAliveTestId = rightTeamView.side === 'CT' ? 'hud-ct-alive-count' : 'hud-t-alive-count';

  const hideMapInfoPanelsForSeries = shouldHideHudMapInfoPanels(matchConfig.seriesFormat);

  // Series Maps (PICK & DECIDER steps) for the Freezetime Top-Right Stack (hidden in BO1)
  const seriesMapSteps = useMemo(
    () => resolveHudSeriesMapSteps(matchConfig.vetoSteps, matchConfig.seriesFormat),
    [matchConfig.vetoSteps, matchConfig.seriesFormat],
  );

  const showFreezetimeSeriesStack =
    !replayMinimalOnly &&
    (isFreezetime || (!isDemoModeActive && live.map.phase === 'warmup')) &&
    seriesMapSteps.length > 0;

  // Highest-Impact Player for Freezetime Round 2+ Spotlight Card beneath Top Scoreboard
  const { impactPlayer, hasPrevRoundHistory } = useMemo(() => {
    const all = [...normalizedHud.teamA.players, ...normalizedHud.teamB.players];
    if (all.length === 0) {
      return { impactPlayer: null, hasPrevRoundHistory: false };
    }

    const roundsEstimate = Math.max(1, displayRound - 1);
    const sxRatingById = new Map<string, number>();
    for (const p of all) {
      const led = liveLedger[p.steamId64];
      if (led) {
        sxRatingById.set(p.steamId64, computeSxRating2Breakdown(led).rating);
      } else {
        const estRounds = Math.max(1, roundsEstimate);
        const syntheticDamage =
          (p.damage ?? 0) > 0 ? (p.damage ?? 0) : Math.round((p.adr || 0) * estRounds);
        const estHsKills =
          p.kills > 0 ? Math.round(((p.hsPercent ?? 0) / 100) * p.kills) : 0;
        sxRatingById.set(
          p.steamId64,
          computeSxRating2Breakdown({
            steamId64: p.steamId64,
            name: p.alias,
            teamSide: p.teamSide,
            kills: p.kills,
            deaths: p.deaths,
            assists: p.assists,
            mvps: p.mvps ?? 0,
            hsKills: estHsKills,
            damage: syntheticDamage,
            ecoKills: 0,
            roundsPlayed: estRounds,
            kastRounds: Math.min(estRounds, p.kills + p.assists + Math.max(0, estRounds - p.deaths)),
            weaponKills: {},
            k2: 0,
            k3: 0,
            k4: 0,
            k5: 0,
            openingKills: 0,
            openingDeaths: 0,
            clutchesWon: 0,
            clutchAttempts: 0,
          }).rating,
        );
      }
    }

    const hasPrev = all.some((p) => p.prevRoundDamage > 0 || p.prevRoundKills > 0);
    const sorted = [...all].sort((a, b) => {
      if (hasPrev) {
        if (b.prevRoundDamage !== a.prevRoundDamage) return b.prevRoundDamage - a.prevRoundDamage;
        if (b.prevRoundKills !== a.prevRoundKills) return b.prevRoundKills - a.prevRoundKills;
      }
      const sxDiff = (sxRatingById.get(b.steamId64) ?? 1) - (sxRatingById.get(a.steamId64) ?? 1);
      if (Math.abs(sxDiff) > 0.001) return sxDiff;
      if ((b.adr || 0) !== (a.adr || 0)) return (b.adr || 0) - (a.adr || 0);
      if (b.kills !== a.kills) return b.kills - a.kills;
      return a.deaths - b.deaths;
    });
    const best = sorted[0];
    if (!best) {
      return { impactPlayer: null, hasPrevRoundHistory: hasPrev };
    }
    const hasStats =
      best.prevRoundDamage > 0 ||
      best.prevRoundKills > 0 ||
      best.kills > 0 ||
      (best.adr || 0) > 0;
    return {
      impactPlayer: hasStats ? best : null,
      hasPrevRoundHistory: hasPrev,
    };
  }, [normalizedHud.teamA.players, normalizedHud.teamB.players, liveLedger, displayRound]);

  const isRoundOverState =
    live.round.phase === 'over' || Boolean(overlayFlags.testRoundWinPreview);
  const isMatchPausedState = isScoreboardMatchPausedState(
    live.round.phaseCountdownType,
    Boolean(overlayFlags.testMatchPausedPreview),
    {
      pauseBugMode: overlayFlags.pauseBugMode,
      timeoutActive: timeoutState.isActive,
      timeoutCallingSide: timeoutState.callingSide,
      roundPhase: live.round.phase,
    },
  );
  const isMatchPausedOrRoundOver = isRoundOverState || isMatchPausedState;

  const isFreezetimeOrWarmup = isDemoModeActive
    ? demoPhasePreview === 'freezetime'
    : (live.round.phase === 'freezetime' || live.map.phase === 'warmup') &&
      live.map.phase !== 'gameover' &&
      !isMatchPausedOrRoundOver;
  const hasImpactPlayerData = isFreezetime && displayRound >= 2 && Boolean(impactPlayer);

  const regulationMaxRounds = screenshotGameVersion === 'CSGO_LEGACY' ? 30 : 24;
  const isOvertimePeriod = resolveScoreboardOvertimeInfo({
    displayRound,
    regulationMaxRounds,
    leftScore: normalizedHud.teamA.roundScore,
    rightScore: normalizedHud.teamB.roundScore,
    roundPhase: live.round.phase,
    mapPhase: live.map.phase,
  }).isOvertime;

  // During Overtime freezetime, wait until the OT badge fully slides out before revealing Impact Player or Economy
  const [otExitCleared, setOtExitCleared] = useState<boolean>(!isOvertimePeriod);
  useEffect(() => {
    if (!isOvertimePeriod) {
      setOtExitCleared(true);
      return undefined;
    }
    if (!isFreezetimeOrWarmup || isTimeoutActive) {
      setOtExitCleared(false);
      return undefined;
    }
    setOtExitCleared(false);
    return scheduleUnthrottledTimeout(() => {
      setOtExitCleared(true);
    }, OVERTIME_PANEL_SLIDE_MS);
  }, [isOvertimePeriod, isFreezetimeOrWarmup, isTimeoutActive, displayRound]);

  const isWaitingForOtExit =
    isOvertimePeriod && isFreezetimeOrWarmup && !isTimeoutActive && !otExitCleared;

  // Track 5.0-second Phase 1 (IMPACT PLAYER) -> Phase 2 (Equip. Value / Loss Bonus) handoff
  const [freezetimePastFiveSec, setFreezetimePastFiveSec] = useState(false);

  useEffect(() => {
    if (!isFreezetimeOrWarmup || isTimeoutActive || isWaitingForOtExit) {
      setFreezetimePastFiveSec(false);
      return undefined;
    }

    if (!hasImpactPlayerData) {
      setFreezetimePastFiveSec(true);
      return undefined;
    }

    setFreezetimePastFiveSec(false);
    return scheduleUnthrottledTimeout(() => {
      setFreezetimePastFiveSec(true);
    }, FREEZETIME_IMPACT_DURATION_MS);
  }, [isFreezetimeOrWarmup, isTimeoutActive, isWaitingForOtExit, hasImpactPlayerData, displayRound]);

  const freezetimeSubPanel = resolveFreezetimeSubPanelPhase({
    isFreezetime: isFreezetimeOrWarmup,
    isTimeoutActive,
    hasImpactPlayer: hasImpactPlayerData,
    freezetimeElapsedMs: freezetimePastFiveSec ? FREEZETIME_IMPACT_DURATION_MS : 0,
    roundPhase: live.round.phase,
    isMatchPausedOrRoundOver,
  });

  const showImpactPlayerCard =
    !standardHudHidden && !isWaitingForOtExit && freezetimeSubPanel.activePanel === 'IMPACT_PLAYER';
  const showFreezetimeEconomyPanel =
    !standardHudHidden && !isWaitingForOtExit && freezetimeSubPanel.activePanel === 'ECONOMY';
  const subPanelTransitionDurationMs =
    freezetimeSubPanel.isRoundStartFlyOut || isMatchPausedOrRoundOver
      ? FREEZETIME_SUBPANEL_EXIT_MS
      : 750;

  const economyMoneyColor =
    hudTheme.moneyColor === DEFAULT_HUD_THEME_CONFIG.moneyColor
      ? '#22C55E'
      : hudTheme.moneyColor;
  const playersAliveFallbackColor = useMemo(() => {
    return hexWithOpacityPct(hudTheme.panelSurfaceColor, hudTheme.overlaysBgOpacity, 1);
  }, [hudTheme.panelSurfaceColor, hudTheme.overlaysBgOpacity]);
  const mapInfoPanelHex = hudTheme.mapInfoBgColor;

  const masterHudBgUrl = branding.masterHudBgUrl;
  const mapsPanelHeaderBg = useHudWindowBackground({
    fallbackColor: mapInfoPanelHex,
    masterHudBgUrl,
    watchDeps: [showFreezetimeSeriesStack, standardHudHidden],
    pauseMeasure: standardHudHidden || !showFreezetimeSeriesStack,
  });
  const playersAliveBg = useHudWindowBackground({
    fallbackColor: playersAliveFallbackColor,
    masterHudBgUrl,
    watchDeps: [showFreezetimeSeriesStack, effectiveHudHidden],
    pauseMeasure: effectiveHudHidden || showFreezetimeSeriesStack,
  });
  const impactPlayerBg = useHudWindowBackground({
    fallbackColor: mapInfoPanelHex,
    masterHudBgUrl,
    watchDeps: [showImpactPlayerCard, standardHudHidden, Boolean(impactPlayer)],
    pauseMeasure: standardHudHidden || !showImpactPlayerCard,
  });
  const lowerThirdBg = useHudWindowBackground({
    fallbackColor: hexWithOpacityPct(hudTheme.panelSurfaceColor, hudTheme.overlaysBgOpacity, 1),
    masterHudBgUrl,
    watchDeps: [overlayFlags.showLowerThird],
    pauseMeasure: !overlayFlags.showLowerThird,
  });

  const dualTeamEconomy = useMemo(
    () =>
      computeDualTeamTimeoutEconomy({
        teamAPlayers: leftTeamView.players,
        teamBPlayers: rightTeamView.players,
        teamASide: leftTeamView.side,
        ctConsecutiveRoundLosses: live.map.ctConsecutiveRoundLosses,
        tConsecutiveRoundLosses: live.map.tConsecutiveRoundLosses,
      }),
    [
      leftTeamView.players,
      rightTeamView.players,
      leftTeamView.side,
      live.map.ctConsecutiveRoundLosses,
      live.map.tConsecutiveRoundLosses,
    ],
  );

  const impactSideColor =
    impactPlayer?.teamSide === 'CT' ? ctSideBottom : tSideBottom;
  const impactSideGradient =
    impactPlayer?.teamSide === 'CT' ? ctVerticalGradient : tVerticalGradient;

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

  const sponsorLogoFilter = getLogoColorFilter(branding.sponsorLogoColorMode);

  const impactKills = impactPlayer
    ? hasPrevRoundHistory
      ? impactPlayer.prevRoundKills
      : impactPlayer.kills
    : 0;
  const impactDamage = impactPlayer
    ? hasPrevRoundHistory
      ? Math.round(impactPlayer.prevRoundDamage)
      : Math.round((impactPlayer.damage ?? 0) > 0 ? impactPlayer.damage ?? 0 : impactPlayer.adr || 0)
    : 0;
  const impactAdr = impactPlayer ? Math.round(impactPlayer.adr || 0) : 0;

  return (
    <>
      {/* TOP-LEFT MAP BAR (349x23) + CUSTOM MINIMAP (349px wide, symmetric top: 20px left: 41px, 400ms Smooth End) */}
      <HudComponentAnchor anchor="top-left" zIndex={20}>
      <div
        data-testid="hud-radar-timeout-choreo"
        style={{
          width: `${radarSizePx}px`,
          transform: effectiveHudHidden ? `translate3d(${radarSlideOutPx}px, 0, 0)` : 'translate3d(0, 0, 0)',
          opacity: effectiveHudHidden ? 0 : 1,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${choreoTransition.durationMs}ms`,
          transitionTimingFunction: choreoTransition.easing,
          transitionDelay: `${choreoTransition.delayMs}ms`,
        }}
        className={`pointer-events-none absolute top-[20px] ${radarLeftClass} z-20 select-none`}
      >
        <div className="animate-swift-slide-down" style={{ width: `${radarSizePx}px` }}>
          <TacticalBladeWipe
            isOpen={replayMinimalOnly || overlayFlags.showRadar}
            triggerKey={radarTrigger.triggerKey}
            unmountOnExit
            allowOverflowWhenRevealed
            direction="top-to-bottom"
            accentColor={hudTheme.mapInfoAccentColor}
            durationMs={520}
            testId="hud-radar-cutout"
            style={{ width: `${radarSizePx}px` }}
            className="rounded-[5px]"
          >
            <BroadcastMinimap
              sizePx={radarSizePx}
              hideHeaderBar={replayMinimalOnly || hideMapInfoPanelsForSeries}
              pauseMasterBgMeasure={effectiveHudHidden || !overlayFlags.showRadar}
            />
          </TacticalBladeWipe>
        </div>
      </div>
      </HudComponentAnchor>

      {/* FREEZETIME SUB-PANEL CLIPPING MASK (Flush directly beneath TopScoreboard at top: 86px, z-10 strictly behind scoreboard z-30) */}
      {!replayMinimalOnly && (
      <HudComponentAnchor anchor="top-center" zIndex={10}>
      <div
        data-testid="hud-freezetime-subpanel-mask"
        data-active-panel={freezetimeSubPanel.activePanel}
        data-flyout={String(freezetimeSubPanel.isRoundStartFlyOut)}
        className="pointer-events-none absolute top-[86px] left-1/2 z-10 flex min-h-[54px] w-[320px] -translate-x-1/2 flex-col items-center overflow-hidden select-none"
      >
        {/* PHASE 2: EQUIP. VALUE / LOSS BONUS SUB-PANEL (Exact 314px x 50px, flush directly underneath 314px center scoreboard core) */}
        <div
          data-testid="hud-freezetime-economy-wrapper"
          data-visible={String(showFreezetimeEconomyPanel)}
          aria-hidden={!showFreezetimeEconomyPanel}
          style={{
            opacity: showFreezetimeEconomyPanel ? 1 : 0,
            transform: showFreezetimeEconomyPanel
              ? 'translate3d(0, 0px, 0)'
              : 'translate3d(0, -100%, 0)',
            transitionProperty: 'opacity, transform',
            transitionDuration: `${subPanelTransitionDurationMs}ms`,
            transitionTimingFunction: showFreezetimeEconomyPanel ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
          }}
          className="pointer-events-none absolute top-0 left-1/2 z-10 -ml-[157px]"
        >
          <div
            data-testid="hud-freezetime-economy-panel"
            style={{
              width: '314px',
              height: '50px',
              background: 'transparent',
            }}
            className="relative flex flex-col overflow-hidden rounded-[5px] border-0 shadow-none"
          >
            {/* Transparent 2px Top Separator Strip */}
            <div className="flex h-[2px] w-full shrink-0 bg-transparent">
              <div className="h-full w-1/2 bg-transparent" />
              <div className="h-full w-1/2 bg-transparent" />
            </div>

            {/* Economy Bar Body — Default Black 100% Opacity scaled by Overlays Opacity */}
            <div
              style={{
                backgroundColor: hexWithOpacityPct(
                  hudTheme.cardSurfaceColor,
                  hudTheme.overlaysBgOpacity,
                  1,
                ),
              }}
              className="flex flex-1 flex-col overflow-hidden rounded-[5px]"
            >

            {/* Row 1: Equip. Value (Left Dollar + Left Bullets | Equip. Value | Right Bullets + Right Dollar) */}
            <div className="grid flex-1 grid-cols-[1fr_98px_1fr] items-center px-[8px]">
              <div className="flex min-w-0 items-center justify-between pr-[6px]">
                <span
                  data-testid="hud-freezetime-equip-left"
                  style={{ fontSize: 'calc(18px * var(--stagex-hud-scale-calps, 1))', lineHeight: 1, height: 'auto', color: economyMoneyColor }}
                  className="whitespace-nowrap text-left font-calps font-bold tracking-[0.02em] tabular-nums"
                >
                  <span className="optical-calps">
                    {formatEquipValueUsd(dualTeamEconomy.teamA.equipmentValue)}
                  </span>
                </span>
                <EquipBulletsIcon
                  color={leftAliveColor}
                  testId="hud-freezetime-equip-icon-left"
                />
              </div>

              <SquareWarpText
                text={hud.scoreboard.equipValueShort}
                align="center"
                availableWidthPx={98}
                sidePaddingPx={2}
                testId="hud-freezetime-equip-label"
                containerClassName="h-full w-full"
                style={{ fontSize: 'calc(18.5px * var(--stagex-hud-scale-calps, 1))', lineHeight: 1, height: 'auto', color: '#FFFFFF' }}
                className="text-center font-calps font-normal tracking-[0.02em] text-[#FFFFFF]"
                innerClassName="optical-calps"
              />

              <div className="flex min-w-0 items-center justify-between pl-[6px]">
                <EquipBulletsIcon
                  color={rightAliveColor}
                  testId="hud-freezetime-equip-icon-right"
                />
                <span
                  data-testid="hud-freezetime-equip-right"
                  style={{ fontSize: 'calc(18px * var(--stagex-hud-scale-calps, 1))', lineHeight: 1, height: 'auto', color: economyMoneyColor }}
                  className="whitespace-nowrap text-right font-calps font-bold tracking-[0.02em] tabular-nums"
                >
                  <span className="optical-calps">
                    {formatEquipValueUsd(dualTeamEconomy.teamB.equipmentValue)}
                  </span>
                </span>
              </div>
            </div>

            {/* Subtle 1px Center Divider */}
            <div className="mx-[10px] h-[1px] shrink-0 bg-white/10" />

            {/* Row 2: Loss Bonus (Left Dollar + Left Cart | Loss Bonus | Right Cart + Right Dollar) */}
            <div className="grid flex-1 grid-cols-[1fr_98px_1fr] items-center px-[8px]">
              <div className="flex min-w-0 items-center justify-between pr-[6px]">
                <span
                  data-testid="hud-freezetime-loss-left"
                  style={{ fontSize: 'calc(18px * var(--stagex-hud-scale-calps, 1))', lineHeight: 1, height: 'auto', color: economyMoneyColor }}
                  className="whitespace-nowrap text-left font-calps font-bold tracking-[0.02em] tabular-nums"
                >
                  <span className="optical-calps">
                    {formatLossBonusUsd(dualTeamEconomy.teamA.lossBonus)}
                  </span>
                </span>
                <LossBonusCartIcon
                  color={leftAliveColor}
                  testId="hud-freezetime-loss-icon-left"
                />
              </div>

              <SquareWarpText
                text={hud.timeout.lossBonus}
                align="center"
                availableWidthPx={98}
                sidePaddingPx={2}
                testId="hud-freezetime-loss-label"
                containerClassName="h-full w-full"
                style={{ fontSize: 'calc(18.5px * var(--stagex-hud-scale-calps, 1))', lineHeight: 1, height: 'auto', color: '#FFFFFF' }}
                className="text-center font-calps font-normal tracking-[0.02em] text-[#FFFFFF]"
                innerClassName="optical-calps"
              />

              <div className="flex min-w-0 items-center justify-between pl-[6px]">
                <LossBonusCartIcon
                  color={rightAliveColor}
                  testId="hud-freezetime-loss-icon-right"
                />
                <span
                  data-testid="hud-freezetime-loss-right"
                  style={{ fontSize: 'calc(18px * var(--stagex-hud-scale-calps, 1))', lineHeight: 1, height: 'auto', color: economyMoneyColor }}
                  className="whitespace-nowrap text-right font-calps font-bold tracking-[0.02em] tabular-nums"
                >
                  <span className="optical-calps">
                    {formatLossBonusUsd(dualTeamEconomy.teamB.lossBonus)}
                  </span>
                </span>
              </div>
            </div>
            </div>
          </div>
        </div>

        {/* PHASE 1: FREEZETIME "IMPACT PLAYER" SPOTLIGHT CARD (314px x 290px, flush with 314px scoreboard core) */}
        <div
          data-testid="hud-freezetime-impact-player-wrapper"
          data-visible={String(showImpactPlayerCard)}
          aria-hidden={!showImpactPlayerCard}
          style={{
            opacity: showImpactPlayerCard ? 1 : 0,
            transform: showImpactPlayerCard
              ? 'translate3d(0, 0px, 0)'
              : 'translate3d(0, -100%, 0)',
            transitionProperty: 'opacity, transform',
            transitionDuration: `${subPanelTransitionDurationMs}ms`,
            transitionTimingFunction: showImpactPlayerCard ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
          }}
          className="pointer-events-none relative z-10 pt-[7px]"
        >
          {impactPlayer && (() => {
            const impactSideRgb = hexToRgbTuple(impactSideColor);
            return (
          <div
            data-testid="hud-freezetime-impact-player"
            className="relative flex h-[290px] w-[314px] flex-col overflow-hidden rounded-[5px] border-0 shadow-none"
          >
            <div
              ref={impactPlayerBg.ref}
              aria-hidden="true"
              style={{
                ...(impactPlayerBg.isMasterActive
                  ? impactPlayerBg.style
                  : {
                      background: `linear-gradient(180deg, ${hexWithOpacityPct(mapInfoPanelHex, 100, 1)} 0%, ${hexWithOpacityPct(hudTheme.panelSurfaceColor, 100, 1)} 100%)`,
                    }),
                opacity: overlaysOpacity,
              }}
              className="pointer-events-none absolute inset-0 z-0"
            />
            {/* Top 3px CT/T Vertical Gradient Trim */}
            <div style={{ background: impactSideGradient }} className="relative z-10 h-[3px] w-full shrink-0" />

            {/* 1. TOP HEADER STRIP (~48px): Sponsor Logo Left + "IMPACT PLAYER" (23px cap-height ESL Legend) Right */}
            <div
              data-testid="impact-player-header"
              className="relative z-10 flex h-[46px] w-full shrink-0 items-center justify-between gap-2 px-[9px]"
            >
              <div
                data-testid="impact-player-sponsor-slot"
                className="flex h-[30px] min-w-0 flex-1 items-center justify-start overflow-hidden"
              >
                {activeSponsor?.logoUrl && !sponsorLogoFailed ? (
                  <img
                    src={activeSponsor.logoUrl}
                    alt={activeSponsor.name || 'Sponsor'}
                    referrerPolicy="no-referrer"
                    onError={() => setSponsorLogoFailed(true)}
                    style={sponsorLogoFilter ? { filter: sponsorLogoFilter } : undefined}
                    className="max-h-[26px] max-w-[96px] object-contain object-left"
                  />
                ) : activeSponsor?.name ? (
                  <SquareWarpText
                    text={activeSponsor.name}
                    align="left"
                    sidePaddingPx={5}
                    containerClassName="min-w-0 flex-1"
                    className="font-legend text-[16px] font-bold uppercase leading-none tracking-[0.05em] text-[#F4F6FA]/75"
                    innerClassName="optical-legend"
                  />
                ) : null}
              </div>

              <SquareWarpText
                text={hud.overlays.impactPlayer}
                align="right"
                availableWidthPx={195}
                sidePaddingPx={2}
                testId="impact-player-title"
                containerClassName="shrink-0 max-w-[195px]"
                className="font-legend legend-cap-23 font-bold uppercase tracking-[0.02em] text-[#F4F6FA]"
                innerClassName="optical-legend"
              />
            </div>

            {/* 2. CENTER STACKED STATS FRAME (296px x 189px, centered with symmetric 9px side margins inside 314px card) */}
            <div
              data-testid="impact-player-hero-frame"
              style={{
                background: `radial-gradient(circle at 50% 50%, rgba(${impactSideRgb.r}, ${impactSideRgb.g}, ${impactSideRgb.b}, ${0.32 * overlaysOpacity}) 0%, ${hexWithOpacityPct(mapInfoPanelHex, hudTheme.overlaysBgOpacity, 1)} 76%)`,
              }}
              className="relative z-10 mx-auto flex h-[189px] w-[296px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] border-0 px-[12px]"
            >
              {/* Dark Slate Stats Box (3 Equal Rows: KILLS / DAMAGE / ADR) */}
              <div
                data-testid="impact-player-stats-box"
                style={{
                  backgroundColor: hexWithOpacityPct(
                    hudTheme.panelSurfaceColor,
                    hudTheme.overlaysBgOpacity,
                    1,
                  ),
                }}
                className="relative z-10 grid h-[169px] w-full shrink-0 grid-rows-3 overflow-hidden rounded-[5px] border-0 shadow-none"
              >
                {[
                  { label: hud.overlays.kills, value: impactKills, testId: 'impact-player-stat-kills' },
                  { label: hud.overlays.damage, value: impactDamage, testId: 'impact-player-stat-damage' },
                  { label: hud.overlays.adr, value: impactAdr, testId: 'impact-player-stat-adr' },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-2 px-4"
                  >
                    <span
                      style={{ color: impactSideColor }}
                      className="font-legend text-[16px] font-bold uppercase leading-none tracking-[0.04em]"
                    >
                      <span className="optical-legend">{row.label}</span>
                    </span>
                    <span
                      data-testid={row.testId}
                      className="font-legend text-[24px] font-bold leading-none text-[#F4F6FA] tabular-nums"
                    >
                      <span className="optical-legend">{row.value}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 3. BOTTOM FOOTER (~53px): Alias Left + "ROUND [X-1]" Right (Both 27px cap-height ESL Legend) */}
            <div
              data-testid="impact-player-footer"
              className="relative z-10 flex flex-1 w-full items-center justify-between gap-2 px-[9px]"
            >
              <div className="flex min-w-0 flex-1 items-center">
                <SquareWarpText
                  text={impactPlayer.alias}
                  align="left"
                  sidePaddingPx={5}
                  testId="impact-player-alias"
                  containerClassName="min-w-0 flex-1 overflow-visible"
                  style={{
                    fontSize: 'calc(27px / var(--legend-cap-ratio, 0.7))',
                    lineHeight: 1.15,
                    overflow: 'visible',
                    textBoxTrim: 'none',
                  }}
                  className="font-legend font-bold uppercase tracking-[0.02em] text-[#F4F6FA]"
                  innerClassName="block leading-[1.15] overflow-visible"
                />
              </div>
              <SquareWarpText
                text={format(hud.overlays.roundUpper, { round: prevRoundNumber })}
                align="right"
                availableWidthPx={140}
                sidePaddingPx={2}
                testId="impact-player-round-label"
                containerClassName="shrink-0 max-w-[140px]"
                style={{ color: impactSideColor }}
                className="font-legend legend-cap-27 font-bold uppercase tracking-[0.02em] tabular-nums"
                innerClassName="optical-legend"
              />
            </div>
          </div>
            );
          })()}
        </div>
      </div>
      </HudComponentAnchor>
      )}

      {/* TOP-RIGHT MODULE SWAP (top: 20px, right: 41px): 385px Freezetime Series Map Stack <-> 152x75 "Players Alive" / "Clutch Situation" */}
      <HudComponentAnchor anchor="top-right" zIndex={20}>
      <div
        data-testid="hud-top-right-timeout-choreo"
        data-component-visible={String(!topRightHidden)}
        style={{
          top: isOverlayMode && (overlayFlags.showOverlayObsCompanion ?? true) ? '122px' : '20px',
          transform: topRightHidden ? 'translate3d(440px, 0, 0)' : 'translate3d(0, 0, 0)',
          opacity: topRightHidden ? 0 : 1,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${topRightDurationMs}ms`,
          transitionTimingFunction: topRightEasing,
          transitionDelay: `${topRightDelayMs}ms`,
        }}
        className="pointer-events-none absolute right-[41px] z-20 select-none"
      >
        <div className="relative flex flex-col items-end">
          {!replayMinimalOnly && seriesMapSteps.length > 0 && (
            <div
              data-testid="hud-series-map-stack"
              aria-hidden={!showFreezetimeSeriesStack}
              style={{
                opacity: showFreezetimeSeriesStack ? 1 : 0,
                transform: showFreezetimeSeriesStack
                  ? 'translate3d(0px, 0px, 0)'
                  : 'translate3d(24px, 0px, 0)',
                transitionProperty: 'opacity, transform',
                transitionDuration: '480ms',
                transitionTimingFunction: showFreezetimeSeriesStack ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
              }}
              className={`w-[385px] overflow-hidden rounded-[5px] border-0 bg-transparent shadow-none ${
                showFreezetimeSeriesStack ? 'relative z-10' : 'pointer-events-none absolute top-0 right-0 z-0'
              }`}
            >
              {/* Header Bar (385px x 25px, flush zero-gap edge above Map Rows) with Crisp White Column Icons over Columns 3-5 */}
              <div
                data-testid="series-stack-header"
                style={{ boxShadow: 'none' }}
                className="relative mb-0 grid h-[25px] w-[385px] grid-cols-[40px_96px_38px_1px_38px_106px] items-center gap-[8px] overflow-hidden border-0 px-[13px] shadow-none"
              >
                <div
                  ref={mapsPanelHeaderBg.ref}
                  aria-hidden="true"
                  style={{ ...mapsPanelHeaderBg.style, opacity: overlaysOpacity, boxShadow: 'none' }}
                  className="pointer-events-none absolute inset-0 z-0"
                />
                <span aria-hidden="true" className="relative z-10" />
                <span aria-hidden="true" className="relative z-10" />
                <span
                  title={hud.overlays.pickedByTooltip}
                  className="relative z-10 flex items-center justify-center text-[#FFFFFF]"
                >
                  <MousePointerClick className="h-[14px] w-[14px]" />
                </span>
                <span aria-hidden="true" className="relative z-10" />
                <span
                  title={hud.overlays.mapWinnerTooltip}
                  className="relative z-10 flex items-center justify-center text-[#FFFFFF]"
                >
                  <Trophy className="h-[14px] w-[14px]" />
                </span>
                <span
                  title={hud.overlays.mapScoreTooltip}
                  className="relative z-10 flex items-center justify-center text-[#FFFFFF]"
                >
                  <BarChart3 className="h-[14px] w-[14px]" />
                </span>
              </div>

              {/* Map Rows (385px x 63px each, flush edge-to-edge stack with full-bleed map screenshots) */}
              <div className="m-0 flex flex-col gap-0 p-0">
                {seriesMapSteps.map((step) => {
                  const pickedTeam = step.teamId ? teamById.get(step.teamId) ?? null : null;
                  const isLiveMap = step.status === 'LIVE';
                  const isCompleted =
                    step.status === 'COMPLETED' &&
                    step.scoreA !== undefined &&
                    step.scoreB !== undefined;

                  let winnerTeam = null;
                  if (isCompleted && step.scoreA !== undefined && step.scoreB !== undefined) {
                    if (step.scoreA > step.scoreB) {
                      winnerTeam = teamById.get(matchConfig.teamAId) ?? normalizedHud.teamA.meta;
                    } else if (step.scoreB > step.scoreA) {
                      winnerTeam = teamById.get(matchConfig.teamBId) ?? normalizedHud.teamB.meta;
                    }
                  }

                  const isDecider = step.action === 'DECIDER';
                  const statusOrScoreText = isCompleted
                    ? `${step.scoreA}:${step.scoreB}`
                    : isLiveMap
                    ? hud.overlays.playing
                    : isDecider
                    ? hud.overlays.decider
                    : '';

                  const mapBgUrl = resolveMapScreenshot(step.mapName, screenshotGameVersion);
                  const rowLogoOverride =
                    overlayFlags.mapsPanelLogoMode && overlayFlags.mapsPanelLogoMode !== 'ORIGINAL'
                      ? overlayFlags.mapsPanelLogoMode
                      : undefined;
                  const resolveRowTileAccent = (team: typeof pickedTeam) => {
                    if (!team) return ctSideBottom;
                    const fallbackSideHex =
                      team.id === matchConfig.teamBId
                        ? rightTeamView.side === 'CT'
                          ? ctSideBottom
                          : tSideBottom
                        : leftTeamView.side === 'CT'
                        ? ctSideBottom
                        : tSideBottom;
                    return resolveTeamLogoBgColor(team, fallbackSideHex);
                  };

                  return (
                    <div
                      key={step.id}
                      data-testid={`series-stack-row-${step.id}`}
                      data-live-map={String(isLiveMap)}
                      style={{
                        backgroundColor: mapInfoPanelHex,
                        boxShadow: 'none',
                      }}
                      className="relative h-[63px] w-[385px] overflow-hidden border-0 shadow-none"
                    >
                      {/* Full-bleed Map Screenshot Background Layer */}
                      <div
                        aria-hidden="true"
                        style={{
                          backgroundColor: mapInfoPanelHex,
                          opacity: overlaysOpacity,
                          ...(mapBgUrl
                            ? {
                                backgroundImage: `url("${mapBgUrl}")`,
                                backgroundSize: 'cover',
                                backgroundPosition: 'center',
                                backgroundRepeat: 'no-repeat',
                              }
                            : {}),
                          filter: isLiveMap ? 'none' : 'saturate(0.65) brightness(0.72)',
                        }}
                        className="pointer-events-none absolute inset-0 z-0"
                      />

                      {/* Broadcast Contrast Overlay Scrim (bright & vibrant on PLAYING, darkened on non-active maps) */}
                      <div
                        aria-hidden="true"
                        style={{
                          background: isLiveMap
                            ? `linear-gradient(90deg, rgba(11, 14, 20, ${0.36 * overlaysOpacity}) 0%, rgba(11, 14, 20, ${0.22 * overlaysOpacity}) 55%, rgba(11, 14, 20, ${0.36 * overlaysOpacity}) 100%)`
                            : `linear-gradient(90deg, rgba(11, 14, 20, ${0.62 * overlaysOpacity}) 0%, rgba(11, 14, 20, ${0.5 * overlaysOpacity}) 55%, rgba(11, 14, 20, ${0.6 * overlaysOpacity}) 100%)`,
                        }}
                        className="pointer-events-none absolute inset-0 z-[1]"
                      />

                      {/* Foreground Row Content Grid */}
                      <div className="relative z-10 grid h-full w-full grid-cols-[40px_96px_38px_1px_38px_106px] items-center gap-[8px] px-[13px]">
                        {/* Col 1: Map Crest / Emblem (40px x 35px) */}
                        <div className="flex h-[35px] w-[40px] items-center justify-center">
                          <MapCrestEmblem mapName={step.mapName} />
                        </div>

                        {/* Col 2: Map Name Tag (96px x 26px, mapInfoBgColor, ESL Legend Regular 15px cap-height, Tier 2 5px Free-Zone Square Warp) */}
                        <div
                          style={{ backgroundColor: hudTheme.mapInfoBgColor }}
                          className="flex h-[26px] w-[96px] items-center justify-center overflow-hidden rounded-[5px] px-0"
                        >
                          <SquareWarpText
                            text={formatCompactMapName(step.mapName)}
                            align="center"
                            availableWidthPx={96}
                            sidePaddingPx={5}
                            testId={`series-stack-map-name-${step.id}`}
                            containerClassName="h-full w-full"
                            className="font-legend legend-cap-15 font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
                            innerClassName="optical-legend"
                          />
                        </div>

                        {/* Col 3: Picked By Team Logo (32x32 solid accent square with 22x22 centered logo; empty on DECIDER) */}
                        <div className="flex items-center justify-center">
                          {!isDecider && pickedTeam ? (
                            <div
                              data-testid={`series-stack-pick-tile-${step.id}`}
                              style={{ backgroundColor: resolveRowTileAccent(pickedTeam) }}
                              className="flex h-[32px] w-[32px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] border-0 p-0 shadow-none"
                            >
                              <TeamLogo
                                team={pickedTeam}
                                size={22}
                                colorModeOverride={rowLogoOverride}
                              />
                            </div>
                          ) : null}
                        </div>

                        {/* Divider: 1px vertical separator */}
                        <div
                          aria-hidden="true"
                          className="h-[32px] w-[1px] bg-white/30"
                        />

                        {/* Col 4: Winner Team Logo (32x32 solid accent square with 22x22 centered logo; blank until completed) */}
                        <div className="flex items-center justify-center">
                          {winnerTeam ? (
                            <div
                              data-testid={`series-stack-winner-tile-${step.id}`}
                              style={{ backgroundColor: resolveRowTileAccent(winnerTeam) }}
                              className="flex h-[32px] w-[32px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] border-0 p-0 shadow-none"
                            >
                              <TeamLogo
                                team={winnerTeam}
                                size={22}
                                colorModeOverride={rowLogoOverride}
                              />
                            </div>
                          ) : null}
                        </div>

                        {/* Col 5: Right Status / Score Badge (106px; blank on upcoming/next picked maps, DECIDER badge on decider) */}
                        <div className="flex items-center justify-center">
                          {isCompleted ? (
                            <div className="flex h-[27px] w-[106px] items-center justify-center">
                              <span className="font-legend legend-cap-195 font-normal text-[#FFFFFF] tabular-nums">
                                <span className="optical-legend">{statusOrScoreText}</span>
                              </span>
                            </div>
                          ) : isLiveMap ? (
                            <div className="flex h-[28px] w-[106px] items-center justify-center rounded-[5px] bg-[#FFFFFF]">
                              <SquareWarpText
                                text={hud.overlays.playing}
                                align="center"
                                availableWidthPx={106}
                                sidePaddingPx={5}
                                containerClassName="h-full w-full"
                                className="font-legend text-[19px] font-bold uppercase leading-none tracking-[0.04em] text-[#0B0E14]"
                                innerClassName="optical-legend"
                              />
                            </div>
                          ) : isDecider ? (
                            <div
                              style={{ backgroundColor: hudTheme.mapInfoBgColor }}
                              className="flex h-[26px] w-[106px] items-center justify-center rounded-[5px]"
                            >
                              <SquareWarpText
                                text={hud.overlays.decider}
                                align="center"
                                availableWidthPx={106}
                                sidePaddingPx={5}
                                containerClassName="h-full w-full"
                                className="font-legend text-[18px] font-bold uppercase leading-none tracking-[0.04em] text-[#FFFFFF]"
                                innerClassName="optical-legend"
                              />
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 152px x 75px Players Alive / Clutch Situation Module (hidden strictly in Open Overlay mode) */}
          {!isOverlayMode && (
          <div
            data-testid="hud-players-alive-box"
            data-clutch-situation={isClutchSituation ? 'true' : 'false'}
            aria-hidden={showFreezetimeSeriesStack}
            style={{
              boxShadow: 'none',
              opacity: showFreezetimeSeriesStack ? 0 : 1,
              transform: showFreezetimeSeriesStack
                ? 'translate3d(18px, 0px, 0)'
                : 'translate3d(0px, 0px, 0)',
              transitionProperty: 'opacity, transform',
              transitionDuration: '480ms',
              transitionTimingFunction: showFreezetimeSeriesStack ? HUD_CUBIC_IN : HUD_CUBIC_OUT,
            }}
            className={`w-[152px] h-[75px] box-border overflow-hidden rounded-[5px] border-0 ring-0 outline-none shadow-none ${
              showFreezetimeSeriesStack ? 'pointer-events-none absolute top-0 right-0 z-0' : 'relative z-10'
            }`}
          >
            <div
              ref={playersAliveBg.ref}
              aria-hidden="true"
              style={{
                backgroundColor: playersAliveFallbackColor,
                ...(playersAliveBg.isMasterActive
                  ? { ...playersAliveBg.style, opacity: overlaysOpacity }
                  : {}),
              }}
              className="pointer-events-none absolute inset-0 z-0"
            />
            {/* Top Header Strip (152px x 24px): Calps Sans Regular "Players Alive" <-> "Clutch Situation" */}
            <div
              data-testid="hud-players-alive-header"
              style={{
                backgroundColor: 'transparent',
                boxShadow: 'none',
              }}
              className="relative z-10 flex h-[24px] w-[152px] items-center justify-center border-0 px-1.5 transition-colors duration-[400ms] ease-[var(--stagex-ease-in-out)]"
            >
              <SquareWarpText
                text={isClutchSituation ? hud.overlays.clutchSituation : hud.overlays.playersAlive}
                align="center"
                availableWidthPx={152}
                sidePaddingPx={6}
                containerClassName="h-full w-full"
                style={{
                  color: isClutchSituation ? hudTheme.mapScoreAccentColor : '#FFFFFF',
                }}
                className="font-calps calps-cap-13 font-normal tracking-[0.02em] transition-colors duration-[400ms] ease-[var(--stagex-ease-in-out)]"
                innerClassName="optical-calps"
              />
            </div>

            {/* Bottom Counter Box (152px x 51px): ESL Legend Bold 29px Cap Numerals & 22px Cap White VS */}
            <div className="relative z-10 grid h-[51px] w-[152px] grid-cols-[1fr_auto_1fr] items-center px-2">
              <AliveOdometerDigit
                count={leftAliveCount}
                color={leftAliveColor}
                testId={leftAliveTestId}
              />

              <span className="flex h-full items-center justify-center px-1">
                <span className="font-legend players-alive-cap-22 font-bold uppercase tracking-[0.04em] text-[#FFFFFF]">
                  <span className="optical-legend">{hud.overlays.vs}</span>
                </span>
              </span>

              <AliveOdometerDigit
                count={rightAliveCount}
                color={rightAliveColor}
                testId={rightAliveTestId}
              />
            </div>
          </div>
          )}
        </div>
      </div>
      </HudComponentAnchor>

      {/* FULL-SCREEN FLASHBANG BLINDNESS OVERLAY FOR FOCUSED PLAYER */}
      {!replayMinimalOnly && flashOpacity > 0 && (
        <div
          style={{ opacity: flashOpacity * 0.28 }}
          className="pointer-events-none absolute inset-0 z-10 bg-white transition-opacity duration-150"
        />
      )}

      {/* PRODUCER LOWER-THIRD BROADCAST BANNER */}
      {!replayMinimalOnly && (
      <HudComponentAnchor anchor="bottom-center" zIndex={40}>
      <div className="pointer-events-none absolute bottom-[194px] left-1/2 z-40 -translate-x-1/2 select-none">
        <TacticalBladeWipe
          isOpen={overlayFlags.showLowerThird}
          triggerKey={lowerThirdTrigger.triggerKey}
          unmountOnExit
          direction="left-to-right"
          accentColor={hudTheme.tAccentColor}
          durationMs={480}
          testId="hud-lower-third-banner"
          className="rounded-[5px]"
        >
          <div className="relative flex min-w-[480px] items-center gap-4 overflow-hidden rounded-[5px] border-0 px-5 py-2.5 shadow-none">
            <div
              ref={lowerThirdBg.ref}
              aria-hidden="true"
              style={
                lowerThirdBg.isMasterActive
                  ? { ...lowerThirdBg.style, opacity: overlaysOpacity }
                  : lowerThirdBg.style
              }
              className="pointer-events-none absolute inset-0 z-0"
            />
            <div
              style={{
                background: `linear-gradient(180deg, ${hudTheme.ctAccentColor} 0%, ${hudTheme.tAccentColor} 100%)`,
              }}
              className="relative z-10 h-9 w-1.5 rounded-[5px]"
            />
            <div className="relative z-10">
              <div className="font-legend text-[26px] font-bold uppercase leading-none tracking-[0.05em] text-[#F4F6FA]">
                <span className="optical-legend">{overlayFlags.lowerThirdHeadline}</span>
              </div>
              <div
                style={{ color: hudTheme.tAccentColor }}
                className="mt-1.5 font-calps text-[16px] font-semibold uppercase leading-none tracking-[0.1em]"
              >
                <span className="optical-calps">{overlayFlags.lowerThirdSubtext}</span>
              </div>
            </div>
          </div>
        </TacticalBladeWipe>
      </div>
      </HudComponentAnchor>
      )}
    </>
  );
};
