import type { GsiGameSource } from '../types/stagex';
import type { Cs2BuildVersion, CsgoBuildVersion } from '../utils/stagexLogic';
import { resolveCommandApiOrigin } from './cs2CommandClient';

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export type HlaeXrayMode = 'BOTH' | 'CT_ONLY' | 'T_ONLY' | 'OFF';

export interface HlaeXrayConfig {
  mode: HlaeXrayMode;
  useCustomColors: boolean;
  ctColor: RgbaColor;
  tColor: RgbaColor;
  selectedPlayerGlow: 0 | 1 | 2;
  silentFactor: number;
}

export interface HlaeNameOverrideEntry {
  id: string;
  matchBy: 'xuid' | 'userId';
  identifier: string;
  originalName: string;
  overrideName: string;
  teamSide?: 'CT' | 'T' | '';
  enabled: boolean;
}

export interface HlaeCampathKeyframe {
  id: string;
  timeSec: number;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  fov: number;
  note?: string;
}

export interface HlaeCampathConfig {
  enabled: boolean;
  drawEnabled: boolean;
  drawKeyframes: boolean;
  campathFilename: string;
  keyframes: HlaeCampathKeyframe[];
}

export interface HlaeLaunchArgsConfig {
  customLoader: boolean;
  noGui: boolean;
  autoStart: boolean;
  steam: boolean;
  insecure: boolean;
  tools: boolean;
  autoKillVconsole2?: boolean;
  console: boolean;
  netconPort: number;
  extraArgs: string;
}

export interface HlaeGsiConfigStatus {
  cfgDir: string | null;
  cfgDirExists: boolean;
  filePath: string | null;
  installed: boolean;
  configuredUri: string | null;
  expectedUri: string;
  uriMatchesLocal: boolean;
  heartbeatSec: number | null;
  needsSync: boolean;
}

export type HlaeGameTarget = 'CS2' | 'CSGO_LEGACY';
export type HlaeTargetGameSetting = 'AUTO' | HlaeGameTarget;
export type { Cs2BuildVersion, CsgoBuildVersion };

export interface HlaeConfig {
  hlaeDir: string;
  cs2ExePath: string;
  csgoExePath: string;
  targetGame?: HlaeTargetGameSetting;
  cs2Build?: Cs2BuildVersion;
  csgoBuild?: CsgoBuildVersion;
  selectedReleaseTag?: string;
  launchArgs: HlaeLaunchArgsConfig;
  xray: HlaeXrayConfig;
  nameOverrides: HlaeNameOverrideEntry[];
  campath: HlaeCampathConfig;
}

export interface HlaeDetectionCandidate {
  dir: string;
  exePath: string;
  exeExists: boolean;
  hookSource2DllPath: string;
  hookSource2Exists: boolean;
  hookSource1DllPath: string;
  hookSource1Exists: boolean;
  isManagedDir: boolean;
  sourceLabel: string;
}

export interface HlaeLatestReleaseInfo {
  tagName: string;
  version: string;
  name: string;
  publishedAt: string;
  htmlUrl: string;
  assetName: string;
  assetSizeBytes: number;
  downloadUrl: string;
  eraLabel?: string;
}

export interface HlaeStatusResponse {
  ok: boolean;
  platform: string;
  windowsHost: boolean;
  windowsBridgeConnected?: boolean;
  windowsBridgeMachineName?: string | null;
  managedInstallDir: string;
  config: HlaeConfig;
  resolved: {
    installDir: string;
    exePath: string;
    exeExists: boolean;
    installedVersion?: string | null;
    hookSource2DllPath: string;
    hookSource2Exists: boolean;
    hookSource1DllPath: string;
    hookSource1Exists: boolean;
    cs2ExePath: string;
    cs2ExeExists: boolean;
    cs2BinDir: string | null;
    detectedCs2PatchVersion?: string | null;
    suggestedCs2Build?: Cs2BuildVersion | null;
    readyToInject: boolean;
    csgoExePath?: string;
    csgoExeExists?: boolean;
    csgoRootDir?: string | null;
    detectedCsgoPatchVersion?: string | null;
    readyToInjectCsgo?: boolean;
  };
  detectedInstallations: HlaeDetectionCandidate[];
  detectedCs2ExePaths: string[];
  detectedCsgoExePaths?: string[];
  launchCommandPreview: string;
  csgoLaunchCommandPreview?: string;
  gsiConfig?: HlaeGsiConfigStatus;
  csgoGsiConfig?: HlaeGsiConfigStatus;
  xrayCommands: string[];
  nameOverrideCommands: string[];
  campathXmlPreview: string;
  detectedGameSource?: GsiGameSource;
  effectiveGame?: HlaeGameTarget;
  latestRelease: HlaeLatestReleaseInfo | null;
  availableReleases?: HlaeLatestReleaseInfo[];
  latestReleaseCheckedAtMs: number | null;
  error?: string;
}

