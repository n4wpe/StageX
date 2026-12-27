import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Crosshair,
  Eye,
  EyeOff,
  FastForward,
  Flame,
  Keyboard,
  Lock,
  Pause,
  Pin,
  PinOff,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
  Sliders,
  Sparkles,
  Swords,
  Terminal,
  Trash2,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useTranslation } from '../../context/LanguageContext';
import { useSmartObserver } from '../../context/SmartObserverContext';
import type { StageXRoute } from '../shared/TopSwitcherBar';
import { MAP_DISPLAY_NAMES } from '../../utils/defaultData';
import {
  SMART_OBSERVER_STYLE_PRESETS,
  getObserverSpecModes,
  type SmartObserverFocusBias,
  type SmartObserverMode,
  type SmartObserverTag,
} from '../../utils/smartObserverEngine';
import { clampHostTimescale, normalizeMapKey } from '../../utils/stagexLogic';
import {
  CS_CONSOLE_CATALOG_COUNTS,
  CS_CONSOLE_COMMAND_MAP,
  getCommandCompatBadgeLabel,
  getCommandCompatWarning,
  searchConsoleCommands,
  type CsCommandCompat,
} from '../../utils/csConsoleCommands';
import { ObsReplayAndCopilotPanel } from './ObsReplayAndCopilotPanel';

const TAG_BADGE_STYLES: Record<SmartObserverTag, string> = {
  DEFUSING: 'bg-sky-100 text-sky-800 border-sky-300',
  PLANTING: 'bg-amber-100 text-amber-800 border-amber-300',
  FIRING: 'bg-rose-600 text-white border-rose-700',
  'IN COMBAT': 'bg-red-100 text-red-800 border-red-300',
  'HOT HAND': 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-300',
  PEEKING: 'bg-indigo-100 text-indigo-800 border-indigo-300',
  FLANK: 'bg-violet-100 text-violet-800 border-violet-300',
  ENTRY: 'bg-orange-100 text-orange-900 border-orange-300',
  'UTIL LINEUP': 'bg-teal-50 text-teal-700 border-teal-200',
  'UTIL THROW': 'bg-cyan-100 text-cyan-800 border-cyan-300',
  'UTIL EXEC': 'bg-teal-100 text-teal-800 border-teal-300',
  CLUTCH: 'bg-rose-100 text-rose-800 border-rose-300',
  DUEL: 'bg-orange-100 text-orange-800 border-orange-300',
  'AIM LOCK': 'bg-red-50 text-red-700 border-red-200',
  MULTIKILL: 'bg-purple-100 text-purple-800 border-purple-300',
  HERO: 'bg-amber-200 text-amber-950 border-amber-400',
  AWP: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  BOMB: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  RETAKE: 'bg-cyan-100 text-cyan-800 border-cyan-300',
  TRADE: 'bg-amber-100 text-amber-900 border-amber-300',
  CROSSFIRE: 'bg-orange-100 text-orange-900 border-orange-400',
  MOMENTUM: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-400',
  'MAP CTRL': 'bg-sky-100 text-sky-900 border-sky-300',
  STACK: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  'LOW HP': 'bg-rose-50 text-rose-700 border-rose-200',
  RELOAD: 'bg-slate-200 text-slate-600 border-slate-300',
  SMOKED: 'bg-slate-200 text-slate-700 border-slate-300',
  SAVING: 'bg-slate-100 text-slate-500 border-slate-200',
  PINNED: 'bg-slate-900 text-white border-slate-900',
};

const DEMO_TIMESCALES = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 4, 8] as const;
const DEMO_TIMESCALE_MIN = 0.05;
const DEMO_TIMESCALE_MAX = 8;

