/**
 * StageX HLAE (Half-Life Advanced Effects) Path Finder, Safe Installer & CS2 Studio Controller
 * -------------------------------------------------------------------------------------------
 * Supports:
 *  - Auto-detecting local HLAE (`HLAE.exe`, `x64/AfxHookSource2.dll`) and CS2 (`cs2.exe`)
 *  - Checking & installing latest official HLAE release from GitHub (`advancedfx/advancedfx`)
 *    with strict HTTPS SSRF allowlisting and Zip-Slip path confinement
 *  - Launching CS2 via HLAE (`-customLoader -hookDllPath ...`) or copying launch flags
 *  - Spectate CT / T player X-ray & glow controls (`spec_show_xray`, `mirv_colors glow`, `mirv_fix`)
 *  - Live / CFG player name overrides (`mirv_replace_name byXuid` / `byUserId`)
 *  - Campath studio (`mirv_campath` live commands + safe XML import/export)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile, spawn } from 'node:child_process';
import { detectLocalCs2CfgDir, detectLocalCsgoCfgDir } from './cs2CommandBridge';
import { buildCs2MirvScriptTemplate, buildCsgoMirvPglCommands } from './mirvBridge';
import { buildGsiCfgContent } from '../src/utils/gsiConfig';
import type { GsiGameSource } from '../src/types/stagex';
import {
  CURATED_HLAE_RELEASES,
  getCs2BuildProfile,
  getCsgoBuildProfile,
  inferCs2BuildFromPatchVersion,
  normalizeCs2BuildVersion,
  normalizeCsgoBuildVersion,
  resolveEffectiveHlaeGame,
  type Cs2BuildVersion,
  type CsgoBuildVersion,
  type HlaeTargetGameSetting,
} from '../src/utils/stagexLogic';

export type HlaeGameTarget = 'CS2' | 'CSGO_LEGACY';
export {
  CURATED_HLAE_RELEASES,
  getCs2BuildProfile,
  getCsgoBuildProfile,
  inferCs2BuildFromPatchVersion,
  normalizeCs2BuildVersion,
  normalizeCsgoBuildVersion,
  type Cs2BuildVersion,
  type CsgoBuildVersion,
  type HlaeTargetGameSetting,
};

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

export interface HlaeConfig {
  hlaeDir: string;
  cs2ExePath: string;
  csgoExePath: string;
  targetGame: HlaeTargetGameSetting;
  cs2Build: Cs2BuildVersion;
  csgoBuild: CsgoBuildVersion;
  selectedReleaseTag: string;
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
  ok: true;
  platform: NodeJS.Platform;
  windowsHost: boolean;
  windowsBridgeConnected?: boolean;
  windowsBridgeMachineName?: string | null;
  managedInstallDir: string;
  config: HlaeConfig;
  resolved: {
    installDir: string;
    exePath: string;
    exeExists: boolean;
    installedVersion: string | null;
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
    csgoExePath: string;
    csgoExeExists: boolean;
    csgoRootDir: string | null;
    detectedCsgoPatchVersion?: string | null;
    readyToInjectCsgo: boolean;
  };
  detectedInstallations: HlaeDetectionCandidate[];
  detectedCs2ExePaths: string[];
  detectedCsgoExePaths: string[];
  launchCommandPreview: string;
  csgoLaunchCommandPreview: string;
  gsiConfig: HlaeGsiConfigStatus;
  csgoGsiConfig: HlaeGsiConfigStatus;
  xrayCommands: string[];
  nameOverrideCommands: string[];
  campathXmlPreview: string;
  detectedGameSource: GsiGameSource;
  effectiveGame: HlaeGameTarget;
  latestRelease: HlaeLatestReleaseInfo | null;
  availableReleases: HlaeLatestReleaseInfo[];
  latestReleaseCheckedAtMs: number | null;
}

export interface HlaeWindowsBridgeSnapshot {
  connected: boolean;
  machineName: string | null;
  scan: {
    hlaeDir: string;
    exePath: string;
    exeExists: boolean;
    installedVersion: string | null;
    hookSource2DllPath: string;
    hookSource2Exists: boolean;
    hookSource1DllPath: string;
    hookSource1Exists: boolean;
    cs2ExePath: string;
    cs2ExeExists: boolean;
    csgoExePath: string;
    csgoExeExists: boolean;
    detectedInstallations: HlaeDetectionCandidate[];
    detectedCs2ExePaths: string[];
    detectedCsgoExePaths: string[];
    gsiConfig: HlaeGsiConfigStatus | null;
    csgoGsiConfig: HlaeGsiConfigStatus | null;
  } | null;
}

export const DEFAULT_HLAE_CONFIG: HlaeConfig = {
  hlaeDir: '',
  cs2ExePath: '',
  csgoExePath: '',
  targetGame: 'AUTO',
  cs2Build: 'CS2_LATEST',
  csgoBuild: 'CSGO_2023_LEGACY',
  selectedReleaseTag: '',
  launchArgs: {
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
  },
  xray: {
    mode: 'BOTH',
    useCustomColors: false,
    ctColor: { r: 96, g: 182, b: 255, a: 255 },
    tColor: { r: 245, g: 168, b: 64, a: 255 },
    selectedPlayerGlow: 1,
    silentFactor: 0.4,
  },
  nameOverrides: [],
  campath: {
    enabled: true,
    drawEnabled: true,
    drawKeyframes: true,
    campathFilename: 'stagex_campath.xml',
    keyframes: [],
  },
};

const GITHUB_RELEASE_API_URL =
  'https://api.github.com/repos/advancedfx/advancedfx/releases/latest';
const GITHUB_RELEASES_LIST_API_URL =
  'https://api.github.com/repos/advancedfx/advancedfx/releases?per_page=100';
const GITHUB_RELEASES_MAX_PAGES = 3;
const GITHUB_RELEASE_BY_TAG_API_PREFIX =
  'https://api.github.com/repos/advancedfx/advancedfx/releases/tags/';
const HLAE_VERSION_MARKER_FILENAME = '.stagex-hlae-version.json';

const ALLOWED_DOWNLOAD_HOSTS = new Set<string>([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'codeload.github.com',
]);

const MAX_PATH_LENGTH = 500;
const MAX_DOWNLOAD_BYTES = 250 * 1024 * 1024;
const MAX_EXTRACT_TOTAL_BYTES = 512 * 1024 * 1024;
const MAX_EXTRACT_ENTRY_BYTES = 256 * 1024 * 1024;
const MAX_EXTRACT_ENTRIES = 3000;
const MAX_HLAE_BATCH_LENGTH = 8192;
const MAX_HLAE_BATCH_COMMANDS = 96;

export const CSGO_STARTUP_CROSSHAIR_COMMAND =
  'apply_crosshair_code CSGO-yETJj-4nmYh-Usyvb-nPnFp-cSeZH';
export const CS2_TOOLS_STARTUP_CROSSHAIR_COMMAND =
  'apply_crosshair_code CSKMESuMCjkQGv6fnA8ypUAO2zLXRxatBLE9yRBifhuKUU';

export const HLAE_GAME_START_COMMANDS: readonly string[] = [
  'cl_drawhud 1',
  'cl_draw_only_deathnotices 1',
  'cl_drawhud_force_deathnotices -1',
  'fps_max 0',
  'snd_mute_losefocus 0',
  'engine_no_focus_sleep 0',
  'cl_obs_interp_enable 0',
  'spec_autodirector 0',
  'spec_replay_autostart 0',
  'spec_show_xray 1',
  'viewmodel_fov 68',
  'viewmodel_offset_x 2.5',
  'viewmodel_offset_y 2',
  'viewmodel_offset_z -1',
];

const HLAE_STARTUP_CVAR_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['cl_drawhud', '1'],
  ['cl_draw_only_deathnotices', '1'],
  ['cl_drawhud_force_deathnotices', '-1'],
  ['fps_max', '0'],
  ['snd_mute_losefocus', '0'],
  ['engine_no_focus_sleep', '0'],
  ['cl_obs_interp_enable', '0'],
  ['spec_autodirector', '0'],
  ['spec_replay_autostart', '0'],
  ['spec_show_xray', '1'],
  ['viewmodel_fov', '68'],
  ['viewmodel_offset_x', '2.5'],
  ['viewmodel_offset_y', '2'],
  ['viewmodel_offset_z', '-1'],
];

export const CS2_CROSSHAIR_CVAR_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['cl_crosshair_drawoutline', '1'],
  ['cl_crosshair_dynamic_maxdist_splitratio', '1'],
  ['cl_crosshair_dynamic_splitalpha_innermod', '0'],
  ['cl_crosshair_dynamic_splitalpha_outermod', '1'],
  ['cl_crosshair_dynamic_splitdist', '3'],
  ['cl_crosshair_dynamic_spread_limit', '255'],
  ['cl_crosshair_gap', '4'],
  ['cl_crosshair_length', '8'],
  ['cl_crosshair_recoil', '1'],
  ['cl_crosshair_screen_height', '1080'],
  ['cl_crosshair_t', '0'],
  ['cl_crosshair_thickness', '2'],
  ['cl_crosshaircolor_a', '255'],
  ['cl_crosshaircolor_b', '0'],
  ['cl_crosshaircolor_g', '255'],
  ['cl_crosshaircolor_r', '0'],
  ['cl_crosshairdot', '0'],
  ['cl_crosshairstyle', '4'],
];

export const CS2_CROSSHAIR_GAME_START_COMMANDS: readonly string[] =
  CS2_CROSSHAIR_CVAR_PAIRS.map(([cvar, val]) => `${cvar} ${val}`);

export const CSGO_CROSSHAIR_CVAR_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['cl_crosshairstyle', '4'],
  ['cl_crosshairsize', '3.5'],
  ['cl_crosshairthickness', '1'],
  ['cl_crosshairgap', '0'],
  ['cl_crosshairdot', '0'],
  ['cl_crosshair_t', '0'],
  ['cl_crosshair_drawoutline', '1'],
  ['cl_crosshair_outlinethickness', '1'],
  ['cl_crosshaircolor', '5'],
  ['cl_crosshaircolor_r', '0'],
  ['cl_crosshaircolor_g', '255'],
  ['cl_crosshaircolor_b', '0'],
  ['cl_crosshairusealpha', '1'],
  ['cl_crosshairalpha', '255'],
  ['cl_crosshair_dynamic_maxdist_splitratio', '1'],
  ['cl_crosshair_dynamic_splitalpha_innermod', '0'],
  ['cl_crosshair_dynamic_splitalpha_outermod', '1'],
  ['cl_crosshair_dynamic_splitdist', '3'],
];

export const CSGO_CROSSHAIR_GAME_START_COMMANDS: readonly string[] =
  CSGO_CROSSHAIR_CVAR_PAIRS.map(([cvar, val]) => `${cvar} ${val}`);

export const CS2_ONLY_GAME_START_COMMANDS: readonly string[] = [
  'cl_spec_mode 2',
  'cl_trueview_show_status 0',
];

export const CSGO_ONLY_GAME_START_COMMANDS: readonly string[] = [
  'cl_spec_mode 4',
];

const CS2_ONLY_STARTUP_CVAR_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['cl_spec_mode', '2'],
  ['cl_trueview_show_status', '0'],
  ...CS2_CROSSHAIR_CVAR_PAIRS,
];

const CSGO_ONLY_STARTUP_CVAR_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['cl_spec_mode', '4'],
  ...CSGO_CROSSHAIR_CVAR_PAIRS,
];

export const VCONSOLE2_AUTO_KILL_DELAYS_MS: readonly number[] = [8000, 15000, 25000, 40000];

export function buildWindowsLaunchBatContent(
  launchCommandLine: string,
  options?: { killVconsole2?: boolean; delaySec?: number },
): string {
  const lines = ['@echo off', `start "" ${launchCommandLine}`];
  if (options?.killVconsole2) {
    const delay =
      typeof options.delaySec === 'number' && Number.isFinite(options.delaySec)
        ? Math.max(1, Math.min(60, Math.round(options.delaySec)))
        : 8;
    lines.push(`timeout /t ${delay} /nobreak >nul`);
    lines.push('taskkill /f /im vconsole2.exe >nul 2>&1');
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function buildCs2VacSteamLaunchBat(delaySec = 8): string {
  return buildWindowsLaunchBatContent('"steam://rungameid/730"', {
    killVconsole2: true,
    delaySec,
  });
}

export function hasToolsLaunchFlag(extraArgs: string): boolean {
  return (extraArgs || '')
    .trim()
    .split(/\s+/)
    .some((token) => token.toLowerCase() === '-tools');
}

export const STAGEX_MIRV_SCRIPT_FILENAME = 'stagex_killfeed.js';

export function buildHlaeKillfeedStartupCommands(params: {
  game: HlaeGameTarget;
  mirvWsUrl: string;
  includeCs2MirvScript?: boolean;
}): string[] {
  if (params.game === 'CSGO_LEGACY') {
    return buildCsgoMirvPglCommands(params.mirvWsUrl);
  }
  if (params.game === 'CS2' && params.includeCs2MirvScript !== false) {
    return [`mirv_script_load "${STAGEX_MIRV_SCRIPT_FILENAME}"`];
  }
  return [];
}

export function ensureCs2MirvScriptSnippet(
  hlaeInstallDir: string,
  wsUrl: string,
): { ok: boolean; filePath?: string; scriptName: string; error?: string } {
  const trimmed = (hlaeInstallDir || '').trim();
  if (!trimmed || !isSafeFilesystemPath(trimmed)) {
    return {
      ok: false,
      scriptName: STAGEX_MIRV_SCRIPT_FILENAME,
      error: 'Invalid HLAE install directory.',
    };
  }
  const resolvedInstall = path.resolve(trimmed);
  const snippetsDir = path.resolve(
    resolvedInstall,
    'resources',
    'AfxHookSource2',
    'snippets',
  );
  if (!snippetsDir.startsWith(resolvedInstall + path.sep)) {
    return {
      ok: false,
      scriptName: STAGEX_MIRV_SCRIPT_FILENAME,
      error: 'Invalid HLAE snippets directory.',
    };
  }
  const destPath = path.resolve(snippetsDir, STAGEX_MIRV_SCRIPT_FILENAME);
  if (!destPath.startsWith(snippetsDir + path.sep)) {
    return {
      ok: false,
      scriptName: STAGEX_MIRV_SCRIPT_FILENAME,
      error: 'Invalid stagex_killfeed.js destination path.',
    };
  }
  try {
    fs.mkdirSync(snippetsDir, { recursive: true });
    fs.writeFileSync(destPath, buildCs2MirvScriptTemplate(wsUrl), 'utf8');
    return {
      ok: true,
      filePath: destPath,
      scriptName: STAGEX_MIRV_SCRIPT_FILENAME,
    };
  } catch (err) {
    return {
      ok: false,
      scriptName: STAGEX_MIRV_SCRIPT_FILENAME,
      error: err instanceof Error ? err.message : 'Unable to write stagex_killfeed.js.',
    };
  }
}

export function buildHlaeStartupCommands(
  game: HlaeGameTarget,
  launchArgs: Pick<HlaeLaunchArgsConfig, 'extraArgs'> &
    Partial<Pick<HlaeLaunchArgsConfig, 'tools'>>,
  csgoBuild: CsgoBuildVersion = 'CSGO_2023_LEGACY',
  options?: {
    mirvWsUrl?: string;
    includeKillfeedSource?: boolean;
    includeCs2MirvScript?: boolean;
    cs2Build?: Cs2BuildVersion;
  },
): string[] {
  const includeKillfeedSource = options?.includeKillfeedSource !== false;
  const mirvWsUrl = (options?.mirvWsUrl || '').trim() || 'ws://127.0.0.1:3001/mirv';
  const cs2Profile = getCs2BuildProfile(options?.cs2Build);
  const effectiveIncludeCs2Mirv =
    options?.includeCs2MirvScript !== undefined
      ? options.includeCs2MirvScript && cs2Profile.supportsMirvScript
      : cs2Profile.supportsMirvScript;
  const killfeedCmds = includeKillfeedSource
    ? buildHlaeKillfeedStartupCommands({
        game,
        mirvWsUrl,
        includeCs2MirvScript: effectiveIncludeCs2Mirv,
      })
    : [];

  if (game === 'CSGO_LEGACY') {
    const profile = getCsgoBuildProfile(csgoBuild);
    const cmds = [
      ...HLAE_GAME_START_COMMANDS.filter((cmd) => {
        if (!profile.supportsObsInterpCvar && cmd.startsWith('cl_obs_interp_enable ')) {
          return false;
        }
        if (
          !profile.supportsForceDeathnoticesCvar &&
          cmd.startsWith('cl_drawhud_force_deathnotices ')
        ) {
          return false;
        }
        return true;
      }),
      ...CSGO_ONLY_GAME_START_COMMANDS,
    ];
    if (profile.supportsCrosshairCode) {
      cmds.push(CSGO_STARTUP_CROSSHAIR_COMMAND);
    }
    cmds.push(...CSGO_CROSSHAIR_GAME_START_COMMANDS);
    cmds.push(...killfeedCmds);
    return cmds;
  }

  const cs2OnlyFiltered = CS2_ONLY_GAME_START_COMMANDS.filter((cmd) => {
    if (!cs2Profile.supportsTrueViewCvar && cmd.startsWith('cl_trueview_show_status ')) {
      return false;
    }
    return true;
  });
  const cs2CrosshairFiltered = CS2_CROSSHAIR_GAME_START_COMMANDS.filter((cmd) => {
    if (
      !cs2Profile.supportsCrosshairScreenHeight &&
      cmd.startsWith('cl_crosshair_screen_height ')
    ) {
      return false;
    }
    if (!cs2Profile.supportsCrosshairRecoil && cmd.startsWith('cl_crosshair_recoil ')) {
      return false;
    }
    return true;
  });

  const cmds = [...HLAE_GAME_START_COMMANDS, ...cs2OnlyFiltered];
  if (
    game === 'CS2' &&
    cs2Profile.supportsToolsMode &&
    (launchArgs.tools === true || hasToolsLaunchFlag(launchArgs.extraArgs))
  ) {
    cmds.push(CS2_TOOLS_STARTUP_CROSSHAIR_COMMAND);
  }
  cmds.push(...cs2CrosshairFiltered);
  cmds.push(...killfeedCmds);
  return cmds;
}

const ALLOWED_HLAE_COMMANDS = new Set<string>([
  'spec_show_xray',
  'spec_xray',
  'spec_glow_silent_factor',
  'spec_mode',
  'spec_goto',
  'spec_player',
  'spec_player_by_accountid',
  'spec_player_by_name',
  'spec_next',
  'spec_prev',
  'spec_lock_to_accountid',
  'spec_autodirector',
  'spec_replay_autostart',
  'cl_drawhud',
  'cl_draw_only_deathnotices',
  'cl_drawhud_force_deathnotices',
  'cl_trueview_show_status',
  'cl_obs_interp_enable',
  'cl_spec_mode',
  'apply_crosshair_code',
  'cl_crosshair_drawoutline',
  'cl_crosshair_outlinethickness',
  'cl_crosshair_dynamic_maxdist_splitratio',
  'cl_crosshair_dynamic_splitalpha_innermod',
  'cl_crosshair_dynamic_splitalpha_outermod',
  'cl_crosshair_dynamic_splitdist',
  'cl_crosshair_dynamic_spread_limit',
  'cl_crosshair_gap',
  'cl_crosshairgap',
  'cl_crosshair_length',
  'cl_crosshairsize',
  'cl_crosshair_recoil',
  'cl_crosshair_screen_height',
  'cl_crosshair_t',
  'cl_crosshair_thickness',
  'cl_crosshairthickness',
  'cl_crosshaircolor',
  'cl_crosshaircolor_a',
  'cl_crosshaircolor_b',
  'cl_crosshaircolor_g',
  'cl_crosshaircolor_r',
  'cl_crosshairusealpha',
  'cl_crosshairalpha',
  'cl_crosshairdot',
  'cl_crosshairstyle',
  'viewmodel_fov',
  'viewmodel_offset_x',
  'viewmodel_offset_y',
  'viewmodel_offset_z',
  'fps_max',
  'snd_mute_losefocus',
  'engine_no_focus_sleep',
  'mirv_pgl',
  'mirv_script_load',
  'mirv_colors',
  'mirv_glow',
  'mirv_fix',
  'mirv_replace_name',
  'mirv_campath',
  'mirv_cam',
  'mirv_fov',
  'mirv_input',
  'mirv_streams',
  'mirv_time',
  'mirv_callevents',
  'mirv_deathmsg',
  'mirv_cvar_hack',
  'mirv_snd_timescale',
  'demo_pause',
  'demo_resume',
  'demo_togglepause',
  'demo_gototick',
  'demo_timescale',
  'host_timescale',
  'echo',
]);

const SAFE_HLAE_LINE_REGEX = /^[a-zA-Z0-9_.\-\s"':/+\[\]()]+$/;

function cloneDefaultHlaeConfig(): HlaeConfig {
  return JSON.parse(JSON.stringify(DEFAULT_HLAE_CONFIG)) as HlaeConfig;
}

export function isSafeFilesystemPath(rawPath: string): boolean {
  const trimmed = (rawPath || '').trim();
  if (!trimmed || trimmed.length > MAX_PATH_LENGTH) return false;
  if (/[\r\n\0]/.test(trimmed)) return false;
  return true;
}

function clampByte(n: unknown, fallback: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(255, Math.round(num)));
}

export function normalizeHlaeTargetGame(raw: unknown): HlaeTargetGameSetting {
  if (raw === 'CS2' || raw === 'CSGO_LEGACY') return raw;
  return 'AUTO';
}

function clampNum(n: unknown, min: number, max: number, fallback: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeSafeSlugFilename(raw: unknown, fallback: string, ext: string): string {
  const base = typeof raw === 'string' ? path.basename(raw.trim()) : '';
  const stem = base
    .replace(new RegExp(`${ext.replace('.', '\\.')}$`, 'i'), '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `${stem || fallback}${ext}`;
}

export function normalizeHlaeXrayConfig(raw: unknown): HlaeXrayConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const mode: HlaeXrayMode =
    src.mode === 'CT_ONLY' || src.mode === 'T_ONLY' || src.mode === 'OFF' || src.mode === 'BOTH'
      ? src.mode
      : 'BOTH';
  const rawCt =
    src.ctColor && typeof src.ctColor === 'object'
      ? (src.ctColor as Record<string, unknown>)
      : {};
  const rawT =
    src.tColor && typeof src.tColor === 'object' ? (src.tColor as Record<string, unknown>) : {};
  const selectedRaw = Number(src.selectedPlayerGlow);
  const selectedPlayerGlow: 0 | 1 | 2 = selectedRaw === 0 ? 0 : selectedRaw === 2 ? 2 : 1;

  return {
    mode,
    useCustomColors: Boolean(src.useCustomColors),
    ctColor: {
      r: clampByte(rawCt.r, DEFAULT_HLAE_CONFIG.xray.ctColor.r),
      g: clampByte(rawCt.g, DEFAULT_HLAE_CONFIG.xray.ctColor.g),
      b: clampByte(rawCt.b, DEFAULT_HLAE_CONFIG.xray.ctColor.b),
      a: clampByte(rawCt.a, DEFAULT_HLAE_CONFIG.xray.ctColor.a),
    },
    tColor: {
      r: clampByte(rawT.r, DEFAULT_HLAE_CONFIG.xray.tColor.r),
      g: clampByte(rawT.g, DEFAULT_HLAE_CONFIG.xray.tColor.g),
      b: clampByte(rawT.b, DEFAULT_HLAE_CONFIG.xray.tColor.b),
      a: clampByte(rawT.a, DEFAULT_HLAE_CONFIG.xray.tColor.a),
    },
    selectedPlayerGlow,
    silentFactor: Number(clampNum(src.silentFactor, 0, 1, 0.4).toFixed(2)),
  };
}

export function sanitizeOverrideDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\0\t";`$\\|<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}

export function normalizeHlaeNameOverrides(raw: unknown): HlaeNameOverrideEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: HlaeNameOverrideEntry[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const matchBy: 'xuid' | 'userId' = obj.matchBy === 'userId' ? 'userId' : 'xuid';
    const rawId = typeof obj.identifier === 'string' ? obj.identifier.trim() : '';
    const cleanId =
      matchBy === 'xuid' ? rawId.replace(/^x/i, '').replace(/\D+/g, '') : rawId.replace(/\D+/g, '');

    if (matchBy === 'xuid' && !/^\d{17}$/.test(cleanId)) continue;
    if (matchBy === 'userId' && (!/^\d{1,6}$/.test(cleanId) || Number(cleanId) <= 0)) continue;

    const overrideName = sanitizeOverrideDisplayName(obj.overrideName);
    const originalName = sanitizeOverrideDisplayName(obj.originalName);
    const key = `${matchBy}:${cleanId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const teamSide = obj.teamSide === 'CT' || obj.teamSide === 'T' ? obj.teamSide : '';
    entries.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim().slice(0, 64)
          : `${matchBy}-${cleanId}`,
      matchBy,
      identifier: cleanId,
      originalName,
      overrideName: overrideName || originalName || `Player ${cleanId.slice(-4)}`,
      teamSide,
      enabled: obj.enabled !== false,
    });
    if (entries.length >= 64) break;
  }

  return entries;
}

export function normalizeHlaeCampathConfig(raw: unknown): HlaeCampathConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawKfs = Array.isArray(src.keyframes) ? src.keyframes : [];
  const keyframes: HlaeCampathKeyframe[] = [];

  for (let i = 0; i < rawKfs.length && keyframes.length < 200; i++) {
    const kf = rawKfs[i];
    if (!kf || typeof kf !== 'object') continue;
    const obj = kf as Record<string, unknown>;
    const timeSec = Number(clampNum(obj.timeSec, 0, 86400, i * 2).toFixed(4));
    const x = Number(clampNum(obj.x, -100000, 100000, 0).toFixed(3));
    const y = Number(clampNum(obj.y, -100000, 100000, 0).toFixed(3));
    const z = Number(clampNum(obj.z, -100000, 100000, 0).toFixed(3));
    const rx = Number(clampNum(obj.rx, -360, 360, 0).toFixed(3));
    const ry = Number(clampNum(obj.ry, -360, 360, 0).toFixed(3));
    const rz = Number(clampNum(obj.rz, -360, 360, 0).toFixed(3));
    const fov = Number(clampNum(obj.fov, 5, 160, 90).toFixed(2));
    const note = sanitizeOverrideDisplayName(obj.note);
    keyframes.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim().slice(0, 64)
          : `kf-${i + 1}-${Math.round(timeSec * 1000)}`,
      timeSec,
      x,
      y,
      z,
      rx,
      ry,
      rz,
      fov,
      ...(note ? { note } : {}),
    });
  }

  keyframes.sort((a, b) => a.timeSec - b.timeSec);

  return {
    enabled: src.enabled !== false,
    drawEnabled: src.drawEnabled !== false,
    drawKeyframes: src.drawKeyframes !== false,
    campathFilename: sanitizeSafeSlugFilename(src.campathFilename, 'stagex_campath', '.xml'),
    keyframes,
  };
}

export function normalizeHlaeLaunchArgs(raw: unknown): HlaeLaunchArgsConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const portRaw = Number(src.netconPort);
  const netconPort =
    Number.isInteger(portRaw) && portRaw >= 1 && portRaw <= 65535 ? portRaw : 2121;
  const extraRaw = typeof src.extraArgs === 'string' ? src.extraArgs : '';
  const extraArgs = extraRaw
    .replace(/[\r\n\0`$\\|<>;&]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);

  return {
    customLoader: src.customLoader !== false,
    noGui: Boolean(src.noGui),
    autoStart: src.autoStart !== false,
    steam: src.steam !== false,
    insecure: src.insecure !== false,
    tools: src.tools !== false,
    autoKillVconsole2: src.autoKillVconsole2 !== false,
    console: src.console !== false,
    netconPort,
    extraArgs,
  };
}

function isWindowsDrivePath(p: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(p.trim());
}

function normalizeWindowsPathString(raw: string): string {
  return raw.trim().replace(/^["']+|["']+$/g, '').replace(/\//g, '\\').replace(/\\+$/, '');
}

/**
 * Normalizes a folder OR HLAE.exe path into the containing directory.
 * Preserves Windows drive paths (`C:\HLAE`) intact even when running on a Linux cloud server.
 */
