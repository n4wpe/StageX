import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  FolderOpen,
  HardDrive,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useSmartObserver } from '../../context/SmartObserverContext';
import { useUiTranslation } from '../../context/LanguageContext';
import {
  browseServerDirectories,
  pickNativeServerDirectory,
  type DirectoryBrowseResult,
} from '../../services/cs2CommandClient';
import {
  applyHlaeNameOverrides,
  applyHlaeXray,
  exportHlaeCampathXml,
  exportHlaeCfgPreset,
  fetchHlaeReleases,
  fetchHlaeStatus,
  importHlaeCampathXml,
  installHlaeGsiConfig,
  installHlaeVersion,
  killVconsole2Process,
  launchHlaeForGame,
  pickHlaeExeNative,
  rescanHlaePaths,
  saveAndApplyHlaeToNetcon,
  saveHlaeConfig,
  sendHlaeCommands,
  type Cs2BuildVersion,
  type CsgoBuildVersion,
  type HlaeCampathConfig,
  type HlaeCampathKeyframe,
  type HlaeGameTarget,
  type HlaeLatestReleaseInfo,
  type HlaeNameOverrideEntry,
  type HlaeStatusResponse,
  type HlaeTargetGameSetting,
  type HlaeXrayConfig,
  type HlaeXrayMode,
  type RgbaColor,
} from '../../services/hlaeClient';
import {
  CS2_BUILD_PROFILES,
  CSGO_BUILD_PROFILES,
  CURATED_HLAE_RELEASES,
  getCs2BuildProfile,
  getCsgoBuildProfile,
  normalizeCs2BuildVersion,
  normalizeCsgoBuildVersion,
  resolveEffectiveHlaeGame,
} from '../../utils/stagexLogic';
import {
  KNOWN_WINDOWS_DRIVES,
  extractWindowsDrivePrefix,
  inferWindowsPathFromPickedFolder,
  inspectDirectoryHandle,
  isLinuxContainerPath,
  isRemoteCloudHost,
  pickLocalComputerFolder,
  replaceWindowsDrivePrefix,
  writeGsiConfigToLocalFolder,
  type LocalFolderPickResult,
  type LocalFolderVerification,
} from '../../utils/localFolderPicker';
import { buildGsiCfgContent } from '../../utils/gsiConfig';
import {
  AdminSubNav,
  usePersistedSubTab,
  type AdminSubNavItem,
} from '../shared/AdminSubNav';

type HlaeSectionId = 'setup' | 'xray' | 'names' | 'campath' | 'all';

const HLAE_SECTION_IDS: readonly HlaeSectionId[] = [
  'setup',
  'xray',
  'names',
  'campath',
  'all',
] as const;

