import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_FIXTURES_SCENE,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_OVERLAY_FLAGS,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TOURNAMENT,
} from '../src/utils/defaultData';
import {
  isBlockedPrivateHostOrIp,
  validateSafeExternalImageUrl,
} from '../src/utils/imageProxyValidation';
import {
  buildExportTournamentDb,
  extractBundledFilesFromRawImport,
  parseImportedTournamentDb,
} from '../src/utils/stagexLogic';
import { StageXDatabase } from './db';
import {
  bundleSnapshotUploadedFiles,
  extractSafeUploadFilename,
  inferBuiltInTimeoutTrackUrl,
  listPersistedUploadFiles,
  migrateLegacyUploadsToPrimary,
  repairMissingTimeoutTracks,
  resolveConfinedUploadPath,
  resolveLinkedMediaCandidateUrl,
  resolveUploadsDirectories,
  restoreBundledUploadedFiles,
  sanitizeLinkedMediaStem,
  verifySnapshotUploadedMedia,
} from './mediaPersistence';

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SAMPLE_WEBP_DATA_URL =
  'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
const SAMPLE_SVG_DATA_URL =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCI+PC9zdmc+';

test('resolveUploadsDirectories places primary uploads/ at project root outside dist/ and public/', () => {
  const cwd = '/tmp/stagex-workspace';
  const dirs = resolveUploadsDirectories(cwd, '');
  assert.equal(dirs.primaryUploadsDir, path.resolve(cwd, 'uploads'));
  assert.equal(dirs.legacyPublicUploadsDir, path.resolve(cwd, 'public', 'uploads'));
  assert.equal(dirs.primaryUploadsDir.includes(`${path.sep}dist`), false);
  assert.equal(dirs.primaryUploadsDir.includes(`${path.sep}public`), false);
});

test('extractSafeUploadFilename and resolveConfinedUploadPath block traversal and subdirectories', () => {
  const baseDir = '/tmp/stagex-uploads';
  assert.equal(extractSafeUploadFilename('/uploads/stinger-123.webm'), 'stinger-123.webm');
  assert.equal(extractSafeUploadFilename('/uploads/theme.mp3?v=2'), 'theme.mp3');
  assert.equal(extractSafeUploadFilename('/uploads/../secret.txt'), null);
  assert.equal(extractSafeUploadFilename('/uploads/..%2Fsecret.txt'), null);
  assert.equal(extractSafeUploadFilename('/uploads/nested/clip.mp4'), null);
  assert.equal(extractSafeUploadFilename('..\\windows.ini'), null);
  assert.equal(resolveConfinedUploadPath(baseDir, '/uploads/../../etc/passwd'), null);
  assert.equal(
    resolveConfinedUploadPath(baseDir, '/uploads/stinger-123.webm'),
    path.resolve(baseDir, 'stinger-123.webm'),
  );
});

