import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { pickNonSecretSmartObserverPrefs } from '../utils/clientPreferences';
import { useStageX } from './StageXContext';
import {
  DEFAULT_SMART_OBSERVER_CONFIG,
  SMART_OBSERVER_STYLE_PRESETS,
  buildFirstPersonEyeLockCommand,
  buildFreeRoamGotoCommand,
  buildSafePlayerTargetCommand,
  buildSpecPlayerCommand,
  createInitialSmartObserverTracker,
  evaluateSmartObserverTick,
  getFreezetimePresetsForMap,
  getObserverSpecModes,
  isCsgoLegacyTarget,
  isValidObserverCandidate,
  normalizeFreeRoamSpecModeCommand,
  parseFreezetimeCameraCoords,
  resolveLivePlayerForDemoTarget,
  resolveSpecPlayerSlot,
  strengthenTakeoverCommand,
  type FreezetimeCamPreset,
  type SmartObserverConfig,
  type SmartObserverDecision,
  type SmartObserverPresetId,
  type SmartObserverTrackerState,
} from '../utils/smartObserverEngine';
import type {
  DemoAnalysisProgress,
  DemoTimelineCut,
  DirectorTimeline,
} from '../types/directorTimeline';
import { normalizeMapKey } from '../utils/stagexLogic';
import { sanitizeCoachSteamIds } from '../utils/defaultData';
import {
  fetchCommandBridgeStatus,
  postCs2ConsoleCommand,
  postCs2ConsoleCommandBatch,
  resolveCommandEndpointUrl,
  testNetconBridgeConnection,
  testRconBridgeConnection,
  updateCommandBridgeConfig,
  type CommandBridgeConfigPatch,
  type Cs2CommandBridgeStatus,
  type Cs2CommandDispatchResult,
  type NetconTestResponse,
  type RconTestResponse,
} from '../services/cs2CommandClient';
import {
  analyseDemoFromLocalPath as analyseDemoFromLocalPathApi,
  clearDirectorTimelineApi,
  fetchDirectorTimeline,
  pickNativeDemoFile,
  queueDirectorCamAngle,
  removeDirectorCamAngle,
  setRoundTimelineOverride,
  uploadDemoFileForAnalysis,
  uploadPreParsedJsonForAnalysis,
  type QueueCamAngleRequest,
} from '../services/directorTimelineClient';
import {
  clearObsReplayHighlightMark,
  connectObsReplay,
  disconnectObsReplay,
  fetchObsReplayStatus,
  markObsReplayHighlight,
  playObsReplayClip,
  refreshObsReplayState,
  returnObsToLiveScene,
  saveObsReplayClip,
  clearObsReplayError,
  setObsRecordActive,
  setObsReplayBufferActive,
  setObsStreamActive,
  updateObsReplayConfig,
  type ObsReplayActionResponse,
  type ObsReplayClipContext,
  type ObsReplayConfigPatch,
  type ObsReplayStatus,
} from '../services/obsReplayClient';

const STORAGE_KEY = 'stagex_smart_observer_config_v3';
const LEGACY_STORAGE_KEY_V2 = 'stagex_smart_observer_config_v2';
const LEGACY_STORAGE_KEY_V1 = 'stagex_smart_observer_config_v1';
const LEADER_STORAGE_KEY = 'stagex_smart_observer_leader_v1';
const CONFIG_SYNC_CHANNEL = 'stagex_smart_observer_sync_v1';
const LEADER_TTL_MS = 2600;
const MAX_LOCAL_COMMAND_LOG = 50;

function loadSmartObserverConfig(): SmartObserverConfig {
  if (typeof window === 'undefined') return DEFAULT_SMART_OBSERVER_CONFIG;
  try {
    const rawV3 = window.localStorage.getItem(STORAGE_KEY);
    const rawV2 = rawV3 ? null : window.localStorage.getItem(LEGACY_STORAGE_KEY_V2);
    const rawV1 = rawV3 || rawV2 ? null : window.localStorage.getItem(LEGACY_STORAGE_KEY_V1);
    const raw = rawV3 ?? rawV2 ?? rawV1;
    if (!raw) return DEFAULT_SMART_OBSERVER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SmartObserverConfig>;
    const isLegacyStorage = !rawV3;
    const isOldBalancedDefaults =
      isLegacyStorage &&
      (parsed.preset === undefined || parsed.preset === 'BALANCED') &&
      parsed.minHoldSec === 2.8 &&
      parsed.switchMargin === 18 &&
      parsed.manualOverridePauseSec === 6;

    return {
      ...DEFAULT_SMART_OBSERVER_CONFIG,
      ...parsed,
      ...(isOldBalancedDefaults
        ? {
            minHoldSec: DEFAULT_SMART_OBSERVER_CONFIG.minHoldSec,
            switchMargin: DEFAULT_SMART_OBSERVER_CONFIG.switchMargin,
            manualOverridePauseSec: DEFAULT_SMART_OBSERVER_CONFIG.manualOverridePauseSec,
          }
        : {}),
      deathLingerMs: rawV3
        ? typeof parsed.deathLingerMs === 'number'
          ? parsed.deathLingerMs
          : DEFAULT_SMART_OBSERVER_CONFIG.deathLingerMs
        : typeof parsed.deathLingerMs === 'number' && parsed.deathLingerMs > 0
          ? parsed.deathLingerMs
          : DEFAULT_SMART_OBSERVER_CONFIG.deathLingerMs,
      prioritizeUtilityThrows:
        typeof parsed.prioritizeUtilityThrows === 'boolean'
          ? parsed.prioritizeUtilityThrows
          : true,
      cinematicPause:
        typeof parsed.cinematicPause === 'boolean'
          ? parsed.cinematicPause
          : DEFAULT_SMART_OBSERVER_CONFIG.cinematicPause,
      cinematicStackCams:
        typeof parsed.cinematicStackCams === 'boolean'
          ? parsed.cinematicStackCams
          : DEFAULT_SMART_OBSERVER_CONFIG.cinematicStackCams,
      pauseCamRotateSec:
        typeof parsed.pauseCamRotateSec === 'number' && Number.isFinite(parsed.pauseCamRotateSec)
          ? Math.max(3, Math.min(30, parsed.pauseCamRotateSec))
          : DEFAULT_SMART_OBSERVER_CONFIG.pauseCamRotateSec,
      freezetimeCycleSec:
        typeof parsed.freezetimeCycleSec === 'number' && Number.isFinite(parsed.freezetimeCycleSec)
          ? parsed.freezetimeCycleSec === 0
            ? 0
            : Math.max(2.5, Math.min(10, parsed.freezetimeCycleSec))
          : DEFAULT_SMART_OBSERVER_CONFIG.freezetimeCycleSec,
      mode:
        parsed.mode === 'OFF' || parsed.mode === 'SUGGEST' || parsed.mode === 'AUTO'
          ? parsed.mode
          : DEFAULT_SMART_OBSERVER_CONFIG.mode,
      observerStrategy:
        parsed.observerStrategy === 'PRE_SCRIPTED' ||
        parsed.observerStrategy === 'LIVE_REACTIVE' ||
        parsed.observerStrategy === 'AUTO'
          ? parsed.observerStrategy
          : DEFAULT_SMART_OBSERVER_CONFIG.observerStrategy,
      focusBias:
        parsed.focusBias === 'CT' || parsed.focusBias === 'T' || parsed.focusBias === 'BOTH'
          ? parsed.focusBias
          : 'BOTH',
      excludedSteamIds: Array.isArray(parsed.excludedSteamIds)
        ? parsed.excludedSteamIds.filter((id): id is string => typeof id === 'string')
        : [],
      customFreezetimePresets:
        parsed.customFreezetimePresets && typeof parsed.customFreezetimePresets === 'object'
          ? parsed.customFreezetimePresets
          : {},
      pinnedSteamId64: null, // Don't carry stale player pin across browser reloads
    };
  } catch {
    return DEFAULT_SMART_OBSERVER_CONFIG;
  }
}

function isCasterRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname;
  return path === '/caster' || path.startsWith('/caster/');
}

function isCopilotRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.startsWith('/copilot');
}

function isObsOrHudViewport(): boolean {
  if (typeof window === 'undefined') return true;
  const params = new URLSearchParams(window.location.search);
  if (params.get('obs') === 'true') return true;
  if (window.location.pathname.startsWith('/veto')) return true;
  return false;
}

function isBridgeStatusBlockedViewport(): boolean {
  if (isCasterRoute() || isCopilotRoute()) return false;
  return isObsOrHudViewport();
}

function getTabLeaderPriority(): number {
  if (typeof window === 'undefined') return 0;
  const path = window.location.pathname;
  // /director takes top priority so background /caster or /hud tabs can never starve Auto-Switch
  if (path.startsWith('/director')) return 3;
  if (path === '/hud' || path === '/caster' || path.startsWith('/caster/')) return 1;
  return 2;
}

interface LeaderClaim {
  tabId: string;
  priority: number;
  updatedAtMs: number;
}

function tryClaimLeader(tabId: string, priority: number): boolean {
  if (typeof window === 'undefined') return false;
  const now = Date.now();
  try {
    const raw = window.localStorage.getItem(LEADER_STORAGE_KEY);
    if (raw) {
      const current = JSON.parse(raw) as Partial<LeaderClaim>;
      const isFresh =
        typeof current.updatedAtMs === 'number' && now - current.updatedAtMs < LEADER_TTL_MS;
      if (isFresh && current.tabId && current.tabId !== tabId) {
        const currentPriority = typeof current.priority === 'number' ? current.priority : 1;
        if (currentPriority >= priority) {
          return false;
        }
      }
    }
    const nextClaim: LeaderClaim = { tabId, priority, updatedAtMs: now };
    window.localStorage.setItem(LEADER_STORAGE_KEY, JSON.stringify(nextClaim));
    return true;
  } catch {
    return true;
  }
}

export interface SmartObserverCommandLogItem extends Cs2CommandDispatchResult {
  id: string;
  reason?: string;
}

