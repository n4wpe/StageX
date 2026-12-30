import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Camera,
  Check,
  Clapperboard,
  Crosshair,
  Disc,
  Film,
  Globe,
  Lock,
  Pin,
  PinOff,
  Play,
  Radio,
  RotateCcw,
  Save,
  Square,
  Sun,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useStageX } from '../context/StageXContext';
import { useSmartObserver } from '../context/SmartObserverContext';
import { MAP_DISPLAY_NAMES, sanitizeCoachSteamIds } from '../utils/defaultData';
import {
  resolveSpecPlayerSlot,
  type SmartObserverCandidate,
  type SmartObserverMode,
} from '../utils/smartObserverEngine';
import { computeDisplayRoundNumber, normalizeMapKey } from '../utils/stagexLogic';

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
  const { gsiLastPacketMs, live, matchConfig, normalizedHud, players, setFocusedPlayer, sharedPreferences, socketStatus } = useStageX();
  const spectatorSwitchingEnabled = sharedPreferences.spectatorSwitchingEnabled ?? false;
  const {
    config,
    updateConfig,
    decision,
    specPlayer,
    togglePinPlayer,
    clearManualOverride,
    bridgeStatus,
    obsReplayStatus,
    obsReplayBusy,
    toggleObsReplayBuffer,
    toggleObsRecord,
    toggleObsStream,
    markObsHighlight,
    clearObsHighlight,
    saveObsReplay,
    playObsReplay,
    returnObsToLive,
  } = useSmartObserver();

  const [actionToast, setActionToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [switchingSteamId, setSwitchingSteamId] = useState<string | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const toastTimerRef = useRef<number | null>(null);
  const switchSeqRef = useRef(0);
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

  const coachSteamIdSet = useMemo(
    () => new Set(sanitizeCoachSteamIds(matchConfig.coachSteamIds)),
    [matchConfig.coachSteamIds],
  );

  const hudMetaBySteamId = useMemo(() => {
    const map = new Map<string, { canonicalSlot: number; hotkeyLabel: string }>();
    for (const p of normalizedHud.players1To10) {
      map.set(p.steamId64, { canonicalSlot: p.canonicalSlot, hotkeyLabel: p.hotkeyLabel });
    }
    return map;
  }, [normalizedHud.players1To10]);

  const sortedSlotPlayers = useMemo(() => {
    return live.players
      .filter((p) => !coachSteamIdSet.has(p.steamId64))
      .map((p) => {
        const hudMeta = hudMetaBySteamId.get(p.steamId64);
        const slot = hudMeta?.canonicalSlot ?? resolveSpecPlayerSlot(p);
        const keySort = slot === 0 ? 10 : slot;
        const keyLabel = hudMeta?.hotkeyLabel ?? formatObserverKey(slot);
        return { player: p, slot, keyLabel, keySort };
      })
      .sort((a, b) => a.keySort - b.keySort);
  }, [coachSteamIdSet, hudMetaBySteamId, live.players]);

  const handleSwitchPov = async (slot: number, name: string, steamId64: string) => {
    if (!spectatorSwitchingEnabled) return;
    const hudMeta = hudMetaBySteamId.get(steamId64);
    const effectiveSlot = hudMeta?.canonicalSlot ?? slot;
    const keyLabel = hudMeta?.hotkeyLabel ?? formatObserverKey(effectiveSlot);
    const seq = switchSeqRef.current + 1;
    switchSeqRef.current = seq;
    setSwitchingSteamId(steamId64);

    const isSimulatedPreview = gsiLastPacketMs === null;
    if (isSimulatedPreview) {
      setFocusedPlayer(steamId64);
    }

    try {
      const res = await specPlayer(effectiveSlot, name, steamId64);
      if (switchSeqRef.current !== seq) return;
      if (res.ok) {
        showToast(
          'ok',
          isZh
            ? `已切换视角至 [${keyLabel}] ${name}`
            : `Switched POV → [${keyLabel}] ${name}`,
        );
      } else if (isSimulatedPreview) {
        showToast(
          'ok',
          isZh
            ? `演示模式已切换至 [${keyLabel}] ${name}`
            : `Demo POV → [${keyLabel}] ${name}`,
        );
      } else {
        showToast(
          'err',
          res.error || (isZh ? '切镜失败，请检查 NetCon / RCON 连接' : 'POV switch failed — check NetCon/RCON bridge'),
        );
      }
    } finally {
      if (switchSeqRef.current === seq) {
        setSwitchingSteamId(null);
      }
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
  const obsRecordActive = Boolean(obsReplayStatus?.recordActive);
  const obsStreamActive = Boolean(obsReplayStatus?.streamActive);
  const activeMark = obsReplayStatus?.activeHighlightMark ?? null;
  const lastClip = obsReplayStatus?.lastSavedClip ?? null;

  const recommendedDisplayName = recommended
    ? resolveDisplayName(recommended.steamId64, recommended.name)
    : null;
  const recommendedKey = recommended
    ? hudMetaBySteamId.get(recommended.steamId64)?.hotkeyLabel ??
      formatObserverKey(recommended.specSlot)
    : '—';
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
      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 pb-20 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">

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
                R
                {computeDisplayRoundNumber(live.map.round, live.round.phase, {
                  ctScore: live.map.ctScore,
                  tScore: live.map.tScore,
                  mapPhase: live.map.phase,
                })}{' '}
                · {live.round.phase}
              </span>
            </div>

            {recommended ? (
              <div className="space-y-5">
                <div className="flex items-center gap-4 sm:gap-6">
                  {/* Oversized High-Contrast Observer Keycap */}
                  {spectatorSwitchingEnabled ? (
                    <button
                      type="button"
                      data-testid="copilot-giant-key-btn"
                      onClick={() =>
                        void handleSwitchPov(
                          recommended.specSlot,
                          recommendedDisplayName || recommended.name,
                          recommended.steamId64,
                        )
                      }
                      className={`w-24 h-24 sm:w-28 sm:h-28 rounded-2xl flex flex-col items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer touch-manipulation select-none border ${
                        switchingSteamId === recommended.steamId64
                          ? 'bg-sky-500/30 border-sky-300 text-white scale-95'
                          : isAlreadyWatchingRecommended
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
                  ) : (
                    <div
                      data-testid="copilot-giant-key-btn"
                      className={`w-24 h-24 sm:w-28 sm:h-28 rounded-2xl flex flex-col items-center justify-center shrink-0 select-none border ${
                        isAlreadyWatchingRecommended
                          ? 'bg-emerald-500/15 border-emerald-400/70 text-emerald-300'
                          : recommended.teamSide === 'CT'
                          ? 'bg-sky-500/15 border-sky-400/70 text-sky-300'
                          : 'bg-amber-500/15 border-amber-400/70 text-amber-300'
                      }`}
                    >
                      <span className="text-[11px] font-semibold text-slate-300 leading-none mb-1">
                        {isZh ? '按数字键' : 'Press Key'}
                      </span>
                      <span className="text-5xl sm:text-6xl font-black font-mono tabular-nums leading-none">
                        {recommendedKey}
                      </span>
                    </div>
                  )}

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

                    <div className="min-h-[1.25rem] flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300 tabular-nums">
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

                    <p className="min-h-[2.5rem] line-clamp-2 text-sm text-slate-300 leading-snug pt-0.5">
                      {recommended.reasonSummary ||
                        (isZh ? '当前综合交火优先级最高' : 'Highest live engagement priority')}
                    </p>
                  </div>
                </div>

                {/* Primary & Secondary Touch Actions (min-h-[48px]) */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  {spectatorSwitchingEnabled ? (
                    <button
                      type="button"
                      data-testid="copilot-switch-pov-cta"
                      onClick={() =>
                        void handleSwitchPov(
                          recommended.specSlot,
                          recommendedDisplayName || recommended.name,
                          recommended.steamId64,
                        )
                      }
                      className={`sm:col-span-8 min-h-[52px] px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-transform active:scale-[0.98] cursor-pointer touch-manipulation select-none ${
                        switchingSteamId === recommended.steamId64
                          ? 'bg-sky-400 text-slate-950'
                          : isAlreadyWatchingRecommended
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
                  ) : (
                    <div
                      data-testid="copilot-pov-disabled-notice"
                      className="sm:col-span-8 min-h-[52px] px-4 rounded-xl border border-slate-700/80 bg-slate-800/50 text-xs font-medium text-slate-400 flex items-center justify-center text-center"
                    >
                      {isZh
                        ? '视角切换已在设置中关闭（可在设置 → 常规中重新开启）'
                        : 'POV switching is disabled in Settings (re-enable in Settings → General)'}
                    </div>
                  )}

                  <button
                    type="button"
                    data-testid="copilot-pin-btn"
                    onClick={() => togglePinPlayer(recommended.steamId64)}
                    className={`sm:col-span-4 min-h-[52px] px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 border transition-colors cursor-pointer touch-manipulation select-none ${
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
                    spectatorSwitchingEnabled ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleSwitchPov(
                            runnerUp.specSlot,
                            resolveDisplayName(runnerUp.steamId64, runnerUp.name),
                            runnerUp.steamId64,
                          )
                        }
                        className="min-h-[40px] px-2 -ml-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 flex items-center gap-2 transition-colors cursor-pointer touch-manipulation select-none"
                      >
                        <span>{isZh ? '备选：' : 'Next:'}</span>
                        <span className="font-mono font-bold text-slate-200">
                          [{hudMetaBySteamId.get(runnerUp.steamId64)?.hotkeyLabel ?? formatObserverKey(runnerUp.specSlot)}]
                        </span>
                        <span className="font-semibold text-slate-200">
                          {resolveDisplayName(runnerUp.steamId64, runnerUp.name)}
                        </span>
                        {runnerUp.tags[0] && (
                          <span className="text-slate-400">· {runnerUp.tags[0]}</span>
                        )}
                      </button>
                    ) : (
                      <div className="min-h-[40px] px-2 -ml-2 rounded-lg text-slate-400 flex items-center gap-2 select-none">
                        <span>{isZh ? '备选：' : 'Next:'}</span>
                        <span className="font-mono font-bold text-slate-200">
                          [{hudMetaBySteamId.get(runnerUp.steamId64)?.hotkeyLabel ?? formatObserverKey(runnerUp.specSlot)}]
                        </span>
                        <span className="font-semibold text-slate-200">
                          {resolveDisplayName(runnerUp.steamId64, runnerUp.name)}
                        </span>
                        {runnerUp.tags[0] && (
                          <span className="text-slate-400">· {runnerUp.tags[0]}</span>
                        )}
                      </div>
                    )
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

            {/* OBS Companion Record & Stream Toggles */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="copilot-obs-record-btn"
                disabled={obsReplayBusy || !obsConnected}
                onClick={async () => {
                  const target = !obsRecordActive;
                  const res = await toggleObsRecord(target);
                  if (res.ok) {
                    showToast(
                      'ok',
                      target
                        ? isZh
                          ? 'OBS 开始录制'
                          : 'OBS recording started'
                        : isZh
                        ? 'OBS 已停止录制'
                        : 'OBS recording stopped',
                    );
                  } else {
                    showToast('err', res.error || 'Failed to toggle recording');
                  }
                }}
                className={`min-h-[46px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-transform active:scale-95 cursor-pointer disabled:bg-slate-800 disabled:text-slate-500 disabled:border-slate-700 ${
                  obsRecordActive
                    ? 'bg-rose-600 border-rose-500 text-white'
                    : 'bg-slate-800/90 hover:bg-slate-800 border-slate-700 text-slate-100'
                }`}
              >
                {obsRecordActive ? (
                  <>
                    <span className="h-2 w-2 rounded-full bg-white animate-pulse shrink-0" />
                    <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                    <span className="whitespace-nowrap">{isZh ? '停止录制' : 'Stop Record'}</span>
                  </>
                ) : (
                  <>
                    <Disc className="w-4 h-4 text-rose-400 shrink-0" />
                    <span className="whitespace-nowrap">{isZh ? '开始录制' : 'Start Record'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="copilot-obs-stream-btn"
                disabled={obsReplayBusy || !obsConnected}
                onClick={async () => {
                  const target = !obsStreamActive;
                  const res = await toggleObsStream(target);
                  if (res.ok) {
                    showToast(
                      'ok',
                      target
                        ? isZh
                          ? 'OBS 开始推流'
                          : 'OBS stream started'
                        : isZh
                        ? 'OBS 已停止推流'
                        : 'OBS stream stopped',
                    );
                  } else {
                    showToast('err', res.error || 'Failed to toggle stream');
                  }
                }}
                className={`min-h-[46px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-transform active:scale-95 cursor-pointer disabled:bg-slate-800 disabled:text-slate-500 disabled:border-slate-700 ${
                  obsStreamActive
                    ? 'bg-rose-600 border-rose-500 text-white'
                    : 'bg-slate-800/90 hover:bg-slate-800 border-slate-700 text-slate-100'
                }`}
              >
                {obsStreamActive ? (
                  <>
                    <span className="h-2 w-2 rounded-full bg-white animate-pulse shrink-0" />
                    <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                    <span className="whitespace-nowrap">{isZh ? '停止推流' : 'Stop Stream'}</span>
                  </>
                ) : (
                  <>
                    <Radio className="w-4 h-4 text-sky-400 shrink-0" />
                    <span className="whitespace-nowrap">{isZh ? '开始推流' : 'Start Stream'}</span>
                  </>
                )}
              </button>
            </div>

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

          {!spectatorSwitchingEnabled && (
            <div className="rounded-xl border border-slate-700/70 bg-slate-800/40 px-3 py-2 text-[11px] text-slate-400">
              {isZh
                ? '游戏内视角切换已关闭，当前仅显示选手状态。'
                : 'In-game POV switching is disabled; showing player status only.'}
            </div>
          )}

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

                const rowClassName = `w-full min-h-[56px] px-2.5 py-2 flex items-center justify-between gap-3 text-left transition-colors select-none first:rounded-t-xl last:rounded-b-xl ${
                  switchingSteamId === player.steamId64
                    ? 'bg-sky-500/25'
                    : isFocused
                    ? 'bg-emerald-500/15'
                    : isTopPick
                    ? spectatorSwitchingEnabled
                      ? 'bg-sky-500/10 hover:bg-sky-500/15'
                      : 'bg-sky-500/10'
                    : spectatorSwitchingEnabled
                    ? 'hover:bg-slate-800/70'
                    : ''
                } ${spectatorSwitchingEnabled ? 'cursor-pointer touch-manipulation active:bg-sky-500/20' : ''} ${
                  isDead ? 'opacity-45' : ''
                }`;

                const rowContent = (
                  <>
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
                  </>
                );

                return spectatorSwitchingEnabled ? (
                  <button
                    key={player.steamId64}
                    type="button"
                    data-testid={`copilot-player-row-${keyLabel}`}
                    onClick={() => void handleSwitchPov(slot, displayName, player.steamId64)}
                    className={rowClassName}
                  >
                    {rowContent}
                  </button>
                ) : (
                  <div
                    key={player.steamId64}
                    data-testid={`copilot-player-row-${keyLabel}`}
                    className={rowClassName}
                  >
                    {rowContent}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Floating bottom toast so POV switch feedback stays visible while scrolled down and never shifts buttons */}
      {actionToast && (
        <div
          role="status"
          data-testid="copilot-toast"
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md pointer-events-none rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between border shadow-lg backdrop-blur-md ${
            actionToast.kind === 'ok'
              ? 'bg-emerald-950/95 border-emerald-600/80 text-emerald-100'
              : 'bg-rose-950/95 border-rose-600/80 text-rose-100'
          }`}
        >
          <span className="truncate">{actionToast.text}</span>
        </div>
      )}
    </div>
  );
};
