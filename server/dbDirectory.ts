import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveWritableDirectory } from './writableDir';

export const DEFAULT_DB_FOLDER_NAME = 'db';

export const LEGACY_DB_FILENAMES = [
  'stagex.db',
  'stagex-state.json',
  'match_history.json',
  'veto-rooms.json',
  'cs2-command-bridge.json',
  'hlae-config.json',
  'killfeed-config.json',
  'director_timeline.json',
  'demo_report.json',
  'stagex-preferences.json',
] as const;

export const LEGACY_DB_SUBDIRECTORIES = ['demo-uploads'] as const;

/**
 * Safely joins segments under `rootDir` and ensures the resolved path remains
 * strictly inside `rootDir` (or equal to `rootDir` when no segments are given).
 */
export function resolvePathInsideRoot(
  rootDir: string,
  ...segments: string[]
): string | null {
  const resolvedRoot = path.resolve(rootDir);
  if (segments.length === 0) return resolvedRoot;
  for (const seg of segments) {
    if (typeof seg !== 'string' || !seg || seg.includes('\0')) return null;
  }
  const candidate = path.resolve(resolvedRoot, ...segments);
  if (
    candidate !== resolvedRoot &&
    !candidate.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    return null;
  }
  return candidate;
}

/**
 * Resolves the authoritative StageX `db/` directory.
 * Defaults to `<appRoot>/db` unless overridden by `STAGEX_DB_DIR` or a non-legacy
 * external `DATA_DIR` mount (e.g. Docker/Railway `/data`).
 */
export function resolveDbDirectory(
  appRoot = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
): { dir: string; usedFallback: boolean; failedPreferred?: string } {
  const resolvedAppRoot = path.resolve(appRoot || process.cwd());
  const defaultDbDir = path.resolve(resolvedAppRoot, DEFAULT_DB_FOLDER_NAME);
  const envDbDir = (env.STAGEX_DB_DIR || '').trim();
  const envDataDir = (env.DATA_DIR || '').trim();

  const preferredCandidates: string[] = [];

  if (envDbDir) {
    preferredCandidates.push(path.resolve(resolvedAppRoot, envDbDir));
  } else if (envDataDir) {
    const resolvedEnvData = path.resolve(resolvedAppRoot, envDataDir);
    const legacyDataDir = path.resolve(resolvedAppRoot, 'data');
    if (
      envDataDir !== '.' &&
      envDataDir !== './' &&
      resolvedEnvData !== resolvedAppRoot &&
      resolvedEnvData !== legacyDataDir
    ) {
      preferredCandidates.push(resolvedEnvData);
    }
  }

  preferredCandidates.push(
    defaultDbDir,
    path.resolve(process.cwd(), DEFAULT_DB_FOLDER_NAME),
  );

  const result = resolveWritableDirectory(preferredCandidates, 'stagex-db');
  return result;
}

function copyFileIfMissingOrEmpty(srcPath: string, dstPath: string): boolean {
  try {
    if (!fs.existsSync(srcPath)) return false;
    const srcStat = fs.statSync(srcPath);
    if (!srcStat.isFile()) return false;

    if (fs.existsSync(dstPath)) {
      const dstStat = fs.statSync(dstPath);
      if (dstStat.isFile() && dstStat.size > 0) {
        return false;
      }
      if (srcStat.size === 0) {
        return false;
      }
    }

    fs.mkdirSync(path.dirname(dstPath), { recursive: true });
    const tmpPath = `${dstPath}.migrate-tmp-${process.pid}-${Date.now()}`;
    fs.copyFileSync(srcPath, tmpPath);
    fs.renameSync(tmpPath, dstPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Non-destructively migrates legacy database and configuration files from `<appRoot>`
 * and `<appRoot>/data/` into `<dbDir>/` before SQLite or JSON loaders open them.
 */
export function migrateLegacyDatabaseFilesIntoDbDir(
  appRoot: string,
  dbDir: string,
): { migratedFiles: string[]; migratedDirs: string[] } {
  const resolvedAppRoot = path.resolve(appRoot || process.cwd());
  const resolvedDbDir = path.resolve(dbDir);
  const migratedFiles: string[] = [];
  const migratedDirs: string[] = [];

  try {
    fs.mkdirSync(resolvedDbDir, { recursive: true });
  } catch {
    return { migratedFiles, migratedDirs };
  }

  let canonicalDbDir = resolvedDbDir;
  try {
    canonicalDbDir = fs.realpathSync(resolvedDbDir);
  } catch {
    canonicalDbDir = resolvedDbDir;
  }

  const candidateLegacyDirs = [
    resolvedAppRoot,
    path.resolve(resolvedAppRoot, 'data'),
    path.resolve(resolvedAppRoot, 'DB'),
  ].filter((candidate) => {
    if (candidate === resolvedDbDir) return false;
    try {
      if (fs.existsSync(candidate) && fs.realpathSync(candidate) === canonicalDbDir) {
        return false;
      }
    } catch {
      // Ignore realpath failure
    }
    return true;
  });

  for (const legacyDir of candidateLegacyDirs) {
    if (!fs.existsSync(legacyDir)) continue;

    for (const filename of LEGACY_DB_FILENAMES) {
      const srcPath = resolvePathInsideRoot(legacyDir, filename);
      const dstPath = resolvePathInsideRoot(resolvedDbDir, filename);
      if (!srcPath || !dstPath) continue;

      const didMigrateMain = copyFileIfMissingOrEmpty(srcPath, dstPath);
      if (didMigrateMain) {
        migratedFiles.push(filename);
        if (filename === 'stagex.db') {
          // Copy matching WAL/SHM sidecars alongside stagex.db so uncommitted frames aren't lost
          for (const sidecar of ['stagex.db-wal', 'stagex.db-shm']) {
            const walSrc = resolvePathInsideRoot(legacyDir, sidecar);
            const walDst = resolvePathInsideRoot(resolvedDbDir, sidecar);
            if (walSrc && walDst) {
              if (copyFileIfMissingOrEmpty(walSrc, walDst)) {
                migratedFiles.push(sidecar);
              }
            }
          }
        }
      }
    }

    for (const subdir of LEGACY_DB_SUBDIRECTORIES) {
      const srcSubdir = resolvePathInsideRoot(legacyDir, subdir);
      const dstSubdir = resolvePathInsideRoot(resolvedDbDir, subdir);
      if (!srcSubdir || !dstSubdir || !fs.existsSync(srcSubdir)) continue;

      try {
        const subStat = fs.statSync(srcSubdir);
        if (!subStat.isDirectory()) continue;
        fs.mkdirSync(dstSubdir, { recursive: true });
        const entries = fs.readdirSync(srcSubdir, { withFileTypes: true });
        let copiedAnyInSubdir = false;
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const fileSrc = resolvePathInsideRoot(srcSubdir, entry.name);
          const fileDst = resolvePathInsideRoot(dstSubdir, entry.name);
          if (!fileSrc || !fileDst) continue;
          if (copyFileIfMissingOrEmpty(fileSrc, fileDst)) {
            migratedFiles.push(`${subdir}/${entry.name}`);
            copiedAnyInSubdir = true;
          }
        }
        if (copiedAnyInSubdir) {
          migratedDirs.push(subdir);
        }
      } catch {
        // Ignore unreadable legacy subdirectory
      }
    }
  }

  return { migratedFiles, migratedDirs };
}
