import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalYouTubeUrl,
  convertYouTubeToAudio,
  convertYouTubeToVideo,
  extractYouTubeVideoId,
  isAudioFileUrl,
  isVideoFileUrl,
  isYouTubeUrl,
  sanitizeAudioSlug,
} from './youtubeAudio';

test('extractYouTubeVideoId accepts standard watch, short, shorts, embed, live, and music YouTube URLs', () => {
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'dQw4w9WgXcQ',
  );
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=Q7qRh-PE3AM'),
    'Q7qRh-PE3AM',
  );
  assert.equal(
    extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=42'),
    'dQw4w9WgXcQ',
  );
  assert.equal(
    extractYouTubeVideoId('https://music.youtube.com/watch?v=9bZkp7q19f0&list=RD9bZkp7q19f0'),
    '9bZkp7q19f0',
  );
  assert.equal(
    extractYouTubeVideoId('https://youtube.com/shorts/abcDEF_1234'),
    'abcDEF_1234',
  );
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/embed/abcDEF-1234'),
    'abcDEF-1234',
  );
  assert.equal(
    extractYouTubeVideoId('youtu.be/dQw4w9WgXcQ'),
    'dQw4w9WgXcQ',
  );
});

test('extractYouTubeVideoId rejects non-YouTube, SSRF, command-injection, credentialed, and malformed URLs', () => {
  assert.equal(extractYouTubeVideoId('http://127.0.0.1:3000/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(extractYouTubeVideoId('https://evil-youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('https://youtube.com.evil.org/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('https://user:pass@youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('https://youtube.com:8080/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('file:///etc/passwd'), null);
  assert.equal(extractYouTubeVideoId('javascript:alert(1)'), null);
  assert.equal(extractYouTubeVideoId('--exec "touch /tmp/pwn"'), null);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=short'), null);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ;rm -rf /'), null);
});

test('buildCanonicalYouTubeUrl strips extra params and returns clean canonical watch URL', () => {
  assert.equal(
    buildCanonicalYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?si=abc123&t=15'),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  );
  assert.equal(buildCanonicalYouTubeUrl('https://example.com/song.mp3'), null);
});

test('isYouTubeUrl distinguishes YouTube links from direct audio links', () => {
  assert.equal(isYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
  assert.equal(isYouTubeUrl('https://youtu.be/notvalid'), true);
  assert.equal(isYouTubeUrl('https://cdn.example.com/track.mp3'), false);
  assert.equal(isYouTubeUrl('/uploads/audio/track.mp3'), false);
});

test('isAudioFileUrl, isVideoFileUrl, and sanitizeAudioSlug handle extensions and unsafe characters cleanly', () => {
  assert.equal(isAudioFileUrl('/uploads/audio/esl-theme.mp3'), true);
  assert.equal(isAudioFileUrl('/uploads/audio/intro.m4a?v=1'), true);
  assert.equal(isAudioFileUrl('/uploads/stinger.webm'), false);
  assert.equal(isVideoFileUrl('/uploads/video/fire-vfx-Q7qRh-PE3AM.mp4'), true);
  assert.equal(isVideoFileUrl('/uploads/video/fire-loop.webm?v=2'), true);
  assert.equal(isVideoFileUrl('https://www.youtube.com/watch?v=Q7qRh-PE3AM'), false);
  assert.equal(sanitizeAudioSlug('IEM Rio 2022 — Walkout (Official)!'), 'iem-rio-2022-walkout-official');
  assert.equal(sanitizeAudioSlug('../../../etc/passwd'), 'etc-passwd');
});

test('convertYouTubeToVideo validates YouTube URLs before making network calls', async () => {
  const res = await convertYouTubeToVideo('http://127.0.0.1:3000/bad.mp4');
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.match(res.error, /Invalid YouTube URL/i);
  }
});

test('convertYouTubeToAudio explains HTML HTTP 200 fallback responses clearly instead of opaque status error', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('<!doctype html><html><body>SPA</body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })) as typeof fetch;
  try {
    const res = await convertYouTubeToAudio(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'http://127.0.0.1:3999',
    );
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.match(res.error, /returned HTML instead of JSON/i);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('convertYouTubeToAudio preserves youtubei.js engine metadata on successful JSON responses', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        url: '/uploads/audio/test-dQw4w9WgXcQ.m4a',
        filename: 'test-dQw4w9WgXcQ.m4a',
        title: 'Test Track',
        author: 'Test Channel',
        durationSec: 212,
        engine: 'youtubei.js',
      }),
      {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      },
    )) as typeof fetch;
  try {
    const res = await convertYouTubeToAudio(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'http://127.0.0.1:3999',
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.engine, 'youtubei.js');
      assert.equal(res.url, '/uploads/audio/test-dQw4w9WgXcQ.m4a');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});


