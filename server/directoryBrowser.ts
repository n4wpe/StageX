/**
 * StageX Local Directory Browser & Native OS Folder Picker
 * --------------------------------------------------------
 * Allows broadcasters running StageX locally to browse folders on the host
 * machine or open the native OS folder picker dialog to select their CS2
 * (`game/csgo/cfg`) or CS:GO Legacy (`csgo/cfg`) directory without manually
 * hunting for paths.
 *
 * Security guarantees:
 *  - Directory listing returns folder names/paths ONLY (never reads or exposes file contents)
 *  - Zero shell interpolation: native OS pickers use `execFile` with completely static scripts
 *    and pass validated paths/titles exclusively through environment variables or argv
 *  - Rejects null bytes, control characters, and oversized paths
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { detectLocalCs2CfgDir, detectLocalCsgoCfgDir } from './cs2CommandBridge';

export interface DirectoryEntry {
  name: string;
  path: string;
  isCfgFolder: boolean;
}

export interface DirectoryQuickLink {
  label: string;
  path: string;
  exists: boolean;
  kind: 'cs2' | 'csgo' | 'steam' | 'home';
}

export interface DirectoryBrowseResult {
  ok: boolean;
  platform: NodeJS.Platform;
  currentPath: string;
  parentPath: string | null;
  roots: Array<{ label: string; path: string }>;
  quickLinks: DirectoryQuickLink[];
  directories: DirectoryEntry[];
  nativeDialogSupported: boolean;
  error?: string;
}

export interface NativeDirectoryPickResult {
  ok: boolean;
  cancelled?: boolean;
  unsupported?: boolean;
  path: string | null;
  error?: string;
}

export type DirectoryPickTargetKind = 'cs2' | 'csgo' | 'generic';

const MAX_PATH_LENGTH = 500;
const MAX_DIR_ENTRIES = 300;

const PRIORITY_FOLDER_NAMES = new Set([
  'cfg',
  'csgo',
  'game',
  'counter-strike global offensive',
  'common',
  'steamapps',
  'steam',
  'steamlibrary',
  'program files (x86)',
  'program files',
]);

const ALLOWED_HIDDEN_DIRS = new Set(['.local', '.steam']);

const DIALOG_TITLES: Record<DirectoryPickTargetKind, string> = {
  cs2: 'Select Counter-Strike 2 (CS2) cfg folder (game\\csgo\\cfg)',
  csgo: 'Select CS:GO Legacy cfg folder (csgo\\cfg)',
  generic: 'Select Counter-Strike cfg folder',
};

/**
 * Completely static PowerShell script for Windows native FolderBrowserDialog.
 * Reads title and optional initial directory strictly from environment variables
 * (`STAGEX_PICK_TITLE` and `STAGEX_PICK_INITIAL_DIR`) — never from interpolated input.
 */
const WINDOWS_FOLDER_PICKER_SCRIPT = [
  'Add-Type -AssemblyName System.Windows.Forms',
  '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
  '$dialog.Description = if ($env:STAGEX_PICK_TITLE) { $env:STAGEX_PICK_TITLE } else { "Select folder" }',
  '$dialog.ShowNewFolderButton = $false',
  'if ($env:STAGEX_PICK_INITIAL_DIR -and (Test-Path -LiteralPath $env:STAGEX_PICK_INITIAL_DIR -PathType Container)) { $dialog.SelectedPath = $env:STAGEX_PICK_INITIAL_DIR }',
  '$owner = New-Object System.Windows.Forms.Form',
  '$owner.TopMost = $true',
  '$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen',
  '$owner.ShowInTaskbar = $false',
  '$owner.Opacity = 0',
  '$result = $dialog.ShowDialog($owner)',
  '$owner.Dispose()',
  'if ($result -eq [System.Windows.Forms.DialogResult]::OK -and $dialog.SelectedPath) { [Console]::Out.Write($dialog.SelectedPath) }',
].join('; ');

/**
 * Static AppleScript for macOS native folder selection.
 * Accepts prompt text via argv[0] (`on run argv`) — never interpolated.
 */
const MACOS_FOLDER_PICKER_SCRIPT = [
  'on run argv',
  '  set promptText to item 1 of argv',
  '  set chosenFolder to choose folder with prompt promptText',
  '  return POSIX path of chosenFolder',
  'end run',
].join('\n');

function isSafeRawPath(raw: string): boolean {
  return raw.length <= MAX_PATH_LENGTH && !/[\r\n\0]/.test(raw);
}

function isExistingDir(dirPath: string): boolean {
  if (!dirPath || !isSafeRawPath(dirPath)) return false;
  try {
    const resolved = path.resolve(dirPath);
    return fs.existsSync(resolved) && fs.statSync(resolved).isDirectory();
  } catch {
    return false;
  }
}