export function resolveHlaeInstallDirFromInput(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed || !isSafeFilesystemPath(trimmed)) return '';
  const cleaned = trimmed.replace(/^["']+|["']+$/g, '');
  if (!isSafeFilesystemPath(cleaned)) return '';
  if (isWindowsDrivePath(cleaned)) {
    const winNormalized = normalizeWindowsPathString(cleaned);
    if (winNormalized.toLowerCase().endsWith('.exe')) {
      const idx = winNormalized.lastIndexOf('\\');
      return idx > 2 ? winNormalized.slice(0, idx) : winNormalized;
    }
    return winNormalized;
  }
  if (cleaned.toLowerCase().endsWith('.exe')) {
    return path.dirname(path.resolve(cleaned));
  }
  return path.resolve(cleaned);
}

export function inspectHlaeDirectory(
  dirPath: string,
  managedInstallDir: string,
  sourceLabel: string,
): HlaeDetectionCandidate {
  const resolvedDir = path.resolve(dirPath);
  const exePath = path.join(resolvedDir, 'HLAE.exe');
  const hookSource2X64 = path.join(resolvedDir, 'x64', 'AfxHookSource2.dll');
  const hookSource2Flat = path.join(resolvedDir, 'AfxHookSource2.dll');
  // CS:GO Legacy (csgo.exe) is 32-bit, so HLAE ships AfxHookSource.dll in the HLAE root or x86/ folder
  const hookSource1Root = path.join(resolvedDir, 'AfxHookSource.dll');
  const hookSource1X86 = path.join(resolvedDir, 'x86', 'AfxHookSource.dll');
  const hookSource1X64 = path.join(resolvedDir, 'x64', 'AfxHookSource.dll');

  const safeIsFile = (p: string): boolean => {
    try {
      return fs.existsSync(p) && fs.statSync(p).isFile();
    } catch {
      return false;
    }
  };

  const hookSource2DllPath = safeIsFile(hookSource2X64)
    ? hookSource2X64
    : safeIsFile(hookSource2Flat)
    ? hookSource2Flat
    : hookSource2X64;

  const hookSource1DllPath = safeIsFile(hookSource1Root)
    ? hookSource1Root
    : safeIsFile(hookSource1X86)
    ? hookSource1X86
    : safeIsFile(hookSource1X64)
    ? hookSource1X64
    : hookSource1Root;

  const hookSource1Exists =
    safeIsFile(hookSource1Root) || safeIsFile(hookSource1X86) || safeIsFile(hookSource1X64);

  return {
    dir: resolvedDir,
    exePath,
    exeExists: safeIsFile(exePath),
    hookSource2DllPath,
    hookSource2Exists: safeIsFile(hookSource2X64) || safeIsFile(hookSource2Flat),
    hookSource1DllPath,
    hookSource1Exists,
    isManagedDir: path.resolve(managedInstallDir) === resolvedDir,
    sourceLabel,
  };
}

export function detectHlaeInstallations(options?: {
  configuredDir?: string;
  managedInstallDir: string;
  platform?: NodeJS.Platform;
}): HlaeDetectionCandidate[] {
  const platform = options?.platform ?? process.platform;
  const managedDir = path.resolve(options?.managedInstallDir || path.join(os.tmpdir(), 'hlae'));
  const home = os.homedir();

  const rawCandidates: Array<{ dir: string; label: string }> = [];
  if (options?.configuredDir && isSafeFilesystemPath(options.configuredDir)) {
    rawCandidates.push({ dir: options.configuredDir, label: 'Configured Path' });
  }
  rawCandidates.push({ dir: managedDir, label: 'StageX Managed Folder' });

  if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const appData = process.env.APPDATA || '';
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const winCandidates: Array<{ dir: string; label: string }> = [
      { dir: path.join(programFilesX86, 'HLAE'), label: 'Program Files (x86)' },
      { dir: path.join(programFiles, 'HLAE'), label: 'Program Files' },
      { dir: 'C:\\HLAE', label: 'C:\\HLAE' },
      { dir: 'D:\\HLAE', label: 'D:\\HLAE' },
      { dir: 'E:\\HLAE', label: 'E:\\HLAE' },
      { dir: 'C:\\Tools\\HLAE', label: 'C:\\Tools\\HLAE' },
      ...(localAppData ? [{ dir: path.join(localAppData, 'HLAE'), label: 'LocalAppData' }] : []),
      ...(appData ? [{ dir: path.join(appData, 'HLAE'), label: 'AppData' }] : []),
    ];
    rawCandidates.push(...winCandidates);
  }

  if (home) {
    rawCandidates.push(
      { dir: path.join(home, 'HLAE'), label: 'Home/HLAE' },
      { dir: path.join(home, 'Downloads', 'HLAE'), label: 'Downloads/HLAE' },
      { dir: path.join(home, 'Desktop', 'HLAE'), label: 'Desktop/HLAE' },
      { dir: path.join(home, 'Documents', 'HLAE'), label: 'Documents/HLAE' },
    );
  }

  const seen = new Set<string>();
  const results: HlaeDetectionCandidate[] = [];

  for (const cand of rawCandidates) {
    if (!cand.dir || !isSafeFilesystemPath(cand.dir)) continue;
    const resolved = path.resolve(cand.dir);
    const key = platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);

    const inspected = inspectHlaeDirectory(resolved, managedDir, cand.label);
    const isConfigured =
      options?.configuredDir &&
      path.resolve(options.configuredDir).toLowerCase() === resolved.toLowerCase();
    if (inspected.exeExists || inspected.hookSource2Exists || inspected.isManagedDir || isConfigured) {
      results.push(inspected);
    }
  }

  results.sort((a, b) => {
    const scoreA = (a.exeExists ? 2 : 0) + (a.hookSource2Exists ? 1 : 0);
    const scoreB = (b.exeExists ? 2 : 0) + (b.hookSource2Exists ? 1 : 0);
    return scoreB - scoreA;
  });

  return results;
}

