import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToUint8Array,
  classifyWorkspaceFileKind,
  collectSnapshotUploadUrlsForCloud,
  computeSha256Hex,
  computeWorkspaceFileId,
  extractAndRewriteInlineDataUrls,
  formatFileSize,
  joinBase64Chunks,
  MAX_CLOUD_CHUNK_BASE64_CHARS,
  mergeCloudAudioConfigWithLocal,
  normalizeCloudUploadPath,
  sanitizeAudioConfigForCloud,
  splitBase64IntoChunks,
  uint8ArrayToBase64,
} from './workspaceFileSync';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_OVERLAY_FLAGS,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TOURNAMENT,
} from './defaultData';
import type { StageXDatabaseSnapshot } from '../types/stagex';

function makeMinimalSnapshot(overrides?: Partial<StageXDatabaseSnapshot>): StageXDatabaseSnapshot {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    tournament: DEFAULT_TOURNAMENT,
    teams: [],
    players: [],
    fixtures: [],
    activeFixtureId: null,
    matchConfig: DEFAULT_MATCH_CONFIG,
    overlayFlags: DEFAULT_OVERLAY_FLAGS,
    branding: DEFAULT_BRANDING,
    breakTimer: DEFAULT_BREAK_TIMER,
    autoDirector: DEFAULT_AUTO_DIRECTOR,
    sceneSettings: DEFAULT_SCENE_SETTINGS,
    audioConfig: DEFAULT_AUDIO_CONFIG,
    activeScene: 'IN_GAME_HUD',
    hudMode: 'LIVE',
    ...overrides,
  };
}

test('normalizeCloudUploadPath validates safe /uploads paths and rejects traversal or unsupported extensions', () => {
  assert.equal(normalizeCloudUploadPath('/uploads/images/NAVI.png'), '/uploads/images/NAVI.png');
  assert.equal(normalizeCloudUploadPath('/uploads/audio/hype-track.mp3?v=2'), '/uploads/audio/hype-track.mp3');
  assert.equal(normalizeCloudUploadPath('/uploads/avatars/76561198000000001.webp'), '/uploads/avatars/76561198000000001.webp');
  assert.equal(normalizeCloudUploadPath('/uploads/../secret.png'), null);
  assert.equal(normalizeCloudUploadPath('/uploads/images/evil.exe'), null);
  assert.equal(normalizeCloudUploadPath('https://cdn.example.com/logo.png'), null);
  assert.equal(normalizeCloudUploadPath(''), null);
});

test('classifyWorkspaceFileKind distinguishes images, audio, fonts, and videos cleanly', () => {
  assert.equal(classifyWorkspaceFileKind('/uploads/images/navi.png'), 'image');
  assert.equal(classifyWorkspaceFileKind('/uploads/audio/intro.mp3'), 'audio');
  assert.equal(classifyWorkspaceFileKind('/uploads/audio/stinger.m4a'), 'audio');
  assert.equal(classifyWorkspaceFileKind('/uploads/fonts/legend.woff2'), 'font');
  assert.equal(classifyWorkspaceFileKind('/uploads/video/stinger.webm'), 'video');
});

test('base64 chunk splitting and reassembly round-trips binary payloads accurately', async () => {
  const sample = new Uint8Array(1024 * 15);
  for (let i = 0; i < sample.length; i += 1) {
    sample[i] = (i * 31 + 17) & 0xff;
  }
  const b64 = uint8ArrayToBase64(sample);
  const chunks = splitBase64IntoChunks(b64, 4096);
  assert.ok(chunks.length >= 4);
  assert.ok(MAX_CLOUD_CHUNK_BASE64_CHARS <= 720_000);

  const reassembled = joinBase64Chunks(
    chunks.map((dataBase64, chunkIndex) => ({ chunkIndex, dataBase64 })).reverse(),
    chunks.length,
  );
  assert.equal(reassembled, b64);

  const decoded = base64ToUint8Array(reassembled!);
  assert.deepEqual(decoded, sample);

  // Missing chunk returns null
  assert.equal(
    joinBase64Chunks(
      chunks.slice(1).map((dataBase64, idx) => ({ chunkIndex: idx + 1, dataBase64 })),
      chunks.length,
    ),
    null,
  );

  const hashA = await computeSha256Hex(sample);
  const hashB = await computeSha256Hex(decoded);
  assert.equal(hashA, hashB);
  assert.match(hashA, /^[a-f0-9]{64}$/);

  const fileId = await computeWorkspaceFileId('/uploads/images/NAVI.png');
  assert.match(fileId, /^f_[a-f0-9]{32}$/);
});