export function isNativeDialogSupported(platform: NodeJS.Platform = process.platform): boolean {
  if (platform === 'win32' || platform === 'darwin') return true;
  if (platform === 'linux') {
    return Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  }
  return false;
}

export function getSystemRoots(platform: NodeJS.Platform = process.platform): Array<{ label: string; path: string }> {
  if (platform === 'win32') {
    const roots: Array<{ label: string; path: string }> = [];
    for (let code = 67; code <= 90; code++) {
      // C:\ through Z:\
      const letter = String.fromCharCode(code);
      const drivePath = `${letter}:\\`;
      try {
        if (fs.existsSync(drivePath)) {
          roots.push({ label: `${letter}:`, path: drivePath });
        }
      } catch {
        // Skip inaccessible drives
      }
    }
    return roots.length > 0 ? roots : [{ label: 'C:', path: 'C:\\' }];
  }

  const home = os.homedir();
  const roots: Array<{ label: string; path: string }> = [{ label: '/', path: '/' }];
  if (home && home !== '/') {
    roots.push({ label: 'Home', path: home });
  }
  return roots;
}

export function getDirectoryQuickLinks(
  platform: NodeJS.Platform = process.platform,
): DirectoryQuickLink[] {
  const links: DirectoryQuickLink[] = [];
  const seen = new Set<string>();

  const pushLink = (label: string, targetPath: string, kind: DirectoryQuickLink['kind']) => {
    if (!targetPath) return;
    const resolved = path.resolve(targetPath);
    const key = resolved.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    links.push({
      label,
      path: resolved,
      exists: isExistingDir(resolved),
      kind,
    });
  };

  const detectedCs2 = detectLocalCs2CfgDir();
  if (detectedCs2) {
    pushLink('CS2 cfg (Detected)', detectedCs2, 'cs2');
  }

  const detectedCsgo = detectLocalCsgoCfgDir();
  if (detectedCsgo) {
    pushLink('CS:GO Legacy cfg (Detected)', detectedCsgo, 'csgo');
  }

  const home = os.homedir();

  if (platform === 'win32') {
    const steamCandidates = [
      'C:\\Program Files (x86)\\Steam\\steamapps\\common',
      'C:\\Program Files\\Steam\\steamapps\\common',
      'D:\\SteamLibrary\\steamapps\\common',
      'E:\\SteamLibrary\\steamapps\\common',
    ];
    for (const candidate of steamCandidates) {
      if (isExistingDir(candidate)) {
        const drive = candidate.slice(0, 2);
        pushLink(`Steam (${drive})`, candidate, 'steam');
      }
    }
  } else if (platform === 'darwin') {
    const macSteam = path.join(home, 'Library', 'Application Support', 'Steam', 'steamapps', 'common');
    if (isExistingDir(macSteam)) {
      pushLink('Steam Common', macSteam, 'steam');
    }
  } else if (platform === 'linux') {
    const linuxSteamPaths = [
      path.join(home, '.local', 'share', 'Steam', 'steamapps', 'common'),
      path.join(home, '.steam', 'steam', 'steamapps', 'common'),
    ];
    for (const candidate of linuxSteamPaths) {
      if (isExistingDir(candidate)) {
        pushLink('Steam Common', candidate, 'steam');
      }
    }
  }

  if (home && isExistingDir(home)) {
    pushLink('Home', home, 'home');
  }

  return links;
}

function resolveNearestExistingDirectory(rawPath: string): string | null {
  if (!rawPath || !isSafeRawPath(rawPath)) return null;
  let candidate = path.resolve(rawPath);
  for (let depth = 0; depth < 24; depth++) {
    if (isExistingDir(candidate)) {
      return candidate;
    }
    const parent = path.dirname(candidate);
    if (parent === candidate) break;
    candidate = parent;
  }
  return null;
}