export function detectLocalCs2ExePaths(platform: NodeJS.Platform = process.platform): string[] {
  const candidates: string[] = [];
  const cfgDir = detectLocalCs2CfgDir();
  if (cfgDir) {
    // .../game/csgo/cfg -> .../game/bin/win64/cs2.exe (or linuxsteamrt64/cs2)
    const gameDir = path.resolve(cfgDir, '..', '..');
    candidates.push(path.join(gameDir, 'bin', 'win64', 'cs2.exe'));
    candidates.push(path.join(gameDir, 'bin', 'linuxsteamrt64', 'cs2'));
  }

  if (platform === 'win32') {
    candidates.push(
      'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
      'C:\\Program Files\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
      'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
      'E:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
      'F:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
    );
  }

  const found: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        found.push(resolved);
      }
    } catch {
      // Ignore inaccessible path
    }
  }
  return found;
}

export function detectLocalCsgoExePaths(platform: NodeJS.Platform = process.platform): string[] {
  const candidates: string[] = [];
  const csgoCfgDir = detectLocalCsgoCfgDir();
  if (csgoCfgDir) {
    // .../Counter-Strike Global Offensive/csgo/cfg -> .../csgo.exe
    const rootDir = path.resolve(csgoCfgDir, '..', '..');
    candidates.push(path.join(rootDir, 'csgo.exe'));
    candidates.push(path.join(rootDir, 'csgo_linux64'));
  }
  const cs2CfgDir = detectLocalCs2CfgDir();
  if (cs2CfgDir) {
    // CS:GO Legacy beta shares the Counter-Strike Global Offensive root above /game/csgo/cfg
    const csgoRoot = path.resolve(cs2CfgDir, '..', '..', '..');
    candidates.push(path.join(csgoRoot, 'csgo.exe'));
  }

  if (platform === 'win32') {
    candidates.push(
      'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\csgo.exe',
      'C:\\Program Files\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\csgo.exe',
      'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\csgo.exe',
      'E:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\csgo.exe',
      'F:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\csgo.exe',
      'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive Legacy\\csgo.exe',
      'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive Legacy\\csgo.exe',
    );
  }

  const found: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        found.push(resolved);
      }
    } catch {
      // Ignore inaccessible path
    }
  }
  return found;
}

/**
 * Validates that a URL is HTTPS and targets one of GitHub's official release hosts (SSRF protection).
 */
export function validateSafeHttpsGithubUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_DOWNLOAD_HOSTS.has(host)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function fetchGithubHttpsWithRedirectValidation(
  rawUrl: string,
  options?: { accept?: string; maxBytes?: number; timeoutMs?: number },
): Promise<{ status: number; buffer: Buffer; finalUrl: string }> {
  let currentUrl = rawUrl;
  const maxRedirects = 6;
  const maxBytes = options?.maxBytes ?? MAX_DOWNLOAD_BYTES;
  const timeoutMs = options?.timeoutMs ?? 60000;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = validateSafeHttpsGithubUrl(currentUrl);
    if (!safeUrl) {
      throw new Error(`Blocked untrusted or non-HTTPS download URL host: ${currentUrl}`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'StageX-Broadcast-HUD/1.0',
          ...(options?.accept ? { Accept: options.accept } : {}),
        },
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get('location')
      ) {
        const nextLocation = response.headers.get('location')!;
        const resolvedNext = new URL(nextLocation, safeUrl).toString();
        currentUrl = resolvedNext;
        continue;
      }

      if (!response.ok) {
        throw new Error(`GitHub returned HTTP ${response.status} (${response.statusText})`);
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new Error(`Download exceeds maximum allowed size (${maxBytes} bytes).`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const ab = await response.arrayBuffer();
        if (ab.byteLength > maxBytes) {
          throw new Error(`Download exceeds maximum allowed size (${maxBytes} bytes).`);
        }
        return {
          status: response.status,
          buffer: Buffer.from(ab),
          finalUrl: safeUrl.toString(),
        };
      }

      const chunks: Buffer[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            throw new Error(`Download exceeded ${maxBytes} byte safety limit.`);
          }
          chunks.push(Buffer.from(value));
        }
      }

      return {
        status: response.status,
        buffer: Buffer.concat(chunks, total),
        finalUrl: safeUrl.toString(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects while fetching HLAE release.');
}

interface RawGithubReleasePayload {
  tag_name?: string;
  name?: string;
  published_at?: string;
  html_url?: string;
  prerelease?: boolean;
  assets?: Array<{
    name?: string;
    size?: number;
    browser_download_url?: string;
  }>;
}

export function parseHlaeReleaseTag(
  raw: unknown,
): { ok: true; tag: string } | { ok: false; error: string } {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed || /^latest$/i.test(trimmed)) {
    return { ok: true, tag: '' };
  }
  const normalized = /^\d+\.\d+\.\d+/.test(trimmed) ? `v${trimmed}` : trimmed;
  if (!/^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9._-]{1,24})?$/.test(normalized)) {
    return {
      ok: false,
      error: `Invalid HLAE release tag "${trimmed}". Expected format like v2.193.2 or v2.45.2.`,
    };
  }
  return { ok: true, tag: normalized };
}

function resolveCuratedEraLabel(tagName: string): string | undefined {
  const clean = tagName.trim().toLowerCase();
  return CURATED_HLAE_RELEASES.find((p) => p.tagName.toLowerCase() === clean)?.eraLabel;
}

function parseGithubReleasePayload(payload: RawGithubReleasePayload): HlaeLatestReleaseInfo | null {
  const assets = Array.isArray(payload.assets) ? payload.assets : [];
  const zipAsset =
    assets.find(
      (a) =>
        typeof a.name === 'string' &&
        /^hlae_.*\.zip$/i.test(a.name) &&
        typeof a.browser_download_url === 'string' &&
        validateSafeHttpsGithubUrl(a.browser_download_url),
    ) ??
    assets.find(
      (a) =>
        typeof a.name === 'string' &&
        a.name.toLowerCase().endsWith('.zip') &&
        typeof a.browser_download_url === 'string' &&
        validateSafeHttpsGithubUrl(a.browser_download_url),
    );

  if (!zipAsset || !zipAsset.browser_download_url || !zipAsset.name) {
    return null;
  }

  const tagName = String(payload.tag_name || '').trim() || 'latest';
  const eraLabel = resolveCuratedEraLabel(tagName);
  return {
    tagName,
    version: tagName.replace(/^v/i, ''),
    name: String(payload.name || tagName).trim(),
    publishedAt: String(payload.published_at || ''),
    htmlUrl:
      validateSafeHttpsGithubUrl(String(payload.html_url || ''))?.toString() ??
      'https://github.com/advancedfx/advancedfx/releases',
    assetName: zipAsset.name,
    assetSizeBytes: Number(zipAsset.size) || 0,
    downloadUrl: zipAsset.browser_download_url,
    ...(eraLabel ? { eraLabel } : {}),
  };
}

export function buildCuratedFallbackReleases(): HlaeLatestReleaseInfo[] {
  return CURATED_HLAE_RELEASES.map((preset) => {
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
}

export function buildDirectHlaeReleaseFallback(tagName: string): HlaeLatestReleaseInfo {
  const normalizedTag = tagName.trim();
  const ver = normalizedTag.replace(/^v/i, '');
  const assetName = `hlae_${ver.replace(/\./g, '_')}.zip`;
  const eraLabel = resolveCuratedEraLabel(normalizedTag);
  return {
    tagName: normalizedTag,
    version: ver,
    name: eraLabel ? `HLAE ${ver} (${eraLabel})` : `HLAE ${ver}`,
    publishedAt: '',
    htmlUrl: `https://github.com/advancedfx/advancedfx/releases/tag/${encodeURIComponent(normalizedTag)}`,
    assetName,
    assetSizeBytes: 0,
    downloadUrl: `https://github.com/advancedfx/advancedfx/releases/download/${encodeURIComponent(normalizedTag)}/${assetName}`,
    ...(eraLabel ? { eraLabel } : {}),
  };
}

export async function fetchHlaeReleaseByTag(rawTag?: string): Promise<HlaeLatestReleaseInfo> {
  const parsedTag = parseHlaeReleaseTag(rawTag);
  if (!parsedTag.ok) {
    throw new Error(parsedTag.error);
  }

  if (!parsedTag.tag) {
    const { buffer } = await fetchGithubHttpsWithRedirectValidation(GITHUB_RELEASE_API_URL, {
      accept: 'application/vnd.github+json',
      maxBytes: 2 * 1024 * 1024,
      timeoutMs: 15000,
    });
    const payload = JSON.parse(buffer.toString('utf8')) as RawGithubReleasePayload;
    const parsed = parseGithubReleasePayload(payload);
    if (!parsed) {
      throw new Error('Official advancedfx GitHub release (latest) did not contain a valid HLAE .zip asset.');
    }
    return parsed;
  }

  const cleanNoV = parsedTag.tag.replace(/^v/i, '');
  const candidateTags = Array.from(new Set([parsedTag.tag, `v${cleanNoV}`, cleanNoV]));
  let lastErr: unknown = null;
  let shouldTryDirectAsset = false;

  for (const tagCandidate of candidateTags) {
    const targetUrl = `${GITHUB_RELEASE_BY_TAG_API_PREFIX}${encodeURIComponent(tagCandidate)}`;
    try {
      const { buffer } = await fetchGithubHttpsWithRedirectValidation(targetUrl, {
        accept: 'application/vnd.github+json',
        maxBytes: 2 * 1024 * 1024,
        timeoutMs: 15000,
      });
      const payload = JSON.parse(buffer.toString('utf8')) as RawGithubReleasePayload;
      const parsed = parseGithubReleasePayload(payload);
      if (parsed) {
        return parsed;
      }
      lastErr = new Error(
        `Official advancedfx GitHub release (${tagCandidate}) did not contain a valid HLAE .zip asset.`,
      );
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : '';
      if (/HTTP 403|HTTP 429|HTTP 404/i.test(msg)) {
        shouldTryDirectAsset = true;
      }
    }
  }

  // Fallback for GitHub API rate limits (403/429) or alternate older tag URLs:
  // return the official allowlisted direct release download URL so installRelease can fetch it.
  if (shouldTryDirectAsset) {
    return buildDirectHlaeReleaseFallback(parsedTag.tag);
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(`Could not resolve HLAE release "${parsedTag.tag}".`);
}

export async function fetchLatestHlaeRelease(): Promise<HlaeLatestReleaseInfo> {
  return fetchHlaeReleaseByTag('');
}

export async function fetchAvailableHlaeReleases(): Promise<HlaeLatestReleaseInfo[]> {
  const releases: HlaeLatestReleaseInfo[] = [];
  const seen = new Set<string>();
  let firstError: unknown = null;

  for (let page = 1; page <= GITHUB_RELEASES_MAX_PAGES; page += 1) {
    const pageUrl = `${GITHUB_RELEASES_LIST_API_URL}&page=${page}`;
    try {
      const { buffer } = await fetchGithubHttpsWithRedirectValidation(pageUrl, {
        accept: 'application/vnd.github+json',
        maxBytes: 6 * 1024 * 1024,
        timeoutMs: 15000,
      });
      const payload = JSON.parse(buffer.toString('utf8')) as RawGithubReleasePayload[];
      const list = Array.isArray(payload) ? payload : [];
      if (list.length === 0) break;

      for (const item of list) {
        if (item?.prerelease) continue;
        const parsed = parseGithubReleasePayload(item);
        if (!parsed) continue;
        const key = parsed.tagName.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        releases.push(parsed);
      }

      if (list.length < 100) break;
    } catch (err) {
      if (page === 1) {
        firstError = err;
      }
      // Keep any releases already retrieved on earlier pages and fall through to curated presets
      break;
    }
  }

  for (const curated of buildCuratedFallbackReleases()) {
    const key = curated.tagName.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      releases.push(curated);
    }
  }

  if (releases.length === 0 && firstError) {
    throw firstError instanceof Error ? firstError : new Error('Could not fetch HLAE releases.');
  }

  return releases;
}

function readInstalledHlaeVersion(installDir: string): string | null {
  try {
    if (!installDir || !isSafeFilesystemPath(installDir)) return null;
    const markerPath = path.join(path.resolve(installDir), HLAE_VERSION_MARKER_FILENAME);
    if (!fs.existsSync(markerPath) || !fs.statSync(markerPath).isFile()) return null;
    const raw = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as { tagName?: unknown; version?: unknown };
    if (typeof raw?.tagName === 'string' && raw.tagName.trim()) {
      return raw.tagName.trim();
    }
    if (typeof raw?.version === 'string' && raw.version.trim()) {
      return `v${raw.version.trim().replace(/^v/i, '')}`;
    }
    return null;
  } catch {
    return null;
  }
}

function writeInstalledHlaeMarker(installDir: string, release: HlaeLatestReleaseInfo): void {
  try {
    const resolvedDir = path.resolve(installDir);
    const markerPath = path.resolve(resolvedDir, HLAE_VERSION_MARKER_FILENAME);
    if (!markerPath.startsWith(resolvedDir + path.sep)) return;
    fs.writeFileSync(
      markerPath,
      JSON.stringify(
        {
          tagName: release.tagName,
          version: release.version,
          assetName: release.assetName,
          installedAtMs: Date.now(),
        },
        null,
        2,
      ),
      'utf8',
    );
  } catch (err) {
    console.warn('[StageX HLAE] Failed to write installed version marker:', err);
  }
}

/**
 * Pure-Node ZIP archive extractor with strict Zip-Slip traversal & symlink protection.
 * Supports Store (method 0) and Deflate (method 8).
 */
export function extractZipBufferSafely(
  zipBuffer: Buffer,
  targetDir: string,
): { extractedFiles: string[]; skippedDirectories: number } {
  const baseDir = path.resolve(targetDir);
  if (!isSafeFilesystemPath(baseDir)) {
    throw new Error('Target installation directory path is invalid.');
  }

  if (zipBuffer.length < 22) {
    throw new Error('Archive is too small to be a valid ZIP file.');
  }

  // Locate End of Central Directory signature (0x06054b50) from end of buffer (max 64KB comment + 22 bytes)
  const searchStart = Math.max(0, zipBuffer.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= searchStart; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory record not found.');
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0xffff || centralDirOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported by the built-in HLAE extractor.');
  }
  if (totalEntries > MAX_EXTRACT_ENTRIES) {
    throw new Error(`ZIP archive contains too many entries (${totalEntries} > ${MAX_EXTRACT_ENTRIES}).`);
  }
  if (centralDirOffset >= zipBuffer.length) {
    throw new Error('Invalid ZIP archive: Central Directory offset out of range.');
  }

  fs.mkdirSync(baseDir, { recursive: true });

  const extractedFiles: string[] = [];
  let skippedDirectories = 0;
  let totalUncompressedBytes = 0;
  let cursor = centralDirOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > zipBuffer.length || zipBuffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Invalid ZIP archive: corrupt Central Directory entry.');
    }

    const versionMadeBy = zipBuffer.readUInt16LE(cursor + 4);
    const flags = zipBuffer.readUInt16LE(cursor + 8);
    const compressionMethod = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const externalAttrs = zipBuffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > zipBuffer.length) {
      throw new Error('Invalid ZIP archive: filename extends past archive end.');
    }

    const rawEntryName = zipBuffer.toString((flags & 0x0800) !== 0 ? 'utf8' : 'latin1', nameStart, nameEnd);
    cursor = nameEnd + extraLen + commentLen;

    // Reject symlinks (UNIX host creator + S_IFLNK)
    const creatorHost = versionMadeBy >>> 8;
    if (creatorHost === 3 && ((externalAttrs >>> 16) & 0o170000) === 0o120000) {
      throw new Error(`Blocked unsafe symlink entry in ZIP archive: ${rawEntryName}`);
    }

    // Strict Zip-Slip validation before touching disk
    if (!rawEntryName || rawEntryName.includes('\0')) {
      throw new Error('Blocked unsafe ZIP entry containing null bytes or empty name.');
    }
    if (
      rawEntryName.startsWith('/') ||
      rawEntryName.startsWith('\\') ||
      /^[a-zA-Z]:/.test(rawEntryName)
    ) {
      throw new Error(`Blocked unsafe absolute path in ZIP archive: ${rawEntryName}`);
    }

    const slashNormalized = rawEntryName.replace(/\\/g, '/');
    const segments = slashNormalized.split('/').filter((s) => s.length > 0 && s !== '.');
    if (segments.some((seg) => seg === '..')) {
      throw new Error(`Blocked directory traversal ZIP entry: ${rawEntryName}`);
    }
    if (segments.length === 0) continue;

    const destPath = path.resolve(baseDir, ...segments);
    if (destPath !== baseDir && !destPath.startsWith(baseDir + path.sep)) {
      throw new Error(`Blocked Zip-Slip path escape for entry: ${rawEntryName}`);
    }

    const isDirEntry = slashNormalized.endsWith('/') || (externalAttrs & 0x10) !== 0 && uncompressedSize === 0;
    if (isDirEntry) {
      fs.mkdirSync(destPath, { recursive: true });
      skippedDirectories += 1;
      continue;
    }

    if (uncompressedSize > MAX_EXTRACT_ENTRY_BYTES) {
      throw new Error(`ZIP entry "${rawEntryName}" exceeds single-file safety limit.`);
    }
    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > MAX_EXTRACT_TOTAL_BYTES) {
      throw new Error('ZIP archive exceeds total uncompressed extraction safety limit.');
    }

    if (
      localHeaderOffset + 30 > zipBuffer.length ||
      zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new Error(`Invalid ZIP local header for entry: ${rawEntryName}`);
    }

    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuffer.length) {
      throw new Error(`Corrupt ZIP compressed payload for entry: ${rawEntryName}`);
    }

    const compressedSlice = zipBuffer.subarray(dataStart, dataEnd);
    let outputData: Buffer;
    if (compressionMethod === 0) {
      outputData = Buffer.from(compressedSlice);
    } else if (compressionMethod === 8) {
      outputData = zlib.inflateRawSync(compressedSlice, {
        maxOutputLength: MAX_EXTRACT_ENTRY_BYTES,
      });
    } else {
      throw new Error(
        `Unsupported ZIP compression method (${compressionMethod}) for entry: ${rawEntryName}`,
      );
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, outputData);
    extractedFiles.push(segments.join('/'));
  }

  return { extractedFiles, skippedDirectories };
}

