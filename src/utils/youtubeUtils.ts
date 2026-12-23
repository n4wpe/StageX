/**
 * StageX YouTube URL Parsing & Embed Generator
 * Supports:
 * - standard watch links: https://www.youtube.com/watch?v=VIDEO_ID
 * - short youtu.be links: https://youtu.be/VIDEO_ID
 * - /shorts/ links: https://www.youtube.com/shorts/VIDEO_ID
 * - /embed/ links: https://www.youtube.com/embed/VIDEO_ID
 */

export function parseYouTubeId(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Pattern for YouTube 11-char video IDs
  // 1. youtu.be/XXXXXXXXXXX
  const shortMatch = trimmed.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/i);
  if (shortMatch) return shortMatch[1];

  // 2. youtube.com/shorts/XXXXXXXXXXX
  const shortsMatch = trimmed.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/i);
  if (shortsMatch) return shortsMatch[1];

  // 3. youtube.com/watch?v=XXXXXXXXXXX
  const watchMatch = trimmed.match(/[?&]v=([a-zA-Z0-9_-]{11})/i);
  if (watchMatch) return watchMatch[1];

  // 4. youtube.com/embed/XXXXXXXXXXX
  const embedMatch = trimmed.match(/youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]{11})/i);
  if (embedMatch) return embedMatch[1];

  // 5. Raw 11-character video ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function isYouTubeUrl(url: string): boolean {
  return parseYouTubeId(url) !== null;
}

export function getYouTubeThumbnailUrl(videoId: string): string {
  return `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;
}

export function getYouTubeEmbedUrl(
  videoId: string,
  options: {
    autoplay?: boolean;
    mute?: boolean;
    loop?: boolean;
    controls?: boolean;
    enablejsapi?: boolean;
  } = {},
): string {
  const {
    autoplay = true,
    mute = true,
    loop = true,
    controls = false,
    enablejsapi = true,
  } = options;

  const params = new URLSearchParams({
    autoplay: autoplay ? '1' : '0',
    mute: mute ? '1' : '0',
    controls: controls ? '1' : '0',
    disablekb: '1',
    fs: '0',
    modestbranding: '1',
    rel: '0',
    iv_load_policy: '3',
    playsinline: '1',
    enablejsapi: enablejsapi ? '1' : '0',
    origin: typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000',
  });

  if (loop) {
    params.set('loop', '1');
    params.set('playlist', videoId);
  }

  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}
