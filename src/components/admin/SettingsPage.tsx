import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Gamepad2,
  Globe,
  Keyboard,
  KeyRound,
  Loader2,
  Monitor,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  SlidersHorizontal,
  Terminal,
  Undo2,
  Video,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { useStageX } from '../../context/StageXContext';
import { interpolate } from '../../i18n/translations';
import type { OverlayFlags } from '../../types/stagex';
import type { SupportedLanguageCode } from '../../utils/clientPreferences';
import { buildObsHudUrl } from '../../utils/gsiConfig';
import {
  getSavedRemoveBgApiKey,
  saveRemoveBgApiKey,
  setAutoRemoveBgPreference,
} from '../../utils/removeBg';
import { computeGsiConnectionStatus, formatGsiStatusLabel } from '../../utils/stagexLogic';
import {
  postCs2ConsoleCommand,
  postCs2ConsoleCommandBatch,
  resolveCommandApiOrigin,
  STAGEX_CSSHARP_RELAY_PLUGIN_SOURCE,
  type BridgeTransportMode,
  type CommandBridgeTargetGame,
} from '../../services/cs2CommandClient';
import {
  SMART_OBSERVER_STYLE_PRESETS,
  type SmartObserverConfig,
  type SmartObserverFocusBias,
  type SmartObserverMode,
  type SmartObserverPresetId,
} from '../../utils/smartObserverEngine';
import {
  AdminSubNav,
  usePersistedSubTab,
  type AdminSubNavItem,
} from '../shared/AdminSubNav';
import { GsiDiagnosticConsole } from './GsiDiagnosticConsole';
import { GsiSetupTab } from './GsiSetupTab';
import { HotkeysSettingsPanel } from './HotkeysSettingsPanel';
import { HudDisplayOptionsPanel } from './HudDisplayOptionsPanel';

type SettingsSectionId = 'general' | 'hotkeys' | 'observer' | 'bridge' | 'killfeed' | 'gsi' | 'diagnostics';

const SETTINGS_SECTION_IDS: readonly SettingsSectionId[] = [
  'general',
  'hotkeys',
  'observer',
  'bridge',
  'killfeed',
  'gsi',
  'diagnostics',
] as const;

export interface UnsavedChangesGuard {
  isDirty: () => boolean;
  requestLeave: (proceed: () => void) => void;
}

interface SettingsPageProps {
  onOpenCsVersionModal?: () => void;
  onOpenWelcomeWizard?: () => void;
  onRegisterUnsavedGuard?: (guard: UnsavedChangesGuard | null) => void;
}

interface HudDisplayDraft {
  minimapMode: 'CUSTOM' | 'CUTOUT';
  radarAutoZoom: boolean;
  radarAutoZoomMax: number;
  scoreboardNoTagMode: boolean;
  auto1v1Mode: boolean;
  showKillfeedTeamTags: boolean;
  showOverlayDemoSpeed: boolean;
  showOverlayObsCompanion: boolean;
  sidebarStyle: 'STANDARD' | 'COMPACT';
  playerAvatarFallback: 'SILHOUETTE' | 'TEAM_LOGO';
  focusedPlaceholderFallback: 'SILHOUETTE' | 'TEAM_LOGO' | 'TRANSPARENT';
  mapsPanelLogoMode: 'ORIGINAL' | 'MONO_WHITE' | 'MONO_BLACK';
}

interface SharedPrefsDraft {
  autoRemoveBgOnUpload: boolean;
  autoSyncSteamAvatars: boolean;
  autoSyncLiveStatsToDb: boolean;
  spectatorSwitchingEnabled: boolean;
}

interface ObserverDraft {
  mode: SmartObserverMode;
  preset: SmartObserverPresetId;
  focusBias: SmartObserverFocusBias;
  cinematicFreezetime: boolean;
  cinematicPause: boolean;
  cinematicStackCams: boolean;
  autoXray: boolean;
  prioritizeUtilityThrows: boolean;
  enableCombatLock: boolean;
  minHoldSec: number;
  switchMargin: number;
  deathLingerMs: number;
  manualOverridePauseSec: number;
  enableSmokeOcclusion: boolean;
  enableKillerFollow: boolean;
  enablePeekAnticipation: boolean;
  prioritizeBombActions: boolean;
  prioritizeClutches: boolean;
  prioritizeAwps: boolean;
  prioritizeMultiKills: boolean;
}

function pickHudDisplayDraft(flags: OverlayFlags): HudDisplayDraft {
  return {
    minimapMode: flags.minimapMode ?? 'CUSTOM',
    radarAutoZoom: Boolean(flags.radarAutoZoom),
    radarAutoZoomMax:
      typeof flags.radarAutoZoomMax === 'number' && Number.isFinite(flags.radarAutoZoomMax)
        ? flags.radarAutoZoomMax
        : 1.85,
    scoreboardNoTagMode: Boolean(flags.scoreboardNoTagMode),
    auto1v1Mode: flags.auto1v1Mode ?? true,
    showKillfeedTeamTags: flags.showKillfeedTeamTags ?? true,
    showOverlayDemoSpeed: flags.showOverlayDemoSpeed ?? true,
    showOverlayObsCompanion: flags.showOverlayObsCompanion ?? true,
    sidebarStyle: flags.sidebarStyle === 'COMPACT' ? 'COMPACT' : 'STANDARD',
    playerAvatarFallback: flags.playerAvatarFallback ?? 'SILHOUETTE',
    focusedPlaceholderFallback: flags.focusedPlaceholderFallback ?? 'SILHOUETTE',
    mapsPanelLogoMode: flags.mapsPanelLogoMode ?? 'ORIGINAL',
  };
}

function pickObserverDraft(cfg: SmartObserverConfig): ObserverDraft {
  return {
    mode: cfg.mode,
    preset: cfg.preset,
    focusBias: cfg.focusBias,
    cinematicFreezetime: cfg.cinematicFreezetime,
    cinematicPause: cfg.cinematicPause,
    cinematicStackCams: Boolean(cfg.cinematicStackCams),
    autoXray: cfg.autoXray,
    prioritizeUtilityThrows: cfg.prioritizeUtilityThrows,
    enableCombatLock: cfg.enableCombatLock,
    minHoldSec: cfg.minHoldSec,
    switchMargin: cfg.switchMargin,
    deathLingerMs: cfg.deathLingerMs,
    manualOverridePauseSec: cfg.manualOverridePauseSec,
    enableSmokeOcclusion: cfg.enableSmokeOcclusion,
    enableKillerFollow: cfg.enableKillerFollow,
    enablePeekAnticipation: cfg.enablePeekAnticipation,
    prioritizeBombActions: cfg.prioritizeBombActions,
    prioritizeClutches: cfg.prioritizeClutches,
    prioritizeAwps: cfg.prioritizeAwps,
    prioritizeMultiKills: cfg.prioritizeMultiKills,
  };
}