test('migrateLegacyUploadsToPrimary and verifySnapshotUploadedMedia re-hydrate legacy uploads cleanly', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-media-'));
  try {
    const primaryDir = path.join(tmpRoot, 'uploads');
    const legacyDir = path.join(tmpRoot, 'public', 'uploads');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.mkdirSync(primaryDir, { recursive: true });

    fs.writeFileSync(path.join(legacyDir, 'legacy-stinger.webm'), Buffer.from('webm-data'));
    fs.writeFileSync(path.join(primaryDir, 'break-track.mp3'), Buffer.from('mp3-data'));

    const migrated = migrateLegacyUploadsToPrimary(primaryDir, legacyDir);
    assert.deepEqual(migrated, ['/uploads/legacy-stinger.webm']);
    assert.equal(fs.existsSync(path.join(primaryDir, 'legacy-stinger.webm')), true);

    const snapshot = buildExportTournamentDb({
      tournament: DEFAULT_TOURNAMENT,
      teams: [],
      players: [],
      fixtures: [],
      activeFixtureId: null,
      matchConfig: DEFAULT_MATCH_CONFIG,
      overlayFlags: DEFAULT_OVERLAY_FLAGS,
      branding: {
        ...DEFAULT_BRANDING,
        brollVideoUrl: '/uploads/missing-broll.mp4',
        brollPlaylist: [
          {
            id: 'b1',
            title: 'Missing',
            url: '/uploads/missing-broll.mp4',
            fileName: 'missing-broll.mp4',
            sourceType: 'FILE',
          },
        ],
      },
      breakTimer: DEFAULT_BREAK_TIMER,
      autoDirector: DEFAULT_AUTO_DIRECTOR,
      activeScene: 'IN_GAME_HUD',
      sceneSettings: DEFAULT_SCENE_SETTINGS,
      fixturesScene: DEFAULT_FIXTURES_SCENE,
      audioConfig: {
        ...DEFAULT_AUDIO_CONFIG,
        stingerVideoUrl: '/uploads/legacy-stinger.webm',
        stingerFileName: 'legacy-stinger.webm',
        tracks: [
          {
            id: 't1',
            category: 'STREAM_WAIT',
            title: 'Break Anthem',
            url: '/uploads/break-track.mp3',
            fileName: 'break-track.mp3',
          },
        ],
      },
    });

    const report = verifySnapshotUploadedMedia(snapshot, primaryDir, legacyDir);
    assert.equal(report.totalReferenced, 3);
    assert.equal(report.verified.includes('/uploads/legacy-stinger.webm'), true);
    assert.equal(report.verified.includes('/uploads/break-track.mp3'), true);
    assert.deepEqual(report.missing, ['/uploads/missing-broll.mp4']);

    const inventory = listPersistedUploadFiles(primaryDir);
    assert.equal(inventory.length, 2);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Export/Import JSON preserves all Base64 avatars/logos and /uploads/ stingers/tracks while stripping blob: URLs', () => {
  const exported = buildExportTournamentDb({
    tournament: { ...DEFAULT_TOURNAMENT, id: 'evt-1', name: 'ESL Pro League' },
    teams: [
      {
        id: 'team-alpha',
        name: 'Team Alpha',
        shortName: 'ALP',
        displayShortName: 'ALP',
        logoUrl: SAMPLE_PNG_DATA_URL,
        primaryColor: '#38BDF8',
        country: 'SE',
      },
      {
        id: 'team-ephemeral',
        name: 'Team Ephemeral',
        shortName: 'EPH',
        displayShortName: 'EPH',
        logoUrl: 'blob:http://localhost:3000/dead-logo-uuid',
        primaryColor: '#F59E0B',
        country: 'BR',
      },
    ],
    players: [
      {
        steamId64: '76561198000000001',
        alias: 'Ace',
        realName: 'Alex Ace',
        teamId: 'team-alpha',
        country: 'SE',
        countryCode: 'SE',
        role: 'AWPer',
      },
      {
        steamId64: '76561198000000002',
        alias: 'TempBlob',
        realName: 'Temp Blob',
        teamId: 'team-alpha',
        country: 'US',
        countryCode: 'US',
        role: 'Rifler',
      },
    ],
    fixtures: [],
    activeFixtureId: null,
    matchConfig: DEFAULT_MATCH_CONFIG,
    overlayFlags: DEFAULT_OVERLAY_FLAGS,
    branding: {
      ...DEFAULT_BRANDING,
      organizerLogoUrl: SAMPLE_SVG_DATA_URL,
      keyArtUrl: SAMPLE_PNG_DATA_URL,
      sponsorLogoUrl: SAMPLE_PNG_DATA_URL,
      sponsorLogos: [
        { id: 'sp-1', name: 'Intel', logoUrl: SAMPLE_PNG_DATA_URL },
        { id: 'sp-blob', name: 'Broken', logoUrl: 'blob:http://localhost:3000/dead-sponsor' },
      ],
      brollVideoUrl: '/uploads/stage-loop.mp4',
      brollFileName: 'stage-loop.mp4',
      brollPlaylist: [
        {
          id: 'br-1',
          title: 'Stage Loop',
          url: '/uploads/stage-loop.mp4',
          fileName: 'stage-loop.mp4',
          sourceType: 'FILE',
        },
        {
          id: 'br-blob',
          title: 'Broken Blob',
          url: 'blob:http://localhost:3000/dead-video',
          fileName: 'broken.mp4',
          sourceType: 'FILE',
        },
      ],
    },
    breakTimer: DEFAULT_BREAK_TIMER,
    autoDirector: DEFAULT_AUTO_DIRECTOR,
    activeScene: 'IN_GAME_HUD',
    sceneSettings: DEFAULT_SCENE_SETTINGS,
    fixturesScene: DEFAULT_FIXTURES_SCENE,
    audioConfig: {
      ...DEFAULT_AUDIO_CONFIG,
      stingerVideoUrl: '/uploads/esl-stinger.webm',
      stingerFileName: 'esl-stinger.webm',
      stingerDurationSec: 2.8,
      stingerChromaKey: {
        enabled: true,
        keyColor: '#00FF00',
        similarity: 42,
        smoothness: 15,
        spillReduction: 70,
      },
      tracks: [
        {
          id: 'trk-1',
          category: 'PRE_MATCH_VETO',
          title: 'Walkout Anthem',
          url: '/uploads/walkout.mp3',
          fileName: 'walkout.mp3',
        },
        {
          id: 'trk-blob',
          category: 'STREAM_WAIT',
          title: 'Dead Blob Track',
          url: 'blob:http://localhost:3000/dead-audio',
          fileName: 'dead.mp3',
        },
      ],
    },
  });

  const serialized = JSON.stringify(exported);
  assert.equal(serialized.includes('blob:'), false);

  const reimported = parseImportedTournamentDb(serialized);
  assert.equal(reimported.teams[0].logoUrl, SAMPLE_PNG_DATA_URL);
  assert.equal(reimported.teams[1].logoUrl, '');
  assert.equal(reimported.branding.organizerLogoUrl, SAMPLE_SVG_DATA_URL);
  assert.equal(reimported.branding.keyArtUrl, SAMPLE_PNG_DATA_URL);
  assert.equal(reimported.branding.sponsorLogos?.length, 1);
  assert.equal(reimported.branding.sponsorLogos?.[0].logoUrl, SAMPLE_PNG_DATA_URL);
  assert.equal(reimported.branding.brollVideoUrl, '/uploads/stage-loop.mp4');
  assert.equal(reimported.branding.brollPlaylist?.length, 1);
  assert.equal(reimported.audioConfig.stingerVideoUrl, '/uploads/esl-stinger.webm');
  assert.equal(reimported.audioConfig.stingerFileName, 'esl-stinger.webm');
  assert.equal(reimported.audioConfig.stingerChromaKey?.similarity, 42);
  assert.equal(reimported.audioConfig.tracks.length, 1);
  assert.equal(reimported.audioConfig.tracks[0].category, 'PRE_MATCH_VETO');
  assert.equal(reimported.audioConfig.tracks[0].url, '/uploads/walkout.mp3');
});

