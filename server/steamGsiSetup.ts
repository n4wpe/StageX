import fs from 'fs';
import os from 'os';
import path from 'path';

export type SteamCsGameVariant = 'CS2' | 'CSGO_LEGACY';

export interface DetectedCsInstallation {
  id: string;
  game: SteamCsGameVariant;
  label: string;
  gameDir: string;
  cfgDir: string;
  gsiFilePath: string;
  gsiInstalled: boolean;
  gsiSynced: boolean;
  existingUri: string | null;
  source: 'auto' | 'custom';
}

export interface SteamDetectResult {
  ok: true;
  platform: NodeJS.Platform;
  endpointUri: string;
  steamRootsChecked: string[];
  libraryFoldersFound: string[];
  installations: DetectedCsInstallation[];
}

export interface InstallGsiResult {
  ok: boolean;
  game?: SteamCsGameVariant;
  cfgDir?: string;
  filePath?: string;
  endpointUri?: string;
  alreadyExisted?: boolean;
  error?: string;
}

export const STAGEX_GSI_FILENAME = 'gamestate_integration_stagex.cfg';
export const DEFAULT_GSI_ENDPOINT_URI = 'http://127.0.0.1:3000/gsi';

/**
 * Validates and normalizes the GSI target URI before embedding it into a VDF config.
 * Only permits http/https origins without control characters or quotes.
 */
export function sanitizeGsiEndpointUri(raw?: string | null): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  const candidate = trimmed || DEFAULT_GSI_ENDPOINT_URI;
  if (/[\r\n\0"\\]/.test(candidate)) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Generates the canonical Counter-Strike Game State Integration config file.
 */
export function buildFullStageXGsiCfg(endpointUri: string): string {
  const safeUri = sanitizeGsiEndpointUri(endpointUri) ?? DEFAULT_GSI_ENDPOINT_URI;
  return `"StageX Broadcast HUD GSI"
{
    "uri"           "${safeUri}"
    "timeout"       "5.0"
    "buffer"        "0.05"
    "throttle"      "0.05"
    "heartbeat"     "5.0"
    "data"
    {
        "provider"                  "1"
        "map"                       "1"
        "round"                     "1"
        "player_id"                 "1"
        "player_state"              "1"
        "player_weapons"            "1"
        "player_match_stats"        "1"
        "allplayers_id"             "1"
        "allplayers_state"          "1"
        "allplayers_match_stats"    "1"
        "allplayers_weapons"        "1"
        "allplayers_position"       "1"
        "allgrenades"               "1"
        "bomb"                      "1"
        "phase_countdowns"          "1"
        "map_round_wins"            "1"
    }
}
`;
}

/**
 * Safely parses Steam's `libraryfolders.vdf` text without shell execution.
 * Extracts all `"path" "..."` entries and unescapes double backslashes.
 */
export function parseSteamLibraryPathsFromVdf(vdfText: string): string[] {
  if (!vdfText || typeof vdfText !== 'string') return [];
  const results: string[] = [];
  const seen = new Set<string>();
  const pathRegex = /"path"\s+"([^"]+)"/gi;
  let match: RegExpExecArray | null;
  while ((match = pathRegex.exec(vdfText)) !== null) {
    const rawPath = match[1].replace(/\\\\/g, '\\').trim();
    if (!rawPath || rawPath.includes('\0')) continue;
    const normalized = path.normalize(rawPath);
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(normalized);
    }
  }
  return results;
}

function extractUriFromExistingCfg(cfgContent: string): string | null {
  const m = cfgContent.match(/"uri"\s+"([^"]+)"/i);
  return m ? m[1].trim() : null;
}