export function SettingsPage({
  onOpenCsVersionModal,
  onOpenWelcomeWizard,
  onRegisterUnsavedGuard,
}: SettingsPageProps) {
  const {
    config,
    updateConfig,
    decision,
    effectiveEndpointUrl,
    commandToken,
    setCommandToken,
    bridgeStatus,
    isCheckingBridge,
    refreshBridgeStatus,
    saveBridgeServerConfig,
    testNetconConnection,
    testRconConnection,
    commandLog,
    isCsgoLegacy,
    disableAutodirector,
    isSendingCommand,
  } = useSmartObserver();

  const {
    killfeedEvents,
    killfeedStatus,
    refreshKillfeedStatus,
    updateKillfeedConfig,
    triggerTestKillfeed,
    clearKillfeed,
    overlayFlags,
    updateOverlayFlags,
    socketUrl,
    setSocketUrl,
    socketStatus,
    gsiLastPacketMs,
    gsiDebugLogs,
    live,
    resetAllToDefaults,
    sharedPreferences,
    updateSharedPreferences,
    preferredCsVersion,
    showCs2Ui,
    showCsgoUi,
  } = useStageX();
  const {
    uiLanguage,
    hudLanguage,
    setUiLanguage,
    setHudLanguage,
    ui,
    languages,
  } = useLanguage();

  const [activeSection, setActiveSection] = usePersistedSubTab<SettingsSectionId>(
    'settings_v1',
    SETTINGS_SECTION_IDS,
    'general',
  );

  // General & HUD draft state (staged until Save Settings)
  const [copiedObs, setCopiedObs] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [uiLanguageDraft, setUiLanguageDraft] = useState<SupportedLanguageCode>(uiLanguage);
  const [hudLanguageDraft, setHudLanguageDraft] = useState<SupportedLanguageCode>(hudLanguage);
  const [socketUrlDraft, setSocketUrlDraft] = useState<string>(socketUrl);
  const [hudDisplayDraft, setHudDisplayDraft] = useState<HudDisplayDraft>(() =>
    pickHudDisplayDraft(overlayFlags),
  );
  const [sharedPrefsDraft, setSharedPrefsDraft] = useState<SharedPrefsDraft>(() => ({
    autoRemoveBgOnUpload: sharedPreferences.autoRemoveBgOnUpload,
    autoSyncSteamAvatars: sharedPreferences.autoSyncSteamAvatars,
    autoSyncLiveStatsToDb: sharedPreferences.autoSyncLiveStatsToDb,
    spectatorSwitchingEnabled: sharedPreferences.spectatorSwitchingEnabled ?? false,
  }));

  // Observer draft state
  const [observerDraft, setObserverDraft] = useState<ObserverDraft>(() =>
    pickObserverDraft(config),
  );

  // Bridge draft state
  const [endpointInput, setEndpointInput] = useState(config.commandEndpoint);
  const [commandTokenDraft, setCommandTokenDraft] = useState(commandToken);
  const [transportModeInput, setTransportModeInput] = useState<BridgeTransportMode>('NETCON');
  const [targetGameInput, setTargetGameInput] = useState<CommandBridgeTargetGame>('AUTO');
  const [minIntervalInput, setMinIntervalInput] = useState<number>(60);
  const [netconPortInput, setNetconPortInput] = useState<number>(2121);
  const [rconHostInput, setRconHostInput] = useState<string>('127.0.0.1');
  const [rconPortInput, setRconPortInput] = useState<number>(27015);
  const [rconPasswordInput, setRconPasswordInput] = useState<string>('');
  const [showRconPassword, setShowRconPassword] = useState(false);
  const [rconRelayCommandInput, setRconRelayCommandInput] = useState<string>('stagex_obs');
  const [observerSteamIdInput, setObserverSteamIdInput] = useState<string>('');
  const [showRelayPluginCode, setShowRelayPluginCode] = useState(false);
  const [copiedRelayPlugin, setCopiedRelayPlugin] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [isSavingBridge, setIsSavingBridge] = useState(false);
  const [isTestingNetcon, setIsTestingNetcon] = useState(false);
  const [isTestingRcon, setIsTestingRcon] = useState(false);
  const [bridgeFeedback, setBridgeFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedNetconFlag, setCopiedNetconFlag] = useState(false);
  const [copiedToolsNetconFlag, setCopiedToolsNetconFlag] = useState(false);

  // Killfeed draft state
  const [killfeedEnabledDraft, setKillfeedEnabledDraft] = useState<boolean>(true);
  const [consoleLogEnabledDraft, setConsoleLogEnabledDraft] = useState<boolean>(true);
  const [netconAutoListenDraft, setNetconAutoListenDraft] = useState<boolean>(true);
  const [consoleLogPathInput, setConsoleLogPathInput] = useState<string>('');
  const [entryDurationInput, setEntryDurationInput] = useState<number>(6000);
  const [maxEntriesInput, setMaxEntriesInput] = useState<number>(5);
  const [isSavingKillfeed, setIsSavingKillfeed] = useState(false);
  const [killfeedFeedback, setKillfeedFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedServerLogCmd, setCopiedServerLogCmd] = useState(false);
  const [copiedCondebugFlag, setCopiedCondebugFlag] = useState(false);
  const [copiedFallbackCmd, setCopiedFallbackCmd] = useState(false);
  const [copiedMirvCmds, setCopiedMirvCmds] = useState(false);
  const [isSendingMirvCmds, setIsSendingMirvCmds] = useState(false);

  // GSI / remove.bg draft state
  const [savedRemoveBgKey, setSavedRemoveBgKey] = useState<string>(() => getSavedRemoveBgApiKey());
  const [removeBgKeyDraft, setRemoveBgKeyDraft] = useState<string>(() => getSavedRemoveBgApiKey());

  // Global Save Settings & Unsaved Changes Modal state
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [globalSaveFeedback, setGlobalSaveFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<{ run: () => void } | null>(null);

  useEffect(() => {
    void refreshKillfeedStatus();
  }, [refreshKillfeedStatus]);

  // Keep draft synchronized with external committed changes
  useEffect(() => {
    setUiLanguageDraft(uiLanguage);
  }, [uiLanguage]);

  useEffect(() => {
    setHudLanguageDraft(hudLanguage);
  }, [hudLanguage]);

  useEffect(() => {
    setSocketUrlDraft(socketUrl);
  }, [socketUrl]);

  const savedHudDisplay = useMemo(() => pickHudDisplayDraft(overlayFlags), [
    overlayFlags.minimapMode,
    overlayFlags.radarAutoZoom,
    overlayFlags.radarAutoZoomMax,
    overlayFlags.scoreboardNoTagMode,
    overlayFlags.auto1v1Mode,
    overlayFlags.showKillfeedTeamTags,
    overlayFlags.showOverlayDemoSpeed,
    overlayFlags.showOverlayObsCompanion,
    overlayFlags.sidebarStyle,
    overlayFlags.playerAvatarFallback,
    overlayFlags.focusedPlaceholderFallback,
    overlayFlags.mapsPanelLogoMode,
  ]);

  useEffect(() => {
    setHudDisplayDraft(savedHudDisplay);
  }, [savedHudDisplay]);

  const savedSharedPrefs = useMemo<SharedPrefsDraft>(
    () => ({
      autoRemoveBgOnUpload: sharedPreferences.autoRemoveBgOnUpload,
      autoSyncSteamAvatars: sharedPreferences.autoSyncSteamAvatars,
      autoSyncLiveStatsToDb: sharedPreferences.autoSyncLiveStatsToDb,
      spectatorSwitchingEnabled: sharedPreferences.spectatorSwitchingEnabled ?? false,
    }),
    [
      sharedPreferences.autoRemoveBgOnUpload,
      sharedPreferences.autoSyncSteamAvatars,
      sharedPreferences.autoSyncLiveStatsToDb,
      sharedPreferences.spectatorSwitchingEnabled,
    ],
  );

  useEffect(() => {
    setSharedPrefsDraft(savedSharedPrefs);
  }, [savedSharedPrefs]);

  const savedObserver = useMemo(() => pickObserverDraft(config), [
    config.mode,
    config.preset,
    config.focusBias,
    config.cinematicFreezetime,
    config.cinematicPause,
    config.cinematicStackCams,
    config.autoXray,
    config.prioritizeUtilityThrows,
    config.enableCombatLock,
    config.minHoldSec,
    config.switchMargin,
    config.deathLingerMs,
    config.manualOverridePauseSec,
    config.enableSmokeOcclusion,
    config.enableKillerFollow,
    config.enablePeekAnticipation,
    config.prioritizeBombActions,
    config.prioritizeClutches,
    config.prioritizeAwps,
    config.prioritizeMultiKills,
  ]);

  useEffect(() => {
    setObserverDraft(savedObserver);
  }, [savedObserver]);

  const cfgEnabled = killfeedStatus?.config?.enabled;
  const cfgConsoleLogEnabled = killfeedStatus?.config?.consoleLogEnabled;
  const cfgNetconAutoListen = killfeedStatus?.config?.netconAutoListen;
  const cfgConsoleLogPath = killfeedStatus?.config?.consoleLogPath;
  const cfgEntryDurationMs = killfeedStatus?.config?.entryDurationMs;
  const cfgMaxEntries = killfeedStatus?.config?.maxEntries;

  useEffect(() => {
    if (cfgEnabled !== undefined) {
      setKillfeedEnabledDraft(cfgEnabled);
    }
    if (cfgConsoleLogEnabled !== undefined) {
      setConsoleLogEnabledDraft(cfgConsoleLogEnabled);
    }
    if (cfgNetconAutoListen !== undefined) {
      setNetconAutoListenDraft(cfgNetconAutoListen);
    }
    if (cfgConsoleLogPath !== undefined) {
      setConsoleLogPathInput(cfgConsoleLogPath ?? '');
    }
    if (cfgEntryDurationMs !== undefined) {
      setEntryDurationInput(cfgEntryDurationMs ?? 6000);
    }
    if (cfgMaxEntries !== undefined) {
      setMaxEntriesInput(cfgMaxEntries ?? 5);
    }
  }, [
    cfgEnabled,
    cfgConsoleLogEnabled,
    cfgNetconAutoListen,
    cfgConsoleLogPath,
    cfgEntryDurationMs,
    cfgMaxEntries,
  ]);

  useEffect(() => {
    setEndpointInput(config.commandEndpoint);
  }, [config.commandEndpoint]);

  useEffect(() => {
    setCommandTokenDraft(commandToken);
  }, [commandToken]);

  const savedBridgeTransport: BridgeTransportMode = bridgeStatus?.transportMode ?? 'NETCON';
  const savedBridgeTargetGame: CommandBridgeTargetGame =
    bridgeStatus?.targetGame === 'BOTH'
      ? 'AUTO'
      : bridgeStatus?.targetGame ?? 'AUTO';
  const savedMinInterval =
    typeof bridgeStatus?.minDispatchIntervalMs === 'number'
      ? bridgeStatus.minDispatchIntervalMs
      : 60;
  const savedNetconPort =
    typeof bridgeStatus?.netconPort === 'number' ? bridgeStatus.netconPort : 2121;
  const savedRconHost = bridgeStatus?.rconHost || '127.0.0.1';
  const savedRconPort =
    typeof bridgeStatus?.rconPort === 'number' ? bridgeStatus.rconPort : 27015;
  const savedRconRelayCmd = bridgeStatus?.rconRelayCommand || 'stagex_obs';
  const savedObserverSteamId =
    typeof bridgeStatus?.observerSteamId === 'string' ? bridgeStatus.observerSteamId : '';

  useEffect(() => {
    if (!bridgeStatus) return;
    setTransportModeInput(savedBridgeTransport);
    setTargetGameInput(savedBridgeTargetGame);
    setMinIntervalInput(savedMinInterval);
    setNetconPortInput(savedNetconPort);
    setRconHostInput(savedRconHost);
    setRconPortInput(savedRconPort);
    setRconRelayCommandInput(savedRconRelayCmd);
    setObserverSteamIdInput(savedObserverSteamId);
  }, [
    bridgeStatus !== null,
    savedBridgeTransport,
    savedBridgeTargetGame,
    savedMinInterval,
    savedNetconPort,
    savedRconHost,
    savedRconPort,
    savedRconRelayCmd,
    savedObserverSteamId,
  ]);

  useEffect(() => {
    if (!bridgeFeedback) return;
    const id = window.setTimeout(() => setBridgeFeedback(null), 6500);
    return () => window.clearTimeout(id);
  }, [bridgeFeedback]);

  useEffect(() => {
    if (!globalSaveFeedback) return;
    const id = window.setTimeout(() => setGlobalSaveFeedback(null), 3500);
    return () => window.clearTimeout(id);
  }, [globalSaveFeedback]);

  // Compute exact dirty state across all Settings tabs
  const dirtySummary = useMemo(() => {
    let count = 0;

    const uiLangChanged = uiLanguageDraft !== uiLanguage;
    const hudLangChanged = hudLanguageDraft !== hudLanguage;
    if (uiLangChanged) count += 1;
    if (hudLangChanged) count += 1;

    const socketUrlChanged = socketUrlDraft.trim() !== socketUrl.trim();
    if (socketUrlChanged) count += 1;

    let hudDisplayChanged = false;
    (Object.keys(savedHudDisplay) as Array<keyof HudDisplayDraft>).forEach((k) => {
      if (hudDisplayDraft[k] !== savedHudDisplay[k]) {
        hudDisplayChanged = true;
        count += 1;
      }
    });

    let sharedPrefsChanged = false;
    (Object.keys(savedSharedPrefs) as Array<keyof SharedPrefsDraft>).forEach((k) => {
      if (sharedPrefsDraft[k] !== savedSharedPrefs[k]) {
        sharedPrefsChanged = true;
        count += 1;
      }
    });

    let observerChanged = false;
    const primaryObserverKeys: Array<keyof ObserverDraft> = [
      'mode',
      'preset',
      'focusBias',
      'cinematicFreezetime',
      'cinematicPause',
      'cinematicStackCams',
      'autoXray',
      'prioritizeUtilityThrows',
      'enableCombatLock',
    ];
    for (const k of primaryObserverKeys) {
      if (observerDraft[k] !== savedObserver[k]) {
        observerChanged = true;
        count += 1;
      }
    }
    if (!observerChanged) {
      (Object.keys(savedObserver) as Array<keyof ObserverDraft>).forEach((k) => {
        if (observerDraft[k] !== savedObserver[k]) {
          observerChanged = true;
          count += 1;
        }
      });
    }

    const endpointChanged = endpointInput.trim() !== (config.commandEndpoint ?? '').trim();
    const commandTokenChanged = commandTokenDraft !== commandToken;
    if (endpointChanged) count += 1;
    if (commandTokenChanged) count += 1;

    let bridgeServerChanged = false;
    if (bridgeStatus) {
      const bridgeDiffs = [
        transportModeInput !== savedBridgeTransport,
        targetGameInput !== savedBridgeTargetGame,
        minIntervalInput !== savedMinInterval,
        netconPortInput !== savedNetconPort,
        (rconHostInput.trim() || '127.0.0.1') !== savedRconHost,
        rconPortInput !== savedRconPort,
        (rconRelayCommandInput.trim() || 'stagex_obs') !== savedRconRelayCmd,
        observerSteamIdInput.trim() !== savedObserverSteamId,
        rconPasswordInput.trim().length > 0,
      ];
      for (const changed of bridgeDiffs) {
        if (changed) {
          bridgeServerChanged = true;
          count += 1;
        }
      }
    }

    let killfeedChanged = false;
    if (killfeedStatus) {
      const kfDiffs = [
        killfeedEnabledDraft !== (cfgEnabled ?? true),
        consoleLogEnabledDraft !== (cfgConsoleLogEnabled ?? true),
        netconAutoListenDraft !== (cfgNetconAutoListen ?? true),
        consoleLogPathInput.trim() !== (cfgConsoleLogPath ?? '').trim(),
        Math.round(entryDurationInput) !== (cfgEntryDurationMs ?? 6000),
        Math.round(maxEntriesInput) !== (cfgMaxEntries ?? 5),
      ];
      for (const changed of kfDiffs) {
        if (changed) {
          killfeedChanged = true;
          count += 1;
        }
      }
    }

    const removeBgKeyChanged = removeBgKeyDraft.trim() !== savedRemoveBgKey.trim();
    if (removeBgKeyChanged) count += 1;

    return {
      isDirty: count > 0,
      count,
      uiLangChanged,
      hudLangChanged,
      socketUrlChanged,
      hudDisplayChanged,
      sharedPrefsChanged,
      observerChanged,
      endpointChanged,
      commandTokenChanged,
      bridgeServerChanged,
      killfeedChanged,
      removeBgKeyChanged,
    };
  }, [
    uiLanguageDraft,
    uiLanguage,
    hudLanguageDraft,
    hudLanguage,
    socketUrlDraft,
    socketUrl,
    hudDisplayDraft,
    savedHudDisplay,
    sharedPrefsDraft,
    savedSharedPrefs,
    observerDraft,
    savedObserver,
    endpointInput,
    config.commandEndpoint,
    commandTokenDraft,
    commandToken,
    bridgeStatus,
    transportModeInput,
    savedBridgeTransport,
    targetGameInput,
    savedBridgeTargetGame,
    minIntervalInput,
    savedMinInterval,
    netconPortInput,
    savedNetconPort,
    rconHostInput,
    savedRconHost,
    rconPortInput,
    savedRconPort,
    rconRelayCommandInput,
    savedRconRelayCmd,
    observerSteamIdInput,
    savedObserverSteamId,
    rconPasswordInput,
    killfeedStatus,
    killfeedEnabledDraft,
    cfgEnabled,
    consoleLogEnabledDraft,
    cfgConsoleLogEnabled,
    netconAutoListenDraft,
    cfgNetconAutoListen,
    consoleLogPathInput,
    cfgConsoleLogPath,
    entryDurationInput,
    cfgEntryDurationMs,
    maxEntriesInput,
    cfgMaxEntries,
    removeBgKeyDraft,
    savedRemoveBgKey,
  ]);

  const isDirtyRef = useRef(dirtySummary.isDirty);
  isDirtyRef.current = dirtySummary.isDirty;

  const handleDiscardAllChanges = useCallback(() => {
    setUiLanguageDraft(uiLanguage);
    setHudLanguageDraft(hudLanguage);
    setSocketUrlDraft(socketUrl);
    setHudDisplayDraft(savedHudDisplay);
    setSharedPrefsDraft(savedSharedPrefs);
    setObserverDraft(savedObserver);
    setEndpointInput(config.commandEndpoint);
    setCommandTokenDraft(commandToken);
    if (bridgeStatus) {
      setTransportModeInput(savedBridgeTransport);
      setTargetGameInput(savedBridgeTargetGame);
      setMinIntervalInput(savedMinInterval);
      setNetconPortInput(savedNetconPort);
      setRconHostInput(savedRconHost);
      setRconPortInput(savedRconPort);
      setRconRelayCommandInput(savedRconRelayCmd);
      setObserverSteamIdInput(savedObserverSteamId);
    }
    setRconPasswordInput('');
    if (killfeedStatus) {
      setKillfeedEnabledDraft(cfgEnabled ?? true);
      setConsoleLogEnabledDraft(cfgConsoleLogEnabled ?? true);
      setNetconAutoListenDraft(cfgNetconAutoListen ?? true);
      setConsoleLogPathInput(cfgConsoleLogPath ?? '');
      setEntryDurationInput(cfgEntryDurationMs ?? 6000);
      setMaxEntriesInput(cfgMaxEntries ?? 5);
    }
    setRemoveBgKeyDraft(savedRemoveBgKey);
    setGlobalSaveFeedback(null);
  }, [
    uiLanguage,
    hudLanguage,
    socketUrl,
    savedHudDisplay,
    savedSharedPrefs,
    savedObserver,
    config.commandEndpoint,
    commandToken,
    bridgeStatus,
    savedBridgeTransport,
    savedBridgeTargetGame,
    savedMinInterval,
    savedNetconPort,
    savedRconHost,
    savedRconPort,
    savedRconRelayCmd,
    savedObserverSteamId,
    killfeedStatus,
    cfgEnabled,
    cfgConsoleLogEnabled,
    cfgNetconAutoListen,
    cfgConsoleLogPath,
    cfgEntryDurationMs,
    cfgMaxEntries,
    savedRemoveBgKey,
  ]);

  const handleSaveAllSettings = useCallback(async (): Promise<boolean> => {
    if (isSavingAll) return false;
    setIsSavingAll(true);
    setGlobalSaveFeedback(null);
    const errors: string[] = [];

    try {
      if (dirtySummary.uiLangChanged) {
        setUiLanguage(uiLanguageDraft);
      }
      if (dirtySummary.hudLangChanged) {
        setHudLanguage(hudLanguageDraft);
      }
      if (dirtySummary.socketUrlChanged && socketUrlDraft.trim()) {
        setSocketUrl(socketUrlDraft.trim());
      }
      if (dirtySummary.hudDisplayChanged) {
        updateOverlayFlags(hudDisplayDraft);
      }
      if (dirtySummary.sharedPrefsChanged) {
        setAutoRemoveBgPreference(sharedPrefsDraft.autoRemoveBgOnUpload);
        updateSharedPreferences(sharedPrefsDraft);
      }
      if (dirtySummary.observerChanged || dirtySummary.endpointChanged) {
        updateConfig({
          ...(dirtySummary.observerChanged ? observerDraft : {}),
          ...(dirtySummary.endpointChanged ? { commandEndpoint: endpointInput.trim() } : {}),
        });
      }
      if (dirtySummary.commandTokenChanged) {
        setCommandToken(commandTokenDraft);
      }

      if (dirtySummary.bridgeServerChanged) {
        const clampedPort = Math.max(1, Math.min(65535, Math.round(netconPortInput) || 2121));
        const clampedRconPort = Math.max(1, Math.min(65535, Math.round(rconPortInput) || 27015));
        setNetconPortInput(clampedPort);
        setRconPortInput(clampedRconPort);
        const res = await saveBridgeServerConfig({
          transportMode: transportModeInput,
          targetGame: targetGameInput,
          minDispatchIntervalMs: minIntervalInput,
          netconPort: clampedPort,
          rconHost: rconHostInput.trim() || '127.0.0.1',
          rconPort: clampedRconPort,
          ...(rconPasswordInput.trim() ? { rconPassword: rconPasswordInput } : {}),
          rconRelayCommand: rconRelayCommandInput.trim() || 'stagex_obs',
          observerSteamId: observerSteamIdInput.trim(),
        });
        if (res.ok) {
          if (rconPasswordInput.trim()) setRconPasswordInput('');
        } else {
          errors.push(res.error || 'Bridge save failed');
        }
      }

      if (dirtySummary.killfeedChanged) {
        const clampedDuration = Math.max(2000, Math.min(15000, Math.round(entryDurationInput) || 6000));
        const clampedMax = Math.max(1, Math.min(8, Math.round(maxEntriesInput) || 5));
        setEntryDurationInput(clampedDuration);
        setMaxEntriesInput(clampedMax);
        const res = await updateKillfeedConfig({
          enabled: killfeedEnabledDraft,
          consoleLogEnabled: consoleLogEnabledDraft,
          netconAutoListen: netconAutoListenDraft,
          consoleLogPath: consoleLogPathInput.trim(),
          entryDurationMs: clampedDuration,
          maxEntries: clampedMax,
        });
        if (!res.ok) {
          errors.push(res.error || 'Killfeed save failed');
        }
      }

      if (dirtySummary.removeBgKeyChanged) {
        const trimmedKey = removeBgKeyDraft.trim();
        saveRemoveBgApiKey(trimmedKey);
        try {
          await fetch('/api/remove-bg/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiKey: trimmedKey }),
          });
        } catch {
          // Local key is still persisted even if backend is temporarily unreachable
        }
        setSavedRemoveBgKey(trimmedKey);
        setRemoveBgKeyDraft(trimmedKey);
      }

      if (errors.length > 0) {
        setGlobalSaveFeedback({
          type: 'error',
          text: `${ui.settings.saveBar.saveErrorToast} (${errors.join('; ')})`,
        });
        return false;
      }

      setGlobalSaveFeedback({
        type: 'success',
        text: ui.settings.saveBar.savedToast,
      });
      return true;
    } finally {
      setIsSavingAll(false);
    }
  }, [
    isSavingAll,
    dirtySummary,
    uiLanguageDraft,
    hudLanguageDraft,
    socketUrlDraft,
    hudDisplayDraft,
    sharedPrefsDraft,
    observerDraft,
    endpointInput,
    commandTokenDraft,
    netconPortInput,
    rconPortInput,
    transportModeInput,
    targetGameInput,
    minIntervalInput,
    rconHostInput,
    rconPasswordInput,
    rconRelayCommandInput,
    observerSteamIdInput,
    entryDurationInput,
    maxEntriesInput,
    killfeedEnabledDraft,
    consoleLogEnabledDraft,
    netconAutoListenDraft,
    consoleLogPathInput,
    removeBgKeyDraft,
    setUiLanguage,
    setHudLanguage,
    setSocketUrl,
    updateOverlayFlags,
    updateSharedPreferences,
    updateConfig,
    setCommandToken,
    saveBridgeServerConfig,
    updateKillfeedConfig,
    ui.settings.saveBar.saveErrorToast,
    ui.settings.saveBar.savedToast,
  ]);

  // Register navigation guard with StageXShell so leaving /settings prompts when dirty
  useEffect(() => {
    if (!onRegisterUnsavedGuard) return;
    onRegisterUnsavedGuard({
      isDirty: () => isDirtyRef.current,
      requestLeave: (proceed: () => void) => {
        setPendingLeaveAction({ run: proceed });
      },
    });
    return () => {
      onRegisterUnsavedGuard(null);
    };
  }, [onRegisterUnsavedGuard]);

  // Browser tab close / refresh warning while dirty
  useEffect(() => {
    if (!dirtySummary.isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirtySummary.isDirty]);

  // Keyboard shortcut: Ctrl+S / Cmd+S saves Settings; Escape closes unsaved modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (isDirtyRef.current) {
          e.preventDefault();
          void handleSaveAllSettings();
        }
      } else if (e.key === 'Escape' && pendingLeaveAction && !isSavingAll) {
        e.preventDefault();
        setPendingLeaveAction(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSaveAllSettings, pendingLeaveAction, isSavingAll]);

  const handleSubTabChange = (nextSection: SettingsSectionId) => {
    if (nextSection === activeSection) return;
    if (dirtySummary.isDirty) {
      setPendingLeaveAction({
        run: () => setActiveSection(nextSection),
      });
      return;
    }
    setActiveSection(nextSection);
  };

  const handleApplyObserverPresetDraft = (
    presetId: Exclude<SmartObserverPresetId, 'CUSTOM'>,
  ) => {
    const found = SMART_OBSERVER_STYLE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setObserverDraft((prev) => ({
      ...prev,
      ...found.patch,
      preset: presetId,
    }));
  };

  const handleSaveBridgeSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingBridge) return;
    setIsSavingBridge(true);
    setBridgeFeedback(null);
    try {
      const clampedPort = Math.max(1, Math.min(65535, Math.round(netconPortInput) || 2121));
      const clampedRconPort = Math.max(1, Math.min(65535, Math.round(rconPortInput) || 27015));
      setNetconPortInput(clampedPort);
      setRconPortInput(clampedRconPort);
      updateConfig({ commandEndpoint: endpointInput.trim() });
      if (commandTokenDraft !== commandToken) {
        setCommandToken(commandTokenDraft);
      }
      const res = await saveBridgeServerConfig({
        transportMode: transportModeInput,
        targetGame: targetGameInput,
        minDispatchIntervalMs: minIntervalInput,
        netconPort: clampedPort,
        rconHost: rconHostInput.trim() || '127.0.0.1',
        rconPort: clampedRconPort,
        ...(rconPasswordInput.trim() ? { rconPassword: rconPasswordInput } : {}),
        rconRelayCommand: rconRelayCommandInput.trim() || 'stagex_obs',
        observerSteamId: observerSteamIdInput.trim(),
      });
      if (res.ok) {
        if (rconPasswordInput.trim()) setRconPasswordInput('');
        setBridgeFeedback({
          type: 'success',
          text:
            transportModeInput === 'SERVER_RCON'
              ? `RCON (${rconHostInput.trim() || '127.0.0.1'}:${clampedRconPort}) — ${ui.common.saved}`
              : `NetCon TCP (127.0.0.1:${clampedPort}, ${targetGameInput}) — ${ui.common.saved}`,
        });
      } else {
        setBridgeFeedback({
          type: 'error',
          text: res.error || 'Could not reach StageX server.',
        });
      }
    } finally {
      setIsSavingBridge(false);
    }
  };

  const handleTestNetcon = async () => {
    if (isTestingNetcon) return;
    setIsTestingNetcon(true);
    setBridgeFeedback(null);
    try {
      const clampedPort = Math.max(1, Math.min(65535, Math.round(netconPortInput) || 2121));
      setNetconPortInput(clampedPort);
      await saveBridgeServerConfig({
        transportMode: 'NETCON',
        netconPort: clampedPort,
      });
      setTransportModeInput('NETCON');
      const probe = await testNetconConnection();
      setBridgeFeedback({
        type: probe.connected ? 'success' : 'error',
        text: probe.detail,
      });
    } finally {
      setIsTestingNetcon(false);
    }
  };

  const handleTestRcon = async () => {
    if (isTestingRcon) return;
    setIsTestingRcon(true);
    setBridgeFeedback(null);
    try {
      const clampedRconPort = Math.max(1, Math.min(65535, Math.round(rconPortInput) || 27015));
      setRconPortInput(clampedRconPort);
      const saveRes = await saveBridgeServerConfig({
        transportMode: 'SERVER_RCON',
        rconHost: rconHostInput.trim() || '127.0.0.1',
        rconPort: clampedRconPort,
        ...(rconPasswordInput.trim() ? { rconPassword: rconPasswordInput } : {}),
        rconRelayCommand: rconRelayCommandInput.trim() || 'stagex_obs',
        observerSteamId: observerSteamIdInput.trim(),
      });
      setTransportModeInput('SERVER_RCON');
      if (rconPasswordInput.trim()) setRconPasswordInput('');
      if (!saveRes.ok) {
        setBridgeFeedback({
          type: 'error',
          text: saveRes.error || 'Could not save RCON settings.',
        });
        return;
      }
      const probe = await testRconConnection();
      setBridgeFeedback({
        type: probe.connected ? 'success' : 'error',
        text: probe.detail,
      });
    } finally {
      setIsTestingRcon(false);
    }
  };

  const handleClearRconPassword = async () => {
    setRconPasswordInput('');
    const res = await saveBridgeServerConfig({ clearRconPassword: true });
    if (res.ok) {
      setBridgeFeedback({
        type: 'success',
        text: ui.common.clear,
      });
    }
  };

  const handleTakeCameraControl = async () => {
    setBridgeFeedback(null);
    const res = await disableAutodirector();
    if (res.ok) {
      setBridgeFeedback({
        type: 'success',
        text: `${ui.settings.observerUi.takeControlNow}${res.transport ? ` (${res.transport})` : ''}`,
      });
    } else {
      setBridgeFeedback({
        type: 'error',
        text: res.error || 'Bridge offline',
      });
    }
  };

  const handleSelectTransportMode = (mode: 'NETCON' | 'SERVER_RCON') => {
    setTransportModeInput(mode);
    setBridgeFeedback(null);
  };

  const handleCopyNetconLaunchFlag = async (withTools: boolean) => {
    const port = Math.max(1, Math.min(65535, Math.round(netconPortInput) || 2121));
    const flagText = withTools ? `-tools -netconport ${port}` : `-netconport ${port}`;
    try {
      await navigator.clipboard.writeText(flagText);
      if (withTools) {
        setCopiedToolsNetconFlag(true);
        window.setTimeout(() => setCopiedToolsNetconFlag(false), 1800);
      } else {
        setCopiedNetconFlag(true);
        window.setTimeout(() => setCopiedNetconFlag(false), 1800);
      }
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleCopyRelayPlugin = async () => {
    try {
      await navigator.clipboard.writeText(STAGEX_CSSHARP_RELAY_PLUGIN_SOURCE);
      setCopiedRelayPlugin(true);
      window.setTimeout(() => setCopiedRelayPlugin(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleSaveKillfeedSettings = async (
    patchOverride?: Partial<{
      enabled: boolean;
      consoleLogEnabled: boolean;
      netconAutoListen: boolean;
      consoleLogPath: string;
      entryDurationMs: number;
      maxEntries: number;
    }>,
  ) => {
    setIsSavingKillfeed(true);
    setKillfeedFeedback(null);
    try {
      const res = await updateKillfeedConfig({
        enabled: killfeedEnabledDraft,
        consoleLogEnabled: consoleLogEnabledDraft,
        netconAutoListen: netconAutoListenDraft,
        consoleLogPath: consoleLogPathInput.trim(),
        entryDurationMs: Math.max(2000, Math.min(15000, Math.round(entryDurationInput) || 6000)),
        maxEntries: Math.max(1, Math.min(8, Math.round(maxEntriesInput) || 5)),
        ...patchOverride,
      });
      if (res.ok) {
        setKillfeedFeedback({
          type: 'success',
          text: ui.common.saved,
        });
      } else {
        setKillfeedFeedback({
          type: 'error',
          text: res.error || 'Failed to save killfeed settings.',
        });
      }
    } finally {
      setIsSavingKillfeed(false);
    }
  };

  const handleDispatchHudModeCmd = async (cmd: string, enableCustomKillfeed: boolean) => {
    updateOverlayFlags({ showKillfeed: enableCustomKillfeed });
    const res = await postCs2ConsoleCommand(cmd, {
      endpointUrl: effectiveEndpointUrl,
      source: 'killfeed-settings',
      token: commandToken,
    });
    if (res.ok) {
      setKillfeedFeedback({
        type: 'success',
        text: `→ ${cmd}`,
      });
    } else {
      setKillfeedFeedback({
        type: 'error',
        text: `${res.error || 'Bridge offline'} — ${cmd}`,
      });
    }
  };

  const navItems: ReadonlyArray<AdminSubNavItem<SettingsSectionId>> = [
    { id: 'general', label: ui.settings.tabs.general, icon: SlidersHorizontal },
    { id: 'hotkeys', label: uiLanguage === 'zh' ? '快捷键' : 'Hotkeys', icon: Keyboard },
    { id: 'observer', label: ui.settings.tabs.observer, icon: Crosshair },
    { id: 'bridge', label: ui.settings.tabs.bridge, icon: Terminal },
    { id: 'killfeed', label: ui.settings.tabs.killfeed, icon: Radio },
    { id: 'gsi', label: ui.settings.tabs.gsi, icon: Wrench },
    { id: 'diagnostics', label: ui.settings.tabs.diagnostics, icon: Activity },
  ];

  const originBase =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : socketUrl || 'http://127.0.0.1:3000';
  const obsUrl =
    typeof window !== 'undefined' ? buildObsHudUrl(window.location.origin) : '/hud?obs=true';
  const gsiHealth = computeGsiConnectionStatus(socketStatus, gsiLastPacketMs);
  const healthLabel = formatGsiStatusLabel(gsiHealth, live.gameSource);

  const serverLogEndpointUrl = `${originBase}${killfeedStatus?.serverLogEndpointPath ?? '/api/killfeed/server-log'}`;
  const serverLogConsoleCmd = `logaddress_add_http "${serverLogEndpointUrl}"`;
  const mirvEndpointUrl = (() => {
    try {
      const parsed = new URL(originBase);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      const host = parsed.hostname === 'localhost' ? '127.0.0.1' : parsed.hostname;
      const portPart = parsed.port ? `:${parsed.port}` : '';
      return `${wsProto}//${host}${portPart}/mirv`;
    } catch {
      return 'ws://127.0.0.1:3000/mirv';
    }
  })();
  const mirvPglCommandList = [
    'mirv_pgl stop',
    'mirv_pgl dataStop',
    `mirv_pgl url "${mirvEndpointUrl}"`,
    'mirv_pgl events useCache 1',
    'mirv_pgl events enable 1',
    'mirv_pgl start',
  ];

  const isCs2ActiveForMirv =
    preferredCsVersion === 'CS2'
      ? true
      : preferredCsVersion === 'CSGO_LEGACY'
      ? false
      : bridgeStatus?.detectedGameSource === 'CS2' ||
        (bridgeStatus?.detectedGameSource !== 'CSGO_LEGACY' && bridgeStatus?.targetGame === 'CS2');

  const handleDispatchMirvSetup = async () => {
    if (isSendingMirvCmds) return;
    setIsSendingMirvCmds(true);
    setKillfeedFeedback(null);
    const targetGame = isCs2ActiveForMirv ? 'CS2' : 'CSGO_LEGACY';
    const fallbackCmds = isCs2ActiveForMirv
      ? ['mirv_script_load "stagex_killfeed.js"']
      : mirvPglCommandList;
    try {
      const apiOrigin = resolveCommandApiOrigin(effectiveEndpointUrl);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (commandToken.trim()) {
        headers.Authorization = `Bearer ${commandToken.trim()}`;
      }
      const response = await fetch(`${apiOrigin}/api/killfeed/dispatch-mirv`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ game: targetGame }),
      }).catch(() => null);

      if (response && response.status !== 404) {
        const data = (await response.json().catch(() => null)) as {
          ok?: boolean;
          mirvWsUrl?: string;
          error?: string;
        } | null;
        if (!response.ok || !data?.ok) {
          setKillfeedFeedback({
            type: 'error',
            text: data?.error || `HTTP ${response.status} — MIRV setup failed`,
          });
          return;
        }
        setKillfeedFeedback({
          type: 'success',
          text: isCs2ActiveForMirv
            ? 'mirv_script_load "stagex_killfeed.js"'
            : `mirv_pgl → ${data.mirvWsUrl || mirvEndpointUrl}`,
        });
        void refreshKillfeedStatus();
        return;
      }

      // Graceful fallback for older remote bridges without /api/killfeed/dispatch-mirv
      const batchRes = await postCs2ConsoleCommandBatch(fallbackCmds, {
        endpointUrl: effectiveEndpointUrl,
        source: 'killfeed-mirv-setup',
        token: commandToken,
      });
      if (!batchRes.ok) {
        setKillfeedFeedback({
          type: 'error',
          text: `${batchRes.error || 'NetCon offline'}`,
        });
        return;
      }
      setKillfeedFeedback({
        type: 'success',
        text: isCs2ActiveForMirv
          ? 'mirv_script_load "stagex_killfeed.js"'
          : `mirv_pgl → ${mirvEndpointUrl}`,
      });
      void refreshKillfeedStatus();
    } finally {
      setIsSendingMirvCmds(false);
    }
  };

  const copyObs = async () => {
    try {
      await navigator.clipboard.writeText(obsUrl);
      setCopiedObs(true);
      window.setTimeout(() => setCopiedObs(false), 2000);
    } catch {
      // ignore
    }
  };

  const activePort = bridgeStatus?.netconPort ?? netconPortInput;
  const activeCsVersionLabel =
    preferredCsVersion === 'CS2'
      ? ui.sidebar.csVersion.cs2
      : preferredCsVersion === 'CSGO_LEGACY'
      ? ui.sidebar.csVersion.csgo
      : ui.sidebar.csVersion.both;

  const gen = ui.settings.general;
  const obs = ui.settings.observerUi;
  const br = ui.settings.bridgeUi;
  const kf = ui.settings.killfeedUi;

  const saveBar = ui.settings.saveBar;

  return (
    <main
      data-testid="settings-page"
      className="stagex-admin-panel font-sans min-h-screen bg-[#FAFAFA] text-[#0F172A]"
    >
      <AdminSubNav
        pageKey="settings"
        items={navItems}
        activeId={activeSection}
        onChange={handleSubTabChange}
        maxWidthClass="max-w-[1440px]"
        rightSlot={
          <div className="flex items-center gap-2">
            {globalSaveFeedback && (
              <span
                data-testid="settings-save-feedback"
                className={`hidden sm:inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${
                  globalSaveFeedback.type === 'success' ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {globalSaveFeedback.type === 'success' && <Check className="w-3.5 h-3.5" />}
                <span>{globalSaveFeedback.text}</span>
              </span>
            )}
            {dirtySummary.isDirty && (
              <>
                <span
                  data-testid="settings-unsaved-count"
                  className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 whitespace-nowrap tabular-nums"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  <span>{interpolate(saveBar.unsavedChanges, { count: dirtySummary.count })}</span>
                </span>
                <button
                  type="button"
                  data-testid="settings-discard-all-btn"
                  disabled={isSavingAll}
                  onClick={handleDiscardAllChanges}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>{saveBar.discardBtn}</span>
                </button>
              </>
            )}
            <button
              type="button"
              data-testid="settings-save-all-btn"
              disabled={!dirtySummary.isDirty || isSavingAll}
              onClick={() => void handleSaveAllSettings()}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                dirtySummary.isDirty
                  ? 'bg-[#0284C7] hover:bg-[#0369A1] text-white shadow-xs cursor-pointer'
                  : 'bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              {isSavingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{isSavingAll ? saveBar.savingBtn : saveBar.saveSettingsBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => void refreshBridgeStatus()}
              disabled={isCheckingBridge}
              title={ui.common.refresh}
              aria-label={ui.common.refresh}
              className="inline-flex items-center justify-center p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingBridge ? 'animate-spin' : ''}`} />
            </button>
          </div>
        }
      />

      <div className="max-w-[1440px] mx-auto px-6 py-5 space-y-4">
        {globalSaveFeedback?.type === 'error' && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800 flex items-center justify-between gap-2">
            <span>{globalSaveFeedback.text}</span>
            <button
              type="button"
              onClick={() => setGlobalSaveFeedback(null)}
              className="text-rose-500 hover:text-rose-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* TAB 1: GENERAL & HUD (Default landing tab) */}
        {activeSection === 'general' && (
          <div data-testid="settings-section-general" className="space-y-4">
            {/* 1. Language Settings */}
            <section
              data-testid="gsi-language-settings-section"
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Globe className="w-4 h-4 text-[#0284C7] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-semibold text-[#0F172A]">
                      {ui.languageSettings.cardTitle}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">{ui.languageSettings.cardSubtitle}</p>
                  </div>
                </div>
                <span className="text-[11px] font-mono-tabular text-slate-400">
                  {ui.languageSettings.syncNote}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="settings-ui-language-select"
                    className="block text-xs font-medium text-[#0F172A]"
                  >
                    {ui.languageSettings.uiLanguageLabel}
                  </label>
                  <select
                    id="settings-ui-language-select"
                    data-testid="settings-ui-language-select"
                    value={uiLanguageDraft}
                    onChange={(e) => setUiLanguageDraft(e.target.value as SupportedLanguageCode)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {languages.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.nativeName} — {lang.englishName} ({lang.shortBadge})
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500">{ui.languageSettings.uiLanguageHint}</p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="settings-hud-language-select"
                    className="block text-xs font-medium text-[#0F172A]"
                  >
                    {ui.languageSettings.hudLanguageLabel}
                  </label>
                  <select
                    id="settings-hud-language-select"
                    data-testid="settings-hud-language-select"
                    value={hudLanguageDraft}
                    onChange={(e) => setHudLanguageDraft(e.target.value as SupportedLanguageCode)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {languages.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.nativeName} — {lang.englishName} ({lang.shortBadge})
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500">{ui.languageSettings.hudLanguageHint}</p>
                </div>
              </div>
            </section>

            {/* 2. HUD Display Options (All 6 core broadcast HUD preferences in one place) */}
            <HudDisplayOptionsPanel
              testIdPrefix="settings-"
              values={hudDisplayDraft}
              onChange={(patch) =>
                setHudDisplayDraft((prev) => ({
                  ...prev,
                  ...(patch as Partial<HudDisplayDraft>),
                }))
              }
            />

            {/* 2b. Open Overlay Companion Layers (Electron overlay=true only) */}
            <section
              data-testid="settings-overlay-companion-layers"
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">Open Overlay Companion Layers</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Choose which clickable floating panels appear in the desktop Open Overlay. Press{' '}
                    <span className="font-mono-tabular font-semibold text-slate-700">Alt+I</span> in-game to unlock the cursor, then{' '}
                    <span className="font-mono-tabular font-semibold text-slate-700">Esc</span> or click outside to return to CS:GO / CS2.
                  </p>
                </div>
                <span className="text-[10px] font-mono-tabular font-semibold uppercase tracking-wider text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                  Overlay Only
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <label className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-50 px-3.5 py-3 cursor-pointer transition-colors">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#0F172A]">Demo Speed Bar</div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Top-center <code className="font-mono-tabular text-slate-700">demo_timescale</code> presets, pause, and scroll-wheel speed control.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="settings-toggle-overlay-demo-speed"
                    checked={hudDisplayDraft.showOverlayDemoSpeed}
                    onChange={(e) =>
                      setHudDisplayDraft((prev) => ({
                        ...prev,
                        showOverlayDemoSpeed: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#0284C7] shrink-0 cursor-pointer"
                  />
                </label>

                <label className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-50 px-3.5 py-3 cursor-pointer transition-colors">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#0F172A]">OBS Companion Panel</div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Top-right Start/Stop Record, Start/Stop Stream, and instant replay buffer controls.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="settings-toggle-overlay-obs-companion"
                    checked={hudDisplayDraft.showOverlayObsCompanion}
                    onChange={(e) =>
                      setHudDisplayDraft((prev) => ({
                        ...prev,
                        showOverlayObsCompanion: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#0284C7] shrink-0 cursor-pointer"
                  />
                </label>
              </div>
            </section>

            {/* 3. Broadcast Connection, Active CS Version & Automation Defaults */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-[#0284C7]" />
                    <h2 className="text-sm font-semibold text-[#0F172A]">{gen.obsSourceTitle}</h2>
                  </div>
                  <span
                    data-testid="gsi-setup-health-badge"
                    className={`inline-flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold uppercase ${
                      gsiHealth === 'LIVE'
                        ? 'text-emerald-700'
                        : gsiHealth === 'IDLE'
                        ? 'text-amber-700'
                        : 'text-rose-700'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>{healthLabel}</span>
                  </span>
                </div>

                <div className="text-[11px] text-slate-500 font-mono-tabular tabular-nums border-y border-slate-100 py-2 flex flex-wrap items-center justify-between gap-2">
                  <span>{gen.socketLabel}: {socketStatus}</span>
                  <span>
                    {gsiLastPacketMs
                      ? `${gen.lastHeartbeatLabel}: ${new Date(gsiLastPacketMs).toLocaleTimeString()} (${gsiDebugLogs.length})`
                      : gen.awaitingHeartbeat}
                  </span>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="text-xs font-medium text-slate-600 mb-1">{gen.obsUrlLabel}</div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={gen.obsUrlLabel}
                        value={obsUrl}
                        className="flex-1 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono-tabular text-[#0F172A]"
                      />
                      <button
                        type="button"
                        onClick={copyObs}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-[#0F172A] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {copiedObs ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        <span>{copiedObs ? ui.common.copied : ui.common.copy}</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="gsi-socket-url" className="block text-xs font-medium text-slate-600 mb-1">
                      {gen.serverUrlLabel}
                    </label>
                    <input
                      id="gsi-socket-url"
                      type="url"
                      autoComplete="off"
                      spellCheck={false}
                      value={socketUrlDraft}
                      onChange={(e) => setSocketUrlDraft(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-md text-xs font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    />
                  </div>
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  {/* Active CS Version */}
                  <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Gamepad2 className="w-4 h-4 text-[#0284C7] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-500">{gen.activeGameLabel}</div>
                        <div className="text-sm font-semibold text-[#0F172A] truncate">
                          {activeCsVersionLabel}
                        </div>
                      </div>
                    </div>
                    {onOpenCsVersionModal && (
                      <button
                        type="button"
                        data-testid="settings-switch-cs-version-btn"
                        onClick={onOpenCsVersionModal}
                        className="px-3 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-[#0F172A] whitespace-nowrap cursor-pointer"
                      >
                        {gen.switchGameBtn}
                      </button>
                    )}
                  </div>

                  {/* Automation Defaults */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-[#0F172A]">{gen.automationTitle}</div>
                    <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={sharedPrefsDraft.autoRemoveBgOnUpload}
                        onChange={(e) =>
                          setSharedPrefsDraft((prev) => ({
                            ...prev,
                            autoRemoveBgOnUpload: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300 accent-[#0284C7]"
                      />
                      <span>{ui.settings.autoRemoveBgLabel}</span>
                    </label>
                    <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={sharedPrefsDraft.autoSyncSteamAvatars}
                        onChange={(e) =>
                          setSharedPrefsDraft((prev) => ({
                            ...prev,
                            autoSyncSteamAvatars: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300 accent-[#0284C7]"
                      />
                      <span>{gen.autoSyncAvatarsLabel}</span>
                    </label>
                    <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={sharedPrefsDraft.autoSyncLiveStatsToDb}
                        onChange={(e) =>
                          setSharedPrefsDraft((prev) => ({
                            ...prev,
                            autoSyncLiveStatsToDb: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300 accent-[#0284C7]"
                      />
                      <span>{gen.autoSyncStatsLabel}</span>
                    </label>
                    <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        data-testid="settings-spectator-switching-checkbox"
                        checked={sharedPrefsDraft.spectatorSwitchingEnabled}
                        onChange={(e) =>
                          setSharedPrefsDraft((prev) => ({
                            ...prev,
                            spectatorSwitchingEnabled: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300 accent-[#0284C7]"
                      />
                      <span>
                        {uiLanguage === 'zh'
                          ? '启用游戏内观战视角切换（POV / 观战快捷键）'
                          : 'Enable in-game spectator POV switching (POV / watch hotkeys)'}
                      </span>
                    </label>
                  </div>
                </div>

                {/* Factory Reset Row */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">{ui.settings.resetAllTitle}</span>
                  {!confirmReset ? (
                    <button
                      type="button"
                      data-testid="gsi-clear-all-data-btn"
                      onClick={() => setConfirmReset(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{ui.settings.resetAllBtn}</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="gsi-confirm-clear-all-data-btn"
                        onClick={() => {
                          void resetAllToDefaults();
                          setConfirmReset(false);
                        }}
                        className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white transition-colors cursor-pointer"
                      >
                        {ui.settings.confirmResetBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="px-3 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                      >
                        {ui.common.cancel}
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* TAB: HOTKEYS */}
        {activeSection === 'hotkeys' && <HotkeysSettingsPanel />}

        {/* TAB 2: SMART OBSERVER */}
        {activeSection === 'observer' && (
          <section
            data-testid="settings-section-observer"
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Crosshair className="w-4 h-4 text-[#0284C7]" />
                  <h2 className="text-sm font-semibold text-[#0F172A]">{ui.settings.observerTitle}</h2>
                  <span
                    data-testid="settings-observer-mode-badge"
                    className={`text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap ${
                      observerDraft.mode === 'AUTO'
                        ? 'text-emerald-700'
                        : observerDraft.mode === 'SUGGEST'
                        ? 'text-[#0284C7]'
                        : 'text-slate-400'
                    }`}
                  >
                    ·{' '}
                    {observerDraft.mode === 'AUTO'
                      ? ui.settings.observerModes.auto
                      : observerDraft.mode === 'SUGGEST'
                      ? ui.settings.observerModes.suggest
                      : ui.settings.observerModes.off}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {ui.settings.observerSubtitle} ·{' '}
                  <span className="font-mono text-slate-600">
                    {isCsgoLegacy ? 'CS:GO Legacy' : 'CS2'}
                  </span>{' '}
                  · <span className="font-medium text-slate-700">{decision.statusLabel}</span>
                </p>
              </div>

              <button
                type="button"
                data-testid="settings-disable-autodirector-btn"
                disabled={isSendingCommand}
                onClick={() => void handleTakeCameraControl()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-xs font-semibold text-[#0F172A] cursor-pointer whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5 text-[#0284C7]" />
                <span>{obs.takeControlNow}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Observer Mode Selector */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#0F172A]">{obs.observerModeLabel}</div>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 border border-slate-200">
                  {(
                    [
                      { id: 'OFF', label: ui.settings.observerModes.off },
                      { id: 'SUGGEST', label: ui.settings.observerModes.suggest },
                      { id: 'AUTO', label: ui.settings.observerModes.auto },
                    ] as ReadonlyArray<{ id: SmartObserverMode; label: string }>
                  ).map((item) => {
                    const active = observerDraft.mode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`settings-observer-mode-${item.id.toLowerCase()}`}
                        onClick={() => setObserverDraft((prev) => ({ ...prev, mode: item.id }))}
                        className={`px-2 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? item.id === 'AUTO'
                              ? 'bg-emerald-600 text-white shadow-xs'
                              : item.id === 'SUGGEST'
                              ? 'bg-[#0284C7] text-white shadow-xs'
                              : 'bg-[#0F172A] text-white shadow-xs'
                            : 'text-slate-600 hover:text-[#0F172A]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] font-mono text-slate-400">
                  {isCsgoLegacy ? 'spec_mode 4 · spec_player' : 'spec_autodirector 0 · spec_player'}
                </p>
              </div>

              {/* Style Presets */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0F172A]">{obs.directorPresetLabel}</span>
                  {observerDraft.preset === 'CUSTOM' && (
                    <span className="text-[10px] font-bold uppercase text-[#0284C7]">
                      {obs.customBadge}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {SMART_OBSERVER_STYLE_PRESETS.map((preset) => {
                    const active = observerDraft.preset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`settings-observer-preset-${preset.id.toLowerCase()}`}
                        title={preset.description}
                        onClick={() => handleApplyObserverPresetDraft(preset.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer text-left truncate ${
                          active
                            ? 'bg-[#0F172A] border-[#0F172A] text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Side Focus + Quick Automation Toggles */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#0F172A]">{obs.teamBiasOptionsLabel}</div>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 border border-slate-200">
                  {(
                    [
                      { id: 'BOTH', label: ui.settings.biasOptions.both },
                      { id: 'CT', label: ui.settings.biasOptions.ct },
                      { id: 'T', label: ui.settings.biasOptions.t },
                    ] as ReadonlyArray<{ id: SmartObserverFocusBias; label: string }>
                  ).map((opt) => {
                    const active = observerDraft.focusBias === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`settings-observer-bias-${opt.id.toLowerCase()}`}
                        onClick={() => setObserverDraft((prev) => ({ ...prev, focusBias: opt.id }))}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? opt.id === 'CT'
                              ? 'bg-[#0284C7] text-white'
                              : opt.id === 'T'
                              ? 'bg-[#D97706] text-white'
                              : 'bg-white text-[#0F172A] shadow-xs'
                            : 'text-slate-600 hover:text-[#0F172A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-1">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={observerDraft.cinematicFreezetime}
                      onChange={(e) =>
                        setObserverDraft((prev) => ({
                          ...prev,
                          cinematicFreezetime: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 accent-[#0284C7]"
                    />
                    <Video className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{obs.freezetimeCam}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={observerDraft.cinematicPause}
                      onChange={(e) =>
                        setObserverDraft((prev) => ({
                          ...prev,
                          cinematicPause: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 accent-[#0284C7]"
                    />
                    <Video className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{obs.matchPauseCam}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={observerDraft.cinematicStackCams}
                      onChange={(e) =>
                        setObserverDraft((prev) => ({
                          ...prev,
                          cinematicStackCams: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 accent-[#0284C7]"
                    />
                    <Video className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{obs.stackCams}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={observerDraft.autoXray}
                      onChange={(e) =>
                        setObserverDraft((prev) => ({
                          ...prev,
                          autoXray: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 accent-[#0284C7]"
                    />
                    <span className="truncate">{obs.autoXray}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={observerDraft.prioritizeUtilityThrows}
                      onChange={(e) =>
                        setObserverDraft((prev) => ({
                          ...prev,
                          prioritizeUtilityThrows: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 accent-[#0284C7]"
                    />
                    <span className="truncate">{obs.utilityThrows}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={observerDraft.enableCombatLock}
                      onChange={(e) =>
                        setObserverDraft((prev) => ({
                          ...prev,
                          enableCombatLock: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 accent-[#0284C7]"
                    />
                    <span className="truncate">{obs.combatLock}</span>
                  </label>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: ZERO-KEYBIND COMMAND BRIDGE */}
        {activeSection === 'bridge' && (
          <section
            data-testid="settings-section-bridge"
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-[#0284C7]" />
                  <span>{ui.settings.bridgeTitle}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{ui.settings.bridgeSubtitle}</p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {transportModeInput === 'NETCON' ? (
                  <>
                    <button
                      type="button"
                      data-testid="settings-copy-netcon-flag-btn"
                      onClick={() => void handleCopyNetconLaunchFlag(false)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-mono text-slate-700 cursor-pointer"
                    >
                      {copiedNetconFlag ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <span>{copiedNetconFlag ? ui.common.copied : `-netconport ${netconPortInput}`}</span>
                    </button>
                    {showCs2Ui && (
                      <button
                        type="button"
                        data-testid="settings-copy-tools-netcon-flag-btn"
                        onClick={() => void handleCopyNetconLaunchFlag(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-mono text-slate-700 cursor-pointer"
                      >
                        {copiedToolsNetconFlag ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        <span>
                          {copiedToolsNetconFlag ? ui.common.copied : `-tools -netconport ${netconPortInput}`}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="settings-test-netcon-btn"
                      onClick={() => void handleTestNetcon()}
                      disabled={isTestingNetcon}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Radio className={`w-3.5 h-3.5 ${isTestingNetcon ? 'animate-pulse' : ''}`} />
                      <span>{isTestingNetcon ? br.testing : ui.settings.testNetconBtn}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-testid="settings-test-rcon-btn"
                    onClick={() => void handleTestRcon()}
                    disabled={isTestingRcon}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Server className={`w-3.5 h-3.5 ${isTestingRcon ? 'animate-pulse' : ''}`} />
                    <span>{isTestingRcon ? br.testing : ui.settings.testRconBtn}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Transport Mode Switcher */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <button
                type="button"
                data-testid="settings-transport-netcon-btn"
                onClick={() => void handleSelectTransportMode('NETCON')}
                className={`text-left rounded-lg border px-3.5 py-3 transition-colors cursor-pointer ${
                  transportModeInput === 'NETCON'
                    ? 'border-[#0284C7] bg-sky-50/50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-[#0284C7]" />
                    {br.localNetconTitle}
                  </span>
                  <code className="text-[10px] font-mono text-slate-500">
                    127.0.0.1:{netconPortInput}
                  </code>
                </div>
              </button>

              <button
                type="button"
                data-testid="settings-transport-rcon-btn"
                onClick={() => void handleSelectTransportMode('SERVER_RCON')}
                className={`text-left rounded-lg border px-3.5 py-3 transition-colors cursor-pointer ${
                  transportModeInput === 'SERVER_RCON'
                    ? 'border-[#0284C7] bg-sky-50/50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
                    <Server className="w-3.5 h-3.5 text-[#0284C7]" />
                    {br.serverRconTitle}
                  </span>
                  <span className="text-[10px] font-mono text-emerald-700">VAC-Safe</span>
                </div>
              </button>
            </div>

            {/* Live Bridge Status Strip */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0 font-mono-tabular">
                  {bridgeStatus?.transportMode === 'SERVER_RCON' ? (
                    <span
                      data-testid="settings-netcon-status-badge"
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                        bridgeStatus?.rconConnected ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      <Server className="w-3.5 h-3.5" />
                      <span>
                        {bridgeStatus?.rconConnected ? br.rconReady : br.rconStandby} (
                        {bridgeStatus?.rconHost ?? '127.0.0.1'}:{bridgeStatus?.rconPort ?? 27015})
                      </span>
                    </span>
                  ) : (
                    <span
                      data-testid="settings-netcon-status-badge"
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                        bridgeStatus?.netconConnected ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>
                        {bridgeStatus?.netconConnected ? br.netconConnected : br.netconWaiting} (
                        {bridgeStatus?.netconHost ?? '127.0.0.1'}:{activePort})
                      </span>
                    </span>
                  )}
                  <span className="text-slate-300">|</span>
                  <span className="text-[11px] text-slate-600">
                    {br.transportLabel}:{' '}
                    <code className="font-mono text-[#0F172A]">
                      {bridgeStatus?.transportMode ?? 'NETCON'}
                    </code>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-[11px] text-slate-600">
                    {br.detectedGsiLabel}:{' '}
                    <code className="font-mono text-[#0F172A]">
                      {bridgeStatus?.detectedGameSource ?? 'UNKNOWN'}
                    </code>
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isSendingCommand}
                  onClick={() => void handleTakeCameraControl()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-[11px] font-semibold text-[#0F172A] cursor-pointer shrink-0"
                >
                  <Zap className="w-3 h-3 text-[#0284C7]" />
                  <span>{br.takeControl}</span>
                </button>
              </div>

              {bridgeStatus?.transportMode === 'SERVER_RCON'
                ? bridgeStatus?.rconLastError &&
                  !bridgeStatus?.rconConnected && (
                    <div className="text-[11px] text-amber-800 border-t border-slate-200/70 pt-1.5 font-mono truncate">
                      {bridgeStatus.rconLastError}
                    </div>
                  )
                : bridgeStatus?.netconLastError &&
                  !bridgeStatus?.netconConnected && (
                    <div className="text-[11px] text-amber-800 border-t border-slate-200/70 pt-1.5 font-mono truncate">
                      {bridgeStatus.netconLastError}
                    </div>
                  )}

              {commandLog[0] && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 border-t border-slate-200/70 pt-1.5 font-mono">
                  <span className="text-slate-400">→</span>
                  <code className="text-[#0F172A]">{commandLog[0].cmd}</code>
                </div>
              )}
            </div>

            {/* Bridge Settings Form */}
            <form onSubmit={handleSaveBridgeSettings} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3">
                <div className="lg:col-span-3">
                  <label
                    htmlFor="settings-target-game"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    {br.targetGameLabel}
                  </label>
                  <select
                    id="settings-target-game"
                    data-testid="settings-target-game-select"
                    value={
                      !showCsgoUi && targetGameInput === 'CSGO_LEGACY'
                        ? 'CS2'
                        : !showCs2Ui && targetGameInput === 'CS2'
                        ? 'CSGO_LEGACY'
                        : targetGameInput
                    }
                    onChange={(e) => setTargetGameInput(e.target.value as CommandBridgeTargetGame)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    <option value="AUTO">
                      Auto ({bridgeStatus?.detectedGameSource ?? 'GSI'})
                    </option>
                    {showCs2Ui && <option value="CS2">CS2 (spec_autodirector 0)</option>}
                    {showCsgoUi && <option value="CSGO_LEGACY">CS:GO Legacy (spec_mode 4)</option>}
                  </select>
                </div>

                {transportModeInput === 'NETCON' ? (
                  <div className="lg:col-span-2">
                    <label
                      htmlFor="settings-netcon-port"
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      {br.netconPortLabel}
                    </label>
                    <input
                      id="settings-netcon-port"
                      data-testid="settings-netcon-port-input"
                      type="number"
                      min={1}
                      max={65535}
                      value={netconPortInput}
                      onChange={(e) =>
                        setNetconPortInput(
                          Math.max(1, Math.min(65535, Math.round(Number(e.target.value) || 2121))),
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    />
                  </div>
                ) : (
                  <>
                    <div className="lg:col-span-2">
                      <label
                        htmlFor="settings-rcon-host"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        {br.rconHostLabel}
                      </label>
                      <input
                        id="settings-rcon-host"
                        data-testid="settings-rcon-host-input"
                        type="text"
                        placeholder="127.0.0.1"
                        value={rconHostInput}
                        onChange={(e) => setRconHostInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                      />
                    </div>
                    <div className="lg:col-span-2">
                      <label
                        htmlFor="settings-rcon-port"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        {br.rconPortLabel}
                      </label>
                      <input
                        id="settings-rcon-port"
                        data-testid="settings-rcon-port-input"
                        type="number"
                        min={1}
                        max={65535}
                        value={rconPortInput}
                        onChange={(e) =>
                          setRconPortInput(
                            Math.max(1, Math.min(65535, Math.round(Number(e.target.value) || 27015))),
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                      />
                    </div>
                  </>
                )}

                <div className="lg:col-span-3">
                  <label
                    htmlFor="settings-command-endpoint"
                    className="block text-[11px] font-medium text-slate-600 mb-1 truncate"
                    title={effectiveEndpointUrl}
                  >
                    {br.commandEndpointLabel}
                  </label>
                  <input
                    id="settings-command-endpoint"
                    type="url"
                    placeholder={effectiveEndpointUrl}
                    value={endpointInput}
                    onChange={(e) => setEndpointInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div className="lg:col-span-2">
                  <label
                    htmlFor="settings-min-interval"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    {br.dispatchDelayLabel}
                  </label>
                  <input
                    id="settings-min-interval"
                    type="number"
                    min={40}
                    max={2000}
                    step={10}
                    value={minIntervalInput}
                    onChange={(e) =>
                      setMinIntervalInput(Math.max(40, Math.min(2000, Number(e.target.value) || 60)))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                {transportModeInput === 'NETCON' && (
                  <div className="lg:col-span-2 flex items-end">
                    <button
                      type="submit"
                      data-testid="settings-save-bridge-btn"
                      disabled={isSavingBridge}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isSavingBridge ? br.saving : ui.settings.saveBridgeBtn}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Extended RCON Relay Fields */}
              {transportModeInput === 'SERVER_RCON' && (
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-4">
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="settings-rcon-password"
                          className="block text-[11px] font-medium text-slate-600"
                        >
                          {br.rconPasswordLabel}
                        </label>
                        {bridgeStatus?.rconPasswordConfigured && (
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-semibold text-emerald-700">
                              {ui.common.saved}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleClearRconPassword()}
                              className="text-[10px] text-rose-600 hover:underline cursor-pointer"
                            >
                              {ui.common.clear}
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="settings-rcon-password"
                          data-testid="settings-rcon-password-input"
                          type={showRconPassword ? 'text' : 'password'}
                          autoComplete="off"
                          value={rconPasswordInput}
                          onChange={(e) => setRconPasswordInput(e.target.value)}
                          placeholder={bridgeStatus?.rconPasswordConfigured ? '••••••••' : 'rcon_password'}
                          className="w-full pl-3 pr-9 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRconPassword((p) => !p)}
                          aria-label={showRconPassword ? ui.common.close : ui.common.open}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          {showRconPassword ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="md:col-span-4">
                      <label
                        htmlFor="settings-observer-steamid"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        {br.observerSteamIdLabel}{' '}
                        {bridgeStatus?.detectedObserverSteamId && (
                          <span className="text-[10px] font-mono text-emerald-700">
                            ({bridgeStatus.detectedObserverSteamId})
                          </span>
                        )}
                      </label>
                      <input
                        id="settings-observer-steamid"
                        data-testid="settings-observer-steamid-input"
                        type="text"
                        placeholder={bridgeStatus?.detectedObserverSteamId || '76561198...'}
                        value={observerSteamIdInput}
                        onChange={(e) => setObserverSteamIdInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label
                        htmlFor="settings-rcon-relay-cmd"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        {br.relayCmdLabel}
                      </label>
                      <input
                        id="settings-rcon-relay-cmd"
                        data-testid="settings-rcon-relay-cmd-input"
                        type="text"
                        value={rconRelayCommandInput}
                        onChange={(e) => setRconRelayCommandInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                      />
                    </div>

                    <div className="md:col-span-2 flex items-end">
                      <button
                        type="submit"
                        data-testid="settings-save-bridge-btn"
                        disabled={isSavingBridge}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSavingBridge ? br.saving : ui.settings.saveBridgeBtn}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-slate-500">
                    <span className="font-mono">StageXObserverRelay.cs (CounterStrikeSharp)</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowRelayPluginCode((v) => !v)}
                        className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                      >
                        {showRelayPluginCode ? br.hidePlugin : br.viewPlugin}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyRelayPlugin()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                      >
                        {copiedRelayPlugin ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedRelayPlugin ? ui.common.copied : br.copyPlugin}</span>
                      </button>
                    </div>
                  </div>

                  {showRelayPluginCode && (
                    <pre className="p-3 rounded-lg bg-[#0F172A] text-slate-100 font-mono text-[10px] leading-relaxed overflow-x-auto">
                      {STAGEX_CSSHARP_RELAY_PLUGIN_SOURCE}
                    </pre>
                  )}
                </div>
              )}

              {bridgeStatus?.tokenRequired && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-amber-900">
                    <KeyRound className="w-4 h-4 text-amber-700 shrink-0" />
                    <code className="font-mono font-semibold">CS2_COMMAND_TOKEN</code>
                  </div>
                  <div className="relative w-full sm:w-72">
                    <input
                      type={showToken ? 'text' : 'password'}
                      value={commandTokenDraft}
                      onChange={(e) => setCommandTokenDraft(e.target.value)}
                      placeholder="CS2_COMMAND_TOKEN"
                      autoComplete="off"
                      className="w-full pl-3 pr-9 py-1.5 rounded-md border border-amber-300 bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((prev) => !prev)}
                      aria-label={showToken ? ui.common.close : ui.common.open}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}

              {bridgeFeedback && (
                <div
                  data-testid="settings-bridge-feedback"
                  className={`text-xs px-3 py-2 rounded-lg border ${
                    bridgeFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {bridgeFeedback.text}
                </div>
              )}
            </form>
          </section>
        )}

        {/* TAB 4: CUSTOM KILLFEED */}
        {activeSection === 'killfeed' && (
          <section
            data-testid="settings-section-killfeed"
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
                  <Radio className="w-4 h-4 text-[#0284C7]" />
                  <span>{ui.settings.killfeedTitle}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{ui.settings.killfeedSubtitle}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void refreshKillfeedStatus()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{kf.refreshFeeds}</span>
                </button>
                <button
                  type="button"
                  data-testid="killfeed-enabled-toggle"
                  onClick={() => setKillfeedEnabledDraft((v) => !v)}
                  className={`px-3 py-1.5 rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    killfeedEnabledDraft
                      ? 'bg-[#0284C7] border-[#0284C7] text-white'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {killfeedEnabledDraft ? kf.engineActive : kf.enginePaused}
                </button>
              </div>
            </div>

            {/* Compact 5-Source Status Strip */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
              {/* Source 0: HLAE WebSocket */}
              <div className="p-3 rounded-lg border border-sky-200 bg-sky-50/40 space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-[#0F172A]">HLAE /mirv</span>
                  <span
                    className={`text-[10px] font-bold uppercase tabular-nums ${
                      killfeedStatus?.mirvConnected ? 'text-emerald-700' : 'text-[#0284C7]'
                    }`}
                  >
                    {killfeedStatus?.mirvConnected
                      ? `${kf.connected} (${killfeedStatus.mirvClientCount ?? 1})`
                      : kf.listening}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const textToCopy = isCs2ActiveForMirv
                          ? 'mirv_script_load "stagex_killfeed.js"'
                          : mirvPglCommandList.join('\n');
                        await navigator.clipboard.writeText(textToCopy);
                        setCopiedMirvCmds(true);
                        window.setTimeout(() => setCopiedMirvCmds(false), 1800);
                      } catch {
                        // ignore
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                  >
                    {copiedMirvCmds ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedMirvCmds ? ui.common.copied : ui.common.copy}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSendingMirvCmds}
                    onClick={() => void handleDispatchMirvSetup()}
                    className="px-2 py-1 rounded border border-sky-300 bg-white hover:bg-sky-50 disabled:opacity-60 text-[11px] font-semibold text-[#0284C7] cursor-pointer"
                  >
                    {isSendingMirvCmds ? kf.sending : kf.sendToGame}
                  </button>
                </div>
                <div className="text-[10px] font-mono text-slate-500 truncate tabular-nums">
                  {killfeedStatus?.mirvLastKillAtMs
                    ? new Date(killfeedStatus.mirvLastKillAtMs).toLocaleTimeString()
                    : mirvEndpointUrl}
                </div>
              </div>

              {/* Source 1: Console Log */}
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-[#0F172A]">-condebug</span>
                  <span
                    className={`text-[10px] font-bold uppercase tabular-nums ${
                      killfeedStatus?.consoleLogWatching
                        ? 'text-emerald-700'
                        : killfeedStatus?.config.consoleLogEnabled ?? true
                        ? 'text-amber-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {killfeedStatus?.consoleLogWatching
                      ? kf.tailing
                      : killfeedStatus?.config.consoleLogEnabled ?? true
                      ? kf.waitingFile
                      : ui.common.disabled}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText('-condebug');
                        setCopiedCondebugFlag(true);
                        window.setTimeout(() => setCopiedCondebugFlag(false), 1800);
                      } catch {
                        // ignore
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                  >
                    {copiedCondebugFlag ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>-condebug</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConsoleLogEnabledDraft((v) => !v)}
                    className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                  >
                    {consoleLogEnabledDraft ? kf.disableTailer : kf.enableTailer}
                  </button>
                </div>
                <div className="text-[10px] font-mono text-slate-500 truncate">console.log</div>
              </div>

              {/* Source 2: NetCon Stream */}
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-[#0F172A]">NetCon TCP</span>
                  <span
                    className={`text-[10px] font-bold uppercase tabular-nums ${
                      killfeedStatus?.netconConnected ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {killfeedStatus?.netconConnected
                      ? `:${killfeedStatus.netconPort}`
                      : `:${killfeedStatus?.netconPort ?? activePort}`}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-500 tabular-nums truncate">
                    {killfeedStatus?.netconLastKillAtMs
                      ? new Date(killfeedStatus.netconLastKillAtMs).toLocaleTimeString()
                      : '—'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setNetconAutoListenDraft((v) => !v)}
                    className="font-semibold text-[#0284C7] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {netconAutoListenDraft ? kf.autoListenOn : kf.autoListenOff}
                  </button>
                </div>
              </div>

              {/* Source 3: Server HTTP Logs */}
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-[#0F172A]">Server HTTP</span>
                  <span
                    className={`text-[10px] font-bold uppercase ${
                      killfeedStatus?.serverLogLastRxAtMs ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {killfeedStatus?.serverLogLastRxAtMs ? kf.receiving : kf.standby}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 truncate px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-mono text-[#0284C7]">
                    {serverLogConsoleCmd}
                  </code>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(serverLogConsoleCmd);
                        setCopiedServerLogCmd(true);
                        window.setTimeout(() => setCopiedServerLogCmd(false), 1800);
                      } catch {
                        // ignore
                      }
                    }}
                    className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer shrink-0"
                    title={ui.common.copy}
                  >
                    {copiedServerLogCmd ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
              </div>

              {/* Source 4: GSI Auto-Fallback */}
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-[#0F172A]">GSI Fallback</span>
                  <span
                    className={`text-[10px] font-bold uppercase ${
                      killfeedStatus?.gsiLastRxAtMs ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {killfeedStatus?.gsiLastRxAtMs ? kf.streaming : kf.standby}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {killfeedStatus?.gsiLastKillAtMs
                    ? new Date(killfeedStatus.gsiLastKillAtMs).toLocaleTimeString()
                    : 'POST /gsi'}
                </div>
              </div>
            </div>

            {/* Path & Timing Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-6 space-y-1">
                <label className="block text-[11px] font-medium text-slate-600">
                  {kf.consoleLogPathLabel}
                </label>
                <input
                  type="text"
                  data-testid="killfeed-console-log-path-input"
                  value={consoleLogPathInput}
                  onChange={(e) => setConsoleLogPathInput(e.target.value)}
                  placeholder={killfeedStatus?.activeConsoleLogPath || 'console.log'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
                {killfeedStatus?.activeConsoleLogPath && (
                  <p className="text-[10px] font-mono text-emerald-700 truncate">
                    {killfeedStatus.activeConsoleLogPath}
                  </p>
                )}
              </div>

              <div className="lg:col-span-2 space-y-1">
                <label className="block text-[11px] font-medium text-slate-600">
                  {kf.rowDurationLabel}
                </label>
                <input
                  type="number"
                  min={2000}
                  max={15000}
                  step={500}
                  value={entryDurationInput}
                  onChange={(e) => setEntryDurationInput(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div className="lg:col-span-2 space-y-1">
                <label className="block text-[11px] font-medium text-slate-600">
                  {kf.maxRowsLabel}
                </label>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={maxEntriesInput}
                  onChange={(e) => setMaxEntriesInput(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div className="lg:col-span-2">
                <button
                  type="button"
                  data-testid="killfeed-save-config-btn"
                  disabled={isSavingKillfeed}
                  onClick={() => void handleSaveKillfeedSettings()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingKillfeed ? br.saving : ui.settings.saveKillfeedBtn}</span>
                </button>
              </div>
            </div>

            {/* Test Presets + HUD Killfeed Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 mr-1 tabular-nums">
                  {interpolate(kf.testKillfeedLabel, { count: killfeedEvents.length })}
                </span>
                {(
                  [
                    { preset: 'AWP_TRICKSHOT', label: 'AWP' },
                    { preset: 'RIFLE_HEADSHOT', label: 'AK HS' },
                    { preset: 'FLASH_ASSIST', label: 'Flash' },
                    { preset: 'KNIFE', label: 'Knife' },
                    { preset: 'C4_SUICIDE', label: 'C4' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.preset}
                    type="button"
                    onClick={() => void triggerTestKillfeed(item.preset)}
                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-[#0F172A] cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void clearKillfeed()}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-rose-50 text-[11px] font-medium text-rose-700 cursor-pointer"
                >
                  {ui.common.clear}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleDispatchHudModeCmd('cl_drawhud 0', true)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                    overlayFlags.showKillfeed ?? true
                      ? 'bg-sky-50 border-[#0284C7] text-[#0284C7]'
                      : 'bg-white border-slate-200 text-slate-700'
                  }`}
                >
                  {kf.useCustomKillfeed}
                </button>
                <button
                  type="button"
                  data-testid="settings-killfeed-team-tags-toggle"
                  aria-pressed={hudDisplayDraft.showKillfeedTeamTags}
                  onClick={() =>
                    setHudDisplayDraft((prev) => ({
                      ...prev,
                      showKillfeedTeamTags: !prev.showKillfeedTeamTags,
                    }))
                  }
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                    hudDisplayDraft.showKillfeedTeamTags
                      ? 'bg-sky-50 border-[#0284C7] text-[#0284C7]'
                      : 'bg-white border-slate-200 text-slate-700'
                  }`}
                >
                  {interpolate(kf.teamTagsBeforeNames, {
                    state: hudDisplayDraft.showKillfeedTeamTags ? ui.common.on : ui.common.off,
                  })}
                </button>
                {showCs2Ui && (
                  <button
                    type="button"
                    onClick={() => void handleDispatchHudModeCmd('cl_drawhud_force_deathnotices -1', true)}
                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                  >
                    {kf.hideDeathnotices}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDispatchHudModeCmd('cl_draw_only_deathnotices 1', false)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                    !(overlayFlags.showKillfeed ?? true)
                      ? 'bg-amber-50 border-amber-500 text-amber-800'
                      : 'bg-white border-slate-200 text-slate-700'
                  }`}
                >
                  {kf.fallbackNative}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText('cl_draw_only_deathnotices 1');
                      setCopiedFallbackCmd(true);
                      window.setTimeout(() => setCopiedFallbackCmd(false), 1800);
                    } catch {
                      // ignore
                    }
                  }}
                  title="cl_draw_only_deathnotices 1"
                  className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 cursor-pointer"
                >
                  {copiedFallbackCmd ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {killfeedFeedback && (
              <div
                className={`text-xs px-3 py-2 rounded-lg border ${
                  killfeedFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {killfeedFeedback.text}
              </div>
            )}

            {killfeedStatus && killfeedStatus.recentRawLines.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-[#0F172A] text-slate-200 p-3 space-y-1 max-h-40 overflow-y-auto font-mono text-[11px]">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 pb-1">
                  {interpolate(kf.recentLogLines, { count: killfeedStatus.totalEventsParsed })}
                </div>
                {killfeedStatus.recentRawLines.slice(0, 8).map((entry, idx) => (
                  <div key={`${entry.timestampMs}-${idx}`} className="flex items-start gap-2 leading-snug">
                    <span className="shrink-0 text-slate-400 tabular-nums">[{entry.source}]</span>
                    <span className={entry.matched ? 'text-emerald-400 shrink-0' : 'text-slate-500 shrink-0'}>
                      {entry.matched ? 'KILL' : 'SKIP'}
                    </span>
                    <span className="truncate text-slate-200">{entry.line}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 5: GSI & API KEYS */}
        {activeSection === 'gsi' && (
          <div data-testid="settings-section-gsi">
            <GsiSetupTab
              onOpenWelcomeWizard={onOpenWelcomeWizard}
              removeBgKeyDraft={removeBgKeyDraft}
              onChangeRemoveBgKey={setRemoveBgKeyDraft}
              onRemoveBgKeySaved={(saved) => {
                setSavedRemoveBgKey(saved);
                setRemoveBgKeyDraft(saved);
              }}
              autoRemoveBgDraft={sharedPrefsDraft.autoRemoveBgOnUpload}
              onChangeAutoRemoveBg={(next) =>
                setSharedPrefsDraft((prev) => ({
                  ...prev,
                  autoRemoveBgOnUpload: next,
                }))
              }
            />
          </div>
        )}

        {/* TAB 6: DIAGNOSTICS */}
        {activeSection === 'diagnostics' && (
          <div data-testid="settings-section-diagnostics">
            <GsiDiagnosticConsole />
          </div>
        )}
      </div>

      {/* Unsaved Changes Confirmation Modal */}
      {pendingLeaveAction && (
        <div
          data-testid="settings-unsaved-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-unsaved-modal-title"
          className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4"
          onClick={() => {
            if (!isSavingAll) setPendingLeaveAction(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  id="settings-unsaved-modal-title"
                  className="text-sm font-semibold text-[#0F172A]"
                >
                  {saveBar.modalTitle}
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {saveBar.modalMessage}
                </p>
                <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  <span>{interpolate(saveBar.unsavedChanges, { count: dirtySummary.count })}</span>
                </div>
              </div>
            </div>

            {globalSaveFeedback?.type === 'error' && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {globalSaveFeedback.text}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                data-testid="settings-unsaved-stay-btn"
                disabled={isSavingAll}
                onClick={() => setPendingLeaveAction(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                {saveBar.stayBtn}
              </button>
              <button
                type="button"
                data-testid="settings-unsaved-discard-btn"
                disabled={isSavingAll}
                onClick={() => {
                  const action = pendingLeaveAction;
                  handleDiscardAllChanges();
                  setPendingLeaveAction(null);
                  action.run();
                }}
                className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-xs font-semibold text-rose-700 cursor-pointer"
              >
                {saveBar.discardAndLeaveBtn}
              </button>
              <button
                type="button"
                data-testid="settings-unsaved-save-btn"
                disabled={isSavingAll}
                onClick={async () => {
                  const action = pendingLeaveAction;
                  const ok = await handleSaveAllSettings();
                  if (ok) {
                    setPendingLeaveAction(null);
                    action.run();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
              >
                {isSavingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{isSavingAll ? saveBar.savingBtn : saveBar.saveAndLeaveBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
