import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bookmark,
  Check,
  Copy,
  Disc,
  ExternalLink,
  Film,
  Link2,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Smartphone,
  Square,
  Unplug,
  Wifi,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { useStageX } from '../../context/StageXContext';
import {
  fetchLanCopilotUrls,
  type LanAccessEndpoint,
} from '../../services/obsReplayClient';
import { DEFAULT_HOTKEYS, formatHotkeyDisplay } from '../../utils/hotkeys';
import type { StageXRoute } from '../shared/TopSwitcherBar';

export const ObsReplayAndCopilotPanel: React.FC<{
  onNavigate?: (next: StageXRoute) => void;
}> = ({ onNavigate }) => {
  const { uiLanguage } = useLanguage();
  const isZh = uiLanguage === 'zh';
  const { sharedPreferences } = useStageX();
  const {
    obsReplayStatus,
    obsReplayBusy,
    refreshObsReplay,
    saveObsReplaySettings,
    connectObsReplayServer,
    disconnectObsReplayServer,
    toggleObsReplayBuffer,
    toggleObsRecord,
    toggleObsStream,
    clearObsError,
    markObsHighlight,
    clearObsHighlight,
    saveObsReplay,
    playObsReplay,
    returnObsToLive,
  } = useSmartObserver();

  // LAN Mobile Copilot discovery & QR code state
  const [lanEndpoints, setLanEndpoints] = useState<LanAccessEndpoint[]>([]);
  const [selectedCopilotUrl, setSelectedCopilotUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? `${window.location.origin}/copilot` : 'http://127.0.0.1:3000/copilot',
  );
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [loadingLan, setLoadingLan] = useState(false);

  // OBS Replay configuration form state
  const [obsUrl, setObsUrl] = useState(obsReplayStatus?.url ?? 'ws://127.0.0.1:4455');
  const [obsPassword, setObsPassword] = useState('');
  const [autoConnect, setAutoConnect] = useState(Boolean(obsReplayStatus?.autoConnect));
  const [replaySceneName, setReplaySceneName] = useState(obsReplayStatus?.replaySceneName ?? '');
  const [liveSceneName, setLiveSceneName] = useState(obsReplayStatus?.liveSceneName ?? '');
  const [replayMediaSourceName, setReplayMediaSourceName] = useState(
    obsReplayStatus?.replayMediaSourceName ?? '',
  );
  const [autoSwitchToReplayScene, setAutoSwitchToReplayScene] = useState(
    Boolean(obsReplayStatus?.autoSwitchToReplayScene),
  );
  const [autoReturnToLiveSceneSec, setAutoReturnToLiveSceneSec] = useState(
    obsReplayStatus?.autoReturnToLiveSceneSec ?? 0,
  );
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const feedbackTimerRef = useRef<number | null>(null);

  const hotkeys = sharedPreferences.hotkeys ?? DEFAULT_HOTKEYS;

  const showFeedback = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
    if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 5500);
  };

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  // Keep local form synchronized with authoritative server status
  useEffect(() => {
    if (!obsReplayStatus) return;
    setObsUrl(obsReplayStatus.url);
    setAutoConnect(obsReplayStatus.autoConnect);
    setReplaySceneName(obsReplayStatus.replaySceneName);
    setLiveSceneName(obsReplayStatus.liveSceneName);
    setReplayMediaSourceName(obsReplayStatus.replayMediaSourceName);
    setAutoSwitchToReplayScene(obsReplayStatus.autoSwitchToReplayScene);
    setAutoReturnToLiveSceneSec(obsReplayStatus.autoReturnToLiveSceneSec);
  }, [
    obsReplayStatus?.url,
    obsReplayStatus?.autoConnect,
    obsReplayStatus?.replaySceneName,
    obsReplayStatus?.liveSceneName,
    obsReplayStatus?.replayMediaSourceName,
    obsReplayStatus?.autoSwitchToReplayScene,
    obsReplayStatus?.autoReturnToLiveSceneSec,
  ]);

  // Live timer while highlight mark is active
  useEffect(() => {
    if (!obsReplayStatus?.activeHighlightMark) return undefined;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [obsReplayStatus?.activeHighlightMark]);

  const loadLanUrls = async () => {
    setLoadingLan(true);
    try {
      const data = await fetchLanCopilotUrls();
      if (data && data.ok) {
        setLanEndpoints(data.endpoints);
        if (data.endpoints.length > 0) {
          setSelectedCopilotUrl(data.endpoints[0].copilotUrl);
        } else if (typeof window !== 'undefined') {
          setSelectedCopilotUrl(`${window.location.origin}/copilot`);
        }
      }
    } finally {
      setLoadingLan(false);
    }
  };

  useEffect(() => {
    void loadLanUrls();
  }, []);

  // Generate QR code data URL whenever selectedCopilotUrl changes
  useEffect(() => {
    let cancelled = false;
    if (!selectedCopilotUrl) {
      setQrDataUrl(null);
      return undefined;
    }
    QRCode.toDataURL(selectedCopilotUrl, {
      width: 176,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCopilotUrl]);

  const handleCopyCopilotUrl = async () => {
    try {
      await navigator.clipboard.writeText(selectedCopilotUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleSaveObsConfig = async (andConnect = false) => {
    const res = await saveObsReplaySettings({
      url: obsUrl.trim() || 'ws://127.0.0.1:4455',
      ...(obsPassword.trim() ? { password: obsPassword.trim() } : {}),
      autoConnect,
      replaySceneName: replaySceneName.trim(),
      liveSceneName: liveSceneName.trim(),
      replayMediaSourceName: replayMediaSourceName.trim(),
      autoSwitchToReplayScene,
      autoReturnToLiveSceneSec: Number(autoReturnToLiveSceneSec) || 0,
    });
    if (!res.ok) {
      showFeedback('err', res.error || (isZh ? '保存 OBS 设置失败' : 'Failed to save OBS settings'));
      return;
    }
    setObsPassword('');
    if (andConnect) {
      const conn = await connectObsReplayServer();
      if (conn.ok) {
        showFeedback(
          'ok',
          isZh
            ? `已连接 OBS Studio ${conn.status?.obsVersion ?? ''}`
            : `Connected to OBS Studio ${conn.status?.obsVersion ?? ''}`,
        );
      } else {
        showFeedback('err', conn.error || (isZh ? '连接 OBS 失败' : 'Failed to connect to OBS'));
      }
    } else {
      showFeedback('ok', isZh ? 'OBS 回放设置已保存' : 'OBS Replay settings saved');
    }
  };

  const handleClearObsPassword = async () => {
    const res = await saveObsReplaySettings({ clearPassword: true });
    if (res.ok) {
      setObsPassword('');
      showFeedback('ok', isZh ? '已清除 OBS WebSocket 密码' : 'Cleared OBS WebSocket password');
    } else {
      showFeedback('err', res.error || 'Failed to clear password');
    }
  };

  const obsConnected = Boolean(obsReplayStatus?.connected && obsReplayStatus?.identified);
  const obsBufferActive = Boolean(obsReplayStatus?.replayBufferActive);
  const obsRecordActive = Boolean(obsReplayStatus?.recordActive);
  const obsStreamActive = Boolean(obsReplayStatus?.streamActive);
  const obsRecordTimecode = obsReplayStatus?.recordTimecode?.split('.')[0] ?? null;
  const obsStreamTimecode = obsReplayStatus?.streamTimecode?.split('.')[0] ?? null;
  const activeMark = obsReplayStatus?.activeHighlightMark ?? null;
  const recentClips = obsReplayStatus?.recentClips ?? [];

  const sceneOptions = useMemo(() => {
    const set = new Set<string>(obsReplayStatus?.availableScenes ?? []);
    if (replaySceneName) set.add(replaySceneName);
    if (liveSceneName) set.add(liveSceneName);
    return Array.from(set);
  }, [liveSceneName, obsReplayStatus?.availableScenes, replaySceneName]);

  const mediaSourceOptions = useMemo(() => {
    const set = new Set<string>(obsReplayStatus?.availableMediaSources ?? []);
    if (replayMediaSourceName) set.add(replayMediaSourceName);
    return Array.from(set);
  }, [obsReplayStatus?.availableMediaSources, replayMediaSourceName]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* LEFT CARD: Mobile OB Copilot LAN Launcher (5 cols) */}
      <section
        data-testid="smart-observer-copilot-card"
        className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between gap-4"
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">
                  {isZh ? '手机副驾提示器 (Mobile Copilot)' : 'Mobile OB Copilot'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isZh
                    ? '同一 Wi-Fi 下手机扫码打开：超大“按 [7]”提示、一键切镜与回放控制。'
                    : 'Scan on your phone over local Wi-Fi for oversized "Press [7]" prompts, 1-tap POV switch, and replay buttons.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadLanUrls()}
              disabled={loadingLan}
              title={isZh ? '刷新局域网地址' : 'Refresh LAN addresses'}
              className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-500 cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingLan ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* QR Code + LAN Selector */}
          <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
            <div className="w-36 h-36 rounded-xl border border-slate-200 bg-white p-2 flex items-center justify-center shrink-0">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={isZh ? '手机副驾二维码' : 'Mobile OB Copilot QR Code'}
                  className="w-full h-full object-contain"
                />
              ) : (
                <QrCode className="w-10 h-10 text-slate-300" />
              )}
            </div>

            <div className="flex-1 min-w-0 w-full space-y-2.5">
              {lanEndpoints.length > 1 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {isZh ? '局域网网卡地址' : 'LAN Network Adapter'}
                  </label>
                  <select
                    value={selectedCopilotUrl}
                    onChange={(e) => setSelectedCopilotUrl(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono text-slate-800"
                  >
                    {lanEndpoints.map((ep) => (
                      <option key={ep.address} value={ep.copilotUrl}>
                        {ep.label} ({ep.address})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 mb-1">
                  <Wifi className="w-3 h-3 text-emerald-600" />
                  <span>{isZh ? '手机访问地址' : 'Phone LAN URL'}</span>
                </div>
                <div className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 break-all select-all">
                  {selectedCopilotUrl}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  data-testid="copy-copilot-url-btn"
                  onClick={() => void handleCopyCopilotUrl()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {copiedUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{isZh ? '已复制' : 'Copied'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{isZh ? '复制链接' : 'Copy URL'}</span>
                    </>
                  )}
                </button>

                <a
                  href="/copilot"
                  data-testid="open-copilot-preview-btn"
                  onClick={(e) => {
                    if (onNavigate) {
                      e.preventDefault();
                      onNavigate('/copilot');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{isZh ? '打开副驾界面' : 'Open Copilot'}</span>
                </a>
              </div>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100 leading-relaxed">
          {isZh
            ? '手机副驾仅负责展示实时建议、手动切镜与回放按键，不会与电脑端自动切镜发生冲突。'
            : 'Mobile Copilot stays in sync with this control room and never conflicts with desktop Auto-Switch leadership.'}
        </p>
      </section>

      {/* RIGHT CARD: OBS Studio WebSocket v5 Instant Replay Buffer (7 cols) */}
      <section
        data-testid="smart-observer-obs-replay-card"
        className="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-[#0F172A]">
                  {isZh ? 'OBS 一键精彩回放 (Replay Buffer)' : 'OBS Instant Replay Buffer'}
                </h3>
                <span className="text-xs font-medium text-slate-500">
                  ·{' '}
                  {obsConnected
                    ? obsBufferActive
                      ? isZh
                        ? `OBS ${obsReplayStatus?.obsVersion ?? ''} 已连接 · 回放缓冲运行中`
                        : `OBS ${obsReplayStatus?.obsVersion ?? ''} Connected · Buffer Active`
                      : isZh
                      ? `OBS ${obsReplayStatus?.obsVersion ?? ''} 已连接 · 缓冲未启动`
                      : `OBS ${obsReplayStatus?.obsVersion ?? ''} Connected · Buffer Stopped`
                    : isZh
                    ? '未连接 OBS WebSocket'
                    : 'OBS WebSocket Disconnected'}
                  {obsConnected && obsRecordActive ? ' · REC' : ''}
                  {obsConnected && obsStreamActive ? ' · LIVE' : ''}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {isZh
                  ? `交火前按 ${formatHotkeyDisplay(hotkeys.obsMarkHighlight)} 打点，打完按 ${formatHotkeyDisplay(hotkeys.obsSaveReplay)} 存片，${formatHotkeyDisplay(hotkeys.obsPlayLastReplay)} 立即回放。`
                  : `Press ${formatHotkeyDisplay(hotkeys.obsMarkHighlight)} to mark start, ${formatHotkeyDisplay(hotkeys.obsSaveReplay)} to save clip, and ${formatHotkeyDisplay(hotkeys.obsPlayLastReplay)} to play replay.`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {obsConnected ? (
              <>
                <button
                  type="button"
                  data-testid="obs-replay-toggle-buffer-btn"
                  disabled={obsReplayBusy}
                  onClick={async () => {
                    const res = await toggleObsReplayBuffer(!obsBufferActive);
                    if (res.ok) {
                      showFeedback(
                        'ok',
                        !obsBufferActive
                          ? isZh
                            ? 'OBS 回放缓冲已启动'
                            : 'OBS Replay Buffer started'
                          : isZh
                          ? 'OBS 回放缓冲已停止'
                          : 'OBS Replay Buffer stopped',
                      );
                    } else {
                      showFeedback('err', res.error || 'Failed to toggle Replay Buffer');
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    obsBufferActive
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                  }`}
                >
                  {obsBufferActive ? (
                    <>
                      <Square className="w-3 h-3" />
                      <span>{isZh ? '停止缓冲' : 'Stop Buffer'}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" />
                      <span>{isZh ? '启动缓冲' : 'Start Buffer'}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  data-testid="obs-replay-disconnect-btn"
                  disabled={obsReplayBusy}
                  onClick={async () => {
                    await disconnectObsReplayServer();
                    showFeedback('ok', isZh ? '已断开 OBS WebSocket' : 'Disconnected from OBS');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>{isZh ? '断开' : 'Disconnect'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                data-testid="obs-replay-connect-btn"
                disabled={obsReplayBusy}
                onClick={() => void handleSaveObsConfig(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{isZh ? '连接 OBS' : 'Connect OBS'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Feedback / OBS Error Banner */}
        {(feedback || obsReplayStatus?.lastError) && (
          <div
            role="status"
            data-testid="obs-replay-feedback"
            className={`rounded-lg border px-3 py-2 text-xs font-medium flex items-start justify-between gap-2 ${
              feedback?.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="min-w-0 leading-relaxed">
              <span>{feedback?.text ?? obsReplayStatus?.lastError}</span>
            </div>
            <button
              type="button"
              aria-label={isZh ? '关闭提示' : 'Dismiss message'}
              onClick={() => {
                setFeedback(null);
                if (feedbackTimerRef.current !== null) {
                  window.clearTimeout(feedbackTimerRef.current);
                  feedbackTimerRef.current = null;
                }
                if (obsReplayStatus?.lastError) {
                  void clearObsError();
                }
              }}
              className="shrink-0 p-0.5 rounded hover:bg-black/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Primary OBS Companion Controls: Record & Stream Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="obs-companion-record-btn"
            disabled={obsReplayBusy || !obsConnected}
            onClick={async () => {
              const target = !obsRecordActive;
              const res = await toggleObsRecord(target);
              if (res.ok) {
                showFeedback(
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
                showFeedback('err', res.error || (target ? 'Failed to start recording' : 'Failed to stop recording'));
              }
            }}
            className={`px-3.5 py-2.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-45 ${
              obsRecordActive
                ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
                : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
            }`}
          >
            {obsRecordActive ? (
              <>
                <span className="h-2 w-2 rounded-full bg-white animate-pulse shrink-0" />
                <Square className="w-3.5 h-3.5 shrink-0 fill-current" />
                <span>
                  {isZh ? '停止录制' : 'Stop Record'}
                  {obsRecordTimecode ? ` · ${obsRecordTimecode}` : ''}
                </span>
              </>
            ) : (
              <>
                <Disc className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                <span>{isZh ? '开始录制' : 'Start Record'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="obs-companion-stream-btn"
            disabled={obsReplayBusy || !obsConnected}
            onClick={async () => {
              const target = !obsStreamActive;
              const res = await toggleObsStream(target);
              if (res.ok) {
                showFeedback(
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
                showFeedback('err', res.error || (target ? 'Failed to start stream' : 'Failed to stop stream'));
              }
            }}
            className={`px-3.5 py-2.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-45 ${
              obsStreamActive
                ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
                : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
            }`}
          >
            {obsStreamActive ? (
              <>
                <span className="h-2 w-2 rounded-full bg-white animate-pulse shrink-0" />
                <Square className="w-3.5 h-3.5 shrink-0 fill-current" />
                <span>
                  {isZh ? '停止推流' : 'Stop Stream'}
                  {obsStreamTimecode ? ` · ${obsStreamTimecode}` : ''}
                </span>
              </>
            ) : (
              <>
                <Radio className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                <span>{isZh ? '开始推流' : 'Start Stream'}</span>
              </>
            )}
          </button>
        </div>

        {/* Primary Replay Workflow Actions: Mark -> Save -> Play / Return Live */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            data-testid="obs-replay-mark-btn"
            disabled={obsReplayBusy}
            onClick={async () => {
              const res = await markObsHighlight();
              if (res.ok) {
                showFeedback('ok', isZh ? '已打点高光起点' : 'Highlight start marked');
              } else {
                showFeedback('err', res.error || 'Failed to mark highlight');
              }
            }}
            className={`px-3 py-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeMark
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {activeMark
                ? `${isZh ? '已打点' : 'Marked'} ${Math.max(0, (nowMs - activeMark.markedAtMs) / 1000).toFixed(1)}s`
                : isZh
                ? '打点高光'
                : 'Mark Start'}
            </span>
          </button>

          <button
            type="button"
            data-testid="obs-replay-save-btn"
            disabled={obsReplayBusy || !obsConnected}
            onClick={async () => {
              const res = await saveObsReplay();
              if (res.ok) {
                showFeedback(
                  'ok',
                  res.clip
                    ? isZh
                      ? `已保存回放：${res.clip.fileName}`
                      : `Saved clip: ${res.clip.fileName}`
                    : isZh
                    ? '已触发 OBS 保存回放缓冲'
                    : 'OBS Replay Buffer saved',
                );
              } else {
                showFeedback('err', res.error || 'Failed to save replay');
              }
            }}
            className="px-3 py-2.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isZh ? '保存回放' : 'Save Clip'}</span>
          </button>

          <button
            type="button"
            data-testid="obs-replay-play-btn"
            disabled={obsReplayBusy || !obsConnected || recentClips.length === 0}
            onClick={async () => {
              const res = await playObsReplay();
              if (res.ok) {
                showFeedback('ok', isZh ? '正在 OBS 中播放最新回放' : 'Playing last replay in OBS');
              } else {
                showFeedback('err', res.error || 'Failed to play replay');
              }
            }}
            className="px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isZh ? '播放回放' : 'Play Replay'}</span>
          </button>

          <button
            type="button"
            data-testid="obs-replay-return-live-btn"
            disabled={obsReplayBusy || !obsConnected}
            onClick={async () => {
              const res = await returnObsToLive();
              if (res.ok) {
                showFeedback('ok', isZh ? '已切回比赛主画面' : 'Returned to Live Scene');
              } else {
                showFeedback('err', res.error || 'Unable to return to Live Scene');
              }
            }}
            className={`px-3 py-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              obsReplayStatus?.isShowingReplayScene
                ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-45'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isZh ? '切回主画面' : 'Return Live'}</span>
          </button>
        </div>

        {activeMark && (
          <div className="flex items-center justify-between gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
            <span>
              {isZh ? '高光标记中：' : 'Active highlight mark: '}
              {activeMark.focusedPlayerName || 'CS2'}
              {activeMark.roundNumber ? ` · R${activeMark.roundNumber}` : ''}
            </span>
            <button
              type="button"
              onClick={() => void clearObsHighlight()}
              className="font-semibold underline cursor-pointer"
            >
              {isZh ? '清除标记' : 'Clear'}
            </button>
          </div>
        )}

        {/* OBS Connection & Scene Routing Settings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {isZh ? 'OBS WebSocket 地址' : 'OBS WebSocket URL'}
            </label>
            <input
              type="text"
              data-testid="obs-replay-url-input"
              value={obsUrl}
              onChange={(e) => setObsUrl(e.target.value)}
              placeholder="ws://127.0.0.1:4455"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-semibold text-slate-500">
                {isZh ? 'OBS 密码（选填）' : 'OBS Password (optional)'}
              </label>
              {obsReplayStatus?.passwordConfigured && (
                <button
                  type="button"
                  onClick={() => void handleClearObsPassword()}
                  className="text-[10px] font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  {isZh ? '清除已存密码' : 'Clear saved'}
                </button>
              )}
            </div>
            <input
              type="password"
              data-testid="obs-replay-password-input"
              value={obsPassword}
              onChange={(e) => setObsPassword(e.target.value)}
              placeholder={
                obsReplayStatus?.passwordConfigured
                  ? isZh
                    ? '已保存（留空保持不变）'
                    : 'Saved (leave blank to keep)'
                  : isZh
                  ? 'OBS 工具 → WebSocket 设置'
                  : 'Tools → WebSocket Settings'
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {isZh ? '回放媒体源 (Media Source)' : 'Replay Media Source'}
            </label>
            {mediaSourceOptions.length > 0 ? (
              <select
                value={replayMediaSourceName}
                onChange={(e) => setReplayMediaSourceName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs text-[#0F172A]"
              >
                <option value="">{isZh ? '— 不自动更新媒体源 —' : '— None —'}</option>
                {mediaSourceOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={replayMediaSourceName}
                onChange={(e) => setReplayMediaSourceName(e.target.value)}
                placeholder="Replay Player"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0284C7]"
              />
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {isZh ? '回放场景 (Replay Scene)' : 'Replay Scene'}
            </label>
            {sceneOptions.length > 0 ? (
              <select
                value={replaySceneName}
                onChange={(e) => setReplaySceneName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs text-[#0F172A]"
              >
                <option value="">{isZh ? '— 不自动切换场景 —' : '— None —'}</option>
                {sceneOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={replaySceneName}
                onChange={(e) => setReplaySceneName(e.target.value)}
                placeholder="Instant Replay"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0284C7]"
              />
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {isZh ? '切回主场景 (Live Scene)' : 'Return Live Scene'}
            </label>
            {sceneOptions.length > 0 ? (
              <select
                value={liveSceneName}
                onChange={(e) => setLiveSceneName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs text-[#0F172A]"
              >
                <option value="">{isZh ? '自动返回上一个场景' : 'Auto (previous scene)'}</option>
                {sceneOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={liveSceneName}
                onChange={(e) => setLiveSceneName(e.target.value)}
                placeholder={isZh ? '留空则返回上一个场景' : 'Leave blank for previous scene'}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0284C7]"
              />
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {isZh ? '自动切回主画面 (秒, 0=手动)' : 'Auto-Return Live (sec, 0=manual)'}
            </label>
            <input
              type="number"
              min={0}
              max={120}
              value={autoReturnToLiveSceneSec}
              onChange={(e) => setAutoReturnToLiveSceneSec(Math.max(0, Math.min(120, Number(e.target.value) || 0)))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono tabular-nums text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#0284C7]"
            />
          </div>
        </div>

        {/* Toggles + Save Settings Button */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoConnect}
                onChange={(e) => setAutoConnect(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>{isZh ? '启动自动连接 OBS' : 'Auto-connect OBS'}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSwitchToReplayScene}
                onChange={(e) => setAutoSwitchToReplayScene(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>{isZh ? '存片后自动播放' : 'Auto-play after Save'}</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshObsReplay()}
              disabled={obsReplayBusy}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${obsReplayBusy ? 'animate-spin' : ''}`} />
              <span>{isZh ? '刷新场景' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              data-testid="obs-replay-save-settings-btn"
              disabled={obsReplayBusy}
              onClick={() => void handleSaveObsConfig(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isZh ? '保存设置' : 'Save Settings'}</span>
            </button>
          </div>
        </div>

        {/* Recent Saved Clips List */}
        {recentClips.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {isZh ? `已存回放片段 (${recentClips.length})` : `Saved Replay Clips (${recentClips.length})`}
            </div>
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/70">
              {recentClips.map((clip) => (
                <div
                  key={clip.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 truncate">{clip.fileName}</div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5 tabular-nums truncate">
                      <span>{new Date(clip.savedAtMs).toLocaleTimeString()}</span>
                      {clip.focusedPlayerName && (
                        <>
                          <span>·</span>
                          <span>{clip.focusedPlayerName}</span>
                        </>
                      )}
                      {clip.roundNumber && (
                        <>
                          <span>·</span>
                          <span>R{clip.roundNumber}</span>
                        </>
                      )}
                      {clip.highlightDurationSec && (
                        <>
                          <span>·</span>
                          <span>{clip.highlightDurationSec}s</span>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={obsReplayBusy || !obsConnected}
                    onClick={async () => {
                      const res = await playObsReplay(clip.id);
                      if (!res.ok) {
                        showFeedback('err', res.error || 'Failed to play clip');
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer shrink-0"
                  >
                    <Play className="w-3 h-3" />
                    <span>{isZh ? '播放' : 'Play'}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