function isExistingDirectory(dirPath: string): boolean {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function getDefaultSteamCandidateRoots(): string[] {
  const roots: string[] = [];
  const push = (p?: string | null) => {
    if (!p || typeof p !== 'string') return;
    const trimmed = p.trim();
    if (!trimmed || trimmed.includes('\0')) return;
    roots.push(path.normalize(trimmed));
  };

  if (process.platform === 'win32') {
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    push(path.join(pf86, 'Steam'));
    push(path.join(pf, 'Steam'));
    for (const drive of ['C', 'D', 'E', 'F', 'G']) {
      push(`${drive}:\\Steam`);
      push(`${drive}:\\SteamLibrary`);
      push(`${drive}:\\Games\\Steam`);
      push(`${drive}:\\Games\\SteamLibrary`);
      push(`${drive}:\\Program Files (x86)\\Steam`);
    }
  } else if (process.platform === 'darwin') {
    const home = os.homedir();
    push(path.join(home, 'Library', 'Application Support', 'Steam'));
  } else {
    const home = os.homedir();
    push(path.join(home, '.local', 'share', 'Steam'));
    push(path.join(home, '.steam', 'steam'));
    push(path.join(home, '.steam', 'root'));
    push(path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'));
  }

  // Deduplicate case-insensitively on Windows
  const seen = new Set<string>();
  return roots.filter((r) => {
    const key = process.platform === 'win32' ? r.toLowerCase() : r;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function inspectCfgDirectory(params: {
  game: SteamCsGameVariant;
  gameDir: string;
  cfgDir: string;
  endpointUri: string;
  source: 'auto' | 'custom';
}): DetectedCsInstallation | null {
  const { game, gameDir, cfgDir, endpointUri, source } = params;
  if (!isExistingDirectory(cfgDir)) return null;

  const gsiFilePath = path.join(cfgDir, STAGEX_GSI_FILENAME);
  let gsiInstalled = false;
  let gsiSynced = false;
  let existingUri: string | null = null;

  try {
    if (fs.existsSync(gsiFilePath) && fs.statSync(gsiFilePath).isFile()) {
      gsiInstalled = true;
      const content = fs.readFileSync(gsiFilePath, 'utf8');
      existingUri = extractUriFromExistingCfg(content);
      gsiSynced =
        existingUri !== null &&
        existingUri.replace(/\/+$/, '').toLowerCase() ===
          endpointUri.replace(/\/+$/, '').toLowerCase();
    }
  } catch {
    // ignore read errors on status probe
  }

  return {
    id: `${game.toLowerCase()}:${cfgDir.toLowerCase()}`,
    game,
    label: game === 'CS2' ? 'Counter-Strike 2 (CS2)' : 'CS:GO Legacy',
    gameDir,
    cfgDir,
    gsiFilePath,
    gsiInstalled,
    gsiSynced,
    existingUri,
    source,
  };
}

/**
 * Resolves a validated CS2 / CS:GO `cfg` directory from a user-provided folder path.
 * Strictly requires the folder to correspond to a real Counter-Strike directory structure
 * (`.../game/csgo/cfg`, `.../csgo/cfg`, or a `cfg` directory inside `csgo`).
 */
export function resolveValidatedCsCfgDir(
  rawTargetDir: string,
  preferredGame: SteamCsGameVariant = 'CS2',
): { ok: true; cfgDir: string; gameDir: string; game: SteamCsGameVariant } | { ok: false; error: string } {
  if (typeof rawTargetDir !== 'string' || !rawTargetDir.trim()) {
    return { ok: false, error: 'Please provide a valid Counter-Strike or cfg directory path.' };
  }
  const trimmed = rawTargetDir.trim();
  if (/[\0\r\n]/.test(trimmed)) {
    return { ok: false, error: 'Invalid characters in directory path.' };
  }

  const resolved = path.resolve(trimmed);
  if (!isExistingDirectory(resolved)) {
    return { ok: false, error: `Directory does not exist: ${resolved}` };
  }

  const baseName = path.basename(resolved).toLowerCase();
  const parentName = path.basename(path.dirname(resolved)).toLowerCase();
  const grandParentName = path.basename(path.dirname(path.dirname(resolved))).toLowerCase();

  // Case 1: User directly pointed to .../game/csgo/cfg or .../csgo/cfg
  if (baseName === 'cfg' && parentName === 'csgo') {
    const detectedGame: SteamCsGameVariant = grandParentName === 'game' ? 'CS2' : 'CSGO_LEGACY';
    const gameDir =
      detectedGame === 'CS2'
        ? path.dirname(path.dirname(path.dirname(resolved)))
        : path.dirname(path.dirname(resolved));
    return { ok: true, cfgDir: resolved, gameDir, game: detectedGame };
  }

  // Case 2: User pointed to .../game/csgo or .../csgo
  if (baseName === 'csgo') {
    const candidateCfg = path.join(resolved, 'cfg');
    if (isExistingDirectory(candidateCfg)) {
      const detectedGame: SteamCsGameVariant = parentName === 'game' ? 'CS2' : 'CSGO_LEGACY';
      const gameDir =
        detectedGame === 'CS2' ? path.dirname(path.dirname(resolved)) : path.dirname(resolved);
      return { ok: true, cfgDir: candidateCfg, gameDir, game: detectedGame };
    }
  }

  // Case 3: User pointed to .../Counter-Strike Global Offensive (or .../game)
  const cs2Cfg = path.join(resolved, 'game', 'csgo', 'cfg');
  const cs2FromGameCfg = path.join(resolved, 'csgo', 'cfg');
  const steamLibraryCs2Cfg = path.join(
    resolved,
    'steamapps',
    'common',
    'Counter-Strike Global Offensive',
    'game',
    'csgo',
    'cfg',
  );
  const steamLibraryLegacyCfg = path.join(
    resolved,
    'steamapps',
    'common',
    'Counter-Strike Global Offensive',
    'csgo',
    'cfg',
  );

  if (preferredGame === 'CS2') {
    if (isExistingDirectory(cs2Cfg)) {
      return { ok: true, cfgDir: cs2Cfg, gameDir: resolved, game: 'CS2' };
    }
    if (baseName === 'game' && isExistingDirectory(cs2FromGameCfg)) {
      return { ok: true, cfgDir: cs2FromGameCfg, gameDir: path.dirname(resolved), game: 'CS2' };
    }
    if (isExistingDirectory(steamLibraryCs2Cfg)) {
      return {
        ok: true,
        cfgDir: steamLibraryCs2Cfg,
        gameDir: path.join(resolved, 'steamapps', 'common', 'Counter-Strike Global Offensive'),
        game: 'CS2',
      };
    }
  }

  if (isExistingDirectory(cs2FromGameCfg) && baseName !== 'game') {
    return { ok: true, cfgDir: cs2FromGameCfg, gameDir: resolved, game: 'CSGO_LEGACY' };
  }
  if (isExistingDirectory(steamLibraryLegacyCfg)) {
    return {
      ok: true,
      cfgDir: steamLibraryLegacyCfg,
      gameDir: path.join(resolved, 'steamapps', 'common', 'Counter-Strike Global Offensive'),
      game: 'CSGO_LEGACY',
    };
  }
  if (isExistingDirectory(cs2Cfg)) {
    return { ok: true, cfgDir: cs2Cfg, gameDir: resolved, game: 'CS2' };
  }

  return {
    ok: false,
    error:
      'Could not find a valid CS2 (game/csgo/cfg) or CS:GO Legacy (csgo/cfg) folder inside that path.',
  };
}

/**
 * Auto-detects Steam libraries and Counter-Strike 2 / CS:GO Legacy installations on the host machine.
 */
export function detectSteamCsInstallations(params?: {
  customDir?: string;
  endpointUri?: string;
}): SteamDetectResult {
  const endpointUri = sanitizeGsiEndpointUri(params?.endpointUri) ?? DEFAULT_GSI_ENDPOINT_URI;
  const candidateRoots = getDefaultSteamCandidateRoots();
  const existingRoots: string[] = [];
  const libraryFolders = new Map<string, string>();

  const registerLibrary = (libPath: string) => {
    const normalized = path.normalize(libPath);
    const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (!libraryFolders.has(key) && isExistingDirectory(normalized)) {
      libraryFolders.set(key, normalized);
    }
  };

  for (const root of candidateRoots) {
    if (!isExistingDirectory(root)) continue;
    existingRoots.push(root);
    registerLibrary(root);

    const vdfCandidates = [
      path.join(root, 'steamapps', 'libraryfolders.vdf'),
      path.join(root, 'config', 'libraryfolders.vdf'),
    ];
    for (const vdfPath of vdfCandidates) {
      try {
        if (fs.existsSync(vdfPath) && fs.statSync(vdfPath).isFile()) {
          const content = fs.readFileSync(vdfPath, 'utf8');
          for (const extraLib of parseSteamLibraryPathsFromVdf(content)) {
            registerLibrary(extraLib);
          }
        }
      } catch {
        // ignore unreadable VDF files
      }
    }
  }

  const installations: DetectedCsInstallation[] = [];
  const seenCfgDirs = new Set<string>();

  const addInstallation = (inst: DetectedCsInstallation | null) => {
    if (!inst) return;
    const key = process.platform === 'win32' ? inst.cfgDir.toLowerCase() : inst.cfgDir;
    if (seenCfgDirs.has(key)) return;
    seenCfgDirs.add(key);
    installations.push(inst);
  };

  for (const libRoot of libraryFolders.values()) {
    const csgoRoot = path.join(libRoot, 'steamapps', 'common', 'Counter-Strike Global Offensive');
    addInstallation(
      inspectCfgDirectory({
        game: 'CS2',
        gameDir: csgoRoot,
        cfgDir: path.join(csgoRoot, 'game', 'csgo', 'cfg'),
        endpointUri,
        source: 'auto',
      }),
    );
    addInstallation(
      inspectCfgDirectory({
        game: 'CSGO_LEGACY',
        gameDir: csgoRoot,
        cfgDir: path.join(csgoRoot, 'csgo', 'cfg'),
        endpointUri,
        source: 'auto',
      }),
    );
  }

  if (params?.customDir && params.customDir.trim()) {
    const cs2Check = resolveValidatedCsCfgDir(params.customDir, 'CS2');
    if (cs2Check.ok) {
      addInstallation(
        inspectCfgDirectory({
          game: cs2Check.game,
          gameDir: cs2Check.gameDir,
          cfgDir: cs2Check.cfgDir,
          endpointUri,
          source: 'custom',
        }),
      );
    }
    const legacyCheck = resolveValidatedCsCfgDir(params.customDir, 'CSGO_LEGACY');
    if (legacyCheck.ok) {
      addInstallation(
        inspectCfgDirectory({
          game: legacyCheck.game,
          gameDir: legacyCheck.gameDir,
          cfgDir: legacyCheck.cfgDir,
          endpointUri,
          source: 'custom',
        }),
      );
    }
  }

  return {
    ok: true,
    platform: process.platform,
    endpointUri,
    steamRootsChecked: existingRoots,
    libraryFoldersFound: Array.from(libraryFolders.values()),
    installations,
  };
}

/**
 * Safely writes `gamestate_integration_stagex.cfg` into a validated CS2 or CS:GO Legacy `cfg` directory.
 */
export function installStageXGsiConfig(params: {
  targetDir: string;
  game?: SteamCsGameVariant;
  endpointUri?: string;
}): InstallGsiResult {
  const safeUri = sanitizeGsiEndpointUri(params.endpointUri);
  if (!safeUri) {
    return {
      ok: false,
      error: 'Invalid GSI endpoint URL. Must be a valid http:// or https:// URL.',
    };
  }

  const preferredGame: SteamCsGameVariant = params.game === 'CSGO_LEGACY' ? 'CSGO_LEGACY' : 'CS2';
  const resolved = resolveValidatedCsCfgDir(params.targetDir, preferredGame);
  if (!resolved.ok) {
    return { ok: false, error: resolved.error };
  }

  const cfgDirResolved = path.resolve(resolved.cfgDir);
  const destPath = path.resolve(cfgDirResolved, STAGEX_GSI_FILENAME);

  // Strict path confinement check before writing
  if (!destPath.startsWith(cfgDirResolved + path.sep)) {
    return { ok: false, error: 'Refused to write outside validated cfg directory.' };
  }

  try {
    const alreadyExisted = fs.existsSync(destPath);
    const content = buildFullStageXGsiCfg(safeUri);
    fs.writeFileSync(destPath, content, 'utf8');
    return {
      ok: true,
      game: resolved.game,
      cfgDir: cfgDirResolved,
      filePath: destPath,
      endpointUri: safeUri,
      alreadyExisted,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Failed to write GSI config: ${err.message}`
          : 'Failed to write GSI config file.',
    };
  }
}

export const FIRST_RUN_MARKER_FILENAME = 'first_run_completed.json';

export interface FirstRunStatusResult {
  ok: true;
  isFirstInstallStartup: boolean;
  completed: boolean;
  completedAt: string | null;
}

function resolveFirstRunMarkerPath(dataDir: string): string | null {
  if (!dataDir || !dataDir.trim()) return null;
  const baseDir = path.resolve(dataDir);
  const markerPath = path.resolve(baseDir, FIRST_RUN_MARKER_FILENAME);
  if (!markerPath.startsWith(baseDir + path.sep)) return null;
  return markerPath;
}

/**
 * Persists the installation-level first-run completion marker inside StageX's data directory
 * so the Welcome Setup Wizard only auto-opens on the very first install startup.
 */
export function markFirstRunCompleted(params: {
  dataDir: string;
  reason?: string;
}): { ok: boolean; completed: boolean; completedAt: string } {
  const completedAt = new Date().toISOString();
  const markerPath = resolveFirstRunMarkerPath(params.dataDir);
  if (!markerPath) {
    return { ok: false, completed: false, completedAt };
  }
  try {
    fs.mkdirSync(path.dirname(markerPath), { recursive: true });
    fs.writeFileSync(
      markerPath,
      JSON.stringify(
        {
          completed: true,
          completedAt,
          reason: typeof params.reason === 'string' && params.reason.trim() ? params.reason.trim() : 'wizard_completed',
        },
        null,
        2,
      ),
      'utf8',
    );
    return { ok: true, completed: true, completedAt };
  } catch {
    return { ok: false, completed: false, completedAt };
  }
}

/**
 * Determines whether this StageX instance is on its very first install startup.
 * Existing installations with saved database data are automatically marked completed
 * so returning users are never interrupted by the first-install wizard.
 */
export function getFirstRunStatus(params: {
  dataDir: string;
  hasExistingDbData: boolean;
}): FirstRunStatusResult {
  const markerPath = resolveFirstRunMarkerPath(params.dataDir);
  if (markerPath && fs.existsSync(markerPath)) {
    let completedAt: string | null = null;
    try {
      const parsed = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as { completedAt?: unknown };
      if (typeof parsed.completedAt === 'string') {
        completedAt = parsed.completedAt;
      }
    } catch {
      // ignore malformed marker JSON; existence alone confirms completion
    }
    return {
      ok: true,
      isFirstInstallStartup: false,
      completed: true,
      completedAt,
    };
  }

  if (params.hasExistingDbData) {
    const marked = markFirstRunCompleted({
      dataDir: params.dataDir,
      reason: 'existing_install_detected',
    });
    return {
      ok: true,
      isFirstInstallStartup: false,
      completed: true,
      completedAt: marked.completedAt,
    };
  }

  return {
    ok: true,
    isFirstInstallStartup: true,
    completed: false,
    completedAt: null,
  };
}