export function SmartObserverPanel({
  onNavigate,
}: {
  onNavigate?: (next: StageXRoute) => void;
}) {
  const { t, ui } = useTranslation();
  const { live, matchConfig, players, normalizedHud, sharedPreferences } = useStageX();
  const spectatorSwitchingEnabled = sharedPreferences.spectatorSwitchingEnabled ?? false;
  const {
    config,
    updateConfig,
    applyPreset,
    resetConfig,
    togglePinPlayer,
    toggleExcludePlayer,
    clearExcludedPlayers,
    addCustomFreezetimePreset,
    removeCustomFreezetimePreset,
    decision,
    freezetimePresets,
    bridgeStatus,
    isCheckingBridge,
    refreshBridgeStatus,
    testNetconConnection,
    testRconConnection,
    commandLog,
    clearCommandLog,
    isCsgoLegacy,
    sendCommand,
    disableAutodirector,
    specPlayer,
    triggerFreezetimeCam,
    returnToPlayerPov,
    clearManualOverride,
    isSendingCommand,
  } = useSmartObserver();
  const specModes = getObserverSpecModes(isCsgoLegacy);

  const [customCmd, setCustomCmd] = useState('');
  const [cmdCompatFilter, setCmdCompatFilter] = useState<'ALL' | CsCommandCompat>('ALL');
  const [showCmdCatalog, setShowCmdCatalog] = useState(false);
  const [cmdFeedback, setCmdFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [watchFeedback, setWatchFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [deckFeedback, setDeckFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [bridgeActionFeedback, setBridgeActionFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [isTestingBridge, setIsTestingBridge] = useState(false);
  const cmdFeedbackTimerRef = useRef<number | null>(null);
  const watchFeedbackTimerRef = useRef<number | null>(null);
  const deckFeedbackTimerRef = useRef<number | null>(null);
  const bridgeActionTimerRef = useRef<number | null>(null);
  const [hotkeysEnabled, setHotkeysEnabled] = useState(true);
  const [xrayLocalState, setXrayLocalState] = useState(true);
  const [showAddCamForm, setShowAddCamForm] = useState(false);
  const [newCamLabel, setNewCamLabel] = useState('');
  const [newCamCoords, setNewCamCoords] = useState('');
  const [newCamError, setNewCamError] = useState<string | null>(null);
  const [customTimescale, setCustomTimescale] = useState('1');
  const [timescaleError, setTimescaleError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (cmdFeedbackTimerRef.current !== null) window.clearTimeout(cmdFeedbackTimerRef.current);
      if (watchFeedbackTimerRef.current !== null) window.clearTimeout(watchFeedbackTimerRef.current);
      if (deckFeedbackTimerRef.current !== null) window.clearTimeout(deckFeedbackTimerRef.current);
      if (bridgeActionTimerRef.current !== null) window.clearTimeout(bridgeActionTimerRef.current);
    };
  }, []);

  const showCmdFeedback = (kind: 'ok' | 'err', text: string) => {
    setCmdFeedback({ kind, text });
    if (cmdFeedbackTimerRef.current !== null) window.clearTimeout(cmdFeedbackTimerRef.current);
    cmdFeedbackTimerRef.current = window.setTimeout(() => {
      setCmdFeedback(null);
      cmdFeedbackTimerRef.current = null;
    }, 5500);
  };

  const showWatchFeedback = (kind: 'ok' | 'err', text: string) => {
    setWatchFeedback({ kind, text });
    if (watchFeedbackTimerRef.current !== null) window.clearTimeout(watchFeedbackTimerRef.current);
    watchFeedbackTimerRef.current = window.setTimeout(() => {
      setWatchFeedback(null);
      watchFeedbackTimerRef.current = null;
    }, 4500);
  };

  const showDeckFeedback = (kind: 'ok' | 'err', text: string) => {
    setDeckFeedback({ kind, text });
    if (deckFeedbackTimerRef.current !== null) window.clearTimeout(deckFeedbackTimerRef.current);
    deckFeedbackTimerRef.current = window.setTimeout(() => {
      setDeckFeedback(null);
      deckFeedbackTimerRef.current = null;
    }, 4500);
  };

  const showBridgeActionFeedback = (kind: 'ok' | 'err', text: string) => {
    setBridgeActionFeedback({ kind, text });
    if (bridgeActionTimerRef.current !== null) window.clearTimeout(bridgeActionTimerRef.current);
    bridgeActionTimerRef.current = window.setTimeout(() => {
      setBridgeActionFeedback(null);
      bridgeActionTimerRef.current = null;
    }, 6500);
  };

  const hudPlayerBySteamId = useMemo(() => {
    const map = new Map<string, { canonicalSlot: number; hotkeyLabel: string }>();
    for (const p of normalizedHud.players1To10) {
      map.set(p.steamId64, { canonicalSlot: p.canonicalSlot, hotkeyLabel: p.hotkeyLabel });
    }
    return map;
  }, [normalizedHud.players1To10]);

  const handleWatchPlayer = async (slot: number, label: string, steamId64?: string) => {
    setWatchFeedback(null);
    const hudMeta = steamId64 ? hudPlayerBySteamId.get(steamId64) : undefined;
    const displayKey = hudMeta?.hotkeyLabel ?? (slot === 10 ? '0' : String(slot));
    const res = await specPlayer(hudMeta?.canonicalSlot ?? slot, label, steamId64);
    if (res.ok) {
      showWatchFeedback('ok', `Switched POV to [${displayKey}] ${label}`);
    } else {
      showWatchFeedback('err', res.error || `Failed to switch POV to [${displayKey}] ${label}`);
    }
  };

  const runDeckAction = async (
    action: Promise<{ ok: boolean; error?: string; transport?: string }>,
    okLabel: string,
  ) => {
    setDeckFeedback(null);
    const res = await action;
    if (res.ok) {
      showDeckFeedback('ok', `${okLabel}${res.transport ? ` (${res.transport})` : ''}`);
    } else {
      showDeckFeedback('err', res.error || `${okLabel} failed — check NetCon connection.`);
    }
  };

  const handleTestNetconClick = async () => {
    if (isTestingBridge) return;
    setIsTestingBridge(true);
    setBridgeActionFeedback(null);
    try {
      const probe = await testNetconConnection();
      showBridgeActionFeedback(probe.connected ? 'ok' : 'err', probe.detail);
    } finally {
      setIsTestingBridge(false);
    }
  };

  const handleTestRconClick = async () => {
    if (isTestingBridge) return;
    setIsTestingBridge(true);
    setBridgeActionFeedback(null);
    try {
      const probe = await testRconConnection();
      showBridgeActionFeedback(probe.connected ? 'ok' : 'err', probe.detail);
    } finally {
      setIsTestingBridge(false);
    }
  };

  const handleTakeControlClick = async () => {
    setBridgeActionFeedback(null);
    const res = await disableAutodirector();
    if (res.ok) {
      showBridgeActionFeedback(
        'ok',
        `Observer camera control active${res.transport ? ` via ${res.transport}` : ''}.`,
      );
    } else {
      showBridgeActionFeedback(
        'err',
        res.error || 'Could not take observer control — verify NetCon connection.',
      );
    }
  };

  const playerAliasMap = React.useMemo(
    () => new Map(players.map((p) => [p.steamId64, p.alias])),
    [players],
  );

  const activeMapKey = normalizeMapKey(live.map.name || matchConfig.currentMapName || 'de_mirage');
  const activeMapLabel = MAP_DISPLAY_NAMES[activeMapKey] ?? activeMapKey.replace(/^de_/, '');
  const activeTimescale = clampHostTimescale(live.round.hostTimescale, 1);

  useEffect(() => {
    setCustomTimescale(String(activeTimescale));
  }, [activeTimescale]);

  const handleApplyDemoTimescale = (rawScale: number) => {
    setTimescaleError(null);
    if (!Number.isFinite(rawScale) || rawScale < DEMO_TIMESCALE_MIN || rawScale > DEMO_TIMESCALE_MAX) {
      setTimescaleError(`Enter a value between ${DEMO_TIMESCALE_MIN} and ${DEMO_TIMESCALE_MAX}.`);
      return;
    }
    const normalized = clampHostTimescale(rawScale, 1);
    setCustomTimescale(String(normalized));
    void runDeckAction(
      sendCommand(`demo_timescale ${normalized}`, 'manual', `Demo Speed ${normalized}x`),
      `Demo Speed ${normalized}x`,
    );
  };

  const handleCustomTimescaleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseFloat(customTimescale.trim());
    handleApplyDemoTimescale(parsed);
  };

  const handleModeChange = (mode: SmartObserverMode) => {
    updateConfig({ mode });
  };

  const handleFocusBiasChange = (focusBias: SmartObserverFocusBias) => {
    updateConfig({ focusBias });
  };

  const typedCommandName = useMemo(() => {
    const trimmed = customCmd.trim();
    if (!trimmed) return '';
    return (trimmed.split(/\s+/)[0] ?? '').toLowerCase();
  }, [customCmd]);

  const typedCommandEntry = useMemo(
    () => (typedCommandName ? CS_CONSOLE_COMMAND_MAP.get(typedCommandName) ?? null : null),
    [typedCommandName],
  );

  const typedCommandCompatWarning = useMemo(() => {
    if (!typedCommandName) return null;
    if (typedCommandEntry && !typedCommandEntry.allowedInNetcon) {
      return `"${typedCommandEntry.name}" is blocked in StageX NetCon for safety (${typedCommandEntry.category}).`;
    }
    return getCommandCompatWarning(
      typedCommandName,
      bridgeStatus?.targetGame ?? 'AUTO',
      bridgeStatus?.detectedGameSource ?? 'UNKNOWN',
    );
  }, [
    bridgeStatus?.detectedGameSource,
    bridgeStatus?.targetGame,
    typedCommandEntry,
    typedCommandName,
  ]);

  const commandSuggestions = useMemo(
    () => searchConsoleCommands(customCmd, cmdCompatFilter, { limit: 12 }),
    [cmdCompatFilter, customCmd],
  );

  const handleCustomCmdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customCmd.trim();
    if (!trimmed) return;
    setCmdFeedback(null);
    const res = await sendCommand(trimmed, 'manual', 'Manual Console Command');
    if (res.ok) {
      setCustomCmd('');
      setShowCmdCatalog(false);
      showCmdFeedback('ok', `Sent via ${res.transport ?? 'NetCon'}: ${trimmed}`);
    } else {
      showCmdFeedback(
        'err',
        res.error || 'Command failed — verify NetCon port (-netconport) and game connection.',
      );
    }
  };

  const handleAddCustomCam = (e: React.FormEvent) => {
    e.preventDefault();
    setNewCamError(null);
    const ok = addCustomFreezetimePreset(activeMapKey, newCamLabel, newCamCoords);
    if (!ok) {
      setNewCamError('Enter a label and either "x y z [pitch yaw]" or CS2 getpos ("setpos x y z;setang pitch yaw roll").');
      return;
    }
    setNewCamLabel('');
    setNewCamCoords('');
    setShowAddCamForm(false);
  };

  // Operator Keyboard Hotkeys while Smart Observer tab is active
  useEffect(() => {
    if (!hotkeysEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const resolveSlotFromKey = (): number | null => {
        if (e.key >= '1' && e.key <= '9') return Number(e.key);
        if (e.key === '0') return 10;
        const fMatch = /^F([1-9]|10)$/i.exec(e.key);
        if (fMatch) return Number(fMatch[1]);
        return null;
      };

      const requestedHudSlot = spectatorSwitchingEnabled ? resolveSlotFromKey() : null;
      if (requestedHudSlot !== null) {
        e.preventDefault();
        const hudMatch =
          normalizedHud.players1To10.find((p) => p.canonicalSlot === requestedHudSlot) ?? null;
        if (hudMatch) {
          const alias = playerAliasMap.get(hudMatch.steamId64) || hudMatch.alias || hudMatch.name;
          void handleWatchPlayer(hudMatch.canonicalSlot, alias, hudMatch.steamId64);
          return;
        }
        const candMatch = decision.candidates.find((c) => c.specSlot === requestedHudSlot);
        const alias = candMatch
          ? playerAliasMap.get(candMatch.steamId64) || candMatch.name
          : `Slot ${requestedHudSlot === 10 ? '0' : requestedHudSlot}`;
        void handleWatchPlayer(requestedHudSlot, alias, candMatch?.steamId64);
        return;
      }
      const lower = e.key.toLowerCase();
      if (spectatorSwitchingEnabled && lower === 'p' && decision.topCandidate) {
        e.preventDefault();
        const top = decision.topCandidate;
        void handleWatchPlayer(
          hudPlayerBySteamId.get(top.steamId64)?.canonicalSlot ?? top.specSlot,
          playerAliasMap.get(top.steamId64) || top.name,
          top.steamId64,
        );
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        updateConfig({ mode: config.mode === 'AUTO' ? 'SUGGEST' : 'AUTO' });
        return;
      }
      if (lower === 'x') {
        e.preventDefault();
        const nextXray = !xrayLocalState;
        setXrayLocalState(nextXray);
        void runDeckAction(
          sendCommand(
            `spec_show_xray ${nextXray ? 1 : 0}`,
            'hotkey',
            nextXray ? 'Hotkey X-Ray ON' : 'Hotkey X-Ray OFF',
          ),
          nextXray ? 'X-Ray ON' : 'X-Ray OFF',
        );
        return;
      }
      if (lower === 'r' && decision.manualOverrideRemainingSec > 0) {
        e.preventDefault();
        clearManualOverride();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    hotkeysEnabled,
    normalizedHud.players1To10,
    hudPlayerBySteamId,
    decision.candidates,
    decision.topCandidate,
    decision.manualOverrideRemainingSec,
    config.mode,
    xrayLocalState,
    playerAliasMap,
    specPlayer,
    spectatorSwitchingEnabled,
    updateConfig,
    sendCommand,
    clearManualOverride,
  ]);

  const topCandidate = decision.topCandidate;
  const maxScore = Math.max(100, topCandidate?.score ?? 100);
  const pinnedCandidate = config.pinnedSteamId64
    ? decision.candidates.find((c) => c.steamId64 === config.pinnedSteamId64) ?? null
    : null;

  return (
    <div data-testid="smart-observer-panel" className="space-y-4">
      {/* Top Mode, Style Presets & Live Telemetry Strip */}
      <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Crosshair className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
                  {t('smartObsTitle')}
                </h2>
                <span
                  data-testid="smart-observer-mode-badge"
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                    config.mode === 'AUTO'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : config.mode === 'SUGGEST'
                      ? 'bg-sky-50 text-sky-700 border-sky-300'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {config.mode === 'AUTO'
                    ? t('settingsModeAuto')
                    : config.mode === 'SUGGEST'
                    ? t('settingsModeSuggest')
                    : t('settingsModeOff')}
                </span>
                <span
                  data-testid="smart-observer-strategy-badge"
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                    decision.activeObserverStrategy === 'PRE_SCRIPTED'
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-300'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {decision.activeObserverStrategy === 'PRE_SCRIPTED'
                    ? 'Pre-Scripted Demo'
                    : 'Live Reactive'}
                </span>
                {decision.combatLockActive ? (
                  <span
                    data-testid="smart-observer-combat-lock-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold uppercase tracking-wider"
                  >
                    <Lock className="w-2.5 h-2.5" />
                    Combat Lock
                  </span>
                ) : decision.persistenceMode === 'CLUTCH_HOLD' ? (
                  <span
                    data-testid="smart-observer-persistence-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold uppercase tracking-wider"
                  >
                    <Lock className="w-2.5 h-2.5" />
                    Clutch Hold
                  </span>
                ) : decision.persistenceMode === 'STAR_MOMENTUM' ? (
                  <span
                    data-testid="smart-observer-persistence-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-fuchsia-100 text-fuchsia-800 border border-fuchsia-300 text-[10px] font-bold uppercase tracking-wider"
                  >
                    <Flame className="w-2.5 h-2.5" />
                    Momentum Lock
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {decision.statusLabel} · Active Map:{' '}
                <span className="font-semibold text-slate-700">{activeMapLabel}</span> · Phase:{' '}
                <span className="font-mono-tabular uppercase text-slate-700">
                  {live.round.phase}
                </span>
                {typeof decision.demoClockSec === 'number' && (
                  <>
                    {' '}
                    · Demo Clock:{' '}
                    <span className="font-mono-tabular text-slate-700">
                      {decision.demoClockSec.toFixed(1)}s
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* 3-Way Mode + Freezetime + Auto X-Ray + Hotkeys */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
              {(
                [
                  { id: 'OFF', label: t('settingsModeOff') },
                  { id: 'SUGGEST', label: t('settingsModeSuggest') },
                  { id: 'AUTO', label: t('settingsModeAuto') },
                ] as const
              ).map((item) => {
                const active = config.mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`smart-observer-mode-${item.id.toLowerCase()}`}
                    onClick={() => handleModeChange(item.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? item.id === 'AUTO'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : item.id === 'SUGGEST'
                          ? 'bg-[#0284C7] text-white shadow-sm'
                          : 'bg-[#0F172A] text-white shadow-sm'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="smart-observer-freezetime-toggle"
              onClick={() =>
                updateConfig({ cinematicFreezetime: !config.cinematicFreezetime })
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                config.cinematicFreezetime
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title="Automatically cut to cinematic freezetime camera angles and return to POV before live round start"
            >
              <Video className="w-3.5 h-3.5" />
              <span>{t('smartObsFreezetimeCam')}: {config.cinematicFreezetime ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              data-testid="smart-observer-pause-cam-toggle"
              onClick={() => updateConfig({ cinematicPause: !config.cinematicPause })}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                config.cinematicPause
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title="Automatically show and rotate cinematic map angles during tactical timeouts and match pauses"
            >
              <Video className="w-3.5 h-3.5" />
              <span>{t('smartObsPauseCam')}: {config.cinematicPause ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              data-testid="smart-observer-stack-cam-toggle"
              onClick={() => updateConfig({ cinematicStackCams: !Boolean(config.cinematicStackCams) })}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                Boolean(config.cinematicStackCams)
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title="Automatically cue brief callout overview cameras when 3+ Ts or CTs stack a map zone without active gunfire"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{t('smartObsStackCams')}: {Boolean(config.cinematicStackCams) ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              data-testid="smart-observer-auto-xray-toggle"
              onClick={() => updateConfig({ autoXray: !config.autoXray })}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                config.autoXray
                  ? 'bg-sky-50 border-sky-300 text-sky-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title="Auto-disable X-Ray during cinematic freezetime flyovers and re-enable X-Ray on live cut-back"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{t('smartObsAutoXray')}</span>
            </button>

            <button
              type="button"
              onClick={() => setHotkeysEnabled((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                hotkeysEnabled
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
              title="Keyboard Hotkeys: 1-0 / F1-F10 = Spec HUD Player 1–10 (6v6 Safe), P = Watch #1, Space = Toggle Auto/Suggest, X = Toggle X-Ray, R = Resume Auto"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>{t('smartObsHotkeys')}</span>
            </button>

            {decision.manualOverrideRemainingSec > 0 && config.mode === 'AUTO' && (
              <button
                type="button"
                onClick={clearManualOverride}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 text-xs font-semibold tabular-nums cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{t('smartObsResumeAuto', { sec: decision.manualOverrideRemainingSec })}</span>
              </button>
            )}
          </div>
        </div>

        {config.mode !== 'AUTO' && (
          <div className="rounded-lg border border-sky-200 bg-sky-50/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-sky-950">
            <span>
              {config.mode === 'SUGGEST'
                ? 'Smart Observer is in Suggest Mode (recommendations only — observer camera will not switch automatically until Auto-Switch is turned on).'
                : isCsgoLegacy
                ? 'Smart Observer is Off. Turn on Auto-Switch to spectate a player (disabling CS:GO Legacy auto-director) and automate camera cuts.'
                : 'Smart Observer is Off. Turn on Auto-Switch to disable CS2 spec_autodirector 0 and automate camera cuts.'}
            </span>
            <button
              type="button"
              data-testid="smart-observer-quick-enable-auto"
              onClick={() => handleModeChange('AUTO')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer shrink-0"
            >
              <Zap className="w-3 h-3" />
              <span>{t('smartObsEnableAuto')}</span>
            </button>
          </div>
        )}

        {/* Style Presets + Side Focus Bias + Hotkey Legend */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Style:
            </span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
              {SMART_OBSERVER_STYLE_PRESETS.map((preset) => {
                const active = config.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`smart-observer-preset-${preset.id.toLowerCase()}`}
                    title={preset.description}
                    onClick={() => applyPreset(preset.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
              {config.preset === 'CUSTOM' && (
                <span className="px-2 py-1 text-[11px] font-semibold text-[#0284C7]">Custom</span>
              )}
            </div>

            <span className="text-slate-200">|</span>

            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Focus:
            </span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
              {(
                [
                  { id: 'BOTH', label: 'Both Sides' },
                  { id: 'CT', label: 'CT Bias' },
                  { id: 'T', label: 'T Bias' },
                ] as const
              ).map((opt) => {
                const active = config.focusBias === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`smart-observer-bias-${opt.id.toLowerCase()}`}
                    onClick={() => handleFocusBiasChange(opt.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? opt.id === 'CT'
                          ? 'bg-[#0284C7] text-white'
                          : opt.id === 'T'
                          ? 'bg-[#D97706] text-white'
                          : 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {hotkeysEnabled && (
            <div className="hidden xl:flex items-center gap-1.5 text-[10px] font-mono text-slate-500">
              <kbd className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700">1–0</kbd>
              <span>POV</span>
              <kbd className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700 ml-1">P</kbd>
              <span>#1 Rec</span>
              <kbd className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700 ml-1">Space</kbd>
              <span>Auto</span>
              <kbd className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700 ml-1">X</kbd>
              <span>X-Ray</span>
            </div>
          )}
        </div>

        {/* Live Director Readiness Meter & Active Duel Radar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-slate-100">
          {/* Hold Timer & Score Margin Gauge */}
          <div className="lg:col-span-6 rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 flex items-center justify-between gap-4">
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-700">Auto-Cut Readiness</span>
                <span className="font-mono-tabular tabular-nums text-slate-500">
                  Hold {decision.holdElapsedSec.toFixed(1)}s / {decision.holdRequiredSec.toFixed(1)}s · Δ{' '}
                  {decision.scoreDeltaToTop >= 0 ? `+${decision.scoreDeltaToTop}` : decision.scoreDeltaToTop} / +{config.switchMargin} pts
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    decision.combatLockActive
                      ? 'bg-rose-500'
                      : decision.holdProgressPct >= 100 && decision.scoreDeltaToTop >= config.switchMargin
                      ? 'bg-emerald-500'
                      : 'bg-[#0284C7]'
                  }`}
                  style={{ width: `${decision.holdProgressPct}%` }}
                />
              </div>
            </div>

            {pinnedCandidate && (
              <button
                type="button"
                onClick={() => togglePinPlayer(pinnedCandidate.steamId64)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-semibold shrink-0 cursor-pointer"
                title="Click to unpin player"
              >
                <Pin className="w-3 h-3" />
                <span>{playerAliasMap.get(pinnedCandidate.steamId64) || pinnedCandidate.name}</span>
                <X className="w-3 h-3 opacity-70" />
              </button>
            )}
          </div>

          {/* Active Duel / Firefight Alert */}
          <div
            data-testid="smart-observer-duel-alert"
            className={`lg:col-span-6 rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
              decision.activeDuelAlert?.isFirefight
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : decision.activeDuelAlert
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-slate-50/80 border-slate-200 text-slate-500'
            }`}
          >
            {decision.activeDuelAlert ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  {decision.activeDuelAlert.isFirefight ? (
                    <Flame className="w-4 h-4 text-rose-600 shrink-0 animate-pulse" />
                  ) : (
                    <Swords className="w-4 h-4 text-amber-600 shrink-0" />
                  )}
                  <span className="font-bold uppercase tracking-wide text-[10px] shrink-0">
                    {decision.activeDuelAlert.isFirefight ? 'Active Firefight' : 'Imminent Duel'}
                  </span>
                  <span className="font-semibold truncate">
                    {decision.activeDuelAlert.playerA} vs {decision.activeDuelAlert.playerB}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 font-mono-tabular tabular-nums text-[11px]">
                  <span>{decision.activeDuelAlert.distUnits}u</span>
                  {decision.activeDuelAlert.isSmoked && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-bold uppercase">
                      Smoked
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2 text-[11px]">
                <ShieldAlert className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{t('smartObsNoImmediateDuel')}</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Column: Live Suggestion & Ranked Priority Queue with Explainable Breakdowns */}
        <section className="xl:col-span-7 bg-white shadow-sm border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#0284C7]" />
                {t('subDirectorObserver')}
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {t('smartObsDesc')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {config.excludedSteamIds.length > 0 && (
                <button
                  type="button"
                  onClick={clearExcludedPlayers}
                  className="text-[11px] font-medium text-rose-600 hover:text-rose-700 cursor-pointer"
                >
                  Unmute All ({config.excludedSteamIds.length})
                </button>
              )}
              <span className="text-xs font-mono-tabular text-slate-500 tabular-nums">
                {decision.candidates.length} Alive
              </span>
            </div>
          </div>

          {watchFeedback && (
            <div
              data-testid="smart-observer-watch-feedback"
              className={`rounded-lg border px-3 py-2 text-xs font-medium flex items-center justify-between gap-2 ${
                watchFeedback.kind === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              <span>{watchFeedback.text}</span>
              <button
                type="button"
                onClick={() => setWatchFeedback(null)}
                className="text-[10px] font-semibold uppercase opacity-70 hover:opacity-100 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Highlighted #1 Recommendation Card */}
          {topCandidate ? (
            <div
              data-testid="smart-observer-top-recommendation"
              className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                topCandidate.teamSide === 'CT'
                  ? 'bg-sky-50/70 border-sky-200'
                  : 'bg-amber-50/70 border-amber-200'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-lg font-mono-tabular text-base font-bold flex items-center justify-center shrink-0 tabular-nums text-white ${
                    topCandidate.teamSide === 'CT' ? 'bg-[#0284C7]' : 'bg-[#D97706]'
                  }`}
                >
                  {topCandidate.specSlot}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-900 text-white">
                      #1 Recommended
                    </span>
                    <span className="text-sm font-bold text-[#0F172A] truncate">
                      {playerAliasMap.get(topCandidate.steamId64) || topCandidate.name}
                    </span>
                    {topCandidate.isCurrentlyObserved && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                        ON AIR
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-600 font-mono-tabular tabular-nums">
                    <span>Score {topCandidate.score}</span>
                    <span>·</span>
                    <span>{topCandidate.hp} HP</span>
                    {topCandidate.activeWeapon && (
                      <>
                        <span>·</span>
                        <span className="uppercase">{topCandidate.activeWeapon}</span>
                      </>
                    )}
                    {topCandidate.nearestEnemyDist !== null && (
                      <>
                        <span>·</span>
                        <span>Nearest {topCandidate.nearestEnemyDist}u</span>
                      </>
                    )}
                    {topCandidate.closingSpeedUps !== null && topCandidate.closingSpeedUps >= 70 && (
                      <>
                        <span>·</span>
                        <span className="text-indigo-700 font-semibold">
                          Closing +{topCandidate.closingSpeedUps} u/s
                        </span>
                      </>
                    )}
                  </div>
                  {topCandidate.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 mt-1.5">
                      {topCandidate.tags.map((tag) => (
                        <span
                          key={tag}
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wide ${TAG_BADGE_STYLES[tag]}`}
                        >
                          {ui.smartObserverTags[tag] ?? tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {spectatorSwitchingEnabled && (
                <button
                  type="button"
                  data-testid="smart-observer-watch-top-btn"
                  onClick={() =>
                    void handleWatchPlayer(
                      hudPlayerBySteamId.get(topCandidate.steamId64)?.canonicalSlot ?? topCandidate.specSlot,
                      playerAliasMap.get(topCandidate.steamId64) || topCandidate.name,
                      topCandidate.steamId64,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {isCsgoLegacy
                      ? `spec_player ${topCandidate.specSlot}`
                      : `Watch [${hudPlayerBySteamId.get(topCandidate.steamId64)?.hotkeyLabel ?? (topCandidate.specSlot === 10 ? '0' : topCandidate.specSlot)}]`}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
              No alive players in the live GSI feed yet. Start a CS2 match or demo (or use Live Match
              Simulator) to see live priority rankings.
            </div>
          )}

          {/* Ranked Player Rows with Transparent Score Breakdown + Pin/Mute */}
          {decision.candidates.length > 0 && (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {decision.candidates.map((cand, index) => {
                const alias = playerAliasMap.get(cand.steamId64) || cand.name;
                const hudSlotInfo = hudPlayerBySteamId.get(cand.steamId64);
                const displaySlotKey =
                  hudSlotInfo?.hotkeyLabel ?? (cand.specSlot === 10 ? '0' : String(cand.specSlot));
                const watchSlotNum = hudSlotInfo?.canonicalSlot ?? cand.specSlot;
                const scorePct = Math.min(100, Math.round((cand.score / maxScore) * 100));
                const sideColor =
                  cand.teamSide === 'CT'
                    ? 'bg-sky-50 text-sky-700 border-sky-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200';

                return (
                  <div
                    key={cand.steamId64}
                    data-testid={`smart-observer-row-${cand.specSlot}`}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                      cand.isExcluded
                        ? 'bg-slate-50/70 opacity-55'
                        : cand.isCurrentlyObserved
                        ? 'bg-emerald-50/50'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span className="w-5 pt-1 text-[11px] font-mono-tabular font-bold text-slate-400 tabular-nums shrink-0">
                        #{index + 1}
                      </span>
                      {spectatorSwitchingEnabled ? (
                        <button
                          type="button"
                          onClick={() => void handleWatchPlayer(watchSlotNum, alias, cand.steamId64)}
                          title={
                            isCsgoLegacy
                              ? `Switch camera to ${alias} (spec_player ${cand.specSlot})`
                              : `Switch camera to [${displaySlotKey}] ${alias} via Steam AccountID (6v6 safe)`
                          }
                          className={`w-7 h-7 mt-0.5 rounded-md border font-mono-tabular text-xs font-bold tabular-nums flex items-center justify-center shrink-0 cursor-pointer hover:opacity-80 ${sideColor}`}
                        >
                          {displaySlotKey}
                        </button>
                      ) : (
                        <span
                          className={`w-7 h-7 mt-0.5 rounded-md border font-mono-tabular text-xs font-bold tabular-nums flex items-center justify-center shrink-0 ${sideColor}`}
                        >
                          {displaySlotKey}
                        </span>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-[#0F172A] truncate">{alias}</span>
                          {cand.isCurrentlyObserved && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-600 text-white text-[9px] font-bold uppercase">
                              POV
                            </span>
                          )}
                          {cand.tags.map((tag) => (
                            <span
                              key={tag}
                              className={`px-1.5 py-0.2 rounded border text-[9px] font-bold uppercase ${TAG_BADGE_STYLES[tag]}`}
                            >
                              {ui.smartObserverTags[tag] ?? tag}
                            </span>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <div className="h-1.5 w-20 rounded-full bg-slate-100 overflow-hidden shrink-0">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                cand.teamSide === 'CT' ? 'bg-[#0284C7]' : 'bg-[#D97706]'
                              }`}
                              style={{ width: `${scorePct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono-tabular text-slate-500 tabular-nums">
                            {cand.score} pts · {cand.hp} HP
                            {cand.activeWeapon ? ` · ${cand.activeWeapon.toUpperCase()}` : ''}
                            {cand.aimDot !== null ? ` · aim ${cand.aimDot}` : ''}
                          </span>
                        </div>

                        {/* Explainable Score Breakdown Chips */}
                        {cand.scoreBreakdown.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            {cand.scoreBreakdown.slice(0, 4).map((item, idx) => (
                              <span
                                key={`${item.label}-${idx}`}
                                className={`px-1.5 py-0.2 rounded text-[9px] font-mono-tabular tabular-nums ${
                                  item.delta > 0
                                    ? 'bg-slate-100 text-slate-600'
                                    : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {item.delta > 0 ? `+${item.delta}` : item.delta} {item.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Row Controls: Pin / Mute / Watch */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        data-testid={`smart-observer-pin-${cand.specSlot}`}
                        onClick={() => togglePinPlayer(cand.steamId64)}
                        title={
                          cand.isPinned
                            ? 'Unpin player POV'
                            : 'Pin Smart Observer to this player while alive'
                        }
                        className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                          cand.isPinned
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-500 hover:text-[#0F172A] hover:bg-slate-100'
                        }`}
                      >
                        {cand.isPinned ? (
                          <PinOff className="w-3.5 h-3.5" />
                        ) : (
                          <Pin className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        data-testid={`smart-observer-mute-${cand.specSlot}`}
                        onClick={() => toggleExcludePlayer(cand.steamId64)}
                        title={
                          cand.isExcluded
                            ? 'Re-enable this player for Auto-Switch'
                            : 'Skip / ignore this player in Auto-Switch (e.g. saving)'
                        }
                        className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                          cand.isExcluded
                            ? 'bg-rose-50 border-rose-300 text-rose-700'
                            : 'border-slate-200 bg-white text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                        }`}
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                      </button>

                      {spectatorSwitchingEnabled && (
                        <button
                          type="button"
                          onClick={() => void handleWatchPlayer(watchSlotNum, alias, cand.steamId64)}
                          className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          Watch
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Camera/Demo Controls + Custom Freezetime + Intelligence Tuning */}
        <div className="xl:col-span-5 space-y-4">
          {/* Camera & Replay Deck */}
          <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#D97706]" />
                Camera &amp; Replay Deck
              </h3>
            </div>

            {deckFeedback && (
              <div
                role="status"
                data-testid="smart-observer-deck-feedback"
                className={`px-3 py-1.5 rounded-lg border text-[11px] font-medium ${
                  deckFeedback.kind === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {deckFeedback.text}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Spectator Mode &amp; Broadcast Polish
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void runDeckAction(
                      sendCommand(
                        `spec_mode ${specModes.firstPerson}`,
                        'manual',
                        'First Person POV',
                      ),
                      '1st Person POV',
                    )
                  }
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#0F172A] cursor-pointer"
                >
                  1st Person
                  <span className="block text-[10px] font-mono text-slate-500">
                    spec_mode {specModes.firstPerson}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runDeckAction(
                      sendCommand(
                        `spec_mode ${specModes.thirdPerson}`,
                        'manual',
                        'Third Person POV',
                      ),
                      '3rd Person POV',
                    )
                  }
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#0F172A] cursor-pointer"
                >
                  3rd Person
                  <span className="block text-[10px] font-mono text-slate-500">
                    spec_mode {specModes.thirdPerson}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runDeckAction(
                      sendCommand(
                        `spec_mode ${specModes.freeRoam}`,
                        'manual',
                        'Free Roam Camera',
                      ),
                      'Free Roam Camera',
                    )
                  }
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#0F172A] cursor-pointer"
                >
                  Free Roam
                  <span className="block text-[10px] font-mono text-slate-500">
                    spec_mode {specModes.freeRoam}
                  </span>
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setXrayLocalState(true);
                    void runDeckAction(
                      sendCommand('spec_show_xray 1', 'manual', 'Enable X-Ray'),
                      'X-Ray ON',
                    );
                  }}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  X-Ray ON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setXrayLocalState(false);
                    void runDeckAction(
                      sendCommand('spec_show_xray 0', 'manual', 'Disable X-Ray'),
                      'X-Ray OFF',
                    );
                  }}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  X-Ray OFF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runDeckAction(
                      sendCommand(
                        'cl_obs_interp_enable 1',
                        'manual',
                        'Enable Smooth Camera Interpolation',
                      ),
                      'Smooth Camera ON',
                    )
                  }
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  Smooth Cam
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runDeckAction(
                      sendCommand(
                        isCsgoLegacy
                          ? 'cl_draw_only_deathnotices 1'
                          : 'cl_draw_only_deathnotices 1; spec_autodirector 0',
                        'manual',
                        'Clean Broadcast Mode',
                      ),
                      'Clean Broadcast HUD Applied',
                    )
                  }
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  Clean HUD
                </button>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <FastForward className="w-3.5 h-3.5" />
                  Demo / Replay Timescale
                </div>
                <span
                  data-testid="smart-observer-active-timescale"
                  className={`px-2 py-0.5 rounded border font-mono-tabular text-[11px] font-bold tabular-nums ${
                    Math.abs(activeTimescale - 1) >= 0.004
                      ? 'bg-sky-50 border-sky-300 text-sky-800'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {activeTimescale}x
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {DEMO_TIMESCALES.map((scale) => {
                  const isActive = Math.abs(activeTimescale - scale) < 0.004;
                  return (
                    <button
                      key={scale}
                      type="button"
                      data-testid={`demo-timescale-preset-${scale}`}
                      aria-pressed={isActive}
                      onClick={() => handleApplyDemoTimescale(scale)}
                      className={`px-2.5 py-1.5 rounded-lg border font-mono-tabular text-xs font-bold tabular-nums cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#0F172A] border-[#0F172A] text-white shadow-sm'
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-[#0F172A]'
                      }`}
                    >
                      {scale}x
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleCustomTimescaleSubmit} className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden focus-within:border-[#0284C7] focus-within:ring-1 focus-within:ring-[#0284C7]">
                  <span className="px-2 py-1.5 bg-slate-50 border-r border-slate-200 font-mono text-[10px] text-slate-500">
                    demo_timescale
                  </span>
                  <input
                    type="number"
                    data-testid="demo-timescale-custom-input"
                    min={DEMO_TIMESCALE_MIN}
                    max={DEMO_TIMESCALE_MAX}
                    step="0.05"
                    value={customTimescale}
                    onChange={(e) => {
                      setCustomTimescale(e.target.value);
                      if (timescaleError) setTimescaleError(null);
                    }}
                    aria-label="Custom demo timescale value"
                    className="w-18 px-2 py-1.5 font-mono-tabular text-xs font-semibold text-[#0F172A] tabular-nums focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  data-testid="demo-timescale-custom-apply"
                  className="px-2.5 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold cursor-pointer"
                >
                  Apply
                </button>
                {Math.abs(activeTimescale - 1) >= 0.004 && (
                  <button
                    type="button"
                    data-testid="demo-timescale-reset"
                    onClick={() => handleApplyDemoTimescale(1)}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
                    title="Reset demo_timescale to 1x"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>1x</span>
                  </button>
                )}

                <div className="flex items-center gap-1 ml-auto">
                  <button
                    type="button"
                    data-testid="demo-pause-btn"
                    onClick={() =>
                      void runDeckAction(
                        sendCommand('demo_pause', 'manual', 'Pause Demo'),
                        'Demo Paused',
                      )
                    }
                    title="demo_pause"
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0F172A] cursor-pointer"
                  >
                    <Pause className="w-3 h-3" />
                    <span>Pause</span>
                  </button>
                  <button
                    type="button"
                    data-testid="demo-resume-btn"
                    onClick={() =>
                      void runDeckAction(
                        sendCommand('demo_resume', 'manual', 'Resume Demo'),
                        'Demo Resumed',
                      )
                    }
                    title="demo_resume"
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0F172A] cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>Play</span>
                  </button>
                  <button
                    type="button"
                    data-testid="demo-togglepause-btn"
                    onClick={() =>
                      void runDeckAction(
                        sendCommand('demo_togglepause', 'manual', 'Toggle Demo Pause'),
                        'Demo Pause Toggled',
                      )
                    }
                    title="demo_togglepause"
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <Pause className="w-3 h-3" />
                    <Play className="w-3 h-3" />
                  </button>
                </div>
              </form>

              {timescaleError && (
                <p className="text-[11px] font-medium text-rose-600">{timescaleError}</p>
              )}
            </div>

            {/* Cinematic Freezetime & Match Pause Presets + Custom Angle Creator */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Cinematic Freezetime &amp; Pause Angles · {activeMapLabel}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    data-testid="smart-observer-cut-to-pov-btn"
                    onClick={() =>
                      void runDeckAction(returnToPlayerPov(), 'Returned to First-Person POV')
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#0F172A] cursor-pointer"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span>{t('smartObsCutToPov')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="smart-observer-add-cam-toggle"
                    onClick={() => {
                      setShowAddCamForm((prev) => !prev);
                      setNewCamError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:text-[#0369A1] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{showAddCamForm ? t('btnClose') : t('btnAdd')}</span>
                  </button>
                </div>
              </div>

              {showAddCamForm && (
                <form
                  onSubmit={handleAddCustomCam}
                  className="rounded-lg border border-sky-200 bg-sky-50/50 p-3 space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Angle name (e.g. A Ramp Wide)"
                      value={newCamLabel}
                      onChange={(e) => setNewCamLabel(e.target.value)}
                      className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    />
                    <input
                      type="text"
                      placeholder="x y z pitch yaw OR setpos ...;setang ... (from getpos)"
                      value={newCamCoords}
                      onChange={(e) => setNewCamCoords(e.target.value)}
                      className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    />
                  </div>
                  {newCamError && <div className="text-[11px] text-rose-700">{newCamError}</div>}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="px-3 py-1 rounded-md bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold cursor-pointer"
                    >
                      {t('btnSave')} · {activeMapLabel}
                    </button>
                  </div>
                </form>
              )}

              {decision.cuedMapCam && (
                <div
                  data-testid="smart-observer-cued-stack-cam"
                  className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                    decision.cuedMapCam.teamSide === 'CT'
                      ? 'bg-sky-50/80 border-sky-200 text-sky-950'
                      : 'bg-amber-50/80 border-amber-200 text-amber-950'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider text-white shrink-0 ${
                        decision.cuedMapCam.teamSide === 'CT' ? 'bg-[#0284C7]' : 'bg-[#D97706]'
                      }`}
                    >
                      {decision.cuedMapCam.teamSide} Stack ({decision.cuedMapCam.stackCount})
                    </span>
                    <span className="font-bold truncate">{decision.cuedMapCam.preset.label}</span>
                    <span className="text-[11px] font-mono-tabular tabular-nums opacity-75 shrink-0">
                      {decision.cuedMapCam.framedCount} in frame
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="smart-observer-cue-stack-btn"
                    onClick={() =>
                      void runDeckAction(
                        triggerFreezetimeCam(decision.cuedMapCam!.preset),
                        `Cued Angle: ${decision.cuedMapCam!.preset.label}`,
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    <Camera className="w-3 h-3" />
                    <span>{t('smartObsCueAngle')}</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {freezetimePresets.map((preset) => {
                  const isActiveCam = decision.activeMapCamPresetId === preset.id;
                  const isCuedCam = decision.cuedMapCam?.preset.id === preset.id;
                  return (
                    <div
                      key={preset.id}
                      className={`relative group rounded-lg border transition-colors ${
                        isActiveCam
                          ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-400'
                          : isCuedCam
                          ? decision.cuedMapCam?.teamSide === 'CT'
                            ? 'border-sky-300 bg-sky-50/70 hover:bg-sky-50'
                            : 'border-amber-300 bg-amber-50/60 hover:bg-amber-50'
                          : 'border-slate-200 bg-slate-50 hover:bg-amber-50 hover:border-amber-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          void runDeckAction(
                            triggerFreezetimeCam(preset),
                            `Camera Angle: ${preset.label}`,
                          )
                        }
                        className="w-full px-2.5 py-2 text-left cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1 pr-4">
                          <span className="text-[11px] font-bold text-[#0F172A] truncate">
                            {preset.label}
                          </span>
                          {isActiveCam ? (
                            <span className="px-1 py-0.2 rounded bg-amber-600 text-white text-[8px] font-bold uppercase shrink-0">
                              LIVE
                            </span>
                          ) : isCuedCam && decision.cuedMapCam ? (
                            <span
                              className={`px-1 py-0.2 rounded text-white text-[8px] font-bold uppercase shrink-0 ${
                                decision.cuedMapCam.teamSide === 'CT'
                                  ? 'bg-[#0284C7]'
                                  : 'bg-[#D97706]'
                              }`}
                            >
                              {decision.cuedMapCam.stackCount}
                              {decision.cuedMapCam.teamSide}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate mt-0.5">
                          {preset.specGotoArgs}
                        </div>
                      </button>
                      {preset.isCustom && (
                        <button
                          type="button"
                          onClick={() => removeCustomFreezetimePreset(activeMapKey, preset.id)}
                          title="Delete custom camera angle"
                          className="absolute top-1 right-1 p-0.5 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Engine Tuning & Tactical Intelligence Controls */}
          <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                <Sliders className="w-4 h-4 text-slate-600" />
                Director Intelligence &amp; Hysteresis
              </h3>
              <button
                type="button"
                onClick={resetConfig}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#0F172A] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                {t('btnReset')}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-slate-600 flex justify-between">
                  <span>{t('smartObsMinHold')}</span>
                  <span className="font-mono-tabular font-bold text-[#0F172A]">
                    {config.minHoldSec.toFixed(1)}s
                  </span>
                </span>
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={0.2}
                  value={config.minHoldSec}
                  onChange={(e) => updateConfig({ minHoldSec: Number(e.target.value) })}
                  className="w-full accent-[#0284C7]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-medium text-slate-600 flex justify-between">
                  <span>{t('smartObsSwitchMargin')}</span>
                  <span className="font-mono-tabular font-bold text-[#0F172A]">
                    +{config.switchMargin} pts
                  </span>
                </span>
                <input
                  type="range"
                  min={5}
                  max={40}
                  step={1}
                  value={config.switchMargin}
                  onChange={(e) => updateConfig({ switchMargin: Number(e.target.value) })}
                  className="w-full accent-[#0284C7]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-medium text-slate-600 flex justify-between">
                  <span>{t('smartObsDeathLinger')}</span>
                  <span className="font-mono-tabular font-bold text-[#0F172A]">
                    {config.deathLingerMs === 0 ? 'Instant' : `${config.deathLingerMs}ms`}
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={2000}
                  step={50}
                  value={config.deathLingerMs}
                  onChange={(e) => updateConfig({ deathLingerMs: Number(e.target.value) })}
                  className="w-full accent-[#0284C7]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-medium text-slate-600 flex justify-between">
                  <span>{t('smartObsManualPause')}</span>
                  <span className="font-mono-tabular font-bold text-[#0F172A]">
                    {config.manualOverridePauseSec}s
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={15}
                  step={1}
                  value={config.manualOverridePauseSec}
                  onChange={(e) =>
                    updateConfig({ manualOverridePauseSec: Number(e.target.value) })
                  }
                  className="w-full accent-[#0284C7]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-medium text-slate-600 flex justify-between">
                  <span>{t('smartObsFreezetimeCycle')}</span>
                  <span className="font-mono-tabular font-bold text-[#0F172A]">
                    {(config.freezetimeCycleSec ?? 4) <= 0
                      ? 'Single'
                      : `${(config.freezetimeCycleSec ?? 4).toFixed(1)}s`}
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={8}
                  step={0.5}
                  value={config.freezetimeCycleSec ?? 4}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    updateConfig({ freezetimeCycleSec: val > 0 && val < 2.5 ? 2.5 : val });
                  }}
                  className="w-full accent-[#0284C7]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-medium text-slate-600 flex justify-between">
                  <span>{t('smartObsPauseRotation')}</span>
                  <span className="font-mono-tabular font-bold text-[#0F172A]">
                    {(config.pauseCamRotateSec ?? 8).toFixed(0)}s
                  </span>
                </span>
                <input
                  type="range"
                  min={4}
                  max={20}
                  step={1}
                  value={config.pauseCamRotateSec ?? 8}
                  onChange={(e) =>
                    updateConfig({ pauseCamRotateSec: Number(e.target.value) })
                  }
                  className="w-full accent-[#0284C7]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
              {(
                [
                  { key: 'enableCombatLock', label: 'Firefight Combat Lock' },
                  { key: 'enableSmokeOcclusion', label: 'Smoke Sightline Check' },
                  { key: 'enablePeekAnticipation', label: 'Closing Peek Anticipation' },
                  { key: 'enableKillerFollow', label: 'Killer / Trade Follow' },
                  { key: 'prioritizeBombActions', label: 'Bomb Plant / Defuse' },
                  { key: 'prioritizeClutches', label: '1vX Clutch Priority' },
                  { key: 'prioritizeAwps', label: 'AWP / Sniper Priority' },
                  { key: 'prioritizeMultiKills', label: 'Multi-Kill Streak Watch' },
                  { key: 'prioritizeUtilityThrows', label: 'Utility Lineups & Throws' },
                ] as const
              ).map(({ key, label }) => (
                <label
                  key={key}
                  className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={config[key]}
                    onChange={(e) => updateConfig({ [key]: e.target.checked })}
                    className="rounded border-slate-300 accent-[#0284C7]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Mobile OB Copilot (LAN QR) + OBS Studio Replay Buffer Instant Replay */}
      <ObsReplayAndCopilotPanel onNavigate={onNavigate} />

      {/* Bottom Section: Live Command Console & NetCon Bridge Status */}
      <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#0284C7]" />
              Live Zero-Keybind Observer Bridge
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {bridgeStatus?.transportMode === 'SERVER_RCON' ? (
                <>
                  Relays allowlisted spectator commands via{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-100 font-mono">
                    Source RCON ({bridgeStatus?.rconHost ?? '127.0.0.1'}:{bridgeStatus?.rconPort ?? 27015})
                  </code>{' '}
                  — works on stock VAC-enabled Windows CS2 with zero simulated keybinds.
                </>
              ) : (
                <>
                  Dispatches allowlisted spectator &amp; demo commands directly over{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-100 font-mono">
                    NetCon TCP (127.0.0.1:{bridgeStatus?.netconPort ?? 2121})
                  </code>{' '}
                  in the background — use{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-100 font-mono">
                    -tools -netconport {bridgeStatus?.netconPort ?? 2121}
                  </code>{' '}
                  for Windows CS2 demos/LAN, or switch to Server RCON in Settings.
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {bridgeStatus?.transportMode === 'SERVER_RCON' ? (
              <button
                type="button"
                data-testid="smart-observer-test-rcon-btn"
                disabled={isTestingBridge}
                onClick={() => void handleTestRconClick()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <Radio className={`w-3.5 h-3.5 text-[#0284C7] ${isTestingBridge ? 'animate-pulse' : ''}`} />
                <span>{isTestingBridge ? 'Testing...' : t('smartObsTestRcon')}</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="smart-observer-test-netcon-btn"
                disabled={isTestingBridge}
                onClick={() => void handleTestNetconClick()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <Radio className={`w-3.5 h-3.5 text-[#0284C7] ${isTestingBridge ? 'animate-pulse' : ''}`} />
                <span>{isTestingBridge ? 'Testing...' : t('smartObsTestNetcon')}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="smart-observer-takeover-btn"
              disabled={isSendingCommand}
              onClick={() => void handleTakeControlClick()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 text-[#0284C7]" />
              <span>{t('smartObsTakeControl')}</span>
            </button>
            <button
              type="button"
              onClick={() => void refreshBridgeStatus()}
              disabled={isCheckingBridge}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingBridge ? 'animate-spin' : ''}`} />
              <span>{t('btnRefresh')}</span>
            </button>
            <a
              href="/settings"
              data-testid="smart-observer-open-settings-btn"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('/settings');
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{t('smartObsConfigureBridge')}</span>
            </a>
          </div>
        </div>

        {bridgeActionFeedback && (
          <div
            role="status"
            data-testid="smart-observer-bridge-feedback"
            className={`px-3.5 py-2 rounded-lg border text-xs font-medium ${
              bridgeActionFeedback.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {bridgeActionFeedback.text}
          </div>
        )}

        {/* Compact Bridge Status Strip */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            {bridgeStatus?.transportMode === 'SERVER_RCON' ? (
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  bridgeStatus?.rconConnected ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                <Radio
                  className={`w-3.5 h-3.5 ${
                    bridgeStatus?.rconConnected ? 'text-emerald-600' : 'text-amber-500'
                  }`}
                />
                {bridgeStatus?.rconConnected
                  ? `Server RCON ${bridgeStatus.rconHost ?? '127.0.0.1'}:${bridgeStatus.rconPort ?? 27015} Ready`
                  : `Server RCON ${bridgeStatus?.rconHost ?? '127.0.0.1'}:${bridgeStatus.rconPort ?? 27015} — Click Test RCON or configure in Settings`}
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  bridgeStatus?.netconConnected ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                <Radio
                  className={`w-3.5 h-3.5 ${
                    bridgeStatus?.netconConnected ? 'text-emerald-600' : 'text-amber-500'
                  }`}
                />
                {bridgeStatus?.netconConnected
                  ? `NetCon ${bridgeStatus?.netconHost ?? '127.0.0.1'}:${bridgeStatus?.netconPort ?? 2121} Connected`
                  : `NetCon ${bridgeStatus?.netconHost ?? '127.0.0.1'}:${bridgeStatus?.netconPort ?? 2121} Disconnected — Windows CS2 needs -tools -netconport ${bridgeStatus?.netconPort ?? 2121} or Server RCON`}
              </span>
            )}
            {(bridgeStatus?.transportMode === 'SERVER_RCON'
              ? bridgeStatus?.rconLastRxText
              : bridgeStatus?.netconLastRxText) && (
              <>
                <span className="text-slate-300">|</span>
                <span className="font-mono text-[11px] text-slate-600 truncate max-w-[420px]">
                  RX:{' '}
                  {bridgeStatus?.transportMode === 'SERVER_RCON'
                    ? bridgeStatus?.rconLastRxText
                    : bridgeStatus?.netconLastRxText}
                </span>
              </>
            )}
          </div>
          <span className="text-[11px] font-mono text-slate-500 shrink-0">
            Transport: {bridgeStatus?.transportMode ?? 'NETCON'} · Dialect: {bridgeStatus?.targetGame ?? 'AUTO'} · GSI: {bridgeStatus?.detectedGameSource ?? 'UNKNOWN'}
          </span>
        </div>

        {/* Direct Console Input & Live Dispatch Log */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-slate-100">
          <form onSubmit={handleCustomCmdSubmit} className="lg:col-span-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="so-manual-cmd"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500"
              >
                Direct NetCon Command Console
              </label>
              <button
                type="button"
                data-testid="smart-observer-cmd-catalog-toggle"
                onClick={() => setShowCmdCatalog((prev) => !prev)}
                className="text-[10px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
              >
                {showCmdCatalog
                  ? 'Hide command list'
                  : `Browse ${CS_CONSOLE_CATALOG_COUNTS.allowed} commands`}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                id="so-manual-cmd"
                data-testid="smart-observer-cmd-input"
                type="text"
                placeholder={`playdemo D:\\demos\\match.dem  |  spec_player 3  |  spec_mode ${specModes.firstPerson}`}
                value={customCmd}
                onFocus={() => setShowCmdCatalog(true)}
                onChange={(e) => {
                  setCustomCmd(e.target.value);
                  if (!showCmdCatalog) setShowCmdCatalog(true);
                }}
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:bg-white"
              />
              <button
                type="submit"
                data-testid="smart-observer-cmd-send-btn"
                disabled={!customCmd.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSendingCommand ? 'Sending…' : 'Send'}</span>
              </button>
            </div>

            {typedCommandCompatWarning && (
              <div
                data-testid="smart-observer-cmd-compat-warning"
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                  typedCommandEntry && !typedCommandEntry.allowedInNetcon
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {typedCommandCompatWarning}
              </div>
            )}

            {showCmdCatalog && (
              <div
                data-testid="smart-observer-cmd-catalog"
                className="rounded-lg border border-slate-200 bg-slate-50/90 p-2 space-y-1.5"
              >
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ['ALL', `All (${CS_CONSOLE_CATALOG_COUNTS.allowed})`],
                      ['BOTH', `Both (${CS_CONSOLE_CATALOG_COUNTS.both})`],
                      ['CS2_ONLY', `CS2 (${CS_CONSOLE_CATALOG_COUNTS.cs2Only})`],
                      ['CSGO_ONLY', `CS:GO (${CS_CONSOLE_CATALOG_COUNTS.csgoOnly})`],
                    ] as const
                  ).map(([filterKey, label]) => (
                    <button
                      key={filterKey}
                      type="button"
                      onClick={() => setCmdCompatFilter(filterKey)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                        cmdCompatFilter === filterKey
                          ? 'bg-[#0F172A] text-white'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-200/70 rounded border border-slate-200 bg-white">
                  {commandSuggestions.length === 0 ? (
                    <div className="px-2.5 py-2 text-[11px] text-slate-500">
                      No matching allowed NetCon commands.
                    </div>
                  ) : (
                    commandSuggestions.map((entry) => (
                      <button
                        key={entry.name}
                        type="button"
                        onClick={() => {
                          setCustomCmd(entry.syntax ? `${entry.name} ` : entry.name);
                          setShowCmdCatalog(false);
                        }}
                        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-sky-50 cursor-pointer"
                        title={entry.note || `${entry.category} — ${entry.name}${entry.syntax ? ` ${entry.syntax}` : ''}`}
                      >
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] font-semibold text-slate-900">
                            {entry.name}
                          </span>
                          {entry.syntax && (
                            <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                              {entry.syntax}
                            </span>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                            entry.compat === 'CS2_ONLY'
                              ? 'bg-emerald-100 text-emerald-800'
                              : entry.compat === 'CSGO_ONLY'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {getCommandCompatBadgeLabel(entry.compat)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {cmdFeedback && (
              <div
                data-testid="smart-observer-cmd-feedback"
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                  cmdFeedback.kind === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-700'
                }`}
              >
                {cmdFeedback.text}
              </div>
            )}
            <p className="text-[10px] text-slate-500">
              Supports <code className="font-mono">playdemo</code> (Windows backslashes auto-normalized to{' '}
              <code className="font-mono">/</code>), <code className="font-mono">spec_*</code>,{' '}
              <code className="font-mono">demo_*</code>, <code className="font-mono">cl_*</code>,{' '}
              <code className="font-mono">viewmodel_*</code>, <code className="font-mono">snd_*</code>,{' '}
              <code className="font-mono">mirv_*</code>, and safe diagnostics.
            </p>
          </form>

          <div className="lg:col-span-7 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Recent Command Dispatch Log ({commandLog.length})
              </span>
              {commandLog.length > 0 && (
                <button
                  type="button"
                  onClick={clearCommandLog}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>

            <div
              data-testid="smart-observer-command-log"
              className="h-36 overflow-y-auto rounded-lg border border-slate-200 bg-[#0F172A] text-slate-100 p-2.5 font-mono text-[11px] space-y-1.5"
            >
              {commandLog.length === 0 ? (
                <div className="text-slate-400 text-[11px] py-2">
                  No commands dispatched yet. Click a player, press 1–0, or send a console command.
                </div>
              ) : (
                commandLog.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-800 pb-1 last:border-b-0"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-slate-500 tabular-nums shrink-0">
                        {new Date(entry.timestampMs).toLocaleTimeString()}
                      </span>
                      <span
                        className={`px-1 py-0.2 rounded text-[9px] font-bold uppercase shrink-0 ${
                          entry.ok
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {entry.ok ? entry.source : 'ERR'}
                      </span>
                      <span className="text-sky-300 truncate">{entry.cmd}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 truncate">
                      {entry.ok ? 'NetCon TCP' : entry.error}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