export function validateSafeHlaeInstallTarget(rawDir: string): { ok: true; dir: string } | { ok: false; error: string } {
  const trimmed = (rawDir || '').trim();
  if (!isSafeFilesystemPath(trimmed)) {
    return { ok: false, error: 'Target installation directory is invalid.' };
  }
  const resolved = path.resolve(trimmed);
  const forbiddenExact = new Set([
    '/',
    'C:\\',
    'D:\\',
    'C:\\Windows',
    'C:\\Windows\\System32',
    '/etc',
    '/usr',
    '/bin',
    '/sbin',
    '/System',
  ]);
  const norm = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  for (const bad of forbiddenExact) {
    const badNorm = process.platform === 'win32' ? bad.toLowerCase() : bad;
    if (norm === badNorm) {
      return { ok: false, error: `Refusing to install HLAE directly into protected path "${resolved}". Choose a dedicated HLAE folder.` };
    }
  }
  return { ok: true, dir: resolved };
}

/**
 * Generates game-aware HLAE X-ray & team glow console commands.
 * CS2 (AfxHookSource2) supports `mirv_colors glow ct|t`; CS:GO Legacy (AfxHookSource) does NOT.
 */
export function buildHlaeXrayCommands(
  xray: HlaeXrayConfig,
  gameTarget: HlaeGameTarget = 'CS2',
): string[] {
  const cmds: string[] = [];

  if (xray.mode === 'OFF') {
    cmds.push('spec_show_xray 0');
    cmds.push(`mirv_fix selectedPlayerGlow ${xray.selectedPlayerGlow}`);
    return cmds;
  }

  cmds.push('spec_show_xray 1');
  cmds.push(`spec_glow_silent_factor ${xray.silentFactor.toFixed(2)}`);
  cmds.push(`mirv_fix selectedPlayerGlow ${xray.selectedPlayerGlow}`);

  if (gameTarget === 'CSGO_LEGACY') {
    return cmds;
  }

  const ctRgba = `${xray.ctColor.r} ${xray.ctColor.g} ${xray.ctColor.b} ${xray.ctColor.a}`;
  const tRgba = `${xray.tColor.r} ${xray.tColor.g} ${xray.tColor.b} ${xray.tColor.a}`;

  if (xray.mode === 'BOTH') {
    if (xray.useCustomColors) {
      cmds.push(`mirv_colors glow ct ${ctRgba}`);
      cmds.push(`mirv_colors glow t ${tRgba}`);
    } else {
      cmds.push('mirv_colors glow ct default');
      cmds.push('mirv_colors glow t default');
    }
  } else if (xray.mode === 'CT_ONLY') {
    cmds.push(xray.useCustomColors ? `mirv_colors glow ct ${ctRgba}` : 'mirv_colors glow ct default');
    cmds.push('mirv_colors glow t 0 0 0 0');
  } else if (xray.mode === 'T_ONLY') {
    cmds.push('mirv_colors glow ct 0 0 0 0');
    cmds.push(xray.useCustomColors ? `mirv_colors glow t ${tRgba}` : 'mirv_colors glow t default');
  }

  return cmds;
}

/**
 * Generates game-aware `mirv_replace_name` console commands for enabled roster overrides.
 * CS2 (`AfxHookSource2`) uses `byXuid` / `byUserId`, while CS:GO Legacy (`AfxHookSource`) uses `filter`.
 */
export function buildHlaeNameOverrideCommands(
  entries: HlaeNameOverrideEntry[],
  gameTarget: HlaeGameTarget = 'CS2',
): string[] {
  const isCsgo = gameTarget === 'CSGO_LEGACY';
  const cmds: string[] = isCsgo
    ? ['mirv_replace_name filter clear']
    : ['mirv_replace_name byXuid clear', 'mirv_replace_name byUserId clear'];

  for (const entry of entries) {
    if (!entry.enabled) continue;
    const cleanName = sanitizeOverrideDisplayName(entry.overrideName);
    if (!cleanName) continue;
    if (entry.matchBy === 'xuid' && /^\d{17}$/.test(entry.identifier)) {
      cmds.push(
        isCsgo
          ? `mirv_replace_name filter add x${entry.identifier} "${cleanName}"`
          : `mirv_replace_name byXuid add x${entry.identifier} "${cleanName}"`,
      );
    } else if (entry.matchBy === 'userId' && /^\d{1,6}$/.test(entry.identifier)) {
      cmds.push(
        isCsgo
          ? `mirv_replace_name filter add ${entry.identifier} "${cleanName}"`
          : `mirv_replace_name byUserId add ${entry.identifier} "${cleanName}"`,
      );
    }
  }

  return cmds;
}

/**
 * Combines X-Ray glow, player name overrides, optional campath XML load, and campath toggles
 * into a single ordered NetCon command list for the active game engine.
 */
export function buildAllHlaeNetconCommands(
  config: HlaeConfig,
  campathLoadCommand?: string,
  gameTarget: HlaeGameTarget = 'CS2',
): string[] {
  const cmds: string[] = [
    ...buildHlaeXrayCommands(config.xray, gameTarget),
    ...buildHlaeNameOverrideCommands(config.nameOverrides, gameTarget),
  ];
  if (campathLoadCommand && campathLoadCommand.trim()) {
    cmds.push(campathLoadCommand.trim());
  }
  cmds.push(
    `mirv_campath draw enabled ${config.campath.drawEnabled ? 1 : 0}`,
    `mirv_campath draw keyFrames ${config.campath.drawKeyframes ? 1 : 0}`,
    `mirv_campath enabled ${config.campath.enabled ? 1 : 0}`,
  );
  return cmds;
}

function escapeXmlAttr(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Generates standard HLAE Campath XML compatible with `mirv_campath load <filename>.xml`.
 */
export function buildHlaeCampathXml(keyframes: HlaeCampathKeyframe[]): string {
  const sorted = [...keyframes].sort((a, b) => a.timeSec - b.timeSec);
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<campath>',
    '  <points>',
    ...sorted.map(
      (kf) =>
        `    <p t="${escapeXmlAttr(kf.timeSec.toFixed(6))}" x="${escapeXmlAttr(kf.x.toFixed(6))}" y="${escapeXmlAttr(kf.y.toFixed(6))}" z="${escapeXmlAttr(kf.z.toFixed(6))}" rx="${escapeXmlAttr(kf.rx.toFixed(6))}" ry="${escapeXmlAttr(kf.ry.toFixed(6))}" rz="${escapeXmlAttr(kf.rz.toFixed(6))}" fov="${escapeXmlAttr(kf.fov.toFixed(6))}" />`,
    ),
    '  </points>',
    '</campath>',
    '',
  ];
  return lines.join('\n');
}

/**
 * Safe lightweight XML parser for HLAE Campath `<p ... />` points (rejects DOCTYPE/ENTITY).
 */
export function parseHlaeCampathXml(xmlText: string): HlaeCampathKeyframe[] {
  if (typeof xmlText !== 'string' || !xmlText.trim()) {
    throw new Error('Campath XML input is empty.');
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(xmlText)) {
    throw new Error('Blocked unsafe DOCTYPE/ENTITY declaration in Campath XML.');
  }

  const pointMatches = xmlText.matchAll(/<p\b([^>]+)\/?>/gi);
  const keyframes: HlaeCampathKeyframe[] = [];

  for (const match of pointMatches) {
    const attrsRaw = match[1];
    const attrs: Record<string, number> = {};
    for (const attrMatch of attrsRaw.matchAll(/\b([a-zA-Z]+)\s*=\s*"([^"]*)"/g)) {
      const key = attrMatch[1].toLowerCase();
      const num = Number(attrMatch[2]);
      if (Number.isFinite(num)) {
        attrs[key] = num;
      }
    }
    if (!Number.isFinite(attrs.t) || !Number.isFinite(attrs.x) || !Number.isFinite(attrs.y) || !Number.isFinite(attrs.z)) {
      continue;
    }
    keyframes.push({
      id: `kf-xml-${keyframes.length + 1}-${Math.round(attrs.t * 1000)}`,
      timeSec: Number(clampNum(attrs.t, 0, 86400, 0).toFixed(4)),
      x: Number(clampNum(attrs.x, -100000, 100000, 0).toFixed(3)),
      y: Number(clampNum(attrs.y, -100000, 100000, 0).toFixed(3)),
      z: Number(clampNum(attrs.z, -100000, 100000, 0).toFixed(3)),
      rx: Number(clampNum(attrs.rx ?? 0, -360, 360, 0).toFixed(3)),
      ry: Number(clampNum(attrs.ry ?? 0, -360, 360, 0).toFixed(3)),
      rz: Number(clampNum(attrs.rz ?? 0, -360, 360, 0).toFixed(3)),
      fov: Number(clampNum(attrs.fov ?? 90, 5, 160, 90).toFixed(2)),
    });
    if (keyframes.length >= 200) break;
  }

  if (keyframes.length === 0) {
    throw new Error('No valid <p t="..." x="..." y="..." z="..." /> keyframes found in Campath XML.');
  }
  return keyframes.sort((a, b) => a.timeSec - b.timeSec);
}

/**
 * Validates HLAE/CS2/CS:GO NetCon command batches before sending over NetCon.
 */