export interface HlaeApiClientOptions {
  endpointUrl?: string;
  token?: string;
}

function buildHeaders(token?: string, json = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (json) headers['Content-Type'] = 'application/json';
  else headers.Accept = 'application/json';
  if (token?.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  return headers;
}

export async function fetchHlaeStatus(opts?: HlaeApiClientOptions): Promise<HlaeStatusResponse | null> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/status`, {
      method: 'GET',
      headers: buildHeaders(opts?.token, false),
    });
    if (!res.ok) return null;
    return (await res.json()) as HlaeStatusResponse;
  } catch {
    return null;
  }
}

export async function rescanHlaePaths(opts?: HlaeApiClientOptions): Promise<HlaeStatusResponse | null> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/detect`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
    });
    if (!res.ok) return null;
    return (await res.json()) as HlaeStatusResponse;
  } catch {
    return null;
  }
}

export async function saveHlaeConfig(
  patch: Partial<{
    hlaeDir: string;
    cs2ExePath: string;
    csgoExePath: string;
    targetGame: HlaeTargetGameSetting;
    cs2Build: Cs2BuildVersion;
    csgoBuild: CsgoBuildVersion;
    selectedReleaseTag: string;
    launchArgs: Partial<HlaeLaunchArgsConfig>;
    xray: Partial<HlaeXrayConfig>;
    nameOverrides: HlaeNameOverrideEntry[];
    campath: Partial<HlaeCampathConfig>;
  }>,
  opts?: HlaeApiClientOptions,
): Promise<{ ok: boolean; status?: HlaeStatusResponse; error?: string }> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/config`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      status?: HlaeStatusResponse;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, status: data.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error saving HLAE config' };
  }
}

export async function saveAndApplyHlaeToNetcon(
  patch: Partial<{
    hlaeDir: string;
    cs2ExePath: string;
    csgoExePath: string;
    targetGame: HlaeTargetGameSetting;
    cs2Build: Cs2BuildVersion;
    csgoBuild: CsgoBuildVersion;
    selectedReleaseTag: string;
    launchArgs: Partial<HlaeLaunchArgsConfig>;
    xray: Partial<HlaeXrayConfig>;
    nameOverrides: HlaeNameOverrideEntry[];
    campath: Partial<HlaeCampathConfig>;
  }>,
  opts?: HlaeApiClientOptions,
): Promise<{
  ok: boolean;
  saved?: boolean;
  netconOk?: boolean;
  commandCount?: number;
  commands?: string[];
  keypressDetail?: string;
  status?: HlaeStatusResponse;
  error?: string;
}> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/save-apply`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      saved?: boolean;
      netconOk?: boolean;
      commandCount?: number;
      commands?: string[];
      keypressDetail?: string;
      status?: HlaeStatusResponse;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return {
      ok: true,
      saved: data.saved,
      netconOk: data.netconOk,
      commandCount: data.commandCount,
      commands: data.commands,
      keypressDetail: data.keypressDetail,
      status: data.status,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error saving HLAE config' };
  }
}

export async function pickHlaeExeNative(
  kind: 'hlae' | 'cs2' | 'csgo',
  initialDir?: string,
  opts?: HlaeApiClientOptions,
): Promise<{ ok: boolean; cancelled?: boolean; unsupported?: boolean; path: string | null; error?: string }> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/pick-exe`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify({ kind, initialDir: initialDir?.trim() || undefined }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      cancelled?: boolean;
      unsupported?: boolean;
      path?: string | null;
      error?: string;
    } | null;
    return {
      ok: Boolean(data?.ok),
      cancelled: data?.cancelled,
      unsupported: data?.unsupported,
      path: data?.path ?? null,
      error: data?.error,
    };
  } catch (err) {
    return { ok: false, path: null, error: err instanceof Error ? err.message : 'Failed to open picker' };
  }
}

export async function checkLatestHlaeRelease(
  opts?: HlaeApiClientOptions,
): Promise<{ ok: boolean; release?: HlaeLatestReleaseInfo; status?: HlaeStatusResponse; error?: string }> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/latest-release`, {
      method: 'GET',
      headers: buildHeaders(opts?.token, false),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      release?: HlaeLatestReleaseInfo;
      status?: HlaeStatusResponse;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, release: data.release, status: data.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to check GitHub release' };
  }
}

