import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, FlaskConical, RotateCcw } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { buildDemoHudRoster } from '../../utils/demoHudPlayers';
import { buildTriggerHudComponentPatch } from '../../utils/hudComponentTriggers';
import { getNextPlayersAliveTestPreview } from '../../utils/defaultData';
import { useHudDemoPreview } from './HudModeContext';

export const HudOperatorTestDock: React.FC = () => {
  const {
    live,
    normalizedHud,
    players,
    matchConfig,
    overlayFlags,
    updateOverlayFlags,
    timeoutState,
    triggerTacticalTimeout,
    stopTacticalTimeout,
    triggerTestKillfeed,
    clearKillfeed,
    setTeamWinStreak,
    resetWinStreaks,
  } = useStageX();

  const {
    demoCardsEnabled,
    setDemoCardsEnabled,
    demoPhasePreview,
    setDemoPhasePreview,
    demoBombPreview,
    setDemoBombPreview,
    triggerDemoBombExplosion,
    demoFocusedSteamId,
    setDemoFocusedSteamId,
    demoFlashValue,
    setDemoFlashValue,
    demo1v1Enabled,
    setDemo1v1Enabled,
    demo1v1CamsEnabled,
    setDemo1v1CamsEnabled,
  } = useHudDemoPreview();

  const [isExpanded, setIsExpanded] = useState(false);

  const hasLiveGsiPlayers = normalizedHud.players1To10.length > 0;

  const demoPlayers = useMemo(() => {
    if (hasLiveGsiPlayers || !demoCardsEnabled) return [];
    const roster = buildDemoHudRoster({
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
    return [...roster.teamAPlayers, ...roster.teamBPlayers].filter((p) => p.isAlive);
  }, [
    hasLiveGsiPlayers,
    demoCardsEnabled,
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

  const handleCycleDemoFocus = () => {
    if (demoPlayers.length === 0) return;
    const currentIdx = demoPlayers.findIndex((p) => p.steamId64 === demoFocusedSteamId);
    const nextIdx = (currentIdx + 1) % demoPlayers.length;
    setDemoFocusedSteamId(demoPlayers[nextIdx]?.steamId64 ?? null);
  };

  const handleResetAllTests = () => {
    setDemoPhasePreview('live');
    setDemoBombPreview('none');
    setDemoFlashValue(0);
    setDemo1v1Enabled(false);
    setDemo1v1CamsEnabled(true);
    setDemoFocusedSteamId(null);
    updateOverlayFlags({
      testRoundWinPreview: null,
      testMatchPausedPreview: false,
      testPlantingPreview: false,
      testDefusingPreview: false,
      testDefusingHasKitPreview: true,
      testMatchPointPreview: null,
      testPlayersAlivePreview: null,
      showRoundHistory: false,
      testRoundHistoryMode: 'AUTO',
      testFreezetimePanel: 'AUTO',
      pauseBugMode: 'OFF',
      testMatchWinClearNonce: (overlayFlags.testMatchWinClearNonce ?? 0) + 1,
    });
    resetWinStreaks();
    if (timeoutState.isActive) {
      void stopTacticalTimeout();
    }
    void clearKillfeed();
  };

  const btnBase =
    'px-2 py-1 rounded border text-[10px] font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap tabular-nums';
  const btnIdle =
    'bg-[#131926] border-white/15 text-slate-200 hover:bg-[#1C2436] hover:border-white/30';
  const btnSky = 'bg-[#0284C7] border-[#38BDF8] text-white';
  const btnAmber = 'bg-[#D97706] border-[#FBBF24] text-white';
  const btnRose = 'bg-rose-600 border-rose-400 text-white';

  return (
    <aside
      data-testid="hud-operator-test-dock"
      className="fixed right-3 bottom-3 z-50 flex flex-col items-end gap-1.5 select-none"
    >
      {isExpanded && (
        <div
          data-testid="hud-operator-test-panel"
          className="w-[540px] max-w-[calc(100vw-24px)] rounded-lg border border-white/15 bg-[#0B0E14] p-2.5 text-slate-100 shadow-2xl space-y-2"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-1.5">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-white">
                HUD Operator Test Controls
              </span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-300 tabular-nums">
                {hasLiveGsiPlayers ? `LIVE (${live.round.phase})` : demoCardsEnabled ? 'DEMO ROSTER' : 'EMPTY'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="hud-test-reset-all"
                onClick={handleResetAllTests}
                className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#131926] px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reset All
              </button>
              <button
                type="button"
                data-testid="hud-test-collapse-btn"
                onClick={() => setIsExpanded(false)}
                className="rounded border border-white/15 bg-[#131926] px-1.5 py-0.5 text-[10px] font-bold text-slate-300 hover:bg-slate-800 cursor-pointer"
                title="Collapse HUD Test Dock"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Demo Canvas Previews */}
          <div className="space-y-1">
            <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
              Preview Roster &amp; Duel Simulation
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                data-testid="hud-test-demo-cards"
                onClick={() => setDemoCardsEnabled(!demoCardsEnabled)}
                className={`${btnBase} ${demoCardsEnabled ? btnSky : btnIdle}`}
              >
                Demo Roster: {demoCardsEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                data-testid="hud-test-demo-phase"
                onClick={() =>
                  setDemoPhasePreview(demoPhasePreview === 'live' ? 'freezetime' : 'live')
                }
                className={`${btnBase} ${demoPhasePreview === 'freezetime' ? btnAmber : btnIdle}`}
              >
                Phase: {demoPhasePreview}
              </button>
              <button
                type="button"
                data-testid="hud-test-demo-1v1"
                onClick={() => setDemo1v1Enabled(!demo1v1Enabled)}
                className={`${btnBase} ${demo1v1Enabled ? btnRose : btnIdle}`}
              >
                1v1 Clutch
              </button>
              <button
                type="button"
                data-testid="hud-test-demo-1v1-cams"
                onClick={() => setDemo1v1CamsEnabled(!demo1v1CamsEnabled)}
                className={`${btnBase} ${demo1v1CamsEnabled ? btnSky : btnIdle}`}
              >
                1v1 Cams: {demo1v1CamsEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                data-testid="hud-test-demo-focus-cycle"
                onClick={handleCycleDemoFocus}
                disabled={demoPlayers.length === 0}
                className={`${btnBase} ${btnIdle} disabled:opacity-40`}
              >
                Cycle Focus
              </button>
              <button
                type="button"
                data-testid="hud-test-demo-flash"
                onClick={() =>
                  setDemoFlashValue(demoFlashValue === 0 ? 180 : demoFlashValue < 240 ? 255 : 0)
                }
                className={`${btnBase} ${demoFlashValue > 0 ? btnAmber : btnIdle}`}
              >
                Flash: {demoFlashValue > 0 ? `${Math.round((demoFlashValue / 255) * 100)}%` : '0%'}
              </button>
              <button
                type="button"
                data-testid="hud-test-demo-bomb"
                onClick={() =>
                  setDemoBombPreview(demoBombPreview === 'planted' ? 'none' : 'planted')
                }
                className={`${btnBase} ${demoBombPreview === 'planted' ? btnAmber : btnIdle}`}
              >
                C4: {demoBombPreview === 'planted' ? 'Planted' : 'None'}
              </button>
              <button
                type="button"
                data-testid="hud-test-demo-boom"
                onClick={triggerDemoBombExplosion}
                className={`${btnBase} ${demoBombPreview === 'exploded' ? btnRose : btnIdle}`}
              >
                C4 Shockwave
              </button>
            </div>
          </div>

          {/* Scoreboard Callouts & Banners */}
          <div className="space-y-1">
            <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
              Scoreboard Callouts &amp; Alive Bar
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                data-testid="hud-test-no-tag-mode"
                aria-pressed={Boolean(overlayFlags.scoreboardNoTagMode)}
                onClick={() =>
                  updateOverlayFlags({
                    scoreboardNoTagMode: !overlayFlags.scoreboardNoTagMode,
                  })
                }
                title="Keep full team name wings intact at full width without compressing to compact tags"
                className={`${btnBase} ${overlayFlags.scoreboardNoTagMode ? btnSky : btnIdle}`}
              >
                No Tag: {overlayFlags.scoreboardNoTagMode ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                data-testid="hud-test-killfeed-tags"
                aria-pressed={overlayFlags.showKillfeedTeamTags ?? true}
                onClick={() =>
                  updateOverlayFlags({
                    showKillfeedTeamTags: !(overlayFlags.showKillfeedTeamTags ?? true),
                  })
                }
                title="Show or hide team tags before player names in the killfeed"
                className={`${btnBase} ${overlayFlags.showKillfeedTeamTags ?? true ? btnSky : btnIdle}`}
              >
                KF Tags: {overlayFlags.showKillfeedTeamTags ?? true ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                data-testid="hud-test-win-left"
                onClick={() =>
                  updateOverlayFlags({
                    testRoundWinPreview: overlayFlags.testRoundWinPreview === 'left' ? null : 'left',
                    testMatchPausedPreview: false,
                    testPlantingPreview: false,
                    testDefusingPreview: false,
                    testMatchPointPreview: null,
                  })
                }
                className={`${btnBase} ${overlayFlags.testRoundWinPreview === 'left' ? btnSky : btnIdle}`}
              >
                Win Left
              </button>
              <button
                type="button"
                data-testid="hud-test-win-right"
                onClick={() =>
                  updateOverlayFlags({
                    testRoundWinPreview:
                      overlayFlags.testRoundWinPreview === 'right' ? null : 'right',
                    testMatchPausedPreview: false,
                    testPlantingPreview: false,
                    testDefusingPreview: false,
                    testMatchPointPreview: null,
                  })
                }
                className={`${btnBase} ${
                  overlayFlags.testRoundWinPreview === 'right' ? btnAmber : btnIdle
                }`}
              >
                Win Right
              </button>
              <button
                type="button"
                data-testid="hud-test-planting"
                onClick={() =>
                  updateOverlayFlags({
                    testPlantingPreview: !overlayFlags.testPlantingPreview,
                    testDefusingPreview: false,
                    testRoundWinPreview: null,
                    testMatchPausedPreview: false,
                    testMatchPointPreview: null,
                  })
                }
                className={`${btnBase} ${overlayFlags.testPlantingPreview ? btnAmber : btnIdle}`}
              >
                T Planting
              </button>
              <button
                type="button"
                data-testid="hud-test-defusing"
                onClick={() =>
                  updateOverlayFlags({
                    testDefusingPreview: !overlayFlags.testDefusingPreview,
                    testPlantingPreview: false,
                    testRoundWinPreview: null,
                    testMatchPausedPreview: false,
                    testMatchPointPreview: null,
                  })
                }
                className={`${btnBase} ${overlayFlags.testDefusingPreview ? btnSky : btnIdle}`}
              >
                CT Defusing
              </button>
              <button
                type="button"
                data-testid="hud-test-defuse-kit"
                onClick={() =>
                  updateOverlayFlags({
                    testDefusingHasKitPreview: !overlayFlags.testDefusingHasKitPreview,
                  })
                }
                className={`${btnBase} ${
                  overlayFlags.testDefusingHasKitPreview ? btnSky : btnIdle
                }`}
              >
                Kit: {overlayFlags.testDefusingHasKitPreview ? 'YES' : 'NO'}
              </button>
              <button
                type="button"
                data-testid="hud-test-match-paused"
                onClick={() =>
                  updateOverlayFlags({
                    testMatchPausedPreview: !overlayFlags.testMatchPausedPreview,
                    testRoundWinPreview: null,
                    testPlantingPreview: false,
                    testDefusingPreview: false,
                    testMatchPointPreview: null,
                  })
                }
                className={`${btnBase} ${overlayFlags.testMatchPausedPreview ? btnRose : btnIdle}`}
              >
                Match Paused
              </button>
              <button
                type="button"
                data-testid="hud-test-point-wing"
                onClick={() =>
                  updateOverlayFlags({
                    testMatchPointSidePreview:
                      (overlayFlags.testMatchPointSidePreview ?? 'left') === 'left'
                        ? 'right'
                        : 'left',
                  })
                }
                className={`${btnBase} ${
                  (overlayFlags.testMatchPointSidePreview ?? 'left') === 'right' ? btnAmber : btnSky
                }`}
              >
                Point Wing: {(overlayFlags.testMatchPointSidePreview ?? 'left') === 'right' ? 'R' : 'L'}
              </button>
              {(
                [
                  { key: 'MAP', label: 'Map Point' },
                  { key: 'MATCH', label: 'Match Point' },
                  { key: 'SERIES', label: 'Series Point' },
                  { key: 'CHAMPIONSHIP', label: 'Championship Point' },
                ] as const
              ).map((pt) => {
                const active = overlayFlags.testMatchPointPreview === pt.key;
                const activeBtn =
                  (overlayFlags.testMatchPointSidePreview ?? 'left') === 'right' ? btnAmber : btnSky;
                return (
                  <button
                    key={pt.key}
                    type="button"
                    data-testid={`hud-test-point-${pt.key.toLowerCase()}`}
                    onClick={() =>
                      updateOverlayFlags({
                        testMatchPointPreview: active ? null : pt.key,
                        testRoundWinPreview: null,
                        testPlantingPreview: false,
                        testDefusingPreview: false,
                        testMatchPausedPreview: false,
                      })
                    }
                    className={`${btnBase} ${active ? activeBtn : btnIdle}`}
                  >
                    {pt.label}
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="hud-test-players-alive"
                onClick={() =>
                  updateOverlayFlags({
                    testPlayersAlivePreview: getNextPlayersAliveTestPreview(
                      overlayFlags.testPlayersAlivePreview,
                    ),
                  })
                }
                className={`${btnBase} ${overlayFlags.testPlayersAlivePreview ? btnSky : btnIdle}`}
              >
                {overlayFlags.testPlayersAlivePreview
                  ? `Alive ${overlayFlags.testPlayersAlivePreview.left}v${overlayFlags.testPlayersAlivePreview.right}`
                  : 'Test Alive'}
              </button>
              <button
                type="button"
                data-testid="hud-test-match-win-banner"
                onClick={() =>
                  updateOverlayFlags({
                    testMatchWinBannerNonce: (overlayFlags.testMatchWinBannerNonce ?? 0) + 1,
                  })
                }
                className={`${btnBase} ${btnIdle}`}
              >
                Match Win
              </button>
            </div>
          </div>

          {/* Timeouts, Killfeed & Component Triggers */}
          <div className="space-y-1">
            <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
              Timeouts, Killfeed &amp; Triggers
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                data-testid="hud-test-timeout-ct"
                onClick={() => void triggerTacticalTimeout('CT', 30)}
                className={`${btnBase} ${
                  timeoutState.isActive && timeoutState.callingSide === 'CT' ? btnSky : btnIdle
                }`}
              >
                CT Timeout
              </button>
              <button
                type="button"
                data-testid="hud-test-timeout-t"
                onClick={() => void triggerTacticalTimeout('T', 30)}
                className={`${btnBase} ${
                  timeoutState.isActive && timeoutState.callingSide === 'T' ? btnAmber : btnIdle
                }`}
              >
                T Timeout
              </button>
              <button
                type="button"
                data-testid="hud-test-timeout-stop"
                onClick={() => {
                  void stopTacticalTimeout();
                  updateOverlayFlags({ pauseBugMode: 'OFF', testMatchPausedPreview: false });
                }}
                className={`${btnBase} ${btnIdle}`}
              >
                End Timeout
              </button>
              <button
                type="button"
                data-testid="hud-test-round-history-toggle"
                onClick={() =>
                  updateOverlayFlags({
                    showRoundHistory: !overlayFlags.showRoundHistory,
                  })
                }
                className={`${btnBase} ${overlayFlags.showRoundHistory ? btnSky : btnIdle}`}
              >
                Round History: {overlayFlags.showRoundHistory ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                data-testid="hud-test-round-history-mode"
                onClick={() => {
                  const modes = ['AUTO', 'MR12', 'MR15', 'OT'] as const;
                  const current = overlayFlags.testRoundHistoryMode ?? 'AUTO';
                  const next = modes[(modes.indexOf(current) + 1) % modes.length];
                  updateOverlayFlags({
                    showRoundHistory: true,
                    testRoundHistoryMode: next,
                  });
                }}
                className={`${btnBase} ${
                  (overlayFlags.testRoundHistoryMode ?? 'AUTO') !== 'AUTO' ? btnAmber : btnIdle
                }`}
              >
                RH Mode: {overlayFlags.testRoundHistoryMode ?? 'AUTO'}
              </button>
              <button
                type="button"
                data-testid="hud-test-freezetime-panel"
                onClick={() => {
                  const panels = [
                    'AUTO',
                    'ROUND_HISTORY',
                    'OPENER_EFFICIENCY',
                    'ECONOMY_TREND',
                    'MULTI_CLUTCH',
                    'TOP_FRAGGERS_H2H',
                    'TEAM_UTILS_IMPACT',
                  ] as const;
                  const current = overlayFlags.testFreezetimePanel ?? 'AUTO';
                  const next = panels[(panels.indexOf(current) + 1) % panels.length];
                  updateOverlayFlags({
                    testFreezetimePanel: next,
                    showRoundHistory: false,
                  });
                }}
                className={`${btnBase} ${
                  (overlayFlags.testFreezetimePanel ?? 'AUTO') !== 'AUTO' ? btnSky : btnIdle
                }`}
              >
                FT Panel:{' '}
                {overlayFlags.testFreezetimePanel === 'OPENER_EFFICIENCY'
                  ? 'Opener'
                  : overlayFlags.testFreezetimePanel === 'ECONOMY_TREND'
                  ? 'Econ Trend'
                  : overlayFlags.testFreezetimePanel === 'MULTI_CLUTCH'
                  ? 'Multi/Clutch'
                  : overlayFlags.testFreezetimePanel === 'TOP_FRAGGERS_H2H'
                  ? 'Top H2H'
                  : overlayFlags.testFreezetimePanel === 'TEAM_UTILS_IMPACT'
                  ? 'Utils Impact'
                  : overlayFlags.testFreezetimePanel === 'ROUND_HISTORY'
                  ? 'Round Hist'
                  : 'AUTO'}
              </button>
              <button
                type="button"
                data-testid="hud-test-pause-bug"
                onClick={() =>
                  updateOverlayFlags({
                    pauseBugMode:
                      overlayFlags.pauseBugMode === 'TECH_PAUSE' ? 'OFF' : 'TECH_PAUSE',
                  })
                }
                className={`${btnBase} ${
                  overlayFlags.pauseBugMode && overlayFlags.pauseBugMode !== 'OFF'
                    ? btnAmber
                    : btnIdle
                }`}
              >
                Lower Bug: {overlayFlags.pauseBugMode ?? 'OFF'}
              </button>
              <button
                type="button"
                data-testid="hud-test-kill-awp"
                onClick={() => void triggerTestKillfeed('AWP_TRICKSHOT')}
                className={`${btnBase} ${btnIdle}`}
              >
                AWP Kill
              </button>
              <button
                type="button"
                data-testid="hud-test-kill-hs"
                onClick={() => void triggerTestKillfeed('RIFLE_HEADSHOT')}
                className={`${btnBase} ${btnIdle}`}
              >
                Rifle HS
              </button>
              <button
                type="button"
                data-testid="hud-test-kill-clear"
                onClick={() => void clearKillfeed()}
                className={`${btnBase} ${btnIdle}`}
              >
                Clear Feed
              </button>
              <button
                type="button"
                data-testid="hud-test-fire-streaks"
                onClick={() => {
                  const next = (matchConfig.teamAWinStreak ?? 0) >= 5 ? 0 : 7;
                  setTeamWinStreak('A', next);
                  setTeamWinStreak('B', next);
                }}
                className={`${btnBase} ${
                  (matchConfig.teamAWinStreak ?? 0) >= 5 ||
                  (matchConfig.teamBWinStreak ?? 0) >= 5
                    ? btnAmber
                    : btnIdle
                }`}
              >
                On-Fire: {(matchConfig.teamAWinStreak ?? 0) >= 5 ? '7W' : 'OFF'}
              </button>
              <button
                type="button"
                data-testid="hud-test-replay-all"
                onClick={() => updateOverlayFlags(buildTriggerHudComponentPatch(overlayFlags, 'ALL'))}
                className={`${btnBase} ${btnIdle}`}
              >
                Replay HUD In
              </button>
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        data-testid="hud-operator-test-toggle"
        onClick={() => setIsExpanded((prev) => !prev)}
        className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-[#0B0E14] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white shadow-lg hover:border-[#38BDF8] cursor-pointer"
      >
        <FlaskConical className="h-3.5 w-3.5 text-[#38BDF8]" />
        <span>HUD Test Buttons</span>
        {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
      </button>
    </aside>
  );
};