export function listDirectoriesAtPath(
  requestedDir?: string,
  platform: NodeJS.Platform = process.platform,
): DirectoryBrowseResult {
  const roots = getSystemRoots(platform);
  const quickLinks = getDirectoryQuickLinks(platform);
  const nativeDialogSupported = isNativeDialogSupported(platform);

  const trimmed = typeof requestedDir === 'string' ? requestedDir.trim() : '';
  if (trimmed && !isSafeRawPath(trimmed)) {
    return {
      ok: false,
      platform,
      currentPath: '',
      parentPath: null,
      roots,
      quickLinks,
      directories: [],
      nativeDialogSupported,
      error: 'Directory path contains invalid characters or exceeds maximum length.',
    };
  }

  let targetDir: string | null = null;
  if (trimmed) {
    targetDir = resolveNearestExistingDirectory(trimmed);
  }
  if (!targetDir) {
    const firstExistingQuick = quickLinks.find((item) => item.exists);
    if (firstExistingQuick) {
      targetDir = firstExistingQuick.path;
    } else if (isExistingDir(os.homedir())) {
      targetDir = path.resolve(os.homedir());
    } else {
      targetDir = path.resolve(process.cwd());
    }
  }

  const parentCandidate = path.dirname(targetDir);
  const parentPath = parentCandidate !== targetDir ? parentCandidate : null;

  try {
    const dirents = fs.readdirSync(targetDir, { withFileTypes: true });
    const directories: DirectoryEntry[] = [];

    for (const dirent of dirents) {
      // Only return subdirectories; never expose files or read file contents
      if (!dirent.isDirectory()) continue;
      const name = dirent.name;
      if (name.startsWith('.') && !ALLOWED_HIDDEN_DIRS.has(name.toLowerCase())) {
        continue;
      }
      const fullPath = path.join(targetDir, name);
      directories.push({
        name,
        path: fullPath,
        isCfgFolder: name.toLowerCase() === 'cfg',
      });
    }

    directories.sort((a, b) => {
      const aPri = PRIORITY_FOLDER_NAMES.has(a.name.toLowerCase()) ? 0 : 1;
      const bPri = PRIORITY_FOLDER_NAMES.has(b.name.toLowerCase()) ? 0 : 1;
      if (aPri !== bPri) return aPri - bPri;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    return {
      ok: true,
      platform,
      currentPath: targetDir,
      parentPath,
      roots,
      quickLinks,
      directories: directories.slice(0, MAX_DIR_ENTRIES),
      nativeDialogSupported,
    };
  } catch (err) {
    return {
      ok: false,
      platform,
      currentPath: targetDir,
      parentPath,
      roots,
      quickLinks,
      directories: [],
      nativeDialogSupported,
      error: err instanceof Error ? `Cannot read folder: ${err.message}` : 'Cannot read folder.',
    };
  }
}

export function normalizePickTargetKind(raw: unknown): DirectoryPickTargetKind {
  if (raw === 'cs2' || raw === 'csgo') return raw;
  return 'generic';
}

export function openNativeDirectoryPicker(options?: {
  targetKind?: DirectoryPickTargetKind;
  initialDir?: string;
  platform?: NodeJS.Platform;
}): Promise<NativeDirectoryPickResult> {
  const platform = options?.platform ?? process.platform;
  const targetKind = normalizePickTargetKind(options?.targetKind);
  const title = DIALOG_TITLES[targetKind];
  const safeInitialDir =
    typeof options?.initialDir === 'string' && options.initialDir.trim()
      ? resolveNearestExistingDirectory(options.initialDir.trim()) || ''
      : '';

  return new Promise((resolve) => {
    if (platform === 'win32') {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-STA',
          '-WindowStyle',
          'Hidden',
          '-Command',
          WINDOWS_FOLDER_PICKER_SCRIPT,
        ],
        {
          timeout: 120000,
          windowsHide: true,
          env: {
            ...process.env,
            STAGEX_PICK_TITLE: title,
            STAGEX_PICK_INITIAL_DIR: safeInitialDir,
          },
        },
        (err, stdout) => {
          if (err) {
            resolve({
              ok: false,
              path: null,
              error: 'Unable to open Windows folder picker. Use the built-in folder browser instead.',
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
      return;
    }

    if (platform === 'darwin') {
      execFile(
        'osascript',
        ['-e', MACOS_FOLDER_PICKER_SCRIPT, title],
        { timeout: 120000 },
        (err, stdout) => {
          if (err) {
            const msg = String(err.message || '');
            if (msg.includes('-128') || msg.toLowerCase().includes('cancel')) {
              resolve({ ok: true, cancelled: true, path: null });
              return;
            }
            resolve({
              ok: false,
              path: null,
              error: 'Unable to open macOS folder picker. Use the built-in folder browser instead.',
            });
            return;
          }
          const picked = (stdout || '').trim().replace(/\/+$/, '');
          if (!picked) {
            resolve({ ok: true, cancelled: true, path: null });
            return;
          }
          resolve({ ok: true, cancelled: false, path: path.resolve(picked) });
        },
      );
      return;
    }

    if (platform === 'linux') {
      if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
        resolve({
          ok: false,
          unsupported: true,
          path: null,
          error:
            'Native OS folder dialog is unavailable in headless Linux environments. Use the built-in folder browser below.',
        });
        return;
      }
      const args = ['--file-selection', '--directory', `--title=${title}`];
      if (safeInitialDir) {
        args.push(`--filename=${safeInitialDir}${path.sep}`);
      }
      execFile('zenity', args, { timeout: 120000 }, (err, stdout) => {
        if (err) {
          const code = (err as { code?: number | string | null }).code;
          if (code === 1 || code === '1') {
            resolve({ ok: true, cancelled: true, path: null });
            return;
          }
          resolve({
            ok: false,
            unsupported: true,
            path: null,
            error: 'Native Linux folder dialog (zenity) is not available. Use the built-in folder browser below.',
          });
          return;
        }
        const picked = (stdout || '').trim();
        if (!picked) {
          resolve({ ok: true, cancelled: true, path: null });
          return;
        }
        resolve({ ok: true, cancelled: false, path: path.resolve(picked) });
      });
      return;
    }

    resolve({
      ok: false,
      unsupported: true,
      path: null,
      error: `Native folder picker is unsupported on ${platform}.`,
    });
  });
}

const WINDOWS_DEMO_PICKER_SCRIPT = [
  'Add-Type -AssemblyName System.Windows.Forms',
  '$dialog = New-Object System.Windows.Forms.OpenFileDialog',
  '$dialog.Title = "Select CS2 or CS:GO (.dem) Demo File"',
  '$dialog.Filter = "Counter-Strike Demo Files (*.dem)|*.dem|All Files (*.*)|*.*"',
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

const MACOS_DEMO_PICKER_SCRIPT = [
  'on run argv',
  '  set promptText to item 1 of argv',
  '  set chosenFile to choose file with prompt promptText of type {"dem", "public.data"}',
  '  return POSIX path of chosenFile',
  'end run',
].join('\n');

export function openNativeDemoFilePicker(options?: {
  initialDir?: string;
  platform?: NodeJS.Platform;
}): Promise<NativeDirectoryPickResult> {
  const platform = options?.platform ?? process.platform;
  const safeInitialDir =
    typeof options?.initialDir === 'string' && options.initialDir.trim()
      ? resolveNearestExistingDirectory(options.initialDir.trim()) || ''
      : detectLocalCs2CfgDir()
      ? path.resolve(detectLocalCs2CfgDir()!, '..')
      : detectLocalCsgoCfgDir()
      ? path.resolve(detectLocalCsgoCfgDir()!, '..')
      : '';

  return new Promise((resolve) => {
    if (platform === 'win32') {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-STA',
          '-WindowStyle',
          'Hidden',
          '-Command',
          WINDOWS_DEMO_PICKER_SCRIPT,
        ],
        {
          timeout: 120000,
          windowsHide: true,
          env: {
            ...process.env,
            STAGEX_PICK_INITIAL_DIR: safeInitialDir,
          },
        },
        (err, stdout) => {
          if (err) {
            resolve({
              ok: false,
              path: null,
              error: 'Unable to open Windows file picker. Paste the .dem path or choose a file upload.',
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
      return;
    }

    if (platform === 'darwin') {
      execFile(
        'osascript',
        ['-e', MACOS_DEMO_PICKER_SCRIPT, 'Select CS2 or CS:GO (.dem) Demo File'],
        { timeout: 120000 },
        (err, stdout) => {
          if (err) {
            const msg = String(err.message || '');
            if (msg.includes('-128') || msg.toLowerCase().includes('cancel')) {
              resolve({ ok: true, cancelled: true, path: null });
              return;
            }
            resolve({
              ok: false,
              path: null,
              error: 'Unable to open macOS file picker.',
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
      return;
    }

    if (platform === 'linux') {
      if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
        resolve({
          ok: false,
          unsupported: true,
          path: null,
          error: 'Native OS file dialog is unavailable in headless Linux. Upload a .dem file or enter a path.',
        });
        return;
      }
      const args = [
        '--file-selection',
        '--title=Select CS2 or CS:GO (.dem) Demo File',
        '--file-filter=Counter-Strike Demo Files (*.dem) | *.dem',
      ];
      if (safeInitialDir) {
        args.push(`--filename=${safeInitialDir}${path.sep}`);
      }
      execFile('zenity', args, { timeout: 120000 }, (err, stdout) => {
        if (err) {
          const code = (err as { code?: number | string | null }).code;
          if (code === 1 || code === '1') {
            resolve({ ok: true, cancelled: true, path: null });
            return;
          }
          resolve({
            ok: false,
            unsupported: true,
            path: null,
            error: 'Native Linux file dialog (zenity) is unavailable.',
          });
          return;
        }
        const picked = (stdout || '').trim();
        if (!picked) {
          resolve({ ok: true, cancelled: true, path: null });
          return;
        }
        resolve({ ok: true, cancelled: false, path: path.resolve(picked) });
      });
      return;
    }

    resolve({
      ok: false,
      unsupported: true,
      path: null,
      error: `Native file picker is unsupported on ${platform}.`,
    });
  });
}