export async function fetchHlaeReleases(
  opts?: HlaeApiClientOptions,
): Promise<{
  ok: boolean;
  latest?: HlaeLatestReleaseInfo | null;
  releases?: HlaeLatestReleaseInfo[];
  status?: HlaeStatusResponse;
  error?: string;
}> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/releases`, {
      method: 'GET',
      headers: buildHeaders(opts?.token, false),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      latest?: HlaeLatestReleaseInfo | null;
      releases?: HlaeLatestReleaseInfo[];
      status?: HlaeStatusResponse;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, latest: data.latest, releases: data.releases, status: data.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to fetch HLAE releases' };
  }
}

export async function installHlaeVersion(
  targetDir?: string,
  tagName?: string,
  opts?: HlaeApiClientOptions,
): Promise<{
  ok: boolean;
  release?: HlaeLatestReleaseInfo;
  installDir?: string;
  extractedCount?: number;
  status?: HlaeStatusResponse;
  error?: string;
}> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/install`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify({
        targetDir: targetDir?.trim() || undefined,
        tagName: tagName?.trim() || undefined,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      release?: HlaeLatestReleaseInfo;
      installDir?: string;
      extractedCount?: number;
      status?: HlaeStatusResponse;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return {
      ok: true,
      release: data.release,
      installDir: data.installDir,
      extractedCount: data.extractedCount,
      status: data.status,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to install HLAE' };
  }
}

export async function installLatestHlae(
  targetDir?: string,
  opts?: HlaeApiClientOptions,
) {
  return installHlaeVersion(targetDir, undefined, opts);
}

export async function launchHlaeForGame(
  game: HlaeGameTarget,
  opts?: HlaeApiClientOptions,
): Promise<{
  ok: boolean;
  game?: HlaeGameTarget;
  commandPreview?: string;
  killfeedSourceCommands?: string[];
  mirvScriptFilePath?: string;
  gsiSynced?: boolean;
  gsiFilePath?: string;
  vconsole2AutoKillScheduled?: boolean;
  status?: HlaeStatusResponse;
  error?: string;
}> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/launch`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify({ game }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      game?: HlaeGameTarget;
      commandPreview?: string;
      killfeedSourceCommands?: string[];
      mirvScriptFilePath?: string;
      gsiSynced?: boolean;
      gsiFilePath?: string;
      vconsole2AutoKillScheduled?: boolean;
      status?: HlaeStatusResponse;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, game, commandPreview: data?.commandPreview, error: data?.error || `HTTP ${res.status}` };
    }
    return {
      ok: true,
      game: data.game ?? game,
      commandPreview: data.commandPreview,
      killfeedSourceCommands: data.killfeedSourceCommands,
      mirvScriptFilePath: data.mirvScriptFilePath,
      gsiSynced: data.gsiSynced,
      gsiFilePath: data.gsiFilePath,
      vconsole2AutoKillScheduled: data.vconsole2AutoKillScheduled,
      status: data.status,
    };
  } catch (err) {
    return { ok: false, game, error: err instanceof Error ? err.message : 'Failed to launch HLAE' };
  }
}

export async function killVconsole2Process(
  opts?: HlaeApiClientOptions,
): Promise<{ ok: boolean; killed?: boolean; detail?: string; error?: string }> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/kill-vconsole2`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify({}),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      killed?: boolean;
      detail?: string;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, killed: data.killed, detail: data.detail };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to terminate vconsole2.exe' };
  }
}

export async function launchHlaeWithCs2(opts?: HlaeApiClientOptions) {
  return launchHlaeForGame('CS2', opts);
}

export async function launchHlaeWithCsgo(opts?: HlaeApiClientOptions) {
  return launchHlaeForGame('CSGO_LEGACY', opts);
}

