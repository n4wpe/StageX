import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Camera,
  Check,
  Clapperboard,
  Crosshair,
  Film,
  Globe,
  Lock,
  Pin,
  PinOff,
  Play,
  RotateCcw,
  Save,
  Sun,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useStageX } from '../context/StageXContext';
import { useSmartObserver } from '../context/SmartObserverContext';
import { MAP_DISPLAY_NAMES } from '../utils/defaultData';
import {
  resolveSpecPlayerSlot,
  type SmartObserverCandidate,
  type SmartObserverMode,
} from '../utils/smartObserverEngine';
import { normalizeMapKey } from '../utils/stagexLogic';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

function formatObserverKey(slot: number): string {
  if (slot === 10 || slot === 0) return '0';
  return String(slot);
}

function formatElapsedSec(sinceMs: number, nowMs: number): string {
  const sec = Math.max(0, (nowMs - sinceMs) / 1000);
  return `${sec.toFixed(1)}s`;
}

export const MobileCopilotPage: React.FC<{ onNavigateDesktop?: () => void }> = ({
  onNavigateDesktop,
}) => {
  const { uiLanguage, setUiLanguage } = useLanguage();
  const isZh = uiLanguage === 'zh';
  const { live, matchConfig, players, socketStatus } = useStageX();
  const {
    config,
    updateConfig,
    decision,
    specPlayer,
    togglePinPlayer,
    clearManualOverride,
    isSendingCommand,
    bridgeStatus,
    obsReplayStatus,
    obsReplayBusy,
    toggleObsReplayBuffer,
    markObsHighlight,
    clearObsHighlight,
    saveObsReplay,
    playObsReplay,
    returnObsToLive,
  } = useSmartObserver();

  const [actionToast, setActionToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const toastTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setActionToast({ kind, text });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setActionToast(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => undefined);
      }
    };
  }, []);

  // Tick elapsed highlight duration smoothly while a highlight mark is active
  useEffect(() => {
    if (!obsReplayStatus?.activeHighlightMark) return undefined;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [obsReplayStatus?.activeHighlightMark]);

  const toggleWakeLock = async () => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) {
      showToast('err', isZh ? '当前浏览器不支持屏幕常亮' : 'Screen Wake Lock is not supported in this browser.');
      return;
    }
    if (wakeLockActive && wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => undefined);
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }
    try {
      const sentinel = await nav.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener?.('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
      showToast('ok', isZh ? '已开启屏幕常亮' : 'Screen Wake Lock enabled');
    } catch {
      showToast('err', isZh ? '无法开启屏幕常亮' : 'Could not acquire Screen Wake Lock');
    }
  };

  const playerAliasMap = useMemo(
    () => new Map(players.map((p) => [p.steamId64, p.alias])),
    [players],
  );

  const resolveDisplayName = (steamId64: string, fallbackName: string): string => {
    const alias = playerAliasMap.get(steamId64);
    return alias && alias.trim().length > 0 ? alias : fallbackName;
  };

  const recommended: SmartObserverCandidate | null = decision.topCandidate ?? decision.candidates[0] ?? null;
  const runnerUp: SmartObserverCandidate | null =
    decision.candidates.find((c) => c.steamId64 !== recommended?.steamId64) ?? null;

  const isAlreadyWatchingRecommended = Boolean(
    recommended && live.focusedSteamId64 && recommended.steamId64 === live.focusedSteamId64,
  );

  const activeMapKey = normalizeMapKey(live.map.name || matchConfig.currentMapName || 'de_mirage');
  const activeMapLabel = MAP_DISPLAY_NAMES[activeMapKey] ?? (live.map.name || 'CS2');

  const candidateBySteamId = useMemo(() => {
    const map = new Map<string, { candidate: SmartObserverCandidate; rank: number }>();
    decision.candidates.forEach((c, idx) => {
      map.set(c.steamId64, { candidate: c, rank: idx + 1 });
    });
    return map;
  }, [decision.candidates]);

  const sortedSlotPlayers = useMemo(() => {
    return [...live.players]
      .map((p) => {
        const slot = resolveSpecPlayerSlot(p);
        const keySort = slot === 0 ? 10 : slot;
        return { player: p, slot, keyLabel: formatObserverKey(slot), keySort };
      })
      .sort((a, b) => a.keySort - b.keySort);
  }, [live.players]);

  const handleSwitchPov = async (slot: number, name: string, steamId64: string) => {
    const res = await specPlayer(slot, name, steamId64);
    if (res.ok) {
      showToast(
        'ok',
        isZh
          ? `已切换视角至 [${formatObserverKey(slot)}] ${name}`
          : `Switched POV → [${formatObserverKey(slot)}] ${name}`,
      );
    } else {
      showToast(
        'err',
        res.error || (isZh ? '切镜失败，请检查 NetCon / RCON 连接' : 'POV switch failed — check NetCon/RCON bridge'),
      );
    }
  };

  const handleModeSelect = (mode: SmartObserverMode) => {
    updateConfig({ mode });
    showToast(
      'ok',
      isZh
        ? `导播模式：${mode === 'AUTO' ? '自动切镜' : mode === 'SUGGEST' ? '仅提示' : '已关闭'}`
        : `Observer Mode: ${mode}`,
    );
  };

  const handleMarkHighlight = async () => {
    const res = await markObsHighlight();
    if (res.ok) {
      showToast('ok', isZh ? '已标记高光起点（打完点存片）' : 'Highlight start marked');
    } else {
      showToast('err', res.error || (isZh ? '标记失败' : 'Failed to mark highlight'));
    }
  };

  const handleSaveReplay = async () => {
    const res = await saveObsReplay();
    if (res.ok) {
      showToast(
        'ok',
        res.clip
          ? isZh
            ? `已保存回放：${res.clip.fileName}`
            : `Saved replay: ${res.clip.fileName}`
          : isZh
          ? '已发送保存回放指令'
          : 'Replay clip saved',
      );
    } else {
      showToast('err', res.error || (isZh ? '保存回放失败' : 'Failed to save replay clip'));
    }
  };

  const handlePlayReplay = async (clipId?: string) => {
    const res = await playObsReplay(clipId);
    if (res.ok) {
      showToast('ok', isZh ? '正在播放精彩回放' : 'Playing instant replay in OBS');
    } else {
      showToast('err', res.error || (isZh ? '播放回放失败' : 'Failed to play replay'));
    }
  };

  const handleReturnLive = async () => {
    const res = await returnObsToLive();
    if (res.ok) {
      showToast('ok', isZh ? '已切回比赛主画面' : 'Returned to Live scene in OBS');
    } else {
      showToast('err', res.error || (isZh ? '切回主画面失败' : 'Failed to return to Live scene'));
    }
  };

  const handleToggleBuffer = async () => {
    const nextActive = !obsReplayStatus?.replayBufferActive;
    const res = await toggleObsReplayBuffer(nextActive);
    if (res.ok) {
      showToast(
        'ok',
        nextActive
          ? isZh
            ? 'OBS 回放缓冲已启动'
            : 'OBS Replay Buffer started'
          : isZh
          ? 'OBS 回放缓冲已停止'
          : 'OBS Replay Buffer stopped',
      );
    } else {
      showToast('err', res.error || (isZh ? '无法切换回放缓冲' : 'Failed to toggle Replay Buffer'));
    }
  };

  const bridgeConnected = Boolean(bridgeStatus?.netconConnected || bridgeStatus?.rconConnected);
  const obsConnected = Boolean(obsReplayStatus?.connected && obsReplayStatus?.identified);
  const obsBufferActive = Boolean(obsReplayStatus?.replayBufferActive);
  const activeMark = obsReplayStatus?.activeHighlightMark ?? null;
  const lastClip = obsReplayStatus?.lastSavedClip ?? null;

  const recommendedDisplayName = recommended
    ? resolveDisplayName(recommended.steamId64, recommended.name)
    : null;
  const recommendedKey = recommended ? formatObserverKey(recommended.specSlot) : '—';
  const recommendedSideColor =
    recommended?.teamSide === 'CT'
      ? 'text-sky-400'
      : recommended?.teamSide === 'T'
      ? 'text-amber-400'
      : 'text-slate-300';

  return (
    <div
      data-testid="mobile-copilot-page"
      className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col selection:bg-sky-500/30"
    >
      {/* Compact 52px Sticky Top App Bar (stays well under 15% mobile sticky cap) */}
      <header className="sticky top-0 z-30 h-[52px] bg-[#0B1220]/95 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {onNavigateDesktop && (
            <button
              type="button"
              onClick={onNavigateDesktop}
              aria-label={isZh ? '返回导播台' : 'Back to Director'}
              className="min-h-[40px] min-w-[40px] -ml-1 flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-sm font-bold tracking-tight text-white truncate">
              {isZh ? 'StageX 手机副驾' : 'StageX OB Copilot'}
            </h1>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
              <span className="truncate">{activeMapLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-200">
                {live.map.ctScore}–{live.map.tScore}
              </span>
              <span aria-hidden="true">·</span>
              <span className={socketStatus === 'CONNECTED' ? 'text-emerald-400' : 'text-amber-400'}>
                {socketStatus === 'CONNECTED'
                  ? isZh
                    ? '实时同步'
                    : 'Live'
                  : isZh
                  ? '重连中'
                  : 'Reconnecting'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void toggleWakeLock()}
            title={isZh ? '保持屏幕常亮' : 'Keep screen awake'}
            className={`min-h-[40px] min-w-[40px] px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
              wakeLockActive
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
            }`}
          >
            <Sun className="w-4 h-4" />
            <span className="hidden sm:inline whitespace-nowrap">
              {isZh ? '常亮' : 'Awake'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setUiLanguage(isZh ? 'en' : 'zh')}
            className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800/80 flex items-center justify-center gap-1 text-xs font-semibold transition-colors cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{isZh ? 'EN' : '中文'}</span>
          </button>
        </div>
      </header>

      {/* Main Responsive Content Grid */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 pb-8 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Toast feedback banner */}
        {actionToast && (
          <div
            role="status"
            data-testid="copilot-toast"
            className={`lg:col-span-12 rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between border ${
              actionToast.kind === 'ok'
                ? 'bg-emerald-950/80 border-emerald-700/70 text-emerald-200'
                : 'bg-rose-950/80 border-rose-700/70 text-rose-200'
            }`}
          >
            <span>{actionToast.text}</span>
          </div>
        )}

        {/* LEFT COLUMN (Mobile Primary Focal Anchor + Thumb Controls): Giant Prompt Card + Mode + Instant Replay */}
        <div className="lg:col-span-7 space-y-4">
          {/* Focal Anchor: Giant "Press [KEY]" Prompt Card */}
          <section
            data-testid="copilot-prompt-card"
            className={`rounded-2xl border p-5 sm:p-6 transition-colors ${
              decision.combatLockActive
                ? 'bg-[#12101B] border-rose-500/60'
                : recommended
                ? 'bg-[#0F172A] border-slate-800'
                : 'bg-[#0F172A] border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-4">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-slate-200 whitespace-nowrap">
                  {isZh ? '下一镜头推荐' : 'Recommended POV'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">
                  {decision.combatLockActive
                    ? isZh
                      ? '交火锁定中'
                      : 'Combat Lock'
                    : decision.statusLabel}
                </span>
              </div>
              <span className="font-mono tabular-nums text-slate-400 shrink-0">
                R{live.map.round + 1} · {live.round.phase}
              </span>
            </div>

            {recommended ? (
              <div className="space-y-5">
                <div className="flex items-center gap-4 sm:gap-6">
                  {/* Oversized High-Contrast Observer Keycap */}
                  <button
                    type="button"
                    data-testid="copilot-giant-key-btn"
                    disabled={isSendingCommand}
                    onClick={() =>
                      void handleSwitchPov(
                        recommended.specSlot,
                        recommendedDisplayName || recommended.name,
                        recommended.steamId64,
                      )
                    }
                    className={`w-24 h-24 sm:w-28 sm:h-28 rounded-2xl flex flex-col items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer border ${
                      isAlreadyWatchingRecommended
                        ? 'bg-emerald-500/15 border-emerald-400/70 text-emerald-300'
                        : recommended.teamSide === 'CT'
                        ? 'bg-sky-500/15 border-sky-400/70 text-sky-300 hover:bg-sky-500/25'
                        : 'bg-amber-500/15 border-amber-400/70 text-amber-300 hover:bg-amber-500/25'
                    }`}
                  >
                    <span className="text-[11px] font-semibold text-slate-300 leading-none mb-1">
                      {isZh ? '按数字键' : 'Press Key'}
                    </span>
                    <span className="text-5xl sm:text-6xl font-black font-mono tabular-nums leading-none">
                      {recommendedKey}
                    </span>
                  </button>

                  {/* Player Identity & Tactical Reason */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <h2
                        data-testid="copilot-recommended-name"
                        className="text-2xl sm:text-3xl font-bold tracking-tight text-white truncate"
                      >
                        {recommendedDisplayName}
                      </h2>
                      <span className={`text-xs font-bold ${recommendedSideColor}`}>
                        {recommended.teamSide}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300 tabular-nums">
                      <span>HP {recommended.hp}</span>
                      {recommended.activeWeapon && (
                        <>
                          <span aria-hidden="true" className="text-slate-600">
                            ·
                          </span>
                          <span className="text-slate-200">{recommended.activeWeapon}</span>
                        </>
                      )}
                      {recommended.tags.length > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-600">
                            ·
                          </span>
                          <span className="text-sky-300 font-semibold">
                            {recommended.tags.slice(0, 3).join(' / ')}
                          </span>
                        </>
                      )}
                    </div>

                    <p className="text-sm text-slate-300 leading-snug pt-0.5">
                      {recommended.reasonSummary ||
                        (isZh ? '当前综合交火优先级最高' : 'Highest live engagement priority')}
                    </p>
                  </div>
                </div>

                {/* Primary & Secondary Touch Actions (min-h-[48px]) */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <button
                    type="button"
                    data-testid="copilot-switch-pov-cta"
                    disabled={isSendingCommand}
                    onClick={() =>
                      void handleSwitchPov(
                        recommended.specSlot,
                        recommendedDisplayName || recommended.name,
                        recommended.steamId64,
                      )
                    }
                    className={`sm:col-span-8 min-h-[52px] px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-transform active:scale-[0.98] cursor-pointer ${
                      isAlreadyWatchingRecommended
                        ? 'bg-emerald-600/25 border border-emerald-500/60 text-emerald-200'
                        : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                    }`}
                  >
                    {isAlreadyWatchingRecommended ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" />
                        <span className="whitespace-nowrap">
                          {isZh
                            ? `当前已在 [${recommendedKey}] 视角`
                            : `Watching [${recommendedKey}] Now`}
                        </span>
                      </>
                    ) : (
                      <>
                        <Crosshair className="w-4 h-4 shrink-0" />
                        <span className="whitespace-nowrap">
                          {isZh
                            ? `立即切至 [${recommendedKey}] ${recommendedDisplayName}`
                            : `Switch POV to [${recommendedKey}]`}
                        </span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="copilot-pin-btn"
                    onClick={() => togglePinPlayer(recommended.steamId64)}
                    className={`sm:col-span-4 min-h-[52px] px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 border transition-colors cursor-pointer ${
                      config.pinnedSteamId64 === recommended.steamId64
                        ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                        : 'bg-slate-800/80 hover:bg-slate-800 border-slate-700 text-slate-200'
                    }`}
                  >
                    {config.pinnedSteamId64 === recommended.steamId64 ? (
                      <>
                        <PinOff className="w-4 h-4 shrink-0" />
                        <span className="whitespace-nowrap">{isZh ? '取消锁定' : 'Unpin'}</span>
                      </>
                    ) : (
                      <>
                        <Pin className="w-4 h-4 shrink-0" />
                        <span className="whitespace-nowrap">{isZh ? '锁定此人' : 'Pin POV'}</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Runner-up quick peek & Manual Override Resume */}
                <div className="pt-3 border-t border-slate-800/90 flex flex-wrap items-center justify-between gap-2 text-xs">
                  {runnerUp ? (
                    <button
                      type="button"
                      onClick={() =>
                        void handleSwitchPov(
                          runnerUp.specSlot,
                          resolveDisplayName(runnerUp.steamId64, runnerUp.name),
                          runnerUp.steamId64,
                        )
                      }
                      className="min-h-[40px] px-2 -ml-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>{isZh ? '备选：' : 'Next:'}</span>
                      <span className="font-mono font-bold text-slate-200">
                        [{formatObserverKey(runnerUp.specSlot)}]
                      </span>
                      <span className="font-semibold text-slate-200">
                        {resolveDisplayName(runnerUp.steamId64, runnerUp.name)}
                      </span>
                      {runnerUp.tags[0] && (
                        <span className="text-slate-400">· {runnerUp.tags[0]}</span>
                      )}
                    </button>
                  ) : (
                    <span className="text-slate-500">
                      {bridgeConnected
                        ? isZh
                          ? '游戏导播通道已连接'
                          : 'CS2 command bridge ready'
                        : isZh
                        ? '仅键盘提示模式（未连接 NetCon/RCON）'
                        : 'Prompt-only mode (NetCon/RCON offline)'}
                    </span>
                  )}

                  {decision.manualOverrideRemainingSec > 0 && config.mode === 'AUTO' && (
                    <button
                      type="button"
                      onClick={clearManualOverride}
                      className="min-h-[40px] px-3 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-200 font-semibold flex items-center gap-1.5 tabular-nums cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>
                        {isZh
                          ? `恢复自动 (${decision.manualOverrideRemainingSec}s)`
                          : `Resume Auto (${decision.manualOverrideRemainingSec}s)`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-6 text-center space-y-2">
                <p className="text-base font-semibold text-slate-200">
                  {isZh ? '等待 CS2 比赛实时数据...' : 'Waiting for live CS2 match telemetry'}
                </p>
                <p className="text-xs text-slate-400">
                  {isZh
                    ? '进入 CS2 观战或开启测试模式后，此处会实时弹出推荐按键与交火理由。'
                    : 'Join a CS2 match as spectator or start Demo Mode to receive live POV prompts.'}
                </p>
              </div>
            )}
          </section>

          {/* Observer Mode Segmented Control */}
          <section className="rounded-2xl bg-[#0F172A] border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-200">
                {isZh ? '自动导播开关' : 'Smart Observer Mode'}
              </span>
              <span className="text-slate-400">
                {bridgeConnected
                  ? isZh
                    ? 'NetCon / RCON 已就绪'
                    : 'Bridge Ready'
                  : isZh
                  ? '离线（仅副驾提示）'
                  : 'Prompt Only'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#070B14] border border-slate-800">
              {(
                [
                  { id: 'OFF', en: 'Off', zh: '关闭' },
                  { id: 'SUGGEST', en: 'Prompt Only', zh: '仅提示' },
                  { id: 'AUTO', en: 'Auto Cut', zh: '自动切镜' },
                ] as const
              ).map((opt) => {
                const active = config.mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`copilot-mode-${opt.id.toLowerCase()}`}
                    onClick={() => handleModeSelect(opt.id)}
                    className={`min-h-[44px] rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? opt.id === 'AUTO'
                          ? 'bg-emerald-500 text-slate-950'
                          : opt.id === 'SUGGEST'
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {isZh ? opt.zh : opt.en}
                  </button>
                );
              })}
            </div>
          </section>

          {/* OBS Instant Replay Buffer Control Deck */}
          <section
            data-testid="copilot-replay-section"
            className="rounded-2xl bg-[#0F172A] border border-slate-800 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Film className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>{isZh ? 'OBS 一键精彩回放' : 'OBS Instant Replay'}</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 truncate">
                  {obsConnected
                    ? obsBufferActive
                      ? isZh
                        ? `缓冲运行中 · 场景：${obsReplayStatus?.currentProgramScene || '—'}`
                        : `Buffer active · Scene: ${obsReplayStatus?.currentProgramScene || '—'}`
                      : isZh
                      ? 'OBS 已连接 · 请先启动回放缓冲'
                      : 'OBS connected · Start Replay Buffer first'
                    : isZh
                    ? '未连接 OBS WebSocket（在电脑端导播台连接）'
                    : 'OBS WebSocket offline (connect on desktop Smart Observer)'}
                </p>
              </div>

              {obsConnected && (
                <button
                  type="button"
                  disabled={obsReplayBusy}
                  onClick={() => void handleToggleBuffer()}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    obsBufferActive
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {obsBufferActive
                    ? isZh
                      ? '缓冲中'
                      : 'Buffer On'
                    : isZh
                    ? '启动缓冲'
                    : 'Start Buffer'}
                </button>
              )}
            </div>

            {/* Active Highlight Mark Banner */}
            {activeMark && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 text-amber-200">
                  <span className="font-bold">
                    {isZh ? '高光已打点' : 'Highlight Marked'}
                  </span>
                  <span className="mx-1.5 text-amber-500/70">·</span>
                  <span className="font-mono tabular-nums">
                    {formatElapsedSec(activeMark.markedAtMs, nowMs)}
                  </span>
                  {activeMark.focusedPlayerName && (
                    <>
                      <span className="mx-1.5 text-amber-500/70">·</span>
                      <span>{activeMark.focusedPlayerName}</span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void clearObsHighlight()}
                  className="text-amber-300 hover:text-white font-semibold px-2 py-1 cursor-pointer shrink-0"
                >
                  {isZh ? '取消' : 'Clear'}
                </button>
              </div>
            )}

            {/* Two-Key Workflow Buttons: Mark (←) / Save Clip (→) / Play or Return Live */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                data-testid="copilot-replay-mark-btn"
                disabled={obsReplayBusy}
                onClick={() => void handleMarkHighlight()}
                className={`min-h-[52px] px-2.5 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 transition-transform active:scale-95 cursor-pointer ${
                  activeMark
                    ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                    : 'bg-slate-800/90 hover:bg-slate-800 border-slate-700 text-slate-100'
                }`}
              >
                <Bookmark className="w-4 h-4" />
                <span className="whitespace-nowrap">{isZh ? '打点 (←)' : 'Mark (←)'}</span>
              </button>

              <button
                type="button"
                data-testid="copilot-replay-save-btn"
                disabled={obsReplayBusy || !obsConnected}
                onClick={() => void handleSaveReplay()}
                className="min-h-[52px] px-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-bold flex flex-col items-center justify-center gap-1 transition-transform active:scale-95 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span className="whitespace-nowrap">{isZh ? '存片 (→)' : 'Save (→)'}</span>
              </button>

              {obsReplayStatus?.isShowingReplayScene ? (
                <button
                  type="button"
                  data-testid="copilot-replay-return-live-btn"
                  disabled={obsReplayBusy}
                  onClick={() => void handleReturnLive()}
                  className="min-h-[52px] px-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold flex flex-col items-center justify-center gap-1 transition-transform active:scale-95 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span className="whitespace-nowrap">{isZh ? '切回主画面' : 'Live Scene'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="copilot-replay-play-btn"
                  disabled={obsReplayBusy || !obsConnected || !lastClip}
                  onClick={() => void handlePlayReplay(lastClip?.id)}
                  className="min-h-[52px] px-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-bold flex flex-col items-center justify-center gap-1 transition-transform active:scale-95 cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span className="whitespace-nowrap">{isZh ? '播回放' : 'Play Last'}</span>
                </button>
              )}
            </div>

            {lastClip && (
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 text-xs text-slate-400">
                <span className="truncate">
                  {isZh ? '最新片段：' : 'Last clip: '}
                  <span className="text-slate-200 font-medium">{lastClip.fileName}</span>
                </span>
                <span className="font-mono tabular-nums shrink-0">
                  {lastClip.roundNumber ? `R${lastClip.roundNumber}` : ''}
                  {lastClip.highlightDurationSec ? ` · ${lastClip.highlightDurationSec}s` : ''}
                </span>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN: All 10 Players Quick-Tap POV Pad (Keys 1–0) */}
        <section
          data-testid="copilot-player-pad"
          className="lg:col-span-5 rounded-2xl bg-[#0F172A] border border-slate-800 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Camera className="w-4 h-4 text-sky-400" />
              <span>{isZh ? '全部选手快速切镜 (1–0)' : 'Quick POV Switch Pad (1–0)'}</span>
            </h3>
            <span className="text-xs text-slate-400 tabular-nums">
              {sortedSlotPlayers.filter((p) => p.player.isAlive && p.player.hp > 0).length}/
              {sortedSlotPlayers.length} {isZh ? '存活' : 'Alive'}
            </span>
          </div>

          {sortedSlotPlayers.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              {isZh ? '暂无选手数据' : 'No players in active match'}
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {sortedSlotPlayers.map(({ player, slot, keyLabel }) => {
                const displayName = resolveDisplayName(player.steamId64, player.name);
                const isFocused = live.focusedSteamId64 === player.steamId64;
                const isDead = !player.isAlive || player.hp <= 0;
                const rankInfo = candidateBySteamId.get(player.steamId64);
                const isTopPick = rankInfo?.rank === 1 && !isDead;
                const isPinned = config.pinnedSteamId64 === player.steamId64;

                return (
                  <button
                    key={player.steamId64}
                    type="button"
                    data-testid={`copilot-player-row-${keyLabel}`}
                    disabled={isSendingCommand}
                    onClick={() => void handleSwitchPov(slot, displayName, player.steamId64)}
                    className={`w-full min-h-[56px] px-2.5 py-2 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer first:rounded-t-xl last:rounded-b-xl ${
                      isFocused
                        ? 'bg-emerald-500/15'
                        : isTopPick
                        ? 'bg-sky-500/10 hover:bg-sky-500/15'
                        : 'hover:bg-slate-800/70'
                    } ${isDead ? 'opacity-45' : ''}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-xl font-mono font-black text-base tabular-nums flex items-center justify-center shrink-0 border ${
                          isFocused
                            ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                            : player.teamSide === 'CT'
                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        }`}
                      >
                        {keyLabel}
                      </span>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white truncate">
                            {displayName}
                          </span>
                          {isPinned && <Pin className="w-3 h-3 text-amber-400 shrink-0" />}
                          {isFocused && (
                            <span className="text-[11px] font-bold text-emerald-400 whitespace-nowrap">
                              {isZh ? '当前视角' : 'ON AIR'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {isDead
                            ? isZh
                              ? '已阵亡'
                              : 'Eliminated'
                            : rankInfo?.candidate.tags.length
                            ? rankInfo.candidate.tags.slice(0, 2).join(' · ')
                            : player.activeWeapon || player.teamSide}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                      {!isDead && rankInfo && rankInfo.rank <= 3 && (
                        <span className="text-[11px] font-bold text-sky-400">
                          #{rankInfo.rank}
                        </span>
                      )}
                      <span
                        className={`text-sm font-bold w-9 text-right ${
                          isDead
                            ? 'text-slate-600'
                            : player.hp <= 30
                            ? 'text-rose-400'
                            : 'text-slate-200'
                        }`}
                      >
                        {isDead ? '0' : player.hp}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
