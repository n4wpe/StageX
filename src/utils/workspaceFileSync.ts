import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore';
import {
  handleFirestoreError,
  isPermissionDeniedError,
  OperationType,
} from '../lib/firebase';
import type {
  AudioDirectorConfig,
  BundledUploadFile,
  StageXDatabaseSnapshot,
} from '../types/stagex';

export type WorkspaceFileKind = 'image' | 'audio' | 'font' | 'video' | 'other';

export interface WorkspaceFileRecord {
  fileId: string;
  workspaceId: string;
  uploadPath: string;
  fileName: string;
  kind: WorkspaceFileKind;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  chunkCount: number;
  uploadedByUid: string;
  uploadedByName: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

export interface WorkspaceFileSyncProgress {
  phase: 'uploading' | 'downloading' | 'deleting';
  current: number;
  total: number;
  fileName: string;
}

export interface WorkspaceFileUploadSummary {
  totalReferenced: number;
  uploaded: number;
  unchanged: number;
  skippedTooLarge: string[];
  skippedUnreachable: string[];
  syncedFiles: WorkspaceFileRecord[];
}

export interface WorkspaceFileDownloadSummary {
  downloaded: number;
  cached: number;
  failed: string[];
  bundledFiles: Record<string, BundledUploadFile>;
  downloadedHashes: Record<string, string>;
}

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const MAX_CLOUD_FILE_BYTES = 15_728_640; // 15 MiB
export const MAX_CLOUD_CHUNK_BASE64_CHARS = 680_000; // <= 720,000 rule limit, multiple of 4
export const MAX_CLOUD_CHUNKS = 32;
export const MAX_WORKSPACE_FILES_LIST = 200;
export const UPLOAD_PATH_RE = /^\/uploads\/[a-zA-Z0-9._/-]+$/;

const LOCAL_FILE_HASH_CACHE_KEY = 'stagex:workspaceCloudFileHashes:v1';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif', '.bmp', '.ico', '.avif']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac', '.opus']);
const FONT_EXTS = new Set(['.ttf', '.otf', '.woff', '.woff2']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v']);

export const ALLOWED_CLOUD_FILE_EXTENSIONS = new Set<string>([
  ...IMAGE_EXTS,
  ...AUDIO_EXTS,
  ...FONT_EXTS,
  ...VIDEO_EXTS,
]);

function toMillis(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof (ts as Timestamp)?.toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  return null;
}

function getExtension(pathOrName: string): string {
  const clean = pathOrName.split(/[?#]/, 1)[0];
  const lastDot = clean.lastIndexOf('.');
  const lastSlash = clean.lastIndexOf('/');
  if (lastDot <= lastSlash || lastDot === -1) return '';
  return clean.slice(lastDot).toLowerCase();
}

export function getBaseFileName(uploadPath: string): string {
  const clean = uploadPath.split(/[?#]/, 1)[0];
  const idx = clean.lastIndexOf('/');
  const base = idx >= 0 ? clean.slice(idx + 1) : clean;
  return (base || 'file').slice(0, 160);
}

export function normalizeCloudUploadPath(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/uploads/')) return null;
  const clean = trimmed.split(/[?#]/, 1)[0];
  if (clean.length < 10 || clean.length > 260) return null;
  if (clean.includes('..') || clean.includes('//') || clean.includes('\\')) return null;
  if (!UPLOAD_PATH_RE.test(clean)) return null;
  const ext = getExtension(clean);
  if (!ALLOWED_CLOUD_FILE_EXTENSIONS.has(ext)) return null;
  return clean;
}

export function classifyWorkspaceFileKind(
  uploadPath: string,
  mimeType?: string,
): WorkspaceFileKind {
  const ext = getExtension(uploadPath);
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (FONT_EXTS.has(ext)) return 'font';
  if (VIDEO_EXTS.has(ext)) return 'video';
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('font/')) return 'font';
  if (mime.startsWith('video/')) return 'video';
  return 'other';
}

export function inferMimeTypeFromPath(uploadPath: string): string {
  switch (getExtension(uploadPath)) {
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
    case '.opus':
      return 'audio/opus';
    case '.ttf':
      return 'font/ttf';
    case '.otf':
      return 'font/otf';
    case '.woff':
      return 'font/woff';
    case '.woff2':
      return 'font/woff2';
    case '.mp4':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    case '.m4v':
      return 'video/x-m4v';
    default:
      return 'application/octet-stream';
  }
}

function inferExtensionFromMime(mimeType: string): string {
  const mime = mimeType.toLowerCase().split(';', 1)[0].trim();
  switch (mime) {
    case 'image/png':
      return '.png';
    case 'image/jpeg':
    case 'image/jpg':
      return '.jpg';
    case 'image/webp':
      return '.webp';
    case 'image/svg+xml':
      return '.svg';
    case 'image/gif':
      return '.gif';
    case 'image/avif':
      return '.avif';
    case 'image/bmp':
      return '.bmp';
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
      return '.ico';
    case 'audio/mpeg':
    case 'audio/mp3':
      return '.mp3';
    case 'audio/wav':
    case 'audio/x-wav':
      return '.wav';
    case 'audio/ogg':
      return '.ogg';
    case 'audio/flac':
      return '.flac';
    case 'audio/mp4':
    case 'audio/x-m4a':
      return '.m4a';
    case 'audio/aac':
      return '.aac';
    case 'audio/opus':
      return '.opus';
    default:
      return '';
  }
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digestBuffer = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  const hashArray = new Uint8Array(digestBuffer);
  let hex = '';
  for (let i = 0; i < hashArray.length; i += 1) {
    hex += hashArray[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function computeWorkspaceFileId(uploadPath: string): Promise<string> {
  const normalized = normalizeCloudUploadPath(uploadPath) || uploadPath.trim();
  const digest = await computeSha256Hex(new TextEncoder().encode(normalized));
  return `f_${digest.slice(0, 32)}`;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined' && typeof window === 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let binary = '';
    for (let j = 0; j < sub.length; j += 1) {
      binary += String.fromCharCode(sub[j]);
    }
    parts.push(binary);
  }
  return btoa(parts.join(''));
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined' && typeof window === 'undefined') {
    const buf = Buffer.from(clean, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function splitBase64IntoChunks(
  dataBase64: string,
  maxChars = MAX_CLOUD_CHUNK_BASE64_CHARS,
): string[] {
  const clean = dataBase64.trim();
  if (!clean) return [];
  const chunks: string[] = [];
  for (let offset = 0; offset < clean.length; offset += maxChars) {
    chunks.push(clean.slice(offset, offset + maxChars));
  }
  return chunks;
}

export function joinBase64Chunks(
  chunks: Array<{ chunkIndex: number; dataBase64: string }>,
  expectedCount: number,
): string | null {
  if (expectedCount <= 0 || chunks.length < expectedCount) return null;
  const byIndex = new Map<number, string>();
  for (const c of chunks) {
    if (Number.isInteger(c.chunkIndex) && c.chunkIndex >= 0 && c.chunkIndex < expectedCount) {
      byIndex.set(c.chunkIndex, c.dataBase64);
    }
  }
  if (byIndex.size !== expectedCount) return null;
  const parts: string[] = [];
  for (let i = 0; i < expectedCount; i += 1) {
    const part = byIndex.get(i);
    if (!part) return null;
    parts.push(part);
  }
  return parts.join('');
}

export function collectSnapshotUploadUrlsForCloud(
  snapshot: Partial<StageXDatabaseSnapshot> | Record<string, unknown>,
): string[] {
  const s = snapshot as Partial<StageXDatabaseSnapshot>;
  const urls = new Set<string>();
  const add = (val: unknown) => {
    const norm = normalizeCloudUploadPath(val);
    if (norm) urls.add(norm);
  };

  add(s.audioConfig?.stingerVideoUrl);
  if (Array.isArray(s.audioConfig?.tracks)) {
    for (const track of s.audioConfig.tracks) {
      add(track?.url);
    }
  }

  add(s.branding?.brollVideoUrl);
  if (Array.isArray(s.branding?.brollPlaylist)) {
    for (const item of s.branding.brollPlaylist) {
      add(item?.url);
    }
  }
  add(s.branding?.keyArtUrl);
  add(s.branding?.masterHudBgUrl);
  add(s.branding?.verticalRailSceneBgUrl);
  add(s.branding?.trophyIconUrl);
  add(s.branding?.onFireVideoUrl);
  add(s.branding?.organizerLogoUrl);
  add(s.branding?.sponsorLogoUrl);
  if (Array.isArray(s.branding?.sponsorLogos)) {
    for (const logo of s.branding.sponsorLogos) {
      add(logo?.logoUrl);
    }
  }
  if (s.branding?.hudFonts && typeof s.branding.hudFonts === 'object') {
    for (const slot of Object.values(s.branding.hudFonts)) {
      if (slot && typeof slot === 'object') {
        add((slot as { uploadedUrl?: unknown }).uploadedUrl);
        add((slot as { uploadedBoldUrl?: unknown }).uploadedBoldUrl);
      }
    }
  }

  if (Array.isArray(s.teams)) {
    for (const team of s.teams) {
      add(team?.logoUrl);
    }
  }
  if (Array.isArray(s.players)) {
    for (const player of s.players) {
      add(player?.avatarUrl);
    }
  }
  if (Array.isArray(s.fixturesScene?.rows)) {
    for (const row of s.fixturesScene.rows) {
      add(row?.teamALogoUrl);
      add(row?.teamBLogoUrl);
    }
  }
  add(s.sceneSettings?.tournamentMvp?.portraitUrl);
  if (Array.isArray(s.sceneSettings?.champions?.roster)) {
    for (const slot of s.sceneSettings.champions.roster) {
      add(slot?.avatarUrl);
    }
  }

  return Array.from(urls);
}

export interface ExtractedInlineMediaFile {
  uploadPath: string;
  mimeType: string;
  bytes: Uint8Array;
  sha256: string;
}

const INLINE_MEDIA_DATA_URL_RE = /^data:((?:image|audio)\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Finds inline `data:image/...` or `data:audio/...` Base64 URLs in a snapshot,
 * converts them into deterministic `/uploads/images/ws-<hash12>.<ext>` (or
 * `/uploads/audio/ws-<hash12>.<ext>`) paths, and returns the rewritten snapshot
 * alongside extracted binary payloads ready for cloud sync.
 */
export async function extractAndRewriteInlineDataUrls(
  snapshot: StageXDatabaseSnapshot,
): Promise<{
  snapshot: StageXDatabaseSnapshot;
  inlineFiles: Map<string, ExtractedInlineMediaFile>;
}> {
  const inlineFiles = new Map<string, ExtractedInlineMediaFile>();
  const dataUrlToPath = new Map<string, string>();

  const rewriteUrl = async (raw: unknown): Promise<string | undefined> => {
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (!trimmed.startsWith('data:')) return trimmed;
    const cached = dataUrlToPath.get(trimmed);
    if (cached) return cached;

    const match = INLINE_MEDIA_DATA_URL_RE.exec(trimmed);
    if (!match) return '';
    const mimeType = match[1].toLowerCase();
    const ext = inferExtensionFromMime(mimeType);
    if (!ext) return '';

    let bytes: Uint8Array;
    try {
      bytes = base64ToUint8Array(match[2]);
    } catch {
      return '';
    }
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_CLOUD_FILE_BYTES) {
      return '';
    }
    const sha256 = await computeSha256Hex(bytes);
    const subdir = mimeType.startsWith('audio/') ? 'audio' : 'images';
    const uploadPath = `/uploads/${subdir}/ws-${sha256.slice(0, 12)}${ext}`;
    dataUrlToPath.set(trimmed, uploadPath);
    if (!inlineFiles.has(uploadPath)) {
      inlineFiles.set(uploadPath, { uploadPath, mimeType, bytes, sha256 });
    }
    return uploadPath;
  };

  const teams = await Promise.all(
    (snapshot.teams ?? []).map(async (team) => ({
      ...team,
      logoUrl: (await rewriteUrl(team.logoUrl)) ?? team.logoUrl,
    })),
  );

  const players = await Promise.all(
    (snapshot.players ?? []).map(async (player) => {
      if (!player.avatarUrl) return player;
      const rewritten = await rewriteUrl(player.avatarUrl);
      return { ...player, avatarUrl: rewritten ?? player.avatarUrl };
    }),
  );

  const sponsorLogos = await Promise.all(
    (snapshot.branding?.sponsorLogos ?? []).map(async (logo) => ({
      ...logo,
      logoUrl: (await rewriteUrl(logo.logoUrl)) ?? logo.logoUrl,
    })),
  );

  const branding = {
    ...snapshot.branding,
    keyArtUrl: (await rewriteUrl(snapshot.branding?.keyArtUrl)) ?? snapshot.branding?.keyArtUrl,
    masterHudBgUrl:
      (await rewriteUrl(snapshot.branding?.masterHudBgUrl)) ?? snapshot.branding?.masterHudBgUrl,
    verticalRailSceneBgUrl:
      (await rewriteUrl(snapshot.branding?.verticalRailSceneBgUrl)) ??
      snapshot.branding?.verticalRailSceneBgUrl,
    trophyIconUrl:
      (await rewriteUrl(snapshot.branding?.trophyIconUrl)) ?? snapshot.branding?.trophyIconUrl,
    organizerLogoUrl:
      (await rewriteUrl(snapshot.branding?.organizerLogoUrl)) ?? snapshot.branding?.organizerLogoUrl,
    sponsorLogoUrl:
      (await rewriteUrl(snapshot.branding?.sponsorLogoUrl)) ?? snapshot.branding?.sponsorLogoUrl,
    sponsorLogos,
  };

  const audioConfig: AudioDirectorConfig | undefined = snapshot.audioConfig
    ? {
        ...snapshot.audioConfig,
        tracks: await Promise.all(
          (snapshot.audioConfig.tracks ?? []).map(async (track) => ({
            ...track,
            url: (await rewriteUrl(track.url)) ?? track.url,
          })),
        ),
      }
    : snapshot.audioConfig;

  const fixturesScene = snapshot.fixturesScene
    ? {
        ...snapshot.fixturesScene,
        rows: await Promise.all(
          (snapshot.fixturesScene.rows ?? []).map(async (row) => ({
            ...row,
            teamALogoUrl: (await rewriteUrl(row.teamALogoUrl)) ?? row.teamALogoUrl,
            teamBLogoUrl: (await rewriteUrl(row.teamBLogoUrl)) ?? row.teamBLogoUrl,
          })),
        ),
      }
    : snapshot.fixturesScene;

  const sceneSettings = snapshot.sceneSettings
    ? {
        ...snapshot.sceneSettings,
        ...(snapshot.sceneSettings.tournamentMvp
          ? {
              tournamentMvp: {
                ...snapshot.sceneSettings.tournamentMvp,
                portraitUrl:
                  (await rewriteUrl(snapshot.sceneSettings.tournamentMvp.portraitUrl)) ??
                  snapshot.sceneSettings.tournamentMvp.portraitUrl,
              },
            }
          : {}),
        ...(snapshot.sceneSettings.champions
          ? {
              champions: {
                ...snapshot.sceneSettings.champions,
                roster: await Promise.all(
                  (snapshot.sceneSettings.champions.roster ?? []).map(async (slot) => ({
                    ...slot,
                    avatarUrl: (await rewriteUrl(slot.avatarUrl)) ?? slot.avatarUrl,
                  })),
                ),
              },
            }
          : {}),
      }
    : snapshot.sceneSettings;

  return {
    snapshot: {
      ...snapshot,
      teams,
      players,
      branding,
      ...(audioConfig ? { audioConfig } : {}),
      ...(fixturesScene ? { fixturesScene } : {}),
      ...(sceneSettings ? { sceneSettings } : {}),
    },
    inlineFiles,
  };
}

/**
 * Prepares audioConfig for cloud sync: preserves all uploaded tracks, stingers,
 * chroma-key config, and phase rules while resetting ephemeral playback triggers
 * so teammates' audio hardware isn't blasted unexpectedly on pull.
 */
export function sanitizeAudioConfigForCloud(
  audioConfig: AudioDirectorConfig | undefined,
): Record<string, unknown> | null {
  if (!audioConfig || typeof audioConfig !== 'object') return null;
  const tracks = Array.isArray(audioConfig.tracks)
    ? audioConfig.tracks
        .filter((t) => t && typeof t === 'object' && typeof t.url === 'string' && !t.url.startsWith('blob:'))
        .slice(0, 100)
        .map((t) => ({
          id: String(t.id || '').slice(0, 128),
          title: String(t.title || 'Track').slice(0, 160),
          url: String(t.url || '').slice(0, 500),
          category: t.category,
          ...(typeof t.fileName === 'string' ? { fileName: t.fileName.slice(0, 180) } : {}),
          ...(typeof t.youtubeId === 'string' ? { youtubeId: t.youtubeId.slice(0, 64) } : {}),
          ...(typeof t.trackName === 'string' ? { trackName: t.trackName.slice(0, 160) } : {}),
          ...(typeof t.trackAuthor === 'string' ? { trackAuthor: t.trackAuthor.slice(0, 160) } : {}),
        }))
    : [];

  return {
    ...(Array.isArray(audioConfig.categories) ? { categories: audioConfig.categories.slice(0, 32) } : {}),
    tracks,
    activeCategory: audioConfig.activeCategory,
    loop: Boolean(audioConfig.loop),
    shuffle: Boolean(audioConfig.shuffle),
    masterVolume:
      typeof audioConfig.masterVolume === 'number' && Number.isFinite(audioConfig.masterVolume)
        ? audioConfig.masterVolume
        : 0.7,
    autoPlayPhaseTracks: audioConfig.autoPlayPhaseTracks !== false,
    autoPlayOnStartingSoon: Boolean(audioConfig.autoPlayOnStartingSoon),
    ...(typeof audioConfig.autoPlayOnPreMatch === 'boolean'
      ? { autoPlayOnPreMatch: audioConfig.autoPlayOnPreMatch }
      : {}),
    autoPlayOnWinnerScene: Boolean(audioConfig.autoPlayOnWinnerScene),
    autoPlayOnTimeout: Boolean(audioConfig.autoPlayOnTimeout),
    stingerVideoUrl:
      typeof audioConfig.stingerVideoUrl === 'string' && !audioConfig.stingerVideoUrl.startsWith('blob:')
        ? audioConfig.stingerVideoUrl.slice(0, 500)
        : '',
    stingerFileName: typeof audioConfig.stingerFileName === 'string' ? audioConfig.stingerFileName.slice(0, 160) : '',
    stingerDurationSec:
      typeof audioConfig.stingerDurationSec === 'number' && Number.isFinite(audioConfig.stingerDurationSec)
        ? audioConfig.stingerDurationSec
        : 0,
    ...(typeof audioConfig.stingerCutPointMs === 'number' && Number.isFinite(audioConfig.stingerCutPointMs)
      ? { stingerCutPointMs: audioConfig.stingerCutPointMs }
      : {}),
    stingerAutoSync: Boolean(audioConfig.stingerAutoSync),
    stingerHasAudio: Boolean(audioConfig.stingerHasAudio),
    ...(audioConfig.stingerChromaKey ? { stingerChromaKey: audioConfig.stingerChromaKey } : {}),
    pistolRoundAutoStinger: Boolean(audioConfig.pistolRoundAutoStinger),
    pistolRoundStingerMode: audioConfig.pistolRoundStingerMode ?? 'CUSTOM_STINGER',
    halftimeFormat: audioConfig.halftimeFormat ?? 'CS2_MR12',
    ...(typeof audioConfig.startRoundPoolInitialized === 'boolean'
      ? { startRoundPoolInitialized: audioConfig.startRoundPoolInitialized }
      : {}),
  };
}

export function mergeCloudAudioConfigWithLocal(
  cloudAudio: Record<string, unknown> | undefined | null,
  localAudio: AudioDirectorConfig,
): AudioDirectorConfig {
  if (!cloudAudio || typeof cloudAudio !== 'object') {
    return localAudio;
  }
  const c = cloudAudio as Partial<AudioDirectorConfig>;
  return {
    ...localAudio,
    ...(Array.isArray(c.categories) ? { categories: c.categories } : {}),
    ...(Array.isArray(c.tracks) ? { tracks: c.tracks } : {}),
    ...(c.activeCategory ? { activeCategory: c.activeCategory } : {}),
    ...(typeof c.loop === 'boolean' ? { loop: c.loop } : {}),
    ...(typeof c.shuffle === 'boolean' ? { shuffle: c.shuffle } : {}),
    ...(typeof c.masterVolume === 'number' ? { masterVolume: c.masterVolume } : {}),
    ...(typeof c.autoPlayPhaseTracks === 'boolean' ? { autoPlayPhaseTracks: c.autoPlayPhaseTracks } : {}),
    ...(typeof c.autoPlayOnStartingSoon === 'boolean' ? { autoPlayOnStartingSoon: c.autoPlayOnStartingSoon } : {}),
    ...(typeof c.autoPlayOnPreMatch === 'boolean' ? { autoPlayOnPreMatch: c.autoPlayOnPreMatch } : {}),
    ...(typeof c.autoPlayOnWinnerScene === 'boolean' ? { autoPlayOnWinnerScene: c.autoPlayOnWinnerScene } : {}),
    ...(typeof c.autoPlayOnTimeout === 'boolean' ? { autoPlayOnTimeout: c.autoPlayOnTimeout } : {}),
    ...(typeof c.stingerVideoUrl === 'string' ? { stingerVideoUrl: c.stingerVideoUrl } : {}),
    ...(typeof c.stingerFileName === 'string' ? { stingerFileName: c.stingerFileName } : {}),
    ...(typeof c.stingerDurationSec === 'number' ? { stingerDurationSec: c.stingerDurationSec } : {}),
    ...(typeof c.stingerCutPointMs === 'number' ? { stingerCutPointMs: c.stingerCutPointMs } : {}),
    ...(typeof c.stingerAutoSync === 'boolean' ? { stingerAutoSync: c.stingerAutoSync } : {}),
    ...(typeof c.stingerHasAudio === 'boolean' ? { stingerHasAudio: c.stingerHasAudio } : {}),
    ...(c.stingerChromaKey ? { stingerChromaKey: c.stingerChromaKey } : {}),
    ...(typeof c.pistolRoundAutoStinger === 'boolean' ? { pistolRoundAutoStinger: c.pistolRoundAutoStinger } : {}),
    ...(c.pistolRoundStingerMode ? { pistolRoundStingerMode: c.pistolRoundStingerMode } : {}),
    ...(c.halftimeFormat ? { halftimeFormat: c.halftimeFormat } : {}),
    ...(typeof c.startRoundPoolInitialized === 'boolean'
      ? { startRoundPoolInitialized: c.startRoundPoolInitialized }
      : {}),
    // Always preserve device-local playback/mute state
    isPlaying: false,
    muteLocalPreview: localAudio.muteLocalPreview,
    fadeOutNonce: localAudio.fadeOutNonce,
    stingerTriggerNonce: localAudio.stingerTriggerNonce,
  };
}

function readLocalFileHashCache(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_FILE_HASH_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

function writeLocalFileHashCache(cache: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(cache).slice(-500);
    window.localStorage.setItem(LOCAL_FILE_HASH_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore quota errors
  }
}

export function rememberLocalFileHashes(updates: Record<string, string>): void {
  const keys = Object.keys(updates);
  if (keys.length === 0) return;
  const cache = readLocalFileHashCache();
  for (const [uploadPath, sha256] of Object.entries(updates)) {
    cache[uploadPath] = sha256;
  }
  writeLocalFileHashCache(cache);
}

export function getRememberedLocalFileHash(uploadPath: string): string | null {
  return readLocalFileHashCache()[uploadPath] ?? null;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function mapWorkspaceFileDoc(
  workspaceId: string,
  docId: string,
  d: Record<string, unknown>,
): WorkspaceFileRecord {
  const uploadPath = typeof d.uploadPath === 'string' ? d.uploadPath : '';
  const mimeType = typeof d.mimeType === 'string' ? d.mimeType : inferMimeTypeFromPath(uploadPath);
  const rawKind = d.kind;
  const kind: WorkspaceFileKind =
    rawKind === 'image' || rawKind === 'audio' || rawKind === 'font' || rawKind === 'video' || rawKind === 'other'
      ? rawKind
      : classifyWorkspaceFileKind(uploadPath, mimeType);
  return {
    fileId: typeof d.fileId === 'string' ? d.fileId : docId,
    workspaceId: typeof d.workspaceId === 'string' ? d.workspaceId : workspaceId,
    uploadPath,
    fileName: typeof d.fileName === 'string' ? d.fileName : getBaseFileName(uploadPath),
    kind,
    mimeType,
    sizeBytes: typeof d.sizeBytes === 'number' && Number.isFinite(d.sizeBytes) ? d.sizeBytes : 0,
    sha256: typeof d.sha256 === 'string' ? d.sha256 : '',
    chunkCount: typeof d.chunkCount === 'number' && Number.isFinite(d.chunkCount) ? d.chunkCount : 1,
    uploadedByUid: typeof d.uploadedByUid === 'string' ? d.uploadedByUid : '',
    uploadedByName: typeof d.uploadedByName === 'string' ? d.uploadedByName : 'Teammate',
    createdAtMs: toMillis(d.createdAt),
    updatedAtMs: toMillis(d.updatedAt),
  };
}

export async function listWorkspaceCloudFiles(
  db: Firestore,
  workspaceId: string,
  options?: { suppressPermissionLog?: boolean },
): Promise<WorkspaceFileRecord[]> {
  const filesPath = `workspaces/${workspaceId}/files`;
  try {
    const snap = await getDocs(
      query(collection(db, 'workspaces', workspaceId, 'files'), limit(MAX_WORKSPACE_FILES_LIST)),
    );
    return snap.docs
      .map((docSnap) => mapWorkspaceFileDoc(workspaceId, docSnap.id, docSnap.data()))
      .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0) || a.fileName.localeCompare(b.fileName));
  } catch (err) {
    if (options?.suppressPermissionLog && isPermissionDeniedError(err)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.LIST, filesPath);
  }
}

export async function uploadWorkspaceFileToFirestore(
  db: Firestore,
  params: {
    workspaceId: string;
    uploadPath: string;
    mimeType: string;
    bytes: Uint8Array;
    sha256: string;
    uploadedByUid: string;
    uploadedByName: string;
    existingFile?: WorkspaceFileRecord;
  },
): Promise<WorkspaceFileRecord> {
  const normalizedPath = normalizeCloudUploadPath(params.uploadPath);
  if (!normalizedPath) {
    throw new Error(`Invalid upload path for cloud sync: ${params.uploadPath}`);
  }
  if (params.bytes.byteLength <= 0 || params.bytes.byteLength > MAX_CLOUD_FILE_BYTES) {
    throw new Error(`File "${getBaseFileName(normalizedPath)}" exceeds the 15 MB cloud file limit.`);
  }

  const fileId = await computeWorkspaceFileId(normalizedPath);
  const dataBase64 = uint8ArrayToBase64(params.bytes);
  const chunks = splitBase64IntoChunks(dataBase64, MAX_CLOUD_CHUNK_BASE64_CHARS);
  if (chunks.length === 0 || chunks.length > MAX_CLOUD_CHUNKS) {
    throw new Error(`File "${getBaseFileName(normalizedPath)}" exceeds maximum chunk limit.`);
  }

  const fileName = getBaseFileName(normalizedPath);
  const mimeType = (params.mimeType || inferMimeTypeFromPath(normalizedPath)).slice(0, 120);
  const kind = classifyWorkspaceFileKind(normalizedPath, mimeType);
  const uploadedByName = (params.uploadedByName || 'Producer').trim().slice(0, 80) || 'Producer';

  // 1. Write chunks first so manifest update points atomically to completed chunks
  const prevChunkCount = params.existingFile?.chunkCount ?? 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunkId = `c${i}`;
    const chunkPath = `workspaces/${params.workspaceId}/files/${fileId}/chunks/${chunkId}`;
    const chunkRef = doc(db, 'workspaces', params.workspaceId, 'files', fileId, 'chunks', chunkId);
    try {
      if (i < prevChunkCount) {
        await updateDoc(chunkRef, {
          dataBase64: chunks[i],
          sha256: params.sha256,
          uploadedByUid: params.uploadedByUid,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(chunkRef, {
          chunkId,
          fileId,
          workspaceId: params.workspaceId,
          chunkIndex: i,
          dataBase64: chunks[i],
          sha256: params.sha256,
          uploadedByUid: params.uploadedByUid,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      // Fallback: if updateDoc failed with not-found because chunk was missing, create it
      const msg = err instanceof Error ? err.message : String(err);
      if (i < prevChunkCount && /not-found|no document to update/i.test(msg)) {
        try {
          await setDoc(chunkRef, {
            chunkId,
            fileId,
            workspaceId: params.workspaceId,
            chunkIndex: i,
            dataBase64: chunks[i],
            sha256: params.sha256,
            uploadedByUid: params.uploadedByUid,
            updatedAt: serverTimestamp(),
          });
        } catch (retryErr) {
          handleFirestoreError(retryErr, OperationType.WRITE, chunkPath);
        }
      } else {
        handleFirestoreError(err, OperationType.WRITE, chunkPath);
      }
    }
  }

  // Delete stale trailing chunks if the updated file shrank
  for (let staleIdx = chunks.length; staleIdx < prevChunkCount; staleIdx += 1) {
    const chunkId = `c${staleIdx}`;
    try {
      await deleteDoc(
        doc(db, 'workspaces', params.workspaceId, 'files', fileId, 'chunks', chunkId),
      );
    } catch {
      // Best-effort cleanup of stale tail chunks
    }
  }

  // 2. Write or update the manifest doc last
  const manifestPath = `workspaces/${params.workspaceId}/files/${fileId}`;
  const manifestRef = doc(db, 'workspaces', params.workspaceId, 'files', fileId);
  try {
    if (params.existingFile) {
      await updateDoc(manifestRef, {
        fileName,
        kind,
        mimeType,
        sizeBytes: params.bytes.byteLength,
        sha256: params.sha256,
        chunkCount: chunks.length,
        uploadedByUid: params.uploadedByUid,
        uploadedByName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(manifestRef, {
        fileId,
        workspaceId: params.workspaceId,
        uploadPath: normalizedPath,
        fileName,
        kind,
        mimeType,
        sizeBytes: params.bytes.byteLength,
        sha256: params.sha256,
        chunkCount: chunks.length,
        uploadedByUid: params.uploadedByUid,
        uploadedByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, manifestPath);
  }

  const nowMs = Date.now();
  return {
    fileId,
    workspaceId: params.workspaceId,
    uploadPath: normalizedPath,
    fileName,
    kind,
    mimeType,
    sizeBytes: params.bytes.byteLength,
    sha256: params.sha256,
    chunkCount: chunks.length,
    uploadedByUid: params.uploadedByUid,
    uploadedByName,
    createdAtMs: params.existingFile?.createdAtMs ?? nowMs,
    updatedAtMs: nowMs,
  };
}

export async function downloadWorkspaceFileFromFirestore(
  db: Firestore,
  workspaceId: string,
  file: WorkspaceFileRecord,
): Promise<BundledUploadFile | null> {
  const chunksPath = `workspaces/${workspaceId}/files/${file.fileId}/chunks`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'workspaces', workspaceId, 'files', file.fileId, 'chunks'),
        limit(MAX_CLOUD_CHUNKS),
      ),
    );
    const rawChunks = snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          chunkIndex: typeof d.chunkIndex === 'number' ? d.chunkIndex : -1,
          dataBase64: typeof d.dataBase64 === 'string' ? d.dataBase64 : '',
          sha256: typeof d.sha256 === 'string' ? d.sha256 : '',
        };
      })
      .filter((c) => !file.sha256 || !c.sha256 || c.sha256 === file.sha256);

    const dataBase64 = joinBase64Chunks(rawChunks, file.chunkCount);
    if (!dataBase64) return null;

    return {
      mimeType: file.mimeType || inferMimeTypeFromPath(file.uploadPath),
      dataBase64,
      sizeBytes: file.sizeBytes,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, chunksPath);
  }
}

export async function deleteWorkspaceFileFromFirestore(
  db: Firestore,
  workspaceId: string,
  fileId: string,
): Promise<void> {
  const chunksPath = `workspaces/${workspaceId}/files/${fileId}/chunks`;
  try {
    const chunkSnap = await getDocs(
      query(
        collection(db, 'workspaces', workspaceId, 'files', fileId, 'chunks'),
        limit(MAX_CLOUD_CHUNKS),
      ),
    );
    for (const chunkDoc of chunkSnap.docs) {
      await deleteDoc(chunkDoc.ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, chunksPath);
  }

  const filePath = `workspaces/${workspaceId}/files/${fileId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'files', fileId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, filePath);
  }
}

function resolveLocalOrigin(baseUrl?: string): string {
  if (baseUrl && baseUrl.trim()) return baseUrl.trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return 'http://127.0.0.1:3000';
}

export async function syncLocalFilesToWorkspaceCloud(
  db: Firestore,
  params: {
    workspaceId: string;
    snapshot: StageXDatabaseSnapshot;
    inlineFiles?: Map<string, ExtractedInlineMediaFile>;
    uploadedByUid: string;
    uploadedByName: string;
    localOrigin?: string;
    existingCloudFiles?: WorkspaceFileRecord[];
    onProgress?: (progress: WorkspaceFileSyncProgress) => void;
  },
): Promise<WorkspaceFileUploadSummary> {
  const origin = resolveLocalOrigin(params.localOrigin);
  const uploadUrls = collectSnapshotUploadUrlsForCloud(params.snapshot);
  const existingList =
    params.existingCloudFiles ?? (await listWorkspaceCloudFiles(db, params.workspaceId));
  const existingById = new Map<string, WorkspaceFileRecord>();
  for (const item of existingList) {
    existingById.set(item.fileId, item);
  }

  let uploaded = 0;
  let unchanged = 0;
  const skippedTooLarge: string[] = [];
  const skippedUnreachable: string[] = [];
  const uploadedHashes: Record<string, string> = {};
  const totalReferenced = uploadUrls.length;

  for (let idx = 0; idx < uploadUrls.length; idx += 1) {
    const uploadPath = uploadUrls[idx];
    const fileName = getBaseFileName(uploadPath);
    params.onProgress?.({
      phase: 'uploading',
      current: idx + 1,
      total: totalReferenced,
      fileName,
    });

    const fileId = await computeWorkspaceFileId(uploadPath);
    const existing = existingById.get(fileId);

    let bytes: Uint8Array | null = null;
    let mimeType = inferMimeTypeFromPath(uploadPath);
    let sha256 = '';

    const inlineEntry = params.inlineFiles?.get(uploadPath);
    if (inlineEntry) {
      bytes = inlineEntry.bytes;
      mimeType = inlineEntry.mimeType;
      sha256 = inlineEntry.sha256;
    } else {
      try {
        const res = await fetch(`${origin}${uploadPath}`);
        if (!res.ok) {
          skippedUnreachable.push(uploadPath);
          continue;
        }
        const contentType = res.headers.get('content-type');
        if (contentType && contentType.includes('/') && !contentType.includes('text/html')) {
          mimeType = contentType.split(';', 1)[0].trim();
        }
        const buf = await res.arrayBuffer();
        bytes = new Uint8Array(buf);
      } catch {
        skippedUnreachable.push(uploadPath);
        continue;
      }
    }

    if (!bytes || bytes.byteLength === 0) {
      skippedUnreachable.push(uploadPath);
      continue;
    }
    if (bytes.byteLength > MAX_CLOUD_FILE_BYTES) {
      skippedTooLarge.push(fileName);
      continue;
    }

    if (!sha256) {
      sha256 = await computeSha256Hex(bytes);
    }
    uploadedHashes[uploadPath] = sha256;

    // Delta deduplication: skip unchanged files (0 Firestore writes!)
    if (existing && existing.sha256 === sha256 && existing.sizeBytes === bytes.byteLength) {
      unchanged += 1;
      continue;
    }

    const saved = await uploadWorkspaceFileToFirestore(db, {
      workspaceId: params.workspaceId,
      uploadPath,
      mimeType,
      bytes,
      sha256,
      uploadedByUid: params.uploadedByUid,
      uploadedByName: params.uploadedByName,
      existingFile: existing,
    });
    existingById.set(saved.fileId, saved);
    uploaded += 1;
  }

  rememberLocalFileHashes(uploadedHashes);

  const syncedFiles = Array.from(existingById.values()).sort(
    (a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0) || a.fileName.localeCompare(b.fileName),
  );

  return {
    totalReferenced,
    uploaded,
    unchanged,
    skippedTooLarge,
    skippedUnreachable,
    syncedFiles,
  };
}

async function doesLocalFileExist(origin: string, uploadPath: string): Promise<boolean> {
  try {
    const res = await fetch(`${origin}${uploadPath}`, { method: 'HEAD' });
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    // Guard against SPA fallback returning index.html on missing /uploads/ file
    if (ct.includes('text/html')) return false;
    return true;
  } catch {
    return false;
  }
}

export async function downloadMissingWorkspaceFilesForLocal(
  db: Firestore,
  params: {
    workspaceId: string;
    referencedPaths?: string[];
    cloudFiles?: WorkspaceFileRecord[];
    localOrigin?: string;
    forceAll?: boolean;
    onProgress?: (progress: WorkspaceFileSyncProgress) => void;
  },
): Promise<WorkspaceFileDownloadSummary> {
  const origin = resolveLocalOrigin(params.localOrigin);
  const allCloudFiles =
    params.cloudFiles ?? (await listWorkspaceCloudFiles(db, params.workspaceId));

  const wantedSet =
    params.referencedPaths && params.referencedPaths.length > 0
      ? new Set(
          params.referencedPaths
            .map((p) => normalizeCloudUploadPath(p))
            .filter((p): p is string => Boolean(p)),
        )
      : null;

  const targetFiles = wantedSet
    ? allCloudFiles.filter((f) => wantedSet.has(f.uploadPath))
    : allCloudFiles;

  const bundledFiles: Record<string, BundledUploadFile> = {};
  const downloadedHashes: Record<string, string> = {};
  const failed: string[] = [];
  let downloaded = 0;
  let cached = 0;

  for (let i = 0; i < targetFiles.length; i += 1) {
    const file = targetFiles[i];
    params.onProgress?.({
      phase: 'downloading',
      current: i + 1,
      total: targetFiles.length,
      fileName: file.fileName,
    });

    if (!params.forceAll) {
      const rememberedHash = getRememberedLocalFileHash(file.uploadPath);
      if (rememberedHash && rememberedHash === file.sha256) {
        const existsLocally = await doesLocalFileExist(origin, file.uploadPath);
        if (existsLocally) {
          cached += 1;
          continue;
        }
      }
    }

    try {
      const bundle = await downloadWorkspaceFileFromFirestore(db, params.workspaceId, file);
      if (!bundle) {
        failed.push(file.fileName);
        continue;
      }
      bundledFiles[file.uploadPath] = bundle;
      downloadedHashes[file.uploadPath] = file.sha256;
      downloaded += 1;
    } catch {
      failed.push(file.fileName);
    }
  }

  return {
    downloaded,
    cached,
    failed,
    bundledFiles,
    downloadedHashes,
  };
}
