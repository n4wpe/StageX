/**
 * Client-side local computer folder & executable inspector.
 *
 * Uses the browser File System Access API (`window.showDirectoryPicker`) so casters
 * running StageX from a cloud-hosted URL can browse folders directly on their own
 * Windows/macOS computer, verify HLAE / CS2 / CS:GO files locally, navigate
 * subfolders, and even write `gamestate_integration_stagex.cfg` straight into
 * their PC's `cfg` directory.
 *
 * Automatically falls back to `<input type="file" webkitdirectory />` when
 * `showDirectoryPicker` is unavailable or blocked inside an iframe.
 */

export type LocalFolderPickKind = 'hlae' | 'cs2' | 'csgo' | 'generic';

export interface LocalFolderSubentry {
  name: string;
  handle?: FileSystemDirectoryHandle;
  isCfgFolder?: boolean;
  isTargetHint?: boolean;
}

export interface LocalFolderVerification {
  hlaeExeFound: boolean;
  hookSource2Found: boolean;
  hookSource1Found: boolean;
  cs2ExeFound: boolean;
  csgoExeFound: boolean;
  cfgDirFound: boolean;
  /** Relative path from the picked root folder to the discovered executable or cfg dir */
  detectedRelativeExePath: string | null;
  detectedRelativeCfgPath: string | null;
  /** Writable handle to the discovered `cfg` directory when File System Access API was used */
  cfgDirHandle?: FileSystemDirectoryHandle;
}

export interface LocalFolderPickResult {
  ok: boolean;
  cancelled?: boolean;
  error?: string;
  mode: 'fs-access' | 'webkitdirectory' | 'none';
  folderName: string;
  /** Current browsed relative segments from the picked root folder */
  relativeSegments: string[];
  /** Suggested full Windows/OS path reconstructed for launch commands */
  suggestedPath: string;
  /** Direct child folders of the currently viewed directory */
  subfolders: LocalFolderSubentry[];
  /** Live File System Access handle for the picked root folder (when available) */
  rootHandle?: FileSystemDirectoryHandle;
  /** Live File System Access handle for the currently viewed folder */
  currentHandle?: FileSystemDirectoryHandle;
  /** Verification results for HLAE / CS2 / CS:GO files inside the folder */
  verification: LocalFolderVerification;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FileSystemDirectoryHandle>;
}

const KNOWN_WINDOWS_DRIVES = ['C:', 'D:', 'E:', 'F:', 'G:'] as const;
export { KNOWN_WINDOWS_DRIVES };

export function isRemoteCloudHost(hostname?: string): boolean {
  const host = (
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  )
    .trim()
    .toLowerCase();
  if (!host) return false;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local')
  ) {
    return false;
  }
  return true;
}

export function isLinuxContainerPath(rawPath: string | null | undefined): boolean {
  const trimmed = (rawPath || '').trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('/workspace') ||
    trimmed.startsWith('/app/') ||
    trimmed === '/app' ||
    trimmed.startsWith('/tmp/') ||
    trimmed.startsWith('/home/runner')
  );
}

export function extractWindowsDrivePrefix(rawPath: string | null | undefined): string {
  const match = /^([A-Za-z]:)[\\/]/.exec((rawPath || '').trim());
  return match ? `${match[1].toUpperCase()}` : 'C:';
}