function rgbaToHex(color: RgbaColor): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`;
}

function hexToRgb(hex: string, alpha: number): RgbaColor {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return { r: 96, g: 182, b: 255, a: alpha };
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return {
    r: Number.isFinite(r) ? r : 96,
    g: Number.isFinite(g) ? g : 182,
    b: Number.isFinite(b) ? b : 255,
    a: alpha,
  };
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function HlaePage() {
  const {
    live,
    players: directoryPlayers,
    hydratedTeamA,
    hydratedTeamB,
    preferredCsVersion,
    showCs2Ui,
    showCsgoUi,
  } = useStageX();
  const {
    config: observerConfig,
    commandToken,
    bridgeStatus,
    testNetconConnection,
  } = useSmartObserver();
  const { ui, tr } = useUiTranslation();

  const [activeSection, setActiveSection] = usePersistedSubTab<HlaeSectionId>(
    'hlae_v1',
    HLAE_SECTION_IDS,
    'setup',
  );

  const [status, setStatus] = useState<HlaeStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isTestingNetcon, setIsTestingNetcon] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Setup & Install local drafts
  const [hlaeDirInput, setHlaeDirInput] = useState('');
  const [cs2ExeInput, setCs2ExeInput] = useState('');
  const [csgoExeInput, setCsgoExeInput] = useState('');
  const [targetGameDraft, setTargetGameDraft] = useState<HlaeTargetGameSetting>('AUTO');
  const [cs2BuildDraft, setCs2BuildDraft] = useState<Cs2BuildVersion>('CS2_LATEST');
  const [csgoBuildDraft, setCsgoBuildDraft] = useState<CsgoBuildVersion>('CSGO_2023_LEGACY');
  const [selectedReleaseTagDraft, setSelectedReleaseTagDraft] = useState<string>('');
  const [customTagMode, setCustomTagMode] = useState(false);
  const [customReleaseTagInput, setCustomReleaseTagInput] = useState('');
  const [launchArgsDraft, setLaunchArgsDraft] = useState({
    customLoader: true,
    noGui: false,
    autoStart: true,
    steam: true,
    insecure: true,
    tools: true,
    autoKillVconsole2: true,
    console: true,
    netconPort: 2121,
    extraArgs: '',
  });
  const [isScanning, setIsScanning] = useState(false);
  const [isCheckingRelease, setIsCheckingRelease] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [syncingGsiGame, setSyncingGsiGame] = useState<HlaeGameTarget | null>(null);
  const [launchingGame, setLaunchingGame] = useState<HlaeGameTarget | null>(null);
  const [isKillingVconsole2, setIsKillingVconsole2] = useState(false);
  const [isSavingPaths, setIsSavingPaths] = useState(false);
  const [copiedLaunchGame, setCopiedLaunchGame] = useState<HlaeGameTarget | null>(null);

  // Built-in directory browser drawer (server fallback for local installs)
  const [dirBrowserOpen, setDirBrowserOpen] = useState(false);
  const [dirBrowserTarget, setDirBrowserTarget] = useState<'hlae' | 'cs2' | 'csgo'>('hlae');
  const [dirBrowserData, setDirBrowserData] = useState<DirectoryBrowseResult | null>(null);
  const [isLoadingBrowser, setIsLoadingBrowser] = useState(false);

  // Client-side "My Computer" folder picker & verification state (works when hosted in cloud)
  const [localBrowserOpen, setLocalBrowserOpen] = useState(false);
  const [localBrowserTarget, setLocalBrowserTarget] = useState<'hlae' | 'cs2' | 'csgo'>('hlae');
  const [localBrowserState, setLocalBrowserState] = useState<LocalFolderPickResult | null>(null);
  const [localPathDraft, setLocalPathDraft] = useState('');
  const [localHandleStack, setLocalHandleStack] = useState<
    Array<{ name: string; handle: FileSystemDirectoryHandle }>
  >([]);
  const [isNavigatingLocal, setIsNavigatingLocal] = useState(false);
  const [localVerifications, setLocalVerifications] = useState<{
    hlae?: LocalFolderVerification;
    cs2?: LocalFolderVerification;
    csgo?: LocalFolderVerification;
  }>({});

  // X-Ray local draft
  const [xrayDraft, setXrayDraft] = useState<HlaeXrayConfig>({
    mode: 'BOTH',
    useCustomColors: false,
    ctColor: { r: 96, g: 182, b: 255, a: 255 },
    tColor: { r: 245, g: 168, b: 64, a: 255 },
    selectedPlayerGlow: 1,
    silentFactor: 0.4,
  });
  const [isApplyingXray, setIsApplyingXray] = useState(false);
  const [copiedXray, setCopiedXray] = useState(false);

  // Name Overrides local draft
  const [nameOverrides, setNameOverrides] = useState<HlaeNameOverrideEntry[]>([]);
  const [newOverrideMatchBy, setNewOverrideMatchBy] = useState<'xuid' | 'userId'>('xuid');
  const [newOverrideId, setNewOverrideId] = useState('');
  const [newOverrideOrigName, setNewOverrideOrigName] = useState('');
  const [newOverrideNewName, setNewOverrideNewName] = useState('');
  const [isApplyingNames, setIsApplyingNames] = useState(false);
  const [copiedNames, setCopiedNames] = useState(false);
  const [nextCopyNameIndex, setNextCopyNameIndex] = useState(0);
  const [lastCopiedStepLabel, setLastCopiedStepLabel] = useState<string | null>(null);

  // Campath Studio local draft
  const [campathDraft, setCampathDraft] = useState<HlaeCampathConfig>({
    enabled: true,
    drawEnabled: true,
    drawKeyframes: true,
    campathFilename: 'stagex_campath.xml',
    keyframes: [],
  });
  const [quickCoordsInput, setQuickCoordsInput] = useState('');
  const [isSendingCampath, setIsSendingCampath] = useState(false);
  const [xmlImportOpen, setXmlImportOpen] = useState(false);
  const [xmlImportText, setXmlImportText] = useState('');
  const xmlFileInputRef = useRef<HTMLInputElement | null>(null);

  const apiOpts = useMemo(
    () => ({
      endpointUrl: observerConfig.commandEndpoint,
      token: commandToken,
    }),
    [observerConfig.commandEndpoint, commandToken],
  );

  const hydrateFromStatus = useCallback((next: HlaeStatusResponse) => {
    setStatus(next);
    const rawHlaeDir = next.config.hlaeDir || next.resolved.installDir || '';
    const cleanedHlaeDir =
      !next.windowsHost && isLinuxContainerPath(rawHlaeDir)
        ? 'C:\\Program Files (x86)\\HLAE'
        : rawHlaeDir;
    setHlaeDirInput(cleanedHlaeDir);
    setCs2ExeInput(next.config.cs2ExePath || next.resolved.cs2ExePath || '');
    setCsgoExeInput(next.config.csgoExePath || next.resolved.csgoExePath || '');
    setTargetGameDraft(next.config.targetGame ?? 'AUTO');
    setCs2BuildDraft(normalizeCs2BuildVersion(next.config.cs2Build));
    setCsgoBuildDraft(normalizeCsgoBuildVersion(next.config.csgoBuild));
    const persistedTag = (next.config.selectedReleaseTag ?? '').trim();
    setSelectedReleaseTagDraft(persistedTag);
    if (persistedTag) {
      const knownTags = new Set<string>([
        ...(next.availableReleases ?? []).map((r) => r.tagName.toLowerCase()),
        ...CURATED_HLAE_RELEASES.map((p) => p.tagName.toLowerCase()),
      ]);
      if (!knownTags.has(persistedTag.toLowerCase())) {
        setCustomTagMode(true);
        setCustomReleaseTagInput(persistedTag);
      } else {
        setCustomTagMode(false);
      }
    }
    setLaunchArgsDraft({
      ...next.config.launchArgs,
      steam: next.config.launchArgs.steam !== false,
      insecure: next.config.launchArgs.insecure !== false,
      tools: next.config.launchArgs.tools !== false,
      autoKillVconsole2: next.config.launchArgs.autoKillVconsole2 !== false,
    });
    setXrayDraft(next.config.xray);
    setNameOverrides(next.config.nameOverrides);
    setCampathDraft(next.config.campath);
  }, []);

  const detectedGame =
    live.gameSource !== 'UNKNOWN'
      ? live.gameSource
      : status?.detectedGameSource ?? 'UNKNOWN';
  const effectiveGame = useMemo(
    () =>
      preferredCsVersion === 'CS2' || preferredCsVersion === 'CSGO_LEGACY'
        ? preferredCsVersion
        : resolveEffectiveHlaeGame(targetGameDraft, detectedGame, bridgeStatus?.targetGame),
    [preferredCsVersion, targetGameDraft, detectedGame, bridgeStatus?.targetGame],
  );
  const isCsgoEffective = effectiveGame === 'CSGO_LEGACY';
  const effectiveGameLabel = isCsgoEffective ? 'CS:GO Legacy' : 'CS2';

  const refreshStatus = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetchHlaeStatus(apiOpts);
      if (res) hydrateFromStatus(res);
    } finally {
      setIsLoading(false);
    }
  }, [apiOpts, hydrateFromStatus]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (preferredCsVersion === 'CS2' || preferredCsVersion === 'CSGO_LEGACY') {
      setTargetGameDraft(preferredCsVersion);
    }
  }, [preferredCsVersion]);

  useEffect(() => {
    if (!feedback) return;
    const id = window.setTimeout(() => setFeedback(null), 6500);
    return () => window.clearTimeout(id);
  }, [feedback]);

  const handleRescan = async () => {
    setIsScanning(true);
    try {
      const res = await rescanHlaePaths(apiOpts);
      if (res) {
        hydrateFromStatus(res);
        setFeedback({
          kind: 'ok',
          text: res.resolved.exeExists
            ? `Detected HLAE at ${res.resolved.installDir}`
            : `Scan complete: ${res.detectedInstallations.length} candidate path(s) checked.`,
        });
      }
    } finally {
      setIsScanning(false);
    }
  };

  const activeReleaseTagToInstall = customTagMode
    ? customReleaseTagInput.trim()
    : selectedReleaseTagDraft.trim();

  const handleSaveSetup = async (
    overrideHlaeDir?: string,
    overrideCs2Exe?: string,
    overrideCsgoExe?: string,
  ) => {
    setIsSavingPaths(true);
    try {
      const res = await saveHlaeConfig(
        {
          hlaeDir: overrideHlaeDir !== undefined ? overrideHlaeDir : hlaeDirInput.trim(),
          cs2ExePath: overrideCs2Exe !== undefined ? overrideCs2Exe : cs2ExeInput.trim(),
          csgoExePath: overrideCsgoExe !== undefined ? overrideCsgoExe : csgoExeInput.trim(),
          targetGame: targetGameDraft,
          cs2Build: cs2BuildDraft,
          csgoBuild: csgoBuildDraft,
          selectedReleaseTag: activeReleaseTagToInstall,
          launchArgs: launchArgsDraft,
        },
        apiOpts,
      );
      if (res.ok && res.status) {
        hydrateFromStatus(res.status);
        setFeedback({ kind: 'ok', text: 'HLAE paths & launch flags saved.' });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'Failed to save HLAE configuration.' });
      }
    } finally {
      setIsSavingPaths(false);
    }
  };

  const handleCs2BuildChange = async (nextBuild: Cs2BuildVersion) => {
    setCs2BuildDraft(nextBuild);
    const profile = getCs2BuildProfile(nextBuild);
    const res = await saveHlaeConfig({ cs2Build: nextBuild }, apiOpts);
    if (res.ok && res.status) {
      hydrateFromStatus(res.status);
      setFeedback({
        kind: 'ok',
        text: `CS2 build profile set to ${profile.shortLabel} (Recommended HLAE ${profile.recommendedHlaeTag}).`,
      });
    } else if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Failed to update CS2 build version.' });
    }
  };

  const handleCsgoBuildChange = async (nextBuild: CsgoBuildVersion) => {
    setCsgoBuildDraft(nextBuild);
    const profile = getCsgoBuildProfile(nextBuild);
    const res = await saveHlaeConfig({ csgoBuild: nextBuild }, apiOpts);
    if (res.ok && res.status) {
      hydrateFromStatus(res.status);
      setFeedback({
        kind: 'ok',
        text: `CS:GO build profile set to ${profile.shortLabel} (Recommended HLAE ${profile.recommendedHlaeTag}).`,
      });
    } else if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Failed to update CS:GO build version.' });
    }
  };

  const handleSelectReleaseTag = async (nextValue: string) => {
    if (nextValue === '__CUSTOM__') {
      setCustomTagMode(true);
      return;
    }
    setCustomTagMode(false);
    setSelectedReleaseTagDraft(nextValue);
    const res = await saveHlaeConfig({ selectedReleaseTag: nextValue }, apiOpts);
    if (res.ok && res.status) {
      hydrateFromStatus(res.status);
    } else if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Invalid release tag.' });
    }
  };

  const handleTargetGameChange = async (nextTarget: HlaeTargetGameSetting) => {
    setTargetGameDraft(nextTarget);
    const res = await saveHlaeConfig({ targetGame: nextTarget }, apiOpts);
    if (res.ok && res.status) {
      hydrateFromStatus(res.status);
      setFeedback({
        kind: 'ok',
        text:
          nextTarget === 'AUTO'
            ? `HLAE command target set to Auto (${res.status.effectiveGame === 'CSGO_LEGACY' ? 'CS:GO Legacy' : 'CS2'} active).`
            : `HLAE command target locked to ${nextTarget === 'CSGO_LEGACY' ? 'CS:GO Legacy (AfxHookSource)' : 'CS2 (AfxHookSource2)'}.`,
      });
    } else if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Failed to update HLAE target game.' });
    }
  };

  const handleSaveAndSendToNetcon = async () => {
    setIsSavingPaths(true);
    try {
      const res = await saveAndApplyHlaeToNetcon(
        {
          hlaeDir: hlaeDirInput.trim(),
          cs2ExePath: cs2ExeInput.trim(),
          csgoExePath: csgoExeInput.trim(),
          targetGame: targetGameDraft,
          cs2Build: cs2BuildDraft,
          csgoBuild: csgoBuildDraft,
          selectedReleaseTag: activeReleaseTagToInstall,
          launchArgs: launchArgsDraft,
          xray: xrayDraft,
          nameOverrides,
          campath: campathDraft,
        },
        apiOpts,
      );
      if (!res.ok) {
        setFeedback({ kind: 'err', text: res.error || 'Failed to save HLAE configuration.' });
        return;
      }
      if (res.status) hydrateFromStatus(res.status);
      if (res.netconOk) {
        setFeedback({
          kind: 'ok',
          text: `Saved & sent ${res.commandCount ?? 0} HLAE command(s) straight to NetCon${
            res.keypressDetail ? ` (${res.keypressDetail})` : ''
          }.`,
        });
      } else {
        setFeedback({
          kind: 'err',
          text: `Settings saved, but NetCon dispatch failed: ${res.error || 'CS2/CS:GO NetCon unreachable.'}`,
        });
      }
    } finally {
      setIsSavingPaths(false);
    }
  };

  const openDirBrowserAt = async (target: 'hlae' | 'cs2' | 'csgo', initialDir?: string) => {
    setLocalBrowserOpen(false);
    setDirBrowserTarget(target);
    setDirBrowserOpen(true);
    setIsLoadingBrowser(true);
    try {
      const res = await browseServerDirectories(initialDir, apiOpts);
      setDirBrowserData(res);
    } finally {
      setIsLoadingBrowser(false);
    }
  };

  const applyLocalPickedFolder = useCallback(
    async (
      kind: 'hlae' | 'cs2' | 'csgo',
      chosenPath: string,
      verification: LocalFolderVerification,
    ) => {
      const trimmed = chosenPath.trim();
      if (!trimmed) return;
      setLocalVerifications((prev) => ({ ...prev, [kind]: verification }));
      if (kind === 'hlae') {
        const cleanDir = trimmed.toLowerCase().endsWith('.exe')
          ? trimmed.replace(/[\\/][^\\/]+$/, '')
          : trimmed;
        setHlaeDirInput(cleanDir);
        await handleSaveSetup(cleanDir, undefined, undefined);
      } else if (kind === 'csgo') {
        setCsgoExeInput(trimmed);
        await handleSaveSetup(undefined, undefined, trimmed);
      } else {
        setCs2ExeInput(trimmed);
        await handleSaveSetup(undefined, trimmed, undefined);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hlaeDirInput, cs2ExeInput, csgoExeInput, targetGameDraft, cs2BuildDraft, csgoBuildDraft, launchArgsDraft],
  );

  const openLocalComputerPicker = async (kind: 'hlae' | 'cs2' | 'csgo') => {
    const currentVal =
      kind === 'hlae' ? hlaeDirInput : kind === 'csgo' ? csgoExeInput : cs2ExeInput;
    const picked = await pickLocalComputerFolder(kind, currentVal);
    if (picked.cancelled) return;
    if (!picked.ok) {
      setFeedback({
        kind: 'err',
        text: picked.error || 'Could not open your computer folder browser.',
      });
      return;
    }
    setDirBrowserOpen(false);
    setLocalBrowserTarget(kind);
    setLocalBrowserState(picked);
    setLocalPathDraft(picked.suggestedPath);
    setLocalHandleStack(
      picked.rootHandle ? [{ name: picked.folderName, handle: picked.rootHandle }] : [],
    );
    setLocalBrowserOpen(true);
    setLocalVerifications((prev) => ({ ...prev, [kind]: picked.verification }));

    // Auto-apply immediately if the target executable/DLL was clearly found inside the picked folder
    const autoVerified =
      (kind === 'hlae' && picked.verification.hlaeExeFound) ||
      (kind === 'cs2' && picked.verification.cs2ExeFound) ||
      (kind === 'csgo' && picked.verification.csgoExeFound);
    if (autoVerified) {
      await applyLocalPickedFolder(kind, picked.suggestedPath, picked.verification);
      setFeedback({
        kind: 'ok',
        text: `Folder "${picked.folderName}" verified from your computer. Confirm the drive letter below if needed.`,
      });
    } else {
      setFeedback({
        kind: 'ok',
        text: `Opened "${picked.folderName}" from your computer. Browse subfolders or confirm the full path below.`,
      });
    }
  };

  const navigateLocalHandle = async (
    nextStack: Array<{ name: string; handle: FileSystemDirectoryHandle }>,
  ) => {
    const active = nextStack[nextStack.length - 1];
    if (!active || !localBrowserState) return;
    setIsNavigatingLocal(true);
    try {
      const { subfolders, verification } = await inspectDirectoryHandle(
        active.handle,
        localBrowserTarget,
      );
      const rootName = nextStack[0].name;
      const relSegments = nextStack.slice(1).map((entry) => entry.name);
      const currentDrive = extractWindowsDrivePrefix(localPathDraft);
      const nextSuggested = inferWindowsPathFromPickedFolder({
        kind: localBrowserTarget,
        rootFolderName: rootName,
        relativeSegments: relSegments,
        verification,
        existingPath: localPathDraft,
        driveLetter: currentDrive,
      });
      setLocalHandleStack(nextStack);
      setLocalPathDraft(nextSuggested);
      setLocalBrowserState({
        ...localBrowserState,
        relativeSegments: relSegments,
        suggestedPath: nextSuggested,
        subfolders,
        currentHandle: active.handle,
        verification,
      });
      setLocalVerifications((prev) => ({ ...prev, [localBrowserTarget]: verification }));
    } finally {
      setIsNavigatingLocal(false);
    }
  };

  const handlePickExeOrBrowse = async (kind: 'hlae' | 'cs2' | 'csgo') => {
    const preferClientComputerPicker = isRemoteCloudHost() || status?.windowsHost === false;
    if (preferClientComputerPicker) {
      await openLocalComputerPicker(kind);
      return;
    }

    const initialDir =
      kind === 'hlae'
        ? hlaeDirInput.trim() || undefined
        : kind === 'csgo'
        ? csgoExeInput.trim().replace(/[\\/][^\\/]+$/, '') || undefined
        : cs2ExeInput.trim().replace(/[\\/][^\\/]+$/, '') || undefined;
    const exeRes = await pickHlaeExeNative(kind, initialDir, apiOpts);
    if (exeRes.ok && exeRes.path) {
      if (kind === 'hlae') {
        const dir = exeRes.path.toLowerCase().endsWith('.exe')
          ? exeRes.path.replace(/[\\/][^\\/]+$/, '')
          : exeRes.path;
        setHlaeDirInput(dir);
        await handleSaveSetup(dir, undefined, undefined);
      } else if (kind === 'csgo') {
        setCsgoExeInput(exeRes.path);
        await handleSaveSetup(undefined, undefined, exeRes.path);
      } else {
        setCs2ExeInput(exeRes.path);
        await handleSaveSetup(undefined, exeRes.path, undefined);
      }
      return;
    }
    if (exeRes.unsupported) {
      await openLocalComputerPicker(kind);
      return;
    }
    if (!exeRes.cancelled && exeRes.error) {
      setFeedback({ kind: 'err', text: exeRes.error });
    }
  };

  const handleCheckReleases = async () => {
    setIsCheckingRelease(true);
    try {
      const res = await fetchHlaeReleases(apiOpts);
      if (res.ok) {
        if (res.status) hydrateFromStatus(res.status);
        const latest = res.latest ?? res.releases?.[0];
        setFeedback({
          kind: 'ok',
          text: latest
            ? `Loaded ${res.releases?.length ?? 0} HLAE release(s). Latest: ${latest.tagName} (${(
                latest.assetSizeBytes /
                (1024 * 1024)
              ).toFixed(1)} MB)`
            : `Loaded ${res.releases?.length ?? 0} HLAE release(s).`,
        });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'Could not reach GitHub releases.' });
      }
    } finally {
      setIsCheckingRelease(false);
    }
  };

  const handleInstallSelected = async () => {
    if (isInstalling) return;
    setIsInstalling(true);
    try {
      const target = hlaeDirInput.trim() || status?.managedInstallDir || '';
      const res = await installHlaeVersion(target, activeReleaseTagToInstall, apiOpts);
      if (res.ok && res.status) {
        hydrateFromStatus(res.status);
        setFeedback({
          kind: 'ok',
          text: `Installed HLAE ${res.release?.tagName ?? ''} (${res.extractedCount ?? 0} files) into ${res.installDir}`,
        });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'HLAE installation failed.' });
      }
    } finally {
      setIsInstalling(false);
    }
  };

  const handleSyncGsiConfig = async (game: HlaeGameTarget) => {
    setSyncingGsiGame(game);
    try {
      const localVerification = game === 'CSGO_LEGACY' ? localVerifications.csgo : localVerifications.cs2;
      const label = game === 'CSGO_LEGACY' ? 'CS:GO Legacy' : 'CS2';

      // If the user picked their local CS2/CS:GO folder via File System Access API, write directly to their PC!
      if (localVerification?.cfgDirHandle) {
        const origin =
          typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';
        const cfgContent = buildGsiCfgContent(game, origin);
        const writeRes = await writeGsiConfigToLocalFolder(
          localVerification.cfgDirHandle,
          cfgContent,
        );
        if (writeRes.ok) {
          setFeedback({
            kind: 'ok',
            text: `Wrote ${label} gamestate_integration_stagex.cfg directly to your PC's cfg folder (${origin}/gsi).`,
          });
          return;
        }
      }

      if (isRemoteCloudHost() || status?.windowsHost === false) {
        const origin =
          typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';
        const cfgContent = buildGsiCfgContent(game, origin);
        downloadTextFile('gamestate_integration_stagex.cfg', cfgContent);
        setFeedback({
          kind: 'ok',
          text: `Downloaded ${label} gamestate_integration_stagex.cfg — place it in your ${
            game === 'CSGO_LEGACY' ? 'csgo/cfg/' : 'game/csgo/cfg/'
          } folder.`,
        });
        return;
      }

      await handleSaveSetup();
      const res = await installHlaeGsiConfig(game, apiOpts);
      if (res.ok) {
        if (res.status) hydrateFromStatus(res.status);
        setFeedback({
          kind: 'ok',
          text: `Synced ${label} gamestate_integration_stagex.cfg (${res.uri ?? ''}).`,
        });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'Failed to sync GSI config.' });
      }
    } finally {
      setSyncingGsiGame(null);
    }
  };

  const handleLaunchHlae = async (game: HlaeGameTarget) => {
    setLaunchingGame(game);
    try {
      await handleSaveSetup();
      const res = await launchHlaeForGame(game, apiOpts);
      if (res.status) hydrateFromStatus(res.status);
      const label = game === 'CSGO_LEGACY' ? 'CS:GO Legacy' : 'CS2';
      const hookName = game === 'CSGO_LEGACY' ? 'AfxHookSource' : 'AfxHookSource2';
      const kfSourceLabel =
        res.killfeedSourceCommands && res.killfeedSourceCommands.length > 0
          ? game === 'CSGO_LEGACY'
            ? ' + mirv_pgl killfeed'
            : ' + stagex_killfeed.js'
          : '';
      const vconsoleNote = res.vconsole2AutoKillScheduled ? ' + auto-kill vconsole2.exe' : '';
      setFeedback({
        kind: res.ok ? 'ok' : 'err',
        text: res.ok
          ? res.gsiSynced
            ? `Synced ${label} GSI .cfg and launched ${label} with HLAE (startup cvars${kfSourceLabel}${vconsoleNote} + NetCon queued).`
            : `Launched ${label} with HLAE ${hookName} (startup cvars${kfSourceLabel}${vconsoleNote} + NetCon queued).`
          : res.error || `Failed to launch ${label} with HLAE.`,
      });
    } finally {
      setLaunchingGame(null);
    }
  };

  const handleKillVconsole2 = async () => {
    setIsKillingVconsole2(true);
    try {
      const res = await killVconsole2Process(apiOpts);
      setFeedback({
        kind: res.ok ? 'ok' : 'err',
        text: res.ok
          ? res.killed
            ? tr(
                'Closed vconsole2.exe — CS2 in-game console restored (-tools / -netconport remains active).',
                '已关闭 vconsole2.exe — 已恢复 CS2 游戏内控制台（-tools / -netconport 保持生效）。',
              )
            : tr('vconsole2.exe is not currently running.', '当前未检测到 vconsole2.exe 进程。')
          : res.error || tr('Failed to close vconsole2.exe.', '关闭 vconsole2.exe 失败。'),
      });
    } finally {
      setIsKillingVconsole2(false);
    }
  };

  const handleExportCfg = async () => {
    const res = await exportHlaeCfgPreset(apiOpts);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Failed to export CFG preset.' });
      return;
    }
    if (res.cfgContent) {
      downloadTextFile('stagex_hlae.cfg', res.cfgContent);
    }
    setFeedback({
      kind: 'ok',
      text: res.writtenToDisk
        ? `Saved stagex_hlae.cfg to ${res.filePath} and downloaded copy.`
        : `Downloaded stagex_hlae.cfg (copy it into ${
            isCsgoEffective ? 'CS:GO csgo/cfg/' : 'CS2 game/csgo/cfg/'
          }).`,
    });
  };

  // X-Ray Actions
  const handleSelectXrayMode = async (mode: HlaeXrayMode, autoDispatch = false) => {
    const next: HlaeXrayConfig = {
      ...xrayDraft,
      mode,
    };
    setXrayDraft(next);
    if (autoDispatch) {
      setIsApplyingXray(true);
      try {
        const res = await applyHlaeXray(next, apiOpts);
        if (res.status) hydrateFromStatus(res.status);
        setFeedback({
          kind: res.ok ? 'ok' : 'err',
          text: res.ok
            ? `Applied X-Ray mode "${mode}" via NetCon.`
            : res.error || 'Saved preset (NetCon offline).',
        });
      } finally {
        setIsApplyingXray(false);
      }
    } else {
      const saved = await saveHlaeConfig({ xray: next }, apiOpts);
      if (saved.ok && saved.status) setStatus(saved.status);
    }
  };

  const handleApplyXray = async () => {
    setIsApplyingXray(true);
    try {
      const res = await applyHlaeXray(xrayDraft, apiOpts);
      if (res.status) hydrateFromStatus(res.status);
      setFeedback({
        kind: res.ok ? 'ok' : 'err',
        text: res.ok
          ? res.keypressDetail || `X-Ray commands sent to ${effectiveGameLabel}/HLAE.`
          : res.error || 'NetCon unreachable — preset saved and ready in CFG.',
      });
    } finally {
      setIsApplyingXray(false);
    }
  };

  // Name Override Actions
  const handleSyncRosterNames = async () => {
    const mergedMap = new Map<string, HlaeNameOverrideEntry>();
    for (const existing of nameOverrides) {
      mergedMap.set(`${existing.matchBy}:${existing.identifier}`, existing);
    }

    const pushCandidate = (
      steamId64: string,
      originalName: string,
      aliasName: string,
      teamSide: 'CT' | 'T' | '',
    ) => {
      const cleanId = (steamId64 || '').trim();
      if (!/^\d{17}$/.test(cleanId)) return;
      const key = `xuid:${cleanId}`;
      const existing = mergedMap.get(key);
      mergedMap.set(key, {
        id: existing?.id ?? `xuid-${cleanId}`,
        matchBy: 'xuid',
        identifier: cleanId,
        originalName: originalName || existing?.originalName || '',
        overrideName: existing?.overrideName || aliasName || originalName,
        teamSide: teamSide || existing?.teamSide || '',
        enabled: existing ? existing.enabled : true,
      });
    };

    for (const lp of live.players) {
      const dirMatch = directoryPlayers.find((dp) => dp.steamId64 === lp.steamId64);
      pushCandidate(lp.steamId64, lp.name, dirMatch?.alias || lp.name, lp.teamSide);
    }
    for (const hp of hydratedTeamA.players) {
      pushCandidate(hp.steamId64, hp.name, hp.alias || hp.name, hydratedTeamA.side);
    }
    for (const hp of hydratedTeamB.players) {
      pushCandidate(hp.steamId64, hp.name, hp.alias || hp.name, hydratedTeamB.side);
    }
    if (mergedMap.size === 0) {
      for (const dp of directoryPlayers.slice(0, 12)) {
        pushCandidate(dp.steamId64, dp.realName || dp.alias, dp.alias, '');
      }
    }

    const nextList = Array.from(mergedMap.values());
    setNameOverrides(nextList);
    const saved = await saveHlaeConfig({ nameOverrides: nextList }, apiOpts);
    if (saved.ok && saved.status) hydrateFromStatus(saved.status);
    setFeedback({
      kind: 'ok',
      text: `Synced ${nextList.length} player SteamID64 override row(s) from StageX roster.`,
    });
  };

  const handleAddNameOverride = async () => {
    const cleanId = newOverrideId.trim().replace(/^x/i, '').replace(/\D+/g, '');
    if (newOverrideMatchBy === 'xuid' && !/^\d{17}$/.test(cleanId)) {
      setFeedback({ kind: 'err', text: 'Enter a valid 17-digit SteamID64 for byXuid matching.' });
      return;
    }
    if (newOverrideMatchBy === 'userId' && (!/^\d{1,6}$/.test(cleanId) || Number(cleanId) <= 0)) {
      setFeedback({ kind: 'err', text: 'Enter a valid numeric User ID (e.g. 2).' });
      return;
    }
    const cleanTarget = newOverrideNewName.trim();
    if (!cleanTarget) {
      setFeedback({ kind: 'err', text: 'Enter the replacement display name.' });
      return;
    }
    const nextEntry: HlaeNameOverrideEntry = {
      id: `${newOverrideMatchBy}-${cleanId}-${Date.now()}`,
      matchBy: newOverrideMatchBy,
      identifier: cleanId,
      originalName: newOverrideOrigName.trim(),
      overrideName: cleanTarget,
      teamSide: '',
      enabled: true,
    };
    const nextList = [
      ...nameOverrides.filter(
        (e) => !(e.matchBy === nextEntry.matchBy && e.identifier === nextEntry.identifier),
      ),
      nextEntry,
    ];
    setNameOverrides(nextList);
    setNewOverrideId('');
    setNewOverrideOrigName('');
    setNewOverrideNewName('');
    const saved = await saveHlaeConfig({ nameOverrides: nextList }, apiOpts);
    if (saved.ok && saved.status) hydrateFromStatus(saved.status);
  };

  const handleApplyNameOverrides = async () => {
    setIsApplyingNames(true);
    try {
      const res = await applyHlaeNameOverrides(nameOverrides, apiOpts);
      if (res.status) hydrateFromStatus(res.status);
      setFeedback({
        kind: res.ok ? 'ok' : 'err',
        text: res.ok
          ? res.keypressDetail || `Applied mirv_replace_name overrides to ${effectiveGameLabel}/HLAE.`
          : res.error || 'Saved overrides (NetCon offline).',
      });
    } finally {
      setIsApplyingNames(false);
    }
  };

  const handleResetGameNames = async () => {
    setIsApplyingNames(true);
    try {
      const clearCommands = isCsgoEffective
        ? ['mirv_replace_name filter clear']
        : ['mirv_replace_name byXuid clear', 'mirv_replace_name byUserId clear'];
      const res = await sendHlaeCommands(clearCommands, 'hlae_names', apiOpts);
      setFeedback({
        kind: res.ok ? 'ok' : 'err',
        text: res.ok
          ? `Cleared active mirv_replace_name rules in ${effectiveGameLabel}.`
          : res.error || 'NetCon unreachable.',
      });
    } finally {
      setIsApplyingNames(false);
    }
  };

  // Campath Actions
  const saveCampathDraft = async (next: HlaeCampathConfig) => {
    setCampathDraft(next);
    const saved = await saveHlaeConfig({ campath: next }, apiOpts);
    if (saved.ok && saved.status) setStatus(saved.status);
  };

  const handleAddCampathKeyframe = async () => {
    const last = campathDraft.keyframes[campathDraft.keyframes.length - 1];
    let x = last?.x ?? 0;
    let y = last?.y ?? 0;
    let z = last?.z ?? 160;
    let rx = last?.rx ?? 0;
    let ry = last?.ry ?? 0;
    const rz = last?.rz ?? 0;
    const fov = last?.fov ?? 90;

    if (quickCoordsInput.trim()) {
      const nums = quickCoordsInput.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      if (nums.length >= 3 && nums.every(Number.isFinite)) {
        x = nums[0];
        y = nums[1];
        z = nums[2];
        if (nums.length >= 4) rx = nums[3];
        if (nums.length >= 5) ry = nums[4];
      }
      setQuickCoordsInput('');
    }

    const nextKf: HlaeCampathKeyframe = {
      id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timeSec: last ? Number((last.timeSec + 2.0).toFixed(2)) : 0,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(z.toFixed(2)),
      rx: Number(rx.toFixed(2)),
      ry: Number(ry.toFixed(2)),
      rz: Number(rz.toFixed(2)),
      fov,
    };
    await saveCampathDraft({
      ...campathDraft,
      keyframes: [...campathDraft.keyframes, nextKf],
    });
  };

  const handleDispatchCampathCmd = async (commands: string | string[], successText: string) => {
    setIsSendingCampath(true);
    try {
      const res = await sendHlaeCommands(commands, 'hlae_campath', apiOpts);
      setFeedback({
        kind: res.ok ? 'ok' : 'err',
        text: res.ok ? successText : res.error || 'NetCon unreachable.',
      });
    } finally {
      setIsSendingCampath(false);
    }
  };

  const handleExportCampathXml = async (alsoLoadInCs2 = false) => {
    await saveCampathDraft(campathDraft);
    const res = await exportHlaeCampathXml(apiOpts);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Failed to export Campath XML.' });
      return;
    }
    if (alsoLoadInCs2 && res.loadCommand) {
      const loadRes = await sendHlaeCommands(
        [
          res.loadCommand,
          `mirv_campath draw enabled ${campathDraft.drawEnabled ? 1 : 0}`,
          `mirv_campath enabled ${campathDraft.enabled ? 1 : 0}`,
        ],
        'hlae_campath',
        apiOpts,
      );
      setFeedback({
        kind: loadRes.ok ? 'ok' : 'err',
        text: loadRes.ok
          ? `Wrote XML & executed ${res.loadCommand} in ${effectiveGameLabel}.`
          : loadRes.error || res.notice || 'XML exported (NetCon offline).',
      });
      return;
    }
    if (res.xmlContent) {
      downloadTextFile(campathDraft.campathFilename || 'stagex_campath.xml', res.xmlContent, 'application/xml;charset=utf-8');
    }
    setFeedback({
      kind: 'ok',
      text: res.writtenToDisk
        ? `Saved Campath XML to ${res.filePath} and downloaded copy.`
        : 'Downloaded Campath XML file.',
    });
  };

  const handleImportXmlSubmit = async (rawXml: string) => {
    const res = await importHlaeCampathXml(rawXml, apiOpts);
    if (res.ok && res.status) {
      hydrateFromStatus(res.status);
      setXmlImportOpen(false);
      setXmlImportText('');
      setFeedback({
        kind: 'ok',
        text: `Imported ${res.importedCount ?? 0} campath keyframe(s) from XML.`,
      });
    } else {
      setFeedback({ kind: 'err', text: res.error || 'Failed to parse Campath XML.' });
    }
  };

  const navItems: AdminSubNavItem<HlaeSectionId>[] = useMemo(
    () => [
      {
        id: 'setup',
        label: ui.hlae.tabs.setup,
        badge: status?.resolved.exeExists ? tr('OK', '就绪') : tr('Setup', '待配置'),
      },
      { id: 'xray', label: ui.hlae.tabs.xray, badge: xrayDraft.mode },
      {
        id: 'names',
        label: ui.hlae.tabs.names,
        badge: nameOverrides.filter((n) => n.enabled).length || undefined,
      },
      {
        id: 'campath',
        label: ui.hlae.tabs.campath,
        badge: campathDraft.keyframes.length || undefined,
      },
      { id: 'all', label: ui.hlae.tabs.all },
    ],
    [campathDraft.keyframes.length, nameOverrides, status?.resolved.exeExists, ui.hlae.tabs, xrayDraft.mode],
  );

  const previewXrayCommands = useMemo(() => {
    if (xrayDraft.mode === 'OFF') {
      return ['spec_show_xray 0', `mirv_fix selectedPlayerGlow ${xrayDraft.selectedPlayerGlow}`];
    }
    const baseCommands = [
      'spec_show_xray 1',
      `spec_glow_silent_factor ${xrayDraft.silentFactor.toFixed(2)}`,
      `mirv_fix selectedPlayerGlow ${xrayDraft.selectedPlayerGlow}`,
    ];
    if (isCsgoEffective) {
      return baseCommands;
    }
    const ctRgba = `${xrayDraft.ctColor.r} ${xrayDraft.ctColor.g} ${xrayDraft.ctColor.b} ${xrayDraft.ctColor.a}`;
    const tRgba = `${xrayDraft.tColor.r} ${xrayDraft.tColor.g} ${xrayDraft.tColor.b} ${xrayDraft.tColor.a}`;
    return [
      ...baseCommands,
      xrayDraft.mode === 'T_ONLY'
        ? 'mirv_colors glow ct 0 0 0 0'
        : xrayDraft.useCustomColors
        ? `mirv_colors glow ct ${ctRgba}`
        : 'mirv_colors glow ct default',
      xrayDraft.mode === 'CT_ONLY'
        ? 'mirv_colors glow t 0 0 0 0'
        : xrayDraft.useCustomColors
        ? `mirv_colors glow t ${tRgba}`
        : 'mirv_colors glow t default',
    ];
  }, [isCsgoEffective, xrayDraft]);

  const previewNameCommands = useMemo(() => {
    if (isCsgoEffective) {
      const lines = ['mirv_replace_name filter clear'];
      for (const entry of nameOverrides) {
        if (!entry.enabled || !entry.overrideName.trim()) continue;
        if (entry.matchBy === 'xuid') {
          lines.push(`mirv_replace_name filter add x${entry.identifier} "${entry.overrideName.trim()}"`);
        } else {
          lines.push(`mirv_replace_name filter add ${entry.identifier} "${entry.overrideName.trim()}"`);
        }
      }
      return lines;
    }
    const lines = ['mirv_replace_name byXuid clear', 'mirv_replace_name byUserId clear'];
    for (const entry of nameOverrides) {
      if (!entry.enabled || !entry.overrideName.trim()) continue;
      if (entry.matchBy === 'xuid') {
        lines.push(`mirv_replace_name byXuid add x${entry.identifier} "${entry.overrideName.trim()}"`);
      } else {
        lines.push(`mirv_replace_name byUserId add ${entry.identifier} "${entry.overrideName.trim()}"`);
      }
    }
    return lines;
  }, [isCsgoEffective, nameOverrides]);

  const releaseOptions = useMemo<HlaeLatestReleaseInfo[]>(() => {
    const base = status?.availableReleases && status.availableReleases.length > 0
      ? status.availableReleases
      : CURATED_HLAE_RELEASES.map((preset) => {
          const ver = preset.tagName.replace(/^v/i, '');
          const assetName = `hlae_${ver.replace(/\./g, '_')}.zip`;
          return {
            tagName: preset.tagName,
            version: ver,
            name: `HLAE ${ver} (${preset.eraLabel})`,
            publishedAt: '',
            htmlUrl: `https://github.com/advancedfx/advancedfx/releases/tag/${preset.tagName}`,
            assetName,
            assetSizeBytes: 0,
            downloadUrl: `https://github.com/advancedfx/advancedfx/releases/download/${preset.tagName}/${assetName}`,
            eraLabel: preset.eraLabel,
          };
        });
    const seen = new Set<string>();
    const deduped: HlaeLatestReleaseInfo[] = [];
    for (const rel of base) {
      const key = rel.tagName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(rel);
    }
    return deduped;
  }, [status?.availableReleases]);

  const activeCs2BuildProfile = useMemo(
    () => getCs2BuildProfile(cs2BuildDraft),
    [cs2BuildDraft],
  );
  const activeCsgoBuildProfile = useMemo(
    () => getCsgoBuildProfile(csgoBuildDraft),
    [csgoBuildDraft],
  );
  const csgoUsesCustomLoader =
    activeCsgoBuildProfile.supportsCustomLoader && launchArgsDraft.customLoader;

  const showSetup = activeSection === 'all' || activeSection === 'setup';
  const showXray = activeSection === 'all' || activeSection === 'xray';
  const showNames = activeSection === 'all' || activeSection === 'names';
  const showCampath = activeSection === 'all' || activeSection === 'campath';

  return (
    <main
      data-testid="hlae-page"
      className="max-w-[1380px] mx-auto px-6 py-4 space-y-4 text-[#0F172A]"
    >
      {/* Minimal Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div className="min-w-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap">
            {ui.hlae.pageTitle}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular tabular-nums text-slate-500">
            <span className={status?.resolved.exeExists ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
              {status?.resolved.exeExists ? tr('HLAE Found', '已检测到 HLAE') : tr('HLAE Missing', '未找到 HLAE')}
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              data-testid="hlae-netcon-test-btn"
              disabled={isTestingNetcon}
              onClick={() => {
                if (isTestingNetcon) return;
                setIsTestingNetcon(true);
                void testNetconConnection()
                  .then((probe) => {
                    setFeedback({
                      kind: probe.connected ? 'ok' : 'err',
                      text: probe.detail,
                    });
                  })
                  .finally(() => setIsTestingNetcon(false));
              }}
              title={tr('Click to test NetCon connection', '点击测试 NetCon 连接')}
              className={`hover:underline cursor-pointer disabled:opacity-60 ${
                bridgeStatus?.netconConnected ? 'text-sky-700 font-medium' : 'text-slate-500'
              }`}
            >
              {isTestingNetcon
                ? tr('Testing NetCon...', '正在测试 NetCon...')
                : bridgeStatus?.netconConnected
                ? tr(`NetCon :${bridgeStatus.netconPort ?? 2121} Live`, `NetCon :${bridgeStatus.netconPort ?? 2121} 已连接`)
                : tr('NetCon Offline (Test)', 'NetCon 未连接（点击测试）')}
            </button>
            <span aria-hidden="true">·</span>
            <span
              data-testid="hlae-detected-game-label"
              className={
                detectedGame === 'CSGO_LEGACY'
                  ? 'text-amber-700 font-medium'
                  : detectedGame === 'CS2'
                  ? 'text-emerald-700 font-medium'
                  : 'text-slate-500'
              }
            >
              {detectedGame === 'CSGO_LEGACY' && showCsgoUi
                ? tr('CS:GO Legacy Detected', '已检测到 CS:GO Legacy')
                : detectedGame === 'CS2' && showCs2Ui
                ? tr('CS2 Detected', '已检测到 CS2')
                : !showCs2Ui
                ? tr('Game: Waiting (CS:GO Legacy)', '游戏：等待连接（CS:GO Legacy）')
                : !showCsgoUi
                ? tr('Game: Waiting (CS2)', '游戏：等待连接（CS2）')
                : tr('Game: Waiting (Auto -> CS2)', '游戏：等待连接（自动 -> CS2）')}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span className="font-medium whitespace-nowrap">{tr('Commands Target:', '指令目标：')}</span>
            <select
              data-testid="hlae-target-game-select"
              value={
                !showCsgoUi && targetGameDraft === 'CSGO_LEGACY'
                  ? 'CS2'
                  : !showCs2Ui && targetGameDraft === 'CS2'
                  ? 'CSGO_LEGACY'
                  : targetGameDraft
              }
              onChange={(e) => void handleTargetGameChange(e.target.value as HlaeTargetGameSetting)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0F172A] cursor-pointer"
            >
              <option value="AUTO">
                {tr('Auto', '自动')} ({isCsgoEffective ? 'CS:GO Legacy' : 'CS2'})
              </option>
              {showCs2Ui && <option value="CS2">CS2 (AfxHookSource2)</option>}
              {showCsgoUi && <option value="CSGO_LEGACY">CS:GO Legacy (AfxHookSource)</option>}
            </select>
          </label>
          <button
            type="button"
            data-testid="hlae-export-cfg-btn"
            onClick={() => void handleExportCfg()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            {tr('Export .cfg', '导出 .cfg')} ({isCsgoEffective ? 'CS:GO' : 'CS2'})
          </button>
          <button
            type="button"
            data-testid="hlae-refresh-btn"
            disabled={isLoading || isScanning}
            onClick={() => void handleRescan()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-[#0F172A] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isScanning ? 'animate-spin' : ''}`} />
            {isScanning ? tr('Scanning...', '扫描中...') : tr('Detect Paths', '自动检测路径')}
          </button>
          <button
            type="button"
            data-testid="hlae-save-netcon-btn"
            disabled={isSavingPaths || isLoading}
            onClick={() => void handleSaveAndSendToNetcon()}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {isSavingPaths ? ui.common.loading : ui.common.save}
          </button>
        </div>
      </header>

      {feedback && (
        <div
          role="status"
          data-testid="hlae-feedback-banner"
          className={`px-3.5 py-2 rounded-lg border text-xs font-medium ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <AdminSubNav
        pageKey="hlae"
        items={navItems}
        activeId={activeSection}
        onChange={setActiveSection}
        maxWidthClass="max-w-[1380px]"
      />

      {/* SECTION 1: Path Finder & Installer */}
      {showSetup && (
        <section
          data-testid="hlae-setup-section"
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h2 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-[#D97706]" />
                {ui.hlae.installerTitle}
              </h2>
              <span className="text-xs font-mono-tabular text-slate-500">
                {status?.platform ?? 'detecting'}
              </span>
              {status?.resolved.installedVersion && (
                <span
                  data-testid="hlae-installed-version-badge"
                  className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-mono-tabular font-semibold"
                >
                  {tr('Installed', '已安装')}: {status.resolved.installedVersion}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span className="font-medium whitespace-nowrap">{tr('HLAE Version:', 'HLAE 版本：')}</span>
                <select
                  data-testid="hlae-release-select"
                  value={customTagMode ? '__CUSTOM__' : selectedReleaseTagDraft}
                  onChange={(e) => void handleSelectReleaseTag(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-tabular font-semibold text-[#0F172A] cursor-pointer max-w-[260px]"
                >
                  <option value="">
                    {tr('Latest Official', '最新官方版')}{status?.latestRelease ? ` (${status.latestRelease.tagName})` : ''}
                  </option>
                  {releaseOptions.map((rel) => (
                    <option key={rel.tagName} value={rel.tagName}>
                      {rel.tagName}
                      {rel.eraLabel ? ` · ${rel.eraLabel}` : ''}
                    </option>
                  ))}
                  <option value="__CUSTOM__">{tr('Custom GitHub Tag...', '自定义 GitHub 标签...')}</option>
                </select>
              </label>

              {customTagMode && (
                <input
                  type="text"
                  data-testid="hlae-custom-release-tag-input"
                  value={customReleaseTagInput}
                  onChange={(e) => setCustomReleaseTagInput(e.target.value)}
                  placeholder={tr('e.g. v2.45.2', '例如 v2.45.2')}
                  className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:border-[#0284C7] focus:outline-none text-xs font-mono-tabular"
                />
              )}

              <button
                type="button"
                data-testid="hlae-check-release-btn"
                disabled={isCheckingRelease}
                onClick={() => void handleCheckReleases()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-[#0F172A] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-slate-500" />
                {isCheckingRelease ? tr('Loading...', '加载中...') : tr('Load Releases', '获取版本列表')}
              </button>
              <button
                type="button"
                data-testid="hlae-install-btn"
                disabled={isInstalling}
                onClick={() => void handleInstallSelected()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D97706] hover:bg-amber-600 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {isInstalling
                  ? tr('Installing...', '安装中...')
                  : activeReleaseTagToInstall
                  ? `${tr('Install', '安装')} ${activeReleaseTagToInstall}`
                  : tr('Install Latest HLAE', '安装最新版 HLAE')}
              </button>
            </div>
          </div>

          {status?.latestRelease && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-amber-50/70 border border-amber-200 text-xs">
              <div>
                <span className="font-semibold text-amber-950">
                  {tr('Target Release:', '目标版本：')}{' '}
                  {activeReleaseTagToInstall || status.latestRelease.tagName}
                </span>
                <span className="text-amber-800 ml-2 font-mono-tabular">
                  {activeReleaseTagToInstall
                    ? releaseOptions.find(
                        (r) =>
                          r.tagName.toLowerCase() === activeReleaseTagToInstall.toLowerCase(),
                      )?.assetName || `hlae_${activeReleaseTagToInstall.replace(/^v/i, '').replace(/\./g, '_')}.zip`
                    : `${status.latestRelease.assetName} · ${(
                        status.latestRelease.assetSizeBytes /
                        (1024 * 1024)
                      ).toFixed(1)} MB`}
                </span>
              </div>
              <span className="text-[11px] text-amber-800">
                {tr(
                  `Source: github.com/advancedfx/advancedfx (${releaseOptions.length} releases across CS2 & CS:GO eras, up to 300 paginated)`,
                  `来源：github.com/advancedfx/advancedfx（已索引 ${releaseOptions.length} 个跨 CS2 / CS:GO 版本，最多分页 300 个）`,
                )}
              </span>
            </div>
          )}

          {/* Detected Candidate Chips (only show real Windows/local paths, hide Linux container paths) */}
          {status &&
            status.detectedInstallations.filter(
              (cand) => status.windowsHost || !isLinuxContainerPath(cand.dir),
            ).length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {tr('Detected Locations', '已检测到的路径')}
              </div>
              <div className="flex flex-wrap gap-2">
                {status.detectedInstallations
                  .filter((cand) => status.windowsHost || !isLinuxContainerPath(cand.dir))
                  .map((cand) => {
                  const selected =
                    hlaeDirInput.trim().toLowerCase() === cand.dir.toLowerCase();
                  return (
                    <button
                      key={cand.dir}
                      type="button"
                      onClick={() => {
                        setHlaeDirInput(cand.dir);
                        void handleSaveSetup(cand.dir, undefined);
                      }}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#0F172A] text-white border-[#0F172A]'
                          : 'bg-slate-50 hover:bg-slate-100 text-[#0F172A] border-slate-200'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          cand.exeExists && cand.hookSource2Exists
                            ? 'bg-emerald-400'
                            : cand.exeExists
                            ? 'bg-amber-400'
                            : 'bg-slate-400'
                        }`}
                      />
                      <span className="font-semibold">{cand.sourceLabel}</span>
                      <span className="font-mono-tabular text-[11px] opacity-80 truncate max-w-[280px]">
                        {cand.dir}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Path Inputs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="hlae-dir-input"
                className="flex items-center justify-between text-xs font-semibold text-[#0F172A]"
              >
                <span>{tr('HLAE Installation Folder / HLAE.exe', 'HLAE 安装目录 / HLAE.exe')}</span>
                <span className="font-mono-tabular text-[11px] font-normal text-slate-500">
                  {localVerifications.hlae?.hlaeExeFound || status?.resolved.exeExists
                    ? tr('HLAE.exe OK', 'HLAE.exe 就绪')
                    : tr('HLAE.exe not checked', '未验证 HLAE.exe')}{' '}
                  ·{' '}
                  {showCs2Ui && (localVerifications.hlae?.hookSource2Found || status?.resolved.hookSource2Exists)
                    ? tr('AfxHookSource2.dll OK', 'AfxHookSource2.dll 就绪')
                    : showCsgoUi && (localVerifications.hlae?.hookSource1Found || status?.resolved.hookSource1Exists)
                    ? tr('AfxHookSource.dll OK', 'AfxHookSource.dll 就绪')
                    : tr('Pick PC folder', '请选择本机目录')}
                </span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="hlae-dir-input"
                  data-testid="hlae-dir-input"
                  type="text"
                  value={hlaeDirInput}
                  onChange={(e) => setHlaeDirInput(e.target.value)}
                  placeholder={status?.managedInstallDir || 'C:\\Program Files (x86)\\HLAE'}
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0284C7] focus:outline-none text-xs font-mono-tabular"
                />
                <button
                  type="button"
                  data-testid="hlae-browse-dir-btn"
                  onClick={() => void handlePickExeOrBrowse('hlae')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] shrink-0 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
                  {tr('Browse', '浏览')}
                </button>
              </div>
            </div>

            {showCs2Ui && (
              <div className="space-y-2 lg:col-span-2">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
                  <div className="space-y-1.5 lg:col-span-8">
                    <label
                      htmlFor="hlae-cs2-exe-input"
                      className="flex items-center justify-between text-xs font-semibold text-[#0F172A]"
                    >
                      <span>{tr('CS2 Executable Path (cs2.exe)', 'CS2 主程序路径（cs2.exe）')}</span>
                      <span className="font-mono-tabular text-[11px] font-normal text-slate-500">
                        {localVerifications.cs2?.cs2ExeFound
                          ? tr('cs2.exe OK (Your PC)', 'cs2.exe 就绪（本机）')
                          : status?.resolved.cs2ExeExists
                          ? tr('cs2.exe OK', 'cs2.exe 就绪')
                          : tr('Browse PC folder', '浏览本机目录')}
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="hlae-cs2-exe-input"
                        data-testid="hlae-cs2-exe-input"
                        type="text"
                        value={cs2ExeInput}
                        onChange={(e) => setCs2ExeInput(e.target.value)}
                        placeholder="C:\Program Files (x86)\Steam\steamapps\common\Counter-Strike Global Offensive\game\bin\win64\cs2.exe"
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0284C7] focus:outline-none text-xs font-mono-tabular"
                      />
                      <button
                        type="button"
                        data-testid="hlae-browse-cs2-btn"
                        onClick={() => void handlePickExeOrBrowse('cs2')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] shrink-0 cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
                        {tr('Browse', '浏览')}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 lg:col-span-4">
                    <label
                      htmlFor="hlae-cs2-build-select"
                      className="flex items-center justify-between text-xs font-semibold text-[#0F172A]"
                    >
                      <span>{tr('CS2 Steam Branch / Era', 'CS2 Steam 分支 / 版本')}</span>
                      <span className="font-mono-tabular text-[11px] font-normal text-slate-500">
                        {activeCs2BuildProfile.steamBetaBranch
                          ? `beta: ${activeCs2BuildProfile.steamBetaBranch}`
                          : activeCs2BuildProfile.supportsToolsMode
                          ? '-tools OK'
                          : 'no -tools'}
                      </span>
                    </label>
                    <select
                      id="hlae-cs2-build-select"
                      data-testid="hlae-cs2-build-select"
                      value={cs2BuildDraft}
                      onChange={(e) => void handleCs2BuildChange(e.target.value as Cs2BuildVersion)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0284C7] focus:outline-none text-xs font-semibold text-[#0F172A] cursor-pointer"
                    >
                      {CS2_BUILD_PROFILES.map((profile) => (
                        <option key={profile.id} value={profile.id}>
                          {profile.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div
                  data-testid="hlae-cs2-build-notes"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-[#0F172A]">
                      {activeCs2BuildProfile.shortLabel}:
                    </span>{' '}
                    {activeCs2BuildProfile.notes}
                    {status?.resolved.detectedCs2PatchVersion && (
                      <span className="ml-1.5 font-mono-tabular text-emerald-700 font-medium">
                        ({tr('Detected steam.inf', '检测到 steam.inf')}: {status.resolved.detectedCs2PatchVersion})
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {status?.resolved.suggestedCs2Build &&
                      status.resolved.suggestedCs2Build !== cs2BuildDraft && (
                        <button
                          type="button"
                          data-testid="hlae-match-detected-cs2-btn"
                          onClick={() => void handleCs2BuildChange(status.resolved.suggestedCs2Build!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-semibold font-mono-tabular cursor-pointer"
                        >
                          {tr('Match Detected', '匹配检测版本')} ({status.resolved.detectedCs2PatchVersion})
                        </button>
                      )}
                    <button
                      type="button"
                      data-testid="hlae-use-recommended-cs2-btn"
                      onClick={() => void handleSelectReleaseTag(activeCs2BuildProfile.recommendedHlaeTag)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold font-mono-tabular cursor-pointer"
                    >
                      {tr('Select Recommended HLAE', '选择推荐 HLAE 版本')} ({activeCs2BuildProfile.recommendedHlaeTag})
                    </button>
                  </div>
                </div>
              </div>
            )}

            {showCsgoUi && (
              <div className="space-y-2 lg:col-span-2">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
                  <div className="space-y-1.5 lg:col-span-8">
                    <label
                      htmlFor="hlae-csgo-exe-input"
                      className="flex items-center justify-between text-xs font-semibold text-[#0F172A]"
                    >
                      <span>{tr('CS:GO Executable Path (csgo.exe)', 'CS:GO 主程序路径（csgo.exe）')}</span>
                      <span className="font-mono-tabular text-[11px] font-normal text-slate-500">
                        {localVerifications.csgo?.csgoExeFound
                          ? tr('csgo.exe OK (Your PC)', 'csgo.exe 就绪（本机）')
                          : status?.resolved.csgoExeExists
                          ? tr('csgo.exe OK', 'csgo.exe 就绪')
                          : tr('Browse PC folder', '浏览本机目录')}
                        {localVerifications.hlae?.hookSource1Found || status?.resolved.hookSource1Exists
                          ? tr(' · AfxHookSource.dll OK', ' · AfxHookSource.dll 就绪')
                          : ''}
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="hlae-csgo-exe-input"
                        data-testid="hlae-csgo-exe-input"
                        type="text"
                        value={csgoExeInput}
                        onChange={(e) => setCsgoExeInput(e.target.value)}
                        placeholder="C:\Program Files (x86)\Steam\steamapps\common\Counter-Strike Global Offensive\csgo.exe"
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0284C7] focus:outline-none text-xs font-mono-tabular"
                      />
                      <button
                        type="button"
                        data-testid="hlae-browse-csgo-btn"
                        onClick={() => void handlePickExeOrBrowse('csgo')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] shrink-0 cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
                        {tr('Browse', '浏览')}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 lg:col-span-4">
                    <label
                      htmlFor="hlae-csgo-build-select"
                      className="flex items-center justify-between text-xs font-semibold text-[#0F172A]"
                    >
                      <span>{tr('CS:GO Steam Branch / Era', 'CS:GO Steam 分支 / 版本')}</span>
                      <span className="font-mono-tabular text-[11px] font-normal text-slate-500">
                        {activeCsgoBuildProfile.steamBetaBranch
                          ? `beta: ${activeCsgoBuildProfile.steamBetaBranch}`
                          : csgoUsesCustomLoader
                          ? '-customLoader'
                          : '-csgoLauncher'}
                      </span>
                    </label>
                    <select
                      id="hlae-csgo-build-select"
                      data-testid="hlae-csgo-build-select"
                      value={csgoBuildDraft}
                      onChange={(e) => void handleCsgoBuildChange(e.target.value as CsgoBuildVersion)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0284C7] focus:outline-none text-xs font-semibold text-[#0F172A] cursor-pointer"
                    >
                      {CSGO_BUILD_PROFILES.map((profile) => (
                        <option key={profile.id} value={profile.id}>
                          {profile.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div
                  data-testid="hlae-csgo-build-notes"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-[#0F172A]">
                      {activeCsgoBuildProfile.shortLabel}:
                    </span>{' '}
                    {activeCsgoBuildProfile.notes}
                    {status?.resolved.detectedCsgoPatchVersion && (
                      <span className="ml-1.5 font-mono-tabular text-emerald-700 font-medium">
                        ({tr('Detected steam.inf', '检测到 steam.inf')}: {status.resolved.detectedCsgoPatchVersion})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid="hlae-use-recommended-btn"
                    onClick={() => void handleSelectReleaseTag(activeCsgoBuildProfile.recommendedHlaeTag)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold font-mono-tabular shrink-0 cursor-pointer"
                  >
                    {tr('Select Recommended HLAE', '选择推荐 HLAE 版本')} ({activeCsgoBuildProfile.recommendedHlaeTag})
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Client-Side Computer Folder Browser Drawer */}
          {localBrowserOpen && localBrowserState && (
            <div
              data-testid="local-computer-folder-browser"
              className="rounded-lg border border-sky-200 bg-sky-50/40 p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-semibold text-[#0F172A]">
                    Your Computer Folder (
                    {localBrowserTarget === 'hlae'
                      ? 'HLAE Installation'
                      : localBrowserTarget === 'csgo'
                      ? 'CS:GO Directory'
                      : 'CS2 Directory'}
                    )
                  </div>
                  <div className="text-[11px] text-slate-600 font-mono-tabular truncate">
                    Picked: {localBrowserState.folderName}
                    {localBrowserState.relativeSegments.length > 0
                      ? `\\${localBrowserState.relativeSegments.join('\\')}`
                      : ''}
                    {' · '}
                    {localBrowserTarget === 'hlae'
                      ? localBrowserState.verification.hlaeExeFound
                        ? `HLAE.exe found${
                            localBrowserState.verification.hookSource2Found
                              ? ' · AfxHookSource2.dll found'
                              : ''
                          }${
                            localBrowserState.verification.hookSource1Found
                              ? ' · AfxHookSource.dll found'
                              : ''
                          }`
                        : 'HLAE.exe not in this folder — open a subfolder or pick another folder'
                      : localBrowserTarget === 'csgo'
                      ? localBrowserState.verification.csgoExeFound
                        ? `csgo.exe found${
                            localBrowserState.verification.cfgDirFound ? ' · cfg folder ready' : ''
                          }`
                        : 'csgo.exe not in this folder — open a subfolder below'
                      : localBrowserState.verification.cs2ExeFound
                      ? `cs2.exe found${
                          localBrowserState.verification.cfgDirFound ? ' · cfg folder ready' : ''
                        }`
                      : 'cs2.exe not in this folder — open game / bin / win64 below'}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void openLocalComputerPicker(localBrowserTarget)}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-[#0F172A] cursor-pointer"
                  >
                    Pick Another Folder
                  </button>
                  <button
                    type="button"
                    data-testid="local-computer-use-folder-btn"
                    onClick={async () => {
                      await applyLocalPickedFolder(
                        localBrowserTarget,
                        localPathDraft,
                        localBrowserState.verification,
                      );
                      setLocalBrowserOpen(false);
                    }}
                    className="px-2.5 py-1 rounded bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Use This Path
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocalBrowserOpen(false)}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-600 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>

              {/* Editable full Windows path + quick drive selector */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 shrink-0">
                  {KNOWN_WINDOWS_DRIVES.map((drive) => {
                    const isActiveDrive =
                      extractWindowsDrivePrefix(localPathDraft) === drive;
                    return (
                      <button
                        key={drive}
                        type="button"
                        onClick={() =>
                          setLocalPathDraft((prev) => replaceWindowsDrivePrefix(prev, drive))
                        }
                        className={`px-2 py-1 rounded border text-[11px] font-mono-tabular font-semibold cursor-pointer ${
                          isActiveDrive
                            ? 'bg-[#0F172A] text-white border-[#0F172A]'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {drive}\
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  data-testid="local-computer-path-input"
                  value={localPathDraft}
                  onChange={(e) => setLocalPathDraft(e.target.value)}
                  placeholder="Confirm full Windows path (e.g. D:\Games\HLAE)"
                  className="flex-1 min-w-[240px] px-2.5 py-1.5 rounded border border-slate-200 bg-white text-[11px] font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              {/* Subfolder Navigation inside user's picked PC folder */}
              {(localHandleStack.length > 1 || localBrowserState.subfolders.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {localHandleStack.length > 1 && (
                    <button
                      type="button"
                      disabled={isNavigatingLocal}
                      onClick={() => void navigateLocalHandle(localHandleStack.slice(0, -1))}
                      className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium cursor-pointer"
                    >
                      .. (Up)
                    </button>
                  )}
                  {localBrowserState.subfolders.slice(0, 32).map((sub) => (
                    <button
                      key={sub.name}
                      type="button"
                      disabled={isNavigatingLocal}
                      onClick={() => {
                        if (sub.handle) {
                          void navigateLocalHandle([
                            ...localHandleStack,
                            { name: sub.name, handle: sub.handle },
                          ]);
                        } else {
                          const nextRel = [...localBrowserState.relativeSegments, sub.name];
                          const nextSuggested = inferWindowsPathFromPickedFolder({
                            kind: localBrowserTarget,
                            rootFolderName: localBrowserState.folderName,
                            relativeSegments: nextRel,
                            existingPath: localPathDraft,
                            driveLetter: extractWindowsDrivePrefix(localPathDraft),
                          });
                          setLocalPathDraft(nextSuggested);
                        }
                      }}
                      className={`px-2 py-1 rounded border text-[11px] font-mono-tabular cursor-pointer ${
                        sub.isTargetHint
                          ? 'border-sky-300 bg-white hover:bg-sky-50 text-[#0F172A] font-semibold'
                          : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      {sub.name}/
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Built-in Server Directory Browser Drawer (Local Windows Host Fallback) */}
          {dirBrowserOpen && dirBrowserData && (
            <div className="rounded-lg border border-sky-200 bg-sky-50/40 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#0F172A]">
                  Server Folder Browser (
                  {dirBrowserTarget === 'hlae'
                    ? 'Select HLAE Directory'
                    : dirBrowserTarget === 'csgo'
                    ? 'Select CS:GO Legacy Directory'
                    : 'Select CS2 Directory'}
                  )
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (dirBrowserTarget === 'hlae') {
                        setHlaeDirInput(dirBrowserData.currentPath);
                        void handleSaveSetup(dirBrowserData.currentPath, undefined, undefined);
                      } else if (dirBrowserTarget === 'csgo') {
                        const guessExe = `${dirBrowserData.currentPath.replace(/[\\/]+$/, '')}/csgo.exe`;
                        setCsgoExeInput(guessExe);
                        void handleSaveSetup(undefined, undefined, guessExe);
                      } else {
                        const guessExe = `${dirBrowserData.currentPath.replace(/[\\/]+$/, '')}/cs2.exe`;
                        setCs2ExeInput(guessExe);
                        void handleSaveSetup(undefined, guessExe, undefined);
                      }
                      setDirBrowserOpen(false);
                    }}
                    className="px-2.5 py-1 rounded bg-[#0F172A] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Use Current Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirBrowserOpen(false)}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-600 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
              <div className="text-[11px] font-mono-tabular text-slate-600 bg-white px-2.5 py-1.5 rounded border border-slate-200">
                {dirBrowserData.currentPath}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {dirBrowserData.parentPath && (
                  <button
                    type="button"
                    disabled={isLoadingBrowser}
                    onClick={() => void openDirBrowserAt(dirBrowserTarget, dirBrowserData.parentPath!)}
                    className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium cursor-pointer"
                  >
                    .. (Up)
                  </button>
                )}
                {dirBrowserData.directories.slice(0, 24).map((d) => (
                  <button
                    key={d.path}
                    type="button"
                    onClick={() => void openDirBrowserAt(dirBrowserTarget, d.path)}
                    className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-mono-tabular cursor-pointer"
                  >
                    {d.name}/
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Launch Flags & Command Preview */}
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={launchArgsDraft.customLoader}
                  onChange={(e) =>
                    setLaunchArgsDraft((prev) => ({ ...prev, customLoader: e.target.checked }))
                  }
                />
                <span>
                  {showCs2Ui && showCsgoUi
                    ? '-customLoader (AfxHookSource2 / AfxHookSource)'
                    : showCsgoUi
                    ? '-customLoader (AfxHookSource)'
                    : '-customLoader (AfxHookSource2)'}
                </span>
              </label>
              <label
                className="inline-flex items-center gap-1.5 cursor-pointer"
                title={tr(
                  'Required so Steamworks ISteamHTTP initializes and sends GSI telemetry',
                  '必须启用，用于初始化 Steamworks ISteamHTTP 并发送 GSI 遥测数据',
                )}
              >
                <input
                  type="checkbox"
                  data-testid="hlae-flag-steam"
                  checked={launchArgsDraft.steam}
                  onChange={(e) =>
                    setLaunchArgsDraft((prev) => ({ ...prev, steam: e.target.checked }))
                  }
                />
                <span className="font-medium text-[#0F172A]">{tr('-steam (Required for GSI)', '-steam（GSI 必需）')}</span>
              </label>
              <label
                className="inline-flex items-center gap-1.5 cursor-pointer"
                title={tr(
                  'Required for AfxHookSource2 / HLAE injection in CS2 and CS:GO demos/LAN',
                  'CS2 注入 AfxHookSource2 / HLAE 及 CS:GO Demo / 局域网必需',
                )}
              >
                <input
                  type="checkbox"
                  data-testid="hlae-flag-insecure"
                  checked={launchArgsDraft.insecure}
                  onChange={(e) =>
                    setLaunchArgsDraft((prev) => ({ ...prev, insecure: e.target.checked }))
                  }
                />
                <span className="font-medium text-[#0F172A]">
                  {tr('-insecure (AfxHookSource2 / Demos)', '-insecure（AfxHookSource2 / Demo）')}
                </span>
              </label>
              {showCs2Ui && (
                <>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="hlae-flag-tools"
                      checked={launchArgsDraft.tools}
                      onChange={(e) =>
                        setLaunchArgsDraft((prev) => ({ ...prev, tools: e.target.checked }))
                      }
                    />
                    <span className="font-medium text-[#0F172A]">-tools (CS2 NetCon)</span>
                  </label>
                  <label
                    className="inline-flex items-center gap-1.5 cursor-pointer"
                    title={tr(
                      'Automatically terminates vconsole2.exe after CS2 starts so the normal in-game console returns and background frames stay smooth while -tools keeps -netconport open',
                      'CS2 启动及 NetCon 连接后自动结束 vconsole2.exe，恢复游戏内控制台并避免后台卡顿，同时保留 -tools / -netconport',
                    )}
                  >
                    <input
                      type="checkbox"
                      data-testid="hlae-flag-autokill-vconsole2"
                      checked={launchArgsDraft.autoKillVconsole2}
                      onChange={(e) =>
                        setLaunchArgsDraft((prev) => ({
                          ...prev,
                          autoKillVconsole2: e.target.checked,
                        }))
                      }
                    />
                    <span className="font-medium text-[#0F172A]">
                      {tr('Auto-kill vconsole2.exe (In-Game Console)', '自动关闭 vconsole2.exe（恢复游戏内控制台）')}
                    </span>
                  </label>
                </>
              )}
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={launchArgsDraft.console}
                  onChange={(e) =>
                    setLaunchArgsDraft((prev) => ({ ...prev, console: e.target.checked }))
                  }
                />
                <span>-console</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={launchArgsDraft.noGui}
                  onChange={(e) =>
                    setLaunchArgsDraft((prev) => ({ ...prev, noGui: e.target.checked }))
                  }
                />
                <span>-noGui</span>
              </label>
              <div className="inline-flex items-center gap-1.5">
                <span className="text-slate-500">{tr('NetCon Port:', 'NetCon 端口：')}</span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={launchArgsDraft.netconPort}
                  onChange={(e) =>
                    setLaunchArgsDraft((prev) => ({
                      ...prev,
                      netconPort: Number(e.target.value) || 2121,
                    }))
                  }
                  className="w-20 px-2 py-1 rounded border border-slate-200 bg-slate-50 font-mono-tabular text-xs"
                />
              </div>
              <input
                type="text"
                value={launchArgsDraft.extraArgs}
                onChange={(e) =>
                  setLaunchArgsDraft((prev) => ({ ...prev, extraArgs: e.target.value }))
                }
                placeholder={
                  showCs2Ui && showCsgoUi
                    ? tr('Extra CS2 / CS:GO flags (e.g. -novid -w 1920 -h 1080)', '附加 CS2 / CS:GO 启动项（如 -novid -w 1920 -h 1080）')
                    : showCsgoUi
                    ? tr('Extra CS:GO flags (e.g. -novid -w 1920 -h 1080)', '附加 CS:GO 启动项（如 -novid -w 1920 -h 1080）')
                    : tr('Extra CS2 flags (e.g. -novid -w 1920 -h 1080)', '附加 CS2 启动项（如 -novid -w 1920 -h 1080）')
                }
                className="flex-1 min-w-[220px] px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-xs font-mono-tabular"
              />
            </div>

            {/* Game Launch Cards (filtered by selected CS version) */}
            <div
              className={`grid grid-cols-1 ${showCs2Ui && showCsgoUi ? 'xl:grid-cols-2' : ''} gap-4`}
            >
              {([
                {
                  game: 'CS2' as const,
                  title: 'Counter-Strike 2 + HLAE',
                  hookLabel: 'AfxHookSource2.dll',
                  gsiCfg: status?.gsiConfig,
                  preview: status?.launchCommandPreview,
                  launchLabel: tr('Launch CS2 + HLAE', '启动 CS2 + HLAE'),
                  launchTestId: 'hlae-launch-btn',
                  syncTestId: 'hlae-sync-gsi-btn',
                  statusTestId: 'hlae-gsi-config-status',
                  btnClass: 'bg-emerald-600 hover:bg-emerald-500',
                },
                {
                  game: 'CSGO_LEGACY' as const,
                  title: `CS:GO (${activeCsgoBuildProfile.shortLabel}) + HLAE`,
                  hookLabel: csgoUsesCustomLoader
                    ? 'AfxHookSource.dll (-customLoader)'
                    : `-csgoLauncher (${activeCsgoBuildProfile.shortLabel})`,
                  gsiCfg: status?.csgoGsiConfig,
                  preview: status?.csgoLaunchCommandPreview,
                  launchLabel: tr('Launch CS:GO + HLAE', '启动 CS:GO + HLAE'),
                  launchTestId: 'hlae-launch-csgo-btn',
                  syncTestId: 'hlae-sync-csgo-gsi-btn',
                  statusTestId: 'hlae-csgo-gsi-config-status',
                  btnClass: 'bg-amber-600 hover:bg-amber-500',
                },
              ])
                .filter((target) => (target.game === 'CS2' ? showCs2Ui : showCsgoUi))
                .map((target) => {
                const isThisSyncing = syncingGsiGame === target.game;
                const isThisLaunching = launchingGame === target.game;
                const isThisCopied = copiedLaunchGame === target.game;
                return (
                  <div
                    key={target.game}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 flex flex-col justify-between"
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#0F172A]">{target.title}</span>
                          <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono-tabular text-[10px] text-slate-600">
                            {target.hookLabel}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {target.game === 'CS2' && status?.windowsHost !== false && (
                            <button
                              type="button"
                              data-testid="hlae-kill-vconsole2-btn"
                              disabled={isKillingVconsole2}
                              onClick={() => void handleKillVconsole2()}
                              title={tr(
                                'Close vconsole2.exe to bring back the in-game console while keeping -tools / -netconport active',
                                '关闭 vconsole2.exe 以恢复游戏内控制台（保留 -tools 与 -netconport）',
                              )}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 shrink-0 disabled:opacity-50 cursor-pointer"
                            >
                              {isKillingVconsole2
                                ? tr('Closing...', '关闭中...')
                                : tr('Kill VConsole2', '关闭 VConsole2')}
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid={target.launchTestId}
                            disabled={launchingGame !== null}
                            onClick={() => void handleLaunchHlae(target.game)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${target.btnClass} text-[11px] font-semibold text-white shrink-0 disabled:opacity-50 cursor-pointer`}
                          >
                            <Rocket className="w-3.5 h-3.5" />
                            {isThisLaunching ? tr('Launching...', '启动中...') : target.launchLabel}
                          </button>
                        </div>
                      </div>

                      {target.gsiCfg && (
                        <div
                          data-testid={target.statusTestId}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                            !target.gsiCfg.needsSync
                              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                              : 'border-amber-200 bg-amber-50/80 text-amber-900'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="font-semibold text-[11px]">
                              {!target.gsiCfg.needsSync
                                ? tr('GSI Config Ready', 'GSI 配置已就绪')
                                : !target.gsiCfg.installed
                                ? tr('GSI Config Missing (gamestate_integration_stagex.cfg)', '缺少 GSI 配置（gamestate_integration_stagex.cfg）')
                                : !target.gsiCfg.uriMatchesLocal
                                ? tr('GSI Config Points to Different URI', 'GSI 配置指向了其他地址')
                                : tr('GSI Config Needs Refresh (5s Heartbeat)', 'GSI 配置需要更新（5 秒心跳）')}
                            </div>
                            <div className="text-[10px] font-mono-tabular opacity-85 break-all">
                              {target.gsiCfg.installed
                                ? `URI: ${target.gsiCfg.configuredUri ?? 'unknown'} · ${tr('Expected', '目标')}: ${target.gsiCfg.expectedUri}`
                                : `${tr('Target', '目标')}: ${target.gsiCfg.expectedUri}${target.gsiCfg.cfgDir ? ` (${target.gsiCfg.cfgDir})` : tr(` (set ${target.game === 'CSGO_LEGACY' ? 'csgo.exe' : 'cs2.exe'} path first)`, `（请先设置 ${target.game === 'CSGO_LEGACY' ? 'csgo.exe' : 'cs2.exe'} 路径）`)}`}
                            </div>
                          </div>
                          <button
                            type="button"
                            data-testid={target.syncTestId}
                            disabled={
                              syncingGsiGame !== null ||
                              (!target.gsiCfg.cfgDir &&
                                !(target.game === 'CSGO_LEGACY'
                                  ? localVerifications.csgo?.cfgDirHandle
                                  : localVerifications.cs2?.cfgDirHandle) &&
                                !isRemoteCloudHost() &&
                                status?.windowsHost !== false)
                            }
                            onClick={() => void handleSyncGsiConfig(target.game)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[#0F172A] text-[11px] font-semibold shrink-0 disabled:opacity-50 cursor-pointer"
                          >
                            <RefreshCw className={`w-3 h-3 ${isThisSyncing ? 'animate-spin' : ''}`} />
                            {isThisSyncing
                              ? tr('Syncing...', '同步中...')
                              : target.gsiCfg.installed
                              ? tr('Sync GSI', '同步 GSI')
                              : tr('Install GSI', '安装 GSI')}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-start gap-2 bg-slate-900 text-slate-100 rounded-lg p-2.5">
                      <Terminal className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <code className="flex-1 min-w-0 text-[10px] leading-relaxed font-mono-tabular break-all">
                        {target.preview || tr('Configure HLAE & executable paths above to preview launch string', '请先在上方配置 HLAE 与游戏主程序路径以预览启动命令')}
                      </code>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (!target.preview) return;
                            const filename =
                              target.game === 'CSGO_LEGACY'
                                ? 'Launch-CSGO-HLAE.bat'
                                : 'Launch-CS2-HLAE.bat';
                            const shouldKillVconsoleInBat =
                              target.game === 'CS2' &&
                              launchArgsDraft.autoKillVconsole2 &&
                              (launchArgsDraft.tools ||
                                /\B-tools\b/i.test(launchArgsDraft.extraArgs));
                            const batLines = ['@echo off', `start "" ${target.preview}`];
                            if (shouldKillVconsoleInBat) {
                              batLines.push(
                                'timeout /t 8 /nobreak >nul',
                                'taskkill /f /im vconsole2.exe >nul 2>&1',
                              );
                            }
                            downloadTextFile(
                              filename,
                              `${batLines.join('\r\n')}\r\n`,
                              'application/octet-stream',
                            );
                            setFeedback({
                              kind: 'ok',
                              text: tr(
                                `Downloaded ${filename} — double-click it on your Windows PC to launch.`,
                                `已下载 ${filename} — 在 Windows 电脑上双击即可启动。`,
                              ),
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold shrink-0 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          .bat
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!target.preview) return;
                            await navigator.clipboard.writeText(target.preview);
                            setCopiedLaunchGame(target.game);
                            setTimeout(() => setCopiedLaunchGame(null), 1800);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold shrink-0 cursor-pointer"
                        >
                          {isThisCopied ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {isThisCopied ? tr('Copied', '已复制') : tr('Copy', '复制')}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* SECTION 2: Spectate CT / T Player X-Ray Controls */}
      {showXray && (
        <section
          data-testid="hlae-xray-section"
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
            <h2 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#0284C7]" />
              {tr('CT / T X-Ray Control', 'CT / T 透视轮廓控制')}
            </h2>

            <button
              type="button"
              data-testid="hlae-apply-xray-btn"
              disabled={isApplyingXray}
              onClick={() => void handleApplyXray()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              {isApplyingXray ? tr('Applying...', '应用中...') : tr('Apply X-Ray', '应用透视设置')}
            </button>
          </div>

          {showCsgoUi && isCsgoEffective && (
            <div
              data-testid="hlae-csgo-glow-notice"
              className="rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-900"
            >
              <strong>{tr('CS:GO Legacy Mode (AfxHookSource):', 'CS:GO Legacy 模式（AfxHookSource）：')}</strong>{' '}
              {tr('Dispatches', '发送')}{' '}
              <code>spec_show_xray</code>、<code>spec_glow_silent_factor</code> {tr('and', '以及')}{' '}
              <code>mirv_fix selectedPlayerGlow</code>。
            </div>
          )}

          <div
            className={`grid grid-cols-2 ${showCs2Ui ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-3`}
          >
            {(
              [
                { id: 'BOTH', title: tr('Both Teams', '双方透视'), sub: tr('CT & T X-Ray visible', '显示 CT 与 T 透视轮廓'), accent: 'border-sky-300 bg-sky-50/70', cs2Only: false },
                { id: 'CT_ONLY', title: tr('CT Only', '仅显示 CT'), sub: tr('Hide Terrorist glow', '隐藏 T 方透视轮廓'), accent: 'border-sky-400 bg-sky-50', cs2Only: true },
                { id: 'T_ONLY', title: tr('T Only', '仅显示 T'), sub: tr('Hide CT glow', '隐藏 CT 方透视轮廓'), accent: 'border-amber-400 bg-amber-50', cs2Only: true },
                { id: 'OFF', title: tr('X-Ray Off', '关闭透视'), sub: 'spec_show_xray 0', accent: 'border-slate-300 bg-slate-100', cs2Only: false },
              ] as const
            )
              .filter((opt) => showCs2Ui || !opt.cs2Only)
              .map((opt) => {
              const disabled = isCsgoEffective && opt.cs2Only;
              const active = !disabled && xrayDraft.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`hlae-xray-mode-${opt.id.toLowerCase()}`}
                  disabled={disabled}
                  onClick={() => void handleSelectXrayMode(opt.id, true)}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    disabled
                      ? 'border-slate-200 bg-slate-100/70 opacity-45 cursor-not-allowed'
                      : active
                      ? `${opt.accent} ring-2 ring-[#0F172A]/15 cursor-pointer`
                      : 'border-slate-200 bg-white hover:bg-slate-50 cursor-pointer'
                  }`}
                >
                  <div className="text-xs font-bold text-[#0F172A]">{opt.title}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {disabled ? tr('CS2 only (mirv_colors glow)', '仅限 CS2（mirv_colors glow）') : opt.sub}
                  </div>
                </button>
              );
            })}
          </div>

          <div
            className={`grid grid-cols-1 ${showCs2Ui ? 'md:grid-cols-2' : ''} gap-4 pt-2`}
          >
            {/* Custom Team Colors (CS2 only) */}
            {showCs2Ui && (
            <div
              className={`border border-slate-200 rounded-lg p-4 space-y-3 ${
                isCsgoEffective ? 'bg-slate-50/70 opacity-55' : ''
              }`}
            >
              <label
                className={`inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A] ${
                  isCsgoEffective ? 'cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  data-testid="hlae-xray-custom-colors-checkbox"
                  disabled={isCsgoEffective}
                  checked={xrayDraft.useCustomColors}
                  onChange={(e) =>
                    setXrayDraft((prev) => ({ ...prev, useCustomColors: e.target.checked }))
                  }
                />
                <span>
                  {tr('Override CT / T X-Ray Glow RGBA Colors', '自定义 CT / T 透视轮廓 RGBA 颜色')} (`mirv_colors glow`
                  {isCsgoEffective ? tr(' — CS2 only', ' — 仅限 CS2') : ''})
                </span>
              </label>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-sky-700">{tr('CT Glow Color', 'CT 轮廓颜色')}</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={rgbaToHex(xrayDraft.ctColor)}
                      disabled={isCsgoEffective || !xrayDraft.useCustomColors}
                      onChange={(e) =>
                        setXrayDraft((prev) => ({
                          ...prev,
                          ctColor: hexToRgb(e.target.value, prev.ctColor.a),
                        }))
                      }
                      className="w-9 h-8 rounded border border-slate-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    />
                    <div className="flex-1">
                      <div className="flex justify-between text-[10px] font-mono-tabular text-slate-500">
                        <span>{tr('Alpha', '透明度')}</span>
                        <span>{xrayDraft.ctColor.a}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={255}
                        disabled={isCsgoEffective || !xrayDraft.useCustomColors}
                        value={xrayDraft.ctColor.a}
                        onChange={(e) =>
                          setXrayDraft((prev) => ({
                            ...prev,
                            ctColor: { ...prev.ctColor, a: Number(e.target.value) },
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-amber-700">{tr('T Glow Color', 'T 轮廓颜色')}</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={rgbaToHex(xrayDraft.tColor)}
                      disabled={isCsgoEffective || !xrayDraft.useCustomColors}
                      onChange={(e) =>
                        setXrayDraft((prev) => ({
                          ...prev,
                          tColor: hexToRgb(e.target.value, prev.tColor.a),
                        }))
                      }
                      className="w-9 h-8 rounded border border-slate-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    />
                    <div className="flex-1">
                      <div className="flex justify-between text-[10px] font-mono-tabular text-slate-500">
                        <span>{tr('Alpha', '透明度')}</span>
                        <span>{xrayDraft.tColor.a}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={255}
                        disabled={isCsgoEffective || !xrayDraft.useCustomColors}
                        value={xrayDraft.tColor.a}
                        onChange={(e) =>
                          setXrayDraft((prev) => ({
                            ...prev,
                            tColor: { ...prev.tColor, a: Number(e.target.value) },
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
            )}

            {/* Selected Player Glow & Silent Factor */}
            <div className="border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#0F172A] block">
                  {tr('Spectated Player Glow', '当前观战选手发光')} (`mirv_fix selectedPlayerGlow`)
                </label>
                <select
                  value={xrayDraft.selectedPlayerGlow}
                  onChange={(e) =>
                    setXrayDraft((prev) => ({
                      ...prev,
                      selectedPlayerGlow: Number(e.target.value) as 0 | 1 | 2,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#0F172A]"
                >
                  <option value={0}>{tr(`0 — Default ${effectiveGameLabel} behavior`, `0 — 默认 ${effectiveGameLabel} 行为`)}</option>
                  <option value={1}>{tr('1 — Hide glow on currently spectated player', '1 — 隐藏当前观战选手的发光轮廓')}</option>
                  <option value={2}>{tr('2 — Force glow on currently spectated player', '2 — 强制显示当前观战选手的发光轮廓')}</option>
                </select>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-[#0F172A]">
                    {tr('Silent Player Glow Factor', '静步选手轮廓亮度')} (`spec_glow_silent_factor`)
                  </span>
                  <span className="font-mono-tabular font-semibold text-slate-600">
                    {xrayDraft.silentFactor.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={xrayDraft.silentFactor}
                  onChange={(e) =>
                    setXrayDraft((prev) => ({
                      ...prev,
                      silentFactor: Number(e.target.value),
                    }))
                  }
                  className="w-full"
                />
              </div>
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
            <pre className="text-[11px] font-mono-tabular text-slate-700 whitespace-pre-wrap flex-1">
              {previewXrayCommands.join('\n')}
            </pre>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(previewXrayCommands.join('\n'));
                setCopiedXray(true);
                setTimeout(() => setCopiedXray(false), 1800);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold shrink-0 cursor-pointer"
            >
              {copiedXray ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedXray ? tr('Copied', '已复制') : tr('Copy', '复制')}
            </button>
          </div>
        </section>
      )}

      {/* SECTION 3: Override Player Names */}
      {showNames && (
        <section
          data-testid="hlae-names-section"
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
            <h2 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-600" />
              {tr('Player Name Overrides', '游戏内选手名称替换')}
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="hlae-sync-roster-btn"
                onClick={() => void handleSyncRosterNames()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-slate-500" />
                {tr('Sync Roster Aliases', '同步名单别名')}
              </button>
              <button
                type="button"
                data-testid="hlae-reset-names-btn"
                disabled={isApplyingNames}
                onClick={() => void handleResetGameNames()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tr('Clear In-Game', '清除游戏内替换')}
              </button>
              <button
                type="button"
                data-testid="hlae-apply-names-btn"
                disabled={isApplyingNames}
                onClick={() => void handleApplyNameOverrides()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {isApplyingNames ? tr('Applying...', '应用中...') : tr('Apply Name Overrides', '应用名称替换')}
              </button>
            </div>
          </div>

          {/* Add Custom Row */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
            <select
              value={newOverrideMatchBy}
              onChange={(e) => setNewOverrideMatchBy(e.target.value as 'xuid' | 'userId')}
              className="md:col-span-2 px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold"
            >
              <option value="xuid">
                {isCsgoEffective ? 'filter x<SteamID64>' : 'byXuid (SteamID64)'}
              </option>
              <option value="userId">
                {isCsgoEffective ? 'filter <UserID>' : 'byUserId (Slot/ID)'}
              </option>
            </select>
            <input
              type="text"
              data-testid="hlae-name-id-input"
              value={newOverrideId}
              onChange={(e) => setNewOverrideId(e.target.value)}
              placeholder={newOverrideMatchBy === 'xuid' ? '76561198...' : tr('User ID (e.g. 2)', '用户 ID（如 2）')}
              className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono-tabular"
            />
            <input
              type="text"
              value={newOverrideOrigName}
              onChange={(e) => setNewOverrideOrigName(e.target.value)}
              placeholder={tr('Original name (note)', '原游戏名（备注）')}
              className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs"
            />
            <input
              type="text"
              data-testid="hlae-name-override-input"
              value={newOverrideNewName}
              onChange={(e) => setNewOverrideNewName(e.target.value)}
              placeholder={tr('New broadcast name', '直播显示新名称')}
              className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs"
            />
            <button
              type="button"
              data-testid="hlae-add-name-btn"
              onClick={() => void handleAddNameOverride()}
              className="md:col-span-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#D97706] hover:bg-amber-600 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {tr('Add', '添加')}
            </button>
          </div>

          {nameOverrides.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              {tr(
                'No player name overrides yet. Click Sync Roster Aliases to pull SteamID64s from the live match or add a player above.',
                '暂无名称替换规则。点击「同步名单别名」从当前比赛拉取 SteamID64，或在上方手动添加。',
              )}
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                    <th className="py-2 px-3 w-10">{tr('On', '启用')}</th>
                    <th className="py-2 px-3">{tr('Match', '匹配方式')}</th>
                    <th className="py-2 px-3">{tr('Identifier', '标识符')}</th>
                    <th className="py-2 px-3">{tr('In-Game / Note', '游戏名 / 备注')}</th>
                    <th className="py-2 px-3">{tr('Override Name', '替换名称')}</th>
                    <th className="py-2 px-3 w-12 text-right">{tr('Del', '删除')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {nameOverrides.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          checked={entry.enabled}
                          onChange={(e) =>
                            setNameOverrides((prev) =>
                              prev.map((row) =>
                                row.id === entry.id ? { ...row, enabled: e.target.checked } : row,
                              ),
                            )
                          }
                        />
                      </td>
                      <td className="py-2 px-3 font-mono-tabular text-[11px]">
                        <span
                          className={`font-semibold ${
                            entry.teamSide === 'CT'
                              ? 'text-sky-700'
                              : entry.teamSide === 'T'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {entry.matchBy}
                          {entry.teamSide ? ` · ${entry.teamSide}` : ''}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono-tabular text-slate-600">
                        {entry.matchBy === 'xuid' ? `x${entry.identifier}` : entry.identifier}
                      </td>
                      <td className="py-2 px-3 text-slate-500">{entry.originalName || '—'}</td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={entry.overrideName}
                          onChange={(e) =>
                            setNameOverrides((prev) =>
                              prev.map((row) =>
                                row.id === entry.id ? { ...row, overrideName: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full px-2 py-1 rounded border border-slate-200 bg-white text-xs font-semibold text-[#0F172A]"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setNameOverrides((prev) => prev.filter((row) => row.id !== entry.id))
                          }
                          aria-label={`Remove override ${entry.identifier}`}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-start justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
            <pre className="text-[11px] font-mono-tabular text-slate-700 whitespace-pre-wrap flex-1 max-h-36 overflow-y-auto">
              {previewNameCommands.join('\n')}
            </pre>
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              {previewNameCommands.length > 1 && (
                <button
                  type="button"
                  data-testid="hlae-copy-names-step-btn"
                  onClick={async () => {
                    const idx = nextCopyNameIndex % previewNameCommands.length;
                    const cmd = previewNameCommands[idx];
                    await navigator.clipboard.writeText(cmd);
                    setLastCopiedStepLabel(`${tr('Copied', '已复制')} ${idx + 1}/${previewNameCommands.length}`);
                    setNextCopyNameIndex((idx + 1) % previewNameCommands.length);
                    setTimeout(() => setLastCopiedStepLabel(null), 1800);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[#92400E] text-[11px] font-semibold cursor-pointer tabular-nums"
                >
                  {lastCopiedStepLabel ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {lastCopiedStepLabel || `${tr('Copy 1-by-1', '逐条复制')} (${(nextCopyNameIndex % previewNameCommands.length) + 1}/${previewNameCommands.length})`}
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(previewNameCommands.join('\n'));
                  setCopiedNames(true);
                  setTimeout(() => setCopiedNames(false), 1800);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold shrink-0 cursor-pointer"
              >
                {copiedNames ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedNames ? tr('Copied', '已复制') : tr('Copy Lines', '复制全部')}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* SECTION 4: Campath Studio */}
      {showCampath && (
        <section
          data-testid="hlae-campath-section"
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
            <h2 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
              <Camera className="w-4 h-4 text-teal-600" />
              {tr('Campath Studio', '运镜路径工作室（Campath）')}
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="hlae-campath-add-live-btn"
                disabled={isSendingCampath}
                onClick={() =>
                  void handleDispatchCampathCmd(
                    'mirv_campath add',
                    `Captured current ${effectiveGameLabel} camera view via mirv_campath add.`,
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-xs font-semibold text-white cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                {tr('Capture Live Cam (`add`)', '采集当前镜头（add）')}
              </button>
              <button
                type="button"
                disabled={isSendingCampath}
                onClick={() =>
                  void handleDispatchCampathCmd(
                    'mirv_campath clear',
                    `Cleared active ${effectiveGameLabel} campath.`,
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                {tr(`Clear ${effectiveGameLabel} Path`, `清空 ${effectiveGameLabel} 路径`)}
              </button>
              <button
                type="button"
                data-testid="hlae-campath-load-xml-btn"
                disabled={isSendingCampath || campathDraft.keyframes.length === 0}
                onClick={() => void handleExportCampathXml(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {tr(`Save & Load in ${effectiveGameLabel}`, `保存并加载到 ${effectiveGameLabel}`)}
              </button>
            </div>
          </div>

          {/* Quick Live Playback & Draw Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={campathDraft.enabled}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    void saveCampathDraft({ ...campathDraft, enabled });
                    void handleDispatchCampathCmd(
                      `mirv_campath enabled ${enabled ? 1 : 0}`,
                      `Campath playback ${enabled ? 'enabled' : 'disabled'}.`,
                    );
                  }}
                />
                <span>{tr('Playback Enabled (`mirv_campath enabled`)', '启用路径播放（mirv_campath enabled）')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={campathDraft.drawEnabled}
                  onChange={(e) => {
                    const drawEnabled = e.target.checked;
                    void saveCampathDraft({ ...campathDraft, drawEnabled });
                    void handleDispatchCampathCmd(
                      `mirv_campath draw enabled ${drawEnabled ? 1 : 0}`,
                      `Campath 3D spline ${drawEnabled ? 'visible' : 'hidden'}.`,
                    );
                  }}
                />
                <span>{tr('Draw Path (`draw enabled`)', '绘制路径线（draw enabled）')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={campathDraft.drawKeyframes}
                  onChange={(e) => {
                    const drawKeyframes = e.target.checked;
                    void saveCampathDraft({ ...campathDraft, drawKeyframes });
                    void handleDispatchCampathCmd(
                      `mirv_campath draw keyFrames ${drawKeyframes ? 1 : 0}`,
                      `Campath keyframes ${drawKeyframes ? 'visible' : 'hidden'}.`,
                    );
                  }}
                />
                <span>{tr('Draw Keyframes', '绘制关键帧')}</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={campathDraft.campathFilename}
                onChange={(e) =>
                  setCampathDraft((prev) => ({ ...prev, campathFilename: e.target.value }))
                }
                className="w-44 px-2.5 py-1 rounded border border-slate-200 bg-white font-mono-tabular text-xs"
                placeholder="stagex_campath.xml"
              />
              <button
                type="button"
                onClick={() => setXmlImportOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-slate-500" />
                {tr('Import XML', '导入 XML')}
              </button>
              <button
                type="button"
                disabled={campathDraft.keyframes.length === 0}
                onClick={() => void handleExportCampathXml(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                {tr('Export XML', '导出 XML')}
              </button>
            </div>
          </div>

          {xmlImportOpen && (
            <div className="border border-teal-200 bg-teal-50/40 rounded-lg p-3.5 space-y-2.5">
              <input
                ref={xmlFileInputRef}
                type="file"
                accept=".xml,text/xml,application/xml"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const txt = await file.text();
                  setXmlImportText(txt);
                  await handleImportXmlSubmit(txt);
                }}
              />
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#0F172A]">
                  {tr('Paste or Upload HLAE Campath XML', '粘贴或上传 HLAE Campath XML')}
                </span>
                <button
                  type="button"
                  onClick={() => xmlFileInputRef.current?.click()}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  {tr('Choose .xml File', '选择 .xml 文件')}
                </button>
              </div>
              <textarea
                rows={4}
                value={xmlImportText}
                onChange={(e) => setXmlImportText(e.target.value)}
                placeholder='<campath><points><p t="0.0" x="100" y="-200" z="180" rx="15" ry="90" rz="0" fov="90" /></points></campath>'
                className="w-full p-2.5 rounded-lg border border-slate-200 bg-white font-mono-tabular text-[11px]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setXmlImportOpen(false)}
                  className="px-3 py-1.5 rounded border border-slate-200 bg-white text-xs cursor-pointer"
                >
                  {tr('Cancel', '取消')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportXmlSubmit(xmlImportText)}
                  className="px-3 py-1.5 rounded bg-[#0F172A] text-white text-xs font-semibold cursor-pointer"
                >
                  {tr('Parse & Load Keyframes', '解析并加载关键帧')}
                </button>
              </div>
            </div>
          )}

          {/* Add Keyframe Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={quickCoordsInput}
              onChange={(e) => setQuickCoordsInput(e.target.value)}
              placeholder={tr(
                'Optional CS2 `getpos` or "x y z pitch yaw" to seed keyframe (leave empty to duplicate/increment)',
                '可选：粘贴 CS2 `getpos` 或 "x y z pitch yaw" 坐标（留空则复制上一帧并递增）',
              )}
              className="flex-1 min-w-[260px] px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono-tabular"
            />
            <button
              type="button"
              data-testid="hlae-campath-add-kf-btn"
              onClick={() => void handleAddCampathKeyframe()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-amber-600 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {tr('Add Keyframe', '添加关键帧')}
            </button>
          </div>

          {campathDraft.keyframes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              {tr(
                'No keyframes in XML builder yet. Click Add Keyframe, paste a CS2 getpos string, or import an existing campath.xml.',
                '暂无关键帧。点击「添加关键帧」、粘贴 CS2 getpos 坐标，或导入现有的 campath.xml。',
              )}
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                    <th className="py-2 px-2.5">#</th>
                    <th className="py-2 px-2.5">{tr('Time (s)', '时间 (秒)')}</th>
                    <th className="py-2 px-2.5">X</th>
                    <th className="py-2 px-2.5">Y</th>
                    <th className="py-2 px-2.5">Z</th>
                    <th className="py-2 px-2.5">{tr('Pitch (rx)', '俯仰 (rx)')}</th>
                    <th className="py-2 px-2.5">{tr('Yaw (ry)', '偏航 (ry)')}</th>
                    <th className="py-2 px-2.5">{tr('Roll (rz)', '翻滚 (rz)')}</th>
                    <th className="py-2 px-2.5">FOV</th>
                    <th className="py-2 px-2.5 text-right">{tr('Actions', '操作')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono-tabular tabular-nums">
                  {campathDraft.keyframes.map((kf, idx) => {
                    const updateNum = (field: keyof HlaeCampathKeyframe, val: string) => {
                      const num = Number(val);
                      if (!Number.isFinite(num)) return;
                      setCampathDraft((prev) => ({
                        ...prev,
                        keyframes: prev.keyframes.map((row) =>
                          row.id === kf.id ? { ...row, [field]: num } : row,
                        ),
                      }));
                    };
                    return (
                      <tr key={kf.id} className="hover:bg-slate-50/70">
                        <td className="py-1.5 px-2.5 text-slate-400 font-semibold">{idx + 1}</td>
                        {(['timeSec', 'x', 'y', 'z', 'rx', 'ry', 'rz', 'fov'] as const).map(
                          (field) => (
                            <td key={field} className="py-1.5 px-1.5">
                              <input
                                type="number"
                                step={field === 'timeSec' ? '0.1' : '1'}
                                value={kf[field]}
                                onChange={(e) => updateNum(field, e.target.value)}
                                className="w-20 px-1.5 py-1 rounded border border-slate-200 bg-white text-xs font-mono-tabular tabular-nums"
                              />
                            </td>
                          ),
                        )}
                        <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              void handleDispatchCampathCmd(
                                `spec_mode ${isCsgoEffective ? 6 : 4}; spec_goto ${kf.x} ${kf.y} ${kf.z} ${kf.rx} ${kf.ry}`,
                                `Previewing keyframe #${idx + 1} in ${effectiveGameLabel}.`,
                              )
                            }
                            title={tr(`Jump ${effectiveGameLabel} camera to this keyframe`, `将 ${effectiveGameLabel} 镜头跳转到此关键帧`)}
                            className="px-2 py-1 mr-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-sans font-semibold cursor-pointer"
                          >
                            {tr('Preview', '预览')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next = {
                                ...campathDraft,
                                keyframes: campathDraft.keyframes.filter((r) => r.id !== kf.id),
                              };
                              void saveCampathDraft(next);
                            }}
                            aria-label={`Delete keyframe ${idx + 1}`}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