test('SQLite StageXDatabase persists Base64 images and /uploads/ audio/stingers and detects media in hasAnyData()', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-db-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const db = new StageXDatabase(dbPath);
  try {
    assert.equal(db.hasAnyData(), false);

    const mediaOnlySnapshot = buildExportTournamentDb({
      tournament: DEFAULT_TOURNAMENT,
      teams: [],
      players: [],
      fixtures: [],
      activeFixtureId: null,
      matchConfig: DEFAULT_MATCH_CONFIG,
      overlayFlags: DEFAULT_OVERLAY_FLAGS,
      branding: {
        ...DEFAULT_BRANDING,
        organizerLogoUrl: SAMPLE_PNG_DATA_URL,
      },
      breakTimer: DEFAULT_BREAK_TIMER,
      autoDirector: DEFAULT_AUTO_DIRECTOR,
      activeScene: 'IN_GAME_HUD',
      sceneSettings: DEFAULT_SCENE_SETTINGS,
      fixturesScene: DEFAULT_FIXTURES_SCENE,
      audioConfig: {
        ...DEFAULT_AUDIO_CONFIG,
        stingerVideoUrl: '/uploads/intro-stinger.webm',
        stingerFileName: 'intro-stinger.webm',
        tracks: [
          {
            id: 't-media',
            category: 'TACTICAL_TIMEOUT',
            title: 'Timeout Loop',
            url: '/uploads/timeout.wav',
            fileName: 'timeout.wav',
          },
        ],
      },
    });

    db.syncState(mediaOnlySnapshot);
    assert.equal(db.hasAnyData(), true);

    const restored = db.getState();
    assert.equal(restored.branding.organizerLogoUrl, SAMPLE_PNG_DATA_URL);
    assert.equal(restored.audioConfig.stingerVideoUrl, '/uploads/intro-stinger.webm');
    assert.equal(restored.audioConfig.tracks[0]?.url, '/uploads/timeout.wav');
    assert.equal(restored.audioConfig.tracks[0]?.category, 'TACTICAL_TIMEOUT');
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validateSafeExternalImageUrl blocks loopback, private, metadata, and blob URLs while allowing public https URLs', () => {
  assert.equal(isBlockedPrivateHostOrIp('http://localhost:3000/logo.png'), true);
  assert.equal(isBlockedPrivateHostOrIp('http://127.0.0.1/logo.png'), true);
  assert.equal(isBlockedPrivateHostOrIp('http://169.254.169.254/latest/meta-data/'), true);
  assert.equal(isBlockedPrivateHostOrIp('http://10.0.0.5/internal.png'), true);
  assert.equal(isBlockedPrivateHostOrIp('http://192.168.1.25/logo.png'), true);
  assert.equal(isBlockedPrivateHostOrIp('http://172.16.4.2/logo.png'), true);
  assert.equal(isBlockedPrivateHostOrIp('http://[::1]/logo.png'), true);
  assert.equal(validateSafeExternalImageUrl('blob:http://localhost:3000/abc').valid, false);
  assert.equal(validateSafeExternalImageUrl('https://cdn.example.com/team-logo.png').valid, true);
});