export function sanitizeHlaeCommandBatch(
  rawInput: string | string[],
  gameTarget?: GsiGameSource,
): { ok: true; commands: string[] } | { ok: false; error: string } {
  const joined = Array.isArray(rawInput) ? rawInput.join('; ') : String(rawInput ?? '');
  const trimmed = joined.trim();
  if (!trimmed) {
    return { ok: false, error: 'HLAE command batch cannot be empty.' };
  }
  if (trimmed.length > MAX_HLAE_BATCH_LENGTH) {
    return {
      ok: false,
      error: `Command batch exceeds maximum length (${MAX_HLAE_BATCH_LENGTH} characters).`,
    };
  }
  if (/[\r\n\0\t]/.test(trimmed)) {
    return { ok: false, error: 'Commands cannot contain newlines or control characters.' };
  }

  // Split by semicolon outside double quotes
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === ';' && !inQuotes) {
      const p = current.trim();
      if (p) parts.push(p);
      current = '';
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail) parts.push(tail);

  if (parts.length === 0) {
    return { ok: false, error: 'HLAE command batch is empty.' };
  }
  if (parts.length > MAX_HLAE_BATCH_COMMANDS) {
    return {
      ok: false,
      error: `Too many commands in one batch (${parts.length} > ${MAX_HLAE_BATCH_COMMANDS}).`,
    };
  }

  const normalized: string[] = [];
  for (const part of parts) {
    if (!SAFE_HLAE_LINE_REGEX.test(part)) {
      return {
        ok: false,
        error: `Command contains unsupported or unsafe characters: "${part}"`,
      };
    }
    const quoteCount = (part.match(/"/g) || []).length;
    if (quoteCount % 2 !== 0) {
      return { ok: false, error: `Command has unbalanced quotes: "${part}"` };
    }
    const firstSpace = part.indexOf(' ');
    const cmdName = (firstSpace === -1 ? part : part.slice(0, firstSpace)).toLowerCase();
    const argsStr = firstSpace === -1 ? '' : part.slice(firstSpace + 1).trim();
    if (!ALLOWED_HLAE_COMMANDS.has(cmdName)) {
      return {
        ok: false,
        error: `Command "${cmdName}" is not in the StageX HLAE/CS2 allowlist.`,
      };
    }
    if (gameTarget === 'CSGO_LEGACY') {
      if (cmdName === 'mirv_colors') {
        return {
          ok: false,
          error: 'mirv_colors is a CS2 (AfxHookSource2) command and cannot be used in CS:GO Legacy.',
        };
      }
      if (cmdName === 'mirv_replace_name' && /^(byxuid|byuserid)\b/i.test(argsStr)) {
        return {
          ok: false,
          error: 'CS:GO Legacy uses "mirv_replace_name filter ..." instead of CS2 byXuid/byUserId.',
        };
      }
    }
    if (cmdName === 'spec_show_xray' && !/^[012]$/.test(argsStr)) {
      return { ok: false, error: 'spec_show_xray requires 0, 1, or 2.' };
    }
    if (cmdName === 'apply_crosshair_code' && !/^[a-zA-Z0-9_-]{8,80}$/.test(argsStr)) {
      return {
        ok: false,
        error: 'apply_crosshair_code requires a valid CSGO-/CS2 crosshair share code.',
      };
    }
    normalized.push(argsStr ? `${cmdName} ${argsStr}` : cmdName);
  }

  return { ok: true, commands: normalized };
}

function appendStartupCvarFlags(
  cmdParts: string[],
  extraTokens: string[],
  csgoBuild?: CsgoBuildVersion,
  cs2Build?: Cs2BuildVersion,
): void {
  const hasCvarFlag = (cvar: string) =>
    extraTokens.some((t) => t.toLowerCase() === `+${cvar.toLowerCase()}`);
  const csgoProfile = csgoBuild ? getCsgoBuildProfile(csgoBuild) : null;
  const cs2Profile = !csgoProfile ? getCs2BuildProfile(cs2Build) : null;
  for (const [cvar, val] of HLAE_STARTUP_CVAR_PAIRS) {
    if (csgoProfile) {
      if (cvar === 'cl_obs_interp_enable' && !csgoProfile.supportsObsInterpCvar) continue;
      if (
        cvar === 'cl_drawhud_force_deathnotices' &&
        !csgoProfile.supportsForceDeathnoticesCvar
      ) {
        continue;
      }
    }
    if (cs2Profile) {
      if (cvar === 'cl_obs_interp_enable' && !cs2Profile.supportsObsInterpCvar) continue;
      if (
        cvar === 'cl_drawhud_force_deathnotices' &&
        !cs2Profile.supportsForceDeathnoticesCvar
      ) {
        continue;
      }
    }
    if (!hasCvarFlag(cvar)) {
      cmdParts.push(`+${cvar}`, val);
    }
  }
  if (csgoProfile) {
    for (const [cvar, val] of CSGO_ONLY_STARTUP_CVAR_PAIRS) {
      if (!hasCvarFlag(cvar)) {
        cmdParts.push(`+${cvar}`, val);
      }
    }
  } else {
    for (const [cvar, val] of CS2_ONLY_STARTUP_CVAR_PAIRS) {
      if (cs2Profile) {
        if (cvar === 'cl_trueview_show_status' && !cs2Profile.supportsTrueViewCvar) continue;
        if (
          cvar === 'cl_crosshair_screen_height' &&
          !cs2Profile.supportsCrosshairScreenHeight
        ) {
          continue;
        }
        if (cvar === 'cl_crosshair_recoil' && !cs2Profile.supportsCrosshairRecoil) continue;
      }
      if (!hasCvarFlag(cvar)) {
        cmdParts.push(`+${cvar}`, val);
      }
    }
  }
}

export function buildHlaeLaunchArguments(params: {
  hookSource2DllPath: string;
  cs2ExePath: string;
  launchArgs: HlaeLaunchArgsConfig;
  cs2Build?: Cs2BuildVersion;
}): string[] {
  const cs2Profile = getCs2BuildProfile(params.cs2Build);
  const args: string[] = [];
  if (params.launchArgs.customLoader) args.push('-customLoader');
  if (params.launchArgs.noGui) args.push('-noGui');
  if (params.launchArgs.autoStart) args.push('-autoStart');
  args.push('-hookDllPath', params.hookSource2DllPath);
  args.push('-programPath', params.cs2ExePath);

  const extraTrimmed = params.launchArgs.extraArgs.trim();
  const extraTokens = extraTrimmed ? extraTrimmed.split(/\s+/) : [];
  const hasToken = (flag: string) =>
    extraTokens.some((t) => t.toLowerCase() === flag.toLowerCase());

  const cs2CmdParts: string[] = [];
  // CS2 launched directly via HLAE -customLoader requires -steam so Steamworks ISteamHTTP initializes for GSI
  if (params.launchArgs.steam !== false && !hasToken('-steam')) {
    cs2CmdParts.push('-steam');
  }
  // AfxHookSource2 requires -insecure when launching CS2 via HLAE
  if (params.launchArgs.insecure !== false && !hasToken('-insecure')) {
    cs2CmdParts.push('-insecure');
  }
  if (cs2Profile.supportsToolsMode && params.launchArgs.tools !== false && !hasToken('-tools')) {
    cs2CmdParts.push('-tools');
  }
  if (params.launchArgs.console && !hasToken('-console')) {
    cs2CmdParts.push('-console');
  }
  if (!hasToken('-condebug')) {
    cs2CmdParts.push('-condebug');
  }
  if (!hasToken('-netconport')) {
    cs2CmdParts.push('-netconport', String(params.launchArgs.netconPort));
  }
  if (!hasToken('-fullscreen')) {
    if (!hasToken('-windowed') && !hasToken('-sw')) {
      cs2CmdParts.push('-windowed');
    }
    if (!hasToken('-noborder')) {
      cs2CmdParts.push('-noborder');
    }
  }
  if (!hasToken('-w') && !hasToken('-width')) {
    cs2CmdParts.push('-w', '1920');
  }
  if (!hasToken('-h') && !hasToken('-height')) {
    cs2CmdParts.push('-h', '1080');
  }
  appendStartupCvarFlags(cs2CmdParts, extraTokens, undefined, cs2Profile.id);
  if (extraTrimmed) {
    cs2CmdParts.push(extraTrimmed);
  }

  args.push('-cmdLine', cs2CmdParts.join(' '));
  return args;
}

export function buildHlaeCsgoLaunchArguments(params: {
  hookSource1DllPath: string;
  csgoExePath: string;
  launchArgs: HlaeLaunchArgsConfig;
  csgoBuild?: CsgoBuildVersion;
}): string[] {
  const profile = getCsgoBuildProfile(params.csgoBuild);
  const useCustomLoader = profile.supportsCustomLoader && params.launchArgs.customLoader;

  const extraTrimmed = params.launchArgs.extraArgs.trim();
  const extraTokens = extraTrimmed ? extraTrimmed.split(/\s+/) : [];
  const hasToken = (flag: string) =>
    extraTokens.some((t) => t.toLowerCase() === flag.toLowerCase());

  const csgoCmdParts: string[] = [];
  if (params.launchArgs.steam !== false && !hasToken('-steam')) {
    csgoCmdParts.push('-steam');
  }
  if (params.launchArgs.insecure && !hasToken('-insecure')) {
    csgoCmdParts.push('-insecure');
  }
  if (useCustomLoader && !hasToken('-game')) {
    csgoCmdParts.push('-game', 'csgo');
  }
  if (params.launchArgs.console && !hasToken('-console')) {
    csgoCmdParts.push('-console');
  }
  if (!hasToken('-condebug')) {
    csgoCmdParts.push('-condebug');
  }
  if (!hasToken('-netconport')) {
    csgoCmdParts.push('-netconport', String(params.launchArgs.netconPort));
  }
  appendStartupCvarFlags(csgoCmdParts, extraTokens, profile.id);
  if (extraTrimmed) {
    csgoCmdParts.push(extraTrimmed);
  }

  const args: string[] = [];
  if (useCustomLoader) {
    args.push('-customLoader');
    if (params.launchArgs.noGui) args.push('-noGui');
    if (params.launchArgs.autoStart) args.push('-autoStart');
    args.push('-hookDllPath', params.hookSource1DllPath);
    args.push('-programPath', params.csgoExePath);
    args.push('-cmdLine', csgoCmdParts.join(' '));
  } else {
    args.push('-csgoLauncher');
    if (params.launchArgs.noGui) args.push('-noGui');
    if (params.launchArgs.autoStart) args.push('-autoStart');
    args.push('-csgoExe', params.csgoExePath);
    if (csgoCmdParts.length > 0) {
      args.push('-customLaunchOptions', csgoCmdParts.join(' '));
    }
  }
  return args;
}

/**
 * Resolves the CS2 `game/csgo/cfg` directory from a `cs2.exe` path
 * (e.g. `.../game/bin/win64/cs2.exe` -> `.../game/csgo/cfg`), falling back to auto-detected CS2 cfg dir.
 */
export function resolveCs2CfgDirFromExe(cs2ExePath: string): string | null {
  const trimmed = (cs2ExePath || '').trim();
  if (trimmed && isSafeFilesystemPath(trimmed)) {
    const exeDir = path.dirname(path.resolve(trimmed));
    const derived = path.resolve(exeDir, '..', '..', 'csgo', 'cfg');
    if (fs.existsSync(derived)) {
      return derived;
    }
    const gameRoot = path.resolve(exeDir, '..', '..');
    if (fs.existsSync(path.join(gameRoot, 'csgo'))) {
      return derived;
    }
  }
  return detectLocalCs2CfgDir();
}

/**
 * Resolves the CS:GO Legacy `csgo/cfg` directory from a `csgo.exe` path
 * (e.g. `.../Counter-Strike Global Offensive/csgo.exe` -> `.../csgo/cfg`), falling back to auto-detected CS:GO cfg dir.
 */
export function resolveCsgoCfgDirFromExe(csgoExePath: string): string | null {
  const trimmed = (csgoExePath || '').trim();
  if (trimmed && isSafeFilesystemPath(trimmed)) {
    const rootDir = path.dirname(path.resolve(trimmed));
    const derived = path.resolve(rootDir, 'csgo', 'cfg');
    if (fs.existsSync(derived)) {
      return derived;
    }
    if (fs.existsSync(path.join(rootDir, 'csgo'))) {
      return derived;
    }
  }
  return detectLocalCsgoCfgDir();
}

function inspectGsiConfigInDir(
  cfgDir: string | null,
  expectedLocalPort: number,
): HlaeGsiConfigStatus {
  const safePort =
    Number.isInteger(expectedLocalPort) && expectedLocalPort > 0 && expectedLocalPort <= 65535
      ? expectedLocalPort
      : 3000;
  const expectedUri = `http://127.0.0.1:${safePort}/gsi`;
  const cfgDirExists = Boolean(cfgDir && fs.existsSync(cfgDir) && fs.statSync(cfgDir).isDirectory());
  const filePath = cfgDir ? path.resolve(cfgDir, 'gamestate_integration_stagex.cfg') : null;
  const installed = Boolean(filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile());

  let configuredUri: string | null = null;
  let heartbeatSec: number | null = null;
  if (installed && filePath) {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const uriMatch = content.match(/"uri"\s+"([^"]+)"/i);
      if (uriMatch?.[1]) {
        configuredUri = uriMatch[1].trim();
      }
      const hbMatch = content.match(/"heartbeat"\s+"([0-9.]+)"/i);
      if (hbMatch?.[1]) {
        const parsedHb = Number(hbMatch[1]);
        if (Number.isFinite(parsedHb)) {
          heartbeatSec = parsedHb;
        }
      }
    } catch {
      // ignore read error; treat as needing sync
    }
  }

  let uriMatchesLocal = false;
  if (configuredUri) {
    try {
      const parsed = new URL(configuredUri);
      const host = parsed.hostname.toLowerCase();
      const isLoopback = host === '127.0.0.1' || host === 'localhost';
      const parsedPort = parsed.port
        ? Number(parsed.port)
        : parsed.protocol === 'https:'
        ? 443
        : 80;
      const portMatches = parsedPort === safePort || parsedPort === 3001;
      const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
      const pathMatches = pathname === '/gsi' || pathname === '/';
      uriMatchesLocal = parsed.protocol === 'http:' && isLoopback && portMatches && pathMatches;
    } catch {
      uriMatchesLocal = false;
    }
  }

  const needsSync =
    !installed ||
    !uriMatchesLocal ||
    (heartbeatSec !== null && heartbeatSec >= 10);

  return {
    cfgDir,
    cfgDirExists,
    filePath,
    installed,
    configuredUri,
    expectedUri,
    uriMatchesLocal,
    heartbeatSec,
    needsSync,
  };
}

export function inspectCs2GsiConfig(
  cs2ExePath: string,
  expectedLocalPort: number,
): HlaeGsiConfigStatus {
  return inspectGsiConfigInDir(resolveCs2CfgDirFromExe(cs2ExePath), expectedLocalPort);
}

export function inspectCsgoGsiConfig(
  csgoExePath: string,
  expectedLocalPort: number,
): HlaeGsiConfigStatus {
  return inspectGsiConfigInDir(resolveCsgoCfgDirFromExe(csgoExePath), expectedLocalPort);
}

export interface GameSteamInfInfo {
  steamInfPath: string | null;
  patchVersion: string | null;
  clientVersion: string | null;
  suggestedCs2Build: Cs2BuildVersion | null;
}

export function inspectGameSteamInf(
  exePath: string,
  game: HlaeGameTarget,
): GameSteamInfInfo {
  const cfgDir =
    game === 'CSGO_LEGACY'
      ? resolveCsgoCfgDirFromExe(exePath)
      : resolveCs2CfgDirFromExe(exePath);
  if (!cfgDir) {
    return { steamInfPath: null, patchVersion: null, clientVersion: null, suggestedCs2Build: null };
  }
  const steamInfPath = path.resolve(cfgDir, '..', 'steam.inf');
  try {
    if (!fs.existsSync(steamInfPath)) {
      return { steamInfPath, patchVersion: null, clientVersion: null, suggestedCs2Build: null };
    }
    const content = fs.readFileSync(steamInfPath, 'utf8');
    const patchMatch = content.match(/^\s*PatchVersion\s*=\s*([^\r\n]+)/im);
    const clientMatch = content.match(/^\s*ClientVersion\s*=\s*([^\r\n]+)/im);
    const patchVersion = patchMatch ? patchMatch[1].trim() : null;
    const clientVersion = clientMatch ? clientMatch[1].trim() : null;
    return {
      steamInfPath,
      patchVersion,
      clientVersion,
      suggestedCs2Build: game === 'CS2' ? inferCs2BuildFromPatchVersion(patchVersion) : null,
    };
  } catch {
    return { steamInfPath, patchVersion: null, clientVersion: null, suggestedCs2Build: null };
  }
}