export function replaceWindowsDrivePrefix(rawPath: string, nextDrive: string): string {
  const cleanDrive = nextDrive.replace(/[\\/]+$/, '').toUpperCase();
  const normalizedDrive = cleanDrive.endsWith(':') ? cleanDrive : `${cleanDrive}:`;
  const trimmed = rawPath.trim();
  if (!trimmed) return `${normalizedDrive}\\`;
  if (/^[A-Za-z]:/.test(trimmed)) {
    return `${normalizedDrive}${trimmed.slice(2)}`;
  }
  const stripped = trimmed.replace(/^[/\\]+/, '').replace(/\//g, '\\');
  return `${normalizedDrive}\\${stripped}`;
}

function normalizeWinJoin(...parts: Array<string | null | undefined>): string {
  const cleaned: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    const segments = part
      .replace(/\//g, '\\')
      .split('\\')
      .map((s) => s.trim())
      .filter(Boolean);
    cleaned.push(...segments);
  }
  if (cleaned.length === 0) return '';
  if (/^[A-Za-z]:$/.test(cleaned[0])) {
    return `${cleaned[0]}\\${cleaned.slice(1).join('\\')}`;
  }
  return cleaned.join('\\');
}

/**
 * Reconstructs a clean Windows path from the browser's picked folder name + detected
 * relative executable/cfg path, reusing any matching parent prefix from `existingPath`.
 */
export function inferWindowsPathFromPickedFolder(params: {
  kind: LocalFolderPickKind;
  rootFolderName: string;
  relativeSegments?: string[];
  verification?: Partial<LocalFolderVerification>;
  existingPath?: string;
  driveLetter?: string;
}): string {
  const {
    kind,
    rootFolderName,
    relativeSegments = [],
    verification,
    existingPath = '',
    driveLetter,
  } = params;

  const cleanRoot = rootFolderName.trim().replace(/^[/\\]+|[/\\]+$/g, '');
  const cleanExisting = existingPath.trim();
  const existingIsWindows = /^[A-Za-z]:[\\/]/.test(cleanExisting);
  const drive = driveLetter
    ? driveLetter.replace(/[\\/]+$/, '').toUpperCase()
    : existingIsWindows
    ? extractWindowsDrivePrefix(cleanExisting)
    : 'C:';

  // If the user already has a Windows path containing the picked folder name, preserve its parent prefix!
  let baseFolderPath = '';
  if (existingIsWindows && cleanRoot) {
    const existingSegments = cleanExisting.replace(/\//g, '\\').split('\\').filter(Boolean);
    const matchIdx = existingSegments.findIndex(
      (seg) => seg.toLowerCase() === cleanRoot.toLowerCase(),
    );
    if (matchIdx >= 0) {
      baseFolderPath = normalizeWinJoin(...existingSegments.slice(0, matchIdx + 1));
    }
  }

  const rootLower = cleanRoot.toLowerCase();
  if (!baseFolderPath) {
    if (kind === 'hlae') {
      if (rootLower === 'hlae') {
        baseFolderPath = `${drive}\\Program Files (x86)\\HLAE`;
      } else {
        baseFolderPath = normalizeWinJoin(drive, cleanRoot);
      }
    } else if (kind === 'cs2' || kind === 'csgo') {
      if (rootLower === 'counter-strike global offensive') {
        baseFolderPath = `${drive}\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive`;
      } else if (rootLower === 'game' && kind === 'cs2') {
        baseFolderPath = `${drive}\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game`;
      } else if (rootLower === 'win64' && kind === 'cs2') {
        baseFolderPath = `${drive}\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64`;
      } else if (rootLower === 'cfg') {
        baseFolderPath =
          kind === 'cs2'
            ? `${drive}\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg`
            : `${drive}\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\csgo\\cfg`;
      } else {
        baseFolderPath = normalizeWinJoin(drive, cleanRoot);
      }
    } else {
      baseFolderPath = normalizeWinJoin(drive, cleanRoot);
    }
  }

  const currentFolderPath = normalizeWinJoin(baseFolderPath, ...relativeSegments);

  if (kind === 'hlae') {
    if (verification?.detectedRelativeExePath) {
      const exeDir = verification.detectedRelativeExePath
        .replace(/\\/g, '/')
        .replace(/\/[^/]+$/, '');
      if (exeDir && exeDir !== verification.detectedRelativeExePath) {
        return normalizeWinJoin(currentFolderPath, exeDir);
      }
    }
    return currentFolderPath;
  }

  if (kind === 'cs2') {
    if (verification?.detectedRelativeExePath) {
      return normalizeWinJoin(currentFolderPath, verification.detectedRelativeExePath);
    }
    if (currentFolderPath.toLowerCase().endsWith('\\cs2.exe')) {
      return currentFolderPath;
    }
    if (currentFolderPath.toLowerCase().endsWith('\\win64')) {
      return normalizeWinJoin(currentFolderPath, 'cs2.exe');
    }
    if (currentFolderPath.toLowerCase().endsWith('\\game')) {
      return normalizeWinJoin(currentFolderPath, 'bin', 'win64', 'cs2.exe');
    }
    if (currentFolderPath.toLowerCase().endsWith('\\counter-strike global offensive')) {
      return normalizeWinJoin(currentFolderPath, 'game', 'bin', 'win64', 'cs2.exe');
    }
    return normalizeWinJoin(currentFolderPath, 'cs2.exe');
  }

  if (kind === 'csgo') {
    if (verification?.detectedRelativeExePath) {
      return normalizeWinJoin(currentFolderPath, verification.detectedRelativeExePath);
    }
    if (currentFolderPath.toLowerCase().endsWith('\\csgo.exe')) {
      return currentFolderPath;
    }
    return normalizeWinJoin(currentFolderPath, 'csgo.exe');
  }

  return currentFolderPath;
}

/**
 * Pure inspector over a list of relative file paths (used both by `<input webkitdirectory>`
 * fallback and unit tests).
 */
export function inspectRelativeFilePaths(
  relativePaths: string[],
  kind: LocalFolderPickKind,
): LocalFolderVerification {
  const normalized = relativePaths.map((p) => p.replace(/\\/g, '/').replace(/^\/+/, ''));
  let hlaeExeFound = false;
  let hookSource2Found = false;
  let hookSource1Found = false;
  let cs2ExeFound = false;
  let csgoExeFound = false;
  let cfgDirFound = false;
  let detectedRelativeExePath: string | null = null;
  let detectedRelativeCfgPath: string | null = null;

  for (const rel of normalized) {
    const lower = rel.toLowerCase();
    const base = lower.split('/').pop() || '';
    if (base === 'hlae.exe') {
      hlaeExeFound = true;
      if (kind === 'hlae' && !detectedRelativeExePath) detectedRelativeExePath = rel;
    }
    if (base === 'afxhooksource2.dll') {
      hookSource2Found = true;
    }
    if (base === 'afxhooksource.dll') {
      hookSource1Found = true;
    }
    if (base === 'cs2.exe') {
      cs2ExeFound = true;
      if (kind === 'cs2' && !detectedRelativeExePath) detectedRelativeExePath = rel;
    }
    if (base === 'csgo.exe') {
      csgoExeFound = true;
      if (kind === 'csgo' && !detectedRelativeExePath) detectedRelativeExePath = rel;
    }
    if (lower.includes('/game/csgo/cfg/') || lower.startsWith('game/csgo/cfg/')) {
      cfgDirFound = true;
      if (kind === 'cs2' && !detectedRelativeCfgPath) detectedRelativeCfgPath = 'game/csgo/cfg';
    } else if (lower.includes('/csgo/cfg/') || lower.startsWith('csgo/cfg/')) {
      cfgDirFound = true;
      if (!detectedRelativeCfgPath) detectedRelativeCfgPath = 'csgo/cfg';
    } else if (lower.startsWith('cfg/')) {
      cfgDirFound = true;
      if (!detectedRelativeCfgPath) detectedRelativeCfgPath = 'cfg';
    }
  }

  return {
    hlaeExeFound,
    hookSource2Found,
    hookSource1Found,
    cs2ExeFound,
    csgoExeFound,
    cfgDirFound,
    detectedRelativeExePath,
    detectedRelativeCfgPath,
  };
}

async function tryGetSubdirectory(
  dir: FileSystemDirectoryHandle,
  segments: string[],
): Promise<FileSystemDirectoryHandle | null> {
  let cursor = dir;
  for (const seg of segments) {
    try {
      cursor = await cursor.getDirectoryHandle(seg);
    } catch {
      return null;
    }
  }
  return cursor;
}

async function hasFileInDir(dir: FileSystemDirectoryHandle, filename: string): Promise<boolean> {
  try {
    await dir.getFileHandle(filename);
    return true;
  } catch {
    // Try case-insensitive scan of immediate entries for cross-OS safety
    try {
      const targetLower = filename.toLowerCase();
      for await (const [entryName, handle] of (
        dir as unknown as {
          entries: () => AsyncIterableIterator<[string, FileSystemHandle]>;
        }
      ).entries()) {
        if (handle.kind === 'file' && entryName.toLowerCase() === targetLower) {
          return true;
        }
      }
    } catch {
      // ignore
    }
    return false;
  }
}

/**
 * Inspects a live `FileSystemDirectoryHandle` quickly without reading file contents.
 */
export async function inspectDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  kind: LocalFolderPickKind,
): Promise<{
  subfolders: LocalFolderSubentry[];
  verification: LocalFolderVerification;
}> {
  const subfolders: LocalFolderSubentry[] = [];
  const immediateFiles = new Set<string>();

  try {
    for await (const [entryName, handle] of (
      dirHandle as unknown as {
        entries: () => AsyncIterableIterator<[string, FileSystemHandle]>;
      }
    ).entries()) {
      const lower = entryName.toLowerCase();
      if (handle.kind === 'directory') {
        subfolders.push({
          name: entryName,
          handle: handle as FileSystemDirectoryHandle,
          isCfgFolder: lower === 'cfg',
          isTargetHint:
            lower === 'game' ||
            lower === 'bin' ||
            lower === 'win64' ||
            lower === 'csgo' ||
            lower === 'cfg' ||
            lower === 'x64' ||
            lower === 'hlae',
        });
      } else if (handle.kind === 'file') {
        immediateFiles.add(lower);
      }
    }
  } catch {
    // Ignore permission errors on protected entries
  }

  subfolders.sort((a, b) => {
    if (a.isTargetHint !== b.isTargetHint) return a.isTargetHint ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  let hlaeExeFound = immediateFiles.has('hlae.exe');
  let hookSource2Found = immediateFiles.has('afxhooksource2.dll');
  let hookSource1Found = immediateFiles.has('afxhooksource.dll');
  let cs2ExeFound = immediateFiles.has('cs2.exe');
  let csgoExeFound = immediateFiles.has('csgo.exe');
  let cfgDirFound = dirHandle.name.toLowerCase() === 'cfg';
  let detectedRelativeExePath: string | null = null;
  let detectedRelativeCfgPath: string | null = cfgDirFound ? '' : null;
  let cfgDirHandle: FileSystemDirectoryHandle | undefined = cfgDirFound ? dirHandle : undefined;

  if (hlaeExeFound && kind === 'hlae') detectedRelativeExePath = 'HLAE.exe';
  if (cs2ExeFound && kind === 'cs2') detectedRelativeExePath = 'cs2.exe';
  if (csgoExeFound && kind === 'csgo') detectedRelativeExePath = 'csgo.exe';

  // Check standard HLAE x64 subdirectory
  const x64Dir = await tryGetSubdirectory(dirHandle, ['x64']);
  if (x64Dir) {
    if (!hookSource2Found && (await hasFileInDir(x64Dir, 'AfxHookSource2.dll'))) {
      hookSource2Found = true;
    }
    if (!hookSource1Found && (await hasFileInDir(x64Dir, 'AfxHookSource.dll'))) {
      hookSource1Found = true;
    }
  }

  // Check standard CS2 subpaths from CS root or `game/`
  if (!cs2ExeFound) {
    const cs2FromRoot = await tryGetSubdirectory(dirHandle, ['game', 'bin', 'win64']);
    if (cs2FromRoot && (await hasFileInDir(cs2FromRoot, 'cs2.exe'))) {
      cs2ExeFound = true;
      if (kind === 'cs2') detectedRelativeExePath = 'game/bin/win64/cs2.exe';
    } else {
      const cs2FromGame = await tryGetSubdirectory(dirHandle, ['bin', 'win64']);
      if (cs2FromGame && (await hasFileInDir(cs2FromGame, 'cs2.exe'))) {
        cs2ExeFound = true;
        if (kind === 'cs2') detectedRelativeExePath = 'bin/win64/cs2.exe';
      }
    }
  }

  // Locate writable cfg folder handle for direct GSI install!
  if (!cfgDirHandle) {
    const cfgCandidates: Array<{ segments: string[]; rel: string }> =
      kind === 'csgo'
        ? [
            { segments: ['csgo', 'cfg'], rel: 'csgo/cfg' },
            { segments: ['cfg'], rel: 'cfg' },
          ]
        : [
            { segments: ['game', 'csgo', 'cfg'], rel: 'game/csgo/cfg' },
            { segments: ['csgo', 'cfg'], rel: 'csgo/cfg' },
            { segments: ['cfg'], rel: 'cfg' },
          ];
    for (const candidate of cfgCandidates) {
      const found = await tryGetSubdirectory(dirHandle, candidate.segments);
      if (found) {
        cfgDirFound = true;
        cfgDirHandle = found;
        detectedRelativeCfgPath = candidate.rel;
        break;
      }
    }
  }

  return {
    subfolders,
    verification: {
      hlaeExeFound,
      hookSource2Found,
      hookSource1Found,
      cs2ExeFound,
      csgoExeFound,
      cfgDirFound,
      detectedRelativeExePath,
      detectedRelativeCfgPath,
      cfgDirHandle,
    },
  };
}

function pickFolderViaWebkitDirectoryInput(
  kind: LocalFolderPickKind,
  existingPath?: string,
): Promise<LocalFolderPickResult> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({
        ok: false,
        mode: 'none',
        error: 'Local folder browsing is only available in a web browser.',
        folderName: '',
        relativeSegments: [],
        suggestedPath: existingPath || '',
        subfolders: [],
        verification: inspectRelativeFilePaths([], kind),
      });
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);

    let settled = false;
    const finish = (result: LocalFolderPickResult) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onWindowFocus);
      input.remove();
      resolve(result);
    };

    const onWindowFocus = () => {
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish({
            ok: false,
            cancelled: true,
            mode: 'webkitdirectory',
            folderName: '',
            relativeSegments: [],
            suggestedPath: existingPath || '',
            subfolders: [],
            verification: inspectRelativeFilePaths([], kind),
          });
        }
      }, 450);
    };

    input.addEventListener('cancel', () => {
      finish({
        ok: false,
        cancelled: true,
        mode: 'webkitdirectory',
        folderName: '',
        relativeSegments: [],
        suggestedPath: existingPath || '',
        subfolders: [],
        verification: inspectRelativeFilePaths([], kind),
      });
    });

    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) {
        finish({
          ok: false,
          cancelled: true,
          mode: 'webkitdirectory',
          folderName: '',
          relativeSegments: [],
          suggestedPath: existingPath || '',
          subfolders: [],
          verification: inspectRelativeFilePaths([], kind),
        });
        return;
      }

      const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const folderName = firstRel.split('/')[0] || files[0].name;
      const strippedPaths: string[] = [];
      const childDirNames = new Set<string>();

      for (const file of files) {
        const fullRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const parts = fullRel.split('/').filter(Boolean);
        const inside = parts.length > 1 ? parts.slice(1) : parts;
        if (inside.length > 1) {
          childDirNames.add(inside[0]);
        }
        strippedPaths.push(inside.join('/'));
      }

      const verification = inspectRelativeFilePaths(strippedPaths, kind);
      const subfolders: LocalFolderSubentry[] = Array.from(childDirNames)
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({
          name,
          isCfgFolder: name.toLowerCase() === 'cfg',
        }));

      const suggestedPath = inferWindowsPathFromPickedFolder({
        kind,
        rootFolderName: folderName,
        verification,
        existingPath,
      });

      finish({
        ok: true,
        mode: 'webkitdirectory',
        folderName,
        relativeSegments: [],
        suggestedPath,
        subfolders,
        verification,
      });
    });

    window.addEventListener('focus', onWindowFocus);
    input.click();
  });
}