test('Tournament JSON saves color themes, font scale/settings themes, hudMode, and bundles/restores all uploaded files safely', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-bundle-'));
  const sourceUploads = path.join(tmpRoot, 'src-uploads');
  const destUploads = path.join(tmpRoot, 'dest-uploads');
  fs.mkdirSync(sourceUploads, { recursive: true });

  const fontBytes = Buffer.from('fake-ttf-font-binary-payload');
  const bgBytes = Buffer.from('fake-png-hud-background-bytes');
  const audioBytes = Buffer.from('fake-mp3-walkout-audio-bytes');
  const fireBytes = Buffer.from('fake-webm-onfire-video-bytes');

  fs.writeFileSync(path.join(sourceUploads, 'custom-display.ttf'), fontBytes);
  fs.writeFileSync(path.join(sourceUploads, 'master-bg.png'), bgBytes);
  fs.writeFileSync(path.join(sourceUploads, 'anthem.mp3'), audioBytes);
  fs.writeFileSync(path.join(sourceUploads, 'onfire-custom.webm'), fireBytes);

  try {
    const exported = buildExportTournamentDb({
      tournament: { ...DEFAULT_TOURNAMENT, id: 't-theme', name: 'Theme Masters' },
      teams: [],
      players: [],
      fixtures: [],
      activeFixtureId: null,
      matchConfig: DEFAULT_MATCH_CONFIG,
      overlayFlags: { ...DEFAULT_OVERLAY_FLAGS, showRadar: false, showVetoBar: false },
      branding: {
        ...DEFAULT_BRANDING,
        masterHudBgUrl: '/uploads/master-bg.png',
        onFireVideoUrl: '/uploads/onfire-custom.webm',
        onFireVideoFileName: 'onfire-custom.webm',
        hudTheme: {
          ...DEFAULT_BRANDING.hudTheme!,
          ctTopColor: '#1188FF',
          tTopColor: '#FF9911',
          masterHudOpacity: 82,
        },
        hudFonts: {
          ...DEFAULT_BRANDING.hudFonts!,
          globalScalePct: 120,
          legend: {
            ...DEFAULT_BRANDING.hudFonts!.legend,
            source: 'uploaded',
            uploadedUrl: '/uploads/custom-display.ttf',
            uploadedFileName: 'custom-display.ttf',
          },
        },
      },
      breakTimer: DEFAULT_BREAK_TIMER,
      autoDirector: { ...DEFAULT_AUTO_DIRECTOR, autoSwitchInGameOnRoundStart: false },
      activeScene: 'IN_GAME_HUD',
      sceneSettings: { ...DEFAULT_SCENE_SETTINGS, standingsViewMode: 'BRACKET' },
      fixturesScene: DEFAULT_FIXTURES_SCENE,
      audioConfig: {
        ...DEFAULT_AUDIO_CONFIG,
        tracks: [
          {
            id: 'trk-theme',
            category: 'STREAM_WAIT',
            title: 'Anthem',
            url: '/uploads/anthem.mp3',
            fileName: 'anthem.mp3',
          },
        ],
      },
      hudMode: 'REPLAY',
    });

    const bundleReport = bundleSnapshotUploadedFiles(exported, sourceUploads);
    assert.equal(bundleReport.bundledCount, 4);
    assert.ok(bundleReport.bundledFiles['/uploads/custom-display.ttf']);
    assert.ok(bundleReport.bundledFiles['/uploads/master-bg.png']);
    assert.ok(bundleReport.bundledFiles['/uploads/anthem.mp3']);
    assert.ok(bundleReport.bundledFiles['/uploads/onfire-custom.webm']);

    const portableJson = JSON.stringify({
      ...exported,
      bundledFiles: {
        ...bundleReport.bundledFiles,
        '/uploads/../escape.png': {
          mimeType: 'image/png',
          dataBase64: bgBytes.toString('base64'),
          sizeBytes: bgBytes.length,
        },
        '/uploads/malware.exe': {
          mimeType: 'application/octet-stream',
          dataBase64: Buffer.from('MZ').toString('base64'),
          sizeBytes: 2,
        },
      },
    });

    const rawParsed = JSON.parse(portableJson);
    const extractedFiles = extractBundledFilesFromRawImport(rawParsed);
    const restoreReport = restoreBundledUploadedFiles(extractedFiles, destUploads);
    assert.equal(restoreReport.restored.length, 4);
    assert.equal(restoreReport.skipped.length, 2);
    assert.deepEqual(fs.readFileSync(path.join(destUploads, 'custom-display.ttf')), fontBytes);
    assert.deepEqual(fs.readFileSync(path.join(destUploads, 'master-bg.png')), bgBytes);
    assert.deepEqual(fs.readFileSync(path.join(destUploads, 'anthem.mp3')), audioBytes);
    assert.deepEqual(fs.readFileSync(path.join(destUploads, 'onfire-custom.webm')), fireBytes);
    assert.equal(fs.existsSync(path.join(tmpRoot, 'escape.png')), false);
    assert.equal(fs.existsSync(path.join(destUploads, 'malware.exe')), false);

    const normalized = parseImportedTournamentDb(portableJson);
    assert.equal(normalized.bundledFiles, undefined);
    assert.equal(normalized.hudMode, 'REPLAY');
    assert.equal(normalized.branding.hudTheme?.ctTopColor, '#1188FF');
    assert.equal(normalized.branding.hudTheme?.tTopColor, '#FF9911');
    assert.equal(normalized.branding.hudTheme?.masterHudOpacity, 82);
    assert.equal(normalized.branding.hudFonts?.globalScalePct, 120);
    assert.equal(normalized.branding.hudFonts?.legend.uploadedUrl, '/uploads/custom-display.ttf');
    assert.equal(normalized.overlayFlags.showRadar, false);
    assert.equal(normalized.sceneSettings.standingsViewMode, 'BRACKET');
    assert.equal(normalized.autoDirector.autoSwitchInGameOnRoundStart, false);
    assert.equal(normalized.themeSettings?.hudTheme.ctTopColor, '#1188FF');
    assert.equal(normalized.themeSettings?.hudFonts.globalScalePct, 120);
    assert.equal(normalized.themeSettings?.hudMode, 'REPLAY');

    const verifyReport = verifySnapshotUploadedMedia(normalized, destUploads);
    assert.equal(verifyReport.missing.length, 0);
    assert.equal(verifyReport.verified.length, 4);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Single-JSON bundle includes /uploads/audio/* music, /uploads/video/* clips, photos, and migrates legacy audio/video into uploads/', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-music-bundle-'));
  const primaryUploads = path.join(tmpRoot, 'uploads');
  const legacyUploads = path.join(tmpRoot, 'public', 'uploads');
  const destUploads = path.join(tmpRoot, 'restored-uploads');

  const ytMusicBytes = Buffer.from('fake-yt-m4a-music-bytes');
  const directMusicBytes = Buffer.from('fake-direct-mp3-music-bytes');
  const vfxVideoBytes = Buffer.from('fake-yt-mp4-video-bytes');
  const avatarBytes = Buffer.from('fake-png-avatar-bytes');
  const championPhotoBytes = Buffer.from('fake-png-champion-photo');
  const mvpPortraitBytes = Buffer.from('fake-webp-mvp-portrait');

  fs.mkdirSync(path.join(legacyUploads, 'audio'), { recursive: true });
  fs.mkdirSync(path.join(legacyUploads, 'video'), { recursive: true });
  fs.mkdirSync(path.join(primaryUploads, 'avatars'), { recursive: true });

  fs.writeFileSync(path.join(legacyUploads, 'audio', 'arena-walkout-yt.m4a'), ytMusicBytes);
  fs.writeFileSync(path.join(legacyUploads, 'video', 'fire-vfx-123.mp4'), vfxVideoBytes);
  fs.writeFileSync(path.join(primaryUploads, 'theme-anthem.mp3'), directMusicBytes);
  fs.writeFileSync(path.join(primaryUploads, 'avatars', '76561198012345678.png'), avatarBytes);
  fs.writeFileSync(path.join(primaryUploads, 'champ-roster-1.png'), championPhotoBytes);
  fs.writeFileSync(path.join(primaryUploads, 'mvp-portrait.webp'), mvpPortraitBytes);

  try {
    // 1) Migration moves legacy public/uploads/audio & video into root uploads/
    const migrated = migrateLegacyUploadsToPrimary(primaryUploads, legacyUploads);
    assert.equal(migrated.includes('/uploads/audio/arena-walkout-yt.m4a'), true);
    assert.equal(migrated.includes('/uploads/video/fire-vfx-123.mp4'), true);
    assert.equal(fs.existsSync(path.join(primaryUploads, 'audio', 'arena-walkout-yt.m4a')), true);
    assert.equal(fs.existsSync(path.join(primaryUploads, 'video', 'fire-vfx-123.mp4')), true);

    // Traversal and nested arbitrary paths remain blocked
    assert.equal(resolveConfinedUploadPath(primaryUploads, '/uploads/audio/../secret.mp3'), null);
    assert.equal(resolveConfinedUploadPath(primaryUploads, '/uploads/nested/clip.mp4'), null);

    // 2) Inventory lists files across uploads/, uploads/avatars/, uploads/audio/, uploads/video/
    const inventory = listPersistedUploadFiles(primaryUploads);
    const urls = new Set(inventory.map((item) => item.url));
    assert.equal(urls.has('/uploads/audio/arena-walkout-yt.m4a'), true);
    assert.equal(urls.has('/uploads/video/fire-vfx-123.mp4'), true);
    assert.equal(urls.has('/uploads/theme-anthem.mp3'), true);
    assert.equal(urls.has('/uploads/avatars/76561198012345678.png'), true);

    // 3) Bundle into single JSON
    const snapshot = buildExportTournamentDb({
      tournament: DEFAULT_TOURNAMENT,
      teams: [],
      players: [
        {
          steamId64: '76561198012345678',
          alias: 'Pro',
          realName: 'Pro Player',
          teamId: '',
          country: 'SE',
          countryCode: 'SE',
          role: 'Rifler',
          avatarUrl: '/uploads/avatars/76561198012345678.png',
        },
      ],
      fixtures: [],
      activeFixtureId: null,
      matchConfig: DEFAULT_MATCH_CONFIG,
      overlayFlags: DEFAULT_OVERLAY_FLAGS,
      branding: {
        ...DEFAULT_BRANDING,
        onFireVideoUrl: '/uploads/video/fire-vfx-123.mp4',
      },
      breakTimer: DEFAULT_BREAK_TIMER,
      autoDirector: DEFAULT_AUTO_DIRECTOR,
      activeScene: 'IN_GAME_HUD',
      sceneSettings: {
        ...DEFAULT_SCENE_SETTINGS,
        tournamentMvp: {
          ...DEFAULT_SCENE_SETTINGS.tournamentMvp!,
          portraitUrl: '/uploads/mvp-portrait.webp',
        },
        champions: {
          ...DEFAULT_SCENE_SETTINGS.champions!,
          roster: [
            {
              id: 'slot-1',
              alias: 'Pro',
              avatarUrl: '/uploads/champ-roster-1.png',
            },
          ],
        },
      },
      fixturesScene: DEFAULT_FIXTURES_SCENE,
      audioConfig: {
        ...DEFAULT_AUDIO_CONFIG,
        tracks: [
          {
            id: 'trk-yt',
            category: 'STREAM_WAIT',
            title: 'YT Walkout',
            url: '/uploads/audio/arena-walkout-yt.m4a',
            fileName: 'arena-walkout-yt.m4a',
          },
          {
            id: 'trk-mp3',
            category: 'PRE_MATCH_VETO',
            title: 'Direct Anthem',
            url: '/uploads/theme-anthem.mp3',
            fileName: 'theme-anthem.mp3',
          },
        ],
      },
    });

    const bundleReport = bundleSnapshotUploadedFiles(snapshot, primaryUploads);
    assert.equal(bundleReport.skipped.length, 0);
    assert.equal(bundleReport.bundledCount, 6);
    assert.ok(bundleReport.bundledFiles['/uploads/audio/arena-walkout-yt.m4a']);
    assert.ok(bundleReport.bundledFiles['/uploads/video/fire-vfx-123.mp4']);
    assert.ok(bundleReport.bundledFiles['/uploads/theme-anthem.mp3']);
    assert.ok(bundleReport.bundledFiles['/uploads/avatars/76561198012345678.png']);
    assert.ok(bundleReport.bundledFiles['/uploads/champ-roster-1.png']);
    assert.ok(bundleReport.bundledFiles['/uploads/mvp-portrait.webp']);

    // 4) Restore single JSON into a clean uploads/ directory
    const restoreReport = restoreBundledUploadedFiles(bundleReport.bundledFiles, destUploads);
    assert.equal(restoreReport.skipped.length, 0);
    assert.equal(restoreReport.restored.length, 6);
    assert.deepEqual(
      fs.readFileSync(path.join(destUploads, 'audio', 'arena-walkout-yt.m4a')),
      ytMusicBytes,
    );
    assert.deepEqual(
      fs.readFileSync(path.join(destUploads, 'video', 'fire-vfx-123.mp4')),
      vfxVideoBytes,
    );
    assert.deepEqual(fs.readFileSync(path.join(destUploads, 'theme-anthem.mp3')), directMusicBytes);
    assert.deepEqual(
      fs.readFileSync(path.join(destUploads, 'avatars', '76561198012345678.png')),
      avatarBytes,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('sanitizeLinkedMediaStem and resolveLinkedMediaCandidateUrl match team tags and player aliases preferring PNG', () => {
  assert.equal(sanitizeLinkedMediaStem('NAVI.svg'), 'NAVI');
  assert.equal(sanitizeLinkedMediaStem('  FaZe Clan! '), 'FaZe-Clan');
  assert.equal(sanitizeLinkedMediaStem('..'), '');

  const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-linked-'));
  try {
    fs.mkdirSync(path.join(tmpUploads, 'images'), { recursive: true });
    fs.mkdirSync(path.join(tmpUploads, 'avatars'), { recursive: true });

    fs.writeFileSync(path.join(tmpUploads, 'images', 'NAVI.svg'), '<svg></svg>');
    fs.writeFileSync(path.join(tmpUploads, 'images', 'NAVI.png'), Buffer.from('png'));
    fs.writeFileSync(path.join(tmpUploads, 'avatars', 's1mple.png'), Buffer.from('avatar'));

    // Prefers converted PNG over SVG for team tag match
    assert.equal(
      resolveLinkedMediaCandidateUrl(tmpUploads, ['NAVI', 'Natus Vincere']),
      '/uploads/images/NAVI.png',
    );
    // Case-insensitive match against player alias in uploads/avatars
    assert.equal(
      resolveLinkedMediaCandidateUrl(tmpUploads, ['S1MPLE', '76561198000000001']),
      '/uploads/avatars/s1mple.png',
    );
    // Returns null when no candidate matches
    assert.equal(resolveLinkedMediaCandidateUrl(tmpUploads, ['UnknownTeam']), null);
  } finally {
    fs.rmSync(tmpUploads, { recursive: true, force: true });
  }
});

test('inferBuiltInTimeoutTrackUrl and repairMissingTimeoutTracks heal stale /uploads/audio/timeout01..03-*.mp3 URLs', () => {
  assert.equal(
    inferBuiltInTimeoutTrackUrl('/uploads/audio/timeout01-1797930903080-pmlrl1.mp3'),
    '/timeout01.mp3',
  );
  assert.equal(inferBuiltInTimeoutTrackUrl('timeout02.MP3'), '/timeout02.mp3');
  assert.equal(inferBuiltInTimeoutTrackUrl('timeout03'), '/timeout03.mp3');
  assert.equal(inferBuiltInTimeoutTrackUrl('walkout-anthem.mp3'), null);

  const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-timeout-repair-'));
  try {
    fs.mkdirSync(path.join(tmpUploads, 'audio'), { recursive: true });
    fs.writeFileSync(path.join(tmpUploads, 'audio', 'existing-custom.mp3'), Buffer.from('mp3'));

    const { tracks, repairedCount } = repairMissingTimeoutTracks(
      [
        {
          id: 'to-1',
          category: 'TACTICAL_TIMEOUT',
          title: 'timeout01',
          fileName: 'timeout01.MP3',
          url: '/uploads/audio/timeout01-1797930903080-pmlrl1.mp3',
        },
        {
          id: 'to-2',
          category: 'TACTICAL_TIMEOUT',
          title: 'timeout02',
          fileName: 'timeout02.MP3',
          url: '/uploads/audio/timeout02-1797930904271-1mle94.mp3',
        },
        {
          id: 'to-existing',
          category: 'TACTICAL_TIMEOUT',
          title: 'Custom Existing',
          fileName: 'existing-custom.mp3',
          url: '/uploads/audio/existing-custom.mp3',
        },
        {
          id: 'sw-1',
          category: 'STREAM_WAIT',
          title: 'Break Track',
          fileName: 'break.mp3',
          url: '/uploads/audio/missing-break.mp3',
        },
      ],
      tmpUploads,
    );

    assert.equal(repairedCount, 2);
    assert.equal(tracks[0].url, '/timeout01.mp3');
    assert.equal(tracks[1].url, '/timeout02.mp3');
    assert.equal(tracks[2].url, '/uploads/audio/existing-custom.mp3');
    assert.equal(tracks[3].url, '/uploads/audio/missing-break.mp3');
  } finally {
    fs.rmSync(tmpUploads, { recursive: true, force: true });
  }
});



