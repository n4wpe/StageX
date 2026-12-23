/**
 * Strict YouTube URL validation, canonicalization, audio-URL detection,
 * and client helper for StageX's automatic YouTube-to-Audio pipeline.
 */

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const AUDIO_FILE_EXT_RE = /\.(mp3|m4a|wav|ogg|aac|flac|opus)(?:[?#]|$)/i;
const VIDEO_FILE_EXT_RE = /\.(mp4|webm|mov|m4v|gif)(?:[?#]|$)/i;

export interface YouTubeAudioConversionSuccess {
  ok: true;
  url: string;
  filename: string;
  title: string;
  author: string;
  durationSec: number;
  engine: 'youtubei.js' | 'yt-dlp' | 'ytdl-core';
}

export interface YouTubeAudioConversionFailure {
  ok: false;
  error: string;
}

export type YouTubeAudioConversionResponse =
  | YouTubeAudioConversionSuccess
  | YouTubeAudioConversionFailure;

export type YouTubeVideoConversionResponse = YouTubeAudioConversionResponse;

function normalizeCandidateInput(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  // Reject control chars, whitespace, or flag-style strings
  if (/[\r\n\t\0]/.test(trimmed) || trimmed.startsWith('-')) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return null;
}

/**
 * Returns true if the input targets a YouTube hostname (even if the video ID is malformed),
 * allowing UI forms to intercept YouTube links rather than saving unplayable watch URLs.
 */
export function isYouTubeUrl(rawUrl: string): boolean {
  const normalized = normalizeCandidateInput(rawUrl);
  if (!normalized) return false;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return ALLOWED_YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Strictly validates a YouTube URL and extracts its 11-character video ID.
 * Only allows canonical YouTube hostnames over http/https with no credentials or custom ports.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  const normalized = normalizeCandidateInput(rawUrl);
  if (!normalized) return null;

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') return null;

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) return null;

  let candidateId: string | null = null;
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    candidateId = segments[0] ?? null;
  } else {
    const first = (segments[0] ?? '').toLowerCase();
    if (first === 'watch' || segments.length === 0) {
      candidateId = parsed.searchParams.get('v');
    } else if (
      (first === 'shorts' || first === 'embed' || first === 'live' || first === 'v') &&
      segments[1]
    ) {
      candidateId = segments[1];
    }
  }

  if (!candidateId || !YOUTUBE_VIDEO_ID_RE.test(candidateId)) {
    return null;
  }

  return candidateId;
}

/**
 * Reconstructs a safe canonical YouTube watch URL from a validated video ID,
 * stripping arbitrary query parameters, shell metacharacters, and untrusted paths.
 */
export function buildCanonicalYouTubeUrl(rawUrl: string): string | null {
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) return null;
  return `https://www.youtube.com/watch?v=${videoId}`;
}

/**
 * Returns true if the URL points to a native browser-playable audio file extension.
 */
export function isAudioFileUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  return AUDIO_FILE_EXT_RE.test(rawUrl.trim());
}

/**
 * Returns true if the URL points to a native browser-playable video/GIF file extension.
 */
export function isVideoFileUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  return VIDEO_FILE_EXT_RE.test(rawUrl.trim());
}

/**
 * Sanitizes a track title into a safe ASCII filename slug.
 */