export function formatLaunchCommandPreview(exePath: string, args: string[]): string {
  const quoteIfNeeded = (val: string) =>
    /[\s"]/.test(val) ? `"${val.replace(/"/g, '\\"')}"` : val;
  return [quoteIfNeeded(exePath), ...args.map(quoteIfNeeded)].join(' ');
}

const WINDOWS_EXE_PICKER_SCRIPT = [
  'Add-Type -AssemblyName System.Windows.Forms',
  '$dialog = New-Object System.Windows.Forms.OpenFileDialog',
  '$dialog.Title = if ($env:STAGEX_PICK_TITLE) { $env:STAGEX_PICK_TITLE } else { "Select executable" }',
  '$dialog.Filter = if ($env:STAGEX_PICK_FILTER) { $env:STAGEX_PICK_FILTER } else { "Executable (*.exe)|*.exe|All Files (*.*)|*.*" }',
  '$dialog.Multiselect = $false',
  'if ($env:STAGEX_PICK_INITIAL_DIR -and (Test-Path -LiteralPath $env:STAGEX_PICK_INITIAL_DIR -PathType Container)) { $dialog.InitialDirectory = $env:STAGEX_PICK_INITIAL_DIR }',
  '$owner = New-Object System.Windows.Forms.Form',
  '$owner.TopMost = $true',
  '$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen',
  '$owner.ShowInTaskbar = $false',
  '$owner.Opacity = 0',
  '$result = $dialog.ShowDialog($owner)',
  '$owner.Dispose()',
  'if ($result -eq [System.Windows.Forms.DialogResult]::OK -and $dialog.FileName) { [Console]::Out.Write($dialog.FileName) }',
].join('; ');

export function openNativeExePicker(options: {
  title: string;
  filter: string;
  initialDir?: string;
  platform?: NodeJS.Platform;
}): Promise<{ ok: boolean; cancelled?: boolean; unsupported?: boolean; path: string | null; error?: string }> {
  const platform = options.platform ?? process.platform;
  const safeInitial =
    options.initialDir && isSafeFilesystemPath(options.initialDir) && fs.existsSync(options.initialDir)
      ? path.resolve(options.initialDir)
      : '';

  return new Promise((resolve) => {
    if (platform !== 'win32') {
      resolve({
        ok: false,
        unsupported: true,
        path: null,
        error: 'Native .exe file picker is only available when StageX is running locally on Windows. Use the built-in folder browser or paste the path instead.',
      });
      return;
    }

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-WindowStyle', 'Hidden', '-Command', WINDOWS_EXE_PICKER_SCRIPT],
      {
        timeout: 120000,
        windowsHide: true,
        env: {
          ...process.env,
          STAGEX_PICK_TITLE: options.title,
          STAGEX_PICK_FILTER: options.filter,
          STAGEX_PICK_INITIAL_DIR: safeInitial,
        },
      },
      (err, stdout) => {
        if (err) {
          resolve({
            ok: false,
            path: null,
            error: 'Unable to open Windows file picker. Paste the path or use the folder browser.',
          });
          return;
        }
        const picked = (stdout || '').trim();
        if (!picked) {
          resolve({ ok: true, cancelled: true, path: null });
          return;
        }
        resolve({ ok: true, cancelled: false, path: path.resolve(picked) });
      },
    );
  });
}

export class HlaeManager {
  private readonly dataDir: string;
  private readonly gsiPort: number;
  private readonly configFilePath: string;
  private readonly managedInstallDir: string;
  private config: HlaeConfig;
  private latestReleaseCache: HlaeLatestReleaseInfo | null = null;
  private availableReleasesCache: HlaeLatestReleaseInfo[] = buildCuratedFallbackReleases();
  private latestReleaseCheckedAtMs: number | null = null;
  private installInFlight = false;
  private lastLaunchedGame: HlaeGameTarget | null = null;
  private windowsBridgeProvider: (() => HlaeWindowsBridgeSnapshot) | null = null;
  private vconsole2KillTimers: NodeJS.Timeout[] = [];
  private lastVconsole2AutoKillAtMs = 0;

  constructor(options: { dataDir: string; gsiPort?: number }) {
    this.dataDir = path.resolve(options.dataDir);
    const portCandidate = Number(options.gsiPort ?? 3000);
    this.gsiPort =
      Number.isInteger(portCandidate) && portCandidate > 0 && portCandidate <= 65535
        ? portCandidate
        : 3000;
    this.configFilePath = path.join(this.dataDir, 'hlae-config.json');
    this.managedInstallDir = path.join(this.dataDir, 'hlae');
    this.config = this.loadPersistedConfig();
    this.bootstrapDetectedPaths();
  }

  public setWindowsBridgeProvider(provider: (() => HlaeWindowsBridgeSnapshot) | null): void {
    this.windowsBridgeProvider = provider;
  }

  public clearVconsole2KillTimers(): void {
    for (const timer of this.vconsole2KillTimers) {
      clearTimeout(timer);
    }
    this.vconsole2KillTimers = [];
  }

  /**
   * Terminates Valve's VConsole2 helper (`vconsole2.exe`) on Windows without removing
   * CS2's `-tools` flag so `-netconport 2121` stays open while background frames stay smooth.
   */
  public killVconsole2Now(): Promise<{
    ok: boolean;
    killed: boolean;
    detail: string;
    error?: string;
  }> {
    if (process.platform !== 'win32') {
      return Promise.resolve({
        ok: false,
        killed: false,
        detail: 'vconsole2.exe termination is only available on Windows hosts.',
        error: 'vconsole2.exe termination is only available on Windows hosts.',
      });
    }
    return new Promise((resolve) => {
      execFile(
        'taskkill',
        ['/F', '/IM', 'vconsole2.exe'],
        { timeout: 5000, windowsHide: true },
        (err, stdout, stderr) => {
          const combined = `${stdout || ''} ${stderr || ''}`.trim();
          if (!err) {
            resolve({
              ok: true,
              killed: true,
              detail: combined || 'Terminated vconsole2.exe.',
            });
            return;
          }
          // Exit code 128 on Windows taskkill means process was not running (already closed)
          const code = (err as { code?: unknown }).code;
          if (code === 128 || code === '128' || /not found/i.test(combined)) {
            resolve({
              ok: true,
              killed: false,
              detail: 'vconsole2.exe was not running.',
            });
            return;
          }
          resolve({
            ok: false,
            killed: false,
            detail: combined || err.message,
            error: combined || err.message,
          });
        },
      );
    });
  }

  public scheduleVconsole2AutoKill(
    delaysMs: readonly number[] = VCONSOLE2_AUTO_KILL_DELAYS_MS,
  ): boolean {
    if (process.platform !== 'win32') {
      return false;
    }
    this.clearVconsole2KillTimers();
    for (const delay of delaysMs) {
      const safeDelay = Math.max(1000, Math.min(60_000, Math.round(delay)));
      const timer = setTimeout(() => {
        void this.killVconsole2Now();
      }, safeDelay);
      timer.unref?.();
      this.vconsole2KillTimers.push(timer);
    }
    return this.vconsole2KillTimers.length > 0;
  }

  /**
   * Automatically terminates `vconsole2.exe` when CS2 NetCon connects so the normal
   * in-game `~` console returns even when CS2 was launched via Steam or took longer to boot.
   */
  public killVconsole2IfAutoEnabled(detectedGameSource: GsiGameSource = 'UNKNOWN'): boolean {
    if (process.platform !== 'win32') return false;
    if (this.config.launchArgs.autoKillVconsole2 === false) return false;
    const effective = this.getEffectiveGame(detectedGameSource);
    if (effective === 'CSGO_LEGACY') return false;
    const now = Date.now();
    if (now - this.lastVconsole2AutoKillAtMs < 15_000) return false;
    this.lastVconsole2AutoKillAtMs = now;
    void this.killVconsole2Now();
    return true;
  }

  public syncPathsFromWindowsScan(scan: NonNullable<HlaeWindowsBridgeSnapshot['scan']>): void {
    let changed = false;
    if (
      scan.hlaeDir &&
      isSafeFilesystemPath(scan.hlaeDir) &&
      (!this.config.hlaeDir || !isWindowsDrivePath(this.config.hlaeDir))
    ) {
      this.config.hlaeDir = scan.hlaeDir;
      changed = true;
    }
    if (
      scan.cs2ExePath &&
      isSafeFilesystemPath(scan.cs2ExePath) &&
      (!this.config.cs2ExePath || !isWindowsDrivePath(this.config.cs2ExePath))
    ) {
      this.config.cs2ExePath = scan.cs2ExePath;
      changed = true;
    }
    if (
      scan.csgoExePath &&
      isSafeFilesystemPath(scan.csgoExePath) &&
      (!this.config.csgoExePath || !isWindowsDrivePath(this.config.csgoExePath))
    ) {
      this.config.csgoExePath = scan.csgoExePath;
      changed = true;
    }
    if (changed) {
      this.persistConfig();
    }
  }

  private loadPersistedConfig(): HlaeConfig {
    const defaults = cloneDefaultHlaeConfig();
    try {
      if (!fs.existsSync(this.configFilePath)) return defaults;
      const parsed = JSON.parse(fs.readFileSync(this.configFilePath, 'utf8')) as Partial<HlaeConfig>;
      if (!parsed || typeof parsed !== 'object') return defaults;
      const parsedReleaseTag = parseHlaeReleaseTag(parsed.selectedReleaseTag);
      return {
        hlaeDir:
          typeof parsed.hlaeDir === 'string' && isSafeFilesystemPath(parsed.hlaeDir)
            ? resolveHlaeInstallDirFromInput(parsed.hlaeDir)
            : '',
        cs2ExePath:
          typeof parsed.cs2ExePath === 'string' && isSafeFilesystemPath(parsed.cs2ExePath)
            ? path.resolve(parsed.cs2ExePath.trim())
            : '',
        csgoExePath:
          typeof parsed.csgoExePath === 'string' && isSafeFilesystemPath(parsed.csgoExePath)
            ? path.resolve(parsed.csgoExePath.trim())
            : '',
        targetGame: normalizeHlaeTargetGame(parsed.targetGame),
        cs2Build: normalizeCs2BuildVersion(parsed.cs2Build),
        csgoBuild: normalizeCsgoBuildVersion(parsed.csgoBuild),
        selectedReleaseTag: parsedReleaseTag.ok ? parsedReleaseTag.tag : '',
        launchArgs: normalizeHlaeLaunchArgs(parsed.launchArgs),
        xray: normalizeHlaeXrayConfig(parsed.xray),
        nameOverrides: normalizeHlaeNameOverrides(parsed.nameOverrides),
        campath: normalizeHlaeCampathConfig(parsed.campath),
      };
    } catch {
      return defaults;
    }
  }

  private persistConfig(): void {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.configFilePath, JSON.stringify(this.config, null, 2), 'utf8');
    } catch (err) {
      console.warn('[StageX HLAE] Failed to persist hlae-config.json:', err);
    }
  }

  private bootstrapDetectedPaths(): void {
    let changed = false;
    if (!this.config.hlaeDir) {
      const detected = detectHlaeInstallations({ managedInstallDir: this.managedInstallDir });
      const valid = detected.find((d) => d.exeExists || d.hookSource2Exists);
      if (valid) {
        this.config.hlaeDir = valid.dir;
        changed = true;
      }
    }
    if (!this.config.cs2ExePath) {
      const detectedCs2 = detectLocalCs2ExePaths();
      if (detectedCs2[0]) {
        this.config.cs2ExePath = detectedCs2[0];
        changed = true;
      }
    }
    if (!this.config.csgoExePath) {
      const detectedCsgo = detectLocalCsgoExePaths();
      if (detectedCsgo[0]) {
        this.config.csgoExePath = detectedCsgo[0];
        changed = true;
      }
    }
    if (changed) {
      this.persistConfig();
    }
  }

  public getLastLaunchedGame(): HlaeGameTarget | null {
    return this.lastLaunchedGame;
  }

  public getEffectiveGame(
    detectedGameSource: GsiGameSource = 'UNKNOWN',
    bridgeTargetGame?: string,
  ): HlaeGameTarget {
    const resolvedDetection: GsiGameSource =
      detectedGameSource !== 'UNKNOWN'
        ? detectedGameSource
        : this.lastLaunchedGame ?? 'UNKNOWN';
    return resolveEffectiveHlaeGame(
      this.config.targetGame,
      resolvedDetection,
      bridgeTargetGame,
    );
  }

  public getStatus(
    detectedGameSource: GsiGameSource = 'UNKNOWN',
    bridgeTargetGame?: string,
  ): HlaeStatusResponse {
    const effectiveGame = this.getEffectiveGame(detectedGameSource, bridgeTargetGame);
    const resolvedDetected: GsiGameSource =
      detectedGameSource !== 'UNKNOWN'
        ? detectedGameSource
        : this.lastLaunchedGame ?? 'UNKNOWN';
    const bridge = process.platform !== 'win32' ? this.windowsBridgeProvider?.() ?? null : null;
    const bridgeConnected = Boolean(bridge?.connected);
    const bridgeScan = bridgeConnected ? bridge?.scan ?? null : null;

    if (bridgeScan) {
      const effectiveHlaeDir =
        (isWindowsDrivePath(this.config.hlaeDir) ? this.config.hlaeDir : '') ||
        bridgeScan.hlaeDir ||
        'C:\\HLAE';
      const matchingCandidate = bridgeScan.detectedInstallations.find(
        (c) => c.dir.toLowerCase() === effectiveHlaeDir.toLowerCase(),
      );
      const exePath = matchingCandidate?.exePath || bridgeScan.exePath || `${effectiveHlaeDir}\\HLAE.exe`;
      const exeExists = matchingCandidate ? matchingCandidate.exeExists : bridgeScan.exeExists;
      const hookSource2DllPath =
        matchingCandidate?.hookSource2DllPath ||
        bridgeScan.hookSource2DllPath ||
        `${effectiveHlaeDir}\\x64\\AfxHookSource2.dll`;
      const hookSource2Exists = matchingCandidate
        ? matchingCandidate.hookSource2Exists
        : bridgeScan.hookSource2Exists;
      const hookSource1DllPath =
        matchingCandidate?.hookSource1DllPath ||
        bridgeScan.hookSource1DllPath ||
        `${effectiveHlaeDir}\\AfxHookSource.dll`;
      const hookSource1Exists = matchingCandidate
        ? matchingCandidate.hookSource1Exists
        : bridgeScan.hookSource1Exists;

      const cs2ExePath =
        (isWindowsDrivePath(this.config.cs2ExePath) ? this.config.cs2ExePath : '') ||
        bridgeScan.cs2ExePath ||
        bridgeScan.detectedCs2ExePaths[0] ||
        '';
      const cs2ExeExists = Boolean(
        cs2ExePath &&
          (cs2ExePath.toLowerCase() === bridgeScan.cs2ExePath.toLowerCase()
            ? bridgeScan.cs2ExeExists
            : bridgeScan.detectedCs2ExePaths.some(
                (p) => p.toLowerCase() === cs2ExePath.toLowerCase(),
              )),
      );

      const csgoExePath =
        (isWindowsDrivePath(this.config.csgoExePath) ? this.config.csgoExePath : '') ||
        bridgeScan.csgoExePath ||
        bridgeScan.detectedCsgoExePaths[0] ||
        '';
      const csgoExeExists = Boolean(
        csgoExePath &&
          (csgoExePath.toLowerCase() === bridgeScan.csgoExePath.toLowerCase()
            ? bridgeScan.csgoExeExists
            : bridgeScan.detectedCsgoExePaths.some(
                (p) => p.toLowerCase() === csgoExePath.toLowerCase(),
              )),
      );

      const previewArgs = buildHlaeLaunchArguments({
        hookSource2DllPath,
        cs2ExePath:
          cs2ExePath ||
          'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
        launchArgs: this.config.launchArgs,
        cs2Build: this.config.cs2Build,
      });

      const csgoProfile = getCsgoBuildProfile(this.config.csgoBuild);
      const csgoUsesCustomLoader =
        csgoProfile.supportsCustomLoader && this.config.launchArgs.customLoader;

      const csgoPreviewArgs = buildHlaeCsgoLaunchArguments({
        hookSource1DllPath,
        csgoExePath:
          csgoExePath ||
          'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\csgo.exe',
        launchArgs: this.config.launchArgs,
        csgoBuild: this.config.csgoBuild,
      });

      const winDirname = (winPath: string): string | null => {
        if (!winPath) return null;
        const idx = Math.max(winPath.lastIndexOf('\\'), winPath.lastIndexOf('/'));
        return idx > 2 ? winPath.slice(0, idx) : null;
      };

      return {
        ok: true,
        platform: process.platform,
        windowsHost: true,
        windowsBridgeConnected: true,
        windowsBridgeMachineName: bridge?.machineName ?? null,
        managedInstallDir: bridgeScan.hlaeDir || 'C:\\HLAE',
        config: {
          ...this.config,
          hlaeDir: effectiveHlaeDir,
          cs2ExePath,
          csgoExePath,
        },
        resolved: {
          installDir: effectiveHlaeDir,
          exePath,
          exeExists,
          installedVersion: bridgeScan.installedVersion,
          hookSource2DllPath,
          hookSource2Exists,
          hookSource1DllPath,
          hookSource1Exists,
          cs2ExePath,
          cs2ExeExists,
          cs2BinDir: winDirname(cs2ExePath),
          readyToInject: exeExists && hookSource2Exists && cs2ExeExists,
          csgoExePath,
          csgoExeExists,
          csgoRootDir: winDirname(csgoExePath),
          readyToInjectCsgo:
            exeExists && (hookSource1Exists || !csgoUsesCustomLoader) && csgoExeExists,
        },
        detectedInstallations: bridgeScan.detectedInstallations,
        detectedCs2ExePaths: bridgeScan.detectedCs2ExePaths,
        detectedCsgoExePaths: bridgeScan.detectedCsgoExePaths,
        launchCommandPreview: formatLaunchCommandPreview(exePath, previewArgs),
        csgoLaunchCommandPreview: formatLaunchCommandPreview(exePath, csgoPreviewArgs),
        gsiConfig: bridgeScan.gsiConfig ?? inspectCs2GsiConfig(cs2ExePath, this.gsiPort),
        csgoGsiConfig: bridgeScan.csgoGsiConfig ?? inspectCsgoGsiConfig(csgoExePath, this.gsiPort),
        xrayCommands: buildHlaeXrayCommands(this.config.xray, effectiveGame),
        nameOverrideCommands: buildHlaeNameOverrideCommands(this.config.nameOverrides, effectiveGame),
        campathXmlPreview: buildHlaeCampathXml(this.config.campath.keyframes),
        detectedGameSource: resolvedDetected,
        effectiveGame,
        latestRelease: this.latestReleaseCache,
        availableReleases: this.availableReleasesCache,
        latestReleaseCheckedAtMs: this.latestReleaseCheckedAtMs,
      };
    }

    const detectedInstallations = detectHlaeInstallations({
      configuredDir: this.config.hlaeDir,
      managedInstallDir: this.managedInstallDir,
    });
    const detectedCs2ExePaths = detectLocalCs2ExePaths();
    const detectedCsgoExePaths = detectLocalCsgoExePaths();

    const activeDir =
      this.config.hlaeDir ||
      detectedInstallations.find((d) => d.exeExists || d.hookSource2Exists)?.dir ||
      this.managedInstallDir;

    const inspected = inspectHlaeDirectory(activeDir, this.managedInstallDir, 'Active');
    const cs2ExePath = this.config.cs2ExePath || detectedCs2ExePaths[0] || '';
    const cs2ExeExists = Boolean(
      cs2ExePath &&
        isSafeFilesystemPath(cs2ExePath) &&
        fs.existsSync(cs2ExePath) &&
        fs.statSync(cs2ExePath).isFile(),
    );

    const csgoExePath = this.config.csgoExePath || detectedCsgoExePaths[0] || '';
    const csgoExeExists = Boolean(
      csgoExePath &&
        isSafeFilesystemPath(csgoExePath) &&
        fs.existsSync(csgoExePath) &&
        fs.statSync(csgoExePath).isFile(),
    );

    // On Linux cloud hosts without a Windows Bridge yet, show clean Windows paths in the copyable preview
    const previewHlaeExe =
      process.platform !== 'win32'
        ? isWindowsDrivePath(this.config.hlaeDir)
          ? `${normalizeWindowsPathString(this.config.hlaeDir)}\\HLAE.exe`
          : 'C:\\HLAE\\HLAE.exe'
        : inspected.exePath;
    const previewHookS2 =
      process.platform !== 'win32'
        ? isWindowsDrivePath(this.config.hlaeDir)
          ? `${normalizeWindowsPathString(this.config.hlaeDir)}\\x64\\AfxHookSource2.dll`
          : 'C:\\HLAE\\x64\\AfxHookSource2.dll'
        : inspected.hookSource2DllPath;
    const previewHookS1 =
      process.platform !== 'win32'
        ? isWindowsDrivePath(this.config.hlaeDir)
          ? `${normalizeWindowsPathString(this.config.hlaeDir)}\\AfxHookSource.dll`
          : 'C:\\HLAE\\AfxHookSource.dll'
        : inspected.hookSource1DllPath;

    const previewArgs = buildHlaeLaunchArguments({
      hookSource2DllPath: previewHookS2,
      cs2ExePath:
        cs2ExePath ||
        'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
      launchArgs: this.config.launchArgs,
      cs2Build: this.config.cs2Build,
    });

    const csgoProfile = getCsgoBuildProfile(this.config.csgoBuild);
    const csgoUsesCustomLoader =
      csgoProfile.supportsCustomLoader && this.config.launchArgs.customLoader;

    const csgoPreviewArgs = buildHlaeCsgoLaunchArguments({
      hookSource1DllPath: previewHookS1,
      csgoExePath:
        csgoExePath ||
        'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\csgo.exe',
      launchArgs: this.config.launchArgs,
      csgoBuild: this.config.csgoBuild,
    });

    const cs2SteamInf = inspectGameSteamInf(cs2ExePath, 'CS2');
    const csgoSteamInf = inspectGameSteamInf(csgoExePath, 'CSGO_LEGACY');

    return {
      ok: true,
      platform: process.platform,
      windowsHost: process.platform === 'win32',
      windowsBridgeConnected: bridgeConnected,
      windowsBridgeMachineName: bridge?.machineName ?? null,
      managedInstallDir: this.managedInstallDir,
      config: this.config,
      resolved: {
        installDir: inspected.dir,
        exePath: inspected.exePath,
        exeExists: inspected.exeExists,
        installedVersion: readInstalledHlaeVersion(inspected.dir),
        hookSource2DllPath: inspected.hookSource2DllPath,
        hookSource2Exists: inspected.hookSource2Exists,
        hookSource1DllPath: inspected.hookSource1DllPath,
        hookSource1Exists: inspected.hookSource1Exists,
        cs2ExePath,
        cs2ExeExists,
        cs2BinDir: cs2ExePath ? path.dirname(cs2ExePath) : null,
        detectedCs2PatchVersion: cs2SteamInf.patchVersion,
        suggestedCs2Build: cs2SteamInf.suggestedCs2Build,
        readyToInject: inspected.exeExists && inspected.hookSource2Exists && cs2ExeExists,
        csgoExePath,
        csgoExeExists,
        csgoRootDir: csgoExePath ? path.dirname(csgoExePath) : null,
        detectedCsgoPatchVersion: csgoSteamInf.patchVersion,
        readyToInjectCsgo:
          inspected.exeExists &&
          (inspected.hookSource1Exists || !csgoUsesCustomLoader) &&
          csgoExeExists,
      },
      detectedInstallations,
      detectedCs2ExePaths,
      detectedCsgoExePaths,
      launchCommandPreview: formatLaunchCommandPreview(previewHlaeExe, previewArgs),
      csgoLaunchCommandPreview: formatLaunchCommandPreview(previewHlaeExe, csgoPreviewArgs),
      gsiConfig: inspectCs2GsiConfig(cs2ExePath, this.gsiPort),
      csgoGsiConfig: inspectCsgoGsiConfig(csgoExePath, this.gsiPort),
      xrayCommands: buildHlaeXrayCommands(this.config.xray, effectiveGame),
      nameOverrideCommands: buildHlaeNameOverrideCommands(this.config.nameOverrides, effectiveGame),
      campathXmlPreview: buildHlaeCampathXml(this.config.campath.keyframes),
      detectedGameSource: resolvedDetected,
      effectiveGame,
      latestRelease: this.latestReleaseCache,
      availableReleases: this.availableReleasesCache,
      latestReleaseCheckedAtMs: this.latestReleaseCheckedAtMs,
    };
  }

  public rescanPaths(
    detectedGameSource: GsiGameSource = 'UNKNOWN',
    bridgeTargetGame?: string,
  ): HlaeStatusResponse {
    const detected = detectHlaeInstallations({
      configuredDir: this.config.hlaeDir,
      managedInstallDir: this.managedInstallDir,
    });
    const best = detected.find((d) => d.exeExists && d.hookSource2Exists) ?? detected.find((d) => d.exeExists || d.hookSource2Exists);
    if (best && (!this.config.hlaeDir || !inspectHlaeDirectory(this.config.hlaeDir, this.managedInstallDir, '').exeExists)) {
      this.config.hlaeDir = best.dir;
    }
    const detectedCs2 = detectLocalCs2ExePaths();
    if (detectedCs2[0] && (!this.config.cs2ExePath || !fs.existsSync(this.config.cs2ExePath))) {
      this.config.cs2ExePath = detectedCs2[0];
    }
    const detectedCsgo = detectLocalCsgoExePaths();
    if (detectedCsgo[0] && (!this.config.csgoExePath || !fs.existsSync(this.config.csgoExePath))) {
      this.config.csgoExePath = detectedCsgo[0];
    }
    this.persistConfig();
    return this.getStatus(detectedGameSource, bridgeTargetGame);
  }

  public updateConfig(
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
    detectedGameSource: GsiGameSource = 'UNKNOWN',
    bridgeTargetGame?: string,
  ): { ok: true; status: HlaeStatusResponse } | { ok: false; error: string } {
    if (patch.hlaeDir !== undefined) {
      const trimmed = patch.hlaeDir.trim();
      if (trimmed === '') {
        this.config.hlaeDir = '';
      } else {
        if (!isSafeFilesystemPath(trimmed)) {
          return { ok: false, error: 'HLAE path contains invalid characters or exceeds maximum length.' };
        }
        this.config.hlaeDir = resolveHlaeInstallDirFromInput(trimmed);
      }
    }

    if (patch.cs2ExePath !== undefined) {
      const trimmed = patch.cs2ExePath.trim();
      if (trimmed === '') {
        this.config.cs2ExePath = '';
      } else {
        if (!isSafeFilesystemPath(trimmed)) {
          return { ok: false, error: 'cs2.exe path contains invalid characters or exceeds maximum length.' };
        }
        const cleaned = trimmed.replace(/^["']+|["']+$/g, '');
        this.config.cs2ExePath = isWindowsDrivePath(cleaned)
          ? normalizeWindowsPathString(cleaned)
          : path.resolve(cleaned);
      }
    }

    if (patch.csgoExePath !== undefined) {
      const trimmed = patch.csgoExePath.trim();
      if (trimmed === '') {
        this.config.csgoExePath = '';
      } else {
        if (!isSafeFilesystemPath(trimmed)) {
          return { ok: false, error: 'csgo.exe path contains invalid characters or exceeds maximum length.' };
        }
        const cleaned = trimmed.replace(/^["']+|["']+$/g, '');
        this.config.csgoExePath = isWindowsDrivePath(cleaned)
          ? normalizeWindowsPathString(cleaned)
          : path.resolve(cleaned);
      }
    }

    if (patch.targetGame !== undefined) {
      this.config.targetGame = normalizeHlaeTargetGame(patch.targetGame);
    }

    if (patch.cs2Build !== undefined) {
      this.config.cs2Build = normalizeCs2BuildVersion(patch.cs2Build);
    }

    if (patch.csgoBuild !== undefined) {
      this.config.csgoBuild = normalizeCsgoBuildVersion(patch.csgoBuild);
    }

    if (patch.selectedReleaseTag !== undefined) {
      const parsedTag = parseHlaeReleaseTag(patch.selectedReleaseTag);
      if (!parsedTag.ok) {
        return { ok: false, error: parsedTag.error };
      }
      this.config.selectedReleaseTag = parsedTag.tag;
    }

    if (patch.launchArgs !== undefined) {
      this.config.launchArgs = normalizeHlaeLaunchArgs({
        ...this.config.launchArgs,
        ...patch.launchArgs,
      });
    }

    if (patch.xray !== undefined) {
      this.config.xray = normalizeHlaeXrayConfig({
        ...this.config.xray,
        ...patch.xray,
      });
    }

    if (patch.nameOverrides !== undefined) {
      this.config.nameOverrides = normalizeHlaeNameOverrides(patch.nameOverrides);
    }

    if (patch.campath !== undefined) {
      this.config.campath = normalizeHlaeCampathConfig({
        ...this.config.campath,
        ...patch.campath,
      });
    }

    this.persistConfig();
    return { ok: true, status: this.getStatus(detectedGameSource, bridgeTargetGame) };
  }

  public async checkLatestRelease(): Promise<HlaeLatestReleaseInfo> {
    const info = await fetchLatestHlaeRelease();
    this.latestReleaseCache = info;
    this.latestReleaseCheckedAtMs = Date.now();
    if (!this.availableReleasesCache.some((r) => r.tagName.toLowerCase() === info.tagName.toLowerCase())) {
      this.availableReleasesCache = [info, ...this.availableReleasesCache];
    }
    return info;
  }

  public async listAvailableReleases(): Promise<{
    latest: HlaeLatestReleaseInfo | null;
    releases: HlaeLatestReleaseInfo[];
  }> {
    const releases = await fetchAvailableHlaeReleases();
    this.availableReleasesCache = releases;
    this.latestReleaseCheckedAtMs = Date.now();
    if (releases[0]) {
      this.latestReleaseCache = releases[0];
    }
    return {
      latest: this.latestReleaseCache,
      releases,
    };
  }

  public async installRelease(
    requestedTargetDir?: string,
    requestedTagName?: string,
    detectedGameSource: GsiGameSource = 'UNKNOWN',
  ): Promise<{
    ok: boolean;
    release?: HlaeLatestReleaseInfo;
    installDir?: string;
    extractedCount?: number;
    status?: HlaeStatusResponse;
    error?: string;
  }> {
    if (this.installInFlight) {
      return { ok: false, error: 'An HLAE installation is already in progress.' };
    }

    const effectiveTagInput =
      requestedTagName !== undefined ? requestedTagName : this.config.selectedReleaseTag;
    const parsedTag = parseHlaeReleaseTag(effectiveTagInput);
    if (!parsedTag.ok) {
      return { ok: false, error: parsedTag.error };
    }

    const rawTarget =
      typeof requestedTargetDir === 'string' && requestedTargetDir.trim()
        ? resolveHlaeInstallDirFromInput(requestedTargetDir)
        : this.config.hlaeDir || this.managedInstallDir;

    const validatedTarget = validateSafeHlaeInstallTarget(rawTarget);
    if (!validatedTarget.ok) {
      return { ok: false, error: validatedTarget.error };
    }

    this.installInFlight = true;
    try {
      const release = parsedTag.tag
        ? await fetchHlaeReleaseByTag(parsedTag.tag)
        : await this.checkLatestRelease();

      const candidateDownloadUrls = Array.from(
        new Set([
          release.downloadUrl,
          ...(parsedTag.tag
            ? (() => {
                const ver = release.version.replace(/^v/i, '');
                const verUnd = ver.replace(/\./g, '_');
                const tagNoV = release.tagName.replace(/^v/i, '');
                const tags = Array.from(new Set([release.tagName, `v${tagNoV}`, tagNoV]));
                const names = [`hlae_${verUnd}.zip`, `HLAE_${ver}.zip`, `hlae_${ver}.zip`, `HLAE_${verUnd}.zip`];
                const out: string[] = [];
                for (const t of tags) {
                  for (const n of names) {
                    out.push(`https://github.com/advancedfx/advancedfx/releases/download/${encodeURIComponent(t)}/${n}`);
                  }
                }
                return out;
              })()
            : []),
        ]),
      );

      let buffer: Buffer | null = null;
      let lastDownloadErr: unknown = null;
      for (const candidateUrl of candidateDownloadUrls) {
        try {
          const downloaded = await fetchGithubHttpsWithRedirectValidation(candidateUrl, {
            maxBytes: MAX_DOWNLOAD_BYTES,
            timeoutMs: 120000,
          });
          buffer = downloaded.buffer;
          release.downloadUrl = candidateUrl;
          break;
        } catch (err) {
          lastDownloadErr = err;
          const msg = err instanceof Error ? err.message : '';
          if (!/HTTP 404/i.test(msg)) {
            throw err;
          }
        }
      }
      if (!buffer) {
        throw lastDownloadErr instanceof Error
          ? lastDownloadErr
          : new Error(`Could not find a downloadable ZIP archive for HLAE ${release.tagName}.`);
      }

      if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
        return {
          ok: false,
          error: 'Downloaded HLAE package failed ZIP header validation.',
        };
      }

      const { extractedFiles } = extractZipBufferSafely(buffer, validatedTarget.dir);
      if (extractedFiles.length === 0) {
        return { ok: false, error: 'Downloaded HLAE archive contained no files.' };
      }

      writeInstalledHlaeMarker(validatedTarget.dir, release);
      this.config.hlaeDir = validatedTarget.dir;
      this.config.selectedReleaseTag = parsedTag.tag;
      this.persistConfig();
      return {
        ok: true,
        release,
        installDir: validatedTarget.dir,
        extractedCount: extractedFiles.length,
        status: this.getStatus(detectedGameSource),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to install HLAE release.',
      };
    } finally {
      this.installInFlight = false;
    }
  }

  public async installLatestRelease(
    requestedTargetDir?: string,
    detectedGameSource: GsiGameSource = 'UNKNOWN',
  ): Promise<{
    ok: boolean;
    release?: HlaeLatestReleaseInfo;
    installDir?: string;
    extractedCount?: number;
    status?: HlaeStatusResponse;
    error?: string;
  }> {
    return this.installRelease(requestedTargetDir, '', detectedGameSource);
  }

  public installOrSyncGsiConfig(
    game: HlaeGameTarget = 'CS2',
    detectedGameSource: GsiGameSource = 'UNKNOWN',
  ): {
    ok: boolean;
    game: HlaeGameTarget;
    filePath?: string;
    uri?: string;
    status?: HlaeStatusResponse;
    error?: string;
  } {
    const status = this.getStatus(detectedGameSource);
    const targetGsi = game === 'CSGO_LEGACY' ? status.csgoGsiConfig : status.gsiConfig;
    const cfgDir = targetGsi.cfgDir;
    const label = game === 'CSGO_LEGACY' ? 'CS:GO Legacy csgo/cfg' : 'CS2 game/csgo/cfg';
    const exeLabel = game === 'CSGO_LEGACY' ? 'csgo.exe' : 'cs2.exe';
    if (!cfgDir || !isSafeFilesystemPath(cfgDir)) {
      return {
        ok: false,
        game,
        error: `${label} folder could not be resolved. Set your ${exeLabel} path first.`,
      };
    }
    const resolvedCfgDir = path.resolve(cfgDir);
    if (!fs.existsSync(resolvedCfgDir)) {
      const parentCsgoDir = path.dirname(resolvedCfgDir);
      if (fs.existsSync(parentCsgoDir)) {
        fs.mkdirSync(resolvedCfgDir, { recursive: true });
      } else {
        return {
          ok: false,
          game,
          error: `${label} folder not found at "${resolvedCfgDir}". Verify your ${exeLabel} path.`,
        };
      }
    }
    const dest = path.resolve(resolvedCfgDir, 'gamestate_integration_stagex.cfg');
    if (!dest.startsWith(resolvedCfgDir + path.sep)) {
      return { ok: false, game, error: `Invalid ${label} target directory.` };
    }
    const localOrigin = `http://127.0.0.1:${this.gsiPort}`;
    const content = buildGsiCfgContent(game, localOrigin);
    try {
      fs.writeFileSync(dest, content, 'utf8');
    } catch (err) {
      return {
        ok: false,
        game,
        error: err instanceof Error ? err.message : 'Unable to write gamestate_integration_stagex.cfg.',
      };
    }
    return {
      ok: true,
      game,
      filePath: dest,
      uri: `${localOrigin}/gsi`,
      status: this.getStatus(detectedGameSource),
    };
  }

  public launchHlaeForGame(
    game: HlaeGameTarget = 'CS2',
    detectedGameSource: GsiGameSource = 'UNKNOWN',
  ): {
    ok: boolean;
    game: HlaeGameTarget;
    commandPreview?: string;
    startupCommands?: string[];
    killfeedSourceCommands?: string[];
    mirvScriptFilePath?: string;
    gsiSynced?: boolean;
    gsiFilePath?: string;
    vconsole2AutoKillScheduled?: boolean;
    status?: HlaeStatusResponse;
    error?: string;
  } {
    const status = this.getStatus(detectedGameSource);
    const isCsgo = game === 'CSGO_LEGACY';
    const preview = isCsgo ? status.csgoLaunchCommandPreview : status.launchCommandPreview;

    if (process.platform !== 'win32') {
      return {
        ok: false,
        game,
        commandPreview: preview,
        error: `StageX is hosted in the cloud (${process.platform}). Run StageX locally via launch.bat on your Windows PC to launch HLAE directly, or copy the launch command below.`,
      };
    }
    if (!status.resolved.exeExists) {
      return {
        ok: false,
        game,
        error: `HLAE.exe not found at "${status.resolved.exePath}". Locate or install HLAE first.`,
      };
    }

    const csgoProfile = getCsgoBuildProfile(this.config.csgoBuild);
    const csgoUsesCustomLoader =
      csgoProfile.supportsCustomLoader && this.config.launchArgs.customLoader;

    if (isCsgo) {
      if (csgoUsesCustomLoader && !status.resolved.hookSource1Exists) {
        return {
          ok: false,
          game,
          error: `AfxHookSource.dll not found in "${status.resolved.installDir}". Install HLAE or uncheck -customLoader to use HLAE's built-in -csgoLauncher.`,
        };
      }
      if (!status.resolved.csgoExeExists) {
        return {
          ok: false,
          game,
          error: `csgo.exe not found. Set your CS:GO Legacy executable path before launching.`,
        };
      }
    } else {
      if (!status.resolved.hookSource2Exists) {
        return {
          ok: false,
          game,
          error: `AfxHookSource2.dll not found at "${status.resolved.hookSource2DllPath}".`,
        };
      }
      if (!status.resolved.cs2ExeExists) {
        return {
          ok: false,
          game,
          error: `cs2.exe not found. Set your CS2 executable path before launching.`,
        };
      }
    }

    // Auto-install or sync gamestate_integration_stagex.cfg so the game posts GSI to this local StageX server
    const targetGsi = isCsgo ? status.csgoGsiConfig : status.gsiConfig;
    let gsiSynced = false;
    let gsiFilePath: string | undefined;
    if (targetGsi.cfgDir && targetGsi.needsSync) {
      const syncRes = this.installOrSyncGsiConfig(game, detectedGameSource);
      if (syncRes.ok) {
        gsiSynced = true;
        gsiFilePath = syncRes.filePath;
      }
    }

    const cs2Profile = getCs2BuildProfile(this.config.cs2Build);
    const mirvWsUrl = `ws://127.0.0.1:${this.gsiPort}/mirv`;
    let mirvScriptFilePath: string | undefined;
    let includeCs2MirvScript = cs2Profile.supportsMirvScript;
    if (!isCsgo && cs2Profile.supportsMirvScript) {
      const snippetRes = ensureCs2MirvScriptSnippet(status.resolved.installDir, mirvWsUrl);
      includeCs2MirvScript = snippetRes.ok;
      mirvScriptFilePath = snippetRes.filePath;
    }

    const killfeedSourceCommands = buildHlaeKillfeedStartupCommands({
      game,
      mirvWsUrl,
      includeCs2MirvScript,
    });
    const startupCommands = buildHlaeStartupCommands(
      game,
      this.config.launchArgs,
      this.config.csgoBuild,
      {
        mirvWsUrl,
        includeKillfeedSource: true,
        includeCs2MirvScript,
        cs2Build: this.config.cs2Build,
      },
    );

    const args = isCsgo
      ? buildHlaeCsgoLaunchArguments({
          hookSource1DllPath: status.resolved.hookSource1DllPath,
          csgoExePath: status.resolved.csgoExePath,
          launchArgs: this.config.launchArgs,
          csgoBuild: this.config.csgoBuild,
        })
      : buildHlaeLaunchArguments({
          hookSource2DllPath: status.resolved.hookSource2DllPath,
          cs2ExePath: status.resolved.cs2ExePath,
          launchArgs: this.config.launchArgs,
          cs2Build: this.config.cs2Build,
        });

    const child = spawn(status.resolved.exePath, args, {
      cwd: status.resolved.installDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    this.lastLaunchedGame = game;

    const shouldAutoKillVconsole2 =
      !isCsgo &&
      this.config.launchArgs.autoKillVconsole2 !== false &&
      (this.config.launchArgs.tools !== false ||
        hasToolsLaunchFlag(this.config.launchArgs.extraArgs));
    const vconsole2AutoKillScheduled = shouldAutoKillVconsole2
      ? this.scheduleVconsole2AutoKill()
      : false;

    return {
      ok: true,
      game,
      commandPreview: preview,
      startupCommands,
      killfeedSourceCommands,
      mirvScriptFilePath,
      gsiSynced,
      gsiFilePath,
      vconsole2AutoKillScheduled,
      status: this.getStatus(detectedGameSource !== 'UNKNOWN' ? detectedGameSource : game),
    };
  }

  public async resolveReleaseMetadataForRemoteInstall(
    requestedTagName?: string,
  ): Promise<{ ok: true; release: HlaeLatestReleaseInfo; tag: string } | { ok: false; error: string }> {
    const effectiveTagInput =
      requestedTagName !== undefined ? requestedTagName : this.config.selectedReleaseTag;
    const parsedTag = parseHlaeReleaseTag(effectiveTagInput);
    if (!parsedTag.ok) {
      return { ok: false, error: parsedTag.error };
    }
    try {
      const release = parsedTag.tag
        ? await fetchHlaeReleaseByTag(parsedTag.tag)
        : await this.checkLatestRelease();
      return { ok: true, release, tag: parsedTag.tag };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to fetch HLAE release from GitHub.',
      };
    }
  }

  public buildRemoteGsiInstallPlan(
    game: HlaeGameTarget,
    publicOrigin: string,
    detectedGameSource: GsiGameSource = 'UNKNOWN',
  ): { ok: true; cfgDir: string; content: string; expectedUri: string } | { ok: false; error: string } {
    const status = this.getStatus(detectedGameSource);
    const targetGsi = game === 'CSGO_LEGACY' ? status.csgoGsiConfig : status.gsiConfig;
    const cfgDir = targetGsi.cfgDir;
    const exeLabel = game === 'CSGO_LEGACY' ? 'csgo.exe' : 'cs2.exe';
    if (!cfgDir || !isSafeFilesystemPath(cfgDir)) {
      return {
        ok: false,
        error: `Could not resolve cfg folder on your Windows PC. Verify your ${exeLabel} path first.`,
      };
    }
    const cleanOrigin = publicOrigin.replace(/\/+$/, '');
    return {
      ok: true,
      cfgDir,
      content: buildGsiCfgContent(game, cleanOrigin),
      expectedUri: `${cleanOrigin}/gsi`,
    };
  }

  public prepareRemoteLaunchPlan(
    game: HlaeGameTarget,
    publicOrigin: string,
    detectedGameSource: GsiGameSource = 'UNKNOWN',
  ):
    | {
        ok: true;
        game: HlaeGameTarget;
        exePath: string;
        workingDir: string;
        args: string[];
        commandPreview: string;
        startupCommands: string[];
        killfeedSourceCommands: string[];
        mirvScriptFileName?: string;
        mirvScriptContent?: string;
        gsiPlan?: { cfgDir: string; content: string; expectedUri: string };
      }
    | { ok: false; error: string; commandPreview?: string } {
    const status = this.getStatus(detectedGameSource);
    const isCsgo = game === 'CSGO_LEGACY';
    const preview = isCsgo ? status.csgoLaunchCommandPreview : status.launchCommandPreview;

    if (!status.resolved.exeExists) {
      return {
        ok: false,
        commandPreview: preview,
        error: `HLAE.exe not found on your Windows PC at "${status.resolved.exePath}". Click Install HLAE or Detect Paths first.`,
      };
    }

    const csgoProfile = getCsgoBuildProfile(this.config.csgoBuild);
    const csgoUsesCustomLoader =
      csgoProfile.supportsCustomLoader && this.config.launchArgs.customLoader;

    if (isCsgo) {
      if (csgoUsesCustomLoader && !status.resolved.hookSource1Exists) {
        return {
          ok: false,
          commandPreview: preview,
          error: `AfxHookSource.dll not found in "${status.resolved.installDir}" on your Windows PC.`,
        };
      }
      if (!status.resolved.csgoExeExists) {
        return {
          ok: false,
          commandPreview: preview,
          error: `csgo.exe not found on your Windows PC. Set or detect your CS:GO Legacy executable path first.`,
        };
      }
    } else {
      if (!status.resolved.hookSource2Exists) {
        return {
          ok: false,
          commandPreview: preview,
          error: `AfxHookSource2.dll not found at "${status.resolved.hookSource2DllPath}" on your Windows PC.`,
        };
      }
      if (!status.resolved.cs2ExeExists) {
        return {
          ok: false,
          commandPreview: preview,
          error: `cs2.exe not found on your Windows PC. Set or detect your CS2 executable path first.`,
        };
      }
    }

    const cs2Profile = getCs2BuildProfile(this.config.cs2Build);
    const cleanOrigin = publicOrigin.replace(/\/+$/, '');
    const wsOrigin = cleanOrigin.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    const mirvWsUrl = `${wsOrigin}/mirv`;
    const includeCs2MirvScript = !isCsgo && cs2Profile.supportsMirvScript;
    const mirvScriptFileName = includeCs2MirvScript ? STAGEX_MIRV_SCRIPT_FILENAME : undefined;
    const mirvScriptContent = includeCs2MirvScript
      ? buildCs2MirvScriptTemplate(mirvWsUrl)
      : undefined;

    const killfeedSourceCommands = buildHlaeKillfeedStartupCommands({
      game,
      mirvWsUrl,
      includeCs2MirvScript,
    });
    const startupCommands = buildHlaeStartupCommands(
      game,
      this.config.launchArgs,
      this.config.csgoBuild,
      {
        mirvWsUrl,
        includeKillfeedSource: true,
        includeCs2MirvScript,
        cs2Build: this.config.cs2Build,
      },
    );

    const args = isCsgo
      ? buildHlaeCsgoLaunchArguments({
          hookSource1DllPath: status.resolved.hookSource1DllPath,
          csgoExePath: status.resolved.csgoExePath,
          launchArgs: this.config.launchArgs,
          csgoBuild: this.config.csgoBuild,
        })
      : buildHlaeLaunchArguments({
          hookSource2DllPath: status.resolved.hookSource2DllPath,
          cs2ExePath: status.resolved.cs2ExePath,
          launchArgs: this.config.launchArgs,
          cs2Build: this.config.cs2Build,
        });

    const targetGsi = isCsgo ? status.csgoGsiConfig : status.gsiConfig;
    const gsiPlan =
      targetGsi.cfgDir && targetGsi.needsSync
        ? {
            cfgDir: targetGsi.cfgDir,
            content: buildGsiCfgContent(game, cleanOrigin),
            expectedUri: `${cleanOrigin}/gsi`,
          }
        : undefined;

    this.lastLaunchedGame = game;

    return {
      ok: true,
      game,
      exePath: status.resolved.exePath,
      workingDir: status.resolved.installDir,
      args,
      commandPreview: preview,
      startupCommands,
      killfeedSourceCommands,
      mirvScriptFileName,
      mirvScriptContent,
      gsiPlan,
    };
  }

  public launchHlaeWithCs2(detectedGameSource: GsiGameSource = 'UNKNOWN') {
    return this.launchHlaeForGame('CS2', detectedGameSource);
  }

  public launchHlaeWithCsgo(detectedGameSource: GsiGameSource = 'UNKNOWN') {
    return this.launchHlaeForGame('CSGO_LEGACY', detectedGameSource);
  }

  public writeCampathXmlToCs2Dir(gameTarget?: HlaeGameTarget): {
    ok: boolean;
    filePath?: string;
    loadCommand?: string;
    error?: string;
  } {
    const status = this.getStatus();
    const effective = gameTarget ?? status.effectiveGame;
    const preferredGameDir =
      effective === 'CSGO_LEGACY'
        ? status.resolved.csgoRootDir
        : status.resolved.cs2BinDir;
    const targetBase = preferredGameDir || status.resolved.installDir || this.dataDir;
    if (!isSafeFilesystemPath(targetBase) || !fs.existsSync(targetBase)) {
      return {
        ok: false,
        error: `No valid ${effective === 'CSGO_LEGACY' ? 'CS:GO' : 'CS2 bin'} directory or HLAE directory configured to save the campath XML.`,
      };
    }
    const safeName = sanitizeSafeSlugFilename(this.config.campath.campathFilename, 'stagex_campath', '.xml');
    const resolvedBase = path.resolve(targetBase);
    const destPath = path.resolve(resolvedBase, safeName);
    if (!destPath.startsWith(resolvedBase + path.sep)) {
      return { ok: false, error: 'Invalid campath XML filename.' };
    }

    const xml = buildHlaeCampathXml(this.config.campath.keyframes);
    fs.writeFileSync(destPath, xml, 'utf8');
    return {
      ok: true,
      filePath: destPath,
      loadCommand: `mirv_campath load "${safeName}"`,
    };
  }

  public writeHlaeCfgToCs2CfgDir(
    targetCfgDir: string | null,
    gameTarget?: HlaeGameTarget,
  ): {
    ok: boolean;
    filePath?: string;
    cfgContent: string;
    error?: string;
  } {
    const effective = gameTarget ?? this.getEffectiveGame();
    const isCsgo = effective === 'CSGO_LEGACY';
    const xrayCmds = buildHlaeXrayCommands(this.config.xray, effective);
    const nameCmds = buildHlaeNameOverrideCommands(this.config.nameOverrides, effective);
    const campathCmds = [
      `mirv_campath draw enabled ${this.config.campath.drawEnabled ? 1 : 0}`,
      `mirv_campath draw keyFrames ${this.config.campath.drawKeyframes ? 1 : 0}`,
      `mirv_campath enabled ${this.config.campath.enabled ? 1 : 0}`,
    ];
    const cfgContent = [
      `// StageX HLAE / ${isCsgo ? 'AfxHookSource (CS:GO Legacy)' : 'AfxHookSource2 (CS2)'} Broadcast Preset`,
      `// Execute in ${isCsgo ? 'CS:GO' : 'CS2'} console: exec stagex_hlae.cfg`,
      '',
      '// --- Spectator X-Ray & Team Glow ---',
      ...xrayCmds,
      '',
      '// --- Player Name Overrides ---',
      ...nameCmds,
      '',
      '// --- Campath State ---',
      ...campathCmds,
      '',
    ].join('\n');

    if (!targetCfgDir || !isSafeFilesystemPath(targetCfgDir) || !fs.existsSync(targetCfgDir)) {
      return {
        ok: false,
        cfgContent,
        error: isCsgo
          ? 'CS:GO cfg folder not found locally. Download the .cfg below or copy it into csgo\\cfg\\.'
          : 'CS2 cfg folder not found locally. Download the .cfg below or copy it into game\\csgo\\cfg\\.',
      };
    }
    const resolvedCfgDir = path.resolve(targetCfgDir);
    const dest = path.resolve(resolvedCfgDir, 'stagex_hlae.cfg');
    if (!dest.startsWith(resolvedCfgDir + path.sep)) {
      return { ok: false, cfgContent, error: `Invalid ${isCsgo ? 'CS:GO' : 'CS2'} cfg target directory.` };
    }
    fs.writeFileSync(dest, cfgContent, 'utf8');
    return {
      ok: true,
      filePath: dest,
      cfgContent,
    };
  }
}
