import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  extensionFromMimeType,
  selectBestYouTubeAudioFormat,
  selectBestYouTubeVideoFormat,
  streamWebReadableToFileWithLimit,
  type YouTubeFormatLike,
} from './youtubeiExtractor';

test('selectBestYouTubeAudioFormat prefers highest-bitrate non-dubbed m4a audio-only within byte limit', () => {
  const formats: YouTubeFormatLike[] = [
    {
      itag: 18,
      mime_type: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
      bitrate: 500_000,
      has_audio: true,
      has_video: true,
      content_length: 8_000_000,
    },
    {
      itag: 251,
      mime_type: 'audio/webm; codecs="opus"',
      bitrate: 160_000,
      has_audio: true,
      has_video: false,
      is_original: true,
      content_length: 4_000_000,
    },
    {
      itag: 140,
      mime_type: 'audio/mp4; codecs="mp4a.40.2"',
      bitrate: 128_000,
      has_audio: true,
      has_video: false,
      is_original: true,
      content_length: 3_200_000,
    },
    {
      itag: 141,
      mime_type: 'audio/mp4; codecs="mp4a.40.2"',
      bitrate: 256_000,
      has_audio: true,
      has_video: false,
      is_original: true,
      content_length: 90_000_000, // exceeds 50 MB
    },
    {
      itag: 999,
      mime_type: 'audio/mp4; codecs="mp4a.40.2"',
      bitrate: 256_000,
      has_audio: true,
      has_video: false,
      drm_families: ['widevine'],
      content_length: 3_000_000,
    },
  ];

  const chosen = selectBestYouTubeAudioFormat(formats, 50 * 1024 * 1024);
  assert.equal(chosen?.itag, 140);
});

test('selectBestYouTubeVideoFormat prefers muxed MP4 <= 720p within size limit', () => {
  const formats: YouTubeFormatLike[] = [
    {
      itag: 137,
      mime_type: 'video/mp4; codecs="avc1.640028"',
      height: 1080,
      bitrate: 3_000_000,
      has_video: true,
      has_audio: false,
      content_length: 20_000_000,
    },
    {
      itag: 18,
      mime_type: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
      height: 360,
      bitrate: 500_000,
      has_video: true,
      has_audio: true,
      content_length: 5_000_000,
    },
    {
      itag: 22,
      mime_type: 'video/mp4; codecs="avc1.64001F, mp4a.40.2"',
      height: 720,
      bitrate: 1_500_000,
      has_video: true,
      has_audio: true,
      content_length: 12_000_000,
    },
    {
      itag: 247,
      mime_type: 'video/webm; codecs="vp9"',
      height: 720,
      bitrate: 1_200_000,
      has_video: true,
      has_audio: false,
      is_type_otf: true,
      content_length: 9_000_000,
    },
  ];

  const chosen = selectBestYouTubeVideoFormat(formats, 80 * 1024 * 1024);
  assert.equal(chosen?.itag, 22);
});

test('extensionFromMimeType maps audio and video MIME types accurately', () => {
  assert.equal(extensionFromMimeType('audio/mp4; codecs="mp4a.40.2"', 'audio'), '.m4a');
  assert.equal(extensionFromMimeType('audio/webm; codecs="opus"', 'audio'), '.webm');
  assert.equal(extensionFromMimeType('audio/ogg; codecs="vorbis"', 'audio'), '.ogg');
  assert.equal(extensionFromMimeType('video/mp4; codecs="avc1.64001F"', 'video'), '.mp4');
  assert.equal(extensionFromMimeType('video/webm; codecs="vp9"', 'video'), '.webm');
});

test('streamWebReadableToFileWithLimit writes bounded stream and cleans up partial files on oversize', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-yt-'));
  try {
    const validPath = path.join(tempDir, 'ok.m4a');
    const validStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3, 4, 5]));
        controller.close();
      },
    });
    const written = await streamWebReadableToFileWithLimit({
      stream: validStream,
      targetDir: tempDir,
      targetPath: validPath,
      maxBytes: 1024,
      signal: new AbortController().signal,
      kind: 'audio',
    });
    assert.equal(written, 5);
    assert.equal(fs.existsSync(validPath), true);

    const oversizePath = path.join(tempDir, 'oversize.m4a');
    const oversizeStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(600));
        controller.enqueue(new Uint8Array(600));
        controller.close();
      },
    });
    await assert.rejects(
      streamWebReadableToFileWithLimit({
        stream: oversizeStream,
        targetDir: tempDir,
        targetPath: oversizePath,
        maxBytes: 1024,
        signal: new AbortController().signal,
        kind: 'audio',
      }),
      /oversize/i,
    );
    assert.equal(fs.existsSync(oversizePath), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