export function sanitizeAudioSlug(rawTitle: string, fallback = 'youtube-track'): string {
  const slug = (rawTitle || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return slug || fallback;
}

function resolveApiBaseUrl(overrideBaseUrl?: string): string {
  const trimmed = (overrideBaseUrl ?? '').trim().replace(/\/+$/, '');
  if (trimmed) return trimmed;
  if (typeof window === 'undefined') return '';
  const { protocol, hostname, port } = window.location;
  if (port === '5173') {
    return `${protocol}//${hostname}:3000`;
  }
  if (port === '3000') {
    return `${protocol}//${hostname}:${port}`;
  }
  return '';
}

async function postYouTubeMediaRequest(
  endpoint: string,
  canonicalUrl: string,
  defaultTitle: string,
  mediaLabel: 'audio' | 'video',
): Promise<{ result: YouTubeAudioConversionResponse; receivedHtml: boolean }> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: canonicalUrl }),
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text().catch(() => '');
  const trimmedText = rawText.trim();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmedText.startsWith('<!DOCTYPE') ||
    trimmedText.startsWith('<!doctype') ||
    trimmedText.startsWith('<html');

  let payload: {
    ok?: boolean;
    url?: string;
    filename?: string;
    title?: string;
    author?: string;
    durationSec?: number;
    engine?: string;
    error?: string;
  } = {};
  if (trimmedText && !looksLikeHtml) {
    try {
      const parsed = JSON.parse(trimmedText);
      if (parsed && typeof parsed === 'object') {
        payload = parsed;
      }
    } catch {
      payload = {};
    }
  }

  if (!response.ok || payload.ok !== true || typeof payload.url !== 'string') {
    const serverErr = typeof payload.error === 'string' && payload.error.trim() ? payload.error.trim() : '';
    const fallbackErr = looksLikeHtml
      ? `StageX ${mediaLabel} endpoint returned HTML instead of JSON (HTTP ${response.status}). Restart the StageX server or upload the ${mediaLabel} file directly.`
      : `YouTube ${mediaLabel} conversion failed (HTTP ${response.status}).`;
    return {
      receivedHtml: looksLikeHtml,
      result: {
        ok: false,
        error: serverErr || fallbackErr,
      },
    };
  }

  return {
    receivedHtml: false,
    result: {
      ok: true,
      url: payload.url,
      filename: typeof payload.filename === 'string' ? payload.filename : '',
      title:
        typeof payload.title === 'string' && payload.title.trim()
          ? payload.title.trim()
          : defaultTitle,
      author: typeof payload.author === 'string' ? payload.author.trim() : '',
      durationSec: Number.isFinite(payload.durationSec) ? Number(payload.durationSec) : 0,
      engine:
        payload.engine === 'youtubei.js'
          ? 'youtubei.js'
          : payload.engine === 'yt-dlp'
          ? 'yt-dlp'
          : 'ytdl-core',
    },
  };
}

async function convertYouTubeMedia(
  endpointPath: '/api/audio/from-youtube' | '/api/video/from-youtube',
  rawUrl: string,
  defaultTitle: string,
  mediaLabel: 'audio' | 'video',
  apiBaseUrl?: string,
): Promise<YouTubeAudioConversionResponse> {
  const canonicalUrl = buildCanonicalYouTubeUrl(rawUrl);
  if (!canonicalUrl) {
    return {
      ok: false,
      error: 'Invalid YouTube URL. Paste a valid youtube.com or youtu.be video link.',
    };
  }

  const baseUrl = resolveApiBaseUrl(apiBaseUrl);
  const endpoint = `${baseUrl}${endpointPath}`;

  try {
    const primary = await postYouTubeMediaRequest(endpoint, canonicalUrl, defaultTitle, mediaLabel);
    if (
      primary.receivedHtml &&
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.location.protocol === 'file:')
    ) {
      const localFallback = `http://127.0.0.1:3000${endpointPath}`;
      if (localFallback !== endpoint) {
        try {
          const retry = await postYouTubeMediaRequest(
            localFallback,
            canonicalUrl,
            defaultTitle,
            mediaLabel,
          );
          if (retry.result.ok || !retry.receivedHtml) {
            return retry.result;
          }
        } catch {
          // Return primary diagnostic below
        }
      }
    }
    return primary.result;
  } catch {
    return {
      ok: false,
      error: `Could not reach the StageX server to convert YouTube ${mediaLabel}. Verify the server is running and online.`,
    };
  }
}

/**
 * Calls the StageX backend `POST /api/audio/from-youtube` endpoint to extract
 * a YouTube video's audio into a local `/uploads/audio/<file>` asset.
 */
export async function convertYouTubeToAudio(
  rawUrl: string,
  apiBaseUrl?: string,
): Promise<YouTubeAudioConversionResponse> {
  return convertYouTubeMedia('/api/audio/from-youtube', rawUrl, 'YouTube Audio', 'audio', apiBaseUrl);
}

/**
 * Calls the StageX backend `POST /api/video/from-youtube` endpoint to extract
 * a YouTube video (e.g., green-screen VFX) into a local `/uploads/video/<file>` MP4 asset.
 */
export async function convertYouTubeToVideo(
  rawUrl: string,
  apiBaseUrl?: string,
): Promise<YouTubeVideoConversionResponse> {
  return convertYouTubeMedia('/api/video/from-youtube', rawUrl, 'YouTube Video VFX', 'video', apiBaseUrl);
}
