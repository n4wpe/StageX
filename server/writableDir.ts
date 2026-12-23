import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Ensures a directory exists and is writable without throwing on read-only
 * filesystems (such as Cloud Run containers where `DATA_DIR=/data` cannot be
 * created at the root filesystem).
 */
export function isDirectoryWritable(dirPath: string): boolean {
  try {
    const resolved = path.resolve(dirPath);
    fs.mkdirSync(resolved, { recursive: true });
    fs.accessSync(resolved, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the first writable directory from an ordered list of candidates,
 * falling back cleanly to `<cwd>/data`, `<cwd>`, and finally `<tmpdir>/stagex-data`.
 */
export function resolveWritableDirectory(
  preferredCandidates: Array<string | null | undefined>,
  fallbackSubdir = 'stagex-data',
): { dir: string; usedFallback: boolean; failedPreferred?: string } {
  const normalizedPreferred: string[] = [];
  for (const raw of preferredCandidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const resolved = path.resolve(process.cwd(), raw.trim());
    if (!normalizedPreferred.includes(resolved)) {
      normalizedPreferred.push(resolved);
    }
  }

  const fallbacks = [
    path.resolve(process.cwd(), 'db'),
    path.resolve(process.cwd(), 'data'),
    path.resolve(process.cwd()),
    path.join(os.tmpdir(), fallbackSubdir),
  ];

  const allCandidates = [...normalizedPreferred];
  for (const fb of fallbacks) {
    if (!allCandidates.includes(fb)) {
      allCandidates.push(fb);
    }
  }

  let firstFailed: string | undefined;
  for (let i = 0; i < allCandidates.length; i++) {
    const candidate = allCandidates[i];
    if (isDirectoryWritable(candidate)) {
      return {
        dir: candidate,
        usedFallback: i > 0,
        ...(firstFailed ? { failedPreferred: firstFailed } : {}),
      };
    }
    if (!firstFailed) {
      firstFailed = candidate;
    }
  }

  // Absolute last resort: os.tmpdir() itself
  const tmpDir = os.tmpdir();
  return {
    dir: tmpDir,
    usedFallback: true,
    ...(firstFailed ? { failedPreferred: firstFailed } : {}),
  };
}

/**
 * Safely creates a directory if permissions allow; logs a concise warning
 * instead of crashing the process on read-only container layers.
 */
export function safeEnsureDir(dirPath: string, label?: string): boolean {
  try {
    fs.mkdirSync(path.resolve(dirPath), { recursive: true });
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code ?? 'ERR';
    console.warn(
      `[StageX Storage] Skipping mkdir for ${label || dirPath} (${code}: ${
        err instanceof Error ? err.message : String(err)
      })`,
    );
    return false;
  }
}
