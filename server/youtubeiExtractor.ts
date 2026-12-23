/**
 * Pure Node.js YouTube Audio & Video Extractor powered by `youtubei.js`.
 * Zero external binaries (no yt-dlp, Python, or ffmpeg required).
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { Innertube, Log, Platform, UniversalCache } from 'youtubei.js';
import type { Types as YoutubeiTypes } from 'youtubei.js';

export type YouTubeMediaKind = 'audio' | 'video';
export type YouTubeEngineName = 'youtubei.js' | 'yt-dlp' | 'ytdl-core';

export interface ExtractedYouTubeMedia {
  filename: string;
  url: string;
  title: string;
  author: string;
  durationSec: number;
  engine: YouTubeEngineName;
}

export interface YouTubeFormatLike {
  itag: number;
  mime_type?: string;
  bitrate?: number;
  width?: number;
  height?: number;
  has_audio?: boolean;
  has_video?: boolean;
  has_text?: boolean;
  content_length?: number;
  audio_quality?: string;
  is_original?: boolean;
  is_descriptive?: boolean;
  is_dubbed?: boolean;
  is_type_otf?: boolean;
  drm_families?: string[];
}

export interface YoutubeiExtractOptions {
  videoId: string;
  targetDir: string;
  publicUrlPrefix: '/uploads/audio' | '/uploads/video';
  maxBytes: number;
  timeoutMs: number;
  slugify: (rawTitle: string, fallback?: string) => string;
}

const YOUTUBEI_CLIENT_FALLBACK_ORDER: YoutubeiTypes.InnerTubeClient[] = [
  'WEB',
  'TV',
  'ANDROID',
  'IOS',
];

let evaluatorConfigured = false;
let innertubeInstancePromise: Promise<Innertube> | null = null;

function ensureYoutubeiPlatformConfigured(): void {
  if (evaluatorConfigured) return;
  evaluatorConfigured = true;

  try {
    Log.setLevel(Log.Level.ERROR);
  } catch {
    // ignore logger config issues
  }

  // youtubei.js v18+ intentionally delegates player signature/nsig evaluation
  // to Platform.shim.eval. Run the extracted script inside a tightly scoped
  // node:vm context with zero access to Node built-ins, fs, or process.
  Platform.shim.eval = (data, env) => {
    const output = typeof data?.output === 'string' ? data.output : '';
    if (!output) return undefined;

    const sandbox = vm.createContext({
      n: typeof env?.n === 'string' ? env.n : undefined,
      sig: typeof env?.sig === 'string' ? env.sig : undefined,
      sp: typeof env?.sp === 'string' ? env.sp : undefined,
      URL,
      URLSearchParams,
      encodeURIComponent,
      decodeURIComponent,
      Math,
      Date,
      Number,
      String,
      Array,
      Object,
      RegExp,
      Error,
      JSON,
      parseInt,
      parseFloat,
      isNaN,
      isFinite,
      Uint8Array,
      ArrayBuffer,
      Int32Array,
      Uint32Array,
      Float64Array,
      TextEncoder,
      TextDecoder,
      atob,
      btoa,
    });

    const wrappedScript = `(function() {\n${output}\n})()`;
    const evaluated = vm.runInContext(wrappedScript, sandbox, {
      timeout: 2500,
    });
    if (evaluated && typeof evaluated === 'object') {
      return evaluated as Record<string, unknown>;
    }
    return undefined;
  };
}

async function getInnertubeClient(): Promise<Innertube> {
  ensureYoutubeiPlatformConfigured();
  if (!innertubeInstancePromise) {
    innertubeInstancePromise = Innertube.create({
      cache: new UniversalCache(false),
      retrieve_player: true,
      enable_session_cache: true,
      lang: 'en',
      location: 'US',
    }).catch((err) => {
      innertubeInstancePromise = null;
      throw err;
    });
  }
  return innertubeInstancePromise;
}

export function isFormatDownloadable(format: YouTubeFormatLike, maxBytes: number): boolean {
  if (!format || typeof format.itag !== 'number') return false;
  if (format.is_type_otf) return false;
  if (Array.isArray(format.drm_families) && format.drm_families.length > 0) return false;
  if (
    typeof format.content_length === 'number' &&
    Number.isFinite(format.content_length) &&
    format.content_length > maxBytes
  ) {
    return false;
  }
  return true;
}

export function extensionFromMimeType(mimeType: string | undefined, kind: YouTubeMediaKind): string {
  const lower = (mimeType ?? '').toLowerCase();
  if (kind === 'audio') {
    if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('mp4a')) return '.m4a';
    if (lower.includes('webm')) return '.webm';
    if (lower.includes('ogg') || lower.includes('opus')) return '.ogg';
    return '.m4a';
  }
  if (lower.includes('webm')) return '.webm';
  if (lower.includes('quicktime') || lower.includes('mov')) return '.mov';
  return '.mp4';
}

export function selectBestYouTubeAudioFormat<T extends YouTubeFormatLike>(
  formats: T[],
  maxBytes: number,
): T | null {
  const candidates = formats.filter((f) => f.has_audio && isFormatDownloadable(f, maxBytes));
  if (candidates.length === 0) return null;

  const isMp4Audio = (f: T) => {
    const mime = (f.mime_type ?? '').toLowerCase();
    return mime.includes('mp4') || mime.includes('m4a') || mime.includes('mp4a');
  };

  const scoreAudio = (f: T): number => {
    let score = 0;
    if (!f.has_video && !f.has_text) score += 100_000_000;
    if (!f.is_dubbed && !f.is_descriptive) score += 10_000_000;
    if (f.is_original !== false) score += 5_000_000;
    if (isMp4Audio(f)) score += 1_000_000;
    else if ((f.mime_type ?? '').toLowerCase().includes('webm')) score += 500_000;
    const bitrate = Number.isFinite(f.bitrate) ? Number(f.bitrate) : 0;
    // For audio-only, prefer higher bitrate (cap around 320 kbps); for muxed fallback, prefer smaller video.
    if (!f.has_video) {
      score += Math.min(bitrate, 500_000);
    } else {
      score += Math.max(0, 500_000 - Math.min(bitrate, 500_000));
    }
    return score;
  };

  const sorted = [...candidates].sort((a, b) => scoreAudio(b) - scoreAudio(a));
  return sorted[0] ?? null;
}

export function selectBestYouTubeVideoFormat<T extends YouTubeFormatLike>(
  formats: T[],
  maxBytes: number,
): T | null {
  const candidates = formats.filter((f) => f.has_video && isFormatDownloadable(f, maxBytes));
  if (candidates.length === 0) return null;

  const scoreVideo = (f: T): number => {
    let score = 0;
    const mime = (f.mime_type ?? '').toLowerCase();
    const height = Number.isFinite(f.height) ? Number(f.height) : 0;
    if (f.has_audio) score += 100_000_000;
    if (mime.includes('mp4')) score += 10_000_000;
    if (height > 0 && height <= 720) {
      score += 1_000_000 + height * 100;
    } else if (height > 720) {
      score += Math.max(0, 500_000 - height * 10);
    }
    const bitrate = Number.isFinite(f.bitrate) ? Number(f.bitrate) : 0;
    score += Math.min(Math.round(bitrate / 1000), 10_000);
    return score;
  };

  const sorted = [...candidates].sort((a, b) => scoreVideo(b) - scoreVideo(a));
  return sorted[0] ?? null;
}

function isPathConfined(baseDir: string, candidatePath: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(candidatePath);
  return resolvedTarget.startsWith(`${resolvedBase}${path.sep}`);
}

export async function streamWebReadableToFileWithLimit(params: {
  stream: ReadableStream<Uint8Array>;
  targetDir: string;
  targetPath: string;
  maxBytes: number;
  signal: AbortSignal;
  kind: YouTubeMediaKind;
}): Promise<number> {
  const { stream, targetDir, targetPath, maxBytes, signal, kind } = params;
  if (!isPathConfined(targetDir, targetPath)) {
    throw new Error(`Invalid target ${kind} path.`);
  }

  let downloadedBytes = 0;
  const label = kind === 'video' ? 'Video' : 'Audio';
  const sizeLimitMb = Math.round(maxBytes / (1024 * 1024));
  const sizeGuard = new Transform({
    transform(chunk, _encoding, callback) {
      downloadedBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
      if (downloadedBytes > maxBytes) {
        callback(new Error(`${label} stream exceeds ${sizeLimitMb} MB limit (oversize).`));
        return;
      }
      callback(null, chunk);
    },
  });

  const nodeReadable = Readable.fromWeb(stream as unknown as NodeWebReadableStream<Uint8Array>);
  const destStream = fs.createWriteStream(targetPath, { flags: 'wx' });

  try {
    await pipeline(nodeReadable, sizeGuard, destStream, { signal });
    const stat = fs.statSync(targetPath);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error(`Downloaded ${kind} stream was empty.`);
    }
    return stat.size;
  } catch (err) {
    try {
      await stream.cancel().catch(() => undefined);
    } catch {
      // ignore cancel errors
    }
    try {
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    } catch {
      // ignore cleanup errors
    }
    throw err;
  }
}

async function extractWithYoutubei(
  kind: YouTubeMediaKind,
  options: YoutubeiExtractOptions,
): Promise<ExtractedYouTubeMedia> {
  const { videoId, targetDir, publicUrlPrefix, maxBytes, timeoutMs, slugify } = options;
  fs.mkdirSync(targetDir, { recursive: true });

  const innertube = await getInnertubeClient();
  let lastErr: unknown = null;

  for (const client of YOUTUBEI_CLIENT_FALLBACK_ORDER) {
    const abortController = new AbortController();
    const timeoutHandle = setTimeout(() => abortController.abort(), timeoutMs);
    let targetPath: string | null = null;

    try {
      const info = await innertube.getBasicInfo(videoId, { client });
      const playStatus = info.playability_status?.status;
      const playReason = info.playability_status?.reason ?? '';

      if (info.basic_info?.is_live && !info.basic_info?.duration) {
        throw new Error('Live stream cannot be converted.');
      }
      if (playStatus === 'LOGIN_REQUIRED') {
        throw new Error(playReason || 'Video requires sign-in or age confirmation.');
      }
      if (playStatus === 'ERROR' || playStatus === 'UNPLAYABLE') {
        throw new Error(playReason || 'Video is unplayable or unavailable.');
      }

      const rawFormats = [
        ...(info.streaming_data?.formats ?? []),
        ...(info.streaming_data?.adaptive_formats ?? []),
      ];

      if (rawFormats.length === 0) {
        throw new Error(`No streaming formats returned by InnerTube client ${client}.`);
      }

      const chosenFormat =
        kind === 'audio'
          ? selectBestYouTubeAudioFormat(rawFormats, maxBytes)
          : selectBestYouTubeVideoFormat(rawFormats, maxBytes);

      if (!chosenFormat) {
        const sizeLabel = Math.round(maxBytes / (1024 * 1024));
        const hasTypeAtAll = rawFormats.some((f) =>
          kind === 'audio' ? Boolean(f.has_audio) : Boolean(f.has_video),
        );
        if (hasTypeAtAll) {
          throw new Error(
            `${kind === 'video' ? 'Video' : 'Audio'} stream exceeds ${sizeLabel} MB limit (oversize).`,
          );
        }
        throw new Error(`No playable ${kind} format available for this video.`);
      }

      const safeExt = extensionFromMimeType(chosenFormat.mime_type, kind);
      const rawTitle = (info.basic_info?.title || `YouTube ${videoId}`).trim();
      const author = (info.basic_info?.author || '').trim();
      const durationSec = Math.max(0, Math.round(Number(info.basic_info?.duration) || 0));
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const fallbackSlug = kind === 'video' ? 'youtube-vfx' : 'youtube';
      const filename = `${slugify(rawTitle, fallbackSlug)}-${videoId}-${stamp}${safeExt}`;
      targetPath = path.resolve(targetDir, filename);

      // Chunked download (type: 'audio' | 'video') requires known content_length in youtubei.js
      // FormatUtils.download; fall back to single GET ('video+audio' with exact itag) when missing.
      const downloadType: 'audio' | 'video' | 'video+audio' =
        chosenFormat.has_video && chosenFormat.has_audio
          ? 'video+audio'
          : !chosenFormat.content_length
          ? 'video+audio'
          : chosenFormat.has_video
          ? 'video'
          : 'audio';

      const webStream = await info.download({
        itag: chosenFormat.itag,
        type: downloadType,
        format: 'any',
      });

      await streamWebReadableToFileWithLimit({
        stream: webStream,
        targetDir,
        targetPath,
        maxBytes,
        signal: abortController.signal,
        kind,
      });

      return {
        filename,
        url: `${publicUrlPrefix}/${encodeURIComponent(filename)}`,
        title: rawTitle,
        author,
        durationSec,
        engine: 'youtubei.js',
      };
    } catch (err) {
      lastErr = err;
      if (targetPath && fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {
          // ignore cleanup failure
        }
      }
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      // Hard terminal video restrictions should stop immediately without cycling every client
      if (msg.includes('live stream') || msg.includes('oversize')) {
        throw err;
      }
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(`youtubei.js failed to extract ${kind} for ${videoId}.`);
}

export async function convertAudioWithYoutubei(
  options: Omit<YoutubeiExtractOptions, 'publicUrlPrefix'>,
): Promise<ExtractedYouTubeMedia> {
  return extractWithYoutubei('audio', {
    ...options,
    publicUrlPrefix: '/uploads/audio',
  });
}

export async function convertVideoWithYoutubei(
  options: Omit<YoutubeiExtractOptions, 'publicUrlPrefix'>,
): Promise<ExtractedYouTubeMedia> {
  return extractWithYoutubei('video', {
    ...options,
    publicUrlPrefix: '/uploads/video',
  });
}
