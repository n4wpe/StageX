import fs from 'node:fs';
import path from 'node:path';
import type { BundledUploadFile, StageXDatabaseSnapshot } from '../src/types/stagex';

export interface UploadsDirectoryConfig {
  primaryUploadsDir: string;
  legacyPublicUploadsDir: string;
}

export interface MediaVerificationReport {
  totalReferenced: number;
  verified: string[];
  migrated: string[];
  missing: string[];
}

export interface PersistedUploadFileInfo {
  filename: string;
  url: string;
  size: number;
  modifiedAt: string;
}

export interface PersistedAvatarManifestEntry {
  steamId64: string;
  url: string;
  filename: string;
  contentType: string;
  size: number;
  personaName?: string;
  source?: 'xml' | 'steam-api';
  fetchedAt: string;
}

export interface PersistedMediaManifest {
  version: 1;
  updatedAt: string;
  avatars: Record<string, PersistedAvatarManifestEntry>;
}

const STEAM_AVATAR_RELATIVE_RE = /^avatars\/(\d{17})\.(jpg|jpeg|png|webp)$/i;
const MEDIA_SUBDIR_RELATIVE_RE = /^(avatars|audio|video|images)\/([^/]+)$/i;

export const ALLOWED_BUNDLED_UPLOAD_EXTENSIONS = new Set<string>([
  // Images
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.svg',
  '.gif',
  '.bmp',
  '.ico',
  '.avif',
  // Fonts
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  // Audio
  '.mp3',
  '.wav',
  '.ogg',
  '.flac',
  '.m4a',
  '.aac',
  '.opus',
  // Video
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
]);

const DEFAULT_MAX_BUNDLED_SINGLE_BYTES = 100 * 1024 * 1024; // 100 MB per file
const DEFAULT_MAX_BUNDLED_TOTAL_BYTES = 250 * 1024 * 1024; // 250 MB total bundle