/**
 * Opens the user's real computer folder picker (Windows File Explorer / macOS Finder).
 */
export async function pickLocalComputerFolder(
  kind: LocalFolderPickKind,
  existingPath?: string,
): Promise<LocalFolderPickResult> {
  if (typeof window === 'undefined') {
    return {
      ok: false,
      mode: 'none',
      error: 'Local folder browsing requires a browser environment.',
      folderName: '',
      relativeSegments: [],
      suggestedPath: existingPath || '',
      subfolders: [],
      verification: inspectRelativeFilePaths([], kind),
    };
  }

  const win = window as DirectoryPickerWindow;
  if (typeof win.showDirectoryPicker === 'function') {
    try {
      const handle = await win.showDirectoryPicker({
        id: `stagex-${kind}`,
        mode: kind === 'cs2' || kind === 'csgo' || kind === 'generic' ? 'readwrite' : 'read',
      });
      const { subfolders, verification } = await inspectDirectoryHandle(handle, kind);
      const suggestedPath = inferWindowsPathFromPickedFolder({
        kind,
        rootFolderName: handle.name,
        relativeSegments: [],
        verification,
        existingPath,
      });
      return {
        ok: true,
        mode: 'fs-access',
        folderName: handle.name,
        relativeSegments: [],
        suggestedPath,
        subfolders,
        rootHandle: handle,
        currentHandle: handle,
        verification,
      };
    } catch (err) {
      const domErr = err as { name?: string; message?: string };
      if (domErr?.name === 'AbortError') {
        return {
          ok: false,
          cancelled: true,
          mode: 'fs-access',
          folderName: '',
          relativeSegments: [],
          suggestedPath: existingPath || '',
          subfolders: [],
          verification: inspectRelativeFilePaths([], kind),
        };
      }
      // SecurityError (e.g. cross-origin iframe) or unsupported readwrite -> gracefully fall back
      return pickFolderViaWebkitDirectoryInput(kind, existingPath);
    }
  }

  return pickFolderViaWebkitDirectoryInput(kind, existingPath);
}

/**
 * Writes `gamestate_integration_stagex.cfg` directly onto the user's PC when a writable
 * File System Access API `cfg` folder handle is available.
 */
export async function writeGsiConfigToLocalFolder(
  cfgDirHandle: FileSystemDirectoryHandle,
  cfgContent: string,
  filename = 'gamestate_integration_stagex.cfg',
): Promise<{ ok: boolean; error?: string }> {
  try {
    const fileHandle = await cfgDirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(cfgContent);
    await writable.close();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Browser denied writing to this folder.',
    };
  }
}
