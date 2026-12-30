import { useEffect, useMemo, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import {
  clampHostTimescale,
  computeDisplayRoundNumber,
  FREEZETIME_ROTATION_PANELS,
  isScoreboardMatchPausedState,
  OVERTIME_PANEL_SLIDE_MS,
  pickFreezetimeOpeningPanel,
  resolveFreezetimeSubPanelPhase,
  resolveScoreboardOvertimeInfo,
  type FreezetimeOpeningPick,
  type FreezetimeRotationPanelId,
  type FreezetimeSubPanelPhase,
} from '../../utils/stagexLogic';
import {
  buildFreezetimePanelsBundle,
  type FreezetimePanelsBundle,
} from '../../utils/freezetimePanelsLogic';
import { buildDemoHudRoster } from '../../utils/demoHudPlayers';
import {
  scheduleUnthrottledTimeout,
  subscribeUnthrottledInterval,
} from '../../utils/unthrottledTicker';
import { useHudDemoPreview } from './HudModeContext';

const DEMO_FREEZETIME_DURATION_SEC = 15;
const DEMO_FREEZETIME_RESET_GAP_SEC = 0.55;
const DEMO_FREEZETIME_CYCLE_SEC = DEMO_FREEZETIME_DURATION_SEC + DEMO_FREEZETIME_RESET_GAP_SEC;

// Shared anchor so sibling HUD components (RoundHistoryBar + FreezetimeStatPanels + BroadcastOverlays)
// read the exact same Demo Freezetime countdown clock with zero drift.
let sharedDemoFreezetimeAnchorMs: number | null = null;
let sharedDemoFreezetimeSubscribers = 0;

function acquireDemoFreezetimeAnchor(nowMs: number): number {
  if (sharedDemoFreezetimeAnchorMs === null) {
    sharedDemoFreezetimeAnchorMs = nowMs;
  }
  sharedDemoFreezetimeSubscribers += 1;
  return sharedDemoFreezetimeAnchorMs;
}

function releaseDemoFreezetimeAnchor(): void {
  sharedDemoFreezetimeSubscribers = Math.max(0, sharedDemoFreezetimeSubscribers - 1);
  if (sharedDemoFreezetimeSubscribers === 0) {
    sharedDemoFreezetimeAnchorMs = null;
  }
}

// Shared per-round randomized opening pick so BroadcastOverlays, RoundHistoryBar,
// and FreezetimeStatPanels always agree on the exact same Freezetime panel for each round.
let sharedFreezetimeRoundPick: {
  roundKey: string;
  panel: FreezetimeOpeningPick;
} | null = null;

function resolveSharedRandomOpeningPanel(
  roundKey: string,
  eligiblePanels: ReadonlyArray<FreezetimeRotationPanelId>,
): FreezetimeOpeningPick {
  if (
    sharedFreezetimeRoundPick &&
    sharedFreezetimeRoundPick.roundKey === roundKey &&
    (sharedFreezetimeRoundPick.panel === 'ECONOMY' ||
      eligiblePanels.includes(sharedFreezetimeRoundPick.panel))
  ) {
    return sharedFreezetimeRoundPick.panel;
  }

  const nextPanel = pickFreezetimeOpeningPanel(eligiblePanels, {
    previousPanel: sharedFreezetimeRoundPick?.panel ?? null,
  });
  sharedFreezetimeRoundPick = { roundKey, panel: nextPanel };
  return nextPanel;
}

export interface FreezetimeSubPanelSchedule {
  activePanel: FreezetimeSubPanelPhase;
  isRoundStartFlyOut: boolean;
  isMatchPausedOrRoundOver: boolean;
  isFreezetimeOrWarmup: boolean;
  isTimeoutActive: boolean;
  isWaitingForOtExit: boolean;
  freezetimeRemainingSec: number | undefined;
  panelsBundle: FreezetimePanelsBundle;
}

export function useFreezetimeSubPanelSchedule(): FreezetimeSubPanelSchedule {
  const {
    live,
    overlayFlags,
    normalizedHud,
    matchConfig,
    matchHistory,
    players,
    timeoutState,
    screenshotGameVersion,
  } = useStageX();
  const {
    demoCardsEnabled,
    demoPhasePreview,
    demoFocusedSteamId,
    demoFlashValue,
    isObsMode,
  } = useHudDemoPreview();

  const isDemoModeActive =
    !isObsMode && demoCardsEnabled && normalizedHud.players1To10.length === 0;
  const isDemoFreezetime = isDemoModeActive && demoPhasePreview === 'freezetime';

  const displayRound = computeDisplayRoundNumber(live.map.round, live.round.phase, {
    ctScore: live.map.ctScore,
    tScore: live.map.tScore,
    mapPhase: live.map.phase,
  });

  const isTimeoutActive =
    timeoutState.isActive ||
    live.round.phaseCountdownType === 'timeout_ct' ||
    live.round.phaseCountdownType === 'timeout_t' ||
    live.round.phaseCountdownType === 'paused' ||
    live.round.phaseCountdownType === 'admin_pause' ||
    live.round.phaseCountdownType === 'admin_paused';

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

  const isLiveWarmup = !isDemoModeActive && live.map.phase === 'warmup';
  const isFreezetimeOrWarmup = isDemoModeActive
    ? demoPhasePreview === 'freezetime'
    : (live.round.phase === 'freezetime' || live.map.phase === 'warmup') &&
      live.map.phase !== 'gameover' &&
      !isMatchPausedOrRoundOver;

  const regulationMaxRounds = screenshotGameVersion === 'CSGO_LEGACY' ? 30 : 24;
  const isOvertimePeriod = resolveScoreboardOvertimeInfo({
    displayRound,
    regulationMaxRounds,
    leftScore: normalizedHud.teamA.roundScore,
    rightScore: normalizedHud.teamB.roundScore,
    roundPhase: live.round.phase,
    mapPhase: live.map.phase,
  }).isOvertime;

  // During Overtime freezetime, wait until the OT badge fully slides out before revealing any Freezetime sub-panel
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

  // Smooth local countdown synced to live GSI phaseEndsInSec + hostTimescale
  const hostTimescale = clampHostTimescale(live.round.hostTimescale, 1);
  const isPhaseClockPaused =
    isMatchPausedState ||
    live.round.phaseCountdownType === 'paused' ||
    live.round.phaseCountdownType === 'admin_pause' ||
    live.round.phaseCountdownType === 'admin_paused';

  const [liveRemainingSec, setLiveRemainingSec] = useState<number>(live.round.phaseEndsInSec);
  const liveSyncRef = useRef<{ sec: number; atMs: number; paused: boolean; timescale: number }>({
    sec: live.round.phaseEndsInSec,
    atMs: Date.now(),
    paused: isPhaseClockPaused,
    timescale: hostTimescale,
  });

  useEffect(() => {
    liveSyncRef.current = {
      sec: live.round.phaseEndsInSec,
      atMs: Date.now(),
      paused: isPhaseClockPaused,
      timescale: hostTimescale,
    };
    setLiveRemainingSec(live.round.phaseEndsInSec);
  }, [
    live.round.phaseEndsInSec,
    live.round.phase,
    live.round.phaseCountdownType,
    isPhaseClockPaused,
    hostTimescale,
  ]);

  useEffect(() => {
    if (isDemoModeActive || !isFreezetimeOrWarmup || isLiveWarmup || isTimeoutActive) {
      return undefined;
    }
    return subscribeUnthrottledInterval(() => {
      const { sec, atMs, paused, timescale } = liveSyncRef.current;
      const next = paused
        ? Math.max(0, sec)
        : Math.max(0, sec - Math.max(0, (Date.now() - atMs) / 1000) * timescale);
      setLiveRemainingSec((prev) => (Math.abs(prev - next) >= 0.04 ? next : prev));
    }, 100);
  }, [isDemoModeActive, isFreezetimeOrWarmup, isLiveWarmup, isTimeoutActive]);

  // Shared looping 15s Demo Freezetime countdown rotating through all 6 panels (1 per cycle -> 5s handoff -> EQ+LB)
  const [demoPhaseTick, setDemoPhaseTick] = useState<{
    remainingSec: number;
    inResetGap: boolean;
    cycleIndex: number;
  }>({
    remainingSec: DEMO_FREEZETIME_DURATION_SEC,
    inResetGap: false,
    cycleIndex: 0,
  });

  useEffect(() => {
    if (!isDemoFreezetime || isTimeoutActive || isMatchPausedOrRoundOver) {
      return undefined;
    }
    const anchorMs = acquireDemoFreezetimeAnchor(Date.now());
    const updateDemoClock = () => {
      const elapsedSec = Math.max(0, (Date.now() - anchorMs) / 1000);
      const cycleIndex = Math.floor(elapsedSec / DEMO_FREEZETIME_CYCLE_SEC);
      const cyclePos = elapsedSec % DEMO_FREEZETIME_CYCLE_SEC;
      if (cyclePos >= DEMO_FREEZETIME_DURATION_SEC) {
        setDemoPhaseTick((prev) =>
          prev.inResetGap && prev.cycleIndex === cycleIndex
            ? prev
            : { remainingSec: 0, inResetGap: true, cycleIndex },
        );
      } else {
        const nextRemaining = Math.max(0, DEMO_FREEZETIME_DURATION_SEC - cyclePos);
        setDemoPhaseTick((prev) =>
          !prev.inResetGap &&
          prev.cycleIndex === cycleIndex &&
          Math.abs(prev.remainingSec - nextRemaining) < 0.04
            ? prev
            : { remainingSec: nextRemaining, inResetGap: false, cycleIndex },
        );
      }
    };
    updateDemoClock();
    const unsubscribe = subscribeUnthrottledInterval(updateDemoClock, 100);
    return () => {
      unsubscribe();
      releaseDemoFreezetimeAnchor();
    };
  }, [isDemoFreezetime, isTimeoutActive, isMatchPausedOrRoundOver]);

  const demoRoster = useMemo(() => {
    if (!isDemoModeActive) return null;
    return buildDemoHudRoster({
      teamASide: normalizedHud.leftTeam.side,
      teamBSide: normalizedHud.rightTeam.side,
      teamAId: normalizedHud.leftTeam.meta.id || matchConfig.teamAId || undefined,
      teamBId: normalizedHud.rightTeam.meta.id || matchConfig.teamBId || undefined,
      configuredPlayers: players,
      focusedDemoSteamId: demoFocusedSteamId,
      demoFlashValue,
      demo1v1Enabled: false,
      mapName: normalizedHud.normalizedMapName || matchConfig.currentMapName,
    });
  }, [
    isDemoModeActive,
    normalizedHud.leftTeam.side,
    normalizedHud.rightTeam.side,
    normalizedHud.leftTeam.meta.id,
    normalizedHud.rightTeam.meta.id,
    normalizedHud.normalizedMapName,
    matchConfig.teamAId,
    matchConfig.teamBId,
    matchConfig.currentMapName,
    players,
    demoFocusedSteamId,
    demoFlashValue,
  ]);

  const effectiveLeftTeam = useMemo(
    () =>
      demoRoster
        ? { ...normalizedHud.leftTeam, players: demoRoster.teamAPlayers }
        : normalizedHud.leftTeam,
    [demoRoster, normalizedHud.leftTeam],
  );
  const effectiveRightTeam = useMemo(
    () =>
      demoRoster
        ? { ...normalizedHud.rightTeam, players: demoRoster.teamBPlayers }
        : normalizedHud.rightTeam,
    [demoRoster, normalizedHud.rightTeam],
  );

  const hasLiveGsiPlayers = normalizedHud.players1To10.length > 0;
  const allowDemoPanelsData =
    isDemoModeActive ||
    (!hasLiveGsiPlayers &&
      Boolean(overlayFlags.testFreezetimePanel && overlayFlags.testFreezetimePanel !== 'AUTO'));

  const panelsBundle = useMemo(
    () =>
      buildFreezetimePanelsBundle({
        matchHistory,
        matchConfig,
        live,
        leftTeam: effectiveLeftTeam,
        rightTeam: effectiveRightTeam,
        displayRound,
        isDemoMode: allowDemoPanelsData,
      }),
    [
      matchHistory,
      matchConfig,
      live,
      effectiveLeftTeam,
      effectiveRightTeam,
      displayRound,
      allowDemoPanelsData,
    ],
  );

  const totalCompletedRounds =
    Math.max(0, normalizedHud.teamA.roundScore) +
    Math.max(0, normalizedHud.teamB.roundScore);
  const hasRoundHistoryData =
    isDemoModeActive ||
    (!isLiveWarmup &&
      (totalCompletedRounds > 0 || Object.keys(live.map.roundWins ?? {}).length > 0));

  const availableRotationPanels = useMemo<ReadonlyArray<FreezetimeRotationPanelId>>(
    () =>
      FREEZETIME_ROTATION_PANELS.filter((panelId) => {
        switch (panelId) {
          case 'ROUND_HISTORY':
            return hasRoundHistoryData;
          case 'OPENER_EFFICIENCY':
            return panelsBundle.openerEfficiency.hasData;
          case 'ECONOMY_TREND':
            return panelsBundle.economyTrend.hasData;
          case 'MULTI_CLUTCH':
            return panelsBundle.multiClutch.hasData;
          case 'TOP_FRAGGERS_H2H':
            return panelsBundle.topFraggersH2H.hasData;
          case 'TEAM_UTILS_IMPACT':
            return panelsBundle.teamUtilsImpact.hasData;
          default:
            return false;
        }
      }),
    [hasRoundHistoryData, panelsBundle],
  );

  const effectiveRemainingSec = isDemoFreezetime
    ? demoPhaseTick.remainingSec
    : isLiveWarmup
    ? undefined
    : liveRemainingSec;

  const isEffectiveFreezetime =
    isFreezetimeOrWarmup && !(isDemoFreezetime && demoPhaseTick.inResetGap);

  const rotationRoundIndex = isDemoFreezetime
    ? 1 + demoPhaseTick.cycleIndex
    : displayRound;

  const roundPickKey = isDemoFreezetime
    ? `demo:${rotationRoundIndex}`
    : `${live.map.name || matchConfig.currentMapName || 'map'}:${rotationRoundIndex}`;

  const selectedOpeningPanel = isEffectiveFreezetime && !isLiveWarmup && !isTimeoutActive
    ? resolveSharedRandomOpeningPanel(roundPickKey, availableRotationPanels)
    : undefined;

  const resolution = resolveFreezetimeSubPanelPhase({
    isFreezetime: isEffectiveFreezetime,
    isTimeoutActive,
    roundPhase: isDemoModeActive ? demoPhasePreview : live.round.phase,
    isMatchPausedOrRoundOver,
    freezetimeRemainingSec: effectiveRemainingSec,
    roundNumber: rotationRoundIndex,
    selectedOpeningPanel,
    availableRotationPanels,
  });

  return {
    activePanel: resolution.activePanel,
    isRoundStartFlyOut: resolution.isRoundStartFlyOut,
    isMatchPausedOrRoundOver,
    isFreezetimeOrWarmup,
    isTimeoutActive,
    isWaitingForOtExit,
    freezetimeRemainingSec: effectiveRemainingSec,
    panelsBundle,
  };
}