export function inferMimeTypeFromUploadExt(filePathOrUrl: string): string {
  const ext = path.extname(filePathOrUrl.split(/[?#]/, 1)[0]).toLowerCase();
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.svg':
      return 'image/svg+xml';
    case '.gif':
      return 'image/gif';
    case '.bmp':
      return 'image/bmp';
    case '.ico':
      return 'image/x-icon';
    case '.avif':
      return 'image/avif';
    case '.ttf':
      return 'font/ttf';
    case '.otf':
      return 'font/otf';
    case '.woff':
      return 'font/woff';
    case '.woff2':
      return 'font/woff2';
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.ogg':
      return 'audio/ogg';
    case '.flac':
      return 'audio/flac';
    case '.m4a':
      return 'audio/mp4';
    case '.aac':
      return 'audio/aac';
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Resolves the permanent root-level `uploads/` directory outside `dist/` and `public/`,
 * plus the legacy `public/uploads/` path for seamless read/migration compatibility.
 */
export function resolveUploadsDirectories(
  cwd = process.cwd(),
  envUploadsDir = process.env.STAGEX_UPLOADS_DIR,
): UploadsDirectoryConfig {
  const trimmedEnv = typeof envUploadsDir === 'string' ? envUploadsDir.trim() : '';
  const primaryUploadsDir = trimmedEnv
    ? path.resolve(cwd, trimmedEnv)
    : path.resolve(cwd, 'uploads');
  const legacyPublicUploadsDir = path.resolve(cwd, 'public', 'uploads');
  return { primaryUploadsDir, legacyPublicUploadsDir };
}

/**
 * Extracts a safe single filename from a `/uploads/<filename>` URL or raw filename,
 * rejecting path traversal, subdirectories, null bytes, or malformed sequences.
 */
export function extractSafeUploadFilename(uploadUrlOrFilename: string): string | null {
  if (typeof uploadUrlOrFilename !== 'string') return null;
  const trimmed = uploadUrlOrFilename.trim();
  if (!trimmed || trimmed.includes('\0')) return null;

  let candidate = trimmed;
  if (candidate.startsWith('/uploads/')) {
    candidate = candidate.slice('/uploads/'.length);
  } else if (candidate.includes('/')) {
    return null;
  }

  // Strip optional query string or hash
  const cleanPart = candidate.split(/[?#]/, 1)[0];
  let decoded = cleanPart;
  try {
    decoded = decodeURIComponent(cleanPart);
  } catch {
    return null;
  }

  if (!decoded || decoded === '.' || decoded === '..') return null;
  if (decoded.includes('/') || decoded.includes('\\') || decoded.includes('..')) {
    return null;
  }

  const base = path.basename(decoded);
  if (base !== decoded) return null;
  return base;
}

/**
 * Extracts a strictly validated avatar relative path (`avatars/<17-digit-steamid64>.<ext>`)
 * from `/uploads/avatars/<steamid64>.jpg` or `avatars/<steamid64>.jpg`.
 */
export function extractSafeAvatarRelativePath(uploadUrlOrRelPath: string): string | null {
  if (typeof uploadUrlOrRelPath !== 'string') return null;
  const trimmed = uploadUrlOrRelPath.trim();
  if (!trimmed || trimmed.includes('\0')) return null;

  let candidate = trimmed;
  if (candidate.startsWith('/uploads/')) {
    candidate = candidate.slice('/uploads/'.length);
  }

  const cleanPart = candidate.split(/[?#]/, 1)[0];
  let decoded = cleanPart;
  try {
    decoded = decodeURIComponent(cleanPart);
  } catch {
    return null;
  }

  if (decoded.includes('\\') || decoded.includes('..')) return null;
  const match = STEAM_AVATAR_RELATIVE_RE.exec(decoded);
  if (!match) return null;
  return `avatars/${match[1]}.${match[2].toLowerCase()}`;
}

/**
 * Extracts a strictly validated audio/video media relative path (`audio/<filename>` or
 * `video/<filename>`) from `/uploads/audio/<file>` or `/uploads/video/<file>`.
 */
export function extractSafeMediaSubdirRelativePath(uploadUrlOrRelPath: string): string | null {
  if (typeof uploadUrlOrRelPath !== 'string') return null;
  const trimmed = uploadUrlOrRelPath.trim();
  if (!trimmed || trimmed.includes('\0')) return null;

  let candidate = trimmed;
  if (candidate.startsWith('/uploads/')) {
    candidate = candidate.slice('/uploads/'.length);
  }

  const cleanPart = candidate.split(/[?#]/, 1)[0];
  let decoded = cleanPart;
  try {
    decoded = decodeURIComponent(cleanPart);
  } catch {
    return null;
  }

  if (decoded.includes('\\') || decoded.includes('..')) return null;
  const match = MEDIA_SUBDIR_RELATIVE_RE.exec(decoded);
  if (!match) return null;

  const subdir = match[1].toLowerCase();
  const filename = match[2];
  if (!filename || filename === '.' || filename === '..') return null;
  if (path.basename(filename) !== filename) return null;
  return `${subdir}/${filename}`;
}

/**
 * Safely resolves an uploaded file path confined strictly inside `baseDir`.
 * Supports flat root uploads (`<baseDir>/<filename>`), Steam avatars
 * (`<baseDir>/avatars/<17-digit-steamid64>.<ext>`), and audio/video subfolders
 * (`<baseDir>/audio/<filename>`, `<baseDir>/video/<filename>`).
 */
export function resolveConfinedUploadPath(
  baseDir: string,
  uploadUrlOrFilename: string,
): string | null {
  const resolvedBase = path.resolve(baseDir);

  const safeFlatName = extractSafeUploadFilename(uploadUrlOrFilename);
  if (safeFlatName) {
    const resolvedTarget = path.resolve(resolvedBase, safeFlatName);
    if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
      return null;
    }
    return resolvedTarget;
  }

  const safeAvatarRel = extractSafeAvatarRelativePath(uploadUrlOrFilename);
  if (safeAvatarRel) {
    const avatarsRoot = path.resolve(resolvedBase, 'avatars');
    const resolvedTarget = path.resolve(resolvedBase, safeAvatarRel);
    if (
      !resolvedTarget.startsWith(`${avatarsRoot}${path.sep}`) ||
      !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)
    ) {
      return null;
    }
    return resolvedTarget;
  }

  const safeMediaRel = extractSafeMediaSubdirRelativePath(uploadUrlOrFilename);
  if (safeMediaRel) {
    const slashIdx = safeMediaRel.indexOf('/');
    const subdirName = slashIdx > 0 ? safeMediaRel.slice(0, slashIdx) : 'images';
    const mediaRoot = path.resolve(resolvedBase, subdirName);
    const resolvedTarget = path.resolve(resolvedBase, safeMediaRel);
    if (
      !resolvedTarget.startsWith(`${mediaRoot}${path.sep}`) ||
      !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)
    ) {
      return null;
    }
    return resolvedTarget;
  }

  return null;
}

/**
 * Resolves the persistent media manifest path (`<primaryDir>/media-manifest.json`).
 */
export function resolveMediaManifestPath(primaryDir: string): string {
  const resolvedPrimary = path.resolve(primaryDir);
  return path.resolve(resolvedPrimary, 'media-manifest.json');
}

/**
 * Reads the persistent media manifest from `<primaryDir>/media-manifest.json`.
 */
export function readPersistedMediaManifest(primaryDir: string): PersistedMediaManifest {
  const manifestPath = resolveMediaManifestPath(primaryDir);
  const empty: PersistedMediaManifest = {
    version: 1,
    updatedAt: new Date(0).toISOString(),
    avatars: {},
  };
  if (!fs.existsSync(manifestPath)) return empty;
  try {
    const raw = fs.readFileSync(manifestPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedMediaManifest>;
    const avatars: Record<string, PersistedAvatarManifestEntry> = {};
    if (parsed && parsed.avatars && typeof parsed.avatars === 'object') {
      for (const [key, entry] of Object.entries(parsed.avatars)) {
        if (
          /^\d{17}$/.test(key) &&
          entry &&
          typeof entry === 'object' &&
          typeof entry.url === 'string' &&
          extractSafeAvatarRelativePath(entry.url)
        ) {
          avatars[key] = {
            steamId64: key,
            url: entry.url,
            filename: typeof entry.filename === 'string' ? entry.filename : `${key}.jpg`,
            contentType: typeof entry.contentType === 'string' ? entry.contentType : 'image/jpeg',
            size: typeof entry.size === 'number' && Number.isFinite(entry.size) ? entry.size : 0,
            ...(typeof entry.personaName === 'string' && entry.personaName.trim()
              ? { personaName: entry.personaName.trim() }
              : {}),
            ...(entry.source === 'xml' || entry.source === 'steam-api'
              ? { source: entry.source }
              : {}),
            fetchedAt:
              typeof entry.fetchedAt === 'string' ? entry.fetchedAt : new Date().toISOString(),
          };
        }
      }
    }
    return {
      version: 1,
      updatedAt:
        typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      avatars,
    };
  } catch {
    return empty;
  }
}

/**
 * Registers or updates a fetched player avatar inside `<primaryDir>/media-manifest.json`
 * using an atomic temp-file rename so restarts preserve the manifest cleanly.
 */
export function upsertAvatarInMediaManifest(
  primaryDir: string,
  entry: PersistedAvatarManifestEntry,
): PersistedMediaManifest {
  const resolvedPrimary = path.resolve(primaryDir);
  fs.mkdirSync(resolvedPrimary, { recursive: true });
  const manifest = readPersistedMediaManifest(resolvedPrimary);
  const nowIso = new Date().toISOString();
  const nextManifest: PersistedMediaManifest = {
    version: 1,
    updatedAt: nowIso,
    avatars: {
      ...manifest.avatars,
      [entry.steamId64]: {
        ...entry,
        fetchedAt: entry.fetchedAt || nowIso,
      },
    },
  };

  const manifestPath = resolveMediaManifestPath(resolvedPrimary);
  const tempPath = `${manifestPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tempPath, JSON.stringify(nextManifest, null, 2), 'utf-8');
  fs.renameSync(tempPath, manifestPath);
  return nextManifest;
}

/**
 * Copies any legacy files stored in `public/uploads/` into root `uploads/` if they are
 * not already present in `uploads/`. Non-destructive and strictly path-confined.
 */
export function migrateLegacyUploadsToPrimary(
  primaryDir: string,
  legacyDir: string,
): string[] {
  const resolvedPrimary = path.resolve(primaryDir);
  const resolvedLegacy = path.resolve(legacyDir);
  try {
    fs.mkdirSync(resolvedPrimary, { recursive: true });
  } catch {
    return [];
  }

  if (resolvedPrimary === resolvedLegacy || !fs.existsSync(resolvedLegacy)) {
    return [];
  }

  const migrated: string[] = [];
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(resolvedLegacy, { withFileTypes: true });
  } catch {
    return [];
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const srcPath = resolveConfinedUploadPath(resolvedLegacy, entry.name);
    const dstPath = resolveConfinedUploadPath(resolvedPrimary, entry.name);
    if (!srcPath || !dstPath) continue;
    if (fs.existsSync(dstPath)) continue;
    try {
      fs.copyFileSync(srcPath, dstPath);
      migrated.push(`/uploads/${entry.name}`);
    } catch {
      // Skip unreadable file without crashing boot
    }
  }

  // Also migrate any legacy public/uploads/{avatars,audio,video,images}/* files cleanly into root uploads/
  for (const subdir of ['avatars', 'audio', 'video', 'images'] as const) {
    const legacySubdir = path.resolve(resolvedLegacy, subdir);
    if (!fs.existsSync(legacySubdir)) continue;
    const primarySubdir = path.resolve(resolvedPrimary, subdir);
    fs.mkdirSync(primarySubdir, { recursive: true });
    try {
      const subEntries = fs.readdirSync(legacySubdir, { withFileTypes: true });
      for (const entry of subEntries) {
        if (!entry.isFile()) continue;
        const rel = `${subdir}/${entry.name}`;
        const srcPath = resolveConfinedUploadPath(resolvedLegacy, rel);
        const dstPath = resolveConfinedUploadPath(resolvedPrimary, rel);
        if (!srcPath || !dstPath || fs.existsSync(dstPath)) continue;
        try {
          fs.copyFileSync(srcPath, dstPath);
          migrated.push(`/uploads/${rel}`);
        } catch {
          // Skip unreadable file without crashing boot
        }
      }
    } catch {
      // Ignore unreadable legacy subdirectory
    }
  }

  return migrated;
}

/**
 * Collects all `/uploads/<filename>` and `/uploads/avatars/<steamid64>.<ext>` references
 * across a StageX snapshot (stingers, music tracks, B-Roll videos, logos, and player avatars).
 */
export function collectSnapshotUploadUrls(snapshot: StageXDatabaseSnapshot): string[] {
  const urls = new Set<string>();
  const addIfUpload = (val: unknown) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (trimmed.startsWith('/uploads/')) {
      urls.add(trimmed);
    }
  };

  addIfUpload(snapshot.audioConfig?.stingerVideoUrl);
  if (Array.isArray(snapshot.audioConfig?.tracks)) {
    for (const track of snapshot.audioConfig.tracks) {
      addIfUpload(track?.url);
    }
  }

  addIfUpload(snapshot.branding?.brollVideoUrl);
  if (Array.isArray(snapshot.branding?.brollPlaylist)) {
    for (const item of snapshot.branding.brollPlaylist) {
      addIfUpload(item?.url);
    }
  }

  addIfUpload(snapshot.branding?.keyArtUrl);
  addIfUpload(snapshot.branding?.masterHudBgUrl);
  addIfUpload(snapshot.branding?.verticalRailSceneBgUrl);
  addIfUpload(snapshot.branding?.trophyIconUrl);
  addIfUpload(snapshot.branding?.onFireVideoUrl);
  addIfUpload(snapshot.branding?.organizerLogoUrl);
  addIfUpload(snapshot.branding?.sponsorLogoUrl);
  if (Array.isArray(snapshot.branding?.sponsorLogos)) {
    for (const logo of snapshot.branding.sponsorLogos) {
      addIfUpload(logo?.logoUrl);
    }
  }
  if (snapshot.branding?.hudFonts && typeof snapshot.branding.hudFonts === 'object') {
    for (const slot of Object.values(snapshot.branding.hudFonts)) {
      if (slot && typeof slot === 'object') {
        addIfUpload((slot as { uploadedUrl?: unknown }).uploadedUrl);
        addIfUpload((slot as { uploadedBoldUrl?: unknown }).uploadedBoldUrl);
      }
    }
  }

  if (Array.isArray(snapshot.teams)) {
    for (const team of snapshot.teams) {
      addIfUpload(team?.logoUrl);
    }
  }

  if (Array.isArray(snapshot.players)) {
    for (const player of snapshot.players) {
      addIfUpload(player?.avatarUrl);
    }
  }

  if (Array.isArray(snapshot.fixturesScene?.rows)) {
    for (const row of snapshot.fixturesScene.rows) {
      addIfUpload(row?.teamALogoUrl);
      addIfUpload(row?.teamBLogoUrl);
    }
  }

  addIfUpload(snapshot.sceneSettings?.tournamentMvp?.portraitUrl);
  if (Array.isArray(snapshot.sceneSettings?.champions?.roster)) {
    for (const slot of snapshot.sceneSettings.champions.roster) {
      addIfUpload(slot?.avatarUrl);
    }
  }

  return Array.from(urls);
}

/**
 * Verifies every `/uploads/<filename>` and `/uploads/avatars/<steamid64>.<ext>` asset
 * referenced in the snapshot exists in `primaryDir` (automatically migrating from `legacyDir` if found there).
 */
export function verifySnapshotUploadedMedia(
  snapshot: StageXDatabaseSnapshot,
  primaryDir: string,
  legacyDir?: string,
): MediaVerificationReport {
  const resolvedPrimary = path.resolve(primaryDir);
  const resolvedLegacy = legacyDir ? path.resolve(legacyDir) : null;
  try {
    fs.mkdirSync(resolvedPrimary, { recursive: true });
  } catch {
    // Ignore read-only filesystem error during verification
  }

  const referenced = collectSnapshotUploadUrls(snapshot);
  const verified: string[] = [];
  const migrated: string[] = [];
  const missing: string[] = [];

  for (const url of referenced) {
    const primaryPath = resolveConfinedUploadPath(resolvedPrimary, url);
    if (!primaryPath) {
      missing.push(url);
      continue;
    }

    if (fs.existsSync(primaryPath) && fs.statSync(primaryPath).isFile()) {
      verified.push(url);
      continue;
    }

    if (resolvedLegacy && resolvedLegacy !== resolvedPrimary) {
      const legacyPath = resolveConfinedUploadPath(resolvedLegacy, url);
      if (legacyPath && fs.existsSync(legacyPath) && fs.statSync(legacyPath).isFile()) {
        try {
          fs.mkdirSync(path.dirname(primaryPath), { recursive: true });
          fs.copyFileSync(legacyPath, primaryPath);
          migrated.push(url);
          verified.push(url);
          continue;
        } catch {
          // Fall through to missing if copy failed
        }
      }
    }

    missing.push(url);
  }

  return {
    totalReferenced: referenced.length,
    verified,
    migrated,
    missing,
  };
}

/**
 * Lists all persisted media files currently stored in the root `uploads/` directory
 * and `uploads/avatars/` directory (excluding internal manifest metadata).
 */
export function listPersistedUploadFiles(primaryDir: string): PersistedUploadFileInfo[] {
  const resolvedPrimary = path.resolve(primaryDir);
  if (!fs.existsSync(resolvedPrimary)) return [];

  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(resolvedPrimary, { withFileTypes: true });
  } catch {
    return [];
  }

  const isIgnoredMetaFile = (name: string) =>
    name === 'media-manifest.json' ||
    name.startsWith('media-manifest.json.tmp-') ||
    name === '.gitkeep' ||
    name === '.keep' ||
    name === '.DS_Store' ||
    name.toLowerCase() === 'readme.md';

  const results: PersistedUploadFileInfo[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (isIgnoredMetaFile(entry.name)) {
      continue;
    }
    const filePath = resolveConfinedUploadPath(resolvedPrimary, entry.name);
    if (!filePath) continue;
    try {
      const stat = fs.statSync(filePath);
      results.push({
        filename: entry.name,
        url: `/uploads/${entry.name}`,
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      });
    } catch {
      // Skip unreadable file
    }
  }

  for (const subdir of ['avatars', 'audio', 'video', 'images'] as const) {
    const subdirPath = path.resolve(resolvedPrimary, subdir);
    if (!fs.existsSync(subdirPath)) continue;
    try {
      const subEntries = fs.readdirSync(subdirPath, { withFileTypes: true });
      for (const entry of subEntries) {
        if (!entry.isFile()) continue;
        if (isIgnoredMetaFile(entry.name)) continue;
        const rel = `${subdir}/${entry.name}`;
        const filePath = resolveConfinedUploadPath(resolvedPrimary, rel);
        if (!filePath) continue;
        try {
          const stat = fs.statSync(filePath);
          results.push({
            filename: rel,
            url: `/uploads/${rel}`,
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          });
        } catch {
          // Skip unreadable file
        }
      }
    } catch {
      // Ignore unreadable media subdirectory
    }
  }

  return results.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

export interface BundledUploadExportReport {
  bundledFiles: Record<string, BundledUploadFile>;
  bundledCount: number;
  totalBytes: number;
  skipped: Array<{ url: string; reason: string }>;
}

export interface BundledUploadRestoreReport {
  restored: string[];
  skipped: Array<{ url: string; reason: string }>;
  totalBytes: number;
}

export interface BundledUploadOptions {
  maxSingleBytes?: number;
  maxTotalBytes?: number;
}

function normalizeBundledUploadKey(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/uploads/')) return null;
  const cleanUrl = trimmed.split(/[?#]/, 1)[0];
  const safeFlat = extractSafeUploadFilename(cleanUrl);
  if (safeFlat) return `/uploads/${safeFlat}`;
  const safeAvatar = extractSafeAvatarRelativePath(cleanUrl);
  if (safeAvatar) return `/uploads/${safeAvatar}`;
  const safeMediaSubdir = extractSafeMediaSubdirRelativePath(cleanUrl);
  if (safeMediaSubdir) return `/uploads/${safeMediaSubdir}`;
  return null;
}

/**
 * Reads every `/uploads/*` file referenced by a StageX snapshot (custom fonts,
 * audio tracks, stingers, B-Roll videos, ON FIRE video, backgrounds, logos, avatars)
 * from `primaryDir` (falling back to `legacyDir`) and packs them into base64
 * entries suitable for embedding directly in a portable tournament `.json` file.
 */
export function bundleSnapshotUploadedFiles(
  snapshot: StageXDatabaseSnapshot,
  primaryDir: string,
  legacyDir?: string,
  options?: BundledUploadOptions,
): BundledUploadExportReport {
  const maxSingleBytes = options?.maxSingleBytes ?? DEFAULT_MAX_BUNDLED_SINGLE_BYTES;
  const maxTotalBytes = options?.maxTotalBytes ?? DEFAULT_MAX_BUNDLED_TOTAL_BYTES;
  const resolvedPrimary = path.resolve(primaryDir);
  const resolvedLegacy = legacyDir ? path.resolve(legacyDir) : null;

  const referenced = collectSnapshotUploadUrls(snapshot);
  const bundledFiles: Record<string, BundledUploadFile> = {};
  const skipped: Array<{ url: string; reason: string }> = [];
  let totalBytes = 0;

  for (const rawUrl of referenced) {
    const normalizedKey = normalizeBundledUploadKey(rawUrl);
    if (!normalizedKey) {
      skipped.push({ url: rawUrl, reason: 'invalid-path' });
      continue;
    }
    if (bundledFiles[normalizedKey]) continue;

    const ext = path.extname(normalizedKey).toLowerCase();
    if (!ALLOWED_BUNDLED_UPLOAD_EXTENSIONS.has(ext)) {
      skipped.push({ url: normalizedKey, reason: 'disallowed-extension' });
      continue;
    }

    let sourcePath = resolveConfinedUploadPath(resolvedPrimary, normalizedKey);
    if (!sourcePath || !fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
      sourcePath =
        resolvedLegacy && resolvedLegacy !== resolvedPrimary
          ? resolveConfinedUploadPath(resolvedLegacy, normalizedKey)
          : null;
    }
    if (!sourcePath || !fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
      skipped.push({ url: normalizedKey, reason: 'missing-file' });
      continue;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(sourcePath);
    } catch {
      skipped.push({ url: normalizedKey, reason: 'unreadable-file' });
      continue;
    }

    if (stat.size <= 0) {
      skipped.push({ url: normalizedKey, reason: 'empty-file' });
      continue;
    }
    if (stat.size > maxSingleBytes) {
      skipped.push({ url: normalizedKey, reason: 'exceeds-single-file-limit' });
      continue;
    }
    if (totalBytes + stat.size > maxTotalBytes) {
      skipped.push({ url: normalizedKey, reason: 'exceeds-total-bundle-limit' });
      continue;
    }

    try {
      const buffer = fs.readFileSync(sourcePath);
      bundledFiles[normalizedKey] = {
        mimeType: inferMimeTypeFromUploadExt(normalizedKey),
        dataBase64: buffer.toString('base64'),
        sizeBytes: buffer.length,
      };
      totalBytes += buffer.length;
    } catch {
      skipped.push({ url: normalizedKey, reason: 'read-error' });
    }
  }

  return {
    bundledFiles,
    bundledCount: Object.keys(bundledFiles).length,
    totalBytes,
    skipped,
  };
}

/**
 * Restores base64-encoded `bundledFiles` from an imported tournament `.json` back into
 * `primaryDir` with strict path confinement, extension allowlisting, and byte limits.
 */
export function restoreBundledUploadedFiles(
  bundledFiles: Record<string, BundledUploadFile> | undefined | null,
  primaryDir: string,
  options?: BundledUploadOptions,
): BundledUploadRestoreReport {
  const restored: string[] = [];
  const skipped: Array<{ url: string; reason: string }> = [];
  let totalBytes = 0;

  if (!bundledFiles || typeof bundledFiles !== 'object') {
    return { restored, skipped, totalBytes };
  }

  const maxSingleBytes = options?.maxSingleBytes ?? DEFAULT_MAX_BUNDLED_SINGLE_BYTES;
  const maxTotalBytes = options?.maxTotalBytes ?? DEFAULT_MAX_BUNDLED_TOTAL_BYTES;
  const resolvedPrimary = path.resolve(primaryDir);
  fs.mkdirSync(resolvedPrimary, { recursive: true });

  for (const [rawKey, entry] of Object.entries(bundledFiles)) {
    const normalizedKey = normalizeBundledUploadKey(rawKey);
    if (!normalizedKey) {
      skipped.push({ url: rawKey, reason: 'invalid-path' });
      continue;
    }

    const ext = path.extname(normalizedKey).toLowerCase();
    if (!ALLOWED_BUNDLED_UPLOAD_EXTENSIONS.has(ext)) {
      skipped.push({ url: normalizedKey, reason: 'disallowed-extension' });
      continue;
    }

    const targetPath = resolveConfinedUploadPath(resolvedPrimary, normalizedKey);
    if (!targetPath) {
      skipped.push({ url: normalizedKey, reason: 'unsafe-path' });
      continue;
    }

    if (!entry || typeof entry !== 'object' || typeof entry.dataBase64 !== 'string') {
      skipped.push({ url: normalizedKey, reason: 'invalid-entry' });
      continue;
    }

    const rawBase64 = entry.dataBase64.replace(/^data:[^;]+;base64,/i, '').trim();
    if (!rawBase64) {
      skipped.push({ url: normalizedKey, reason: 'empty-data' });
      continue;
    }

    // Estimate decoded byte size before allocating large buffers
    const estimatedBytes = Math.floor((rawBase64.length * 3) / 4);
    if (estimatedBytes > maxSingleBytes) {
      skipped.push({ url: normalizedKey, reason: 'exceeds-single-file-limit' });
      continue;
    }
    if (totalBytes + estimatedBytes > maxTotalBytes) {
      skipped.push({ url: normalizedKey, reason: 'exceeds-total-bundle-limit' });
      continue;
    }

    let buffer: Buffer;
    try {
      buffer = Buffer.from(rawBase64, 'base64');
    } catch {
      skipped.push({ url: normalizedKey, reason: 'invalid-base64' });
      continue;
    }

    if (buffer.length === 0) {
      skipped.push({ url: normalizedKey, reason: 'empty-buffer' });
      continue;
    }
    if (buffer.length > maxSingleBytes) {
      skipped.push({ url: normalizedKey, reason: 'exceeds-single-file-limit' });
      continue;
    }
    if (totalBytes + buffer.length > maxTotalBytes) {
      skipped.push({ url: normalizedKey, reason: 'exceeds-total-bundle-limit' });
      continue;
    }

    try {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, buffer);
      restored.push(normalizedKey);
      totalBytes += buffer.length;
    } catch {
      skipped.push({ url: normalizedKey, reason: 'write-error' });
    }
  }

  return { restored, skipped, totalBytes };
}

export function sanitizeLinkedMediaStem(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const normalized = raw
    .trim()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!normalized || normalized === '.' || normalized === '..') return '';
  return normalized;
}

const LINKED_IMAGE_EXT_PRIORITY = new Map<string, number>([
  ['.png', 0],
  ['.webp', 1],
  ['.jpg', 2],
  ['.jpeg', 3],
  ['.avif', 4],
  ['.gif', 5],
  ['.svg', 6],
]);

/**
 * Finds an existing uploaded image in `uploads/images/` (or `uploads/`) matching any
 * supplied candidate tag/name (case-insensitive, preferring `.png` over `.webp`/`.jpg`/`.svg`).
 */
export function resolveLinkedMediaCandidateUrl(
  uploadsDir: string,
  candidates: Array<string | null | undefined>,
): string | null {
  const normalizedStems = candidates
    .map((c) => sanitizeLinkedMediaStem(c).toLowerCase())
    .filter(Boolean);
  if (normalizedStems.length === 0) return null;

  const searchDirs: Array<{ subdir: '' | 'images' | 'avatars'; dirPath: string }> = [
    { subdir: 'images', dirPath: path.resolve(uploadsDir, 'images') },
    { subdir: '', dirPath: path.resolve(uploadsDir) },
    { subdir: 'avatars', dirPath: path.resolve(uploadsDir, 'avatars') },
  ];

  const indexed: Array<{ subdir: string; filename: string; stemLower: string; extLower: string }> = [];
  for (const { subdir, dirPath } of searchDirs) {
    if (!fs.existsSync(dirPath)) continue;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const extLower = path.extname(entry.name).toLowerCase();
      if (!LINKED_IMAGE_EXT_PRIORITY.has(extLower)) continue;
      const stem = entry.name.slice(0, entry.name.length - extLower.length);
      indexed.push({
        subdir,
        filename: entry.name,
        stemLower: sanitizeLinkedMediaStem(stem).toLowerCase(),
        extLower,
      });
    }
  }

  for (const targetStem of normalizedStems) {
    const matches = indexed.filter((item) => item.stemLower === targetStem);
    if (matches.length === 0) continue;
    matches.sort((a, b) => {
      const subRankA = a.subdir === 'images' ? 0 : a.subdir === '' ? 1 : 2;
      const subRankB = b.subdir === 'images' ? 0 : b.subdir === '' ? 1 : 2;
      if (subRankA !== subRankB) return subRankA - subRankB;
      return (
        (LINKED_IMAGE_EXT_PRIORITY.get(a.extLower) ?? 99) -
        (LINKED_IMAGE_EXT_PRIORITY.get(b.extLower) ?? 99)
      );
    });
    const best = matches[0];
    return best.subdir ? `/uploads/${best.subdir}/${best.filename}` : `/uploads/${best.filename}`;
  }

  return null;
}

const BUILTIN_TIMEOUT_FILENAME_RE = /timeout0([123])(?:[-_.\s][^/]*)?(?:\.mp3)?$/i;

/**
 * Maps a filename, title, or legacy `/uploads/audio/timeout0[123]-*.mp3` URL to the
 * canonical built-in `/timeout01.mp3`..`/timeout03.mp3` route, or null if not a built-in timeout file.
 */
export function inferBuiltInTimeoutTrackUrl(candidate?: string | null): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim().split(/[?#]/, 1)[0];
  if (!trimmed) return null;
  const base = path.basename(trimmed);
  const match = BUILTIN_TIMEOUT_FILENAME_RE.exec(base);
  if (!match) return null;
  return `/timeout0${match[1]}.mp3`;
}

/**
 * Self-heals `TACTICAL_TIMEOUT` (or timeout01..03) tracks whose `/uploads/...` file no longer
 * exists on disk by redirecting them to the built-in `/timeout01.mp3`..`/timeout03.mp3` routes.
 */
export function repairMissingTimeoutTracks<
  T extends { category?: string; url?: string; fileName?: string; title?: string },
>(
  tracks: T[],
  primaryUploadsDir: string,
  legacyPublicUploadsDir?: string,
): { tracks: T[]; repairedCount: number } {
  const resolvedPrimary = path.resolve(primaryUploadsDir);
  const resolvedLegacy = legacyPublicUploadsDir ? path.resolve(legacyPublicUploadsDir) : null;
  let repairedCount = 0;
  let fallbackSlot = 0;

  const existsInUploads = (uploadUrl: string): boolean => {
    const primaryPath = resolveConfinedUploadPath(resolvedPrimary, uploadUrl);
    if (primaryPath && fs.existsSync(primaryPath) && fs.statSync(primaryPath).isFile()) {
      return true;
    }
    if (resolvedLegacy && resolvedLegacy !== resolvedPrimary) {
      const legacyPath = resolveConfinedUploadPath(resolvedLegacy, uploadUrl);
      if (legacyPath && fs.existsSync(legacyPath) && fs.statSync(legacyPath).isFile()) {
        return true;
      }
    }
    return false;
  };

  const nextTracks = tracks.map((track) => {
    if (!track || typeof track.url !== 'string') return track;
    const rawUrl = track.url.trim();
    if (!rawUrl.startsWith('/uploads/')) return track;
    if (existsInUploads(rawUrl)) return track;

    const inferred =
      inferBuiltInTimeoutTrackUrl(track.fileName) ??
      inferBuiltInTimeoutTrackUrl(rawUrl) ??
      inferBuiltInTimeoutTrackUrl(track.title);

    if (inferred) {
      repairedCount += 1;
      return { ...track, url: inferred };
    }

    if (track.category === 'TACTICAL_TIMEOUT') {
      const slotNum = (fallbackSlot % 3) + 1;
      fallbackSlot += 1;
      repairedCount += 1;
      return { ...track, url: `/timeout0${slotNum}.mp3` };
    }

    return track;
  });

  return { tracks: nextTracks, repairedCount };
}