test('collectSnapshotUploadUrlsForCloud collects uploaded images, audio tracks, stingers, and fonts', () => {
  const snap = makeMinimalSnapshot({
    teams: [
      {
        id: 't1',
        name: 'NAVI',
        shortName: 'NAVI',
        country: 'UA',
        primaryColor: '#FACC15',
        logoUrl: '/uploads/images/NAVI.png',
      },
    ],
    players: [
      {
        steamId64: '76561198000000001',
        alias: 's1mple',
        realName: 'Oleksandr',
        country: 'UA',
        role: 'AWPer',
        teamId: 't1',
        avatarUrl: '/uploads/avatars/76561198000000001.png',
      },
    ],
    branding: {
      ...DEFAULT_BRANDING,
      keyArtUrl: '/uploads/images/major-logo.png',
      sponsorLogos: [{ id: 's1', name: 'Sponsor', logoUrl: '/uploads/images/sponsor.webp' }],
    },
    audioConfig: {
      ...DEFAULT_AUDIO_CONFIG,
      stingerVideoUrl: '/uploads/video/stinger.webm',
      tracks: [
        {
          id: 'tr1',
          title: 'Walkout',
          url: '/uploads/audio/walkout.mp3',
          category: 'BREAK',
          fileName: 'walkout.mp3',
        },
        {
          id: 'tr2',
          title: 'Built-in',
          url: '/timeout01.MP3',
          category: 'TACTICAL_TIMEOUT',
        },
      ],
    },
  });

  const urls = collectSnapshotUploadUrlsForCloud(snap);
  assert.deepEqual(
    urls.sort(),
    [
      '/uploads/audio/walkout.mp3',
      '/uploads/avatars/76561198000000001.png',
      '/uploads/images/NAVI.png',
      '/uploads/images/major-logo.png',
      '/uploads/images/sponsor.webp',
      '/uploads/video/stinger.webm',
    ].sort(),
  );
});

test('extractAndRewriteInlineDataUrls converts inline image/audio data URLs to canonical /uploads paths', async () => {
  // 1x1 transparent PNG
  const pngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const audioDataUrl = 'data:audio/mpeg;base64,SUQzBAAAAAA=';

  const snap = makeMinimalSnapshot({
    teams: [
      {
        id: 't1',
        name: 'Team Inline',
        shortName: 'TIN',
        country: 'US',
        primaryColor: '#38BDF8',
        logoUrl: pngDataUrl,
      },
    ],
    audioConfig: {
      ...DEFAULT_AUDIO_CONFIG,
      tracks: [
        {
          id: 'tr-inline',
          title: 'Inline Cue',
          url: audioDataUrl,
          category: 'START_ROUND',
        },
      ],
    },
  });

  const { snapshot: rewritten, inlineFiles } = await extractAndRewriteInlineDataUrls(snap);
  assert.equal(inlineFiles.size, 2);
  assert.match(rewritten.teams[0].logoUrl, /^\/uploads\/images\/ws-[a-f0-9]{12}\.png$/);
  assert.match(rewritten.audioConfig!.tracks[0].url, /^\/uploads\/audio\/ws-[a-f0-9]{12}\.mp3$/);
  assert.ok(inlineFiles.has(rewritten.teams[0].logoUrl));
  assert.ok(inlineFiles.has(rewritten.audioConfig!.tracks[0].url));
});

test('sanitizeAudioConfigForCloud and mergeCloudAudioConfigWithLocal sync tracks & stingers while keeping local playback safe', () => {
  const localAudio = {
    ...DEFAULT_AUDIO_CONFIG,
    isPlaying: true,
    muteLocalPreview: true,
    fadeOutNonce: 3,
    stingerTriggerNonce: 7,
    stingerVideoUrl: '/uploads/video/custom-stinger.webm',
    tracks: [
      {
        id: 'tr1',
        title: 'Main Theme',
        url: '/uploads/audio/main-theme.mp3',
        category: 'BREAK' as const,
        fileName: 'main-theme.mp3',
      },
    ],
  };

  const cloudAudio = sanitizeAudioConfigForCloud(localAudio);
  assert.ok(cloudAudio);
  assert.equal((cloudAudio.tracks as unknown[]).length, 1);
  assert.equal(cloudAudio.stingerVideoUrl, '/uploads/video/custom-stinger.webm');
  assert.equal('isPlaying' in cloudAudio, false);
  assert.equal('muteLocalPreview' in cloudAudio, false);

  const mergedOnTeammate = mergeCloudAudioConfigWithLocal(cloudAudio, {
    ...DEFAULT_AUDIO_CONFIG,
    muteLocalPreview: false,
    fadeOutNonce: 1,
    stingerTriggerNonce: 2,
  });
  assert.equal(mergedOnTeammate.tracks.length, 1);
  assert.equal(mergedOnTeammate.tracks[0].url, '/uploads/audio/main-theme.mp3');
  assert.equal(mergedOnTeammate.stingerVideoUrl, '/uploads/video/custom-stinger.webm');
  assert.equal(mergedOnTeammate.isPlaying, false);
  assert.equal(mergedOnTeammate.muteLocalPreview, false);
  assert.equal(mergedOnTeammate.fadeOutNonce, 1);
  assert.equal(mergedOnTeammate.stingerTriggerNonce, 2);
  assert.equal(formatFileSize(1536), '1.5 KB');
});