export interface SmartObserverContextValue {
  config: SmartObserverConfig;
  updateConfig: (patch: Partial<SmartObserverConfig>) => void;
  applyPreset: (presetId: Exclude<SmartObserverPresetId, 'CUSTOM'>) => void;
  resetConfig: () => void;
  togglePinPlayer: (steamId64: string) => void;
  toggleExcludePlayer: (steamId64: string) => void;
  clearExcludedPlayers: () => void;
  addCustomFreezetimePreset: (mapName: string, label: string, specGotoArgs: string) => boolean;
  removeCustomFreezetimePreset: (mapName: string, presetId: string) => void;
  effectiveEndpointUrl: string;
  commandToken: string;
  setCommandToken: (token: string) => void;
  decision: SmartObserverDecision;
  freezetimePresets: FreezetimeCamPreset[];
  bridgeStatus: Cs2CommandBridgeStatus | null;
  isCheckingBridge: boolean;
  refreshBridgeStatus: () => Promise<void>;
  saveBridgeServerConfig: (patch: CommandBridgeConfigPatch) => Promise<{ ok: boolean; error?: string }>;
  testNetconConnection: () => Promise<NetconTestResponse>;
  testRconConnection: () => Promise<RconTestResponse>;
  commandLog: SmartObserverCommandLogItem[];
  clearCommandLog: () => void;
  isCsgoLegacy: boolean;
  sendCommand: (
    cmd: string,
    source?: string,
    reason?: string,
  ) => Promise<Cs2CommandDispatchResult>;
  disableAutodirector: () => Promise<Cs2CommandDispatchResult>;
  specPlayer: (slot: number, playerName?: string, steamId64?: string) => Promise<Cs2CommandDispatchResult>;
  specHudSlot: (hudSlot1To10: number) => Promise<Cs2CommandDispatchResult>;
  triggerFreezetimeCam: (preset?: FreezetimeCamPreset) => Promise<Cs2CommandDispatchResult>;
  returnToPlayerPov: () => Promise<Cs2CommandDispatchResult>;
  clearManualOverride: () => void;
  isSendingCommand: boolean;
  directorTimeline: DirectorTimeline | null;
  demoAnalysisProgress: DemoAnalysisProgress;
  isAnalysingDemo: boolean;
  refreshDirectorTimeline: () => Promise<void>;
  uploadAndAnalyseDemoFile: (
    file: File,
  ) => Promise<{ ok: boolean; timeline?: DirectorTimeline | null; error?: string }>;
  uploadAndAnalyseJsonFile: (
    file: File,
  ) => Promise<{ ok: boolean; timeline?: DirectorTimeline | null; error?: string }>;
  analyseDemoFromLocalPath: (
    filePath: string,
  ) => Promise<{ ok: boolean; timeline?: DirectorTimeline | null; error?: string }>;
  pickLocalDemoFile: (initialDir?: string) => Promise<{
    ok: boolean;
    cancelled?: boolean;
    unsupported?: boolean;
    path: string | null;
    error?: string;
  }>;
  setRoundManualOverride: (
    roundNumber: number,
    targetSteamId64: string | null,
  ) => Promise<{ ok: boolean; error?: string }>;
  queueCamAngleCut: (
    payload: QueueCamAngleRequest,
  ) => Promise<{ ok: boolean; cut?: DemoTimelineCut; error?: string }>;
  removeQueuedCamAngleCut: (
    roundNumber: number,
    cutId: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  clearDirectorTimeline: () => Promise<{ ok: boolean; error?: string }>;
  fireDemoCutTest: (cut: DemoTimelineCut) => Promise<Cs2CommandDispatchResult>;
  obsReplayStatus: ObsReplayStatus | null;
  obsReplayBusy: boolean;
  refreshObsReplay: () => Promise<ObsReplayStatus | null>;
  saveObsReplaySettings: (patch: ObsReplayConfigPatch) => Promise<ObsReplayActionResponse>;
  connectObsReplayServer: () => Promise<ObsReplayActionResponse>;
  disconnectObsReplayServer: () => Promise<ObsReplayActionResponse>;
  toggleObsReplayBuffer: (active?: boolean) => Promise<ObsReplayActionResponse>;
  toggleObsRecord: (active?: boolean) => Promise<ObsReplayActionResponse>;
  toggleObsStream: (active?: boolean) => Promise<ObsReplayActionResponse>;
  clearObsError: () => Promise<ObsReplayActionResponse>;
  markObsHighlight: (context?: ObsReplayClipContext) => Promise<ObsReplayActionResponse>;
  clearObsHighlight: () => Promise<ObsReplayActionResponse>;
  saveObsReplay: (options?: { context?: ObsReplayClipContext; autoPlay?: boolean }) => Promise<ObsReplayActionResponse>;
  playObsReplay: (clipId?: string) => Promise<ObsReplayActionResponse>;
  returnObsToLive: () => Promise<ObsReplayActionResponse>;
}

const SmartObserverContext = createContext<SmartObserverContextValue | null>(null);

export function SmartObserverProvider({ children }: { children: React.ReactNode }) {
  const {
    live,
    matchConfig,
    normalizedHud,
    directorTimeline,
    demoAnalysisProgress,
    setDirectorTimeline,
    setDemoAnalysisProgress,
    obsReplayStatus,
    setObsReplayStatus,
    sharedPreferences,
    updateSharedPreferences,
    preferredCsVersion,
  } = useStageX();

  const [config, setConfig] = useState<SmartObserverConfig>(() => {
    const localCfg = loadSmartObserverConfig();
    if (sharedPreferences.smartObserver) {
      return {
        ...localCfg,
        ...sharedPreferences.smartObserver,
        mode: sharedPreferences.smartObserver.mode ?? localCfg.mode,
        preset: (sharedPreferences.smartObserver.preset as SmartObserverPresetId | undefined) ?? localCfg.preset,
        customFreezetimePresets:
          (sharedPreferences.smartObserver.customFreezetimePresets as SmartObserverConfig['customFreezetimePresets'] | undefined) ??
          localCfg.customFreezetimePresets,
        pinnedSteamId64: null,
      };
    }
    return localCfg;
  });
  // Held strictly in React memory (never written to localStorage)
  const [commandToken, setCommandToken] = useState<string>('');
  const [bridgeStatus, setBridgeStatus] = useState<Cs2CommandBridgeStatus | null>(null);
  const [isCheckingBridge, setIsCheckingBridge] = useState(false);
  const [isSendingCommand, setIsSendingCommand] = useState(false);
  const [obsReplayBusy, setObsReplayBusy] = useState(false);
  const [isAnalysingDemoLocal, setIsAnalysingDemoLocal] = useState(false);
  const [commandLog, setCommandLog] = useState<SmartObserverCommandLogItem[]>([]);
  const [tickNowMs, setTickNowMs] = useState(() => Date.now());

  const trackerRef = useRef<SmartObserverTrackerState>(createInitialSmartObserverTracker());
  const inFlightAutoRef = useRef<boolean>(false);
  const inFlightAutoStartedAtRef = useRef<number>(0);
  const inFlightSendCountRef = useRef<number>(0);
  const manualIntentGenRef = useRef<number>(0);
  const manualWatchVerifyTimerRef = useRef<number | null>(null);
  const focusedSteamId64Ref = useRef<string | null>(live.focusedSteamId64);
  focusedSteamId64Ref.current = live.focusedSteamId64;
  const coachSteamIdSet = useMemo(
    () => new Set(sanitizeCoachSteamIds(matchConfig.coachSteamIds)),
    [matchConfig.coachSteamIds],
  );
  const observerLive = useMemo(
    () =>
      coachSteamIdSet.size === 0
        ? live
        : {
            ...live,
            players: live.players.filter((p) => !coachSteamIdSet.has(p.steamId64)),
          },
    [coachSteamIdSet, live],
  );
  const playersRef = useRef(live.players);
  playersRef.current = live.players;
  const lastAutoCmdRef = useRef<{ cmd: string; sentAtMs: number }>({ cmd: '', sentAtMs: 0 });
  const pendingTargetSyncRef = useRef<{
    targetSteamId64: string;
    slot: number;
    targetName: string;
    sentAtMs: number;
    retryStage: number;
  } | null>(null);
  const tabIdRef = useRef<string>(
    `tab-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`,
  );
  const suppressNextPersistRef = useRef<boolean>(false);
  const lastSyncedSharedPrefsSigRef = useRef<string>(
    JSON.stringify(sharedPreferences.smartObserver ?? {}),
  );
  const prevModeRef = useRef<SmartObserverConfig['mode']>(config.mode);
  const prevNetconConnectedRef = useRef<boolean>(false);
  const prevRoundPhaseTakeoverRef = useRef<string>(live.round.phase);
  const autodirectorClearedRoundRef = useRef<string | null>(null);
  const postSwitchEyeLatchTimerRef = useRef<number | null>(null);
  const postSwitchSecondLatchTimerRef = useRef<number | null>(null);
  const eyeLatchGenerationRef = useRef<number>(0);
  const manualXrayDisabledRef = useRef<boolean>(false);
  const liveRoundPhaseRef = useRef(live.round.phase);
  liveRoundPhaseRef.current = live.round.phase;
  const liveMapPhaseRef = useRef(live.map.phase);
  liveMapPhaseRef.current = live.map.phase;
  const cinematicFreezetimeRef = useRef(config.cinematicFreezetime);
  cinematicFreezetimeRef.current = config.cinematicFreezetime;
  const configModeRef = useRef(config.mode);
  configModeRef.current = config.mode;
  const manualOverridePauseSecRef = useRef(config.manualOverridePauseSec);
  manualOverridePauseSecRef.current = config.manualOverridePauseSec;

  const splitQuoteAwareSemicolonCommands = useCallback((raw: string): string[] => {
    const out: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
        current += ch;
      } else if (ch === ';' && !inQuotes) {
        const trimmed = current.trim();
        if (trimmed) out.push(trimmed);
        current = '';
      } else {
        current += ch;
      }
    }
    const tail = current.trim();
    if (tail) out.push(tail);
    return out;
  }, []);

  const cancelPendingManualWatchVerify = useCallback(() => {
    if (manualWatchVerifyTimerRef.current !== null) {
      window.clearTimeout(manualWatchVerifyTimerRef.current);
      manualWatchVerifyTimerRef.current = null;
    }
  }, []);

  const cancelPendingEyeLatch = useCallback(() => {
    eyeLatchGenerationRef.current += 1;
    if (postSwitchEyeLatchTimerRef.current !== null) {
      window.clearTimeout(postSwitchEyeLatchTimerRef.current);
      postSwitchEyeLatchTimerRef.current = null;
    }
    if (postSwitchSecondLatchTimerRef.current !== null) {
      window.clearTimeout(postSwitchSecondLatchTimerRef.current);
      postSwitchSecondLatchTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (postSwitchEyeLatchTimerRef.current !== null) {
        window.clearTimeout(postSwitchEyeLatchTimerRef.current);
        postSwitchEyeLatchTimerRef.current = null;
      }
      if (postSwitchSecondLatchTimerRef.current !== null) {
        window.clearTimeout(postSwitchSecondLatchTimerRef.current);
        postSwitchSecondLatchTimerRef.current = null;
      }
      if (manualWatchVerifyTimerRef.current !== null) {
        window.clearTimeout(manualWatchVerifyTimerRef.current);
        manualWatchVerifyTimerRef.current = null;
      }
    };
  }, []);

  const effectiveEndpointUrl = useMemo(
    () => resolveCommandEndpointUrl(config.commandEndpoint),
    [config.commandEndpoint],
  );

  const isCsgoLegacy = useMemo(
    () =>
      isCsgoLegacyTarget(
        live.gameSource,
        preferredCsVersion ?? bridgeStatus?.targetGame,
        bridgeStatus?.detectedGameSource,
      ),
    [live.gameSource, preferredCsVersion, bridgeStatus?.targetGame, bridgeStatus?.detectedGameSource],
  );
  const isCsgoLegacyRef = useRef(isCsgoLegacy);
  isCsgoLegacyRef.current = isCsgoLegacy;

  // Apply remote sharedPreferences.smartObserver updates from other browsers on same PC
  useEffect(() => {
    if (!sharedPreferences.smartObserver) return;
    const incomingSig = JSON.stringify(sharedPreferences.smartObserver);
    if (incomingSig === lastSyncedSharedPrefsSigRef.current) return;
    lastSyncedSharedPrefsSigRef.current = incomingSig;
    suppressNextPersistRef.current = true;
    setConfig((prev) => ({
      ...prev,
      ...sharedPreferences.smartObserver,
      mode: sharedPreferences.smartObserver?.mode ?? prev.mode,
      preset:
        (sharedPreferences.smartObserver?.preset as SmartObserverPresetId | undefined) ??
        prev.preset,
      customFreezetimePresets:
        (sharedPreferences.smartObserver?.customFreezetimePresets as
          | SmartObserverConfig['customFreezetimePresets']
          | undefined) ?? prev.customFreezetimePresets,
      pinnedSteamId64: prev.pinnedSteamId64,
    }));
  }, [sharedPreferences.smartObserver]);

  // Persist config in localStorage, sharedPreferences (db/stagex-preferences.json + IndexedDB), and BroadcastChannel (never storing commandToken)
  useEffect(() => {
    if (suppressNextPersistRef.current) {
      suppressNextPersistRef.current = false;
      return;
    }
    try {
      const toPersist = { ...config, pinnedSteamId64: null };
      const serialized = JSON.stringify(toPersist);
      window.localStorage.setItem(STORAGE_KEY, serialized);
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(CONFIG_SYNC_CHANNEL);
        ch.postMessage({ sender: tabIdRef.current, config: toPersist });
        ch.close();
      }
      const nextSharedSlice = pickNonSecretSmartObserverPrefs(config);
      const nextSig = JSON.stringify(nextSharedSlice);
      if (nextSig !== lastSyncedSharedPrefsSigRef.current) {
        lastSyncedSharedPrefsSigRef.current = nextSig;
        updateSharedPreferences({ smartObserver: nextSharedSlice });
      }
    } catch {
      // Ignore storage / channel errors
    }
  }, [config, updateSharedPreferences]);

  // Listen for config updates from other tabs (e.g. changing Observer Mode on Settings tab while HUD/Director is open)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const applyRemoteConfig = (incoming: Partial<SmartObserverConfig> | null | undefined) => {
      if (!incoming || typeof incoming !== 'object') return;
      suppressNextPersistRef.current = true;
      setConfig((prev) => ({
        ...prev,
        ...incoming,
        pinnedSteamId64: prev.pinnedSteamId64,
      }));
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          applyRemoteConfig(JSON.parse(e.newValue) as Partial<SmartObserverConfig>);
        } catch {
          // Ignore malformed JSON
        }
      }
    };
    window.addEventListener('storage', onStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(CONFIG_SYNC_CHANNEL);
      channel.onmessage = (event) => {
        const payload = event.data as {
          sender?: string;
          config?: Partial<SmartObserverConfig>;
        } | null;
        if (!payload || payload.sender === tabIdRef.current) return;
        applyRemoteConfig(payload.config);
      };
    }

    return () => {
      window.removeEventListener('storage', onStorage);
      channel?.close();
    };
  }, []);

  // Release leadership cleanly when closing a control-room tab
  useEffect(() => {
    if (typeof window === 'undefined' || isObsOrHudViewport() || isCopilotRoute()) return undefined;
    const priority = getTabLeaderPriority();
    tryClaimLeader(tabIdRef.current, priority);

    const heartbeatId = window.setInterval(() => {
      tryClaimLeader(tabIdRef.current, getTabLeaderPriority());
    }, 850);

    const releaseLeader = () => {
      try {
        const raw = window.localStorage.getItem(LEADER_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<LeaderClaim>;
          if (parsed.tabId === tabIdRef.current) {
            window.localStorage.removeItem(LEADER_STORAGE_KEY);
          }
        }
      } catch {
        // Ignore cleanup error
      }
    };
    window.addEventListener('beforeunload', releaseLeader);
    return () => {
      window.clearInterval(heartbeatId);
      window.removeEventListener('beforeunload', releaseLeader);
      releaseLeader();
    };
  }, []);

  const updateConfig = useCallback((patch: Partial<SmartObserverConfig>) => {
    setConfig((prev) => {
      const tuningKeys: Array<keyof SmartObserverConfig> = [
        'minHoldSec',
        'switchMargin',
        'deathLingerMs',
        'manualOverridePauseSec',
      ];
      const touchesTuning = tuningKeys.some((k) => k in patch) && !('preset' in patch);
      return {
        ...prev,
        ...patch,
        preset: touchesTuning ? 'CUSTOM' : (patch.preset ?? prev.preset),
      };
    });
  }, []);

  const applyPreset = useCallback((presetId: Exclude<SmartObserverPresetId, 'CUSTOM'>) => {
    const found = SMART_OBSERVER_STYLE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setConfig((prev) => ({
      ...prev,
      ...found.patch,
      preset: found.id,
    }));
  }, []);

  const resetConfig = useCallback(() => {
    setConfig((prev) => ({
      ...DEFAULT_SMART_OBSERVER_CONFIG,
      commandEndpoint: prev.commandEndpoint,
      customFreezetimePresets: prev.customFreezetimePresets,
    }));
    trackerRef.current = createInitialSmartObserverTracker();
  }, []);

  const togglePinPlayer = useCallback((steamId64: string) => {
    setConfig((prev) => ({
      ...prev,
      pinnedSteamId64: prev.pinnedSteamId64 === steamId64 ? null : steamId64,
      excludedSteamIds:
        prev.pinnedSteamId64 === steamId64
          ? prev.excludedSteamIds
          : prev.excludedSteamIds.filter((id) => id !== steamId64),
    }));
  }, []);

  const toggleExcludePlayer = useCallback((steamId64: string) => {
    setConfig((prev) => {
      const exists = prev.excludedSteamIds.includes(steamId64);
      const nextExcluded = exists
        ? prev.excludedSteamIds.filter((id) => id !== steamId64)
        : [...prev.excludedSteamIds, steamId64];
      return {
        ...prev,
        excludedSteamIds: nextExcluded,
        pinnedSteamId64:
          !exists && prev.pinnedSteamId64 === steamId64 ? null : prev.pinnedSteamId64,
      };
    });
  }, []);

  const clearExcludedPlayers = useCallback(() => {
    setConfig((prev) => ({ ...prev, excludedSteamIds: [] }));
  }, []);

  const addCustomFreezetimePreset = useCallback(
    (mapName: string, label: string, specGotoArgs: string): boolean => {
      const cleanLabel = label.trim().slice(0, 48);
      const cleanArgs = parseFreezetimeCameraCoords(specGotoArgs);
      if (!cleanLabel || !cleanArgs) {
        return false;
      }
      const key = normalizeMapKey(mapName);
      const newPreset: FreezetimeCamPreset = {
        id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: cleanLabel,
        specGotoArgs: cleanArgs,
        isCustom: true,
      };
      setConfig((prev) => ({
        ...prev,
        customFreezetimePresets: {
          ...prev.customFreezetimePresets,
          [key]: [newPreset, ...(prev.customFreezetimePresets[key] ?? [])],
        },
      }));
      return true;
    },
    [],
  );

  const removeCustomFreezetimePreset = useCallback((mapName: string, presetId: string) => {
    const key = normalizeMapKey(mapName);
    setConfig((prev) => ({
      ...prev,
      customFreezetimePresets: {
        ...prev.customFreezetimePresets,
        [key]: (prev.customFreezetimePresets[key] ?? []).filter((p) => p.id !== presetId),
      },
    }));
  }, []);

  const refreshBridgeStatus = useCallback(async () => {
    if (isBridgeStatusBlockedViewport()) return;
    setIsCheckingBridge(true);
    try {
      const status = await fetchCommandBridgeStatus(config.commandEndpoint);
      setBridgeStatus(status);
    } finally {
      setIsCheckingBridge(false);
    }
  }, [config.commandEndpoint]);

  useEffect(() => {
    void refreshBridgeStatus();
  }, [refreshBridgeStatus, live.gameSource]);

  useEffect(() => {
    if (isBridgeStatusBlockedViewport()) return undefined;
    if (!isCasterRoute() && !isCopilotRoute() && config.mode === 'OFF') return undefined;
    const id = window.setInterval(() => {
      void refreshBridgeStatus();
    }, 4000);
    return () => window.clearInterval(id);
  }, [config.mode, refreshBridgeStatus]);

  const refreshDirectorTimeline = useCallback(async () => {
    if (isObsOrHudViewport()) return;
    const res = await fetchDirectorTimeline(config.commandEndpoint);
    if (res.ok) {
      if (res.timeline !== undefined) {
        setDirectorTimeline(res.timeline ?? null);
      }
      if (res.progress) {
        setDemoAnalysisProgress(res.progress);
      }
    }
  }, [config.commandEndpoint, setDemoAnalysisProgress, setDirectorTimeline]);

  useEffect(() => {
    void refreshDirectorTimeline();
  }, [refreshDirectorTimeline]);

  const refreshObsReplay = useCallback(async (): Promise<ObsReplayStatus | null> => {
    if (isBridgeStatusBlockedViewport()) return null;
    const status = await fetchObsReplayStatus();
    if (status) {
      setObsReplayStatus(status);
    }
    return status;
  }, [setObsReplayStatus]);

  useEffect(() => {
    void refreshObsReplay();
  }, [refreshObsReplay]);

  const runObsReplayAction = useCallback(
    async (fn: () => Promise<ObsReplayActionResponse>): Promise<ObsReplayActionResponse> => {
      setObsReplayBusy(true);
      try {
        const res = await fn();
        if (res.status) {
          setObsReplayStatus(res.status);
        }
        return res;
      } finally {
        setObsReplayBusy(false);
      }
    },
    [setObsReplayStatus],
  );

  const buildLiveReplayContext = useCallback(
    (override?: ObsReplayClipContext): ObsReplayClipContext => {
      const focused = live.focusedSteamId64
        ? live.players.find((p) => p.steamId64 === live.focusedSteamId64)
        : undefined;
      return {
        mapName: override?.mapName ?? (live.map.name || matchConfig.currentMapName || undefined),
        roundNumber:
          typeof override?.roundNumber === 'number'
            ? override.roundNumber
            : typeof live.map.round === 'number'
            ? live.map.round + 1
            : undefined,
        focusedPlayerName: override?.focusedPlayerName ?? focused?.name ?? undefined,
        focusedPlayerSlot:
          typeof override?.focusedPlayerSlot === 'number'
            ? override.focusedPlayerSlot
            : focused
            ? resolveSpecPlayerSlot(focused)
            : undefined,
        scoreSummary: override?.scoreSummary ?? `${live.map.ctScore} - ${live.map.tScore}`,
        note: override?.note,
      };
    },
    [live.focusedSteamId64, live.map.ctScore, live.map.name, live.map.round, live.map.tScore, live.players, matchConfig.currentMapName],
  );

  const saveObsReplaySettings = useCallback(
    (patch: ObsReplayConfigPatch) =>
      runObsReplayAction(() => updateObsReplayConfig(patch, commandToken)),
    [commandToken, runObsReplayAction],
  );

  const connectObsReplayServer = useCallback(
    () => runObsReplayAction(() => connectObsReplay(commandToken)),
    [commandToken, runObsReplayAction],
  );

  const disconnectObsReplayServer = useCallback(
    () => runObsReplayAction(() => disconnectObsReplay(commandToken)),
    [commandToken, runObsReplayAction],
  );

  const toggleObsReplayBuffer = useCallback(
    (active?: boolean) => runObsReplayAction(() => setObsReplayBufferActive(active, commandToken)),
    [commandToken, runObsReplayAction],
  );

  const toggleObsRecord = useCallback(
    (active?: boolean) => runObsReplayAction(() => setObsRecordActive(active, commandToken)),
    [commandToken, runObsReplayAction],
  );

  const toggleObsStream = useCallback(
    (active?: boolean) => runObsReplayAction(() => setObsStreamActive(active, commandToken)),
    [commandToken, runObsReplayAction],
  );

  const clearObsError = useCallback(
    () => runObsReplayAction(() => clearObsReplayError(commandToken)),
    [commandToken, runObsReplayAction],
  );

  const markObsHighlight = useCallback(
    (context?: ObsReplayClipContext) =>
      runObsReplayAction(() => markObsReplayHighlight(buildLiveReplayContext(context), commandToken)),
    [buildLiveReplayContext, commandToken, runObsReplayAction],
  );

  const clearObsHighlight = useCallback(
    () => runObsReplayAction(() => clearObsReplayHighlightMark(commandToken)),
    [commandToken, runObsReplayAction],
  );

  const saveObsReplay = useCallback(
    (options?: { context?: ObsReplayClipContext; autoPlay?: boolean }) =>
      runObsReplayAction(() =>
        saveObsReplayClip(
          {
            context: buildLiveReplayContext(options?.context),
            autoPlay: options?.autoPlay,
          },
          commandToken,
        ),
      ),
    [buildLiveReplayContext, commandToken, runObsReplayAction],
  );

  const playObsReplay = useCallback(
    (clipId?: string) => runObsReplayAction(() => playObsReplayClip(clipId, commandToken)),
    [commandToken, runObsReplayAction],
  );

  const returnObsToLive = useCallback(
    () => runObsReplayAction(() => returnObsToLiveScene(commandToken)),
    [commandToken, runObsReplayAction],
  );

  useEffect(() => {
    if (isBridgeStatusBlockedViewport() || !obsReplayStatus?.connected) return undefined;
    const id = window.setInterval(() => {
      void refreshObsReplayState(commandToken).then((res) => {
        if (res.status) setObsReplayStatus(res.status);
      });
    }, 15000);
    return () => window.clearInterval(id);
  }, [commandToken, obsReplayStatus?.connected, setObsReplayStatus]);

  const saveBridgeServerConfig = useCallback(
    async (patch: CommandBridgeConfigPatch): Promise<{ ok: boolean; error?: string }> => {
      const res = await updateCommandBridgeConfig(patch, {
        endpointUrl: config.commandEndpoint,
        token: commandToken,
      });
      if (res.ok && res.status) {
        setBridgeStatus(res.status);
        return { ok: true };
      }
      return { ok: false, error: res.error || 'Unable to update bridge settings' };
    },
    [commandToken, config.commandEndpoint],
  );

  const testNetconConnection = useCallback(async (): Promise<NetconTestResponse> => {
    const res = await testNetconBridgeConnection({
      endpointUrl: config.commandEndpoint,
      token: commandToken,
    });
    if (res.status) {
      setBridgeStatus(res.status);
    } else {
      void refreshBridgeStatus();
    }
    return res;
  }, [commandToken, config.commandEndpoint, refreshBridgeStatus]);

  const testRconConnection = useCallback(async (): Promise<RconTestResponse> => {
    const res = await testRconBridgeConnection({
      endpointUrl: config.commandEndpoint,
      token: commandToken,
    });
    if (res.status) {
      setBridgeStatus(res.status);
    } else {
      void refreshBridgeStatus();
    }
    return res;
  }, [commandToken, config.commandEndpoint, refreshBridgeStatus]);

  const sendCommand = useCallback(
    async (
      cmd: string,
      source = 'manual',
      reason?: string,
    ): Promise<Cs2CommandDispatchResult> => {
      const isInternalEyeLatch = source === 'eye_latch';
      if (!isInternalEyeLatch) {
        cancelPendingEyeLatch();
      }
      if (source === 'manual' || source === 'hotkey') {
        manualIntentGenRef.current += 1;
        cancelPendingManualWatchVerify();
        pendingTargetSyncRef.current = null;
        if (/\bspec_show_xray\s+0\b/i.test(cmd)) {
          manualXrayDisabledRef.current = true;
        } else if (/\bspec_show_xray\s+[12]\b/i.test(cmd)) {
          manualXrayDisabledRef.current = false;
        }
        // Any direct manual observer camera input (spec_mode, spec_goto, spec_next/prev, spec_player*)
        // cleanly pauses Smart Observer auto-switching for the configured cooldown so it never fights the director.
        if (
          configModeRef.current === 'AUTO' &&
          /\b(?:spec_mode|spec_goto|spec_next|spec_prev|spec_player|spec_player_by_accountid|spec_player_by_name)\b/i.test(
            cmd,
          )
        ) {
          const nowMs = Date.now();
          const pauseSec =
            manualOverridePauseSecRef.current > 0
              ? Math.max(4, manualOverridePauseSecRef.current)
              : 4;
          trackerRef.current = {
            ...trackerRef.current,
            lastSwitchAtMs: nowMs,
            pendingSwitchSteamId64: null,
            pendingSwitchArmedAtMs: 0,
            liveStackCamActive: false,
            pauseCamActive: false,
            manualOverrideUntilMs: nowMs + pauseSec * 1000,
            manualOverrideSetAtMs: nowMs,
            manualOverrideIsExplicit: true,
          };
          setTickNowMs(nowMs);
        }
      }
      const dispatchSource = isInternalEyeLatch ? 'smart_observer' : source;
      inFlightSendCountRef.current += 1;
      setIsSendingCommand(true);
      try {
        const trimmedCmd = cmd.trim();
        const needsBatchSplit =
          trimmedCmd.includes(';') &&
          /\b(?:spec_player|spec_player_by_name)\b/i.test(trimmedCmd);
        const result = needsBatchSplit
          ? await postCs2ConsoleCommandBatch(
              splitQuoteAwareSemicolonCommands(trimmedCmd),
              {
                endpointUrl: config.commandEndpoint,
                source: dispatchSource,
                token: commandToken,
              },
            )
          : await postCs2ConsoleCommand(cmd, {
              endpointUrl: config.commandEndpoint,
              source: dispatchSource,
              token: commandToken,
            });
        const entry: SmartObserverCommandLogItem = {
          ...result,
          id: `so-cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          reason,
        };
        setCommandLog((prev) => [entry, ...prev].slice(0, MAX_LOCAL_COMMAND_LOG));
        setBridgeStatus((prev) => {
          if (!prev) return prev;
          if (result.transport === 'rcon' || prev.transportMode === 'SERVER_RCON') {
            return {
              ...prev,
              rconConnected: result.ok,
              rconLastSuccessAtMs: result.ok ? result.timestampMs : prev.rconLastSuccessAtMs,
              rconLastError: result.ok ? null : result.error ?? prev.rconLastError,
            };
          }
          return {
            ...prev,
            netconConnected: result.ok,
            netconLastSuccessAtMs: result.ok ? result.timestampMs : prev.netconLastSuccessAtMs,
            netconLastError: result.ok ? null : result.error ?? prev.netconLastError,
          };
        });
        return result;
      } finally {
        inFlightSendCountRef.current = Math.max(0, inFlightSendCountRef.current - 1);
        setIsSendingCommand(inFlightSendCountRef.current > 0);
      }
    },
    [
      cancelPendingEyeLatch,
      cancelPendingManualWatchVerify,
      commandToken,
      config.commandEndpoint,
      splitQuoteAwareSemicolonCommands,
    ],
  );

  const schedulePostSwitchEyeLatch = useCallback(
    (delayMs = 190) => {
      if (typeof window === 'undefined') return;
      cancelPendingEyeLatch();
      const generation = eyeLatchGenerationRef.current;
      const expectedManualGen = manualIntentGenRef.current;

      const dispatchEyeLatchPulse = (attempt: number, label: string) => {
        if (generation !== eyeLatchGenerationRef.current) return;
        if (manualIntentGenRef.current !== expectedManualGen) return;
        if (trackerRef.current.liveStackCamActive || trackerRef.current.pauseCamActive) return;
        // Never pulse spec_mode outside active live rounds (prevents detaching during round-over/warmup/freezetime)
        const mapPhase = (liveMapPhaseRef.current ?? '').toLowerCase();
        if (mapPhase === 'warmup' || mapPhase === 'gameover' || mapPhase === 'intermission') return;
        if (liveRoundPhaseRef.current !== 'live') return;
        // Never pulse spec_mode if the currently observed player died in the interim (prevents mid-deathcam detach!)
        const focusedSid = focusedSteamId64Ref.current;
        if (focusedSid) {
          const focusedPlayer = playersRef.current.find((p) => p.steamId64 === focusedSid) ?? null;
          if (!focusedPlayer || !isValidObserverCandidate(focusedPlayer)) {
            return;
          }
        }
        if (inFlightAutoRef.current) {
          if (attempt < 3) {
            postSwitchEyeLatchTimerRef.current = window.setTimeout(() => {
              postSwitchEyeLatchTimerRef.current = null;
              dispatchEyeLatchPulse(attempt + 1, label);
            }, 120);
          }
          return;
        }
        const latchCmd = isCsgoLegacyRef.current
          ? 'spec_mode 5; spec_mode 4'
          : 'spec_mode 3; spec_mode 2';
        void sendCommand(latchCmd, 'eye_latch', label);
      };

      postSwitchEyeLatchTimerRef.current = window.setTimeout(() => {
        postSwitchEyeLatchTimerRef.current = null;
        dispatchEyeLatchPulse(
          0,
          isCsgoLegacyRef.current
            ? 'Post-Switch Eye-Level Re-Latch (CS:GO PVS Settle)'
            : 'Post-Switch Eye-Level Re-Latch (CS2 Eye-Height Settle)',
        );
      }, delayMs);

      // Second PVS-settle pulse on Source 1 CS:GO Legacy for cross-map switches that finish loading after 200ms
      if (isCsgoLegacyRef.current) {
        postSwitchSecondLatchTimerRef.current = window.setTimeout(() => {
          postSwitchSecondLatchTimerRef.current = null;
          dispatchEyeLatchPulse(0, 'Post-Switch Eye-Level Re-Latch #2 (CS:GO Late PVS Settle)');
        }, Math.max(delayMs + 270, 460));
      }
    },
    [cancelPendingEyeLatch, sendCommand],
  );

  const sendCommandSequence = useCallback(
    async (
      commands: ReadonlyArray<string>,
      source = 'manual',
      reason?: string,
    ): Promise<Cs2CommandDispatchResult> => {
      const cleanCommands = commands
        .flatMap((entry) => {
          const trimmed = entry?.trim() ?? '';
          if (!trimmed) return [];
          // Keep `spec_player` / `spec_player_by_name` isolated as their own validated elements while preserving atomic `spec_mode 5; spec_mode 4`
          if (
            trimmed.includes(';') &&
            /\b(?:spec_player|spec_player_by_name)\b/i.test(trimmed)
          ) {
            return splitQuoteAwareSemicolonCommands(trimmed);
          }
          return [trimmed];
        })
        .filter((item) => item.length > 0);

      if (cleanCommands.length === 0) {
        return {
          ok: false,
          cmd: '',
          source,
          endpoint: effectiveEndpointUrl,
          timestampMs: Date.now(),
          error: 'No command dispatched.',
        };
      }

      const hasPovSwitch = cleanCommands.some((c) =>
        /\b(spec_player|spec_player_by_accountid|spec_player_by_name|spec_next)\b/i.test(c),
      );

      if (cleanCommands.length === 1) {
        const singleRes = await sendCommand(cleanCommands[0], source, reason);
        if (hasPovSwitch && singleRes.ok) {
          schedulePostSwitchEyeLatch(190);
        }
        return singleRes;
      }

      const isInternalEyeLatch = source === 'eye_latch';
      if (!isInternalEyeLatch) {
        cancelPendingEyeLatch();
      }
      if (source === 'manual' || source === 'hotkey') {
        manualIntentGenRef.current += 1;
        cancelPendingManualWatchVerify();
        pendingTargetSyncRef.current = null;
        const joinedBatch = cleanCommands.join('; ');
        if (/\bspec_show_xray\s+0\b/i.test(joinedBatch)) {
          manualXrayDisabledRef.current = true;
        } else if (/\bspec_show_xray\s+[12]\b/i.test(joinedBatch)) {
          manualXrayDisabledRef.current = false;
        }
      }
      const dispatchSource = isInternalEyeLatch ? 'smart_observer' : source;
      inFlightSendCountRef.current += 1;
      setIsSendingCommand(true);
      try {
        const result = await postCs2ConsoleCommandBatch(cleanCommands, {
          endpointUrl: config.commandEndpoint,
          source: dispatchSource,
          token: commandToken,
        });
        const entry: SmartObserverCommandLogItem = {
          ...result,
          id: `so-cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          reason,
        };
        setCommandLog((prev) => [entry, ...prev].slice(0, MAX_LOCAL_COMMAND_LOG));
        setBridgeStatus((prev) => {
          if (!prev) return prev;
          if (result.transport === 'rcon' || prev.transportMode === 'SERVER_RCON') {
            return {
              ...prev,
              rconConnected: result.ok,
              rconLastSuccessAtMs: result.ok ? result.timestampMs : prev.rconLastSuccessAtMs,
              rconLastError: result.ok ? null : result.error ?? prev.rconLastError,
            };
          }
          return {
            ...prev,
            netconConnected: result.ok,
            netconLastSuccessAtMs: result.ok ? result.timestampMs : prev.netconLastSuccessAtMs,
            netconLastError: result.ok ? null : result.error ?? prev.netconLastError,
          };
        });
        if (hasPovSwitch && result.ok) {
          schedulePostSwitchEyeLatch(190);
        }
        return result;
      } finally {
        inFlightSendCountRef.current = Math.max(0, inFlightSendCountRef.current - 1);
        setIsSendingCommand(inFlightSendCountRef.current > 0);
      }
    },
    [
      cancelPendingEyeLatch,
      cancelPendingManualWatchVerify,
      commandToken,
      config.commandEndpoint,
      effectiveEndpointUrl,
      schedulePostSwitchEyeLatch,
      sendCommand,
      splitQuoteAwareSemicolonCommands,
    ],
  );

  const disableAutodirector = useCallback(async (): Promise<Cs2CommandDispatchResult> => {
    const takeover = strengthenTakeoverCommand({
      isCsgoLegacy,
      players: live.players,
      focusedSteamId64: live.focusedSteamId64,
    });
    const eyeLockCmd = buildFirstPersonEyeLockCommand(isCsgoLegacy);
    const inScenicFreezetime = config.cinematicFreezetime && live.round.phase === 'freezetime';
    const xrayOnCmd =
      !manualXrayDisabledRef.current && !(config.autoXray && inScenicFreezetime)
        ? 'spec_show_xray 1'
        : null;
    const { firstPerson } = getObserverSpecModes(isCsgoLegacy);

    if (isCsgoLegacy) {
      const takeoverPlayer = takeover.targetSteamId64
        ? live.players.find((p) => p.steamId64 === takeover.targetSteamId64) ?? null
        : null;
      const safeTakeoverCmd = takeoverPlayer
        ? buildSafePlayerTargetCommand({
            slot: takeover.slot ?? resolveSpecPlayerSlot(takeoverPlayer),
            isCsgoLegacy: true,
            targetSteamId64: takeoverPlayer.steamId64,
            targetPlayerName: takeoverPlayer.name,
            allPlayers: live.players,
          }).cmd
        : takeover.cmd;
      if (takeover.targetSteamId64) {
        trackerRef.current = {
          ...trackerRef.current,
          lastCommandedSteamId64: takeover.targetSteamId64,
          lastCommandedAtMs: Date.now(),
        };
      }
      pendingTargetSyncRef.current = null;
      const cmds = [
        'spec_autodirector 0',
        'cl_obs_interp_enable 0',
        `cl_spec_mode ${firstPerson}`,
        ...(xrayOnCmd ? [xrayOnCmd] : []),
        safeTakeoverCmd,
        eyeLockCmd,
      ];
      return sendCommandSequence(cmds, 'smart_observer', takeover.reason);
    }

    // On CS2: if camera is detached / on ground-cam (no alive focused player) and not in scenic freezetime,
    // immediately attach to an alive player alongside autodirector disable + first-person eye lock.
    const focusedAlive = observerLive.focusedSteamId64
      ? observerLive.players.find(
          (p) => p.steamId64 === observerLive.focusedSteamId64 && isValidObserverCandidate(p),
        ) ?? null
      : null;
    const fallbackAlive =
      !focusedAlive && !inScenicFreezetime
        ? observerLive.players.find((p) => isValidObserverCandidate(p)) ?? null
        : null;
    const fallbackSlot = fallbackAlive ? resolveSpecPlayerSlot(fallbackAlive) : null;
    const fallbackSpecCmd =
      fallbackAlive && fallbackSlot !== null
        ? buildSafePlayerTargetCommand({
            slot: fallbackSlot,
            isCsgoLegacy: false,
            targetSteamId64: fallbackAlive.steamId64,
            targetPlayerName: fallbackAlive.name,
            allPlayers: live.players,
          }).cmd
        : null;

    if (fallbackAlive) {
      trackerRef.current = {
        ...trackerRef.current,
        lastCommandedSteamId64: fallbackAlive.steamId64,
        lastCommandedAtMs: Date.now(),
      };
    }
    pendingTargetSyncRef.current = null;

    const cs2Cmds = [
      takeover.cmd,
      `cl_spec_mode ${firstPerson}`,
      ...(xrayOnCmd ? [xrayOnCmd] : []),
      ...(fallbackSpecCmd !== null ? [`spec_mode ${firstPerson}`, fallbackSpecCmd] : []),
      eyeLockCmd,
    ];
    return sendCommandSequence(
      cs2Cmds,
      'smart_observer',
      fallbackAlive
        ? `${takeover.reason} -> [${fallbackSlot}] ${fallbackAlive.name}`
        : takeover.reason,
    );
  }, [
    config.autoXray,
    config.cinematicFreezetime,
    isCsgoLegacy,
    live.focusedSteamId64,
    live.players,
    live.round.phase,
    observerLive.focusedSteamId64,
    observerLive.players,
    sendCommandSequence,
  ]);

  const specPlayer = useCallback(
    async (
      slot: number,
      playerName?: string,
      steamId64?: string,
    ): Promise<Cs2CommandDispatchResult> => {
      if (!sharedPreferences.spectatorSwitchingEnabled) {
        return {
          ok: false,
          cmd: '',
          source: 'manual',
          endpoint: effectiveEndpointUrl,
          timestampMs: Date.now(),
          error: 'Spectator view switching is disabled in Settings.',
        };
      }
      // Never pass raw 0 to spec_player (Entity 0 = worldspawn in CS:GO): map 0 -> canonical slot 10
      const roundedSlot = Number.isFinite(slot) ? Math.round(slot) : 1;
      const cleanSlot = roundedSlot === 0 ? 10 : Math.max(1, Math.min(64, roundedSlot));
      const hudCanonicalSlot = cleanSlot;
      const hudMatched =
        (steamId64
          ? normalizedHud.players1To10.find((p) => p.steamId64 === steamId64)
          : undefined) ??
        normalizedHud.players1To10.find((p) => p.canonicalSlot === hudCanonicalSlot) ??
        null;
      const matchedPlayer =
        (steamId64 ? live.players.find((p) => p.steamId64 === steamId64) : undefined) ??
        (hudMatched ? live.players.find((p) => p.steamId64 === hudMatched.steamId64) : undefined) ??
        observerLive.players.find((p) => resolveSpecPlayerSlot(p) === cleanSlot) ??
        live.players.find((p) => resolveSpecPlayerSlot(p) === cleanSlot) ??
        null;

      // Guard against switching into a known dead player during an active live round (prevents corpse/wall detach)
      if (
        matchedPlayer &&
        live.round.phase === 'live' &&
        (!matchedPlayer.isAlive || matchedPlayer.hp <= 0)
      ) {
        return {
          ok: false,
          cmd: '',
          source: 'manual',
          endpoint: effectiveEndpointUrl,
          timestampMs: Date.now(),
          error: `Skipped switch: ${matchedPlayer.name} is eliminated (HP 0).`,
        };
      }

      const effectiveSlot = matchedPlayer ? resolveSpecPlayerSlot(matchedPlayer) : cleanSlot;
      const displaySlotLabel = hudMatched?.hotkeyLabel ?? String(effectiveSlot === 10 ? 0 : effectiveSlot);
      const nowMs = Date.now();
      const manualHoldSec =
        config.mode === 'AUTO'
          ? config.manualOverridePauseSec > 0
            ? Math.max(4, config.manualOverridePauseSec)
            : 4
          : 0;

      cancelPendingEyeLatch();
      cancelPendingManualWatchVerify();
      pendingTargetSyncRef.current = null;
      const watchGen = manualIntentGenRef.current + 1;
      manualIntentGenRef.current = watchGen;

      trackerRef.current = {
        ...trackerRef.current,
        lastCommandedSteamId64: matchedPlayer?.steamId64 ?? hudMatched?.steamId64 ?? steamId64 ?? null,
        lastCommandedAtMs: nowMs,
        lastSwitchAtMs: nowMs,
        observedDiedAtMs: null,
        combatLockoutUntilMs: 0,
        combatLockStartedAtMs: 0,
        pendingSwitchSteamId64: null,
        pendingSwitchArmedAtMs: 0,
        liveStackCamActive: false,
        pauseCamActive: false,
        ...(manualHoldSec > 0
          ? {
              manualOverrideUntilMs: nowMs + manualHoldSec * 1000,
              manualOverrideSetAtMs: nowMs,
              manualOverrideIsExplicit: true,
            }
          : {
              manualOverrideIsExplicit: false,
            }),
      };
      setTickNowMs(nowMs);

      const targetSidForCmd = matchedPlayer?.steamId64 ?? hudMatched?.steamId64 ?? steamId64 ?? null;
      const targetNameForCmd = matchedPlayer?.name ?? hudMatched?.name ?? playerName ?? null;
      // Primary safe targeting:
      // - CS2: spec_player_by_accountid <id> -> spec_player_by_name "<name>" -> spec_player <1-10>
      // - CS:GO Legacy: spec_player "<sanitizedName>" (unique exact match) -> spec_player <1-10> (NEVER 0!)
      const primaryTarget = buildSafePlayerTargetCommand({
        slot: effectiveSlot,
        isCsgoLegacy,
        targetSteamId64: targetSidForCmd,
        targetPlayerName: targetNameForCmd,
        allPlayers: live.players,
      });
      const { firstPerson } = getObserverSpecModes(isCsgoLegacy);
      const eyeLockCmd = buildFirstPersonEyeLockCommand(isCsgoLegacy);
      const commandBatch = [
        'spec_autodirector 0',
        `cl_spec_mode ${firstPerson}`,
        `spec_mode ${firstPerson}`,
        primaryTarget.cmd,
        eyeLockCmd,
      ];

      const resolvedLabel = playerName || hudMatched?.alias || matchedPlayer?.name || `Slot ${displaySlotLabel}`;
      const result = await sendCommandSequence(
        commandBatch,
        'manual',
        `Manual POV -> [${displaySlotLabel}] ${resolvedLabel}`,
      );

      const settledWatchGen = manualIntentGenRef.current;
      const targetSid = targetSidForCmd;
      if (
        result.ok &&
        typeof window !== 'undefined' &&
        targetSid &&
        (!matchedPlayer || isValidObserverCandidate(matchedPlayer))
      ) {
        manualWatchVerifyTimerRef.current = window.setTimeout(() => {
          manualWatchVerifyTimerRef.current = null;
          if (manualIntentGenRef.current !== settledWatchGen) return;
          const liveMatch = playersRef.current.find((p) => p.steamId64 === targetSid);
          if (liveMatch && !isValidObserverCandidate(liveMatch)) return;
          if (focusedSteamId64Ref.current === targetSid) return;

          const fallbackTarget = buildSafePlayerTargetCommand({
            slot: liveMatch ? resolveSpecPlayerSlot(liveMatch) : effectiveSlot,
            isCsgoLegacy: isCsgoLegacyRef.current,
            targetSteamId64: targetSid,
            targetPlayerName: liveMatch?.name ?? targetNameForCmd,
            allPlayers: playersRef.current,
            preferFallback: primaryTarget.strategy !== 'slot',
          });
          const retryEye = buildFirstPersonEyeLockCommand(isCsgoLegacyRef.current);
          void sendCommandSequence(
            ['spec_autodirector 0', fallbackTarget.cmd, retryEye],
            'manual_retry',
            `Watch Fallback (${fallbackTarget.strategy}) -> [${displaySlotLabel}] ${resolvedLabel}`,
          );
        }, 280);
      }

      return result;
    },
    [
      cancelPendingEyeLatch,
      cancelPendingManualWatchVerify,
      config.manualOverridePauseSec,
      config.mode,
      isCsgoLegacy,
      live.players,
      live.round.phase,
      normalizedHud.players1To10,
      observerLive.players,
      sendCommandSequence,
      sharedPreferences.spectatorSwitchingEnabled,
      effectiveEndpointUrl,
    ],
  );

  const specHudSlot = useCallback(
    async (hudSlot1To10: number): Promise<Cs2CommandDispatchResult> => {
      const canonicalSlot = hudSlot1To10 === 0 ? 10 : Math.max(1, Math.min(10, Math.round(hudSlot1To10)));
      const hudPlayer =
        normalizedHud.players1To10.find((p) => p.canonicalSlot === canonicalSlot) ?? null;
      if (hudPlayer) {
        return specPlayer(canonicalSlot, hudPlayer.alias || hudPlayer.name, hudPlayer.steamId64);
      }
      return specPlayer(canonicalSlot, `Slot ${canonicalSlot === 10 ? '0' : canonicalSlot}`);
    },
    [normalizedHud.players1To10, specPlayer],
  );

  const activeMapName = live.map.name || matchConfig.currentMapName || 'de_mirage';
  const freezetimePresets = useMemo(
    () => getFreezetimePresetsForMap(activeMapName, config.customFreezetimePresets),
    [activeMapName, config.customFreezetimePresets],
  );

  const triggerFreezetimeCam = useCallback(
    async (preset?: FreezetimeCamPreset): Promise<Cs2CommandDispatchResult> => {
      const chosen = preset ?? freezetimePresets[0];
      if (!chosen) {
        return {
          ok: false,
          cmd: '',
          source: 'freezetime',
          endpoint: effectiveEndpointUrl,
          timestampMs: Date.now(),
          error: 'No freezetime camera preset available for this map.',
        };
      }
      const xrayPrefix = config.autoXray ? 'spec_show_xray 0; ' : '';
      return sendCommand(
        buildFreeRoamGotoCommand(chosen.specGotoArgs, isCsgoLegacy, xrayPrefix),
        'freezetime',
        `Freezetime Cam: ${chosen.label}`,
      );
    },
    [config.autoXray, effectiveEndpointUrl, freezetimePresets, isCsgoLegacy, sendCommand],
  );

  const returnToPlayerPov = useCallback(async (): Promise<Cs2CommandDispatchResult> => {
    const alive = live.players.filter((p) => isValidObserverCandidate(p));
    const target = alive[0] ?? live.players.find((p) => p.isAlive && p.hp > 0) ?? live.players[0];
    const slot = target ? resolveSpecPlayerSlot(target) : 1;
    const targetCmd = buildSafePlayerTargetCommand({
      slot,
      isCsgoLegacy,
      targetSteamId64: target?.steamId64,
      targetPlayerName: target?.name,
      allPlayers: live.players,
    }).cmd;
    const { firstPerson } = getObserverSpecModes(isCsgoLegacy);
    const eyeLockCmd = buildFirstPersonEyeLockCommand(isCsgoLegacy);
    const xrayRestoreCmd = !manualXrayDisabledRef.current ? 'spec_show_xray 1' : null;
    trackerRef.current = {
      ...trackerRef.current,
      liveStackCamActive: false,
      pauseCamActive: false,
      ...(target ? { lastCommandedSteamId64: target.steamId64, lastCommandedAtMs: Date.now() } : {}),
    };
    return sendCommandSequence(
      [
        'spec_autodirector 0',
        ...(xrayRestoreCmd ? [xrayRestoreCmd] : []),
        `cl_spec_mode ${firstPerson}`,
        `spec_mode ${firstPerson}`,
        targetCmd,
        eyeLockCmd,
      ],
      'freezetime',
      target ? `Cut Back to POV -> [${slot}] ${target.name}` : `Cut Back to POV -> Slot ${slot}`,
    );
  }, [isCsgoLegacy, live.players, sendCommandSequence]);

  const clearManualOverride = useCallback(() => {
    trackerRef.current = {
      ...trackerRef.current,
      manualOverrideUntilMs: 0,
      manualOverrideSetAtMs: 0,
      manualOverrideIsExplicit: false,
    };
    setTickNowMs(Date.now());
  }, []);

  const clearCommandLog = useCallback(() => {
    setCommandLog([]);
  }, []);

  const uploadAndAnalyseDemoFile = useCallback(
    async (file: File) => {
      setIsAnalysingDemoLocal(true);
      setDemoAnalysisProgress({
        status: 'ANALYSING',
        progressPct: 1,
        stageLabel: `Uploading ${file.name}...`,
        fileName: file.name,
        error: null,
      });
      try {
        const res = await uploadDemoFileForAnalysis(file, {
          endpointUrl: config.commandEndpoint,
          token: commandToken,
          onUploadProgress: (pct) => {
            setDemoAnalysisProgress((prev) =>
              prev.status === 'ANALYSING' && prev.progressPct < 20
                ? {
                    ...prev,
                    progressPct: Math.max(1, Math.min(20, Math.round(pct * 0.2))),
                    stageLabel:
                      pct < 100
                        ? `Uploading ${file.name} (${pct}%)...`
                        : `Parsing ${file.name} ticks on server...`,
                  }
                : prev,
            );
          },
        });
        if (res.ok && res.timeline) {
          const killsCount =
            res.killsCount ??
            res.timeline.killsCount ??
            res.timeline.rounds.reduce(
              (sum, r) => sum + r.events.filter((ev) => ev.kind === 'player_death').length,
              0,
            );
          const mergedTimeline: DirectorTimeline = {
            ...res.timeline,
            killsCount,
            rawEventsCount: res.rawEventsCount ?? res.timeline.rawEventsCount,
            parserWarning:
              res.parserWarning !== undefined
                ? res.parserWarning
                : res.timeline.parserWarning ?? null,
          };
          setDirectorTimeline(mergedTimeline);
          setDemoAnalysisProgress({
            status: 'READY',
            progressPct: 100,
            stageLabel: `Analysed ${mergedTimeline.totalRounds} rounds · ${killsCount} kills · ${mergedTimeline.totalCuts} cuts`,
            fileName: mergedTimeline.fileName,
            error: null,
          });
          trackerRef.current = {
            ...trackerRef.current,
            executedDemoCutIds: [],
            demoClockState: null,
          };
          return { ok: true, timeline: mergedTimeline };
        }
        setDemoAnalysisProgress({
          status: 'ERROR',
          progressPct: 0,
          stageLabel: 'Analysis failed',
          fileName: file.name,
          error: res.error || 'Failed to analyse demo file.',
        });
        return { ok: false, error: res.error || 'Failed to analyse demo file.' };
      } finally {
        setIsAnalysingDemoLocal(false);
      }
    },
    [commandToken, config.commandEndpoint, setDemoAnalysisProgress, setDirectorTimeline],
  );

  const uploadAndAnalyseJsonFile = useCallback(
    async (file: File) => {
      setIsAnalysingDemoLocal(true);
      setDemoAnalysisProgress({
        status: 'ANALYSING',
        progressPct: 10,
        stageLabel: `Uploading ${file.name}...`,
        fileName: file.name,
        error: null,
      });
      try {
        const res = await uploadPreParsedJsonForAnalysis(file, {
          endpointUrl: config.commandEndpoint,
          token: commandToken,
          onUploadProgress: (pct) => {
            setDemoAnalysisProgress((prev) =>
              prev.status === 'ANALYSING' && prev.progressPct < 50
                ? {
                    ...prev,
                    progressPct: Math.max(10, Math.min(50, Math.round(pct * 0.5))),
                    stageLabel:
                      pct < 100
                        ? `Uploading ${file.name} (${pct}%)...`
                        : `Analysing camera cuts, fight heats & utility timelines...`,
                  }
                : prev,
            );
          },
        });
        if (res.ok && res.timeline) {
          const killsCount =
            res.killsCount ??
            res.timeline.killsCount ??
            res.timeline.rounds.reduce(
              (sum, r) => sum + r.events.filter((ev) => ev.kind === 'player_death').length,
              0,
            );
          const utilityCount =
            res.utilityCount ??
            res.timeline.totalUtilityEvents ??
            res.timeline.rounds.reduce(
              (sum, r) => sum + (r.utilityTimeline?.length ?? 0),
              0,
            );
          const mergedTimeline: DirectorTimeline = {
            ...res.timeline,
            killsCount,
            totalUtilityEvents: utilityCount,
            sourceFormat: res.detectedFormat ?? res.timeline.sourceFormat,
            rawEventsCount: res.rawEventsCount ?? res.timeline.rawEventsCount,
            parserWarning:
              res.parserWarning !== undefined
                ? res.parserWarning
                : res.timeline.parserWarning ?? null,
          };
          setDirectorTimeline(mergedTimeline);
          setDemoAnalysisProgress({
            status: 'READY',
            progressPct: 100,
            stageLabel: `Analysed ${mergedTimeline.totalRounds} rounds · ${killsCount} kills · ${utilityCount} utility · ${mergedTimeline.totalCuts} cuts`,
            fileName: mergedTimeline.fileName,
            error: null,
          });
          trackerRef.current = {
            ...trackerRef.current,
            executedDemoCutIds: [],
            demoClockState: null,
          };
          return { ok: true, timeline: mergedTimeline };
        }
        setDemoAnalysisProgress({
          status: 'ERROR',
          progressPct: 0,
          stageLabel: 'JSON analysis failed',
          fileName: file.name,
          error: res.error || 'Failed to analyse pre-parsed JSON file.',
        });
        return { ok: false, error: res.error || 'Failed to analyse pre-parsed JSON file.' };
      } finally {
        setIsAnalysingDemoLocal(false);
      }
    },
    [commandToken, config.commandEndpoint, setDemoAnalysisProgress, setDirectorTimeline],
  );

  const analyseDemoFromLocalPath = useCallback(
    async (filePath: string) => {
      const trimmed = filePath.trim();
      if (!trimmed) {
        return { ok: false, error: 'Enter a valid local .dem file path.' };
      }
      setIsAnalysingDemoLocal(true);
      setDemoAnalysisProgress({
        status: 'ANALYSING',
        progressPct: 2,
        stageLabel: 'Opening local .dem file...',
        fileName: trimmed.split(/[\\/]/).pop() || trimmed,
        error: null,
      });
      try {
        const res = await analyseDemoFromLocalPathApi(trimmed, {
          endpointUrl: config.commandEndpoint,
          token: commandToken,
        });
        if (res.ok && res.timeline) {
          const killsCount =
            res.killsCount ??
            res.timeline.killsCount ??
            res.timeline.rounds.reduce(
              (sum, r) => sum + r.events.filter((ev) => ev.kind === 'player_death').length,
              0,
            );
          const mergedTimeline: DirectorTimeline = {
            ...res.timeline,
            killsCount,
            rawEventsCount: res.rawEventsCount ?? res.timeline.rawEventsCount,
            parserWarning:
              res.parserWarning !== undefined
                ? res.parserWarning
                : res.timeline.parserWarning ?? null,
          };
          setDirectorTimeline(mergedTimeline);
          setDemoAnalysisProgress({
            status: 'READY',
            progressPct: 100,
            stageLabel: `Analysed ${mergedTimeline.totalRounds} rounds · ${killsCount} kills · ${mergedTimeline.totalCuts} cuts`,
            fileName: mergedTimeline.fileName,
            error: null,
          });
          trackerRef.current = {
            ...trackerRef.current,
            executedDemoCutIds: [],
            demoClockState: null,
          };
          return { ok: true, timeline: mergedTimeline };
        }
        setDemoAnalysisProgress({
          status: 'ERROR',
          progressPct: 0,
          stageLabel: 'Analysis failed',
          error: res.error || 'Failed to analyse local .dem file.',
        });
        return { ok: false, error: res.error || 'Failed to analyse local .dem file.' };
      } finally {
        setIsAnalysingDemoLocal(false);
      }
    },
    [commandToken, config.commandEndpoint, setDemoAnalysisProgress, setDirectorTimeline],
  );

  const pickLocalDemoFile = useCallback(
    (initialDir?: string) =>
      pickNativeDemoFile(initialDir, {
        endpointUrl: config.commandEndpoint,
        token: commandToken,
      }),
    [commandToken, config.commandEndpoint],
  );

  const setRoundManualOverride = useCallback(
    async (roundNumber: number, targetSteamId64: string | null) => {
      const res = await setRoundTimelineOverride(roundNumber, targetSteamId64, {
        endpointUrl: config.commandEndpoint,
        token: commandToken,
      });
      if (res.ok && res.timeline) {
        setDirectorTimeline(res.timeline);
        return { ok: true };
      }
      return { ok: false, error: res.error || 'Failed to save round override.' };
    },
    [commandToken, config.commandEndpoint, setDirectorTimeline],
  );

  const queueCamAngleCut = useCallback(
    async (payload: QueueCamAngleRequest) => {
      const res = await queueDirectorCamAngle(payload, {
        endpointUrl: config.commandEndpoint,
        token: commandToken,
      });
      if (res.ok && res.timeline) {
        setDirectorTimeline(res.timeline);
        return { ok: true, cut: res.cut };
      }
      return { ok: false, error: res.error || 'Failed to queue camera angle.' };
    },
    [commandToken, config.commandEndpoint, setDirectorTimeline],
  );

  const removeQueuedCamAngleCut = useCallback(
    async (roundNumber: number, cutId: string) => {
      const res = await removeDirectorCamAngle(roundNumber, cutId, {
        endpointUrl: config.commandEndpoint,
        token: commandToken,
      });
      if (res.ok && res.timeline) {
        setDirectorTimeline(res.timeline);
        return { ok: true };
      }
      return { ok: false, error: res.error || 'Failed to remove queued camera angle.' };
    },
    [commandToken, config.commandEndpoint, setDirectorTimeline],
  );

  const clearDirectorTimeline = useCallback(async () => {
    const res = await clearDirectorTimelineApi({
      endpointUrl: config.commandEndpoint,
      token: commandToken,
    });
    if (res.ok) {
      setDirectorTimeline(null);
      trackerRef.current = {
        ...trackerRef.current,
        executedDemoCutIds: [],
        demoClockState: null,
      };
      return { ok: true };
    }
    return { ok: false, error: res.error || 'Failed to clear timeline.' };
  }, [commandToken, config.commandEndpoint, setDirectorTimeline]);

  const fireDemoCutTest = useCallback(
    async (cut: DemoTimelineCut): Promise<Cs2CommandDispatchResult> => {
      if (cut.kind === 'FREEZETIME_CAM' || cut.kind === 'QUEUED_CAM_ANGLE') {
        const xrayPrefix = config.autoXray ? 'spec_show_xray 0; ' : '';
        return sendCommand(
          `${xrayPrefix}${normalizeFreeRoamSpecModeCommand(cut.command, isCsgoLegacy)}`,
          cut.kind === 'QUEUED_CAM_ANGLE' ? 'manual' : 'freezetime',
          `Timeline Test -> ${cut.targetName} (${cut.displayClock})`,
        );
      }
      const resolved = resolveLivePlayerForDemoTarget(
        live.players,
        cut.targetSteamId64,
        cut.targetName,
        cut.targetSlot,
      );
      const targetCmd = buildSafePlayerTargetCommand({
        slot: resolved.slot,
        isCsgoLegacy,
        targetSteamId64: resolved.player?.steamId64 ?? cut.targetSteamId64,
        targetPlayerName: resolved.player?.name ?? cut.targetName,
        allPlayers: live.players,
      }).cmd;
      const eyeLockCmd = buildFirstPersonEyeLockCommand(isCsgoLegacy);
      return sendCommandSequence(
        ['spec_autodirector 0', targetCmd, eyeLockCmd],
        'manual',
        `Timeline Test [${cut.displayClock}] -> [${resolved.slot}] ${cut.targetName} (${cut.reason})`,
      );
    },
    [config.autoXray, isCsgoLegacy, live.players, sendCommand, sendCommandSequence],
  );

  const isAnalysingDemo = isAnalysingDemoLocal || demoAnalysisProgress.status === 'ANALYSING';

  // Immediately lock CS2/CS:GO camera onto a newly pinned player even when Auto-Switch is ON
  const prevPinnedSteamIdRef = useRef<string | null>(config.pinnedSteamId64);
  useEffect(() => {
    const nextPinned = config.pinnedSteamId64;
    const prevPinned = prevPinnedSteamIdRef.current;
    prevPinnedSteamIdRef.current = nextPinned;
    if (isObsOrHudViewport() || !nextPinned || nextPinned === prevPinned) return;

    const targetPlayer = playersRef.current.find((p) => p.steamId64 === nextPinned);
    if (!isValidObserverCandidate(targetPlayer) || !targetPlayer) return;

    const slot = resolveSpecPlayerSlot(targetPlayer);
    const nowMs = Date.now();
    cancelPendingEyeLatch();
    cancelPendingManualWatchVerify();
    pendingTargetSyncRef.current = null;
    manualIntentGenRef.current += 1;

    trackerRef.current = {
      ...trackerRef.current,
      lastCommandedSteamId64: targetPlayer.steamId64,
      lastCommandedAtMs: nowMs,
      lastSwitchAtMs: nowMs,
      manualOverrideUntilMs: 0,
      manualOverrideSetAtMs: 0,
      manualOverrideIsExplicit: false,
      pendingSwitchSteamId64: null,
      pendingSwitchArmedAtMs: 0,
      liveStackCamActive: false,
      pauseCamActive: false,
    };
    setTickNowMs(nowMs);

    const targetCmd = buildSafePlayerTargetCommand({
      slot,
      isCsgoLegacy: isCsgoLegacyRef.current,
      targetSteamId64: targetPlayer.steamId64,
      targetPlayerName: targetPlayer.name,
      allPlayers: playersRef.current,
    }).cmd;
    const eyeLockCmd = buildFirstPersonEyeLockCommand(isCsgoLegacyRef.current);
    void sendCommandSequence(
      ['spec_autodirector 0', targetCmd, eyeLockCmd],
      'manual',
      `Pinned POV Lock -> [${slot}] ${targetPlayer.name}`,
    );
  }, [cancelPendingEyeLatch, cancelPendingManualWatchVerify, config.pinnedSteamId64, sendCommandSequence]);

  // Immediately disable built-in autodirector (spec_autodirector 0 on CS2, random spec_player on CS:GO Legacy)
  // and maintain full authoritative control of CS & NetCon whenever AUTO mode is armed
  useEffect(() => {
    const prevMode = prevModeRef.current;
    prevModeRef.current = config.mode;
    const isNetconConnected = Boolean(bridgeStatus?.netconConnected);
    const netconJustConnected = isNetconConnected && !prevNetconConnectedRef.current;
    prevNetconConnectedRef.current = isNetconConnected;
    const prevPhase = prevRoundPhaseTakeoverRef.current;
    prevRoundPhaseTakeoverRef.current = live.round.phase;
    const roundJustWentLive = prevPhase !== 'live' && live.round.phase === 'live';

    if (isObsOrHudViewport()) return;
    if (config.mode !== 'AUTO') {
      autodirectorClearedRoundRef.current = null;
      return;
    }

    if (prevMode !== 'AUTO') {
      trackerRef.current = {
        ...trackerRef.current,
        manualOverrideUntilMs: 0,
        manualOverrideSetAtMs: 0,
        manualOverrideIsExplicit: false,
        lastSwitchAtMs: 0,
      };
      setTickNowMs(Date.now());
    }

    if (isCopilotRoute() || !tryClaimLeader(tabIdRef.current, getTabLeaderPriority())) return;

    const currentRoundKey = `${normalizeMapKey(live.map.name || 'de_mirage')}:r${live.map.round}`;
    const prevRoundKey = autodirectorClearedRoundRef.current;
    const shouldTakeover = isCsgoLegacy
      ? prevMode !== 'AUTO' || netconJustConnected
      : prevMode !== 'AUTO' ||
        prevRoundKey !== currentRoundKey ||
        roundJustWentLive ||
        netconJustConnected;
    autodirectorClearedRoundRef.current = currentRoundKey;

    if (shouldTakeover) {
      void disableAutodirector();
    } else if (isCsgoLegacy && prevRoundKey !== currentRoundKey) {
      const xrayOnRoundStart = !manualXrayDisabledRef.current ? ['spec_show_xray 1'] : [];
      if (!config.cinematicFreezetime || live.round.phase === 'live') {
        void sendCommandSequence(
          ['cl_obs_interp_enable 0', ...xrayOnRoundStart, buildFirstPersonEyeLockCommand(true)],
          'smart_observer',
          'Round Start -> First-Person Eye Lock & Disable Observer Interpolation',
        );
      } else {
        void sendCommandSequence(
          [
            'cl_obs_interp_enable 0',
            ...(!config.autoXray ? xrayOnRoundStart : []),
          ],
          'smart_observer',
          'Round Start -> Disable Observer Interpolation (First-Person Lock)',
        );
      }
    }
  }, [
    bridgeStatus?.netconConnected,
    config.autoXray,
    config.cinematicFreezetime,
    config.mode,
    disableAutodirector,
    isCsgoLegacy,
    live.map.name,
    live.map.round,
    live.round.phase,
    sendCommandSequence,
  ]);

  // Periodic 100ms ticker while AUTO or SUGGEST is active (or on Mobile Copilot) for lightning-fast anticipatory cuts & crossfire trade snaps
  useEffect(() => {
    if (isObsOrHudViewport()) return;
    if (config.mode === 'OFF' && !isCopilotRoute()) return;
    const id = window.setInterval(() => {
      setTickNowMs(Date.now());
    }, 100);
    return () => window.clearInterval(id);
  }, [config.mode]);

  // Evaluate Smart Observer decision whenever telemetry, timeline, or tick changes
  const decision = useMemo(() => {
    const nowMs = Math.max(tickNowMs, observerLive.updatedAt ?? 0);
    return evaluateSmartObserverTick(
      observerLive,
      config,
      trackerRef.current,
      nowMs,
      directorTimeline,
      isCsgoLegacy,
    );
  }, [observerLive, config, tickNowMs, directorTimeline, isCsgoLegacy]);

  // Commit tracker updates and dispatch automatic commands (on whichever non-OBS tab holds leadership)
  useEffect(() => {
    const prevTracker = trackerRef.current;

    if (isObsOrHudViewport() || isCopilotRoute() || config.mode !== 'AUTO') {
      trackerRef.current = decision.nextTracker;
      pendingTargetSyncRef.current = null;
      return;
    }

    // Closed-loop GSI verification: check if a recent auto switch stuck (e.g. deathcam at end of round) or needs escalating CS2/CS:GO retry
    const isCombatOrRoundOverPhase =
      live.round.phase === 'live' || live.round.phase === 'over';
    const observedLivePlayer =
      live.focusedSteamId64
        ? live.players.find((p) => p.steamId64 === live.focusedSteamId64) ?? null
        : null;
    const isCurrentlyWatchingDeadOrMissing = Boolean(
      (observedLivePlayer && (!observedLivePlayer.isAlive || observedLivePlayer.hp <= 0)) ||
        (!observedLivePlayer && live.players.some((p) => p.isAlive && p.hp > 0)),
    );

    const eyeLockCmd = buildFirstPersonEyeLockCommand(isCsgoLegacy);
    const buildEscalatedPovSequence = (
      stage: number,
      baseSlot: number,
      targetSteamId64: string,
      targetName: string,
    ): { commands: string[]; reasonSuffix: string } => {
      // Enforce spec_autodirector 0 on BOTH CS2 and CS:GO Legacy so native autodirector never conflicts
      const withAutodirectorOff = (cmds: string[]): string[] => ['spec_autodirector 0', ...cmds];
      const safeSlotCmd = buildSpecPlayerCommand(baseSlot, isCsgoLegacy);

      if (isCurrentlyWatchingDeadOrMissing) {
        if (stage === 1) {
          const fallbackTarget = buildSafePlayerTargetCommand({
            slot: baseSlot,
            isCsgoLegacy,
            targetSteamId64,
            targetPlayerName: targetName,
            allPlayers: live.players,
            preferFallback: true,
          });
          return {
            commands: withAutodirectorOff([fallbackTarget.cmd, eyeLockCmd]),
            reasonSuffix: `${fallbackTarget.strategy} fallback + ${eyeLockCmd}`,
          };
        }
        if (stage === 2) {
          return {
            commands: withAutodirectorOff(['spec_next', eyeLockCmd]),
            reasonSuffix: `deathcam break (spec_next + ${eyeLockCmd})`,
          };
        }
        if (stage === 3) {
          const altAlive = live.players.find(
            (p) =>
              isValidObserverCandidate(p) &&
              p.steamId64 !== targetSteamId64 &&
              p.steamId64 !== live.focusedSteamId64,
          );
          if (altAlive) {
            const altSlot = resolveSpecPlayerSlot(altAlive);
            const altTarget = buildSafePlayerTargetCommand({
              slot: altSlot,
              isCsgoLegacy,
              targetSteamId64: altAlive.steamId64,
              targetPlayerName: altAlive.name,
              allPlayers: live.players,
            });
            return {
              commands: withAutodirectorOff([altTarget.cmd, eyeLockCmd]),
              reasonSuffix: `alternate alive [${altSlot}] ${altAlive.name} (${altTarget.strategy}) + ${eyeLockCmd}`,
            };
          }
          return {
            commands: withAutodirectorOff(['spec_next', eyeLockCmd]),
            reasonSuffix: `spec_next + ${eyeLockCmd}`,
          };
        }
        if (stage >= 4) {
          return {
            commands: withAutodirectorOff(['spec_next', eyeLockCmd]),
            reasonSuffix: `final deathcam cycle (spec_next + ${eyeLockCmd})`,
          };
        }
      }

      // Alive target switch escalation: flip cleanly between AccountID/name and safe 1-indexed slot (NEVER spec_player 0!)
      if (stage === 1) {
        const retryTarget = buildSafePlayerTargetCommand({
          slot: baseSlot,
          isCsgoLegacy,
          targetSteamId64,
          targetPlayerName: targetName,
          allPlayers: live.players,
          preferFallback: true,
        });
        return {
          commands: withAutodirectorOff([retryTarget.cmd, eyeLockCmd]),
          reasonSuffix: `${retryTarget.strategy} retry + ${eyeLockCmd}`,
        };
      }

      return {
        commands: withAutodirectorOff([safeSlotCmd, eyeLockCmd]),
        reasonSuffix: `1-indexed slot ${baseSlot} + ${eyeLockCmd}`,
      };
    };

    const pendingSync = pendingTargetSyncRef.current;
    if (pendingSync) {
      const targetPlayer = live.players.find((p) => p.steamId64 === pendingSync.targetSteamId64) ?? null;
      const targetDeadOrInvalid = Boolean(targetPlayer && !isValidObserverCandidate(targetPlayer));
      const maxRetries = isCurrentlyWatchingDeadOrMissing ? 4 : 2;
      const retryDelayMs = isCurrentlyWatchingDeadOrMissing
        ? 220
        : pendingSync.retryStage === 0
        ? 260
        : 420;
      if (
        inFlightAutoRef.current &&
        inFlightAutoStartedAtRef.current > 0 &&
        Date.now() - inFlightAutoStartedAtRef.current > 6000
      ) {
        inFlightAutoRef.current = false;
      }

      if (
        live.focusedSteamId64 === pendingSync.targetSteamId64 ||
        !isCombatOrRoundOverPhase ||
        targetDeadOrInvalid ||
        decision.manualOverrideRemainingSec > 0
      ) {
        pendingTargetSyncRef.current = null;
      } else if (
        !decision.commandToSend &&
        pendingSync.retryStage < maxRetries &&
        !inFlightAutoRef.current &&
        Date.now() - pendingSync.sentAtMs >= retryDelayMs
      ) {
        if (tryClaimLeader(tabIdRef.current, getTabLeaderPriority())) {
          const nextStage = pendingSync.retryStage + 1;
          pendingSync.retryStage = nextStage;
          pendingSync.sentAtMs = Date.now();

          const escalated = buildEscalatedPovSequence(
            nextStage,
            pendingSync.slot,
            pendingSync.targetSteamId64,
            pendingSync.targetName,
          );
          if (nextStage >= maxRetries) {
            pendingTargetSyncRef.current = null;
          }
          const retryGen = manualIntentGenRef.current;
          trackerRef.current = decision.nextTracker;
          inFlightAutoRef.current = true;
          inFlightAutoStartedAtRef.current = Date.now();
          lastAutoCmdRef.current = {
            cmd: escalated.commands.join('; '),
            sentAtMs: Date.now(),
          };
          void sendCommandSequence(
            escalated.commands,
            'smart_observer',
            `Auto-Sync Retry #${nextStage} (${escalated.reasonSuffix}) -> [${pendingSync.slot}] ${pendingSync.targetName}`,
          )
            .then((res) => {
              if (!res.ok || manualIntentGenRef.current !== retryGen) {
                pendingTargetSyncRef.current = null;
              }
            })
            .finally(() => {
              inFlightAutoRef.current = false;
              inFlightAutoStartedAtRef.current = 0;
              setTickNowMs(Date.now());
            });
          return;
        }
      }
    }

    if (!decision.commandToSend) {
      trackerRef.current = decision.nextTracker;
      return;
    }

    const preserveDispatchMarkersOnDefer = () => ({
      ...decision.nextTracker,
      lastSwitchAtMs: prevTracker.lastSwitchAtMs,
      lastCommandedAtMs: prevTracker.lastCommandedAtMs,
      lastCommandedSteamId64: prevTracker.lastCommandedSteamId64,
      recentAutoSteamIds: prevTracker.recentAutoSteamIds,
      recentDepartedSteamIds: prevTracker.recentDepartedSteamIds,
      pendingSwitchSteamId64: prevTracker.pendingSwitchSteamId64,
      pendingSwitchArmedAtMs: prevTracker.pendingSwitchArmedAtMs,
      freezetimeCamTriggeredRoundKey: prevTracker.freezetimeCamTriggeredRoundKey,
      freezetimeCutBackDoneRoundKey: prevTracker.freezetimeCutBackDoneRoundKey,
      freezetimeCamLastSwitchAtMs: prevTracker.freezetimeCamLastSwitchAtMs,
      freezetimeCamStepCount: prevTracker.freezetimeCamStepCount,
      freezetimeUsedPresetIds: prevTracker.freezetimeUsedPresetIds,
      recentFreezetimePresetIds: prevTracker.recentFreezetimePresetIds,
      liveStackCamActive: prevTracker.liveStackCamActive,
      liveStackCamStartedAtMs: prevTracker.liveStackCamStartedAtMs,
      liveStackCamPresetId: prevTracker.liveStackCamPresetId,
      liveStackCamLabel: prevTracker.liveStackCamLabel,
      liveStackCamCooldownUntilMs: prevTracker.liveStackCamCooldownUntilMs,
      liveStackCamUsedPresetIds: prevTracker.liveStackCamUsedPresetIds,
      liveStackCamReturnGraceUntilMs: prevTracker.liveStackCamReturnGraceUntilMs,
      pauseCamActive: prevTracker.pauseCamActive,
      pauseCamLastSwitchAtMs: prevTracker.pauseCamLastSwitchAtMs,
      executedDemoCutIds: prevTracker.executedDemoCutIds,
    });

    if (!tryClaimLeader(tabIdRef.current, getTabLeaderPriority())) {
      trackerRef.current = preserveDispatchMarkersOnDefer();
      return;
    }

    const roundKey = `${normalizeMapKey(live.map.name || 'de_mirage')}:r${live.map.round}`;
    const slotMatch = decision.commandToSend.match(/\bspec_player\s+(\d+)\b/i);
    const rawCommandedSlot = slotMatch ? Number(slotMatch[1]) : null;
    const commandedSlot =
      rawCommandedSlot !== null
        ? rawCommandedSlot === 0
          ? 10
          : Math.max(1, Math.min(64, Math.round(rawCommandedSlot)))
        : null;
    const commandedSteamId64 = decision.nextTracker.lastCommandedSteamId64 ?? null;
    const targetPlayer =
      (commandedSteamId64
        ? live.players.find((p) => p.steamId64 === commandedSteamId64)
        : undefined) ??
      (commandedSlot !== null
        ? live.players.find((p) => resolveSpecPlayerSlot(p) === commandedSlot)
        : undefined) ??
      null;

    const isSpecPlayerCommand = commandedSlot !== null;
    // Hard pre-dispatch target guard: never fire a player switch toward a dead or unslotted player
    if (isSpecPlayerCommand && targetPlayer && !isValidObserverCandidate(targetPlayer)) {
      trackerRef.current = preserveDispatchMarkersOnDefer();
      pendingTargetSyncRef.current = null;
      return;
    }

    const resolvedTargetSteamId64 = targetPlayer?.steamId64 ?? commandedSteamId64;
    const existingSyncSameTarget =
      pendingSync &&
      resolvedTargetSteamId64 &&
      pendingSync.targetSteamId64 === resolvedTargetSteamId64 &&
      isCombatOrRoundOverPhase &&
      live.focusedSteamId64 !== resolvedTargetSteamId64
        ? pendingSync
        : null;

    const nextEscalatedStage = existingSyncSameTarget ? existingSyncSameTarget.retryStage + 1 : 0;

    // Safe engine-aware player targeting (NEVER emits spec_player 0 / worldspawn):
    // - CS2: spec_player_by_accountid <id> (all lobbies) -> spec_player_by_name "<name>" -> spec_player <1-10>
    // - CS:GO Legacy: spec_player "<sanitizedName>" (unique exact match) -> spec_player <1-10>
    const primaryTarget = isSpecPlayerCommand
      ? buildSafePlayerTargetCommand({
          slot: commandedSlot,
          isCsgoLegacy,
          targetSteamId64: resolvedTargetSteamId64,
          targetPlayerName: targetPlayer?.name,
          allPlayers: live.players,
        })
      : null;
    const cmd = primaryTarget ? primaryTarget.cmd : decision.commandToSend;
    const { firstPerson: firstPersonMode } = getObserverSpecModes(isCsgoLegacy);
    const exitingFreeRoamOrGround = Boolean(
      isSpecPlayerCommand &&
        (prevTracker.liveStackCamActive ||
          prevTracker.pauseCamActive ||
          decision.commandSource === 'freezetime' ||
          decision.commandSource === 'stack_cam' ||
          isCurrentlyWatchingDeadOrMissing),
    );
    const preExitRoamCmds = exitingFreeRoamOrGround
      ? [
          ...(!manualXrayDisabledRef.current ? ['spec_show_xray 1'] : []),
          `cl_spec_mode ${firstPersonMode}`,
          `spec_mode ${firstPersonMode}`,
        ]
      : [];
    const baseAutoCommands = isSpecPlayerCommand
      ? [
          ...(!/\bspec_autodirector\b/i.test(cmd) ? ['spec_autodirector 0'] : []),
          ...preExitRoamCmds,
          cmd,
          eyeLockCmd,
        ]
      : [cmd];
    const dispatchBatch =
      existingSyncSameTarget && isSpecPlayerCommand && resolvedTargetSteamId64
        ? buildEscalatedPovSequence(
            nextEscalatedStage,
            commandedSlot,
            resolvedTargetSteamId64,
            targetPlayer?.name ?? `Slot ${commandedSlot}`,
          )
        : {
            commands: baseAutoCommands,
            reasonSuffix: primaryTarget?.strategy ?? 'direct',
          };

    const primaryCmd = dispatchBatch.commands.join('; ') || cmd;
    const nowMs = Date.now();
    if (
      inFlightAutoRef.current &&
      inFlightAutoStartedAtRef.current > 0 &&
      nowMs - inFlightAutoStartedAtRef.current > 6000
    ) {
      inFlightAutoRef.current = false;
    }
    const repeatCmdDedupeMs = isCurrentlyWatchingDeadOrMissing ? 200 : 320;
    const isFreshEscalation =
      Boolean(existingSyncSameTarget) && nowMs - (existingSyncSameTarget?.sentAtMs ?? 0) >= 220;
    if (
      inFlightAutoRef.current ||
      (!isFreshEscalation &&
        lastAutoCmdRef.current.cmd === primaryCmd &&
        nowMs - lastAutoCmdRef.current.sentAtMs < repeatCmdDedupeMs)
    ) {
      trackerRef.current = preserveDispatchMarkersOnDefer();
      return;
    }

    const maxSyncStages = isCurrentlyWatchingDeadOrMissing ? 4 : 2;
    if (
      commandedSlot !== null &&
      resolvedTargetSteamId64 &&
      isCombatOrRoundOverPhase &&
      nextEscalatedStage < maxSyncStages
    ) {
      pendingTargetSyncRef.current = {
        targetSteamId64: resolvedTargetSteamId64,
        slot: commandedSlot,
        targetName: targetPlayer?.name ?? `Slot ${commandedSlot}`,
        sentAtMs: nowMs,
        retryStage: nextEscalatedStage,
      };
    } else {
      pendingTargetSyncRef.current = null;
    }

    const dispatchManualGen = manualIntentGenRef.current;
    autodirectorClearedRoundRef.current = roundKey;
    trackerRef.current = decision.nextTracker;
    inFlightAutoRef.current = true;
    inFlightAutoStartedAtRef.current = nowMs;
    lastAutoCmdRef.current = { cmd: primaryCmd, sentAtMs: nowMs };

    void sendCommandSequence(
      dispatchBatch.commands,
      decision.commandSource ?? 'smart_observer',
      existingSyncSameTarget
        ? `Auto-Sync Escalate #${nextEscalatedStage} (${dispatchBatch.reasonSuffix}) -> [${commandedSlot}] ${targetPlayer?.name ?? resolvedTargetSteamId64}`
        : decision.commandReason ?? 'Smart Observer Auto-Switch',
    )
      .then((res) => {
        if (manualIntentGenRef.current !== dispatchManualGen) {
          pendingTargetSyncRef.current = null;
          return;
        }
        if (!res.ok) {
          pendingTargetSyncRef.current = null;
          trackerRef.current = {
            ...trackerRef.current,
            lastSwitchAtMs: prevTracker.lastSwitchAtMs,
            lastCommandedAtMs: prevTracker.lastCommandedAtMs,
          };
        }
      })
      .finally(() => {
        inFlightAutoRef.current = false;
        inFlightAutoStartedAtRef.current = 0;
        setTickNowMs(Date.now());
      });
  }, [config.mode, decision, isCsgoLegacy, live.focusedSteamId64, live.map.name, live.map.round, live.players, live.round.phase, sendCommand, sendCommandSequence]);

  const value = useMemo<SmartObserverContextValue>(
    () => ({
      config,
      updateConfig,
      applyPreset,
      resetConfig,
      togglePinPlayer,
      toggleExcludePlayer,
      clearExcludedPlayers,
      addCustomFreezetimePreset,
      removeCustomFreezetimePreset,
      effectiveEndpointUrl,
      commandToken,
      setCommandToken,
      decision,
      freezetimePresets,
      bridgeStatus,
      isCheckingBridge,
      refreshBridgeStatus,
      saveBridgeServerConfig,
      testNetconConnection,
      testRconConnection,
      commandLog,
      clearCommandLog,
      isCsgoLegacy,
      sendCommand,
      disableAutodirector,
      specPlayer,
      specHudSlot,
      triggerFreezetimeCam,
      returnToPlayerPov,
      clearManualOverride,
      isSendingCommand,
      directorTimeline,
      demoAnalysisProgress,
      isAnalysingDemo,
      refreshDirectorTimeline,
      uploadAndAnalyseDemoFile,
      uploadAndAnalyseJsonFile,
      analyseDemoFromLocalPath,
      pickLocalDemoFile,
      setRoundManualOverride,
      queueCamAngleCut,
      removeQueuedCamAngleCut,
      clearDirectorTimeline,
      fireDemoCutTest,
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
    }),
    [
      config,
      updateConfig,
      applyPreset,
      resetConfig,
      togglePinPlayer,
      toggleExcludePlayer,
      clearExcludedPlayers,
      addCustomFreezetimePreset,
      removeCustomFreezetimePreset,
      effectiveEndpointUrl,
      commandToken,
      decision,
      freezetimePresets,
      bridgeStatus,
      isCheckingBridge,
      refreshBridgeStatus,
      saveBridgeServerConfig,
      testNetconConnection,
      testRconConnection,
      commandLog,
      clearCommandLog,
      isCsgoLegacy,
      sendCommand,
      disableAutodirector,
      specPlayer,
      specHudSlot,
      triggerFreezetimeCam,
      returnToPlayerPov,
      clearManualOverride,
      isSendingCommand,
      directorTimeline,
      demoAnalysisProgress,
      isAnalysingDemo,
      refreshDirectorTimeline,
      uploadAndAnalyseDemoFile,
      uploadAndAnalyseJsonFile,
      analyseDemoFromLocalPath,
      pickLocalDemoFile,
      setRoundManualOverride,
      queueCamAngleCut,
      removeQueuedCamAngleCut,
      clearDirectorTimeline,
      fireDemoCutTest,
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
    ],
  );

  return <SmartObserverContext.Provider value={value}>{children}</SmartObserverContext.Provider>;
}

export function useSmartObserver(): SmartObserverContextValue {
  const ctx = useContext(SmartObserverContext);
  if (!ctx) {
    throw new Error('useSmartObserver must be used inside SmartObserverProvider');
  }
  return ctx;
}