export async function installHlaeGsiConfig(
  game: HlaeGameTarget = 'CS2',
  opts?: HlaeApiClientOptions,
): Promise<{
  ok: boolean;
  game?: HlaeGameTarget;
  filePath?: string;
  uri?: string;
  status?: HlaeStatusResponse;
  error?: string;
}> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/install-gsi`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify({ game }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      game?: HlaeGameTarget;
      filePath?: string;
      uri?: string;
      status?: HlaeStatusResponse;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, game, error: data?.error || `HTTP ${res.status}` };
    }
    return {
      ok: true,
      game: data.game ?? game,
      filePath: data.filePath,
      uri: data.uri,
      status: data.status,
    };
  } catch (err) {
    return { ok: false, game, error: err instanceof Error ? err.message : 'Failed to sync GSI config' };
  }
}

export async function sendHlaeCommands(
  commands: string | string[],
  source = 'hlae',
  opts?: HlaeApiClientOptions,
): Promise<{ ok: boolean; cmd?: string; keypressDetail?: string; error?: string }> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/command`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify(
        Array.isArray(commands) ? { commands, source } : { cmd: commands, source },
      ),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      cmd?: string;
      keypressDetail?: string;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, cmd: data.cmd, keypressDetail: data.keypressDetail };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to send HLAE command' };
  }
}

export async function applyHlaeXray(
  xray: HlaeXrayConfig,
  opts?: HlaeApiClientOptions,
): Promise<{ ok: boolean; status?: HlaeStatusResponse; keypressDetail?: string; error?: string }> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/xray/apply`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify({ xray }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      status?: HlaeStatusResponse;
      keypressDetail?: string;
      error?: string;
    } | null;
    return {
      ok: Boolean(res.ok && data?.ok),
      status: data?.status,
      keypressDetail: data?.keypressDetail,
      error: data?.error || (!res.ok ? `HTTP ${res.status}` : undefined),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to apply X-ray commands' };
  }
}

export async function applyHlaeNameOverrides(
  nameOverrides: HlaeNameOverrideEntry[],
  opts?: HlaeApiClientOptions,
): Promise<{ ok: boolean; status?: HlaeStatusResponse; keypressDetail?: string; error?: string }> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/names/apply`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify({ nameOverrides }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      status?: HlaeStatusResponse;
      keypressDetail?: string;
      error?: string;
    } | null;
    return {
      ok: Boolean(res.ok && data?.ok),
      status: data?.status,
      keypressDetail: data?.keypressDetail,
      error: data?.error || (!res.ok ? `HTTP ${res.status}` : undefined),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to apply name overrides' };
  }
}

export async function importHlaeCampathXml(
  xml: string,
  opts?: HlaeApiClientOptions,
): Promise<{ ok: boolean; importedCount?: number; status?: HlaeStatusResponse; error?: string }> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/campath/import-xml`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
      body: JSON.stringify({ xml }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      importedCount?: number;
      status?: HlaeStatusResponse;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, importedCount: data.importedCount, status: data.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to import XML' };
  }
}

export async function exportHlaeCampathXml(
  opts?: HlaeApiClientOptions,
): Promise<{
  ok: boolean;
  writtenToDisk?: boolean;
  filePath?: string | null;
  loadCommand?: string;
  xmlContent?: string;
  notice?: string | null;
  error?: string;
}> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/campath/export-xml`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      writtenToDisk?: boolean;
      filePath?: string | null;
      loadCommand?: string;
      xmlContent?: string;
      notice?: string | null;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return {
      ok: true,
      writtenToDisk: data.writtenToDisk,
      filePath: data.filePath,
      loadCommand: data.loadCommand,
      xmlContent: data.xmlContent,
      notice: data.notice,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to export Campath XML' };
  }
}

export async function exportHlaeCfgPreset(
  opts?: HlaeApiClientOptions,
): Promise<{
  ok: boolean;
  writtenToDisk?: boolean;
  filePath?: string | null;
  cfgContent?: string;
  notice?: string | null;
  error?: string;
}> {
  const origin = resolveCommandApiOrigin(opts?.endpointUrl);
  try {
    const res = await fetch(`${origin}/api/hlae/export-cfg`, {
      method: 'POST',
      headers: buildHeaders(opts?.token),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      writtenToDisk?: boolean;
      filePath?: string | null;
      cfgContent?: string;
      notice?: string | null;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return {
      ok: true,
      writtenToDisk: data.writtenToDisk,
      filePath: data.filePath,
      cfgContent: data.cfgContent,
      notice: data.notice,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to export CFG' };
  }
}
