/**
 * StageX Standalone CS2 Game State Integration (GSI) & SQLite Database Server
 * ----------------------------------------------------------------------------
 * Run locally alongside Counter-Strike 2:
 *   npx tsx server/gsi-server.ts
 *
 * Receives HTTP POST payloads from CS2 (`gamestate_integration_stagex.cfg`),
 * diffs key state transitions (kills, bomb plants, round phases), persists
 * tournament/match metadata to SQLite (`server/db.ts`), and relays updates
 * via Socket.io on port 3001 to the StageX React frontend.
 */

import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import multer from 'multer';
import { Server as SocketIOServer } from 'socket.io';
import {
  detectSteamCsInstallations,
  getFirstRunStatus,
  installStageXGsiConfig,
  markFirstRunCompleted,
} from './steamGsiSetup';
import {
  ObsReplayBridge,
  discoverLanAccessEndpoints,
  type ObsReplayClipContext,
  type ObsReplayConfigPatch,
  type ObsReplayStatus,
} from './obsReplayBridge';
import type { VideoFormat } from '@distube/ytdl-core';
import type {
  BroadcastAudioCommand,
  BroadcastStingerCommand,
  GsiDebugLogEntry,
  GsiGameSource,
  HudMode,
  KillfeedIngestConfig,
  KillfeedLogSource,
  KillfeedServiceStatus,
  RawCs2GsiPayload,
  StageXDatabaseSnapshot,
  TacticalTimeoutState,
  TeamSide,
  TournamentProfileMode,
  WebVetoActionPayload,
  WebVetoPresenceState,
  WebVetoRole,
  WebVetoRoomState,
} from '../src/types/stagex';
import {
  buildTournamentProfileSnapshot,
  cloneSnapshotDeep,
  createTournamentProfileId,
  isValidTournamentProfileId,
} from '../src/utils/tournamentProfileLogic';
import {
  applyWebVetoAction,
  convertWebVetoRoomToStageXVetoSteps,
  createEmptyPresenceState,
  isValidWebVetoRoomId,
  resolveFirstPlayableMapFromRoom,
  resolveWebVetoRole,
  sanitizeIncomingWebVetoRoom,
} from '../src/utils/webVetoEngine';
import { normalizeChromaKeyConfig } from '../src/utils/chromaKey';
import { normalizeHudThemeConfig } from '../src/utils/hudTheme';
import {
  ALLOWED_FONT_EXTENSIONS,
  COMMON_SYSTEM_FONT_FALLBACKS,
  mergeSystemFontLists,
  normalizeHudFontsConfig,
} from '../src/utils/hudFonts';
import {
  applyBrollAdvanceAction,
  normalizeBrollVersion,
  resolveActiveBrollClip,
  resolveBrollLoopMode,
  shouldAcceptIncomingBrollState,
  type BrollAdvanceAction,
} from '../src/utils/brollPlaybackLogic';
import {
  isSvgFilename,
  isSvgMimeType,
  sanitizeSvgBytes,
} from '../src/utils/svgSanitizer';
import {
  buildCanonicalYouTubeUrl,
  extractYouTubeVideoId,
  sanitizeAudioSlug,
} from '../src/utils/youtubeAudio';
import {
  convertAudioWithYoutubei,
  convertVideoWithYoutubei,
  type YouTubeEngineName,
} from './youtubeiExtractor';
import { resolvePostGameWinnerScene } from '../src/utils/seriesWinnerLogic';
import {
  advanceGsiStatsTracker,
  buildAutoSideSwapHalfKey,
  buildExportTournamentDb,
  buildGsiDebugEntry,
  buildMapEndStateSignature,
  clampHostTimescale,
  countImportedDbSummary,
  createInitialAutoSideSwapTracker,
  createInitialConsecutiveWinTracker,
  createInitialGsiStatsTracker,
  createInitialMapEndSeriesTracker,
  detectGsiGameVersion,
  detectZeroIndexedObserverSlots,
  evaluateAutoSideSwap,
  extractBundledFilesFromRawImport,
  getTrackerComputedStats,
  hydrateGsiStatsTrackerFromPlayers,
  inferGameSourceFromNetconLine,
  isValidGsiPayload,
  mergeGsiStatsIntoPlayers,
  normalizeImportedTournamentDb,
  normalizeMapKey,
  normalizeHudTeamOrder,
  normalizeObserverSlot,
  normalizeStingerCutPointMs,
  normalizeTeamMetadata,
  parseGsiBoolean,
  parseGsiNumber,
  createRoundRegressionGuardState,
  evaluateGsiRoundProgression,
  parseTimescaleFromConsoleLine,
  purgeLegacySeedEntries,
  resetGsiStatsTracker,
  resetPlayersGsiStats,
  resolveCanonicalCompletedRounds,
  resolveCanonicalObserverSlot,
  resolveForfeitSeriesScores,
  resolveGsiRoundSyncPolicy,
  resolveWinnerModeForGameOver,
  sanitizeBroadcastScene,
  sanitizeHudMode,
  stepConsecutiveWinTracker,
  stepMapEndSeriesTracker,
  syncActiveFixtureWithSeriesScores,
  syncVetoStepsWithLiveGsi,
  type AutoSideSwapTrackerState,
  type ConsecutiveWinTrackerState,
  type GsiStatsTracker,
  type MapEndSeriesTrackerState,
  type RoundRegressionGuardState,
} from '../src/utils/stagexLogic';
import { getAllPlayerSteamId64s } from '../src/utils/playerMatcher';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_FIXTURES_SCENE,
  DEFAULT_HUD_MODE,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG,
  DEFAULT_ON_FIRE_VIDEO_FILENAME,
  DEFAULT_ON_FIRE_VIDEO_URL,
  DEFAULT_OVERLAY_FLAGS,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TOURNAMENT,
  ensureBuiltInStartRoundTracks,
  resolveMasterHudBgUrlWithDefaultMigration,
  resolveOnFireChromaKeyWithBuiltinUpgrade,
  sanitizeCoachSteamIds,
  sanitizeFixturesSceneConfig,
  sanitizeOverlayFlags,
  sanitizeSceneSettings,
} from '../src/utils/defaultData';
import {
  advanceMatchHistoryFromGsi,
  createEmptyMatchHistoryDatabase,
  createInitialActiveRoundTracker,
  sanitizeMatchHistoryDatabase,
  syncSeriesAndVetoToMatchHistory,
  type ActiveRoundTracker,
} from '../src/utils/matchHistoryTracker';
import {
  advanceTimeoutCarouselTick,
  applyTimeoutCommand,
  computeTimeoutRemainingSec,
  createInitialTacticalTimeoutState,
  formatRoundWinOutcomeString,
  stepTimeoutFromGsi,
  type TacticalTimeoutCommand,
} from '../src/utils/tacticalTimeoutLogic';
import {
  BLOCKED_EXTERNAL_IMAGE_WARNING,
  isExternalHttpImageUrl,
  validateAndSniffImageBuffer,
  validateSafeExternalImageUrl,
} from '../src/utils/imageProxyValidation';
import {
  applyPhaseAudioActionToSnapshot,
  AUTO_CROSSFADE_OUT_DURATION_MS,
  AUTO_FADE_IN_DURATION_MS,
  AUTO_WINNER_SCENE_DELAY_MS,
  buildAudioSignature,
  buildBroadcastAudioCommand,
  createInitialPhaseAudioTracker,
  evaluatePhaseAudioTransition,
  isMapWinnerDeclared,
  resolveMusicTrackMetadata,
  selectTrackForPhaseAutoPlay,
  type PhaseAudioTrackerState,
} from '../src/utils/phaseAudioAutomation';
import { resolveVpkIconFilename } from '../src/utils/vpkIcons';
import { StageXDatabase } from './db';
import {
  bundleSnapshotUploadedFiles,
  inferBuiltInTimeoutTrackUrl,
  listPersistedUploadFiles,
  migrateLegacyUploadsToPrimary,
  readPersistedMediaManifest,
  repairMissingTimeoutTracks,
  resolveConfinedUploadPath,
  resolveLinkedMediaCandidateUrl,
  resolveUploadsDirectories,
  restoreBundledUploadedFiles,
  sanitizeLinkedMediaStem,
  verifySnapshotUploadedMedia,
} from './mediaPersistence';
import {
  fetchAndPersistSteamAvatar,
  normalizeSteamId64,
} from './steamAvatarService';
import {
  Cs2CommandBridge,
  detectLocalCs2CfgDir,
  detectLocalCsgoCfgDir,
} from './cs2CommandBridge';
import {
  buildAllHlaeNetconCommands,
  buildHlaeCampathXml,
  ensureCs2MirvScriptSnippet,
  HLAE_GAME_START_COMMANDS,
  HlaeManager,
  normalizeCs2BuildVersion,
  normalizeCsgoBuildVersion,
  normalizeHlaeTargetGame,
  openNativeExePicker,
  parseHlaeCampathXml,
  sanitizeHlaeCommandBatch,
  STAGEX_MIRV_SCRIPT_FILENAME,
} from './hlaeManager';
import {
  listDirectoriesAtPath,
  normalizePickTargetKind,
  openNativeDemoFilePicker,
  openNativeDirectoryPicker,
} from './directoryBrowser';
import { formatDemoClock, parseCsgoDemoAndBuildTimeline } from './csgoDemoAnalyser';
import { analysePreParsedDemoJsonText } from './preParsedJsonAnalyser';
import { parseDemoFileToReport } from './demoParser/dualDemoParser';
import {
  migrateLegacyDatabaseFilesIntoDbDir,
  resolveDbDirectory,
  resolvePathInsideRoot,
} from './dbDirectory';
import { resolveWritableDirectory, safeEnsureDir } from './writableDir';
import {
  DEFAULT_SHARED_CLIENT_PREFERENCES,
  mergeSharedClientPreferencesPatch,
  sanitizeSharedClientPreferences,
  type SharedClientPreferences,
} from '../src/utils/clientPreferences';
import { parseFreezetimeCameraCoords } from '../src/utils/smartObserverEngine';
import type {
  DemoAnalysisProgress,
  DemoTimelineCut,
  DirectorTimeline,
} from '../src/types/directorTimeline';
import type { ParsedDemoMatchReport } from '../src/types/demoParser';
import {
  ConsoleLogTailer,
  DEFAULT_KILLFEED_INGEST_CONFIG,
  KillfeedEngine,
  sanitizeKillfeedIngestConfigPatch,
  validateConsoleLogFilePath,
  type DemoKillEnrichmentHint,
  type KillfeedPlayerLookupContext,
} from './killfeedEngine';
import {
  buildCsgoMirvPglCommands,
  extractMirvPlayerDeathInput,
  MirvWebSocketBridge,
} from './mirvBridge';

function resolveServerPort(): number {
  const envPort = Number(process.env.PORT);
  if (Number.isFinite(envPort) && envPort > 0) return envPort;
  const portFlag = process.argv.find((arg) => arg.startsWith('--port='));
  if (portFlag) {
    const parsed = Number(portFlag.split('=')[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const fallbackPort = Number(process.env.STAGEX_GSI_PORT || 3000);
  return Number.isFinite(fallbackPort) && fallbackPort > 0 ? fallbackPort : 3000;
}

const PORT = resolveServerPort();
const HOST = '0.0.0.0';
const EXPECTED_AUTH_TOKEN = process.env.STAGEX_GSI_TOKEN || '';
const APP_ROOT = path.resolve(
  (process.env.STAGEX_APP_ROOT || '').trim() || process.cwd(),
);

const dataDirResolution = resolveDbDirectory(APP_ROOT, process.env);
const DATA_DIR = dataDirResolution.dir;
if (dataDirResolution.usedFallback) {
  console.warn(
    `[StageX Storage] Preferred DB dir "${dataDirResolution.failedPreferred || process.env.STAGEX_DB_DIR || process.env.DATA_DIR || ''}" is not writable; using fallback "${DATA_DIR}".`,
  );
}

const legacyDbMigration = migrateLegacyDatabaseFilesIntoDbDir(APP_ROOT, DATA_DIR);
if (legacyDbMigration.migratedFiles.length > 0) {
  console.log(
    `[StageX DB] Migrated ${legacyDbMigration.migratedFiles.length} legacy database/config file(s) into ${DATA_DIR}: ${legacyDbMigration.migratedFiles.join(', ')}`,
  );
}

const db = new StageXDatabase(
  process.env.STAGEX_DB_PATH || path.join(DATA_DIR, 'stagex.db'),
);
const STATE_JSON_PATH =
  process.env.STAGEX_STATE_JSON_PATH || path.join(DATA_DIR, 'stagex-state.json');
const MATCH_HISTORY_JSON_PATH =
  process.env.STAGEX_MATCH_HISTORY_PATH || path.join(DATA_DIR, 'match_history.json');
const VETO_ROOMS_JSON_PATH =
  process.env.STAGEX_VETO_ROOMS_PATH || path.join(DATA_DIR, 'veto-rooms.json');
const DIRECTOR_TIMELINE_JSON_PATH =
  process.env.STAGEX_DIRECTOR_TIMELINE_PATH || path.join(DATA_DIR, 'director_timeline.json');
const DEMO_REPORT_JSON_PATH =
  process.env.STAGEX_DEMO_REPORT_PATH || path.join(DATA_DIR, 'demo_report.json');
const PREFERENCES_JSON_PATH =
  resolvePathInsideRoot(DATA_DIR, 'stagex-preferences.json') ||
  path.join(DATA_DIR, 'stagex-preferences.json');
const DEMO_UPLOADS_DIR = path.resolve(DATA_DIR, 'demo-uploads');
safeEnsureDir(path.dirname(DIRECTOR_TIMELINE_JSON_PATH), 'DIRECTOR_TIMELINE_JSON_PATH');
safeEnsureDir(path.dirname(DEMO_REPORT_JSON_PATH), 'DEMO_REPORT_JSON_PATH');
safeEnsureDir(DEMO_UPLOADS_DIR, 'DEMO_UPLOADS_DIR');

const cs2CommandBridge = new Cs2CommandBridge({
  dataDir: DATA_DIR,
  envCfgDir: process.env.CS2_CFG_DIR || '',
  envCsgoCfgDir: process.env.CSGO_CFG_DIR || '',
  commandToken: process.env.CS2_COMMAND_TOKEN || '',
});

const hlaeManager = new HlaeManager({
  dataDir: DATA_DIR,
  gsiPort: PORT,
});

const OBS_REPLAY_CONFIG_JSON_PATH = path.join(DATA_DIR, 'obs-replay-config.json');
let emitObsReplayStatus = (_status: ObsReplayStatus): void => {};
const obsReplayBridge = new ObsReplayBridge({
  configFilePath: OBS_REPLAY_CONFIG_JSON_PATH,
  onStatusChange: (status) => {
    emitObsReplayStatus(status);
  },
});

const KILLFEED_CONFIG_JSON_PATH = path.join(DATA_DIR, 'killfeed-config.json');

let serverDbRevision = 1;
let lastServerStateUpdatedAtMs = Date.now();
let authoritativeSharedPreferences: SharedClientPreferences = {
  ...DEFAULT_SHARED_CLIENT_PREFERENCES,
};

function loadSharedPreferencesFromDisk(): SharedClientPreferences {
  try {
    if (!fs.existsSync(PREFERENCES_JSON_PATH)) {
      return { ...DEFAULT_SHARED_CLIENT_PREFERENCES };
    }
    const parsed = JSON.parse(fs.readFileSync(PREFERENCES_JSON_PATH, 'utf8'));
    return sanitizeSharedClientPreferences(parsed, DEFAULT_SHARED_CLIENT_PREFERENCES);
  } catch {
    return { ...DEFAULT_SHARED_CLIENT_PREFERENCES };
  }
}

function saveSharedPreferencesToDisk(prefs: SharedClientPreferences): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const clean = sanitizeSharedClientPreferences(prefs, authoritativeSharedPreferences);
    const tmpPath = `${PREFERENCES_JSON_PATH}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(clean, null, 2), 'utf8');
    fs.renameSync(tmpPath, PREFERENCES_JSON_PATH);
  } catch (err) {
    console.warn('[StageX DB] Failed to persist stagex-preferences.json:', err);
  }
}

authoritativeSharedPreferences = loadSharedPreferencesFromDisk();

function loadKillfeedIngestConfig(): KillfeedIngestConfig {
  try {
    if (!fs.existsSync(KILLFEED_CONFIG_JSON_PATH)) {
      return { ...DEFAULT_KILLFEED_INGEST_CONFIG };
    }
    const parsed = JSON.parse(fs.readFileSync(KILLFEED_CONFIG_JSON_PATH, 'utf8'));
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_KILLFEED_INGEST_CONFIG };
    }
    return sanitizeKillfeedIngestConfigPatch(
      parsed as Partial<KillfeedIngestConfig>,
      DEFAULT_KILLFEED_INGEST_CONFIG,
    );
  } catch {
    return { ...DEFAULT_KILLFEED_INGEST_CONFIG };
  }
}

function saveKillfeedIngestConfig(cfg: KillfeedIngestConfig): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(KILLFEED_CONFIG_JSON_PATH, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (err) {
    console.warn('[StageX Killfeed] Failed to persist killfeed config:', err);
  }
}

interface PersistedServerEnvelope {
  version: number;
  updatedAtMs: number;
  state: StageXDatabaseSnapshot;
  manualLiveTelemetry?: import('../src/types/stagex').LiveGsiTelemetry | null;
  timeoutState?: TacticalTimeoutState | null;
}

const app = express();
app.set('trust proxy', 1);

const openCorsOptions: cors.CorsOptions = {
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
};
const openCorsMiddleware = cors(openCorsOptions);

app.use((req: Request, res: Response, next: NextFunction) => {
  // When CS2_COMMAND_TOKEN is set, avoid wildcard CORS on protected command/filesystem endpoints
  const isProtectedCommandRoute =
    Boolean(process.env.CS2_COMMAND_TOKEN?.trim()) &&
    (req.path === '/command' ||
      req.path === '/api/command/batch' ||
      req.path === '/api/command/config' ||
      req.path === '/api/command/netcon-test' ||
      req.path === '/api/command/rcon-test' ||
      req.path === '/api/system/browse-directories' ||
      req.path === '/api/system/pick-directory' ||
      req.path === '/api/system/pick-demo' ||
      req.path === '/api/director/upload-demo' ||
      req.path === '/api/director/upload-json' ||
      req.path === '/api/director/timeline' ||
      req.path === '/api/director/timeline/override' ||
      req.path === '/api/director/timeline/cam-angles' ||
      req.path === '/api/demo/parse' ||
      req.path === '/api/demo/report' ||
      req.path === '/api/demo/report/export' ||
      req.path === '/api/killfeed/config' ||
      req.path === '/api/killfeed/test' ||
      req.path === '/api/killfeed/clear' ||
      req.path === '/api/killfeed/dispatch-mirv' ||
      req.path.startsWith('/api/obs-replay/') ||
      req.path.startsWith('/api/hlae/'));
  if (isProtectedCommandRoute) {
    const reqOrigin = req.headers.origin;
    if (typeof reqOrigin === 'string' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-stagex-command-token');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }
  openCorsMiddleware(req, res, next);
});
app.options('*', openCorsMiddleware);
app.options('/gsi', openCorsMiddleware);
app.options('/api/*', openCorsMiddleware);
app.post(
  '/api/killfeed/server-log',
  openCorsMiddleware,
  express.text({ type: '*/*', limit: '256kb' }),
  (req: Request, res: Response) => {
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const providedToken = extractCommandToken(req) || queryToken;
    if (!cs2CommandBridge.isTokenValid(providedToken)) {
      res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
      return;
    }

    const lines: string[] = [];
    const rawBody = req.body;
    if (typeof rawBody === 'string') {
      const trimmed = rawBody.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed) as {
            line?: unknown;
            lines?: unknown;
            log?: unknown;
          };
          if (Array.isArray(parsed)) {
            for (const entry of parsed) {
              if (typeof entry === 'string' && entry.trim()) lines.push(entry);
            }
          } else if (parsed && typeof parsed === 'object') {
            if (typeof parsed.line === 'string' && parsed.line.trim()) {
              lines.push(parsed.line);
            }
            if (Array.isArray(parsed.lines)) {
              for (const entry of parsed.lines) {
                if (typeof entry === 'string' && entry.trim()) lines.push(entry);
              }
            }
            if (typeof parsed.log === 'string' && parsed.log.trim()) {
              lines.push(...parsed.log.split(/\r?\n/));
            }
          }
        } catch {
          lines.push(...rawBody.split(/\r?\n/));
        }
      } else {
        lines.push(...rawBody.split(/\r?\n/));
      }
    } else if (rawBody && typeof rawBody === 'object') {
      const obj = rawBody as { line?: unknown; lines?: unknown; log?: unknown };
      if (typeof obj.line === 'string' && obj.line.trim()) lines.push(obj.line);
      if (Array.isArray(obj.lines)) {
        for (const entry of obj.lines) {
          if (typeof entry === 'string' && entry.trim()) lines.push(entry);
        }
      }
      if (typeof obj.log === 'string' && obj.log.trim()) {
        lines.push(...obj.log.split(/\r?\n/));
      }
    }

    const sanitizedLines = lines
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .slice(0, 200);

    ingestKillfeedLines(sanitizedLines, 'SERVER_LOG');
    res.status(200).json({
      ok: true,
      receivedLines: sanitizedLines.length,
      events: killfeedEngine.getActiveEvents(),
    });
  },
);
app.use('/gsi', openCorsMiddleware, (req: Request, _res: Response, next: NextFunction) => {
  if (!req.headers['content-type']) {
    req.headers['content-type'] = 'application/json';
  }
  next();
});
const largeTournamentImportJsonParser = express.json({
  limit: '400mb',
  type: ['application/json', 'application/*+json', 'text/plain'],
});
app.use('/api/db/import', largeTournamentImportJsonParser);
app.use('/api/profiles/import', largeTournamentImportJsonParser);
app.use('/api/state', largeTournamentImportJsonParser);
app.use(
  express.json({
    limit: '50mb',
    type: ['application/json', 'application/*+json', 'text/plain'],
  }),
);

const publicDir = path.resolve(APP_ROOT, 'public');
const { primaryUploadsDir: preferredUploadsDir, legacyPublicUploadsDir } =
  resolveUploadsDirectories(APP_ROOT);
const uploadsDirResolution = resolveWritableDirectory(
  [preferredUploadsDir, path.join(DATA_DIR, 'uploads')],
  'stagex-uploads',
);
const uploadsDir = uploadsDirResolution.dir;
const uploadsImagesDir = path.join(uploadsDir, 'images');
const uploadsAudioDir = path.join(uploadsDir, 'audio');
const uploadsVideoDir = path.join(uploadsDir, 'video');
const publicFontsDir = path.join(publicDir, 'fonts');
const rootFontsDir = path.resolve(APP_ROOT, 'fonts');
const publicIconsDir = path.join(publicDir, 'icons');
const publicMapIconsDir = path.join(publicDir, 'mapicons');
const publicMapScreenshotsDir = path.join(publicDir, 'mapscreenshot');
const rootCsgoMapScreenshotsDir = path.resolve(APP_ROOT, 'csgomapscreenshots');
const publicMinimapsDir = path.join(publicDir, 'minimaps');
const publicDocsDir = path.join(publicDir, 'docs');
const rootBghudDir = path.resolve(APP_ROOT, 'bghud');
safeEnsureDir(uploadsDir, 'uploadsDir');
safeEnsureDir(path.join(uploadsDir, 'avatars'), 'uploadsDir/avatars');
safeEnsureDir(uploadsImagesDir, 'uploadsDir/images');
safeEnsureDir(uploadsAudioDir, 'uploadsDir/audio');
safeEnsureDir(uploadsVideoDir, 'uploadsDir/video');
safeEnsureDir(publicFontsDir, 'public/fonts');
safeEnsureDir(publicIconsDir, 'public/icons');
safeEnsureDir(publicMapIconsDir, 'public/mapicons');
safeEnsureDir(publicMapScreenshotsDir, 'public/mapscreenshot');
safeEnsureDir(publicMinimapsDir, 'public/minimaps');
safeEnsureDir(publicDocsDir, 'public/docs');
safeEnsureDir(rootBghudDir, 'bghud');

const IMAGE_UPLOAD_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.svg',
  '.gif',
  '.bmp',
  '.ico',
  '.avif',
]);
const AUDIO_UPLOAD_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac']);
const VIDEO_UPLOAD_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v']);

function resolveUploadCategorySubdir(extOrFilename: string): '' | 'images' | 'audio' | 'video' {
  const ext = extOrFilename.startsWith('.')
    ? extOrFilename.toLowerCase()
    : path.extname(extOrFilename || '').toLowerCase();
  if (IMAGE_UPLOAD_EXTENSIONS.has(ext)) return 'images';
  if (AUDIO_UPLOAD_EXTENSIONS.has(ext)) return 'audio';
  if (VIDEO_UPLOAD_EXTENSIONS.has(ext)) return 'video';
  return '';
}

function resolveUploadSubdirPath(subdir: '' | 'images' | 'audio' | 'video'): string {
  if (subdir === 'images') return uploadsImagesDir;
  if (subdir === 'audio') return uploadsAudioDir;
  if (subdir === 'video') return uploadsVideoDir;
  return uploadsDir;
}

const ALLOWED_MEDIA_EXTENSIONS = new Set([
  ...VIDEO_UPLOAD_EXTENSIONS,
  ...AUDIO_UPLOAD_EXTENSIONS,
  ...IMAGE_UPLOAD_EXTENSIONS,
  // Broadcast HUD Custom Fonts
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
]);

function buildSafeUploadFilename(originalName: string, linkedNameRaw?: unknown): string {
  const baseName = path.basename(originalName || 'media');
  const rawExt = path.extname(baseName).toLowerCase();
  const safeExt = ALLOWED_MEDIA_EXTENSIONS.has(rawExt) ? rawExt : '.bin';
  const linkedStem =
    typeof linkedNameRaw === 'string' ? sanitizeLinkedMediaStem(linkedNameRaw) : '';
  if (linkedStem) {
    return `${linkedStem}${safeExt}`;
  }
  const rawStem = baseName.slice(0, baseName.length - path.extname(baseName).length);
  const safeStem =
    rawStem
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'media';
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `${safeStem}-${uniqueSuffix}${safeExt}`;
}

const mediaStorage = multer.diskStorage({
  destination: (_req, file, cb) => {
    const subdir = resolveUploadCategorySubdir(file.originalname || '');
    const targetDir = resolveUploadSubdirPath(subdir);
    fs.mkdirSync(targetDir, { recursive: true });
    cb(null, targetDir);
  },
  filename: (req, file, cb) => {
    const linkedName = typeof req.query?.linkedName === 'string' ? req.query.linkedName : undefined;
    cb(null, buildSafeUploadFilename(file.originalname, linkedName));
  },
});

const mediaUpload = multer({
  storage: mediaStorage,
  limits: {
    fileSize: 250 * 1024 * 1024, // 250 MB max per media asset
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
      cb(
        new Error(
          `Unsupported file extension "${ext || 'unknown'}". Allowed: ${Array.from(
            ALLOWED_MEDIA_EXTENSIONS,
          ).join(', ')}`,
        ),
      );
      return;
    }
    cb(null, true);
  },
});

const demoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(DEMO_UPLOADS_DIR, { recursive: true });
    cb(null, DEMO_UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const rawBase = path.basename(file.originalname || 'match.dem');
    const safeStem =
      rawBase
        .replace(/\.dem$/i, '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'demo';
    cb(null, `${safeStem}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.dem`);
  },
});

const demoUpload = multer({
  storage: demoStorage,
  limits: {
    fileSize: 1024 * 1024 * 1024, // 1 GB max uploaded .dem (for larger local files use filePath mode)
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext !== '.dem') {
      cb(new Error('Only CS2 or CS:GO .dem files are supported.'));
      return;
    }
    cb(null, true);
  },
});

const uploadsStaticOptions: Parameters<typeof express.static>[1] = {
  acceptRanges: true,
  maxAge: '1h',
  setHeaders: (res, filePath) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const lowerFile = filePath.toLowerCase();
    if (lowerFile.endsWith('.svg')) {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      );
    } else if (lowerFile.endsWith('.ttf')) {
      res.setHeader('Content-Type', 'font/ttf');
    } else if (lowerFile.endsWith('.otf')) {
      res.setHeader('Content-Type', 'font/otf');
    } else if (lowerFile.endsWith('.woff2')) {
      res.setHeader('Content-Type', 'font/woff2');
    } else if (lowerFile.endsWith('.woff')) {
      res.setHeader('Content-Type', 'font/woff');
    }
    const avatarsPrefix = `${path.resolve(uploadsDir, 'avatars')}${path.sep}`;
    const imagesPrefix = `${path.resolve(uploadsDir, 'images')}${path.sep}`;
    const resolvedFilePath = path.resolve(filePath);
    if (resolvedFilePath.startsWith(avatarsPrefix) || resolvedFilePath.startsWith(imagesPrefix)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
};
app.use('/uploads', express.static(uploadsDir, uploadsStaticOptions));
if (legacyPublicUploadsDir !== uploadsDir && fs.existsSync(legacyPublicUploadsDir)) {
  app.use('/uploads', express.static(legacyPublicUploadsDir, uploadsStaticOptions));
}
function resolveTimeoutMediaFile(timeoutTrackBase: string): string | null {
  const candidates = [
    path.resolve(APP_ROOT, `${timeoutTrackBase}.MP3`),
    path.resolve(APP_ROOT, `${timeoutTrackBase}.mp3`),
    path.resolve(APP_ROOT, 'public', `${timeoutTrackBase}.mp3`),
    path.resolve(APP_ROOT, 'public', `${timeoutTrackBase}.MP3`),
    path.resolve(APP_ROOT, 'dist', `${timeoutTrackBase}.mp3`),
    path.resolve(APP_ROOT, 'dist', `${timeoutTrackBase}.MP3`),
    path.resolve(uploadsDir, `${timeoutTrackBase}.mp3`),
    path.resolve(uploadsDir, `${timeoutTrackBase}.MP3`),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

// Graceful fallback for stale /uploads/audio/timeout01..03-*.mp3 URLs whose files were cleaned up:
// stream the real built-in timeout01..03.MP3 directly instead of returning 404.
app.get('/uploads/audio/:filename', (req: Request, res: Response, next: NextFunction) => {
  const inferredBuiltInUrl = inferBuiltInTimeoutTrackUrl(req.params.filename);
  if (!inferredBuiltInUrl) {
    next();
    return;
  }
  const baseName = inferredBuiltInUrl.replace(/^\/+|\.mp3$/gi, '');
  const candidate = resolveTimeoutMediaFile(baseName);
  if (!candidate) {
    next();
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', 'audio/mpeg');
  res.sendFile(candidate, { acceptRanges: true, cacheControl: false });
});
const fontStaticOptions: Parameters<typeof express.static>[1] = {
  maxAge: '7d',
  setHeaders: (res, filePath) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    const lower = filePath.toLowerCase();
    if (lower.endsWith('.otf')) {
      res.setHeader('Content-Type', 'font/otf');
    } else if (lower.endsWith('.ttf')) {
      res.setHeader('Content-Type', 'font/ttf');
    } else if (lower.endsWith('.woff2')) {
      res.setHeader('Content-Type', 'font/woff2');
    } else if (lower.endsWith('.woff')) {
      res.setHeader('Content-Type', 'font/woff');
    }
  },
};
app.use('/fonts', express.static(publicFontsDir, fontStaticOptions));
if (fs.existsSync(rootFontsDir)) {
  app.use('/fonts', express.static(rootFontsDir, fontStaticOptions));
}
app.use('/icons', express.static(publicIconsDir));
app.use('/mapicons', express.static(publicMapIconsDir, { maxAge: '1h' }));
app.use('/mapscreenshot', express.static(publicMapScreenshotsDir, { maxAge: '1h' }));
app.use(
  '/csgomapscreenshots',
  express.static(rootCsgoMapScreenshotsDir, {
    maxAge: '1h',
    setHeaders: (res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  }),
);
app.use(
  '/bghud',
  express.static(rootBghudDir, {
    maxAge: '1h',
    setHeaders: (res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  }),
);
app.use('/minimaps', express.static(publicMinimapsDir, { maxAge: '1h' }));
app.use('/docs', (req: Request, res: Response, next: NextFunction) => {
  const wantsDownload = req.query.download === '1' || req.query.download === 'true';
  if (wantsDownload && req.path.toLowerCase().endsWith('.pdf')) {
    const safeFilename = path.basename(req.path).replace(/[^a-zA-Z0-9._-]+/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
  }
  next();
}, express.static(publicDocsDir, {
  maxAge: '1h',
  setHeaders: (res, filePath) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (filePath.toLowerCase().endsWith('.pdf')) {
      res.setHeader('Content-Type', 'application/pdf');
    }
  },
}));
const publicScenebgPath = path.resolve(APP_ROOT, 'public', 'scenebg.png');
const rootScenebgPath = path.resolve(APP_ROOT, 'scenebg.png');
app.get('/scenebg.png', (_req: Request, res: Response, next: NextFunction) => {
  const candidate =
    fs.existsSync(publicScenebgPath) && fs.statSync(publicScenebgPath).isFile()
      ? publicScenebgPath
      : fs.existsSync(rootScenebgPath) && fs.statSync(rootScenebgPath).isFile()
      ? rootScenebgPath
      : null;
  if (candidate) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', 'image/png');
    res.sendFile(candidate);
    return;
  }
  next();
});
const publicStainedGlassBgPath = path.resolve(APP_ROOT, 'public', 'stained-glass-bg.jpg');
app.get('/stained-glass-bg.jpg', (_req: Request, res: Response, next: NextFunction) => {
  if (fs.existsSync(publicStainedGlassBgPath) && fs.statSync(publicStainedGlassBgPath).isFile()) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', 'image/jpeg');
    res.sendFile(publicStainedGlassBgPath);
    return;
  }
  next();
});

const serveRootOrPublicAsset = (routeName: string, fileName: string, contentType: string) => {
  app.get(routeName, (_req: Request, res: Response, next: NextFunction) => {
    const publicPath = path.resolve(APP_ROOT, 'public', fileName);
    const rootPath = path.resolve(APP_ROOT, fileName);
    const candidate =
      fs.existsSync(rootPath) && fs.statSync(rootPath).isFile()
        ? rootPath
        : fs.existsSync(publicPath) && fs.statSync(publicPath).isFile()
        ? publicPath
        : null;
    if (candidate) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Content-Type', contentType);
      res.sendFile(candidate);
      return;
    }
    next();
  });
};
serveRootOrPublicAsset('/blinded.svg', 'blinded.svg', 'image/svg+xml');
serveRootOrPublicAsset('/nothing.png', 'nothing.png', 'image/png');

const resolveExternalRootMedia = (filename: string): string | null => {
  const candidates = [
    path.resolve(APP_ROOT, filename),
    path.resolve(APP_ROOT, 'public', filename),
    path.resolve(APP_ROOT, 'dist', filename),
    path.resolve(uploadsDir, filename),
    path.resolve(APP_ROOT, 'uploads', filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
};

app.get('/stinger.mp3', (_req: Request, res: Response) => {
  const candidate = resolveExternalRootMedia('stinger.mp3');
  if (!candidate) {
    res.status(404).end('stinger.mp3 not found');
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', 'audio/mpeg');
  res.sendFile(candidate, { acceptRanges: true, cacheControl: false });
});

for (const timeoutTrackBase of ['timeout01', 'timeout02', 'timeout03'] as const) {
  for (const ext of ['mp3', 'MP3'] as const) {
    app.get(`/${timeoutTrackBase}.${ext}`, (_req: Request, res: Response) => {
      const candidate = resolveTimeoutMediaFile(timeoutTrackBase);
      if (!candidate) {
        res.status(404).end(`${timeoutTrackBase}.mp3 not found`);
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Type', 'audio/mpeg');
      res.sendFile(candidate, { acceptRanges: true, cacheControl: false });
    });
  }
}

app.get('/GAMEON.mp4', (_req: Request, res: Response) => {
  const candidate = resolveExternalRootMedia('GAMEON.mp4');
  if (!candidate) {
    res.status(404).end('GAMEON.mp4 not found');
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', 'video/mp4');
  res.sendFile(candidate, { acceptRanges: true, cacheControl: false });
});

app.get('/firevfx.mp4', (_req: Request, res: Response) => {
  const candidate = resolveExternalRootMedia('firevfx.mp4');
  if (!candidate) {
    res.status(404).end('firevfx.mp4 not found');
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', 'video/mp4');
  res.sendFile(candidate, { acceptRanges: true, cacheControl: false });
});

app.get('/fire.mp4', (_req: Request, res: Response) => {
  const candidate = resolveExternalRootMedia('fire.mp4');
  if (!candidate) {
    res.status(404).end('fire.mp4 not found');
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', 'video/mp4');
  res.sendFile(candidate, { acceptRanges: true, cacheControl: false });
});

app.get('/smoke.mp4', (_req: Request, res: Response) => {
  const candidate = resolveExternalRootMedia('smoke.mp4');
  if (!candidate) {
    res.status(404).end('smoke.mp4 not found');
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', 'video/mp4');
  res.sendFile(candidate, { acceptRanges: true, cacheControl: false });
});

const BUILTIN_START_ROUND_AUDIO_FILES = new Set([
  'startround_01.mp3',
  'startround_02.mp3',
  'startround_03.mp3',
]);

const serveBuiltInStartRoundAudio = (filename: string, res: Response) => {
  if (!BUILTIN_START_ROUND_AUDIO_FILES.has(filename)) {
    res.status(404).end('Audio asset not found');
    return;
  }
  const candidate =
    resolveExternalRootMedia(path.join('audio', filename)) ?? resolveExternalRootMedia(filename);
  if (!candidate) {
    res.status(404).end(`${filename} not found`);
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', 'audio/mpeg');
  res.sendFile(candidate, { acceptRanges: true, cacheControl: false });
};

app.get('/audio/:filename', (req: Request, res: Response) => {
  const filename = path.basename(String(req.params.filename ?? ''));
  serveBuiltInStartRoundAudio(filename, res);
});

app.get(['/startround_01.mp3', '/startround_02.mp3', '/startround_03.mp3'], (req: Request, res: Response) => {
  const filename = path.basename(req.path);
  serveBuiltInStartRoundAudio(filename, res);
});

const httpServer = http.createServer({ noDelay: true }, app);
httpServer.keepAliveTimeout = 65000;
httpServer.headersTimeout = 66000;
httpServer.on('connection', (tcpSocket) => {
  tcpSocket.setNoDelay(true);
  tcpSocket.setKeepAlive(true, 5000);
});

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  transports: ['websocket', 'polling'],
  perMessageDeflate: false,
  httpCompression: false,
  maxHttpBufferSize: 50 * 1024 * 1024,
  pingInterval: 25000,
  pingTimeout: 20000,
  connectTimeout: 20000,
});

io.engine.on('connection', (rawSocket: { request?: { socket?: { setNoDelay?: (noDelay?: boolean) => void } } }) => {
  rawSocket.request?.socket?.setNoDelay?.(true);
});

emitObsReplayStatus = (status: ObsReplayStatus) => {
  io.emit('stagex:obs_replay_status', status);
};

interface ConnectedClientMeta {
  role: 'hud' | 'operator';
  isObs: boolean;
  isOverlay: boolean;
}

const connectedClientsMap = new Map<string, ConnectedClientMeta>();

function computeClientStats() {
  let hudClients = 0;
  let obsClients = 0;
  let obsBrowserClients = 0;
  let overlayClients = 0;
  let operatorClients = 0;
  for (const meta of connectedClientsMap.values()) {
    if (meta.role === 'hud') {
      hudClients += 1;
      if (meta.isObs) {
        obsClients += 1;
        if (!meta.isOverlay) {
          obsBrowserClients += 1;
        }
      }
      if (meta.isOverlay) {
        overlayClients += 1;
      }
    } else {
      operatorClients += 1;
    }
  }
  return {
    totalClients: connectedClientsMap.size,
    hudClients,
    obsClients,
    obsBrowserClients,
    overlayClients,
    operatorClients,
  };
}

function emitClientStats() {
  io.emit('stagex:clients', computeClientStats());
}

interface BridgeCache {
  lastPayload: RawCs2GsiPayload | null;
  lastUpdatedMs: number | null;
  lastGameSource: GsiGameSource;
  debugLogs: GsiDebugLogEntry[];
  previousRoundKills: Map<string, number>;
  previousAliveState: Map<string, boolean>;
  lastMapName: string;
  lastMapRound: number;
  lastTotalScore: number;
  accumulatedRoundWins: Record<string, string>;
}

const cache: BridgeCache = {
  lastPayload: null,
  lastUpdatedMs: null,
  lastGameSource: 'UNKNOWN',
  debugLogs: [],
  previousRoundKills: new Map<string, number>(),
  previousAliveState: new Map<string, boolean>(),
  lastMapName: '',
  lastMapRound: 0,
  lastTotalScore: 0,
  accumulatedRoundWins: {},
};


let authoritativeState: StageXDatabaseSnapshot = db.getState();
let authoritativeManualLive: import('../src/types/stagex').LiveGsiTelemetry | null = null;
let authoritativeTimeoutState: TacticalTimeoutState = createInitialTacticalTimeoutState();
let authoritativeHudMode: HudMode = DEFAULT_HUD_MODE;
let timeoutCarouselTimer: ReturnType<typeof setInterval> | null = null;
let hasServerAuthoritativeState = db.hasAnyData();

let lastNetconGameSource: GsiGameSource = 'UNKNOWN';
let lastEmittedGameSource: GsiGameSource = 'UNKNOWN';
let lastGameSourceOrigin: 'GSI' | 'NETCON' | 'LAUNCH' | 'CONFIG' = 'GSI';

function resolveActiveDetectedGameSource(): GsiGameSource {
  if (cache.lastGameSource === 'CS2' || cache.lastGameSource === 'CSGO_LEGACY') {
    return cache.lastGameSource;
  }
  if (lastNetconGameSource === 'CS2' || lastNetconGameSource === 'CSGO_LEGACY') {
    return lastNetconGameSource;
  }
  const launched = hlaeManager.getLastLaunchedGame();
  if (launched === 'CS2' || launched === 'CSGO_LEGACY') {
    return launched;
  }
  return 'UNKNOWN';
}

function getCurrentHlaeStatus() {
  const detectedGame = resolveActiveDetectedGameSource();
  const bridgeTargetGame = cs2CommandBridge.getStatus(
    detectedGame,
    cache.lastPayload?.provider?.steamid ?? null,
  ).targetGame;
  return hlaeManager.getStatus(detectedGame, bridgeTargetGame);
}

function buildGameSourceSyncPayload(
  origin: 'GSI' | 'NETCON' | 'LAUNCH' | 'CONFIG' = lastGameSourceOrigin,
  detectedOverride?: GsiGameSource,
) {
  const detectedGame =
    detectedOverride && detectedOverride !== 'UNKNOWN'
      ? detectedOverride
      : resolveActiveDetectedGameSource();
  const bridgeTargetGame = cs2CommandBridge.getStatus(
    detectedGame,
    cache.lastPayload?.provider?.steamid ?? null,
  ).targetGame;
  const hlaeTargetGame = hlaeManager.getStatus(detectedGame, bridgeTargetGame).config.targetGame;
  return {
    gameSource: detectedGame,
    hlaeTargetGame,
    bridgeTargetGame,
    origin,
    updatedAtMs: Date.now(),
  };
}

const killfeedEngine = new KillfeedEngine(loadKillfeedIngestConfig());

function collectDemoKillHintsForCurrentRound(
  payload?: RawCs2GsiPayload | null,
): DemoKillEnrichmentHint[] {
  const effectivePayload = payload ?? cache.lastPayload;
  const rawMapName = effectivePayload?.map?.name?.trim() || '';
  const activeMapKey = rawMapName ? normalizeMapKey(rawMapName) : '';
  const gsiMapRound =
    effectivePayload?.map?.round !== undefined
      ? Math.max(0, Math.round(parseGsiNumber(effectivePayload.map.round, 0)))
      : 0;
  const gsiRoundPhase = (effectivePayload?.round?.phase ?? '').trim().toLowerCase();
  // CS2/CS:GO GSI increments map.round when round phase transitions to 'over'
  const activeRoundNumber =
    gsiRoundPhase === 'over' ? Math.max(1, gsiMapRound) : gsiMapRound + 1;

  if (
    authoritativeDirectorTimeline &&
    Array.isArray(authoritativeDirectorTimeline.rounds) &&
    authoritativeDirectorTimeline.rounds.length > 0
  ) {
    const timelineMapKey = normalizeMapKey(authoritativeDirectorTimeline.mapName || '');
    if (!activeMapKey || !timelineMapKey || timelineMapKey === activeMapKey) {
      const round = authoritativeDirectorTimeline.rounds.find(
        (r) => r.roundNumber === activeRoundNumber,
      );
      if (round && Array.isArray(round.events)) {
        const hints: DemoKillEnrichmentHint[] = [];
        for (const ev of round.events) {
          if (ev.kind !== 'player_death') continue;
          const assisterSteamId64 = ev.assisterSteamId64 ?? ev.flashAssistSteamId64 ?? null;
          const assisterName = ev.assisterName ?? ev.flashAssistName ?? null;
          hints.push({
            roundNumber: round.roundNumber,
            killerSteamId64: ev.actorSteamId64 ?? null,
            killerName: ev.actorName ?? null,
            victimSteamId64: ev.victimSteamId64 ?? null,
            victimName: ev.victimName ?? null,
            assisterSteamId64,
            assisterName,
            assisterSide: ev.assisterTeamSide ?? ev.actorTeamSide ?? null,
            weapon: ev.weapon ?? null,
            headshot: Boolean(ev.headshot),
            wallbang: Boolean(ev.wallbang),
            throughSmoke: Boolean(ev.throughSmoke),
            noScope: Boolean(ev.noScope),
            attackerBlind: Boolean(ev.attackerBlind),
            attackerInAir: Boolean(ev.attackerInAir),
            flashAssist: Boolean(ev.flashAssist),
          });
        }
        if (hints.length > 0) return hints;
      }
    }
  }

  if (
    authoritativeDemoReport &&
    Array.isArray(authoritativeDemoReport.combatEvents) &&
    authoritativeDemoReport.combatEvents.length > 0
  ) {
    const reportMapKey = normalizeMapKey(authoritativeDemoReport.matchMetadata?.mapName || '');
    if (!activeMapKey || !reportMapKey || reportMapKey === activeMapKey) {
      const hints: DemoKillEnrichmentHint[] = [];
      for (const ev of authoritativeDemoReport.combatEvents) {
        if (ev.kind !== 'kill' || ev.roundNumber !== activeRoundNumber) continue;
        hints.push({
          roundNumber: ev.roundNumber,
          killerSteamId64: ev.attackerSteamId64 ?? null,
          killerName: ev.attackerName ?? null,
          victimSteamId64: ev.victimSteamId64 ?? null,
          victimName: ev.victimName ?? null,
          assisterSteamId64: ev.assisterSteamId64 ?? null,
          assisterName: ev.assisterName ?? null,
          weapon: ev.weapon ?? null,
          headshot: Boolean(ev.headshot),
          wallbang: (ev.wallbangCount ?? 0) > 0,
          throughSmoke: Boolean(ev.throughSmoke),
          noScope: Boolean(ev.noScope),
          attackerBlind: Boolean(ev.blind),
          attackerInAir: Boolean(ev.attackerInAir),
          flashAssist: Boolean(ev.flashAssist),
        });
      }
      if (hints.length > 0) return hints;
    }
  }

  return [];
}

function buildKillfeedPlayerLookupContext(
  payloadOverride?: RawCs2GsiPayload | null,
): KillfeedPlayerLookupContext {
  const effectivePayload = payloadOverride ?? cache.lastPayload;
  const livePlayers: Array<{ steamId64: string; name: string; teamSide: TeamSide }> = [];
  const rawAllPlayers = effectivePayload?.allplayers;
  if (rawAllPlayers && typeof rawAllPlayers === 'object') {
    for (const [steamId64, p] of Object.entries(rawAllPlayers)) {
      if (!p || typeof p !== 'object') continue;
      const teamSide: TeamSide = p.team === 'CT' ? 'CT' : 'T';
      if (p.team === 'CT' || p.team === 'T') {
        livePlayers.push({
          steamId64,
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : steamId64,
          teamSide,
        });
      }
    }
  } else if (authoritativeManualLive?.players) {
    for (const p of authoritativeManualLive.players) {
      livePlayers.push({
        steamId64: p.steamId64,
        name: p.name,
        teamSide: p.teamSide,
      });
    }
  }

  return {
    livePlayers,
    directoryPlayers: authoritativeState.players ?? [],
    currentRound:
      effectivePayload?.map?.round !== undefined
        ? parseGsiNumber(effectivePayload.map.round, 0)
        : authoritativeManualLive?.map?.round,
    demoRoundKills: collectDemoKillHintsForCurrentRound(effectivePayload),
  };
}

function getKillfeedServiceStatus(): KillfeedServiceStatus {
  const tailerState = consoleLogTailer.getState();
  const bridgeStatus = cs2CommandBridge.getStatus(
    resolveActiveDetectedGameSource(),
    cache.lastPayload?.provider?.steamid ?? null,
  );
  return killfeedEngine.getStatus({
    detectedConsoleLogPaths: tailerState.detectedPaths,
    activeConsoleLogPath: tailerState.activePath,
    consoleLogWatching: tailerState.watching,
    consoleLogError: tailerState.error,
    netconConnected: bridgeStatus.netconConnected,
    netconPort: bridgeStatus.netconPort,
    netconLastRxAtMs: bridgeStatus.netconLastRxAtMs,
    mirvConnected: mirvBridge.isConnected(),
    mirvClientCount: mirvBridge.getClientCount(),
  });
}

const mirvBridge = new MirvWebSocketBridge({
  onFrameReceived: (nowMs) => {
    killfeedEngine.recordMirvFrame(nowMs);
  },
  onPlayerDeath: (death, nowMs) => {
    const res = killfeedEngine.ingestMirvPlayerDeath(
      death,
      buildKillfeedPlayerLookupContext(),
      nowMs,
    );
    if (res.changed) {
      emitKillfeedSync(true);
    }
  },
  onConnectionChange: (clientCount) => {
    console.log(
      `[StageX MIRV Bridge] HLAE WebSocket client ${clientCount > 0 ? 'connected' : 'disconnected'} (${clientCount} active)`,
    );
    emitKillfeedSync(true);
  },
});
mirvBridge.attachToHttpServer(httpServer, '/mirv');

function emitKillfeedSync(includeStatus = false): void {
  const payload = {
    events: killfeedEngine.getActiveEvents(),
    serverNowMs: Date.now(),
    ...(includeStatus ? { status: getKillfeedServiceStatus() } : {}),
  };
  io.emit('stagex:killfeed_sync', payload);
}

let activeHostTimescale = 1;
let activeHostTimescaleSource = 'DEFAULT';
let activeHostTimescaleUpdatedAtMs = Date.now();

function updateHostTimescale(nextScale: number, source: string): void {
  const clamped = clampHostTimescale(nextScale, 1);
  if (Math.abs(clamped - activeHostTimescale) < 0.004) return;
  activeHostTimescale = clamped;
  activeHostTimescaleSource = source;
  activeHostTimescaleUpdatedAtMs = Date.now();
  const rescaledKillfeed = killfeedEngine.setHostTimescale(
    activeHostTimescale,
    activeHostTimescaleUpdatedAtMs,
  );
  if (rescaledKillfeed) {
    emitKillfeedSync(false);
  }
  io.emit('stagex:timescale_sync', {
    hostTimescale: activeHostTimescale,
    source: activeHostTimescaleSource,
    updatedAtMs: activeHostTimescaleUpdatedAtMs,
  });
}

function inspectConsoleLineForTimescale(line: string, source: string): void {
  const parsed = parseTimescaleFromConsoleLine(line);
  if (parsed !== null) {
    updateHostTimescale(parsed, source);
  }
}

function ingestKillfeedLines(rawLines: string[], source: KillfeedLogSource): void {
  if (rawLines.length === 0) return;
  const ctx = buildKillfeedPlayerLookupContext();
  let anyChanged = false;
  for (const line of rawLines) {
    inspectConsoleLineForTimescale(line, source);
    const res = killfeedEngine.ingestLine(line, source, ctx);
    if (res.changed) {
      anyChanged = true;
    }
  }
  if (anyChanged) {
    emitKillfeedSync(true);
  }
}

function syncKillfeedConsoleLogHints(hlaeStatus = hlaeManager.getStatus()): void {
  consoleLogTailer.setHintPaths([
    hlaeStatus.resolved.cs2ExePath,
    hlaeStatus.resolved.csgoExePath,
  ]);
  const kfCfg = killfeedEngine.getConfig();
  if (kfCfg.enabled && kfCfg.consoleLogEnabled) {
    consoleLogTailer.start(200);
  }
}

const consoleLogTailer = new ConsoleLogTailer((line) => {
  ingestKillfeedLines([line], 'CONSOLE_LOG');
});
{
  const hlaeStatus = hlaeManager.getStatus();
  const kfCfg = killfeedEngine.getConfig();
  if (kfCfg.consoleLogPath) {
    consoleLogTailer.setConfiguredPath(kfCfg.consoleLogPath);
  }
  syncKillfeedConsoleLogHints(hlaeStatus);
}

cs2CommandBridge.onNetconConnect(() => {
  hlaeManager.killVconsole2IfAutoEnabled(resolveActiveDetectedGameSource());
});

cs2CommandBridge.onNetconLine((line) => {
  const inferred = inferGameSourceFromNetconLine(line);
  if (inferred === 'CS2' || inferred === 'CSGO_LEGACY') {
    lastNetconGameSource = inferred;
    if (cache.lastGameSource === 'UNKNOWN') {
      syncGameSourceToBroadcastAndRuleset(inferred, 'NETCON');
    }
  }
  ingestKillfeedLines([line], 'NETCON');
});

const killfeedMaintenanceTimer = setInterval(() => {
  if (killfeedEngine.pruneExpired()) {
    emitKillfeedSync(false);
  }
  const kfCfg = killfeedEngine.getConfig();
  if (kfCfg.enabled && kfCfg.netconAutoListen) {
    cs2CommandBridge.ensureNetconListenerConnected();
  }
}, 1500);
killfeedMaintenanceTimer.unref?.();

function buildAuthoritativeSyncPayload(): StageXDatabaseSnapshot {
  return {
    ...authoritativeState,
    hudMode: authoritativeHudMode,
  };
}

function broadcastHudModeState(): void {
  io.emit('stagex:hud_mode_sync', {
    hudMode: authoritativeHudMode,
  });
  io.emit('stagex:sync', buildAuthoritativeSyncPayload());
}

function syncGameSourceToBroadcastAndRuleset(
  candidateSource: GsiGameSource,
  origin: 'GSI' | 'NETCON' | 'LAUNCH' | 'CONFIG',
): void {
  const active = resolveActiveDetectedGameSource();
  const effective = active !== 'UNKNOWN' ? active : candidateSource;
  if (effective !== 'CS2' && effective !== 'CSGO_LEGACY') return;

  const gameChanged = effective !== lastEmittedGameSource;
  if (gameChanged || origin !== lastGameSourceOrigin) {
    lastEmittedGameSource = effective;
    lastGameSourceOrigin = origin;
    io.emit('stagex:game_source', buildGameSourceSyncPayload(origin, effective));
  }

  const desiredFormat = effective === 'CSGO_LEGACY' ? 'CSGO_MR15' : 'CS2_MR12';
  const currentFormat = authoritativeState.audioConfig?.halftimeFormat ?? 'CS2_MR12';
  if (currentFormat !== desiredFormat) {
    authoritativeState = db.syncState({
      ...authoritativeState,
      audioConfig: {
        ...authoritativeState.audioConfig,
        halftimeFormat: desiredFormat,
      },
    });
    hasServerAuthoritativeState = true;
    writePersistedEnvelope();
    io.emit('stagex:sync', buildAuthoritativeSyncPayload());
  }
}
let gsiStatsTracker: GsiStatsTracker = hydrateGsiStatsTrackerFromPlayers(authoritativeState.players);
let consecutiveWinTracker: ConsecutiveWinTrackerState = createInitialConsecutiveWinTracker({
  teamAConsecutiveWins: authoritativeState.matchConfig?.teamAWinStreak ?? 0,
  teamBConsecutiveWins: authoritativeState.matchConfig?.teamBWinStreak ?? 0,
  lastTeamASide: authoritativeState.matchConfig?.teamASide === 'T' ? 'T' : 'CT',
  hasBaselineScore: false,
});
let lastStatsPersistMs = 0;
let pendingStatsPersistTimer: ReturnType<typeof setTimeout> | null = null;
let authoritativeMatchHistory = createEmptyMatchHistoryDatabase();
let activeRoundTracker: ActiveRoundTracker = createInitialActiveRoundTracker();
let lastMatchHistoryPersistMs = 0;
let pendingMatchHistoryPersistTimer: ReturnType<typeof setTimeout> | null = null;
let autoSideSwapTracker: AutoSideSwapTrackerState = createInitialAutoSideSwapTracker();
let mapEndSeriesTracker: MapEndSeriesTrackerState = createInitialMapEndSeriesTracker();
const bootHasActiveTacticalTimeout =
  authoritativeTimeoutState.isActive &&
  authoritativeTimeoutState.callingSide !== 'PAUSED' &&
  authoritativeTimeoutState.callingSide !== 'ADMIN_PAUSE';
if (
  !bootHasActiveTacticalTimeout &&
  authoritativeState.audioConfig?.activeCategory === 'TACTICAL_TIMEOUT' &&
  authoritativeState.audioConfig?.isPlaying
) {
  authoritativeState = db.syncState({
    ...authoritativeState,
    audioConfig: {
      ...authoritativeState.audioConfig,
      isPlaying: false,
    },
  });
}
let phaseAudioTracker: PhaseAudioTrackerState = createInitialPhaseAudioTracker({
  activeScene: authoritativeState.activeScene,
  isTimeoutActive: authoritativeTimeoutState.isActive,
  timeoutCallingSide: authoritativeTimeoutState.callingSide,
  mapPhase: null,
  roundPhase: null,
  activeFixtureId: authoritativeState.activeFixtureId ?? null,
});
let pendingAutoFadeOutStopTimer: ReturnType<typeof setTimeout> | null = null;
let pendingAutoWinnerSceneTimer: ReturnType<typeof setTimeout> | null = null;
let lastObservedMapWinnerDeclared = false;
let lastServerAutoAudioMutationAtMs = 0;
let lastPreAutoAudioSignature = '';
let lastServerGsiMapEndMutationAtMs = 0;
let lastPreAutoMapEndSignature = '';
let lastAudioCommand: BroadcastAudioCommand | null = null;
let lastStingerCommand: BroadcastStingerCommand | null = null;
let freezetimeClockAnchor: { endsInSec: number; observedAtMs: number } | null = null;

function updateFreezetimeClockAnchor(
  roundPhase: string | null | undefined,
  phaseCountdownType: string | null | undefined,
  phaseEndsInSec: number | null | undefined,
  nowMs = Date.now(),
): void {
  const normRound = (roundPhase ?? '').trim().toLowerCase();
  const normCountdown = (phaseCountdownType ?? '').trim().toLowerCase();
  const isTimeoutCountdown =
    normCountdown === 'timeout_ct' || normCountdown === 'timeout_t' || normCountdown === 'paused';
  if (
    normRound === 'freezetime' &&
    !isTimeoutCountdown &&
    typeof phaseEndsInSec === 'number' &&
    Number.isFinite(phaseEndsInSec) &&
    phaseEndsInSec > 0
  ) {
    freezetimeClockAnchor = { endsInSec: phaseEndsInSec, observedAtMs: nowMs };
    return;
  }
  if (normRound !== 'freezetime') {
    freezetimeClockAnchor = null;
  }
}

function clearPendingAutoFadeOutTimer(): void {
  if (pendingAutoFadeOutStopTimer) {
    clearTimeout(pendingAutoFadeOutStopTimer);
    pendingAutoFadeOutStopTimer = null;
  }
}

function clearPendingAutoWinnerSceneTimer(): void {
  if (pendingAutoWinnerSceneTimer) {
    clearTimeout(pendingAutoWinnerSceneTimer);
    pendingAutoWinnerSceneTimer = null;
  }
}

function getCurrentObservedPhases(nowMs = Date.now()): {
  mapPhase: string | null;
  roundPhase: string | null;
  phaseCountdownType: string | null;
  ctScore: number | null;
  tScore: number | null;
  timeoutRemainingSec: number | null;
  freezetimeRemainingSec: number | null;
} {
  const mapPhase =
    cache.lastPayload?.map?.phase ?? authoritativeManualLive?.map?.phase ?? null;
  const roundPhase =
    cache.lastPayload?.round?.phase ?? authoritativeManualLive?.round?.phase ?? null;
  const phaseCountdownType =
    cache.lastPayload?.phase_countdowns?.phase ??
    authoritativeManualLive?.round?.phaseCountdownType ??
    null;

  const rawCtScore =
    cache.lastPayload?.map?.team_ct?.score ?? authoritativeManualLive?.map?.ctScore;
  const rawTScore =
    cache.lastPayload?.map?.team_t?.score ?? authoritativeManualLive?.map?.tScore;
  const ctScore = typeof rawCtScore === 'number' && Number.isFinite(rawCtScore) ? rawCtScore : null;
  const tScore = typeof rawTScore === 'number' && Number.isFinite(rawTScore) ? rawTScore : null;

  let timeoutRemainingSec: number | null = null;
  if (
    authoritativeTimeoutState.isActive &&
    authoritativeTimeoutState.callingSide !== 'PAUSED' &&
    authoritativeTimeoutState.callingSide !== 'ADMIN_PAUSE'
  ) {
    if (authoritativeTimeoutState.endsAtMs !== null) {
      timeoutRemainingSec = computeTimeoutRemainingSec(authoritativeTimeoutState, nowMs);
    } else if (cache.lastPayload?.phase_countdowns?.phase_ends_in !== undefined) {
      const parsed = parseGsiNumber(cache.lastPayload.phase_countdowns.phase_ends_in, NaN);
      timeoutRemainingSec = Number.isFinite(parsed) ? Math.max(0, parsed) : null;
    }
  }

  let freezetimeRemainingSec: number | null = null;
  const normRound = (roundPhase ?? '').trim().toLowerCase();
  if (normRound === 'freezetime' && !authoritativeTimeoutState.isActive) {
    if (freezetimeClockAnchor) {
      const elapsedSec = Math.max(0, (nowMs - freezetimeClockAnchor.observedAtMs) / 1000);
      freezetimeRemainingSec = Math.max(0, freezetimeClockAnchor.endsInSec - elapsedSec);
    } else if (cache.lastPayload?.phase_countdowns?.phase_ends_in !== undefined) {
      const parsed = parseGsiNumber(cache.lastPayload.phase_countdowns.phase_ends_in, NaN);
      freezetimeRemainingSec = Number.isFinite(parsed) ? Math.max(0, parsed) : null;
    } else if (
      typeof authoritativeManualLive?.round?.phaseEndsInSec === 'number' &&
      Number.isFinite(authoritativeManualLive.round.phaseEndsInSec)
    ) {
      freezetimeRemainingSec = Math.max(0, authoritativeManualLive.round.phaseEndsInSec);
    }
  }

  return {
    mapPhase,
    roundPhase,
    phaseCountdownType,
    ctScore,
    tScore,
    timeoutRemainingSec,
    freezetimeRemainingSec,
  };
}

function resolveServerPostGameWinnerScene(): 'SERIES_WINNER' | 'FINAL_MAP_SCORE' {
  const obs = getCurrentObservedPhases();
  const teamASide = authoritativeState.matchConfig.teamASide === 'T' ? 'T' : 'CT';
  let justWonMapSlot: 'teamA' | 'teamB' | null = null;
  if (obs.ctScore !== null && obs.tScore !== null && obs.ctScore !== obs.tScore) {
    const winningSide = obs.ctScore > obs.tScore ? 'CT' : 'T';
    justWonMapSlot = winningSide === teamASide ? 'teamA' : 'teamB';
  }
  return resolvePostGameWinnerScene({
    matchConfig: authoritativeState.matchConfig,
    isMapCompletionEvent: true,
    justWonMapSlot,
  });
}

function scheduleAutoWinnerSceneTransition(): void {
  clearPendingAutoWinnerSceneTimer();
  if (!authoritativeState.autoDirector?.autoSwitchWinnerOnGameOver) {
    return;
  }
  const initialTargetScene = resolveServerPostGameWinnerScene();
  if (authoritativeState.activeScene === initialTargetScene) {
    return;
  }

  pendingAutoWinnerSceneTimer = setTimeout(() => {
    pendingAutoWinnerSceneTimer = null;
    if (!authoritativeState.autoDirector?.autoSwitchWinnerOnGameOver) {
      return;
    }
    const targetScene = resolveServerPostGameWinnerScene();
    if (authoritativeState.activeScene === targetScene) {
      return;
    }

    let nextSceneSettings = authoritativeState.sceneSettings;
    if (authoritativeState.autoDirector.autoChooseWinnerModeOnGameOver !== false) {
      const activeFix =
        authoritativeState.fixtures.find((f) => f.id === authoritativeState.activeFixtureId) ?? null;
      const resolvedMode = resolveWinnerModeForGameOver({
        activeFixture: activeFix,
        matchConfig: authoritativeState.matchConfig,
      });
      nextSceneSettings = {
        ...authoritativeState.sceneSettings,
        winnerMode: resolvedMode,
      };
    }

    authoritativeState = db.syncState({
      ...authoritativeState,
      activeScene: targetScene,
      sceneSettings: nextSceneSettings,
    });
    hasServerAuthoritativeState = true;
    runServerPhaseAudioAutomation(Date.now(), false);
    writePersistedEnvelope();
    io.emit('stagex:sync', authoritativeState);
  }, AUTO_WINNER_SCENE_DELAY_MS);
}

function triggerServerManualMapWin(nowMs = Date.now()): BroadcastAudioCommand | null {
  lastObservedMapWinnerDeclared = true;
  scheduleAutoWinnerSceneTransition();

  if (authoritativeState.audioConfig.autoPlayPhaseTracks === false) {
    return null;
  }

  const alreadyPlayingWinner =
    authoritativeState.audioConfig.isPlaying &&
    authoritativeState.audioConfig.activeCategory === 'WINNER_CELEBRATION';
  if (alreadyPlayingWinner) {
    return lastAudioCommand;
  }

  const lastTrackIdInCategory =
    authoritativeState.audioConfig.categoryTrackCursor?.WINNER_CELEBRATION ??
    (authoritativeState.audioConfig.activeCategory === 'WINNER_CELEBRATION'
      ? authoritativeState.audioConfig.currentTrackId
      : null);
  const track = selectTrackForPhaseAutoPlay({
    tracks: authoritativeState.audioConfig.tracks,
    category: 'WINNER_CELEBRATION',
    shuffle: Boolean(authoritativeState.audioConfig.shuffle),
    lastTrackIdInCategory,
  });

  if (!track) {
    return null;
  }

  const { trackName, trackAuthor } = resolveMusicTrackMetadata(track);
  const action = {
    type: 'PLAY_TRACK' as const,
    category: 'WINNER_CELEBRATION' as const,
    track,
    trackName,
    trackAuthor,
    fadeInDurationMs: AUTO_FADE_IN_DURATION_MS,
    crossfadeOutDurationMs: AUTO_CROSSFADE_OUT_DURATION_MS,
    reason: 'GSI_MAP_WINNER' as const,
    triggeredAtMs: nowMs,
  };

  lastPreAutoAudioSignature = buildAudioSignature(authoritativeState.audioConfig);
  lastServerAutoAudioMutationAtMs = nowMs;
  clearPendingAutoFadeOutTimer();

  const updatedSnapshot = applyPhaseAudioActionToSnapshot(authoritativeState, action);
  authoritativeState = db.syncState(updatedSnapshot);
  hasServerAuthoritativeState = true;
  writePersistedEnvelope();

  const command = buildBroadcastAudioCommand(action);
  lastAudioCommand = command;
  io.emit('stagex:audio_command', command);
  io.emit('stagex:sync', authoritativeState);
  return command;
}

function runServerPhaseAudioAutomation(
  nowMs = Date.now(),
  emitSyncOnChange = true,
): BroadcastAudioCommand | null {
  const {
    mapPhase,
    roundPhase,
    phaseCountdownType,
    ctScore,
    tScore,
    timeoutRemainingSec,
    freezetimeRemainingSec,
  } = getCurrentObservedPhases(nowMs);

  const mapWinnerNow = isMapWinnerDeclared({
    mapPhase,
    ctScore,
    tScore,
    halftimeFormat: authoritativeState.audioConfig?.halftimeFormat,
  });

  if (mapWinnerNow && !lastObservedMapWinnerDeclared) {
    lastObservedMapWinnerDeclared = true;
    scheduleAutoWinnerSceneTransition();
  } else if (!mapWinnerNow && lastObservedMapWinnerDeclared) {
    lastObservedMapWinnerDeclared = false;
    clearPendingAutoWinnerSceneTimer();
  }

  const evaluation = evaluatePhaseAudioTransition(
    phaseAudioTracker,
    {
      activeScene: authoritativeState.activeScene,
      isTimeoutActive: authoritativeTimeoutState.isActive,
      timeoutCallingSide: authoritativeTimeoutState.callingSide,
      timeoutRemainingSec,
      freezetimeRemainingSec,
      phaseCountdownType,
      mapPhase,
      roundPhase,
      ctScore,
      tScore,
      halftimeFormat: authoritativeState.audioConfig?.halftimeFormat,
      activeFixtureId: authoritativeState.activeFixtureId ?? null,
    },
    authoritativeState.audioConfig,
    nowMs,
  );
  phaseAudioTracker = evaluation.nextTracker;
  ensureTimeoutCarouselTicker();

  if (!evaluation.action) {
    return null;
  }

  const action = evaluation.action;
  lastPreAutoAudioSignature = buildAudioSignature(authoritativeState.audioConfig);
  lastServerAutoAudioMutationAtMs = nowMs;

  clearPendingAutoFadeOutTimer();

  const updatedSnapshot = applyPhaseAudioActionToSnapshot(authoritativeState, action);
  authoritativeState = db.syncState(updatedSnapshot);
  hasServerAuthoritativeState = true;
  writePersistedEnvelopeAsync();

  const command = buildBroadcastAudioCommand(action);
  lastAudioCommand = command;
  io.emit('stagex:audio_command', command);

  if (emitSyncOnChange) {
    io.emit('stagex:sync', authoritativeState);
  }

  if (action.type === 'FADE_OUT_STOP') {
    const expectedNonce = action.fadeOutNonce;
    const stopDelayMs = Math.max(250, action.fadeDurationMs + 100);
    pendingAutoFadeOutStopTimer = setTimeout(() => {
      pendingAutoFadeOutStopTimer = null;
      if (
        authoritativeState.audioConfig.fadeOutNonce === expectedNonce &&
        authoritativeState.audioConfig.isPlaying
      ) {
        const stoppedSnapshot: StageXDatabaseSnapshot = {
          ...authoritativeState,
          audioConfig: {
            ...authoritativeState.audioConfig,
            isPlaying: false,
          },
        };
        authoritativeState = db.syncState(stoppedSnapshot);
        writePersistedEnvelopeAsync();
        io.emit('stagex:sync', authoritativeState);
      }
    }, stopDelayMs);
  }

  return command;
}

function resolveTimeoutTeamNames(): { ctTeamName: string; tTeamName: string } {
  const teams = authoritativeState.teams ?? [];
  const mc = authoritativeState.matchConfig;
  const teamA = teams.find((t) => t.id === mc?.teamAId);
  const teamB = teams.find((t) => t.id === mc?.teamBId);
  const teamAName = (teamA?.name || teamA?.shortName || 'TEAM A').trim();
  const teamBName = (teamB?.name || teamB?.shortName || 'TEAM B').trim();
  const teamASide: TeamSide = mc?.teamASide === 'T' ? 'T' : 'CT';
  return {
    ctTeamName: teamASide === 'CT' ? teamAName : teamBName,
    tTeamName: teamASide === 'T' ? teamAName : teamBName,
  };
}

function ensureTimeoutCarouselTicker(): void {
  const needsFreezetimeHandoffTicker =
    (phaseAudioTracker.timeoutMusicActive || phaseAudioTracker.startRoundQueuedAfterTimeout) &&
    !phaseAudioTracker.startRoundTriggeredForThisTimeout;
  if (authoritativeTimeoutState.isActive || needsFreezetimeHandoffTicker) {
    if (timeoutCarouselTimer) return;
    timeoutCarouselTimer = setInterval(() => {
      const nowMs = Date.now();
      if (authoritativeTimeoutState.isActive) {
        const { state, changed } = advanceTimeoutCarouselTick(authoritativeTimeoutState, nowMs);
        if (changed) {
          if (!state.isActive) {
            setAuthoritativeTimeoutState(state, true);
          } else {
            authoritativeTimeoutState = state;
            io.emit('stagex:timeout_sync', authoritativeTimeoutState);
            runServerPhaseAudioAutomation(nowMs, true);
          }
          return;
        }
      }
      // Wall-clock 250ms poll for post-timeout Timeout -> Freezetime Start Round handoff
      runServerPhaseAudioAutomation(nowMs, true);
    }, 250);
  } else if (timeoutCarouselTimer) {
    clearInterval(timeoutCarouselTimer);
    timeoutCarouselTimer = null;
  }
}

function setAuthoritativeTimeoutState(next: TacticalTimeoutState, persist = true): void {
  authoritativeTimeoutState = next;
  ensureTimeoutCarouselTicker();
  if (persist) {
    writePersistedEnvelope();
  }
  io.emit('stagex:timeout_sync', authoritativeTimeoutState);
  runServerPhaseAudioAutomation(Date.now(), true);
}

const STATE_PERSIST_DEBOUNCE_MS = 1500;
let envelopeWriteChain: Promise<void> = Promise.resolve();

function flushGsiStatsToDisk() {
  if (pendingStatsPersistTimer) {
    clearTimeout(pendingStatsPersistTimer);
    pendingStatsPersistTimer = null;
  }
  try {
    authoritativeState = db.syncState(authoritativeState);
    hasServerAuthoritativeState = true;
    writePersistedEnvelopeAsync();
    lastStatsPersistMs = Date.now();
  } catch (err) {
    console.warn('[StageX State Persistence] Deferred SQLite/state flush failed:', err);
  }
}

/**
 * 1500ms trailing debounce for SQLite + stagex-state.json persistence so rapid
 * live CS2 GSI ticks never block WebSocket broadcasts or the Node event loop.
 */
function scheduleGsiStatsPersist(immediate = false) {
  if (immediate) {
    flushGsiStatsToDisk();
    return;
  }
  if (pendingStatsPersistTimer) {
    clearTimeout(pendingStatsPersistTimer);
  }
  pendingStatsPersistTimer = setTimeout(() => {
    pendingStatsPersistTimer = null;
    flushGsiStatsToDisk();
  }, STATE_PERSIST_DEBOUNCE_MS);
}

function sanitizeIncomingSnapshot(snapshot: StageXDatabaseSnapshot): StageXDatabaseSnapshot {
  const cleanBrollPlaylist = Array.isArray(snapshot.branding?.brollPlaylist)
    ? snapshot.branding.brollPlaylist.filter(
        (item) => item && typeof item.url === 'string' && !/^blob:/i.test(item.url.trim()),
      )
    : [];
  const rawBrollUrl = typeof snapshot.branding?.brollVideoUrl === 'string' ? snapshot.branding.brollVideoUrl.trim() : '';
  const cleanBrollUrl = /^blob:/i.test(rawBrollUrl) ? (cleanBrollPlaylist[0]?.url ?? '') : rawBrollUrl;
  const cleanBrollFileName = /^blob:/i.test(rawBrollUrl)
    ? (cleanBrollPlaylist[0]?.fileName ?? '')
    : (snapshot.branding?.brollFileName ?? '');

  const filteredTracks = Array.isArray(snapshot.audioConfig?.tracks)
    ? snapshot.audioConfig.tracks.filter(
        (t) => t && typeof t.url === 'string' && !/^blob:/i.test(t.url.trim()),
      )
    : [];
  const { tracks: cleanTracks } = repairMissingTimeoutTracks(
    filteredTracks,
    uploadsDir,
    legacyPublicUploadsDir,
  );
  const rawStingerUrl = typeof snapshot.audioConfig?.stingerVideoUrl === 'string' ? snapshot.audioConfig.stingerVideoUrl.trim() : '';
  const cleanStingerUrl = /^blob:/i.test(rawStingerUrl) ? '' : rawStingerUrl;
  const rawPistolMode = snapshot.audioConfig?.pistolRoundStingerMode as string | undefined;
  const cleanPistolMode =
    rawPistolMode === 'COUNTDOWN_SHOWTIME' ? 'COUNTDOWN_SHOWTIME' : 'CUSTOM_STINGER';

  const cleanAudioRecord = { ...(snapshot.audioConfig as unknown as Record<string, unknown>) };
  delete cleanAudioRecord.h2hVideoUrl;
  delete cleanAudioRecord.h2hVideoFileName;
  delete cleanAudioRecord.h2hVideoDurationSec;
  delete cleanAudioRecord.h2hVideoHasAudio;
  delete cleanAudioRecord.h2hChromaKey;
  delete cleanAudioRecord.h2hStingerTriggerNonce;

  const stripBlobUrl = (raw: unknown): string => {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return /^blob:/i.test(trimmed) ? '' : trimmed;
  };
  const cleanSponsorLogos = Array.isArray(snapshot.branding?.sponsorLogos)
    ? snapshot.branding.sponsorLogos
        .map((logo) => ({
          ...logo,
          logoUrl: stripBlobUrl(logo?.logoUrl),
        }))
        .filter((logo) => Boolean(logo.logoUrl))
    : [];
  const sanitizedFixturesScene = sanitizeFixturesSceneConfig(snapshot.fixturesScene);
  const cleanFixturesScene = {
    ...sanitizedFixturesScene,
    rows: sanitizedFixturesScene.rows.map((row) => ({
      ...row,
      teamALogoUrl: stripBlobUrl(row.teamALogoUrl),
      teamBLogoUrl: stripBlobUrl(row.teamBLogoUrl),
    })),
  };

  return {
    ...snapshot,
    activeScene: sanitizeBroadcastScene(snapshot.activeScene),
    teams: (Array.isArray(snapshot.teams) ? snapshot.teams : [])
      .filter((t) => t && !LEGACY_SEED_TEAM_IDS.has(t.id))
      .map((t) =>
        normalizeTeamMetadata({
          ...t,
          logoUrl: stripBlobUrl(t.logoUrl),
        }),
      ),
    players: snapshot.players.filter((p) => p && !LEGACY_SEED_TEAM_IDS.has(p.teamId)),
    fixtures: Array.isArray(snapshot.fixtures)
      ? snapshot.fixtures.filter(
          (f) =>
            f &&
            !LEGACY_SEED_TEAM_IDS.has(f.teamAId) &&
            !LEGACY_SEED_TEAM_IDS.has(f.teamBId),
        )
      : [],
    matchConfig: {
      ...snapshot.matchConfig,
      hudTeamOrder: normalizeHudTeamOrder(snapshot.matchConfig?.hudTeamOrder),
      coachSteamIds: sanitizeCoachSteamIds(snapshot.matchConfig?.coachSteamIds),
      teamAId: LEGACY_SEED_TEAM_IDS.has(snapshot.matchConfig?.teamAId ?? '')
        ? ''
        : snapshot.matchConfig.teamAId,
      teamBId: LEGACY_SEED_TEAM_IDS.has(snapshot.matchConfig?.teamBId ?? '')
        ? ''
        : snapshot.matchConfig.teamBId,
    },
    overlayFlags: sanitizeOverlayFlags(snapshot.overlayFlags),
    sceneSettings: sanitizeSceneSettings(snapshot.sceneSettings),
    fixturesScene: cleanFixturesScene,
    branding: {
      ...snapshot.branding,
      keyArtUrl: stripBlobUrl(snapshot.branding?.keyArtUrl),
      organizerLogoUrl: stripBlobUrl(snapshot.branding?.organizerLogoUrl),
      sponsorLogoUrl: stripBlobUrl(snapshot.branding?.sponsorLogoUrl),
      sponsorLogos: cleanSponsorLogos,
      brollPlaylist: cleanBrollPlaylist,
      brollVideoUrl: cleanBrollUrl,
      brollFileName: cleanBrollFileName,
      brollActiveIndex:
        cleanBrollPlaylist.length > 0
          ? resolveActiveBrollClip(cleanBrollPlaylist, snapshot.branding).index
          : 0,
      brollActiveVideoId:
        cleanBrollPlaylist.length > 0
          ? resolveActiveBrollClip(cleanBrollPlaylist, snapshot.branding).videoId
          : null,
      brollLoopMode: resolveBrollLoopMode(snapshot.branding),
      brollLoop: resolveBrollLoopMode(snapshot.branding) !== 'OFF',
      brollShuffle: Boolean(snapshot.branding?.brollShuffle),
      brollVersion: normalizeBrollVersion(snapshot.branding?.brollVersion),
      brollPlaybackNonce: Math.max(
        normalizeBrollVersion(snapshot.branding?.brollPlaybackNonce),
        normalizeBrollVersion(snapshot.branding?.brollRestartNonce),
      ),
      brollRestartNonce: Math.max(
        normalizeBrollVersion(snapshot.branding?.brollPlaybackNonce),
        normalizeBrollVersion(snapshot.branding?.brollRestartNonce),
      ),
      brollLastTransitionToken: snapshot.branding?.brollLastTransitionToken ?? null,
      onFireYoutubeUrl:
        typeof snapshot.branding?.onFireYoutubeUrl === 'string' &&
        snapshot.branding.onFireYoutubeUrl.trim()
          ? snapshot.branding.onFireYoutubeUrl.trim()
          : DEFAULT_BRANDING.onFireYoutubeUrl,
      onFireVideoUrl:
        stripBlobUrl(snapshot.branding?.onFireVideoUrl) || DEFAULT_BRANDING.onFireVideoUrl,
      onFireVideoFileName: stripBlobUrl(snapshot.branding?.onFireVideoUrl)
        ? typeof snapshot.branding?.onFireVideoFileName === 'string'
          ? snapshot.branding.onFireVideoFileName.trim()
          : ''
        : DEFAULT_BRANDING.onFireVideoFileName,
      onFireChromaKey: normalizeChromaKeyConfig(
        resolveOnFireChromaKeyWithBuiltinUpgrade(
          snapshot.branding?.onFireChromaKey,
          stripBlobUrl(snapshot.branding?.onFireVideoUrl) || DEFAULT_BRANDING.onFireVideoUrl,
        ),
        true,
      ),
      masterHudBgUrl: resolveMasterHudBgUrlWithDefaultMigration(snapshot.branding?.masterHudBgUrl),
      hudTheme: normalizeHudThemeConfig(snapshot.branding?.hudTheme),
      hudFonts: normalizeHudFontsConfig(snapshot.branding?.hudFonts),
    },
    audioConfig: ensureBuiltInStartRoundTracks({
      ...(cleanAudioRecord as unknown as StageXDatabaseSnapshot['audioConfig']),
      tracks: cleanTracks,
      stingerVideoUrl: cleanStingerUrl,
      stingerFileName: cleanStingerUrl ? (snapshot.audioConfig?.stingerFileName ?? '') : '',
      stingerDurationSec: cleanStingerUrl ? (snapshot.audioConfig?.stingerDurationSec ?? 0) : 0,
      stingerCutPointMs: normalizeStingerCutPointMs(snapshot.audioConfig?.stingerCutPointMs),
      stingerChromaKey: normalizeChromaKeyConfig(snapshot.audioConfig?.stingerChromaKey),
      pistolRoundStingerMode: cleanPistolMode,
    }),
    tournament: {
      ...snapshot.tournament,
      id: snapshot.tournament?.id === 'stagex-main-event' ? '' : snapshot.tournament?.id ?? '',
      name: snapshot.tournament?.id === 'stagex-main-event' ? '' : snapshot.tournament?.name ?? '',
      groups: Array.isArray(snapshot.tournament?.groups)
        ? snapshot.tournament.groups.filter((g) => g && g.id !== 'grp-a' && g.id !== 'grp-b')
        : [],
    },
  };
}

function buildPersistedEnvelopeJson(): string {
  const envelope: PersistedServerEnvelope = {
    version: 1,
    updatedAtMs: Date.now(),
    state: authoritativeState,
    manualLiveTelemetry: authoritativeManualLive,
    timeoutState: authoritativeTimeoutState,
  };
  return JSON.stringify(envelope);
}

function writePersistedEnvelope() {
  try {
    const payloadJson = buildPersistedEnvelopeJson();
    const tmpPath = `${STATE_JSON_PATH}.tmp`;
    fs.writeFileSync(tmpPath, payloadJson, 'utf8');
    fs.renameSync(tmpPath, STATE_JSON_PATH);
  } catch (err) {
    console.warn('[StageX State Persistence] Failed to write state JSON:', err);
  }
}

function writePersistedEnvelopeAsync() {
  const payloadJson = buildPersistedEnvelopeJson();
  const tmpPath = `${STATE_JSON_PATH}.tmp`;
  envelopeWriteChain = envelopeWriteChain
    .then(async () => {
      await fs.promises.writeFile(tmpPath, payloadJson, 'utf8');
      await fs.promises.rename(tmpPath, STATE_JSON_PATH);
    })
    .catch((err) => {
      console.warn('[StageX State Persistence] Async write state JSON failed:', err);
    });
}

let matchHistoryWriteChain: Promise<void> = Promise.resolve();

function writeMatchHistoryToDisk() {
  try {
    const tmpPath = `${MATCH_HISTORY_JSON_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(authoritativeMatchHistory, null, 2), 'utf8');
    fs.renameSync(tmpPath, MATCH_HISTORY_JSON_PATH);
    lastMatchHistoryPersistMs = Date.now();
  } catch (err) {
    console.warn('[StageX Match History] Failed to write match_history.json:', err);
  }
}

function writeMatchHistoryToDiskAsync() {
  const serialized = JSON.stringify(authoritativeMatchHistory, null, 2);
  const tmpPath = `${MATCH_HISTORY_JSON_PATH}.tmp`;
  matchHistoryWriteChain = matchHistoryWriteChain
    .then(async () => {
      await fs.promises.writeFile(tmpPath, serialized, 'utf8');
      await fs.promises.rename(tmpPath, MATCH_HISTORY_JSON_PATH);
      lastMatchHistoryPersistMs = Date.now();
    })
    .catch((err) => {
      console.warn('[StageX Match History] Async write match_history.json failed:', err);
    });
}

function scheduleMatchHistoryPersist(immediate = false) {
  if (immediate) {
    if (pendingMatchHistoryPersistTimer) {
      clearTimeout(pendingMatchHistoryPersistTimer);
      pendingMatchHistoryPersistTimer = null;
    }
    writeMatchHistoryToDisk();
    return;
  }
  if (pendingMatchHistoryPersistTimer) {
    clearTimeout(pendingMatchHistoryPersistTimer);
  }
  pendingMatchHistoryPersistTimer = setTimeout(() => {
    pendingMatchHistoryPersistTimer = null;
    writeMatchHistoryToDiskAsync();
  }, STATE_PERSIST_DEBOUNCE_MS);
}

function hydrateMatchHistoryFromDiskOnBoot() {
  try {
    if (fs.existsSync(MATCH_HISTORY_JSON_PATH)) {
      const raw = fs.readFileSync(MATCH_HISTORY_JSON_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      authoritativeMatchHistory = sanitizeMatchHistoryDatabase(parsed);
      console.log(
        `[StageX Match History] Loaded ${Object.keys(authoritativeMatchHistory.maps).length} map(s) & ${Object.keys(authoritativeMatchHistory.series).length} series from ${MATCH_HISTORY_JSON_PATH}`,
      );
    } else {
      authoritativeMatchHistory = createEmptyMatchHistoryDatabase();
      writeMatchHistoryToDisk();
    }
  } catch (err) {
    console.warn('[StageX Match History] Failed to read match_history.json, initializing empty:', err);
    authoritativeMatchHistory = createEmptyMatchHistoryDatabase();
  }
}

function hydrateStateFromDiskOnBoot() {
  try {
    const migratedOnBoot = migrateLegacyUploadsToPrimary(uploadsDir, legacyPublicUploadsDir);
    if (migratedOnBoot.length > 0) {
      console.log(
        `[StageX Media Persistence] Migrated ${migratedOnBoot.length} legacy uploaded file(s) into permanent root uploads/ directory.`,
      );
    }

    if (fs.existsSync(STATE_JSON_PATH)) {
      const raw = fs.readFileSync(STATE_JSON_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedServerEnvelope>;
      if (parsed && parsed.state && Array.isArray(parsed.state.teams) && Array.isArray(parsed.state.players)) {
        const { cleaned: purgedRaw, didPurge: didPurgeRaw } = purgeLegacySeedEntries(parsed.state);
        const sanitized = sanitizeIncomingSnapshot(purgedRaw);
        const { cleaned, didPurge: didPurgeSanitized } = purgeLegacySeedEntries(sanitized);
        const rawTrackUrls = (parsed.state.audioConfig?.tracks ?? []).map((t) => t?.url ?? '').join('|');
        const cleanedTrackUrls = (cleaned.audioConfig?.tracks ?? []).map((t) => t?.url ?? '').join('|');
        const didPurge =
          didPurgeRaw ||
          didPurgeSanitized ||
          rawTrackUrls !== cleanedTrackUrls ||
          cleaned.teams.length !== parsed.state.teams.length ||
          cleaned.players.length !== parsed.state.players.length;
        authoritativeState = db.syncState(cleaned);
        authoritativeManualLive = parsed.manualLiveTelemetry ?? null;
        if (parsed.timeoutState && typeof parsed.timeoutState.ctTimeoutsRemaining === 'number') {
          const restored = parsed.timeoutState;
          const stillValid =
            restored.isActive &&
            (restored.callingSide === 'PAUSED' ||
              restored.callingSide === 'ADMIN_PAUSE' ||
              (restored.endsAtMs !== null && restored.endsAtMs > Date.now()));
          authoritativeTimeoutState = stillValid
            ? restored
            : {
                ...createInitialTacticalTimeoutState(),
                ctTimeoutsRemaining: restored.ctTimeoutsRemaining,
                tTimeoutsRemaining: restored.tTimeoutsRemaining,
              };
          ensureTimeoutCarouselTicker();
        }
        hasServerAuthoritativeState = didPurge ? true : db.hasAnyData();
        gsiStatsTracker = hydrateGsiStatsTrackerFromPlayers(authoritativeState.players);
        consecutiveWinTracker = createInitialConsecutiveWinTracker({
          teamAConsecutiveWins: authoritativeState.matchConfig?.teamAWinStreak ?? 0,
          teamBConsecutiveWins: authoritativeState.matchConfig?.teamBWinStreak ?? 0,
          lastCtScore: authoritativeManualLive?.map?.ctScore ?? 0,
          lastTScore: authoritativeManualLive?.map?.tScore ?? 0,
          lastTeamASide: authoritativeState.matchConfig?.teamASide === 'T' ? 'T' : 'CT',
          hasBaselineScore: Boolean(authoritativeManualLive?.map),
        });
        phaseAudioTracker = createInitialPhaseAudioTracker({
          activeScene: authoritativeState.activeScene,
          isTimeoutActive: authoritativeTimeoutState.isActive,
          timeoutCallingSide: authoritativeTimeoutState.callingSide,
          mapPhase: authoritativeManualLive?.map?.phase ?? null,
          roundPhase: authoritativeManualLive?.round?.phase ?? null,
        });
        const mediaReport = verifySnapshotUploadedMedia(
          authoritativeState,
          uploadsDir,
          legacyPublicUploadsDir,
        );
        if (mediaReport.totalReferenced > 0) {
          console.log(
            `[StageX Media Persistence] Verified ${mediaReport.verified.length}/${mediaReport.totalReferenced} uploaded media asset(s) on boot${
              mediaReport.missing.length > 0 ? ` (${mediaReport.missing.length} missing)` : ''
            }.`,
          );
        }
        if (didPurge) {
          writePersistedEnvelope();
          console.log('[StageX State Persistence] Auto-purged legacy seed entries and rewrote state JSON + SQLite.');
        } else {
          console.log(`[StageX State Persistence] Restored broadcast state from ${STATE_JSON_PATH}`);
        }
        return;
      }
    }

    // Fallback: hydrate directly from SQLite when JSON envelope is not present yet
    if (db.hasAnyData()) {
      const sqliteSnapshot = db.getState();
      const { cleaned: purgedSqlite, didPurge: didPurgeRaw } = purgeLegacySeedEntries(sqliteSnapshot);
      const sanitizedSqlite = sanitizeIncomingSnapshot(purgedSqlite);
      const { cleaned, didPurge: didPurgeSanitized } = purgeLegacySeedEntries(sanitizedSqlite);
      const rawSqliteTrackUrls = (sqliteSnapshot.audioConfig?.tracks ?? []).map((t) => t?.url ?? '').join('|');
      const cleanedSqliteTrackUrls = (cleaned.audioConfig?.tracks ?? []).map((t) => t?.url ?? '').join('|');
      const didPurge =
        didPurgeRaw ||
        didPurgeSanitized ||
        rawSqliteTrackUrls !== cleanedSqliteTrackUrls ||
        cleaned.teams.length !== sqliteSnapshot.teams.length ||
        cleaned.players.length !== sqliteSnapshot.players.length;
      authoritativeState = didPurge ? db.syncState(cleaned) : cleaned;
      hasServerAuthoritativeState = true;
      gsiStatsTracker = hydrateGsiStatsTrackerFromPlayers(authoritativeState.players);
      const mediaReport = verifySnapshotUploadedMedia(
        authoritativeState,
        uploadsDir,
        legacyPublicUploadsDir,
      );
      if (mediaReport.totalReferenced > 0) {
        console.log(
          `[StageX Media Persistence] Verified ${mediaReport.verified.length}/${mediaReport.totalReferenced} uploaded media asset(s) from SQLite on boot.`,
        );
      }
      if (didPurge) {
        writePersistedEnvelope();
        console.log('[StageX State Persistence] Auto-purged legacy seed entries from SQLite on startup.');
      }
    }
  } catch (err) {
    console.warn('[StageX State Persistence] Failed to load persisted JSON state:', err);
  }
}

function persistAndBroadcastSnapshot(
  snapshot: StageXDatabaseSnapshot,
  sourceSocketId?: string,
): StageXDatabaseSnapshot {
  const sanitizedSnapshot = sanitizeIncomingSnapshot(snapshot);
  const currentStatsPatch = getTrackerComputedStats(gsiStatsTracker);
  const nowMs = Date.now();

  // Protect against duplicate HTTP /api/sync arriving milliseconds after stagex:push_state
  // with a stale pre-auto-trigger audioConfig that would otherwise clobber newly triggered phase audio.
  const incomingAudioSig = buildAudioSignature(sanitizedSnapshot.audioConfig);
  const isStalePostAutoAudioEcho =
    Boolean(lastPreAutoAudioSignature) &&
    nowMs - lastServerAutoAudioMutationAtMs < 1500 &&
    incomingAudioSig === lastPreAutoAudioSignature;

  const resolvedAudioConfig = isStalePostAutoAudioEcho
    ? {
        ...sanitizedSnapshot.audioConfig,
        activeCategory: authoritativeState.audioConfig.activeCategory,
        currentTrackId: authoritativeState.audioConfig.currentTrackId,
        isPlaying: authoritativeState.audioConfig.isPlaying,
        fadeOutNonce: authoritativeState.audioConfig.fadeOutNonce,
        categoryTrackCursor:
          authoritativeState.audioConfig.categoryTrackCursor ??
          sanitizedSnapshot.audioConfig.categoryTrackCursor,
      }
    : sanitizedSnapshot.audioConfig;

  const resolvedBreakTimer = isStalePostAutoAudioEcho
    ? {
        ...sanitizedSnapshot.breakTimer,
        trackName: authoritativeState.breakTimer.trackName,
        trackAuthor: authoritativeState.breakTimer.trackAuthor,
      }
    : sanitizedSnapshot.breakTimer;

  if (
    !isStalePostAutoAudioEcho &&
    resolvedAudioConfig.fadeOutNonce !== authoritativeState.audioConfig.fadeOutNonce
  ) {
    clearPendingAutoFadeOutTimer();
  }
  if (!isStalePostAutoAudioEcho && !resolvedAudioConfig.isPlaying) {
    clearPendingAutoFadeOutTimer();
  }

  if (sanitizedSnapshot.activeScene !== authoritativeState.activeScene) {
    clearPendingAutoWinnerSceneTimer();
  }

  // Monotonic brollVersion guard: never let a stale Manager snapshot overwrite a newer server B-Roll advance.
  const serverBranding = authoritativeState.branding;
  const acceptedIncomingBroll = shouldAcceptIncomingBrollState(serverBranding, sanitizedSnapshot.branding);
  const resolvedBranding = acceptedIncomingBroll
    ? sanitizedSnapshot.branding
    : {
        ...sanitizedSnapshot.branding,
        brollPlaylist: serverBranding.brollPlaylist,
        brollActiveIndex: serverBranding.brollActiveIndex,
        brollActiveVideoId: serverBranding.brollActiveVideoId ?? null,
        brollVideoUrl: serverBranding.brollVideoUrl,
        brollFileName: serverBranding.brollFileName,
        brollTransparentCutout: serverBranding.brollTransparentCutout,
        brollIsPlaying: serverBranding.brollIsPlaying,
        brollVolume: serverBranding.brollVolume,
        brollLoop: serverBranding.brollLoop,
        brollLoopMode: resolveBrollLoopMode(serverBranding),
        brollShuffle: Boolean(serverBranding.brollShuffle),
        brollVersion: normalizeBrollVersion(serverBranding.brollVersion),
        brollPlaybackNonce: serverBranding.brollPlaybackNonce ?? serverBranding.brollRestartNonce ?? 0,
        brollRestartNonce: serverBranding.brollRestartNonce ?? serverBranding.brollPlaybackNonce ?? 0,
        brollLastTransitionToken: serverBranding.brollLastTransitionToken ?? null,
      };

  const incomingMapEndSig = buildMapEndStateSignature(
    sanitizedSnapshot.matchConfig,
    sanitizedSnapshot.fixtures,
    sanitizedSnapshot.activeFixtureId ?? null,
  );
  const isStalePostAutoMapEndEcho =
    Boolean(lastPreAutoMapEndSignature) &&
    nowMs - lastServerGsiMapEndMutationAtMs < 1500 &&
    incomingMapEndSig === lastPreAutoMapEndSignature;

  const resolvedMatchConfig = isStalePostAutoMapEndEcho
    ? {
        ...sanitizedSnapshot.matchConfig,
        vetoSteps: authoritativeState.matchConfig.vetoSteps,
        teamASeriesScore: authoritativeState.matchConfig.teamASeriesScore,
        teamBSeriesScore: authoritativeState.matchConfig.teamBSeriesScore,
        currentMapName: authoritativeState.matchConfig.currentMapName,
      }
    : sanitizedSnapshot.matchConfig;

  const resolvedFixtures = isStalePostAutoMapEndEcho
    ? authoritativeState.fixtures
    : sanitizedSnapshot.fixtures;

  const mergedSnapshot: StageXDatabaseSnapshot = {
    ...sanitizedSnapshot,
    matchConfig: resolvedMatchConfig,
    fixtures: resolvedFixtures,
    branding: resolvedBranding,
    audioConfig: resolvedAudioConfig,
    breakTimer: resolvedBreakTimer,
    players: mergeGsiStatsIntoPlayers(sanitizedSnapshot.players, currentStatsPatch),
  };
  const prevTeamASide = authoritativeState.matchConfig?.teamASide === 'T' ? 'T' : 'CT';
  const saved = db.syncState(mergedSnapshot);
  authoritativeState = saved;
  hasServerAuthoritativeState = true;
  gsiStatsTracker = hydrateGsiStatsTrackerFromPlayers(saved.players, gsiStatsTracker);
  const nextSavedTeamASide: TeamSide = saved.matchConfig?.teamASide === 'T' ? 'T' : 'CT';
  if (nextSavedTeamASide !== prevTeamASide) {
    const activeMapName = (
      cache.lastMapName ||
      authoritativeManualLive?.map?.name ||
      saved.matchConfig?.currentMapName ||
      'default'
    )
      .trim()
      .toLowerCase();
    const activeRound =
      cache.lastPayload?.map?.round ?? authoritativeManualLive?.map?.round ?? 0;
    const activeCt =
      cache.lastPayload?.map?.team_ct?.score ?? authoritativeManualLive?.map?.ctScore ?? 0;
    const activeT =
      cache.lastPayload?.map?.team_t?.score ?? authoritativeManualLive?.map?.tScore ?? 0;
    const manualHalfKey = buildAutoSideSwapHalfKey(
      activeMapName,
      saved.audioConfig?.halftimeFormat,
      activeRound,
      activeCt,
      activeT,
    );
    autoSideSwapTracker = {
      ...autoSideSwapTracker,
      lastSwappedHalfKey: manualHalfKey,
      syncedSlotEvidenceHalfKey: manualHalfKey,
      manualLockedHalfKey: manualHalfKey,
      prevMapName: activeMapName,
      prevEffectiveRound: activeRound > 0 ? activeRound : activeCt + activeT,
      prevMapPhase: cache.lastPayload?.map?.phase ?? autoSideSwapTracker.prevMapPhase,
    };
  }
  consecutiveWinTracker = {
    ...consecutiveWinTracker,
    teamAConsecutiveWins: Math.max(0, Math.floor(saved.matchConfig?.teamAWinStreak ?? 0)),
    teamBConsecutiveWins: Math.max(0, Math.floor(saved.matchConfig?.teamBWinStreak ?? 0)),
    lastTeamASide: nextSavedTeamASide,
  };

  // Sync series & veto actions into match_history.json
  authoritativeMatchHistory = syncSeriesAndVetoToMatchHistory(authoritativeMatchHistory, {
    activeFixtureId: saved.activeFixtureId ?? null,
    matchConfig: saved.matchConfig,
    teams: saved.teams,
    fixtures: saved.fixtures,
    halftimeFormat: saved.audioConfig?.halftimeFormat ?? 'CS2_MR12',
  });
  scheduleMatchHistoryPersist(true);

  // Evaluate scene-transition phase audio before broadcasting the authoritative snapshot
  runServerPhaseAudioAutomation(nowMs, false);

  serverDbRevision += 1;
  lastServerStateUpdatedAtMs = Date.now();
  writePersistedEnvelope();
  const activeProfilePayload = syncActiveProfileFromAuthoritativeState();
  const syncPayload = buildAuthoritativeSyncPayload();
  const serverOverrodeIncoming =
    isStalePostAutoAudioEcho || isStalePostAutoMapEndEcho || !acceptedIncomingBroll;
  if (sourceSocketId && !serverOverrodeIncoming) {
    io.except(sourceSocketId).emit('stagex:sync', syncPayload);
  } else {
    io.emit('stagex:sync', syncPayload);
  }
  io.emit('stagex:match_history', authoritativeMatchHistory);
  io.emit('stagex:profiles_sync', activeProfilePayload);
  return authoritativeState;
}

function syncActiveProfileFromAuthoritativeState() {
  const payload = db.ensureDefaultProfile(authoritativeState, authoritativeMatchHistory);
  const activeId = payload.activeProfileId;
  if (activeId) {
    const existing = db.getTournamentProfile(activeId);
    const preferredName =
      existing?.name ||
      (authoritativeState.tournament?.name || '').trim() ||
      (authoritativeState.branding?.tournamentTitle || '').trim() ||
      'Default Tournament';
    db.upsertTournamentProfile({
      id: activeId,
      name: preferredName,
      description: existing?.description ?? (authoritativeState.tournament?.season || '').trim(),
      snapshot: authoritativeState,
      matchHistory: authoritativeMatchHistory,
      createdAt: existing?.createdAt,
    });
  }
  return db.getProfilesPayload();
}

const LEGACY_SEED_TEAM_IDS = new Set([
  'team-vgd',
  'team-nsf',
  'team-apx',
  'team-irl',
  'team-slr',
  'team-cwl',
  'team-phn',
  'team-znt',
  'team-spirit',
  'team-falcons',
  'team-vit',
  'team-vitality',
  'team-1795002050148-zib',
]);

let authoritativeDirectorTimeline: DirectorTimeline | null = null;
let demoAnalysisProgress: DemoAnalysisProgress = {
  status: 'IDLE',
  progressPct: 0,
  stageLabel: 'No demo pre-analysed yet',
  error: null,
};

function writeDirectorTimelineToDisk(timeline: DirectorTimeline): void {
  safeEnsureDir(path.dirname(DIRECTOR_TIMELINE_JSON_PATH), 'DIRECTOR_TIMELINE_JSON_PATH');
  const tmpPath = `${DIRECTOR_TIMELINE_JSON_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(timeline, null, 2), 'utf8');
  fs.renameSync(tmpPath, DIRECTOR_TIMELINE_JSON_PATH);
}

function hydrateDirectorTimelineFromDiskOnBoot(): void {
  try {
    if (!fs.existsSync(DIRECTOR_TIMELINE_JSON_PATH)) return;
    const raw = fs.readFileSync(DIRECTOR_TIMELINE_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DirectorTimeline>;
    if (parsed && Array.isArray(parsed.rounds) && typeof parsed.mapName === 'string') {
      authoritativeDirectorTimeline = parsed as DirectorTimeline;
      demoAnalysisProgress = {
        status: 'READY',
        progressPct: 100,
        stageLabel: `Loaded ${parsed.rounds.length} rounds from disk`,
        fileName: parsed.fileName,
        error: null,
      };
      console.log(
        `[StageX Demo Pre-Analyser] Loaded ${parsed.rounds.length} rounds (${parsed.totalCuts ?? 0} cuts) for ${parsed.mapName} from ${DIRECTOR_TIMELINE_JSON_PATH}`,
      );
    }
  } catch (err) {
    console.warn('[StageX Demo Pre-Analyser] Failed to read director_timeline.json:', err);
  }
}

let authoritativeDemoReport: ParsedDemoMatchReport | null = null;
let demoParserProgress: DemoAnalysisProgress = {
  status: 'IDLE',
  progressPct: 0,
  stageLabel: 'No demo parsed yet',
  error: null,
};

function writeDemoReportToDisk(report: ParsedDemoMatchReport): void {
  safeEnsureDir(path.dirname(DEMO_REPORT_JSON_PATH), 'DEMO_REPORT_JSON_PATH');
  const tmpPath = `${DEMO_REPORT_JSON_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(report), 'utf8');
  fs.renameSync(tmpPath, DEMO_REPORT_JSON_PATH);
}

function hydrateDemoReportFromDiskOnBoot(): void {
  try {
    if (!fs.existsSync(DEMO_REPORT_JSON_PATH)) return;
    const raw = fs.readFileSync(DEMO_REPORT_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ParsedDemoMatchReport>;
    if (parsed && parsed.version === 1 && parsed.matchMetadata && Array.isArray(parsed.players)) {
      authoritativeDemoReport = parsed as ParsedDemoMatchReport;
      demoParserProgress = {
        status: 'READY',
        progressPct: 100,
        stageLabel: `Loaded ${parsed.matchMetadata.fileName} (${parsed.rounds?.length ?? 0} rounds)`,
        fileName: parsed.matchMetadata.fileName,
        error: null,
      };
    }
  } catch (err) {
    console.warn('[StageX Demo Parser] Failed to read demo_report.json:', err);
  }
}

hydrateStateFromDiskOnBoot();
hydrateMatchHistoryFromDiskOnBoot();
hydrateDirectorTimelineFromDiskOnBoot();
hydrateDemoReportFromDiskOnBoot();

// ============================================================================
// Hybrid Web Map Veto Room Store & Real-Time Presence Relay (Local Fallback)
// ============================================================================
const webVetoRooms = new Map<string, WebVetoRoomState>();
const webVetoPresenceByRoom = new Map<string, Map<string, WebVetoRole>>();

function hydrateWebVetoRoomsFromDisk(): void {
  try {
    if (!fs.existsSync(VETO_ROOMS_JSON_PATH)) return;
    const raw = fs.readFileSync(VETO_ROOMS_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [roomId, value] of Object.entries(parsed)) {
      const sanitized = sanitizeIncomingWebVetoRoom(value);
      if (sanitized && sanitized.roomId === roomId) {
        webVetoRooms.set(roomId, sanitized);
      }
    }
  } catch (err) {
    console.warn('[StageX Web Veto] Failed to hydrate veto-rooms.json:', err);
  }
}

function writeWebVetoRoomsToDisk(): void {
  try {
    const obj: Record<string, WebVetoRoomState> = {};
    // Keep at most the 50 most recent veto rooms on disk
    const entries = Array.from(webVetoRooms.values())
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .slice(0, 50);
    for (const room of entries) {
      obj[room.roomId] = room;
    }
    const tmpPath = `${VETO_ROOMS_JSON_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmpPath, VETO_ROOMS_JSON_PATH);
  } catch (err) {
    console.warn('[StageX Web Veto] Failed to persist veto-rooms.json:', err);
  }
}

function computeWebVetoPresence(roomId: string): WebVetoPresenceState {
  const peers = webVetoPresenceByRoom.get(roomId);
  const presence = createEmptyPresenceState(Date.now());
  if (!peers) return presence;
  for (const role of peers.values()) {
    if (role === 'TEAM_A') presence.teamAOnline = true;
    else if (role === 'TEAM_B') presence.teamBOnline = true;
    else if (role === 'OPERATOR') presence.operatorOnline = true;
    else presence.spectatorCount += 1;
  }
  return presence;
}

function broadcastWebVetoPresence(roomId: string): void {
  const presence = computeWebVetoPresence(roomId);
  io.to(`veto-room:${roomId}`).emit('stagex:veto_presence', { roomId, presence });
}

function syncWebVetoRoomToBroadcastHud(room: WebVetoRoomState): void {
  const nextVetoSteps = convertWebVetoRoomToStageXVetoSteps(room, {
    teamAId: authoritativeState.matchConfig.teamAId,
    teamBId: authoritativeState.matchConfig.teamBId,
  });
  const firstPlayableMap = resolveFirstPlayableMapFromRoom(room);
  const forfeitWinner = room.forfeitWinner === 'teamA' || room.forfeitWinner === 'teamB' ? room.forfeitWinner : null;
  const forfeitScores = forfeitWinner
    ? resolveForfeitSeriesScores(room.seriesFormat, forfeitWinner)
    : null;
  const nextSnapshot: StageXDatabaseSnapshot = {
    ...authoritativeState,
    matchConfig: {
      ...authoritativeState.matchConfig,
      vetoSteps: nextVetoSteps,
      deciderUsesKnife: Boolean(room.deciderUsesKnife),
      forfeitWinner,
      ...(forfeitWinner && room.forfeitLabel ? { forfeitLabel: room.forfeitLabel } : {}),
      ...(forfeitScores ? forfeitScores : {}),
      ...(firstPlayableMap ? { currentMapName: firstPlayableMap } : {}),
    },
  };
  persistAndBroadcastSnapshot(nextSnapshot);
}

hydrateWebVetoRoomsFromDisk();

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    app: 'StageX',
    pid: process.pid,
    hudMode: authoritativeHudMode,
    service: 'stagex-gsi-bridge',
    port: PORT,
    gsiPorts: PORT === 3001 ? [3001] : [PORT, 3001],
    gameSource: resolveActiveDetectedGameSource(),
    lastPacketMs: cache.lastUpdatedMs,
    debugLogs: cache.debugLogs,
    connectedClients: io.engine.clientsCount,
    clientStats: computeClientStats(),
    sqliteSeeded: hasServerAuthoritativeState || db.hasAnyData(),
  });
});

app.get('/api/state', (_req: Request, res: Response) => {
  try {
    if (!hasServerAuthoritativeState && db.hasAnyData()) {
      authoritativeState = db.getState();
      hasServerAuthoritativeState = true;
      gsiStatsTracker = hydrateGsiStatsTrackerFromPlayers(authoritativeState.players, gsiStatsTracker);
    }
    const profilesPayload = db.ensureDefaultProfile(authoritativeState, authoritativeMatchHistory);
    res.json({
      hasData: hasServerAuthoritativeState,
      revision: serverDbRevision,
      updatedAtMs: lastServerStateUpdatedAtMs,
      preferences: authoritativeSharedPreferences,
      state: buildAuthoritativeSyncPayload(),
      hudMode: authoritativeHudMode,
      gameSource: resolveActiveDetectedGameSource(),
      gsiPlayerStats: getTrackerComputedStats(gsiStatsTracker),
      manualLiveTelemetry: cache.lastPayload ? null : authoritativeManualLive,
      timeoutState: authoritativeTimeoutState,
      matchHistory: authoritativeMatchHistory,
      profiles: profilesPayload.profiles,
      activeProfileId: profilesPayload.activeProfileId,
      clients: computeClientStats(),
      killfeedEvents: killfeedEngine.getActiveEvents(),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load state' });
  }
});

app.get('/api/db/revision', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    revision: serverDbRevision,
    updatedAtMs: lastServerStateUpdatedAtMs,
    hasData: hasServerAuthoritativeState,
    preferencesUpdatedAtMs: authoritativeSharedPreferences.updatedAtMs,
  });
});

app.get('/api/db/preferences', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    preferences: authoritativeSharedPreferences,
  });
});

const handleUpdatePreferencesRequest = (req: Request, res: Response) => {
  try {
    const rawPatch =
      req.body && typeof req.body === 'object' && 'preferences' in req.body
        ? (req.body as { preferences?: unknown }).preferences
        : req.body;
    const patched = mergeSharedClientPreferencesPatch(
      authoritativeSharedPreferences,
      rawPatch,
    );
    const merged: SharedClientPreferences = {
      ...patched,
      updatedAtMs: Math.max(
        Date.now(),
        patched.updatedAtMs || 0,
        authoritativeSharedPreferences.updatedAtMs + 1,
      ),
    };
    authoritativeSharedPreferences = merged;
    serverDbRevision += 1;
    lastServerStateUpdatedAtMs = Date.now();
    saveSharedPreferencesToDisk(merged);
    io.emit('stagex:preferences_sync', merged);
    res.json({ ok: true, preferences: merged, revision: serverDbRevision });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to save preferences',
    });
  }
};

app.post('/api/db/preferences', handleUpdatePreferencesRequest);
app.put('/api/db/preferences', handleUpdatePreferencesRequest);

// ============================================================================
// TOURNAMENT PROFILES REST API (/api/profiles)
// ============================================================================

app.get('/api/profiles', (_req: Request, res: Response) => {
  try {
    const payload = db.ensureDefaultProfile(authoritativeState, authoritativeMatchHistory);
    res.json({ ok: true, ...payload });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to load tournament profiles',
    });
  }
});

app.post('/api/profiles', (req: Request, res: Response) => {
  try {
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!rawName) {
      res.status(400).json({ ok: false, error: 'Profile name is required' });
      return;
    }
    const cleanName = rawName.slice(0, 80);
    const cleanDescription =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 160) : '';
    const rawMode = req.body?.mode as string | undefined;
    const mode: TournamentProfileMode =
      rawMode === 'clone_current' || rawMode === 'directory_only' ? rawMode : 'blank';
    const activate = req.body?.activate !== false;

    // Ensure current workspace is persisted under its active profile before creating/switching
    syncActiveProfileFromAuthoritativeState();

    const built = buildTournamentProfileSnapshot({
      name: cleanName,
      mode,
      currentSnapshot: authoritativeState,
    });
    const newId = createTournamentProfileId(cleanName);
    const createdSummary = db.upsertTournamentProfile({
      id: newId,
      name: cleanName,
      description: cleanDescription,
      snapshot: built.snapshot,
      matchHistory: built.matchHistory,
    });

    if (activate) {
      db.setActiveProfileId(newId);
      authoritativeMatchHistory = built.matchHistory;
      activeRoundTracker = createInitialActiveRoundTracker();
      gsiStatsTracker = createInitialGsiStatsTracker();
      persistAndBroadcastSnapshot(built.snapshot);
      io.emit('stagex:force_refresh', { triggeredAtMs: Date.now() });
    }

    const payload = db.getProfilesPayload();
    io.emit('stagex:profiles_sync', payload);
    res.status(201).json({
      ok: true,
      profile: createdSummary,
      ...payload,
      state: activate ? authoritativeState : undefined,
      matchHistory: activate ? authoritativeMatchHistory : undefined,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to create tournament profile',
    });
  }
});

function buildPortableExportSnapshot(
  source: StageXDatabaseSnapshot,
  includeFiles = true,
): {
  snapshot: StageXDatabaseSnapshot;
  bundledFileCount: number;
  bundledTotalBytes: number;
  skippedFiles: Array<{ url: string; reason: string }>;
} {
  const baseSnapshot = buildExportTournamentDb({
    tournament: source.tournament,
    teams: source.teams,
    players: source.players,
    fixtures: source.fixtures,
    activeFixtureId: source.activeFixtureId,
    matchConfig: source.matchConfig,
    overlayFlags: source.overlayFlags,
    branding: source.branding,
    breakTimer: source.breakTimer,
    autoDirector: source.autoDirector,
    activeScene: source.activeScene,
    sceneSettings: source.sceneSettings,
    fixturesScene: source.fixturesScene,
    audioConfig: source.audioConfig,
    hudMode: source.hudMode ?? authoritativeHudMode,
  });

  if (!includeFiles) {
    return {
      snapshot: baseSnapshot,
      bundledFileCount: 0,
      bundledTotalBytes: 0,
      skippedFiles: [],
    };
  }

  const bundleReport = bundleSnapshotUploadedFiles(
    baseSnapshot,
    uploadsDir,
    legacyPublicUploadsDir,
  );
  return {
    snapshot:
      bundleReport.bundledCount > 0
        ? { ...baseSnapshot, bundledFiles: bundleReport.bundledFiles }
        : baseSnapshot,
    bundledFileCount: bundleReport.bundledCount,
    bundledTotalBytes: bundleReport.totalBytes,
    skippedFiles: bundleReport.skipped,
  };
}

app.post('/api/profiles/import', (req: Request, res: Response) => {
  try {
    const rawSource =
      req.body && typeof req.body === 'object' && 'snapshot' in req.body
        ? req.body.snapshot
        : req.body && typeof req.body === 'object' && 'rawJson' in req.body
        ? typeof req.body.rawJson === 'string'
          ? JSON.parse(req.body.rawJson)
          : req.body.rawJson
        : req.body;
    const bundledFiles = {
      ...extractBundledFilesFromRawImport(req.body),
      ...extractBundledFilesFromRawImport(rawSource),
    };
    const restoreReport =
      Object.keys(bundledFiles).length > 0
        ? restoreBundledUploadedFiles(bundledFiles, uploadsDir)
        : { restored: [], skipped: [], totalBytes: 0 };

    const normalized = normalizeImportedTournamentDb(rawSource);
    const mediaReport = verifySnapshotUploadedMedia(normalized, uploadsDir, legacyPublicUploadsDir);
    const requestedName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const profileName = (
      requestedName ||
      normalized.tournament.name ||
      normalized.branding.tournamentTitle ||
      'Imported Tournament'
    ).slice(0, 80);
    const description =
      typeof req.body?.description === 'string'
        ? req.body.description.trim().slice(0, 160)
        : (normalized.tournament.season || '').trim();
    const activate = req.body?.activate !== false;

    syncActiveProfileFromAuthoritativeState();

    const newId = createTournamentProfileId(profileName);
    const importedSummary = db.upsertTournamentProfile({
      id: newId,
      name: profileName,
      description,
      snapshot: normalized,
      matchHistory: createEmptyMatchHistoryDatabase(),
    });

    if (activate) {
      db.setActiveProfileId(newId);
      authoritativeMatchHistory = createEmptyMatchHistoryDatabase();
      activeRoundTracker = createInitialActiveRoundTracker();
      gsiStatsTracker = createInitialGsiStatsTracker();
      if (normalized.hudMode) {
        authoritativeHudMode = sanitizeHudMode(normalized.hudMode);
      }
      persistAndBroadcastSnapshot(normalized);
      broadcastHudModeState();
      io.emit('stagex:force_refresh', { triggeredAtMs: Date.now() });
    }

    const payload = db.getProfilesPayload();
    io.emit('stagex:profiles_sync', payload);
    res.status(201).json({
      ok: true,
      profile: importedSummary,
      counts: countImportedDbSummary(normalized),
      mediaReport,
      restoredFilesCount: restoreReport.restored.length,
      restoredFiles: restoreReport.restored,
      ...payload,
      state: activate ? buildAuthoritativeSyncPayload() : undefined,
      matchHistory: activate ? authoritativeMatchHistory : undefined,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid StageX tournament JSON payload',
    });
  }
});

app.post('/api/profiles/:id/activate', (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.id || '').trim();
    if (!isValidTournamentProfileId(targetId)) {
      res.status(400).json({ ok: false, error: 'Invalid profile ID' });
      return;
    }

    const currentPayload = db.ensureDefaultProfile(authoritativeState, authoritativeMatchHistory);
    const target = db.getTournamentProfile(targetId);
    if (!target) {
      res.status(404).json({ ok: false, error: 'Tournament profile not found' });
      return;
    }

    // Save outgoing active profile cleanly before switching
    if (currentPayload.activeProfileId && currentPayload.activeProfileId !== targetId) {
      syncActiveProfileFromAuthoritativeState();
    }

    db.setActiveProfileId(targetId);
    authoritativeMatchHistory = target.matchHistory
      ? sanitizeMatchHistoryDatabase(target.matchHistory)
      : createEmptyMatchHistoryDatabase();
    activeRoundTracker = createInitialActiveRoundTracker();
    gsiStatsTracker = hydrateGsiStatsTrackerFromPlayers(
      target.snapshot.players,
      createInitialGsiStatsTracker(),
    );
    const saved = persistAndBroadcastSnapshot(target.snapshot);
    io.emit('stagex:force_refresh', { triggeredAtMs: Date.now() });

    const payload = db.getProfilesPayload();
    io.emit('stagex:profiles_sync', payload);
    res.json({
      ok: true,
      ...payload,
      state: saved,
      matchHistory: authoritativeMatchHistory,
      clients: computeClientStats(),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to switch tournament profile',
    });
  }
});

app.patch('/api/profiles/:id', (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.id || '').trim();
    if (!isValidTournamentProfileId(targetId)) {
      res.status(400).json({ ok: false, error: 'Invalid profile ID' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : undefined;
    const description =
      typeof req.body?.description === 'string'
        ? req.body.description.trim().slice(0, 160)
        : undefined;
    if (name !== undefined && !name) {
      res.status(400).json({ ok: false, error: 'Profile name cannot be empty' });
      return;
    }
    const updated = db.updateTournamentProfileMeta(targetId, { name, description });
    if (!updated) {
      res.status(404).json({ ok: false, error: 'Tournament profile not found' });
      return;
    }
    const payload = db.getProfilesPayload();
    io.emit('stagex:profiles_sync', payload);
    res.json({ ok: true, profile: updated, ...payload });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update tournament profile',
    });
  }
});

app.post('/api/profiles/:id/duplicate', (req: Request, res: Response) => {
  try {
    const sourceId = String(req.params.id || '').trim();
    if (!isValidTournamentProfileId(sourceId)) {
      res.status(400).json({ ok: false, error: 'Invalid profile ID' });
      return;
    }
    if (db.getActiveProfileId() === sourceId) {
      syncActiveProfileFromAuthoritativeState();
    }
    const source = db.getTournamentProfile(sourceId);
    if (!source) {
      res.status(404).json({ ok: false, error: 'Tournament profile not found' });
      return;
    }
    const requestedName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const copyName = (requestedName || `${source.name} (Copy)`).slice(0, 80);
    const copySnapshot = cloneSnapshotDeep(source.snapshot);
    copySnapshot.exportedAt = new Date().toISOString();
    copySnapshot.tournament = {
      ...copySnapshot.tournament,
      id: `tourn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    };
    const newId = createTournamentProfileId(copyName);
    const created = db.upsertTournamentProfile({
      id: newId,
      name: copyName,
      description: source.description,
      snapshot: copySnapshot,
      matchHistory: source.matchHistory
        ? sanitizeMatchHistoryDatabase(source.matchHistory)
        : createEmptyMatchHistoryDatabase(),
    });
    const payload = db.getProfilesPayload();
    io.emit('stagex:profiles_sync', payload);
    res.status(201).json({ ok: true, profile: created, ...payload });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to duplicate tournament profile',
    });
  }
});

app.get('/api/profiles/:id/export', (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.id || '').trim();
    if (!isValidTournamentProfileId(targetId)) {
      res.status(400).json({ ok: false, error: 'Invalid profile ID' });
      return;
    }
    if (db.getActiveProfileId() === targetId) {
      syncActiveProfileFromAuthoritativeState();
    }
    const profile = db.getTournamentProfile(targetId);
    if (!profile) {
      res.status(404).json({ ok: false, error: 'Tournament profile not found' });
      return;
    }
    const includeFiles = req.query.includeFiles !== '0';
    const portable = buildPortableExportSnapshot(profile.snapshot, includeFiles);
    res.json({
      ok: true,
      profileName: profile.name,
      snapshot: portable.snapshot,
      bundledFileCount: portable.bundledFileCount,
      bundledTotalBytes: portable.bundledTotalBytes,
      skippedFiles: portable.skippedFiles,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to export tournament profile',
    });
  }
});

app.delete('/api/profiles/:id', (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.id || '').trim();
    if (!isValidTournamentProfileId(targetId)) {
      res.status(400).json({ ok: false, error: 'Invalid profile ID' });
      return;
    }
    const currentPayload = db.getProfilesPayload();
    if (currentPayload.profiles.length <= 1) {
      res.status(400).json({ ok: false, error: 'Cannot delete the only remaining tournament profile' });
      return;
    }
    if (currentPayload.activeProfileId === targetId) {
      res.status(400).json({
        ok: false,
        error: 'Switch to another tournament profile before deleting the active profile',
      });
      return;
    }
    const deleted = db.deleteTournamentProfile(targetId);
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Tournament profile not found' });
      return;
    }
    const payload = db.getProfilesPayload();
    io.emit('stagex:profiles_sync', payload);
    res.json({ ok: true, ...payload });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete tournament profile',
    });
  }
});

app.get('/api/match-history', (_req: Request, res: Response) => {
  res.json({ ok: true, matchHistory: authoritativeMatchHistory });
});

app.post('/api/veto-rooms', (req: Request, res: Response) => {
  try {
    const incoming = sanitizeIncomingWebVetoRoom(req.body?.room ?? req.body);
    if (!incoming) {
      res.status(400).json({ ok: false, error: 'Invalid veto room payload' });
      return;
    }
    const existing = webVetoRooms.get(incoming.roomId);
    if (existing) {
      const rawToken = typeof req.body?.operatorToken === 'string' ? req.body.operatorToken : '';
      if (resolveWebVetoRole(existing, rawToken) !== 'OPERATOR') {
        res.status(403).json({ ok: false, error: 'Room already exists. Operator token required to overwrite.' });
        return;
      }
    }
    webVetoRooms.set(incoming.roomId, incoming);
    writeWebVetoRoomsToDisk();
    syncWebVetoRoomToBroadcastHud(incoming);
    io.to(`veto-room:${incoming.roomId}`).emit('stagex:veto_room_sync', {
      roomId: incoming.roomId,
      room: incoming,
    });
    res.json({
      ok: true,
      room: incoming,
      presence: computeWebVetoPresence(incoming.roomId),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to publish veto room',
    });
  }
});

app.get('/api/veto-rooms/:roomId', (req: Request, res: Response) => {
  const rawId = req.params.roomId;
  if (!isValidWebVetoRoomId(rawId)) {
    res.status(400).json({ ok: false, error: 'Invalid room ID' });
    return;
  }
  const room = webVetoRooms.get(rawId.trim());
  if (!room) {
    res.status(404).json({ ok: false, error: 'Veto room not found' });
    return;
  }
  res.json({
    ok: true,
    room,
    presence: computeWebVetoPresence(room.roomId),
  });
});

app.post('/api/veto-rooms/:roomId/action', (req: Request, res: Response) => {
  try {
    const rawId = req.params.roomId;
    if (!isValidWebVetoRoomId(rawId)) {
      res.status(400).json({ ok: false, error: 'Invalid room ID' });
      return;
    }
    const existing = webVetoRooms.get(rawId.trim());
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Veto room not found' });
      return;
    }
    const action = req.body?.action as WebVetoActionPayload | undefined;
    if (!action || typeof action.type !== 'string') {
      res.status(400).json({ ok: false, error: 'Invalid veto action payload' });
      return;
    }
    const rawToken = typeof req.body?.token === 'string' ? req.body.token : '';
    const resolvedRole = resolveWebVetoRole(existing, rawToken);
    if (resolvedRole === 'SPECTATOR') {
      res.status(403).json({ ok: false, error: 'Valid captain or operator token is required.' });
      return;
    }
    const result = applyWebVetoAction(existing, action, resolvedRole, Date.now());
    if (!result.ok) {
      res.status(409).json({ ok: false, error: result.error ?? 'Action not permitted', room: existing });
      return;
    }
    webVetoRooms.set(result.room.roomId, result.room);
    writeWebVetoRoomsToDisk();
    syncWebVetoRoomToBroadcastHud(result.room);
    io.to(`veto-room:${result.room.roomId}`).emit('stagex:veto_room_sync', {
      roomId: result.room.roomId,
      room: result.room,
    });
    res.json({
      ok: true,
      room: result.room,
      presence: computeWebVetoPresence(result.room.roomId),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to process veto action',
    });
  }
});

app.post('/api/veto-rooms/:roomId/reset', (req: Request, res: Response) => {
  try {
    const rawId = req.params.roomId;
    if (!isValidWebVetoRoomId(rawId)) {
      res.status(400).json({ ok: false, error: 'Invalid room ID' });
      return;
    }
    const existing = webVetoRooms.get(rawId.trim());
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Veto room not found' });
      return;
    }
    const rawToken = typeof req.body?.token === 'string' ? req.body.token : '';
    const resolvedRole = resolveWebVetoRole(existing, rawToken);
    if (resolvedRole !== 'OPERATOR') {
      res.status(403).json({ ok: false, error: 'Operator token required to reset veto room.' });
      return;
    }
    const result = applyWebVetoAction(existing, { type: 'RESET_VETO' }, 'OPERATOR', Date.now());
    if (!result.ok) {
      res.status(409).json({ ok: false, error: result.error ?? 'Failed to reset veto room' });
      return;
    }
    webVetoRooms.set(result.room.roomId, result.room);
    writeWebVetoRoomsToDisk();
    syncWebVetoRoomToBroadcastHud(result.room);
    io.to(`veto-room:${result.room.roomId}`).emit('stagex:veto_room_sync', {
      roomId: result.room.roomId,
      room: result.room,
    });
    res.json({
      ok: true,
      room: result.room,
      presence: computeWebVetoPresence(result.room.roomId),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to reset veto room',
    });
  }
});

app.post('/api/match-history/import', (req: Request, res: Response) => {
  try {
    const incoming = (req.body && typeof req.body === 'object' && 'matchHistory' in req.body
      ? (req.body as { matchHistory: unknown }).matchHistory
      : req.body) as unknown;
    authoritativeMatchHistory = sanitizeMatchHistoryDatabase(incoming);
    activeRoundTracker = createInitialActiveRoundTracker();
    scheduleMatchHistoryPersist(true);
    io.emit('stagex:match_history', authoritativeMatchHistory);
    res.json({ ok: true, matchHistory: authoritativeMatchHistory });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid match history JSON' });
  }
});

app.post('/api/match-history/reset', (_req: Request, res: Response) => {
  try {
    authoritativeMatchHistory = createEmptyMatchHistoryDatabase();
    activeRoundTracker = createInitialActiveRoundTracker();
    scheduleMatchHistoryPersist(true);
    io.emit('stagex:match_history', authoritativeMatchHistory);
    res.json({ ok: true, matchHistory: authoritativeMatchHistory });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset match history' });
  }
});

app.get('/api/db/export', (req: Request, res: Response) => {
  try {
    const includeFiles = req.query.includeFiles !== '0';
    const portable = buildPortableExportSnapshot(buildAuthoritativeSyncPayload(), includeFiles);
    res.json({
      ok: true,
      snapshot: portable.snapshot,
      bundledFileCount: portable.bundledFileCount,
      bundledTotalBytes: portable.bundledTotalBytes,
      skippedFiles: portable.skippedFiles,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to export tournament database',
    });
  }
});

const handleDbImportRequest = (req: Request, res: Response) => {
  try {
    const bundledFiles = extractBundledFilesFromRawImport(req.body);
    const restoreReport =
      Object.keys(bundledFiles).length > 0
        ? restoreBundledUploadedFiles(bundledFiles, uploadsDir)
        : { restored: [], skipped: [], totalBytes: 0 };

    const normalized = normalizeImportedTournamentDb(req.body);
    if (normalized.hudMode) {
      authoritativeHudMode = sanitizeHudMode(normalized.hudMode);
    }
    const saved = persistAndBroadcastSnapshot(normalized);
    const mediaReport = verifySnapshotUploadedMedia(saved, uploadsDir, legacyPublicUploadsDir);
    const counts = countImportedDbSummary(saved);
    broadcastHudModeState();
    io.emit('stagex:force_refresh', { triggeredAtMs: Date.now() });
    res.json({
      ok: true,
      state: buildAuthoritativeSyncPayload(),
      counts,
      mediaReport,
      restoredFilesCount: restoreReport.restored.length,
      restoredFiles: restoreReport.restored,
      clients: computeClientStats(),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid StageX database JSON payload',
    });
  }
};

app.post('/api/db/import', handleDbImportRequest);
app.post('/api/state', handleDbImportRequest);

app.post('/api/sync', (req: Request, res: Response) => {
  try {
    const snapshot = req.body as StageXDatabaseSnapshot;
    if (!snapshot || !Array.isArray(snapshot.teams) || !Array.isArray(snapshot.players)) {
      res.status(400).json({ error: 'Invalid StageX snapshot payload' });
      return;
    }
    const saved = persistAndBroadcastSnapshot(snapshot);
    const mediaReport = verifySnapshotUploadedMedia(saved, uploadsDir, legacyPublicUploadsDir);
    res.json({ ok: true, state: saved, mediaReport, clients: computeClientStats() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to persist state' });
  }
});

let lastServerBrollEndedAdvanceAtMs = 0;

function processServerBrollAdvance(action: BrollAdvanceAction) {
  const nowMs = Date.now();
  const trigger = action.trigger ?? 'ENDED';
  if (trigger === 'ENDED' && nowMs - lastServerBrollEndedAdvanceAtMs < 500) {
    return {
      changed: false,
      branding: authoritativeState.branding,
      reason: 'DEBOUNCED' as const,
    };
  }
  const result = applyBrollAdvanceAction(authoritativeState.branding, {
    ...action,
    trigger,
    nowMs,
  });
  if (!result.changed) {
    return result;
  }
  if (trigger === 'ENDED') {
    lastServerBrollEndedAdvanceAtMs = nowMs;
  }
  authoritativeState = db.syncState({
    ...authoritativeState,
    branding: result.branding,
  });
  hasServerAuthoritativeState = true;
  writePersistedEnvelope();
  io.emit('stagex:broll_sync', authoritativeState.branding);
  io.emit('stagex:sync', authoritativeState);
  return {
    changed: true,
    branding: authoritativeState.branding,
    reason: result.reason,
  };
}

app.post('/api/broll/advance', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as BrollAdvanceAction;
    const outcome = processServerBrollAdvance(body);
    res.json({
      ok: true,
      changed: outcome.changed,
      reason: outcome.reason ?? null,
      branding: outcome.branding,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to advance B-Roll playlist',
    });
  }
});

app.get('/api/media/inventory', (_req: Request, res: Response) => {
  try {
    const report = verifySnapshotUploadedMedia(
      authoritativeState,
      uploadsDir,
      legacyPublicUploadsDir,
    );
    const files = listPersistedUploadFiles(uploadsDir);
    const manifest = readPersistedMediaManifest(uploadsDir);
    res.json({
      ok: true,
      uploadsDir: 'uploads',
      files,
      manifest,
      report,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to inspect persisted media',
    });
  }
});

app.post('/api/players/fetch-steam-avatar', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      steamid64?: unknown;
      steamId64?: unknown;
      applyPersonaAlias?: unknown;
    };
    const rawId =
      typeof body.steamid64 === 'string'
        ? body.steamid64
        : typeof body.steamId64 === 'string'
        ? body.steamId64
        : '';
    const steamId64 = normalizeSteamId64(rawId);
    if (!steamId64) {
      res.status(400).json({
        ok: false,
        error: 'Valid 17-digit SteamID64 is required (e.g., 76561198012345678).',
      });
      return;
    }

    const fetched = await fetchAndPersistSteamAvatar(steamId64, {
      uploadsDir,
      steamApiKey: process.env.STEAM_API_KEY,
    });

    const applyPersonaAlias = body.applyPersonaAlias === true;
    let playerUpdated = false;
    const nextPlayers = authoritativeState.players.map((player) => {
      if (!getAllPlayerSteamId64s(player).includes(steamId64)) return player;
      playerUpdated = true;
      const shouldFillAlias =
        applyPersonaAlias && Boolean(fetched.personaName) && !player.alias.trim();
      return {
        ...player,
        avatarUrl: fetched.avatarUrl,
        ...(shouldFillAlias && fetched.personaName ? { alias: fetched.personaName } : {}),
      };
    });

    if (playerUpdated) {
      authoritativeState = db.syncState({
        ...authoritativeState,
        players: nextPlayers,
      });
      hasServerAuthoritativeState = true;
      writePersistedEnvelope();
      io.emit('stagex:sync', authoritativeState);
    }

    res.json({
      ok: true,
      steamId64,
      steamid64: steamId64,
      avatarUrl: fetched.avatarUrl,
      personaName: fetched.personaName,
      source: fetched.source,
      size: fetched.size,
      fetchedAt: fetched.fetchedAt,
      playerUpdated,
      state: authoritativeState,
    });
  } catch (err) {
    res.status(422).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to fetch Steam avatar.',
    });
  }
});

app.post('/api/players/sync-all-steam-avatars', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as { steamIds?: unknown };
    const requestedSet =
      Array.isArray(body.steamIds) && body.steamIds.length > 0
        ? new Set(
            body.steamIds
              .map((entry) => normalizeSteamId64(entry))
              .filter((id): id is string => Boolean(id)),
          )
        : null;

    const targetPlayers = authoritativeState.players.filter((player) => {
      const normalized = normalizeSteamId64(player.steamId64);
      if (!normalized) return false;
      if (requestedSet && !requestedSet.has(normalized)) return false;
      return true;
    });

    const skippedCount = authoritativeState.players.length - targetPlayers.length;
    if (targetPlayers.length === 0) {
      res.json({
        ok: true,
        total: 0,
        syncedCount: 0,
        failedCount: 0,
        skippedCount,
        results: [],
        state: authoritativeState,
      });
      return;
    }

    const results: Array<{
      steamId64: string;
      alias: string;
      ok: boolean;
      avatarUrl?: string;
      personaName?: string | null;
      source?: 'xml' | 'steam-api';
      error?: string;
    }> = [];

    const updatedAvatarMap = new Map<string, string>();
    const CONCURRENCY = 3;
    let cursor = 0;

    const worker = async () => {
      while (cursor < targetPlayers.length) {
        const index = cursor;
        cursor += 1;
        const player = targetPlayers[index];
        const steamId64 = normalizeSteamId64(player.steamId64);
        if (!steamId64) continue;
        try {
          const fetched = await fetchAndPersistSteamAvatar(steamId64, {
            uploadsDir,
            steamApiKey: process.env.STEAM_API_KEY,
          });
          updatedAvatarMap.set(steamId64, fetched.avatarUrl);
          results.push({
            steamId64,
            alias: player.alias,
            ok: true,
            avatarUrl: fetched.avatarUrl,
            personaName: fetched.personaName,
            source: fetched.source,
          });
        } catch (err) {
          results.push({
            steamId64,
            alias: player.alias,
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to fetch Steam avatar.',
          });
        }
      }
    };

    const workerCount = Math.min(CONCURRENCY, targetPlayers.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (updatedAvatarMap.size > 0) {
      const nextPlayers = authoritativeState.players.map((player) => {
        const syncedUrl = updatedAvatarMap.get(player.steamId64.trim());
        return syncedUrl ? { ...player, avatarUrl: syncedUrl } : player;
      });
      authoritativeState = db.syncState({
        ...authoritativeState,
        players: nextPlayers,
      });
      hasServerAuthoritativeState = true;
      writePersistedEnvelope();
      io.emit('stagex:sync', authoritativeState);
    }

    const syncedCount = updatedAvatarMap.size;
    const failedCount = results.filter((entry) => !entry.ok).length;

    res.json({
      ok: true,
      total: targetPlayers.length,
      syncedCount,
      failedCount,
      skippedCount,
      results,
      state: authoritativeState,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to sync Steam avatars.',
    });
  }
});

app.post('/api/players/reset-stats', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as { steamId64?: string };
    const targetSteamId64 = typeof body.steamId64 === 'string' && body.steamId64.trim()
      ? body.steamId64.trim()
      : undefined;
    gsiStatsTracker = resetGsiStatsTracker(gsiStatsTracker, targetSteamId64);
    authoritativeState = db.syncState({
      ...authoritativeState,
      players: resetPlayersGsiStats(authoritativeState.players, targetSteamId64),
    });
    hasServerAuthoritativeState = true;
    writePersistedEnvelope();
    io.emit('stagex:sync', authoritativeState);
    io.emit('stagex:stats_reset', { steamId64: targetSteamId64 ?? null });
    res.json({
      ok: true,
      steamId64: targetSteamId64 ?? null,
      state: authoritativeState,
      gsiPlayerStats: getTrackerComputedStats(gsiStatsTracker),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset player stats' });
  }
});

app.post('/api/reset', (_req: Request, res: Response) => {
  try {
    clearPendingAutoFadeOutTimer();
    cache.lastPayload = null;
    cache.lastUpdatedMs = null;
    cache.lastGameSource = 'UNKNOWN';
    lastNetconGameSource = 'UNKNOWN';
    lastEmittedGameSource = 'UNKNOWN';
    cache.debugLogs = [];
    cache.previousRoundKills.clear();
    cache.previousAliveState.clear();
    cache.lastMapName = '';
    cache.accumulatedRoundWins = {};
    authoritativeManualLive = null;
    freezetimeClockAnchor = null;
    lastAudioCommand = null;
    lastStingerCommand = null;
    gsiStatsTracker = createInitialGsiStatsTracker();
    consecutiveWinTracker = createInitialConsecutiveWinTracker();
    autoSideSwapTracker = createInitialAutoSideSwapTracker();
    authoritativeMatchHistory = createEmptyMatchHistoryDatabase();
    activeRoundTracker = createInitialActiveRoundTracker();
    scheduleMatchHistoryPersist(true);
    setAuthoritativeTimeoutState(createInitialTacticalTimeoutState(), false);

    const emptySnapshot: StageXDatabaseSnapshot = {
      version: 2,
      exportedAt: new Date().toISOString(),
      tournament: { ...DEFAULT_TOURNAMENT, groups: [] },
      teams: [],
      players: [],
      fixtures: [],
      activeFixtureId: null,
      matchConfig: { ...DEFAULT_MATCH_CONFIG, vetoSteps: [] },
      overlayFlags: { ...DEFAULT_OVERLAY_FLAGS },
      branding: { ...DEFAULT_BRANDING, sponsorLogos: [], brollPlaylist: [] },
      breakTimer: { ...DEFAULT_BREAK_TIMER, rotatingHeadlines: [], tickerItems: [] },
      autoDirector: { ...DEFAULT_AUTO_DIRECTOR },
      sceneSettings: { ...DEFAULT_SCENE_SETTINGS },
      fixturesScene: { ...DEFAULT_FIXTURES_SCENE, rows: [] },
      audioConfig: { ...DEFAULT_AUDIO_CONFIG, tracks: [], categoryTrackCursor: {} },
      activeScene: 'IN_GAME_HUD',
    };

    authoritativeState = db.syncState(emptySnapshot);
    hasServerAuthoritativeState = true;
    authoritativeHudMode = DEFAULT_HUD_MODE;
    phaseAudioTracker = createInitialPhaseAudioTracker({
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: null,
      roundPhase: null,
    });
    writePersistedEnvelope();
    io.emit('stagex:hud_mode_sync', {
      hudMode: authoritativeHudMode,
    });
    io.emit('stagex:sync', buildAuthoritativeSyncPayload());
    io.emit('stagex:match_history', authoritativeMatchHistory);
    io.emit('stagex:timeout_sync', authoritativeTimeoutState);
    io.emit('stagex:stats_reset', { steamId64: null });
    io.emit('stagex:force_refresh', { triggeredAtMs: Date.now() });

    res.json({
      ok: true,
      state: authoritativeState,
      gsiPlayerStats: getTrackerComputedStats(gsiStatsTracker),
      timeoutState: authoritativeTimeoutState,
      matchHistory: authoritativeMatchHistory,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset workspace' });
  }
});

app.post('/api/live-sync', (req: Request, res: Response) => {
  try {
    const telemetry = req.body as import('../src/types/stagex').LiveGsiTelemetry;
    if (!telemetry || !telemetry.map || !telemetry.round) {
      res.status(400).json({ error: 'Invalid live telemetry payload' });
      return;
    }
    const names = resolveTimeoutTeamNames();
    const stepped = stepTimeoutFromGsi(authoritativeTimeoutState, {
      phaseCountdownType: telemetry.round.phaseCountdownType,
      roundPhase: telemetry.round.phase,
      mapPhase: telemetry.map.phase,
      roundNumber: telemetry.map.round,
      phaseEndsInSec: telemetry.round.phaseEndsInSec,
      ctTimeoutsRemaining: telemetry.map.ctTimeoutsRemaining,
      tTimeoutsRemaining: telemetry.map.tTimeoutsRemaining,
      ...names,
      nowMs: Date.now(),
    });
    if (stepped.changed) {
      setAuthoritativeTimeoutState(stepped.state, false);
    }
    authoritativeManualLive = telemetry;
    updateFreezetimeClockAnchor(
      telemetry.round.phase,
      telemetry.round.phaseCountdownType,
      telemetry.round.phaseEndsInSec,
      Date.now(),
    );
    hasServerAuthoritativeState = true;

    const currentManualSide: TeamSide = authoritativeState.matchConfig?.teamASide === 'T' ? 'T' : 'CT';
    const manualTeamA = (authoritativeState.teams ?? []).find((t) => t.id === authoritativeState.matchConfig?.teamAId);
    const manualTeamB = (authoritativeState.teams ?? []).find((t) => t.id === authoritativeState.matchConfig?.teamBId);
    const autoSwap = evaluateAutoSideSwap(autoSideSwapTracker, {
      mapName: telemetry.map.name,
      mapPhase: telemetry.map.phase,
      roundPhase: telemetry.round.phase,
      round: telemetry.map.round ?? 0,
      ctScore: telemetry.map.ctScore ?? 0,
      tScore: telemetry.map.tScore ?? 0,
      halftimeFormat: authoritativeState.audioConfig?.halftimeFormat,
      currentTeamASide: currentManualSide,
      teamAId: authoritativeState.matchConfig?.teamAId,
      teamBId: authoritativeState.matchConfig?.teamBId,
      teamAName: manualTeamA?.name,
      teamAShortName: manualTeamA?.shortName,
      teamBName: manualTeamB?.name,
      teamBShortName: manualTeamB?.shortName,
      ctTeamName: telemetry.map.ctTeamName,
      tTeamName: telemetry.map.tTeamName,
      players: authoritativeState.players,
      livePlayers: telemetry.players,
    });
    autoSideSwapTracker = autoSwap.tracker;
    if (autoSwap.swapped) {
      authoritativeState = db.syncState({
        ...authoritativeState,
        matchConfig: {
          ...authoritativeState.matchConfig,
          teamASide: autoSwap.nextTeamASide,
        },
      });
      io.emit('stagex:sync', authoritativeState);
    }

    const liveSide: TeamSide = authoritativeState.matchConfig?.teamASide === 'T' ? 'T' : 'CT';
    const liveStreakStep = stepConsecutiveWinTracker(consecutiveWinTracker, {
      ctScore: telemetry.map.ctScore ?? 0,
      tScore: telemetry.map.tScore ?? 0,
      teamASide: liveSide,
      roundPhase: telemetry.round.phase,
      roundWinTeam: telemetry.round.winTeam ?? null,
      round: telemetry.map.round ?? 0,
      roundWins: telemetry.map.roundWins,
      mapName: telemetry.map.name,
      halftimeFormat: authoritativeState.audioConfig?.halftimeFormat,
    });
    consecutiveWinTracker = liveStreakStep.state;
    if (liveStreakStep.changed) {
      authoritativeState = db.syncState({
        ...authoritativeState,
        matchConfig: {
          ...authoritativeState.matchConfig,
          teamAWinStreak: consecutiveWinTracker.teamAConsecutiveWins,
          teamBWinStreak: consecutiveWinTracker.teamBConsecutiveWins,
        },
      });
      io.emit('stagex:sync', authoritativeState);
    }

    writePersistedEnvelope();
    io.emit('stagex:live_sync', telemetry);
    runServerPhaseAudioAutomation(Date.now(), true);
    res.json({ ok: true, timeoutState: authoritativeTimeoutState, audioConfig: authoritativeState.audioConfig });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to sync live telemetry' });
  }
});

app.post('/api/timeout', (req: Request, res: Response) => {
  try {
    const command = req.body as TacticalTimeoutCommand;
    if (!command || typeof command.type !== 'string') {
      res.status(400).json({ error: 'Invalid timeout command' });
      return;
    }
    const next = applyTimeoutCommand(
      authoritativeTimeoutState,
      command,
      resolveTimeoutTeamNames(),
      Date.now(),
    );
    setAuthoritativeTimeoutState(next, true);
    res.json({
      ok: true,
      timeoutState: authoritativeTimeoutState,
      audioConfig: authoritativeState.audioConfig,
      lastAudioCommand,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update timeout state' });
  }
});

app.post('/api/map-win', (_req: Request, res: Response) => {
  try {
    const cmd = triggerServerManualMapWin(Date.now());
    res.json({
      ok: true,
      audioConfig: authoritativeState.audioConfig,
      activeScene: authoritativeState.activeScene,
      autoSwitchWinnerOnGameOver: Boolean(authoritativeState.autoDirector?.autoSwitchWinnerOnGameOver),
      lastAudioCommand: cmd,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to trigger map win' });
  }
});

app.post('/api/stinger', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Partial<BroadcastStingerCommand>;
    const action: 'PLAY' | 'STOP' | 'FADE_OUT' =
      body.action === 'STOP' || body.action === 'FADE_OUT' ? body.action : 'PLAY';
    const rawUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim() : '';
    if (/^blob:/i.test(rawUrl)) {
      res.status(400).json({ ok: false, error: 'blob: URLs are not allowed for OBS stinger playback' });
      return;
    }
    const resolvedMediaUrl = rawUrl || (authoritativeState.audioConfig.stingerVideoUrl ?? '').trim();
    if (action === 'PLAY' && (!resolvedMediaUrl || /^blob:/i.test(resolvedMediaUrl))) {
      res.status(400).json({ ok: false, error: 'No custom stinger file uploaded' });
      return;
    }
    const nowMs = Date.now();
    const cmd: BroadcastStingerCommand = {
      playId:
        typeof body.playId === 'string' && body.playId.trim()
          ? body.playId.trim()
          : `stinger-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'VIDEO',
      action,
      mediaUrl: action === 'PLAY' ? resolvedMediaUrl : '',
      volume:
        typeof body.volume === 'number' && Number.isFinite(body.volume)
          ? Math.max(0, Math.min(1, body.volume))
          : Math.max(0, Math.min(1, authoritativeState.audioConfig.masterVolume ?? 1)),
      chromaKey: normalizeChromaKeyConfig(body.chromaKey ?? authoritativeState.audioConfig.stingerChromaKey),
      cutPointMs: normalizeStingerCutPointMs(body.cutPointMs ?? authoritativeState.audioConfig.stingerCutPointMs),
      triggeredAtMs: nowMs,
      ...(typeof body.fadeDurationMs === 'number' && body.fadeDurationMs > 0
        ? { fadeDurationMs: Math.round(body.fadeDurationMs) }
        : {}),
    };
    lastStingerCommand = cmd;
    io.emit('stagex:stinger_command', cmd);
    res.json({ ok: true, command: cmd, lastStingerCommand });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to dispatch stinger command' });
  }
});

app.post('/api/force-sync', (req: Request, res: Response) => {
  try {
    const maybeBody = req.body as Partial<StageXDatabaseSnapshot> | undefined;
    if (maybeBody && Array.isArray(maybeBody.teams) && Array.isArray(maybeBody.players)) {
      persistAndBroadcastSnapshot(maybeBody as StageXDatabaseSnapshot);
    } else {
      io.emit('stagex:sync', authoritativeState);
    }
    if (authoritativeManualLive && !cache.lastPayload) {
      io.emit('stagex:live_sync', authoritativeManualLive);
    }
    io.emit('stagex:timeout_sync', authoritativeTimeoutState);
    const triggeredAtMs = Date.now();
    io.emit('stagex:force_refresh', { triggeredAtMs });
    res.json({
      ok: true,
      triggeredAtMs,
      clients: computeClientStats(),
      state: authoritativeState,
      timeoutState: authoritativeTimeoutState,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to force sync OBS' });
  }
});

app.post('/api/upload', (req: Request, res: Response) => {
  mediaUpload.any()(req, res, (err: unknown) => {
    if (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      res.status(400).json({ ok: false, error: msg });
      return;
    }
    const uploadedFiles = Array.isArray(req.files)
      ? req.files
      : req.file
      ? [req.file]
      : [];
    const uploaded = uploadedFiles[0];
    if (!uploaded) {
      res.status(400).json({ ok: false, error: 'No media file attached' });
      return;
    }

    let finalMimeType = uploaded.mimetype;
    let finalSize = uploaded.size;

    if (isSvgFilename(uploaded.filename) || isSvgMimeType(uploaded.mimetype)) {
      const resolvedUploadPath = path.resolve(uploaded.path);
      const uploadsRoot = path.resolve(uploadsDir);
      if (
        resolvedUploadPath !== uploadsRoot &&
        !resolvedUploadPath.startsWith(`${uploadsRoot}${path.sep}`)
      ) {
        res.status(400).json({ ok: false, error: 'Invalid upload destination path' });
        return;
      }
      try {
        const rawBytes = new Uint8Array(fs.readFileSync(resolvedUploadPath));
        const sanitized = sanitizeSvgBytes(rawBytes);
        if (!sanitized.valid) {
          fs.unlinkSync(resolvedUploadPath);
          res.status(400).json({ ok: false, error: sanitized.reason });
          return;
        }
        fs.writeFileSync(resolvedUploadPath, sanitized.bytes);
        finalMimeType = 'image/svg+xml';
        finalSize = sanitized.bytes.byteLength;
      } catch (sanitizeErr) {
        try {
          if (fs.existsSync(resolvedUploadPath)) {
            fs.unlinkSync(resolvedUploadPath);
          }
        } catch {
          // ignore cleanup failure
        }
        res.status(400).json({
          ok: false,
          error: sanitizeErr instanceof Error ? sanitizeErr.message : 'Invalid SVG upload',
        });
        return;
      }
    }

    const ext = path.extname(uploaded.filename || '').toLowerCase();
    if (ALLOWED_FONT_EXTENSIONS.has(ext)) {
      const resolvedUploadPath = path.resolve(uploaded.path);
      const uploadsRoot = path.resolve(uploadsDir);
      if (
        resolvedUploadPath !== uploadsRoot &&
        !resolvedUploadPath.startsWith(`${uploadsRoot}${path.sep}`)
      ) {
        res.status(400).json({ ok: false, error: 'Invalid upload destination path' });
        return;
      }
      try {
        const fd = fs.openSync(resolvedUploadPath, 'r');
        const header = Buffer.alloc(12);
        const bytesRead = fs.readSync(fd, header, 0, 12, 0);
        fs.closeSync(fd);
        const ascii4 = header.subarray(0, 4).toString('ascii');
        const isTrueTypeTag =
          (header[0] === 0x00 && header[1] === 0x01 && header[2] === 0x00 && header[3] === 0x00) ||
          ascii4 === 'true' ||
          ascii4 === 'typ1' ||
          ascii4 === 'ttcf';
        const isOpenTypeTag = ascii4 === 'OTTO' || isTrueTypeTag;
        const isWoffTag = ascii4 === 'wOFF';
        const isWoff2Tag = ascii4 === 'wOF2';
        const validFont =
          bytesRead >= 4 &&
          ((ext === '.ttf' && isTrueTypeTag) ||
            (ext === '.otf' && isOpenTypeTag) ||
            (ext === '.woff' && isWoffTag) ||
            (ext === '.woff2' && isWoff2Tag));
        if (!validFont) {
          fs.unlinkSync(resolvedUploadPath);
          res.status(400).json({
            ok: false,
            error: `Uploaded file does not match a valid ${ext.toUpperCase()} font signature.`,
          });
          return;
        }
        if (ext === '.ttf') finalMimeType = 'font/ttf';
        else if (ext === '.otf') finalMimeType = 'font/otf';
        else if (ext === '.woff') finalMimeType = 'font/woff';
        else if (ext === '.woff2') finalMimeType = 'font/woff2';
      } catch (fontErr) {
        try {
          if (fs.existsSync(resolvedUploadPath)) fs.unlinkSync(resolvedUploadPath);
        } catch {
          // ignore cleanup failure
        }
        res.status(400).json({
          ok: false,
          error: fontErr instanceof Error ? fontErr.message : 'Invalid font upload',
        });
        return;
      }
    }

    const subdir = resolveUploadCategorySubdir(ext);
    const linkedName = typeof req.query?.linkedName === 'string' ? req.query.linkedName : '';
    const linkedStem = sanitizeLinkedMediaStem(linkedName);
    if (subdir === 'images' && linkedStem) {
      cleanupStaleLinkedImageVariants(linkedStem, uploaded.filename);
    }
    const baseRelativeUrl = subdir
      ? `/uploads/${subdir}/${uploaded.filename}`
      : `/uploads/${uploaded.filename}`;
    const relativeUrl = subdir === 'images' ? `${baseRelativeUrl}?v=${Date.now()}` : baseRelativeUrl;
    res.json({
      ok: true,
      url: relativeUrl,
      filename: subdir ? `${subdir}/${uploaded.filename}` : uploaded.filename,
      originalName: uploaded.originalname,
      mimeType: finalMimeType,
      size: finalSize,
    });
  });
});

function cleanupStaleLinkedImageVariants(linkedStem: string, keepFilename: string): void {
  const targetStemLower = sanitizeLinkedMediaStem(linkedStem).toLowerCase();
  if (!targetStemLower || !fs.existsSync(uploadsImagesDir)) return;
  try {
    const entries = fs.readdirSync(uploadsImagesDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || entry.name === keepFilename) continue;
      const entryExt = path.extname(entry.name).toLowerCase();
      if (!IMAGE_UPLOAD_EXTENSIONS.has(entryExt)) continue;
      const entryStem = entry.name.slice(0, entry.name.length - entryExt.length);
      if (sanitizeLinkedMediaStem(entryStem).toLowerCase() !== targetStemLower) continue;
      const candidatePath = resolvePathInsideRoot(uploadsImagesDir, entry.name);
      if (candidatePath) {
        try {
          fs.unlinkSync(candidatePath);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  } catch {
    // ignore cleanup failure
  }
}

let cachedSystemFonts: { fonts: string[]; source: string; fetchedAtMs: number } | null = null;

function discoverInstalledSystemFonts(): Promise<{ fonts: string[]; source: string }> {
  return new Promise((resolve) => {
    const platform = process.platform;
    if (platform === 'win32') {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }',
        ],
        { timeout: 5000, maxBuffer: 2 * 1024 * 1024 },
        (err, stdout) => {
          if (!err && stdout && stdout.trim()) {
            const parsed = stdout
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean);
            resolve({ fonts: mergeSystemFontLists(parsed), source: 'windows-installed' });
            return;
          }
          resolve({ fonts: [], source: 'fallback' });
        },
      );
      return;
    }

    execFile(
      'fc-list',
      [':', 'family'],
      { timeout: 5000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (!err && stdout && stdout.trim()) {
          const parsed: string[] = [];
          for (const line of stdout.split(/\r?\n/)) {
            for (const part of line.split(',')) {
              const trimmed = part.trim();
              if (trimmed) parsed.push(trimmed);
            }
          }
          resolve({ fonts: mergeSystemFontLists(parsed), source: 'fontconfig' });
          return;
        }
        resolve({ fonts: [], source: 'fallback' });
      },
    );
  });
}

app.get('/api/fonts/system', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const now = Date.now();
  if (!forceRefresh && cachedSystemFonts && now - cachedSystemFonts.fetchedAtMs < 5 * 60 * 1000) {
    res.json({
      ok: true,
      fonts: cachedSystemFonts.fonts,
      fallbacks: COMMON_SYSTEM_FONT_FALLBACKS,
      platform: process.platform,
      source: cachedSystemFonts.source,
      cached: true,
    });
    return;
  }

  const discovered = await discoverInstalledSystemFonts();
  cachedSystemFonts = {
    fonts: discovered.fonts,
    source: discovered.source,
    fetchedAtMs: now,
  };
  res.json({
    ok: true,
    fonts: discovered.fonts,
    fallbacks: COMMON_SYSTEM_FONT_FALLBACKS,
    platform: process.platform,
    source: discovered.source,
    cached: false,
  });
});

const MAX_PROXIED_IMAGE_CACHE_ENTRIES = 100;
const proxiedImageCache = new Map<string, string>();

app.get('/api/media/resolve-linked', (req: Request, res: Response) => {
  const rawName = typeof req.query?.name === 'string' ? req.query.name : '';
  const url = resolveLinkedMediaCandidateUrl(uploadsDir, [rawName]);
  res.json({ ok: true, url });
});

app.post('/api/media/rename-linked', (req: Request, res: Response) => {
  const currentUrl = typeof req.body?.currentUrl === 'string' ? req.body.currentUrl.trim() : '';
  const linkedName = typeof req.body?.linkedName === 'string' ? req.body.linkedName.trim() : '';
  const linkedStem = sanitizeLinkedMediaStem(linkedName);
  if (!currentUrl.startsWith('/uploads/') || !linkedStem) {
    res.json({ ok: true, url: currentUrl });
    return;
  }

  const srcPath = resolveConfinedUploadPath(uploadsDir, currentUrl);
  if (!srcPath || !fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) {
    res.json({ ok: true, url: currentUrl });
    return;
  }

  const ext = path.extname(srcPath).toLowerCase();
  if (!IMAGE_UPLOAD_EXTENSIONS.has(ext)) {
    res.json({ ok: true, url: currentUrl });
    return;
  }

  const targetFilename = `${linkedStem}${ext}`;
  const dstPath = resolveConfinedUploadPath(uploadsImagesDir, targetFilename);
  if (!dstPath) {
    res.status(400).json({ ok: false, error: 'Invalid target filename' });
    return;
  }

  const nextUrl = `/uploads/images/${targetFilename}`;
  if (path.resolve(srcPath) === path.resolve(dstPath)) {
    const queryIdx = currentUrl.indexOf('?');
    const existingQuery = queryIdx >= 0 ? currentUrl.slice(queryIdx) : '';
    res.json({ ok: true, url: `${nextUrl}${existingQuery}` });
    return;
  }

  try {
    fs.mkdirSync(uploadsImagesDir, { recursive: true });
    fs.copyFileSync(srcPath, dstPath);
    cleanupStaleLinkedImageVariants(linkedStem, targetFilename);
    res.json({ ok: true, url: `${nextUrl}?v=${Date.now()}` });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to link media file',
    });
  }
});

app.post('/api/media/auto-link', (req: Request, res: Response) => {
  const overwriteExisting = Boolean(req.body?.overwriteExisting);
  let linkedTeamsCount = 0;
  let linkedPlayersCount = 0;

  const nextTeams = (authoritativeState.teams ?? []).map((team) => {
    if (!overwriteExisting && (team.logoUrl ?? '').trim()) return team;
    const matchedUrl = resolveLinkedMediaCandidateUrl(uploadsDir, [
      team.shortName,
      team.displayShortName,
      team.name,
    ]);
    if (!matchedUrl || matchedUrl === team.logoUrl) return team;
    linkedTeamsCount += 1;
    return { ...team, logoUrl: matchedUrl };
  });

  const nextPlayers = (authoritativeState.players ?? []).map((player) => {
    if (!overwriteExisting && (player.avatarUrl ?? '').trim()) return player;
    const matchedUrl = resolveLinkedMediaCandidateUrl(uploadsDir, [
      player.alias,
      player.realName,
      player.steamId64,
      ...(player.additionalSteamId64s ?? []),
    ]);
    if (!matchedUrl || matchedUrl === player.avatarUrl) return player;
    linkedPlayersCount += 1;
    return { ...player, avatarUrl: matchedUrl };
  });

  if (linkedTeamsCount > 0 || linkedPlayersCount > 0) {
    persistAndBroadcastSnapshot({
      ...authoritativeState,
      teams: nextTeams,
      players: nextPlayers,
    });
  }

  res.json({
    ok: true,
    linkedTeamsCount,
    linkedPlayersCount,
    teams: nextTeams,
    players: nextPlayers,
  });
});

app.post('/api/proxy-image', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const rawLinkedName = typeof req.body?.linkedName === 'string' ? req.body.linkedName.trim() : '';
  const linkedStem = sanitizeLinkedMediaStem(rawLinkedName);
  if (!rawUrl) {
    res.status(400).json({ ok: false, blocked: true, error: 'Image URL is required' });
    return;
  }

  if (/^blob:/i.test(rawUrl)) {
    res.status(400).json({
      ok: false,
      blocked: true,
      error: 'Temporary blob: URLs cannot be saved. Upload or paste the image directly.',
    });
    return;
  }

  if (!isExternalHttpImageUrl(rawUrl)) {
    res.json({ ok: true, url: rawUrl, originalUrl: rawUrl });
    return;
  }

  const safetyCheck = validateSafeExternalImageUrl(rawUrl);
  if (!safetyCheck.valid) {
    res.status(400).json({
      ok: false,
      blocked: true,
      error: safetyCheck.reason,
    });
    return;
  }

  const cachedUrl = !linkedStem ? proxiedImageCache.get(rawUrl) : undefined;
  if (cachedUrl && cachedUrl.startsWith('/uploads/images/')) {
    const cachedFilename = path.basename(cachedUrl.split(/[?#]/, 1)[0]);
    const cachedDiskPath = resolvePathInsideRoot(uploadsImagesDir, cachedFilename);
    if (cachedDiskPath && fs.existsSync(cachedDiskPath)) {
      res.json({ ok: true, url: cachedUrl, originalUrl: rawUrl, cached: true });
      return;
    }
    proxiedImageCache.delete(rawUrl);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    const upstream = await fetch(safetyCheck.url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/png,image/svg+xml,image/*,*/*;q=0.8',
      },
    });

    // Re-check final redirect target against private/local host restrictions
    if (upstream.url && !validateSafeExternalImageUrl(upstream.url).valid) {
      res.status(400).json({
        ok: false,
        blocked: true,
        error: 'Redirected image URL points to a restricted private or local address',
      });
      return;
    }

    if (!upstream.ok) {
      res.status(422).json({
        ok: false,
        blocked: true,
        status: upstream.status,
        error: BLOCKED_EXTERNAL_IMAGE_WARNING,
      });
      return;
    }

    const arrayBuf = await upstream.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    const sniff = validateAndSniffImageBuffer(bytes, upstream.headers.get('content-type'));

    if (!sniff.valid) {
      res.status(422).json({
        ok: false,
        blocked: true,
        error: BLOCKED_EXTERNAL_IMAGE_WARNING,
        reason: sniff.reason,
      });
      return;
    }

    let finalBytes: Uint8Array = bytes;
    if (sniff.mimeType === 'image/svg+xml') {
      const sanitizedSvg = sanitizeSvgBytes(bytes);
      if (!sanitizedSvg.valid) {
        res.status(422).json({
          ok: false,
          blocked: true,
          error: BLOCKED_EXTERNAL_IMAGE_WARNING,
          reason: sanitizedSvg.reason,
        });
        return;
      }
      finalBytes = sanitizedSvg.bytes;
    }

    const mimeToExt: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
      'image/svg+xml': '.svg',
      'image/gif': '.gif',
      'image/avif': '.avif',
      'image/bmp': '.bmp',
      'image/x-icon': '.ico',
    };
    const safeExt = mimeToExt[sniff.mimeType] || '.png';
    const proxyFilename = buildSafeUploadFilename(`proxy${safeExt}`, linkedStem || undefined);
    const targetPath = resolvePathInsideRoot(uploadsImagesDir, proxyFilename);
    if (!targetPath) {
      res.status(500).json({ ok: false, blocked: true, error: 'Failed to resolve upload path.' });
      return;
    }
    fs.mkdirSync(uploadsImagesDir, { recursive: true });
    fs.writeFileSync(targetPath, Buffer.from(finalBytes));
    if (linkedStem) {
      cleanupStaleLinkedImageVariants(linkedStem, proxyFilename);
    }
    const persistentUrl = `/uploads/images/${proxyFilename}?v=${Date.now()}`;
    if (!linkedStem) {
      if (proxiedImageCache.size >= MAX_PROXIED_IMAGE_CACHE_ENTRIES) {
        const oldestKey = proxiedImageCache.keys().next().value;
        if (oldestKey) proxiedImageCache.delete(oldestKey);
      }
      proxiedImageCache.set(rawUrl, persistentUrl);
    }
    res.json({
      ok: true,
      url: persistentUrl,
      originalUrl: rawUrl,
      mimeType: sniff.mimeType,
      size: finalBytes.byteLength,
    });
  } catch {
    res.status(422).json({
      ok: false,
      blocked: true,
      error: BLOCKED_EXTERNAL_IMAGE_WARNING,
    });
  } finally {
    clearTimeout(timeout);
  }
});

const removeBgMemoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB max avatar image
  },
});

const REMOVE_BG_META_KEY = 'remove_bg_api_key';
const CLEARBACKDROP_META_KEY = 'clearbackdrop_api_key';
const CLEARBACKDROP_URL_META_KEY = 'clearbackdrop_api_url';
const DEFAULT_CLEARBACKDROP_ENDPOINT = 'https://clearbackdrop.com/api/v1/remove-background';

function maskSecretKey(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function validateClearBackdropEndpoint(rawUrl: string): { valid: boolean; url: string; reason?: string } {
  const clean = rawUrl.trim();
  if (!clean) {
    return { valid: true, url: DEFAULT_CLEARBACKDROP_ENDPOINT };
  }
  if (clean.length > 512) {
    return { valid: false, url: '', reason: 'ClearBackdrop endpoint URL is too long.' };
  }
  try {
    const parsed = new URL(clean);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
    if (parsed.protocol !== 'https:' && !isLocalHttp) {
      return {
        valid: false,
        url: '',
        reason: 'ClearBackdrop endpoint URL must use HTTPS (or http://localhost for local testing).',
      };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, url: '', reason: 'ClearBackdrop endpoint URL must not contain credentials.' };
    }
    return { valid: true, url: parsed.toString() };
  } catch {
    return { valid: false, url: '', reason: 'ClearBackdrop endpoint URL is not a valid URL.' };
  }
}

function resolveServerRemoveBgKeyInfo(headerOverride?: string | null): {
  key: string;
  source: 'header' | 'settings' | 'env' | 'none';
} {
  const fromHeader = (headerOverride || '').trim();
  if (fromHeader) {
    return { key: fromHeader, source: 'header' };
  }

  const fromSettings = (db.getAppMetaValue(REMOVE_BG_META_KEY) || '').trim();
  if (fromSettings) {
    return { key: fromSettings, source: 'settings' };
  }

  const fromEnv = (
    process.env.VITE_REMOVE_BG_API_KEY ||
    process.env.REMOVE_BG_API_KEY ||
    process.env.VITE_REMOVEBG_API_KEY ||
    process.env.REMOVEBG_API_KEY ||
    ''
  ).trim();
  if (fromEnv) {
    return { key: fromEnv, source: 'env' };
  }

  return { key: '', source: 'none' };
}

function resolveServerClearBackdropInfo(headerOverride?: string | null): {
  key: string;
  source: 'header' | 'settings' | 'env' | 'none';
  endpoint: string;
} {
  const rawStoredUrl = (db.getAppMetaValue(CLEARBACKDROP_URL_META_KEY) || '').trim();
  const rawEnvUrl = (process.env.CLEARBACKDROP_API_URL || '').trim();
  const checkedUrl = validateClearBackdropEndpoint(rawStoredUrl || rawEnvUrl);
  const endpoint = checkedUrl.valid ? checkedUrl.url : DEFAULT_CLEARBACKDROP_ENDPOINT;

  const fromHeader = (headerOverride || '').trim();
  if (fromHeader) {
    return { key: fromHeader, source: 'header', endpoint };
  }

  const fromSettings = (db.getAppMetaValue(CLEARBACKDROP_META_KEY) || '').trim();
  if (fromSettings) {
    return { key: fromSettings, source: 'settings', endpoint };
  }

  const fromEnv = (
    process.env.CLEARBACKDROP_API_KEY ||
    process.env.VITE_CLEARBACKDROP_API_KEY ||
    ''
  ).trim();
  if (fromEnv) {
    return { key: fromEnv, source: 'env', endpoint };
  }

  return { key: '', source: 'none', endpoint };
}

function buildBackgroundRemovalStatusPayload() {
  const removeBgInfo = resolveServerRemoveBgKeyInfo();
  const clearBackdropInfo = resolveServerClearBackdropInfo();
  const removeBgConfigured = removeBgInfo.key.length > 0;
  const clearBackdropConfigured = clearBackdropInfo.key.length > 0;
  const activeProvider: 'clearbackdrop' | 'remove.bg' | 'none' = clearBackdropConfigured
    ? 'clearbackdrop'
    : removeBgConfigured
    ? 'remove.bg'
    : 'none';

  return {
    configured: removeBgConfigured || clearBackdropConfigured,
    source:
      activeProvider === 'clearbackdrop'
        ? clearBackdropInfo.source === 'header'
          ? 'settings'
          : clearBackdropInfo.source
        : removeBgInfo.source === 'header'
        ? 'settings'
        : removeBgInfo.source,
    maskedKey:
      activeProvider === 'clearbackdrop'
        ? maskSecretKey(clearBackdropInfo.key)
        : removeBgInfo.key
        ? maskSecretKey(removeBgInfo.key)
        : '',
    provider: activeProvider,
    removeBg: {
      configured: removeBgConfigured,
      source: removeBgInfo.source === 'header' ? 'settings' : removeBgInfo.source,
      maskedKey: removeBgInfo.key ? maskSecretKey(removeBgInfo.key) : '',
    },
    clearbackdrop: {
      configured: clearBackdropConfigured,
      source: clearBackdropInfo.source === 'header' ? 'settings' : clearBackdropInfo.source,
      maskedKey: clearBackdropInfo.key ? maskSecretKey(clearBackdropInfo.key) : '',
      endpoint: clearBackdropInfo.endpoint,
    },
  };
}

app.get('/api/remove-bg/status', (_req: Request, res: Response) => {
  res.json(buildBackgroundRemovalStatusPayload());
});

app.post('/api/remove-bg/config', (req: Request, res: Response) => {
  const rawKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
  if (rawKey.length > 256) {
    res.status(400).json({ ok: false, error: 'remove.bg API key is too long.' });
    return;
  }

  try {
    db.setAppMetaValue(REMOVE_BG_META_KEY, rawKey.length > 0 ? rawKey : null);
    res.json({
      ok: true,
      ...buildBackgroundRemovalStatusPayload(),
    });
  } catch {
    res.status(500).json({ ok: false, error: 'Failed to save remove.bg API key.' });
  }
});

app.get('/api/clearbackdrop/status', (_req: Request, res: Response) => {
  const info = resolveServerClearBackdropInfo();
  res.json({
    configured: info.key.length > 0,
    source: info.source === 'header' ? 'settings' : info.source,
    maskedKey: info.key ? maskSecretKey(info.key) : '',
    endpoint: info.endpoint,
  });
});

app.post('/api/clearbackdrop/config', (req: Request, res: Response) => {
  const rawKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
  const hasEndpointField = typeof req.body?.endpoint === 'string';
  const rawEndpoint = hasEndpointField ? req.body.endpoint.trim() : '';

  if (rawKey.length > 256) {
    res.status(400).json({ ok: false, error: 'ClearBackdrop API key is too long.' });
    return;
  }

  if (hasEndpointField) {
    const check = validateClearBackdropEndpoint(rawEndpoint);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: check.reason || 'Invalid ClearBackdrop endpoint URL.' });
      return;
    }
  }

  try {
    if (typeof req.body?.apiKey === 'string') {
      db.setAppMetaValue(CLEARBACKDROP_META_KEY, rawKey.length > 0 ? rawKey : null);
    }
    if (hasEndpointField) {
      db.setAppMetaValue(CLEARBACKDROP_URL_META_KEY, rawEndpoint.length > 0 ? rawEndpoint : null);
    }
    const info = resolveServerClearBackdropInfo();
    res.json({
      ok: true,
      configured: info.key.length > 0,
      source: info.source === 'header' ? 'settings' : info.source,
      maskedKey: info.key ? maskSecretKey(info.key) : '',
      endpoint: info.endpoint,
    });
  } catch {
    res.status(500).json({ ok: false, error: 'Failed to save ClearBackdrop configuration.' });
  }
});

// ---------------------------------------------------------------------------
// Automatic YouTube-to-Audio Conversion (`POST /api/audio/from-youtube`)
// Uses host `yt-dlp` via execFile (shell: false) when available, with an
// automatic pure-JS `@distube/ytdl-core` fallback, saving into
// `uploads/audio/` and returning `/uploads/audio/<filename>`.
// ---------------------------------------------------------------------------
const MAX_YOUTUBE_AUDIO_BYTES = 50 * 1024 * 1024; // 50 MB hard cap
const MAX_YOUTUBE_VIDEO_BYTES = 80 * 1024 * 1024; // 80 MB hard cap for VFX overlays
const YOUTUBE_CONVERT_TIMEOUT_MS = 90_000;

function isPathConfinedToAudioDir(candidatePath: string): boolean {
  const resolvedBase = path.resolve(uploadsAudioDir);
  const resolvedTarget = path.resolve(candidatePath);
  return resolvedTarget.startsWith(`${resolvedBase}${path.sep}`);
}

function isPathConfinedToVideoDir(candidatePath: string): boolean {
  const resolvedBase = path.resolve(uploadsVideoDir);
  const resolvedTarget = path.resolve(candidatePath);
  return resolvedTarget.startsWith(`${resolvedBase}${path.sep}`);
}

function classifyYouTubeConversionError(
  rawErr: unknown,
  mediaKind: 'audio' | 'video' = 'audio',
): { status: number; message: string } {
  const rawMsg =
    rawErr instanceof Error
      ? rawErr.message
      : typeof rawErr === 'string'
      ? rawErr
      : '';
  const lower = rawMsg.toLowerCase();

  if (lower.includes('oversize') || lower.includes('max-filesize') || lower.includes('50 mb') || lower.includes('80 mb')) {
    return {
      status: 413,
      message:
        mediaKind === 'video'
          ? 'This YouTube video stream exceeds the 80 MB limit. Please upload a trimmed MP4/WEBM file directly.'
          : 'This YouTube audio stream exceeds the 50 MB limit. Please choose a shorter track.',
    };
  }
  if (lower.includes('live') && (lower.includes('stream') || lower.includes('event') || lower.includes('broadcast'))) {
    return {
      status: 422,
      message: `Live streams cannot be converted to a local ${mediaKind} file. Please use a recorded YouTube video.`,
    };
  }
  if (lower.includes('not a bot') || lower.includes('bot_check') || lower.includes('bot')) {
    return {
      status: 422,
      message:
        'YouTube blocked this server IP ("Sign in to confirm you\'re not a bot"). Run StageX locally via launch.bat or upload the MP4/WEBM file directly.',
    };
  }
  if (
    lower.includes('login_required') ||
    lower.includes('age') ||
    lower.includes('sign in') ||
    lower.includes('confirm your age') ||
    lower.includes('login required')
  ) {
    return {
      status: 422,
      message: 'This YouTube video is age-restricted or requires sign-in and cannot be converted automatically.',
    };
  }
  if (
    lower.includes('unplayable') ||
    lower.includes('private') ||
    lower.includes('unavailable') ||
    lower.includes('removed') ||
    lower.includes('not available') ||
    lower.includes('status code: 410') ||
    lower.includes('status code: 404')
  ) {
    return {
      status: 422,
      message: 'This YouTube video is private, unavailable, or removed.',
    };
  }
  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('timeout') ||
    lower.includes('network') ||
    lower.includes('abort')
  ) {
    return {
      status: 502,
      message: 'Could not reach YouTube. Check your internet connection or try again.',
    };
  }
  return {
    status: 502,
    message: `Could not extract ${mediaKind} from this YouTube video. It may be private, region-locked, or temporarily blocked.`,
  };
}

interface ExtractedYouTubeAudio {
  filename: string;
  url: string;
  title: string;
  author: string;
  durationSec: number;
  engine: YouTubeEngineName;
}

function tryConvertWithYtDlp(
  canonicalUrl: string,
  videoId: string,
): Promise<{ result?: ExtractedYouTubeAudio; binaryMissing?: boolean; error?: Error }> {
  return new Promise((resolve) => {
    fs.mkdirSync(uploadsAudioDir, { recursive: true });
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const baseTemplate = path.join(uploadsAudioDir, `yt-${videoId}-${stamp}.%(ext)s`);

    execFile(
      'yt-dlp',
      [
        '--no-playlist',
        '--no-warnings',
        '--no-exec',
        '-x',
        '--audio-format',
        'mp3',
        '--audio-quality',
        '0',
        '--max-filesize',
        '50M',
        '--print',
        'after_move:filepath',
        '--print',
        '%(title)s',
        '--print',
        '%(uploader)s',
        '--print',
        '%(duration)s',
        '-o',
        baseTemplate,
        '--',
        canonicalUrl,
      ],
      {
        shell: false,
        timeout: YOUTUBE_CONVERT_TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (code === 'ENOENT') {
            resolve({ binaryMissing: true });
            return;
          }
          resolve({ error: new Error(stderr?.trim() || err.message) });
          return;
        }

        const lines = stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        const reportedFilepath = lines[0] ?? '';
        const title = lines[1] && lines[1] !== 'NA' ? lines[1] : `YouTube ${videoId}`;
        const author = lines[2] && lines[2] !== 'NA' ? lines[2] : '';
        const durationParsed = Number(lines[3]);
        const durationSec = Number.isFinite(durationParsed) && durationParsed > 0 ? Math.round(durationParsed) : 0;

        let finalPath = reportedFilepath;
        if (!finalPath || !isPathConfinedToAudioDir(finalPath) || !fs.existsSync(finalPath)) {
          const fallbackMp3 = path.join(uploadsAudioDir, `yt-${videoId}-${stamp}.mp3`);
          if (isPathConfinedToAudioDir(fallbackMp3) && fs.existsSync(fallbackMp3)) {
            finalPath = fallbackMp3;
          } else {
            resolve({ error: new Error('yt-dlp did not produce an output audio file.') });
            return;
          }
        }

        const stat = fs.statSync(finalPath);
        if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_YOUTUBE_AUDIO_BYTES) {
          try {
            fs.unlinkSync(finalPath);
          } catch {
            // ignore cleanup errors
          }
          resolve({
            error: new Error(
              stat.size > MAX_YOUTUBE_AUDIO_BYTES ? 'Audio stream exceeds 50 MB limit (oversize).' : 'Empty audio file.',
            ),
          });
          return;
        }

        // Rename to include sanitized readable slug while keeping strict confinement
        const ext = path.extname(finalPath).toLowerCase() || '.mp3';
        const safeExt = ['.mp3', '.m4a', '.ogg', '.wav', '.opus', '.webm'].includes(ext) ? ext : '.mp3';
        const readableFilename = `${sanitizeAudioSlug(title, 'youtube')}-${videoId}-${stamp}${safeExt}`;
        const readablePath = path.resolve(uploadsAudioDir, readableFilename);
        let savedFilename = path.basename(finalPath);
        if (isPathConfinedToAudioDir(readablePath) && readablePath !== path.resolve(finalPath)) {
          try {
            fs.renameSync(finalPath, readablePath);
            savedFilename = readableFilename;
          } catch {
            // keep original confined filename if rename fails
          }
        }

        resolve({
          result: {
            filename: savedFilename,
            url: `/uploads/audio/${encodeURIComponent(savedFilename)}`,
            title,
            author,
            durationSec,
            engine: 'yt-dlp',
          },
        });
      },
    );
  });
}

type YtdlModule = typeof import('@distube/ytdl-core');
let ytdlModulePromise: Promise<YtdlModule> | null = null;
let ytdlClientInstance: InstanceType<YtdlModule['Ytdl']> | null = null;

async function getYtdlHelpers() {
  if (!ytdlModulePromise) {
    ytdlModulePromise = import('@distube/ytdl-core');
  }
  const mod = await ytdlModulePromise;
  if (!ytdlClientInstance) {
    ytdlClientInstance = new mod.Ytdl({ timeoutMs: 30_000 });
  }
  return {
    ytdlClient: ytdlClientInstance,
    chooseFormat: mod.chooseFormat,
    Quality: mod.Quality,
  };
}

async function convertWithYtdlCore(
  canonicalUrl: string,
  videoId: string,
): Promise<ExtractedYouTubeAudio> {
  fs.mkdirSync(uploadsAudioDir, { recursive: true });
  const { ytdlClient, chooseFormat, Quality } = await getYtdlHelpers();

  const lookupAbort = new AbortController();
  const lookupTimer = setTimeout(() => lookupAbort.abort(), 30_000);
  let info;
  try {
    info = await ytdlClient.getInfo(canonicalUrl, { signal: lookupAbort.signal });
  } finally {
    clearTimeout(lookupTimer);
  }

  const details = info.videoDetails;
  if (details.isLive && !details.lengthSeconds) {
    throw new Error('Live stream cannot be converted.');
  }
  if (details.isAgeRestricted) {
    throw new Error('Video is age-restricted and requires sign-in.');
  }

  let chosenFormat: VideoFormat;
  try {
    chosenFormat = chooseFormat(info.formats, {
      quality: Quality.HighestAudio,
      filter: [
        { hasAudio: true, hasVideo: false, container: 'mp4' },
        { hasAudio: true, hasVideo: false },
      ],
    });
  } catch {
    throw new Error('No audio-only format available for this video.');
  }

  const contentLength = Number(chosenFormat.contentLength ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_YOUTUBE_AUDIO_BYTES) {
    throw new Error('Audio stream exceeds 50 MB limit (oversize).');
  }

  const rawContainer = (chosenFormat.container ?? '').toLowerCase();
  const safeExt =
    rawContainer === 'mp4' || rawContainer === 'm4a'
      ? '.m4a'
      : rawContainer === 'webm'
      ? '.webm'
      : rawContainer === 'ogg'
      ? '.ogg'
      : '.m4a';

  const title = (details.title || `YouTube ${videoId}`).trim();
  const author = (details.author?.name || '').trim();
  const durationSec = Math.max(0, Math.round(Number(details.lengthSeconds) || 0));
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const filename = `${sanitizeAudioSlug(title, 'youtube')}-${videoId}-${stamp}${safeExt}`;
  const targetPath = path.resolve(uploadsAudioDir, filename);

  if (!isPathConfinedToAudioDir(targetPath)) {
    throw new Error('Invalid target audio path.');
  }

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), YOUTUBE_CONVERT_TIMEOUT_MS);

  let downloadedBytes = 0;
  const sizeGuard = new Transform({
    transform(chunk, _encoding, callback) {
      downloadedBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
      if (downloadedBytes > MAX_YOUTUBE_AUDIO_BYTES) {
        callback(new Error('Audio stream exceeds 50 MB limit (oversize).'));
        return;
      }
      callback(null, chunk);
    },
  });

  try {
    const sourceStream = ytdlClient.download(info, {
      format: chosenFormat,
      signal: abortController.signal,
      highWaterMark: 1 << 20,
    });
    const destStream = fs.createWriteStream(targetPath, { flags: 'wx' });

    await pipeline(sourceStream, sizeGuard, destStream, { signal: abortController.signal });

    const stat = fs.statSync(targetPath);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error('Downloaded audio stream was empty.');
    }

    return {
      filename,
      url: `/uploads/audio/${encodeURIComponent(filename)}`,
      title,
      author,
      durationSec,
      engine: 'ytdl-core',
    };
  } catch (err) {
    try {
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    } catch {
      // ignore cleanup errors
    }
    throw err;
  } finally {
    clearTimeout(timeoutHandle);
  }
}

app.post('/api/audio/from-youtube', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const videoId = extractYouTubeVideoId(rawUrl);
  const canonicalUrl = buildCanonicalYouTubeUrl(rawUrl);

  if (!videoId || !canonicalUrl) {
    res.status(400).json({
      ok: false,
      error: 'Invalid YouTube URL. Please paste a valid youtube.com or youtu.be video link.',
    });
    return;
  }

  let primaryError: unknown = null;

  // 1) Pure Node.js youtubei.js InnerTube extractor (zero external binaries)
  try {
    const youtubeiResult = await convertAudioWithYoutubei({
      videoId,
      targetDir: uploadsAudioDir,
      maxBytes: MAX_YOUTUBE_AUDIO_BYTES,
      timeoutMs: YOUTUBE_CONVERT_TIMEOUT_MS,
      slugify: sanitizeAudioSlug,
    });
    res.json({ ok: true, ...youtubeiResult });
    return;
  } catch (err) {
    primaryError = err;
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (msg.includes('live stream') || msg.includes('oversize')) {
      const classified = classifyYouTubeConversionError(err, 'audio');
      res.status(classified.status).json({ ok: false, error: classified.message });
      return;
    }
  }

  // 2) Pure Node.js @distube/ytdl-core fallback
  try {
    const ytdlResult = await convertWithYtdlCore(canonicalUrl, videoId);
    res.json({ ok: true, ...ytdlResult });
    return;
  } catch (ytdlErr) {
    primaryError = primaryError ?? ytdlErr;
  }

  // 3) Optional host yt-dlp fallback if already present on the machine
  const ytDlpAttempt = await tryConvertWithYtDlp(canonicalUrl, videoId);
  if (ytDlpAttempt.result) {
    res.json({ ok: true, ...ytDlpAttempt.result });
    return;
  }

  const classified = classifyYouTubeConversionError(primaryError ?? ytDlpAttempt.error, 'audio');
  res.status(classified.status).json({
    ok: false,
    error: classified.message,
  });
});

function findCachedYouTubeVideo(videoId: string): ExtractedYouTubeAudio | null {
  try {
    if (!fs.existsSync(uploadsVideoDir)) return null;
    const entries = fs.readdirSync(uploadsVideoDir);
    const idToken = `-${videoId}-`;
    const exactMatch = entries.find((name) => {
      if (!/\.(mp4|webm|m4v|mov)$/i.test(name)) return false;
      return name.includes(idToken) || name.startsWith(`yt-${videoId}-`) || name === `${videoId}.mp4`;
    });
    if (!exactMatch) return null;
    const fullPath = path.resolve(uploadsVideoDir, exactMatch);
    if (!isPathConfinedToVideoDir(fullPath) || !fs.existsSync(fullPath)) return null;
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size < 1024) return null;
    return {
      filename: exactMatch,
      url: `/uploads/video/${encodeURIComponent(exactMatch)}`,
      title: exactMatch.replace(/\.(mp4|webm|m4v|mov)$/i, ''),
      author: '',
      durationSec: 0,
      engine: 'yt-dlp',
    };
  } catch {
    return null;
  }
}

function tryConvertVideoWithYtDlp(
  canonicalUrl: string,
  videoId: string,
): Promise<{ result?: ExtractedYouTubeAudio; binaryMissing?: boolean; error?: Error }> {
  return new Promise((resolve) => {
    fs.mkdirSync(uploadsVideoDir, { recursive: true });
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const baseTemplate = path.join(uploadsVideoDir, `yt-${videoId}-${stamp}.%(ext)s`);

    execFile(
      'yt-dlp',
      [
        '--no-playlist',
        '--no-warnings',
        '--no-exec',
        '-f',
        'bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4][height<=720]/best[ext=mp4]/best',
        '--merge-output-format',
        'mp4',
        '--max-filesize',
        '80M',
        '--print',
        'after_move:filepath',
        '--print',
        '%(title)s',
        '--print',
        '%(uploader)s',
        '--print',
        '%(duration)s',
        '-o',
        baseTemplate,
        '--',
        canonicalUrl,
      ],
      {
        shell: false,
        timeout: YOUTUBE_CONVERT_TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (code === 'ENOENT') {
            resolve({ binaryMissing: true });
            return;
          }
          resolve({ error: new Error(stderr?.trim() || err.message) });
          return;
        }

        const lines = stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        const reportedFilepath = lines[0] ?? '';
        const title = lines[1] && lines[1] !== 'NA' ? lines[1] : `YouTube ${videoId}`;
        const author = lines[2] && lines[2] !== 'NA' ? lines[2] : '';
        const durationParsed = Number(lines[3]);
        const durationSec = Number.isFinite(durationParsed) && durationParsed > 0 ? Math.round(durationParsed) : 0;

        let finalPath = reportedFilepath;
        if (!finalPath || !isPathConfinedToVideoDir(finalPath) || !fs.existsSync(finalPath)) {
          const fallbackMp4 = path.join(uploadsVideoDir, `yt-${videoId}-${stamp}.mp4`);
          if (isPathConfinedToVideoDir(fallbackMp4) && fs.existsSync(fallbackMp4)) {
            finalPath = fallbackMp4;
          } else {
            resolve({ error: new Error('yt-dlp did not produce an output video file.') });
            return;
          }
        }

        const stat = fs.statSync(finalPath);
        if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_YOUTUBE_VIDEO_BYTES) {
          try {
            fs.unlinkSync(finalPath);
          } catch {
            // ignore cleanup errors
          }
          resolve({
            error: new Error(
              stat.size > MAX_YOUTUBE_VIDEO_BYTES ? 'Video stream exceeds 80 MB limit (oversize).' : 'Empty video file.',
            ),
          });
          return;
        }

        const ext = path.extname(finalPath).toLowerCase() || '.mp4';
        const safeExt = ['.mp4', '.webm', '.mov', '.m4v'].includes(ext) ? ext : '.mp4';
        const readableFilename = `${sanitizeAudioSlug(title, 'youtube-vfx')}-${videoId}-${stamp}${safeExt}`;
        const readablePath = path.resolve(uploadsVideoDir, readableFilename);
        let savedFilename = path.basename(finalPath);
        if (isPathConfinedToVideoDir(readablePath) && readablePath !== path.resolve(finalPath)) {
          try {
            fs.renameSync(finalPath, readablePath);
            savedFilename = readableFilename;
          } catch {
            // keep original filename if rename fails
          }
        }

        resolve({
          result: {
            filename: savedFilename,
            url: `/uploads/video/${encodeURIComponent(savedFilename)}`,
            title,
            author,
            durationSec,
            engine: 'yt-dlp',
          },
        });
      },
    );
  });
}

async function convertVideoWithYtdlCore(
  canonicalUrl: string,
  videoId: string,
): Promise<ExtractedYouTubeAudio> {
  fs.mkdirSync(uploadsVideoDir, { recursive: true });
  const { ytdlClient, chooseFormat, Quality } = await getYtdlHelpers();

  const lookupAbort = new AbortController();
  const lookupTimer = setTimeout(() => lookupAbort.abort(), 30_000);
  let info;
  try {
    info = await ytdlClient.getInfo(canonicalUrl, { signal: lookupAbort.signal });
  } finally {
    clearTimeout(lookupTimer);
  }

  const details = info.videoDetails;
  if (details.isLive && !details.lengthSeconds) {
    throw new Error('Live stream cannot be converted.');
  }
  if (details.isAgeRestricted) {
    throw new Error('Video is age-restricted and requires sign-in.');
  }

  let chosenFormat: VideoFormat;
  try {
    chosenFormat = chooseFormat(info.formats, {
      quality: Quality.Highest,
      filter: [
        { hasVideo: true, hasAudio: true, container: 'mp4' },
        { hasVideo: true, container: 'mp4' },
        { hasVideo: true },
      ],
    });
  } catch {
    throw new Error('No playable video format available for this YouTube link.');
  }

  const contentLength = Number(chosenFormat.contentLength ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_YOUTUBE_VIDEO_BYTES) {
    throw new Error('Video stream exceeds 80 MB limit (oversize).');
  }

  const rawContainer = (chosenFormat.container ?? '').toLowerCase();
  const safeExt =
    rawContainer === 'webm'
      ? '.webm'
      : rawContainer === 'mov'
      ? '.mov'
      : '.mp4';

  const title = (details.title || `YouTube ${videoId}`).trim();
  const author = (details.author?.name || '').trim();
  const durationSec = Math.max(0, Math.round(Number(details.lengthSeconds) || 0));
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const filename = `${sanitizeAudioSlug(title, 'youtube-vfx')}-${videoId}-${stamp}${safeExt}`;
  const targetPath = path.resolve(uploadsVideoDir, filename);

  if (!isPathConfinedToVideoDir(targetPath)) {
    throw new Error('Invalid target video path.');
  }

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), YOUTUBE_CONVERT_TIMEOUT_MS);

  let downloadedBytes = 0;
  const sizeGuard = new Transform({
    transform(chunk, _encoding, callback) {
      downloadedBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
      if (downloadedBytes > MAX_YOUTUBE_VIDEO_BYTES) {
        callback(new Error('Video stream exceeds 80 MB limit (oversize).'));
        return;
      }
      callback(null, chunk);
    },
  });

  try {
    const sourceStream = ytdlClient.download(info, {
      format: chosenFormat,
      signal: abortController.signal,
      highWaterMark: 1 << 20,
    });
    const destStream = fs.createWriteStream(targetPath, { flags: 'wx' });

    await pipeline(sourceStream, sizeGuard, destStream, { signal: abortController.signal });

    const stat = fs.statSync(targetPath);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error('Downloaded video stream was empty.');
    }

    return {
      filename,
      url: `/uploads/video/${encodeURIComponent(filename)}`,
      title,
      author,
      durationSec,
      engine: 'ytdl-core',
    };
  } catch (err) {
    try {
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    } catch {
      // ignore cleanup errors
    }
    throw err;
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function extractYouTubeVideoAsset(
  canonicalUrl: string,
  videoId: string,
): Promise<ExtractedYouTubeAudio> {
  const cached = findCachedYouTubeVideo(videoId);
  if (cached) {
    return cached;
  }

  let primaryError: unknown = null;

  // 1) Pure Node.js youtubei.js InnerTube extractor (zero external binaries)
  try {
    return await convertVideoWithYoutubei({
      videoId,
      targetDir: uploadsVideoDir,
      maxBytes: MAX_YOUTUBE_VIDEO_BYTES,
      timeoutMs: YOUTUBE_CONVERT_TIMEOUT_MS,
      slugify: sanitizeAudioSlug,
    });
  } catch (err) {
    primaryError = err;
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (msg.includes('live stream') || msg.includes('oversize')) {
      throw err;
    }
  }

  // 2) Pure Node.js @distube/ytdl-core fallback
  try {
    return await convertVideoWithYtdlCore(canonicalUrl, videoId);
  } catch (fallbackErr) {
    primaryError = primaryError ?? fallbackErr;
  }

  // 3) Optional host yt-dlp fallback if present
  const ytDlpAttempt = await tryConvertVideoWithYtDlp(canonicalUrl, videoId);
  if (ytDlpAttempt.result) {
    return ytDlpAttempt.result;
  }

  throw primaryError ?? ytDlpAttempt.error ?? new Error('YouTube video extraction failed.');
}

app.post('/api/video/from-youtube', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const videoId = extractYouTubeVideoId(rawUrl);
  const canonicalUrl = buildCanonicalYouTubeUrl(rawUrl);

  if (!videoId || !canonicalUrl) {
    res.status(400).json({
      ok: false,
      error: 'Invalid YouTube URL. Please paste a valid youtube.com or youtu.be video link.',
    });
    return;
  }

  try {
    const result = await extractYouTubeVideoAsset(canonicalUrl, videoId);
    res.json({ ok: true, ...result });
  } catch (err) {
    const classified = classifyYouTubeConversionError(err, 'video');
    res.status(classified.status).json({
      ok: false,
      error: classified.message,
    });
  }
});

let didAttemptDefaultOnFireFetch = false;
async function ensureDefaultOnFireVideoCached(isCloudRuntime: boolean): Promise<void> {
  if (didAttemptDefaultOnFireFetch) return;
  didAttemptDefaultOnFireFetch = true;

  const existingUrl = (authoritativeState.branding?.onFireVideoUrl ?? '').trim();
  if (existingUrl && !existingUrl.startsWith('blob:')) return;

  // 1) Prefer built-in root /firevfx.mp4 asset when present (instant local asset, zero network/CPU)
  if (resolveExternalRootMedia(DEFAULT_ON_FIRE_VIDEO_FILENAME)) {
    const upgradedChroma = normalizeChromaKeyConfig(
      resolveOnFireChromaKeyWithBuiltinUpgrade(
        authoritativeState.branding?.onFireChromaKey,
        DEFAULT_ON_FIRE_VIDEO_URL,
      ),
      true,
    );
    authoritativeState = db.syncState({
      ...authoritativeState,
      branding: {
        ...authoritativeState.branding,
        onFireVideoUrl: DEFAULT_ON_FIRE_VIDEO_URL,
        onFireVideoFileName: DEFAULT_ON_FIRE_VIDEO_FILENAME,
        onFireChromaKey: upgradedChroma,
      },
    });
    hasServerAuthoritativeState = true;
    writePersistedEnvelope();
    io.emit('stagex:sync', authoritativeState);
    console.log(
      `[StageX VFX] Built-in ON FIRE chroma-key video active -> ${DEFAULT_ON_FIRE_VIDEO_URL} (key ${upgradedChroma.keyColor})`,
    );
    return;
  }

  const targetYoutube =
    (authoritativeState.branding?.onFireYoutubeUrl ?? '').trim() ||
    DEFAULT_BRANDING.onFireYoutubeUrl ||
    '';
  const videoId = extractYouTubeVideoId(targetYoutube);
  const canonicalUrl = buildCanonicalYouTubeUrl(targetYoutube);
  if (!videoId || !canonicalUrl) return;

  try {
    // 2) Fast local cache lookup (zero network/CPU/memory overhead)
    let asset = findCachedYouTubeVideo(videoId);

    // 3) Only auto-download via local yt-dlp outside cloud containers; never invoke pure-JS
    // ytdl-core automatically on startup because AST-parsing YouTube base.js spikes RAM/CPU during rollout.
    if (!asset && !isCloudRuntime) {
      const ytDlpAttempt = await tryConvertVideoWithYtDlp(canonicalUrl, videoId);
      if (ytDlpAttempt.result) {
        asset = ytDlpAttempt.result;
      }
    }

    if (!asset) return;

    authoritativeState = db.syncState({
      ...authoritativeState,
      branding: {
        ...authoritativeState.branding,
        onFireYoutubeUrl: canonicalUrl,
        onFireVideoUrl: asset.url,
        onFireVideoFileName: asset.filename,
        onFireChromaKey: normalizeChromaKeyConfig(
          authoritativeState.branding?.onFireChromaKey ?? DEFAULT_ON_FIRE_CHROMA_KEY_CONFIG,
          true,
        ),
      },
    });
    hasServerAuthoritativeState = true;
    writePersistedEnvelope();
    io.emit('stagex:sync', authoritativeState);
    console.log(`[StageX VFX] ON FIRE chroma-key video ready -> ${asset.url}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[StageX VFX] Could not pre-fetch default ON FIRE video (${videoId}): ${msg}`);
  }
}

app.post('/api/remove-bg', (req: Request, res: Response) => {
  removeBgMemoryUpload.fields([
    { name: 'image_file', maxCount: 1 },
    { name: 'file', maxCount: 1 },
  ])(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Invalid avatar upload';
      res.status(400).json({ ok: false, error: msg });
      return;
    }

    const { key: removeBgApiKey } = resolveServerRemoveBgKeyInfo(req.header('X-Remove-Bg-Key'));
    const clearBackdropInfo = resolveServerClearBackdropInfo(req.header('X-Clearbackdrop-Key'));
    const clearBackdropKey = clearBackdropInfo.key;

    if (!removeBgApiKey && !clearBackdropKey) {
      res.status(400).json({
        ok: false,
        error:
          'Missing background removal API key. Set CLEARBACKDROP_API_KEY or VITE_REMOVE_BG_API_KEY in .env, or configure it in History & System -> GSI & Connections.',
      });
      return;
    }

    const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
    const uploaded = filesMap?.image_file?.[0] ?? filesMap?.file?.[0] ?? req.file;
    if (!uploaded || !uploaded.buffer || uploaded.buffer.length === 0) {
      res.status(400).json({ ok: false, error: 'Image file field "image_file" is required.' });
      return;
    }

    const sniff = validateAndSniffImageBuffer(
      new Uint8Array(uploaded.buffer),
      uploaded.mimetype || null,
    );
    if (!sniff.valid) {
      res.status(400).json({ ok: false, error: sniff.reason });
      return;
    }
    if (sniff.mimeType === 'image/svg+xml') {
      res.status(400).json({
        ok: false,
        error: 'SVG images already preserve vector transparency and do not need background removal.',
      });
      return;
    }

    const requestedSize =
      typeof req.body?.size === 'string' && req.body.size.trim().length > 0
        ? req.body.size.trim()
        : 'auto';

    const buildUploadForm = () => {
      const formData = new FormData();
      const fileBlob = new Blob([new Uint8Array(uploaded.buffer)], {
        type: sniff.mimeType || 'image/png',
      });
      formData.append('image_file', fileBlob, uploaded.originalname || 'avatar.png');
      formData.append('size', requestedSize);
      return formData;
    };

    const parseUpstreamError = async (upstream: globalThis.Response, providerName: string) => {
      const errText = await upstream.text().catch(() => '');
      let parsedErr = '';
      try {
        const parsed = JSON.parse(errText) as {
          error?: string;
          message?: string;
          errors?: Array<{ title?: string; detail?: string }>;
        };
        parsedErr =
          parsed.errors?.[0]?.detail ||
          parsed.errors?.[0]?.title ||
          parsed.error ||
          parsed.message ||
          '';
      } catch {
        parsedErr = errText.trim();
      }
      const fallbackMsg =
        upstream.status === 401 || upstream.status === 403
          ? `Invalid or unauthorized ${providerName} API key.`
          : upstream.status === 402 || upstream.status === 429
          ? `${providerName} credit quota or rate limit exceeded.`
          : `${providerName} returned status ${upstream.status}.`;
      return (parsedErr || fallbackMsg).slice(0, 300);
    };

    const forwardUpstreamSuccess = async (upstream: globalThis.Response) => {
      const upstreamContentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (upstreamContentType.includes('application/json') || upstreamContentType.includes('text/')) {
        const jsonPayload = await upstream.json().catch(() => ({}));
        res.json(jsonPayload);
        return;
      }
      const outBytes = Buffer.from(await upstream.arrayBuffer());
      const outMime = upstreamContentType.startsWith('image/')
        ? upstreamContentType.split(';')[0]
        : 'image/png';
      res.setHeader('Content-Type', outMime);
      res.send(outBytes);
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      let lastErrorStatus = 502;
      let lastErrorMessage = 'Background removal request failed or timed out.';

      // 1. Prefer ClearBackdrop when configured (server-side only secret)
      if (clearBackdropKey) {
        const cbEndpointCheck = validateClearBackdropEndpoint(clearBackdropInfo.endpoint);
        if (cbEndpointCheck.valid) {
          try {
            let cbRes = await fetch(cbEndpointCheck.url, {
              method: 'POST',
              headers: {
                'X-Api-Key': clearBackdropKey,
              },
              body: buildUploadForm(),
              signal: controller.signal,
            });
            if (cbRes.status === 401) {
              cbRes = await fetch(cbEndpointCheck.url, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${clearBackdropKey}`,
                },
                body: buildUploadForm(),
                signal: controller.signal,
              });
            }
            if (cbRes.ok) {
              await forwardUpstreamSuccess(cbRes);
              return;
            }
            lastErrorStatus = cbRes.status;
            lastErrorMessage = await parseUpstreamError(cbRes, 'ClearBackdrop');
          } catch {
            lastErrorStatus = 502;
            lastErrorMessage = 'Background removal request to ClearBackdrop failed or timed out.';
          }
        } else {
          lastErrorStatus = 400;
          lastErrorMessage = cbEndpointCheck.reason || 'Invalid ClearBackdrop endpoint URL.';
        }

        if (!removeBgApiKey) {
          res.status(lastErrorStatus).json({ ok: false, error: lastErrorMessage });
          return;
        }
      }

      // 2. Use remove.bg (primary when ClearBackdrop is unset, or fallback if configured)
      const upstream = await fetch('https://api.remove.bg/v1.0/removebg', {
        method: 'POST',
        headers: {
          'X-Api-Key': removeBgApiKey,
        },
        body: buildUploadForm(),
        signal: controller.signal,
      });

      if (!upstream.ok) {
        const msg = await parseUpstreamError(upstream, 'remove.bg');
        res.status(upstream.status).json({ ok: false, error: msg });
        return;
      }

      await forwardUpstreamSuccess(upstream);
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Background removal request failed or timed out.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });
});

function generateLocalTournamentFallback(
  messages: Array<{ role: 'user' | 'model'; content: string }>,
  teams: Array<{ id: string; name: string; shortName: string; country: string }>,
) {
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content.toLowerCase() || '';
  const isSwiss = lastUserMsg.includes('swiss');
  const isSingleElim = lastUserMsg.includes('single') || lastUserMsg.includes('elimination') || lastUserMsg.includes('bracket');
  const formatType = isSwiss ? 'SWISS' : isSingleElim ? 'SINGLE_ELIM' : 'GROUP_PLAYOFFS';

  const workingTeams = Array.isArray(teams) ? teams : [];
  if (workingTeams.length < 2) {
    const emptyBlueprint = {
      formatName: isSwiss ? 'Valve Major Swiss System' : isSingleElim ? 'Single Elimination Bracket' : 'GSL Group Stage + Playoffs',
      formatSummary: 'Add at least 2 teams in the Teams directory to generate group pairings and opening fixtures.',
      tournamentFormatType: formatType,
      groups: [],
      fixtures: [],
    };
    return {
      text: `Please add at least 2 teams in the Teams tab first so the Format Architect can pair your real teams:\n\n\`\`\`json\n${JSON.stringify(emptyBlueprint, null, 2)}\n\`\`\``,
      blueprint: emptyBlueprint,
    };
  }

  const teamIds = workingTeams.map((t) => t.id);
  const half = Math.ceil(teamIds.length / 2);
  const groupATeams = teamIds.slice(0, half);
  const groupBTeams = teamIds.slice(half);

  const groups = [
    { id: 'grp-local-a', name: 'Group A', teamIds: groupATeams, advanceCount: Math.max(1, Math.floor(groupATeams.length / 2)) },
    ...(groupBTeams.length > 0 ? [{ id: 'grp-local-b', name: 'Group B', teamIds: groupBTeams, advanceCount: Math.max(1, Math.floor(groupBTeams.length / 2)) }] : []),
  ];

  const fixtures: any[] = [];
  let fixIdx = 1;
  for (let i = 0; i < groupATeams.length - 1; i += 2) {
    fixtures.push({
      id: `fix-local-${fixIdx++}`,
      teamAId: groupATeams[i],
      teamBId: groupATeams[i + 1] || groupATeams[0],
      scheduledAt: new Date(Date.now() + fixIdx * 3600000).toISOString(),
      seriesFormat: 'BO3',
      stageSubtitle: 'Opening Match',
      stageGroup: 'Group A',
      broadcastHeadline: `OPENING MATCH: GROUP A`,
      status: 'SCHEDULED',
    });
  }

  const blueprint = {
    formatName: isSwiss ? 'Valve Major Swiss System' : isSingleElim ? 'Single Elimination Bracket' : 'GSL Group Stage + Playoffs',
    formatSummary: 'Generated successfully via built-in local tournament format parser.',
    tournamentFormatType: formatType,
    groups,
    fixtures,
  };

  const text = `Here is your tournament format structure generated from your registered teams:\n\n\`\`\`json\n${JSON.stringify(blueprint, null, 2)}\n\`\`\``;
  return { text, blueprint };
}

app.post('/api/ai/format-architect', async (req: Request, res: Response) => {
  try {
    const { messages, teams } = req.body as {
      messages: Array<{ role: 'user' | 'model'; content: string }>;
      teams: Array<{ id: string; name: string; shortName: string; country: string }>;
    };

    const headerApiKey = typeof req.headers['x-gemini-api-key'] === 'string' ? req.headers['x-gemini-api-key'].trim() : '';
    const activeApiKey = process.env.GEMINI_API_KEY || process.env.API_KEY || headerApiKey;

    if (!activeApiKey) {
      const fallback = generateLocalTournamentFallback(messages, teams);
      res.json(fallback);
      return;
    }

    try {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({
        apiKey: activeApiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const systemInstruction = `You are an expert CS2 esports tournament administrator and format architect. You design professional Counter-Strike tournament structures (Valve Major Swiss System, GSL Groups, Round Robin, Single/Double Elimination brackets, BO1/BO2/BO3/BO5 series).
The user will discuss and request custom tournament formats.
You have access to the currently registered teams list: ${JSON.stringify(teams)}.
When proposing or refining a tournament format, you MUST include a structured JSON block enclosed in \`\`\`json ... \`\`\` at the end of your response conforming to this exact TypeScript interface:
{
  "formatName": string,
  "formatSummary": string,
  "tournamentFormatType": "GROUP_PLAYOFFS" | "SWISS" | "SINGLE_ELIM" | "DOUBLE_ELIM",
  "groups": Array<{
    "id": string,
    "name": string,
    "teamIds": string[],
    "advanceCount": number
  }>,
  "fixtures": Array<{
    "id": string,
    "teamAId": string,
    "teamBId": string,
    "scheduledAt": string,
    "seriesFormat": "BO1" | "BO2" | "BO3" | "BO5",
    "stageSubtitle": string,
    "stageGroup": string,
    "broadcastHeadline": string,
    "status": "SCHEDULED"
  }>
}
Make sure teamIds in groups and teamAId/teamBId in fixtures match the exact team IDs provided in the registered teams list. If teams need to be assigned, map them realistically. Be conversational, helpful, and professional.`;

      const contents = messages.map(m => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.content }]
      }));

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
        },
      });

      res.json({ text: response.text ?? '' });
    } catch {
      const fallback = generateLocalTournamentFallback(messages, teams);
      res.json(fallback);
    }
  } catch (err) {
    const fallback = generateLocalTournamentFallback(
      [{ role: 'user', content: 'Generate default tournament' }],
      [],
    );
    res.json(fallback);
  }
});

function normalizeDualGameGsiPayload(
  payload: RawCs2GsiPayload,
  prevGameSource: GsiGameSource,
): RawCs2GsiPayload {
  const gameSource = detectGsiGameVersion(payload, prevGameSource);
  const phaseCountdown = (payload.phase_countdowns?.phase ?? '').trim().toLowerCase();
  const explicitBomb = (payload.bomb?.state ?? payload.round?.bomb ?? '').trim().toLowerCase();
  const resolvedBombState =
    explicitBomb === 'planted' && phaseCountdown === 'defuse'
      ? 'defusing'
      : explicitBomb ||
        (phaseCountdown === 'defuse'
          ? 'defusing'
          : phaseCountdown === 'bomb'
          ? 'planted'
          : undefined);

  let normalizedAllPlayers = payload.allplayers;
  let isZeroIndexedSlots = false;
  if (payload.allplayers) {
    const rawAllEntries = Object.entries(payload.allplayers);
    const playingEntries = rawAllEntries.filter(
      ([, p]) => p && (p.team === 'CT' || p.team === 'T'),
    );
    // Exclude GOTV observers/coaches/unassigned spectators when real CT/T players exist
    const rawEntries = playingEntries.length > 0 ? playingEntries : rawAllEntries;
    isZeroIndexedSlots = detectZeroIndexedObserverSlots(
      rawEntries.map(([, p]) => ({ teamSide: p.team, rawSlot: p.observer_slot })),
      gameSource,
    );
    let ctSlot = 1;
    let tSlot = 6;
    normalizedAllPlayers = Object.fromEntries(
      rawEntries.map(([steamId64, p], idx) => {
        const fallbackSlot =
          p.team === 'CT' ? ctSlot++ : p.team === 'T' ? tSlot++ : idx + 1;
        return [
          steamId64,
          {
            ...p,
            observer_slot: resolveCanonicalObserverSlot(
              p.observer_slot,
              isZeroIndexedSlots,
              fallbackSlot,
            ),
            state: p.state
              ? {
                  ...p.state,
                  armor: parseGsiNumber(p.state.armor, 0),
                  helmet: parseGsiBoolean(p.state.helmet, false),
                  defusekit: parseGsiBoolean(p.state.defusekit, false),
                }
              : p.state,
          },
        ];
      }),
    );
  }

  const normalizedObservedPlayer =
    payload.player &&
    isZeroIndexedSlots &&
    payload.player.observer_slot !== undefined &&
    payload.player.observer_slot !== -1
      ? {
          ...payload.player,
          observer_slot: resolveCanonicalObserverSlot(payload.player.observer_slot, true, 1),
        }
      : payload.player;

  const normalizedMap = payload.map
    ? (() => {
        const rawMapPhase = (payload.map.phase ?? '').trim().toLowerCase();
        if (rawMapPhase === 'warmup') return payload.map;
        const hasRawRound = payload.map.round !== undefined && payload.map.round !== null;
        const hasScores =
          payload.map.team_ct?.score !== undefined || payload.map.team_t?.score !== undefined;
        if (!hasRawRound && !hasScores) return payload.map;
        const ctScore = parseGsiNumber(payload.map.team_ct?.score, 0);
        const tScore = parseGsiNumber(payload.map.team_t?.score, 0);
        const canonicalRound = resolveCanonicalCompletedRounds(
          parseGsiNumber(payload.map.round, 0),
          ctScore,
          tScore,
        );
        if (hasRawRound && canonicalRound === payload.map.round) {
          return payload.map;
        }
        if (!hasRawRound && canonicalRound === 0) {
          return payload.map;
        }
        return {
          ...payload.map,
          round: canonicalRound,
        };
      })()
    : payload.map;

  return {
    ...payload,
    gameSource,
    ...(normalizedMap ? { map: normalizedMap } : {}),
    ...(normalizedObservedPlayer ? { player: normalizedObservedPlayer } : {}),
    ...(resolvedBombState
      ? {
          bomb: {
            ...(payload.bomb ?? {}),
            state: resolvedBombState,
          },
        }
      : {}),
    ...(normalizedAllPlayers ? { allplayers: normalizedAllPlayers } : {}),
  };
}

let lastGsiPayload: RawCs2GsiPayload | null = null;
let gsiHeartbeatCount = 0;
let lastGsiHeartbeatLogMs = 0;
let lastLoggedGsiMap = '';
let lastLoggedGsiPhase = '';
let gsiRoundRegressionGuard: RoundRegressionGuardState = createRoundRegressionGuardState();

// Server-side GSI WebSocket broadcast coalescing:
// Even if a user's CS2 gamestate_integration cfg has buffer=0/throttle=0 (64-128Hz POSTs),
// flush priority transitions (kills, damage, focus switch, bomb, phase/round/score) at 0ms
// and coalesce routine movement-only ticks to ~30Hz (33ms) so transparent Electron overlays never buffer.
const SERVER_GSI_BROADCAST_MIN_INTERVAL_MS = 33;
interface PendingGsiBroadcastPacket {
  payload: RawCs2GsiPayload;
  receivedAtMs: number;
  debugEntry: GsiDebugLogEntry;
  heartbeatCount: number;
  hostTimescale: number;
  playerStatsPatch: ReturnType<typeof getTrackerComputedStats>;
  winStreaks: {
    teamAWinStreak: number;
    teamBWinStreak: number;
    roundWinnersByNumber: Record<number, 'TeamA' | 'TeamB'>;
  };
}
let lastGsiBroadcastAtMs = 0;
let lastGsiPrioritySig = '';
let pendingGsiBroadcast: PendingGsiBroadcastPacket | null = null;
let pendingGsiBroadcastTimer: ReturnType<typeof setTimeout> | null = null;

function buildServerGsiPrioritySig(
  payload: RawCs2GsiPayload,
  winStreaks: { teamAWinStreak: number; teamBWinStreak: number },
  hostTimescale: number,
): string {
  let aliveCount = 0;
  let hpSum = 0;
  let killSum = 0;
  let grenadeCount = 0;
  if (payload.allplayers) {
    for (const p of Object.values(payload.allplayers)) {
      const hp = parseGsiNumber(p?.state?.health, 0);
      if (hp > 0) {
        aliveCount += 1;
        hpSum += Math.round(hp);
      }
      killSum += Math.round(parseGsiNumber(p?.match_stats?.kills, 0));
    }
  }
  const rawGrenades = payload.grenades ?? payload.allgrenades;
  if (rawGrenades) {
    grenadeCount = Object.keys(rawGrenades).length;
  }
  return `${payload.map?.name ?? ''}|${payload.map?.phase ?? ''}|${payload.map?.round ?? ''}|${
    payload.map?.team_ct?.score ?? ''
  }:${payload.map?.team_t?.score ?? ''}|${payload.round?.phase ?? ''}|${
    payload.round?.win_team ?? ''
  }|${payload.bomb?.state ?? payload.round?.bomb ?? ''}|${
    payload.phase_countdowns?.phase ?? ''
  }|${payload.player?.steamid ?? ''}:${payload.player?.observer_slot ?? ''}|${aliveCount}:${hpSum}:${killSum}:${grenadeCount}|${
    winStreaks.teamAWinStreak
  }:${winStreaks.teamBWinStreak}|${hostTimescale.toFixed(2)}`;
}

function flushPendingGsiBroadcast(): void {
  if (pendingGsiBroadcastTimer) {
    clearTimeout(pendingGsiBroadcastTimer);
    pendingGsiBroadcastTimer = null;
  }
  if (!pendingGsiBroadcast) return;
  const pkt = pendingGsiBroadcast;
  pendingGsiBroadcast = null;
  lastGsiBroadcastAtMs = Date.now();
  io.to('legacy-gsi').emit('gsi', pkt.payload);
  io.emit('gsi:payload', pkt);
}

function enqueueGsiSocketBroadcast(pkt: PendingGsiBroadcastPacket, forceImmediate = false): void {
  const prioritySig = buildServerGsiPrioritySig(pkt.payload, pkt.winStreaks, pkt.hostTimescale);
  const isPriorityChange = prioritySig !== lastGsiPrioritySig;
  lastGsiPrioritySig = prioritySig;
  pendingGsiBroadcast = pkt;

  const now = Date.now();
  const elapsedMs = now - lastGsiBroadcastAtMs;
  if (forceImmediate || isPriorityChange || elapsedMs >= SERVER_GSI_BROADCAST_MIN_INTERVAL_MS) {
    flushPendingGsiBroadcast();
    return;
  }
  if (!pendingGsiBroadcastTimer) {
    const waitMs = Math.max(4, SERVER_GSI_BROADCAST_MIN_INTERVAL_MS - elapsedMs);
    pendingGsiBroadcastTimer = setTimeout(flushPendingGsiBroadcast, waitMs);
  }
}

function processIncomingGsi(req: Request, res: Response, listenPort: number) {
  req.socket?.setNoDelay?.(true);
  res.socket?.setNoDelay?.(true);

  let body: unknown = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      res.status(400).json({ error: 'Invalid JSON GSI payload' });
      return;
    }
  }

  if (!isValidGsiPayload(body)) {
    res.status(400).json({ error: 'Unrecognized GSI payload structure' });
    return;
  }

  const rawPayload = body;

  if (EXPECTED_AUTH_TOKEN && rawPayload.auth?.token !== EXPECTED_AUTH_TOKEN) {
    res.status(401).json({ error: 'Invalid GSI auth token' });
    return;
  }

  const normalizedPayload = normalizeDualGameGsiPayload(rawPayload, cache.lastGameSource);
  const nowMs = Date.now();

  // Guard against out-of-order/interleaved CS2 GSI packets during warmup -> live & round transitions
  if (normalizedPayload.map) {
    const rawProviderTs = normalizedPayload.provider?.timestamp;
    const providerTimestamp =
      typeof rawProviderTs === 'number' && Number.isFinite(rawProviderTs)
        ? rawProviderTs
        : undefined;
    const regressionCheck = evaluateGsiRoundProgression(
      gsiRoundRegressionGuard,
      {
        mapName: normalizedPayload.map.name ?? '',
        mapPhase: normalizedPayload.map.phase,
        round: parseGsiNumber(normalizedPayload.map.round, 0),
        roundPhase: normalizedPayload.round?.phase ?? '',
        ctScore: parseGsiNumber(normalizedPayload.map.team_ct?.score, 0),
        tScore: parseGsiNumber(normalizedPayload.map.team_t?.score, 0),
        providerTimestamp,
        phaseCountdownType: normalizedPayload.phase_countdowns?.phase,
      },
      nowMs,
    );
    gsiRoundRegressionGuard = regressionCheck.nextState;
    if (!regressionCheck.accepted) {
      res.status(200).end('OK');
      return;
    }
  }

  const resolvedSource = normalizedPayload.gameSource ?? cache.lastGameSource;
  const debugEntry = buildGsiDebugEntry(rawPayload, resolvedSource, nowMs, listenPort);

  gsiHeartbeatCount += 1;
  const shouldLogHeartbeat =
    gsiHeartbeatCount === 1 ||
    nowMs - lastGsiHeartbeatLogMs >= 10000 ||
    (debugEntry.mapName && debugEntry.mapName !== lastLoggedGsiMap) ||
    (debugEntry.roundPhase && debugEntry.roundPhase !== lastLoggedGsiPhase);
  if (shouldLogHeartbeat) {
    lastGsiHeartbeatLogMs = nowMs;
    lastLoggedGsiMap = debugEntry.mapName || '';
    lastLoggedGsiPhase = debugEntry.roundPhase || '';
    console.log(
      `[StageX GSI] Heartbeat #${gsiHeartbeatCount} (${resolvedSource}) map=${
        debugEntry.mapName || 'menu'
      } phase=${debugEntry.roundPhase || 'idle'} players=${debugEntry.playerCount}`,
    );
  }

  cache.lastGameSource = resolvedSource;
  cache.lastPayload = normalizedPayload;
  lastGsiPayload = normalizedPayload;
  cache.lastUpdatedMs = nowMs;
  cache.debugLogs = [debugEntry, ...cache.debugLogs].slice(0, 25);
  syncGameSourceToBroadcastAndRuleset(resolvedSource, 'GSI');
  updateFreezetimeClockAnchor(
    normalizedPayload.round?.phase ?? null,
    normalizedPayload.phase_countdowns?.phase ?? null,
    normalizedPayload.phase_countdowns?.phase_ends_in !== undefined
      ? parseGsiNumber(normalizedPayload.phase_countdowns.phase_ends_in, NaN)
      : null,
    nowMs,
  );

  let shouldPersistState = false;
  let didStreakChange = false;

  gsiStatsTracker = advanceGsiStatsTracker(gsiStatsTracker, normalizedPayload);
  const playerStatsPatch = getTrackerComputedStats(gsiStatsTracker);
  const mergedPlayers = mergeGsiStatsIntoPlayers(authoritativeState.players, playerStatsPatch);
  if (mergedPlayers !== authoritativeState.players) {
    authoritativeState = {
      ...authoritativeState,
      players: mergedPlayers,
    };
    shouldPersistState = true;
  }

  const prevRoundPhaseForHistory = activeRoundTracker.lastRoundPhase;
  const prevMatchHistoryRef = authoritativeMatchHistory;
  const historyStep = advanceMatchHistoryFromGsi(
    authoritativeMatchHistory,
    activeRoundTracker,
    normalizedPayload,
    {
      teams: authoritativeState.teams,
      players: authoritativeState.players,
      matchConfig: authoritativeState.matchConfig,
      activeFixtureId: authoritativeState.activeFixtureId ?? null,
      fixtures: authoritativeState.fixtures,
      halftimeFormat: authoritativeState.audioConfig?.halftimeFormat ?? 'CS2_MR12',
      nowMs,
    },
  );
  authoritativeMatchHistory = historyStep.db;
  activeRoundTracker = historyStep.tracker;
  const didMatchHistoryChange = authoritativeMatchHistory !== prevMatchHistoryRef;

  const gsiCtScore = parseGsiNumber(normalizedPayload.map?.team_ct?.score, 0);
  const gsiTScore = parseGsiNumber(normalizedPayload.map?.team_t?.score, 0);
  const gsiMapRound = Math.max(0, Math.round(parseGsiNumber(normalizedPayload.map?.round, 0)));
  const gsiMapPhase = normalizedPayload.map?.phase ?? '';
  const gsiRoundPhaseRaw = normalizedPayload.round?.phase;
  const gsiRoundPhase =
    gsiRoundPhaseRaw === 'freezetime' || gsiRoundPhaseRaw === 'live' || gsiRoundPhaseRaw === 'over'
      ? gsiRoundPhaseRaw
      : undefined;
  const gsiWinTeamRaw = normalizedPayload.round?.win_team;
  const gsiWinTeam: TeamSide | null =
    gsiWinTeamRaw === 'CT' || gsiWinTeamRaw === 'T' ? gsiWinTeamRaw : null;
  let currentTeamASide: TeamSide =
    authoritativeState.matchConfig?.teamASide === 'T' ? 'T' : 'CT';

  // Accumulate & preserve authoritative map.round_wins across partial GSI packets and late-joining OBS clients,
  // while pruning future/stale round keys on backward and forward demo seeks.
  const incomingMapName = normalizedPayload.map?.name?.trim() || '';
  const hasIncomingRoundWins = Boolean(
    normalizedPayload.map?.round_wins &&
      typeof normalizedPayload.map.round_wins === 'object' &&
      Object.keys(normalizedPayload.map.round_wins).length > 0,
  );
  const gsiTotalScore = gsiCtScore + gsiTScore;
  const isSameMapInBridge =
    !incomingMapName || !cache.lastMapName || incomingMapName === cache.lastMapName;
  const isBridgeBackwardSeek =
    isSameMapInBridge &&
    ((gsiMapRound > 0 && cache.lastMapRound > 0 && gsiMapRound < cache.lastMapRound) ||
      gsiTotalScore < cache.lastTotalScore);
  const isBridgeForwardSeek =
    isSameMapInBridge &&
    ((cache.lastMapRound > 0 && gsiMapRound - cache.lastMapRound > 1) ||
      gsiTotalScore - cache.lastTotalScore > 1);

  if (
    (incomingMapName && cache.lastMapName && incomingMapName !== cache.lastMapName) ||
    (gsiCtScore === 0 && gsiTScore === 0 && !hasIncomingRoundWins) ||
    (isBridgeForwardSeek && !hasIncomingRoundWins)
  ) {
    cache.accumulatedRoundWins = {};
  } else if (isBridgeBackwardSeek && !hasIncomingRoundWins) {
    const pruned: Record<string, string> = {};
    for (const [k, v] of Object.entries(cache.accumulatedRoundWins)) {
      const rNum = Number.parseInt(k, 10);
      if (Number.isFinite(rNum) && rNum >= 1 && rNum <= gsiTotalScore) {
        pruned[String(rNum)] = v;
      }
    }
    cache.accumulatedRoundWins = pruned;
  }

  if (
    (incomingMapName && cache.lastMapName && incomingMapName !== cache.lastMapName) ||
    isBridgeBackwardSeek ||
    isBridgeForwardSeek
  ) {
    if (killfeedEngine.clearEvents()) {
      emitKillfeedSync(false);
    }
  } else if (prevRoundPhaseForHistory === 'freezetime' && gsiRoundPhase === 'live') {
    if (killfeedEngine.clearEvents()) {
      emitKillfeedSync(false);
    }
  }

  cs2CommandBridge.notifyGsiPacketForStartup({
    skipMirvReapply: mirvBridge.isConnected(),
  });

  const gsiKillfeedRes = killfeedEngine.ingestGsiSnapshot(
    normalizedPayload,
    buildKillfeedPlayerLookupContext(normalizedPayload),
    nowMs,
  );
  if (gsiKillfeedRes.changed) {
    emitKillfeedSync(true);
  }

  if (incomingMapName) {
    cache.lastMapName = incomingMapName;
  }
  cache.lastMapRound = gsiMapRound;
  cache.lastTotalScore = gsiTotalScore;

  if (hasIncomingRoundWins && normalizedPayload.map?.round_wins) {
    const maxAllowedOnSeek = isBridgeBackwardSeek
      ? gsiRoundPhase === 'over'
        ? gsiTotalScore + 1
        : gsiTotalScore
      : Number.POSITIVE_INFINITY;
    cache.accumulatedRoundWins = Object.fromEntries(
      Object.entries(normalizedPayload.map.round_wins).filter(([k, v]) => {
        const rNum = Number.parseInt(k, 10);
        return (
          Number.isFinite(rNum) &&
          rNum >= 1 &&
          rNum <= maxAllowedOnSeek &&
          typeof v === 'string' &&
          v.trim() !== ''
        );
      }),
    );
  } else if (gsiRoundPhase === 'over' && gsiWinTeam) {
    const completedRound = gsiCtScore + gsiTScore;
    if (completedRound >= 1 && !cache.accumulatedRoundWins[String(completedRound)]) {
      cache.accumulatedRoundWins[String(completedRound)] = formatRoundWinOutcomeString(
        gsiWinTeam,
        undefined,
        normalizedPayload.bomb?.state ?? normalizedPayload.round?.bomb ?? null,
      );
    }
  }
  if (Object.keys(cache.accumulatedRoundWins).length > 0) {
    normalizedPayload.map = {
      ...(normalizedPayload.map ?? {}),
      round_wins: { ...cache.accumulatedRoundWins },
    };
    cache.lastPayload = normalizedPayload;
    lastGsiPayload = normalizedPayload;
  }

  // Auto-trigger Swap CT/T Sides at halftime & overtime half switches during live freezetime
  const gsiTeamA = (authoritativeState.teams ?? []).find((t) => t.id === authoritativeState.matchConfig?.teamAId);
  const gsiTeamB = (authoritativeState.teams ?? []).find((t) => t.id === authoritativeState.matchConfig?.teamBId);
  const autoSwapResult = evaluateAutoSideSwap(autoSideSwapTracker, {
    mapName: incomingMapName || cache.lastMapName,
    mapPhase: gsiMapPhase,
    roundPhase: gsiRoundPhase,
    round: gsiMapRound,
    ctScore: gsiCtScore,
    tScore: gsiTScore,
    halftimeFormat: authoritativeState.audioConfig?.halftimeFormat,
    gameSource: normalizedPayload.gameSource,
    currentTeamASide,
    teamAId: authoritativeState.matchConfig?.teamAId,
    teamBId: authoritativeState.matchConfig?.teamBId,
    teamAName: gsiTeamA?.name,
    teamAShortName: gsiTeamA?.shortName,
    teamBName: gsiTeamB?.name,
    teamBShortName: gsiTeamB?.shortName,
    ctTeamName: normalizedPayload.map?.team_ct?.name,
    tTeamName: normalizedPayload.map?.team_t?.name,
    players: authoritativeState.players,
    rawAllPlayers: normalizedPayload.allplayers,
  });
  autoSideSwapTracker = autoSwapResult.tracker;
  if (autoSwapResult.swapped) {
    currentTeamASide = autoSwapResult.nextTeamASide;
    authoritativeState = {
      ...authoritativeState,
      matchConfig: {
        ...authoritativeState.matchConfig,
        teamASide: currentTeamASide,
      },
    };
    hasServerAuthoritativeState = true;
    shouldPersistState = true;
  }

  // Ensure a fresh 0-0 GSI match start clears any stale persisted streaks
  if (!consecutiveWinTracker.hasBaselineScore && gsiCtScore === 0 && gsiTScore === 0) {
    consecutiveWinTracker = createInitialConsecutiveWinTracker({
      teamAConsecutiveWins: 0,
      teamBConsecutiveWins: 0,
      lastTeamASide: currentTeamASide,
      hasBaselineScore: true,
    });
    if (
      (authoritativeState.matchConfig?.teamAWinStreak ?? 0) !== 0 ||
      (authoritativeState.matchConfig?.teamBWinStreak ?? 0) !== 0
    ) {
      authoritativeState = {
        ...authoritativeState,
        matchConfig: {
          ...authoritativeState.matchConfig,
          teamAWinStreak: 0,
          teamBWinStreak: 0,
        },
      };
      shouldPersistState = true;
      didStreakChange = true;
    }
  }

  const streakStep = stepConsecutiveWinTracker(consecutiveWinTracker, {
    ctScore: gsiCtScore,
    tScore: gsiTScore,
    teamASide: currentTeamASide,
    roundPhase: gsiRoundPhase,
    roundWinTeam: gsiWinTeam,
    round: gsiMapRound,
    roundWins: normalizedPayload.map?.round_wins,
    mapName: incomingMapName || cache.lastMapName,
    halftimeFormat: authoritativeState.audioConfig?.halftimeFormat,
  });
  consecutiveWinTracker = streakStep.state;

  if (streakStep.changed) {
    authoritativeState = {
      ...authoritativeState,
      matchConfig: {
        ...authoritativeState.matchConfig,
        teamAWinStreak: consecutiveWinTracker.teamAConsecutiveWins,
        teamBWinStreak: consecutiveWinTracker.teamBConsecutiveWins,
      },
    };
    hasServerAuthoritativeState = true;
    shouldPersistState = true;
    didStreakChange = true;
  }

  // Auto-detect active map against Map Veto (and fallback non-veto map-end tracker):
  // mark active map LIVE, auto-complete prior playable maps, save final map scores,
  // update series score pips, and keep the active fixture's scores/status synced.
  const preAutoMapEndSig = buildMapEndStateSignature(
    authoritativeState.matchConfig,
    authoritativeState.fixtures,
    authoritativeState.activeFixtureId ?? null,
  );
  const liveMapForSeries = incomingMapName || cache.lastMapName;
  const vetoAutoSync = syncVetoStepsWithLiveGsi({
    vetoSteps: authoritativeState.matchConfig?.vetoSteps ?? [],
    liveMapName: liveMapForSeries,
    mapPhase: gsiMapPhase,
    roundPhase: gsiRoundPhase,
    ctScore: gsiCtScore,
    tScore: gsiTScore,
    teamASide: currentTeamASide,
    halftimeFormat: authoritativeState.audioConfig?.halftimeFormat,
    seriesFormat: authoritativeState.matchConfig?.seriesFormat,
    teamASeriesScore: authoritativeState.matchConfig?.teamASeriesScore ?? 0,
    teamBSeriesScore: authoritativeState.matchConfig?.teamBSeriesScore ?? 0,
    currentMapName: authoritativeState.matchConfig?.currentMapName,
    forfeitWinner: authoritativeState.matchConfig?.forfeitWinner,
  });
  const mapEndStep = stepMapEndSeriesTracker(mapEndSeriesTracker, {
    liveMapName: liveMapForSeries,
    mapPhase: gsiMapPhase,
    roundPhase: gsiRoundPhase,
    ctScore: gsiCtScore,
    tScore: gsiTScore,
    teamASide: currentTeamASide,
    halftimeFormat: authoritativeState.audioConfig?.halftimeFormat,
    seriesFormat: authoritativeState.matchConfig?.seriesFormat,
    teamASeriesScore: vetoAutoSync.teamASeriesScore,
    teamBSeriesScore: vetoAutoSync.teamBSeriesScore,
    currentMapName: vetoAutoSync.currentMapName,
    forfeitWinner: authoritativeState.matchConfig?.forfeitWinner,
    matchedVetoStepId: vetoAutoSync.matchedStepId,
  });
  mapEndSeriesTracker = mapEndStep.tracker;

  const resolvedSeriesA = mapEndStep.changed
    ? mapEndStep.teamASeriesScore
    : vetoAutoSync.teamASeriesScore;
  const resolvedSeriesB = mapEndStep.changed
    ? mapEndStep.teamBSeriesScore
    : vetoAutoSync.teamBSeriesScore;
  const resolvedCurrentMapName = mapEndStep.changed
    ? mapEndStep.currentMapName
    : vetoAutoSync.currentMapName;

  const fixtureAutoSync = syncActiveFixtureWithSeriesScores({
    fixtures: authoritativeState.fixtures ?? [],
    activeFixtureId: authoritativeState.activeFixtureId ?? null,
    teamASeriesScore: resolvedSeriesA,
    teamBSeriesScore: resolvedSeriesB,
    seriesFormat: authoritativeState.matchConfig?.seriesFormat ?? 'BO3',
    forfeitWinner: authoritativeState.matchConfig?.forfeitWinner,
  });

  const didAutoSeriesOrVetoChange =
    vetoAutoSync.changed || mapEndStep.changed || fixtureAutoSync.changed;
  if (didAutoSeriesOrVetoChange) {
    lastPreAutoMapEndSignature = preAutoMapEndSig;
    lastServerGsiMapEndMutationAtMs = nowMs;
    const nextStateCandidate: StageXDatabaseSnapshot = {
      ...authoritativeState,
      matchConfig: {
        ...authoritativeState.matchConfig,
        vetoSteps: vetoAutoSync.vetoSteps,
        teamASeriesScore: resolvedSeriesA,
        teamBSeriesScore: resolvedSeriesB,
        currentMapName: resolvedCurrentMapName,
      },
      fixtures: fixtureAutoSync.fixtures,
    };
    authoritativeState = db.syncState(nextStateCandidate);
    authoritativeMatchHistory = syncSeriesAndVetoToMatchHistory(authoritativeMatchHistory, {
      activeFixtureId: authoritativeState.activeFixtureId ?? null,
      matchConfig: authoritativeState.matchConfig,
      teams: authoritativeState.teams,
      fixtures: authoritativeState.fixtures,
      halftimeFormat: authoritativeState.audioConfig?.halftimeFormat ?? 'CS2_MR12',
    });
    serverDbRevision += 1;
    lastServerStateUpdatedAtMs = Date.now();
    hasServerAuthoritativeState = true;
    shouldPersistState = true;
  }

  const names = resolveTimeoutTeamNames();
  const steppedTimeout = stepTimeoutFromGsi(authoritativeTimeoutState, {
    phaseCountdownType: normalizedPayload.phase_countdowns?.phase,
    roundPhase: gsiRoundPhase,
    mapPhase: normalizedPayload.map?.phase,
    roundNumber:
      normalizedPayload.map?.round !== undefined
        ? parseGsiNumber(normalizedPayload.map.round, 0)
        : undefined,
    phaseEndsInSec:
      normalizedPayload.phase_countdowns?.phase_ends_in !== undefined
        ? parseGsiNumber(normalizedPayload.phase_countdowns.phase_ends_in, 30)
        : undefined,
    ctTimeoutsRemaining:
      normalizedPayload.map?.team_ct?.timeouts_remaining !== undefined
        ? parseGsiNumber(normalizedPayload.map.team_ct.timeouts_remaining, 4)
        : undefined,
    tTimeoutsRemaining:
      normalizedPayload.map?.team_t?.timeouts_remaining !== undefined
        ? parseGsiNumber(normalizedPayload.map.team_t.timeouts_remaining, 4)
        : undefined,
    ...names,
    nowMs,
  });
  if (steppedTimeout.changed) {
    authoritativeTimeoutState = steppedTimeout.state;
    io.emit('stagex:timeout_sync', authoritativeTimeoutState);
  }

  const syncPolicy = resolveGsiRoundSyncPolicy({
    autoSideSwapped: autoSwapResult.swapped,
    didAutoSeriesOrVetoChange,
    streakChanged: didStreakChange,
    timeoutChanged: steppedTimeout.changed,
    recordedHistoryRound: historyStep.recordedRound,
    matchHistoryChanged: didMatchHistoryChange,
    mapPhase: normalizedPayload.map?.phase,
  });

  // NON-BLOCKING BROADCAST FIRST: emit live GSI tick over WebSocket before any disk/SQLite I/O.
  // Priority events (kills, damage, focus changes, bomb, phase/round/score/streaks) flush immediately at 0ms;
  // routine movement-only ticks coalesce to ~30Hz so transparent software overlays never buffer.
  enqueueGsiSocketBroadcast(
    {
      payload: normalizedPayload,
      receivedAtMs: nowMs,
      debugEntry,
      heartbeatCount: gsiHeartbeatCount,
      hostTimescale: activeHostTimescale,
      playerStatsPatch,
      winStreaks: {
        teamAWinStreak: authoritativeState.matchConfig?.teamAWinStreak ?? 0,
        teamBWinStreak: authoritativeState.matchConfig?.teamBWinStreak ?? 0,
        roundWinnersByNumber: consecutiveWinTracker.roundWinnersByNumber,
      },
    },
    syncPolicy.forceImmediateGsiBroadcast,
  );
  if (syncPolicy.emitAuthoritativeSync) {
    io.emit('stagex:sync', buildAuthoritativeSyncPayload());
  }
  if (syncPolicy.emitMatchHistory) {
    io.emit('stagex:match_history', authoritativeMatchHistory);
  }

  // Acknowledge CS2 immediately before deferred persistence & side-effect bookkeeping
  res.status(200).end('OK');

  if (didAutoSeriesOrVetoChange) {
    syncActiveProfileFromAuthoritativeState();
    writePersistedEnvelopeAsync();
  }
  if (steppedTimeout.changed) {
    ensureTimeoutCarouselTicker();
  }
  runServerPhaseAudioAutomation(nowMs, true);

  // Deferred 1500ms trailing-debounced persistence so disk/SQLite writes never block live ticks
  if (shouldPersistState) {
    scheduleGsiStatsPersist(false);
  }
  if (didMatchHistoryChange || didAutoSeriesOrVetoChange) {
    scheduleMatchHistoryPersist(false);
  }
}

app.post('/gsi', openCorsMiddleware, (req: Request, res: Response) => {
  processIncomingGsi(req, res, PORT);
});

app.post('/', openCorsMiddleware, (req: Request, res: Response, next: NextFunction) => {
  if (isValidGsiPayload(req.body)) {
    processIncomingGsi(req, res, PORT);
    return;
  }
  next();
});

function extractCommandToken(req: Request): string {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  const headerToken = req.headers['x-stagex-command-token'];
  return typeof headerToken === 'string' ? headerToken.trim() : '';
}

async function handleCs2CommandRequest(req: Request, res: Response): Promise<void> {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    cmd?: unknown;
    source?: unknown;
  };
  const source = typeof body.source === 'string' ? body.source : 'http';
  const liveObserverSteamId = cache.lastPayload?.provider?.steamid ?? null;
  const result = await cs2CommandBridge.executeCommand(
    body.cmd,
    source,
    resolveActiveDetectedGameSource(),
    liveObserverSteamId,
  );
  if (!result.ok) {
    res.status(result.record ? 503 : 400).json(result);
    return;
  }
  if (typeof body.cmd === 'string') {
    inspectConsoleLineForTimescale(body.cmd, 'COMMAND');
  }
  res.json(result);
}

app.post('/command', (req: Request, res: Response) => {
  void handleCs2CommandRequest(req, res);
});

async function handleCommandBatchRequest(req: Request, res: Response): Promise<void> {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    commands?: unknown;
    source?: unknown;
  };
  const source = typeof body.source === 'string' ? body.source : 'http_batch';
  const liveObserverSteamId = cache.lastPayload?.provider?.steamid ?? null;
  const result = await cs2CommandBridge.executeCommandBatch(
    body.commands,
    source,
    resolveActiveDetectedGameSource(),
    liveObserverSteamId,
  );
  if (!result.ok) {
    res.status(result.record ? 503 : 400).json(result);
    return;
  }
  if (Array.isArray(body.commands)) {
    for (const item of body.commands) {
      if (typeof item === 'string') {
        inspectConsoleLineForTimescale(item, 'COMMAND');
      }
    }
  }
  res.json(result);
}

async function handleCommandStatusRequest(_req: Request, res: Response): Promise<void> {
  const status = await cs2CommandBridge.refreshStatus(
    resolveActiveDetectedGameSource(),
    cache.lastPayload?.provider?.steamid ?? null,
  );
  res.json(status);
}

function handleCommandConfigRequest(req: Request, res: Response): void {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    transportMode?: unknown;
    targetGame?: unknown;
    minDispatchIntervalMs?: unknown;
    netconPort?: unknown;
    rconHost?: unknown;
    rconPort?: unknown;
    rconPassword?: unknown;
    clearRconPassword?: unknown;
    rconRelayCommand?: unknown;
    observerSteamId?: unknown;
  };
  let parsedNetconPort: number | undefined;
  if (body.netconPort !== undefined) {
    const num = Number(body.netconPort);
    if (!Number.isInteger(num) || num < 1 || num > 65535) {
      res.status(400).json({
        ok: false,
        error: 'netconPort must be a valid TCP port integer between 1 and 65535.',
      });
      return;
    }
    parsedNetconPort = num;
  }
  let parsedRconPort: number | undefined;
  if (body.rconPort !== undefined) {
    const num = Number(body.rconPort);
    if (!Number.isInteger(num) || num < 1 || num > 65535) {
      res.status(400).json({
        ok: false,
        error: 'rconPort must be a valid TCP port integer between 1 and 65535.',
      });
      return;
    }
    parsedRconPort = num;
  }
  if (body.rconHost !== undefined) {
    const hostStr = typeof body.rconHost === 'string' ? body.rconHost.trim() : '';
    if (!hostStr || hostStr.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(hostStr)) {
      res.status(400).json({
        ok: false,
        error: 'rconHost must be a valid hostname or IP address.',
      });
      return;
    }
  }
  if (body.rconRelayCommand !== undefined) {
    const relayStr = typeof body.rconRelayCommand === 'string' ? body.rconRelayCommand.trim() : '';
    if (!/^[a-zA-Z0-9_]{1,48}$/.test(relayStr)) {
      res.status(400).json({
        ok: false,
        error: 'rconRelayCommand must be 1-48 alphanumeric/underscore characters (e.g. stagex_obs).',
      });
      return;
    }
  }
  if (body.observerSteamId !== undefined) {
    const sidStr = typeof body.observerSteamId === 'string' ? body.observerSteamId.trim() : '';
    if (sidStr !== '' && !/^\d{17}$/.test(sidStr)) {
      res.status(400).json({
        ok: false,
        error: 'observerSteamId must be blank (auto-detect from GSI) or a 17-digit SteamID64.',
      });
      return;
    }
  }
  const updated = cs2CommandBridge.updateConfig(
    {
      transportMode:
        body.transportMode === 'SERVER_RCON' || body.transportMode === 'NETCON'
          ? body.transportMode
          : undefined,
      targetGame:
        body.targetGame === 'AUTO' ||
        body.targetGame === 'CS2' ||
        body.targetGame === 'CSGO_LEGACY' ||
        body.targetGame === 'BOTH'
          ? body.targetGame
          : undefined,
      minDispatchIntervalMs:
        typeof body.minDispatchIntervalMs === 'number' ? body.minDispatchIntervalMs : undefined,
      netconPort: parsedNetconPort,
      rconHost: typeof body.rconHost === 'string' ? body.rconHost.trim() : undefined,
      rconPort: parsedRconPort,
      rconPassword: typeof body.rconPassword === 'string' ? body.rconPassword : undefined,
      clearRconPassword: body.clearRconPassword === true,
      rconRelayCommand:
        typeof body.rconRelayCommand === 'string' ? body.rconRelayCommand.trim() : undefined,
      observerSteamId:
        typeof body.observerSteamId === 'string' ? body.observerSteamId.trim() : undefined,
    },
    resolveActiveDetectedGameSource(),
    cache.lastPayload?.provider?.steamid ?? null,
  );
  if (body.targetGame !== undefined) {
    io.emit('stagex:game_source', buildGameSourceSyncPayload('CONFIG'));
  }
  res.json({ ok: true, ...updated });
}

async function handleNetconTestRequest(req: Request, res: Response): Promise<void> {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const result = await cs2CommandBridge.testNetconConnection(
    resolveActiveDetectedGameSource(),
    cache.lastPayload?.provider?.steamid ?? null,
  );
  res.json(result);
}

async function handleRconTestRequest(req: Request, res: Response): Promise<void> {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const result = await cs2CommandBridge.testRconConnection(
    resolveActiveDetectedGameSource(),
    cache.lastPayload?.provider?.steamid ?? null,
  );
  res.json(result);
}

app.post('/api/command/batch', (req: Request, res: Response) => {
  void handleCommandBatchRequest(req, res);
});

app.get('/api/command/status', (req: Request, res: Response) => {
  void handleCommandStatusRequest(req, res);
});

app.post('/api/command/config', (req: Request, res: Response) => {
  handleCommandConfigRequest(req, res);
});

app.post('/api/command/netcon-test', (req: Request, res: Response) => {
  void handleNetconTestRequest(req, res);
});

app.post('/api/command/rcon-test', (req: Request, res: Response) => {
  void handleRconTestRequest(req, res);
});

// ---------------------------------------------------------------------------
// LAN Discovery (Mobile OB Copilot QR / URL Helper)
// ---------------------------------------------------------------------------
app.get('/api/network/lan-urls', (req: Request, res: Response) => {
  const protocol = req.protocol === 'https' ? 'https' : 'http';
  const endpoints = discoverLanAccessEndpoints(PORT, protocol);
  res.json({
    ok: true,
    port: PORT,
    endpoints,
    primaryCopilotUrl: endpoints[0]?.copilotUrl ?? `${protocol}://127.0.0.1:${PORT}/copilot`,
  });
});

// ---------------------------------------------------------------------------
// OBS WebSocket v5 Instant Replay & Replay Buffer API
// ---------------------------------------------------------------------------
function buildLiveObsReplayContext(override?: Partial<ObsReplayClipContext>): ObsReplayClipContext {
  const payload = cache.lastPayload;
  const mapName = override?.mapName ?? payload?.map?.name ?? undefined;
  const roundNumber =
    typeof override?.roundNumber === 'number'
      ? override.roundNumber
      : typeof payload?.map?.round === 'number'
      ? payload.map.round + 1
      : undefined;
  const focusedPlayerName =
    override?.focusedPlayerName ?? payload?.player?.name ?? undefined;
  const focusedPlayerSlot =
    typeof override?.focusedPlayerSlot === 'number'
      ? override.focusedPlayerSlot
      : typeof payload?.player?.observer_slot === 'number'
      ? payload.player.observer_slot
      : undefined;
  const ctScore = payload?.map?.team_ct?.score;
  const tScore = payload?.map?.team_t?.score;
  const scoreSummary =
    override?.scoreSummary ??
    (typeof ctScore === 'number' && typeof tScore === 'number' ? `${ctScore} - ${tScore}` : undefined);

  return {
    mapName,
    roundNumber,
    focusedPlayerName,
    focusedPlayerSlot,
    scoreSummary,
    note: override?.note,
  };
}

app.get('/api/obs-replay/status', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    status: obsReplayBridge.getStatus(),
  });
});

app.post('/api/obs-replay/config', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as ObsReplayConfigPatch;
  const result = obsReplayBridge.updateConfig(body);
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/obs-replay/connect', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const result = await obsReplayBridge.connect();
  res.status(result.ok ? 200 : 502).json(result);
});

app.post('/api/obs-replay/disconnect', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const status = obsReplayBridge.disconnect();
  res.json({ ok: true, status });
});

app.post('/api/obs-replay/refresh', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const status = await obsReplayBridge.refreshObsState();
  res.json({ ok: true, status });
});

app.post('/api/obs-replay/buffer', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { active?: boolean };
  const targetActive =
    typeof body.active === 'boolean' ? body.active : !obsReplayBridge.getStatus().replayBufferActive;
  const result = await obsReplayBridge.setReplayBufferActive(targetActive);
  res.status(result.ok ? 200 : 502).json(result);
});

app.post('/api/obs-replay/record', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { active?: boolean };
  const targetActive =
    typeof body.active === 'boolean' ? body.active : !obsReplayBridge.getStatus().recordActive;
  const result = await obsReplayBridge.setRecordActive(targetActive);
  res.status(result.ok ? 200 : 502).json(result);
});

app.post('/api/obs-replay/stream', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { active?: boolean };
  const targetActive =
    typeof body.active === 'boolean' ? body.active : !obsReplayBridge.getStatus().streamActive;
  const result = await obsReplayBridge.setStreamActive(targetActive);
  res.status(result.ok ? 200 : 502).json(result);
});

app.post('/api/obs-replay/clear-error', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const status = obsReplayBridge.clearError();
  res.json({ ok: true, status });
});

app.post('/api/obs-replay/mark', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Partial<ObsReplayClipContext>;
  const result = obsReplayBridge.markHighlight(buildLiveObsReplayContext(body));
  res.json(result);
});

app.post('/api/obs-replay/clear-mark', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const status = obsReplayBridge.clearHighlightMark();
  res.json({ ok: true, status });
});

app.post('/api/obs-replay/save', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    context?: Partial<ObsReplayClipContext>;
    autoPlay?: boolean;
  };
  const result = await obsReplayBridge.saveReplay({
    context: buildLiveObsReplayContext(body.context),
    autoPlay: typeof body.autoPlay === 'boolean' ? body.autoPlay : undefined,
  });
  res.status(result.ok ? 200 : 502).json(result);
});

app.post('/api/obs-replay/play', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { clipId?: string };
  const clipId = typeof body.clipId === 'string' && body.clipId.trim() ? body.clipId.trim() : undefined;
  const result = await obsReplayBridge.playClip(clipId);
  res.status(result.ok ? 200 : 502).json(result);
});

app.post('/api/obs-replay/return-live', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const result = await obsReplayBridge.returnToLiveScene();
  res.status(result.ok ? 200 : 502).json(result);
});

app.get('/api/killfeed/status', (_req: Request, res: Response) => {
  const hlaeStatus = hlaeManager.getStatus();
  consoleLogTailer.setHintPaths([hlaeStatus.resolved.cs2ExePath, hlaeStatus.resolved.csgoExePath]);
  res.json({
    ok: true,
    events: killfeedEngine.getActiveEvents(),
    serverNowMs: Date.now(),
    status: getKillfeedServiceStatus(),
  });
});

app.post('/api/killfeed/config', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Partial<KillfeedIngestConfig>;
  if (typeof body.consoleLogPath === 'string' && body.consoleLogPath.trim().length > 0) {
    const validatedPath = validateConsoleLogFilePath(body.consoleLogPath);
    if (!validatedPath.ok) {
      res.status(400).json({ ok: false, error: validatedPath.error });
      return;
    }
    body.consoleLogPath = validatedPath.resolvedPath;
  }

  const nextCfg = killfeedEngine.updateConfig(body);
  saveKillfeedIngestConfig(nextCfg);

  const hlaeStatus = hlaeManager.getStatus();
  consoleLogTailer.setHintPaths([hlaeStatus.resolved.cs2ExePath, hlaeStatus.resolved.csgoExePath]);
  const pathApply = consoleLogTailer.setConfiguredPath(nextCfg.consoleLogPath);
  if (!pathApply.ok) {
    res.status(400).json({ ok: false, error: pathApply.error });
    return;
  }

  if (nextCfg.enabled && nextCfg.consoleLogEnabled) {
    consoleLogTailer.start(200);
  } else {
    consoleLogTailer.stop();
  }

  if (nextCfg.enabled && nextCfg.netconAutoListen) {
    cs2CommandBridge.ensureNetconListenerConnected();
  }

  emitKillfeedSync(true);
  res.json({
    ok: true,
    events: killfeedEngine.getActiveEvents(),
    status: getKillfeedServiceStatus(),
  });
});

app.post('/api/killfeed/test', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    preset?: unknown;
  };
  const rawPreset = typeof body.preset === 'string' ? body.preset.toUpperCase() : 'AWP_TRICKSHOT';
  const validPreset =
    rawPreset === 'RIFLE_HEADSHOT' ||
    rawPreset === 'FLASH_ASSIST' ||
    rawPreset === 'KNIFE' ||
    rawPreset === 'C4_SUICIDE'
      ? rawPreset
      : 'AWP_TRICKSHOT';

  const event = killfeedEngine.emitSimulatedKill(validPreset, buildKillfeedPlayerLookupContext());
  emitKillfeedSync(true);
  res.json({
    ok: true,
    event,
    events: killfeedEngine.getActiveEvents(),
    status: getKillfeedServiceStatus(),
  });
});

app.post('/api/killfeed/event', (req: Request, res: Response) => {
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const providedToken = extractCommandToken(req) || queryToken;
  if (!cs2CommandBridge.isTokenValid(providedToken)) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }

  const rawBody = req.body;
  const items: Array<Record<string, unknown>> = Array.isArray(rawBody)
    ? rawBody.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    : rawBody && typeof rawBody === 'object'
    ? [rawBody as Record<string, unknown>]
    : [];

  if (items.length === 0) {
    res.status(400).json({ ok: false, error: 'Expected a player_death JSON object or array.' });
    return;
  }

  const ctx = buildKillfeedPlayerLookupContext();
  let ingestedCount = 0;
  let anyChanged = false;
  for (const item of items.slice(0, 20)) {
    const normalizedRecord: Record<string, unknown> = {
      ...item,
      ...(item.killer && !item.attacker ? { attacker: item.killer } : {}),
      ...(item.victim && !item.userid ? { userid: item.victim } : {}),
    };
    const death = extractMirvPlayerDeathInput(normalizedRecord);
    if (!death) continue;
    ingestedCount += 1;
    const result = killfeedEngine.ingestMirvPlayerDeath(death, ctx);
    if (result.changed) {
      anyChanged = true;
    }
  }

  if (anyChanged) {
    emitKillfeedSync(true);
  }

  res.json({
    ok: true,
    ingestedCount,
    events: killfeedEngine.getActiveEvents(),
    status: getKillfeedServiceStatus(),
  });
});

app.post('/api/killfeed/clear', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  killfeedEngine.clearEvents();
  emitKillfeedSync(true);
  res.json({
    ok: true,
    events: [],
    status: getKillfeedServiceStatus(),
  });
});

app.post('/api/killfeed/dispatch-mirv', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    game?: unknown;
  };
  const requestedGame =
    body.game === 'CS2' || body.game === 'CSGO_LEGACY'
      ? body.game
      : resolveActiveDetectedGameSource() === 'CSGO_LEGACY'
      ? 'CSGO_LEGACY'
      : 'CS2';

  const mirvWsUrl = `ws://127.0.0.1:${PORT}/mirv`;
  let snippetSynced = false;
  let snippetFilePath: string | undefined;

  if (requestedGame === 'CS2') {
    const hlaeStatus = hlaeManager.getStatus(resolveActiveDetectedGameSource());
    if (hlaeStatus.resolved.installDir) {
      const snippetRes = ensureCs2MirvScriptSnippet(hlaeStatus.resolved.installDir, mirvWsUrl);
      snippetSynced = snippetRes.ok;
      snippetFilePath = snippetRes.filePath;
    }
  }

  const commands =
    requestedGame === 'CS2'
      ? [`mirv_script_load "${STAGEX_MIRV_SCRIPT_FILENAME}"`]
      : buildCsgoMirvPglCommands(mirvWsUrl);

  const dispatchRes = await cs2CommandBridge.executeValidatedHlaeCommands(
    commands,
    'killfeed-mirv-setup',
    requestedGame,
  );

  if (!dispatchRes.ok) {
    res.status(502).json({
      ok: false,
      game: requestedGame,
      mirvWsUrl,
      snippetSynced,
      snippetFilePath,
      commands,
      error: dispatchRes.error || 'NetCon offline',
    });
    return;
  }

  res.json({
    ok: true,
    game: requestedGame,
    mirvWsUrl,
    snippetSynced,
    snippetFilePath,
    commands,
    transport: dispatchRes.transport,
    status: getKillfeedServiceStatus(),
  });
});

app.get('/api/system/browse-directories', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const requestedDir = typeof req.query.dir === 'string' ? req.query.dir : '';
  const result = listDirectoriesAtPath(requestedDir);
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/system/pick-directory', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    targetKind?: unknown;
    initialDir?: unknown;
  };
  const result = await openNativeDirectoryPicker({
    targetKind: normalizePickTargetKind(body.targetKind),
    initialDir: typeof body.initialDir === 'string' ? body.initialDir : undefined,
  });
  res.json(result);
});

app.post('/api/system/pick-demo', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    initialDir?: unknown;
  };
  const result = await openNativeDemoFilePicker({
    initialDir: typeof body.initialDir === 'string' ? body.initialDir : undefined,
  });
  res.json(result);
});

app.get('/api/hlae/status', (_req: Request, res: Response) => {
  res.json(getCurrentHlaeStatus());
});

app.post('/api/hlae/detect', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const detectedGame = resolveActiveDetectedGameSource();
  const bridgeTargetGame = cs2CommandBridge.getStatus(detectedGame).targetGame;

  const detectedStatus = hlaeManager.rescanPaths(detectedGame, bridgeTargetGame);
  syncKillfeedConsoleLogHints(detectedStatus);
  res.json(detectedStatus);
});

app.post('/api/hlae/config', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const detectedGame = resolveActiveDetectedGameSource();
  const bridgeTargetGame = cs2CommandBridge.getStatus(detectedGame).targetGame;
  const result = hlaeManager.updateConfig(
    {
      hlaeDir: typeof body.hlaeDir === 'string' ? body.hlaeDir : undefined,
      cs2ExePath: typeof body.cs2ExePath === 'string' ? body.cs2ExePath : undefined,
      csgoExePath: typeof body.csgoExePath === 'string' ? body.csgoExePath : undefined,
      targetGame:
        body.targetGame !== undefined ? normalizeHlaeTargetGame(body.targetGame) : undefined,
      cs2Build:
        body.cs2Build !== undefined ? normalizeCs2BuildVersion(body.cs2Build) : undefined,
      csgoBuild:
        body.csgoBuild !== undefined ? normalizeCsgoBuildVersion(body.csgoBuild) : undefined,
      selectedReleaseTag:
        typeof body.selectedReleaseTag === 'string' ? body.selectedReleaseTag : undefined,
      launchArgs:
        body.launchArgs && typeof body.launchArgs === 'object'
          ? (body.launchArgs as Record<string, unknown>)
          : undefined,
      xray:
        body.xray && typeof body.xray === 'object'
          ? (body.xray as Record<string, unknown>)
          : undefined,
      nameOverrides: Array.isArray(body.nameOverrides) ? body.nameOverrides : undefined,
      campath:
        body.campath && typeof body.campath === 'object'
          ? (body.campath as Record<string, unknown>)
          : undefined,
    },
    detectedGame,
    bridgeTargetGame,
  );
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  if (body.launchArgs !== undefined) {
    cs2CommandBridge.updateConfig(
      { netconPort: result.status.config.launchArgs.netconPort },
      detectedGame,
    );
  }
  syncKillfeedConsoleLogHints(result.status);
  if (body.targetGame !== undefined) {
    io.emit('stagex:game_source', buildGameSourceSyncPayload('CONFIG'));
  }
  res.json({ ok: true, status: result.status });
});

app.post('/api/hlae/save-apply', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const detectedGame = resolveActiveDetectedGameSource();
  const bridgeTargetGame = cs2CommandBridge.getStatus(detectedGame).targetGame;
  const updated = hlaeManager.updateConfig(
    {
      hlaeDir: typeof body.hlaeDir === 'string' ? body.hlaeDir : undefined,
      cs2ExePath: typeof body.cs2ExePath === 'string' ? body.cs2ExePath : undefined,
      csgoExePath: typeof body.csgoExePath === 'string' ? body.csgoExePath : undefined,
      targetGame:
        body.targetGame !== undefined ? normalizeHlaeTargetGame(body.targetGame) : undefined,
      cs2Build:
        body.cs2Build !== undefined ? normalizeCs2BuildVersion(body.cs2Build) : undefined,
      csgoBuild:
        body.csgoBuild !== undefined ? normalizeCsgoBuildVersion(body.csgoBuild) : undefined,
      selectedReleaseTag:
        typeof body.selectedReleaseTag === 'string' ? body.selectedReleaseTag : undefined,
      launchArgs:
        body.launchArgs && typeof body.launchArgs === 'object'
          ? (body.launchArgs as Record<string, unknown>)
          : undefined,
      xray:
        body.xray && typeof body.xray === 'object'
          ? (body.xray as Record<string, unknown>)
          : undefined,
      nameOverrides: Array.isArray(body.nameOverrides) ? body.nameOverrides : undefined,
      campath:
        body.campath && typeof body.campath === 'object'
          ? (body.campath as Record<string, unknown>)
          : undefined,
    },
    detectedGame,
    bridgeTargetGame,
  );
  if (!updated.ok) {
    res.status(400).json(updated);
    return;
  }

  cs2CommandBridge.updateConfig(
    { netconPort: updated.status.config.launchArgs.netconPort },
    detectedGame,
  );

  const effectiveGame = updated.status.effectiveGame;
  let campathLoadCommand: string | undefined;
  if (updated.status.config.campath.keyframes.length > 0) {
    const campathRes = hlaeManager.writeCampathXmlToCs2Dir(effectiveGame);
    if (campathRes.ok && campathRes.loadCommand) {
      campathLoadCommand = campathRes.loadCommand;
    }
  }

  const rawCommands = buildAllHlaeNetconCommands(
    updated.status.config,
    campathLoadCommand,
    effectiveGame,
  );
  const validated = sanitizeHlaeCommandBatch(rawCommands, effectiveGame);
  if (!validated.ok) {
    res.status(400).json({ ok: false, error: validated.error });
    return;
  }

  const dispatchRes = await cs2CommandBridge.executeValidatedHlaeCommands(
    validated.commands,
    'hlae_save',
    effectiveGame,
  );

  const finalStatus = getCurrentHlaeStatus();
  syncKillfeedConsoleLogHints(finalStatus);

  if (body.targetGame !== undefined) {
    io.emit('stagex:game_source', buildGameSourceSyncPayload('CONFIG'));
  }

  res.status(200).json({
    ok: true,
    saved: true,
    netconOk: dispatchRes.ok,
    commandCount: validated.commands.length,
    commands: validated.commands,
    keypressDetail: dispatchRes.keypressDetail,
    error: dispatchRes.ok ? undefined : dispatchRes.error,
    status: finalStatus,
  });
});

app.post('/api/hlae/pick-exe', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    kind?: unknown;
    initialDir?: unknown;
  };
  const kind = body.kind === 'cs2' ? 'cs2' : body.kind === 'csgo' ? 'csgo' : 'hlae';
  const result = await openNativeExePicker({
    title:
      kind === 'cs2'
        ? 'Select Counter-Strike 2 (cs2.exe)'
        : kind === 'csgo'
        ? 'Select CS:GO Legacy (csgo.exe)'
        : 'Select HLAE.exe',
    filter:
      kind === 'cs2'
        ? 'CS2 Executable (cs2.exe)|cs2.exe|All Files (*.*)|*.*'
        : kind === 'csgo'
        ? 'CS:GO Executable (csgo.exe)|csgo.exe|All Files (*.*)|*.*'
        : 'HLAE Executable (HLAE.exe)|HLAE.exe|Executable (*.exe)|*.exe',
    initialDir: typeof body.initialDir === 'string' ? body.initialDir : undefined,
  });
  res.json(result);
});

app.get('/api/hlae/latest-release', async (_req: Request, res: Response) => {
  try {
    const release = await hlaeManager.checkLatestRelease();
    res.json({ ok: true, release, status: getCurrentHlaeStatus() });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach GitHub releases API.',
    });
  }
});

app.get('/api/hlae/releases', async (_req: Request, res: Response) => {
  try {
    const result = await hlaeManager.listAvailableReleases();
    res.json({ ok: true, ...result, status: getCurrentHlaeStatus() });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to fetch HLAE releases from GitHub.',
    });
  }
});

app.post('/api/hlae/install', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    targetDir?: unknown;
    tagName?: unknown;
    releaseTag?: unknown;
  };
  const requestedTag =
    typeof body.tagName === 'string'
      ? body.tagName
      : typeof body.releaseTag === 'string'
      ? body.releaseTag
      : undefined;

  const result = await hlaeManager.installRelease(
    typeof body.targetDir === 'string' ? body.targetDir : undefined,
    requestedTag,
    resolveActiveDetectedGameSource(),
  );
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/hlae/launch', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { game?: unknown };
  const game = body.game === 'CSGO_LEGACY' ? 'CSGO_LEGACY' : 'CS2';

  const result = hlaeManager.launchHlaeForGame(game, resolveActiveDetectedGameSource());
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  syncGameSourceToBroadcastAndRuleset(game, 'LAUNCH');
  if (result.status) {
    syncKillfeedConsoleLogHints(result.status);
  }
  if (result.status?.config.launchArgs.netconPort) {
    cs2CommandBridge.updateConfig(
      { netconPort: result.status.config.launchArgs.netconPort },
      game,
    );
  }
  cs2CommandBridge.destroyNetconSocket();
  cs2CommandBridge.scheduleStartupCommands(result.startupCommands ?? HLAE_GAME_START_COMMANDS, game);
  res.json(result);
});

app.post('/api/hlae/kill-vconsole2', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const result = await hlaeManager.killVconsole2Now();
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/hlae/install-gsi', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { game?: unknown };
  const game = body.game === 'CSGO_LEGACY' ? 'CSGO_LEGACY' : 'CS2';

  const result = hlaeManager.installOrSyncGsiConfig(game, resolveActiveDetectedGameSource());
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/hlae/command', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    cmd?: unknown;
    commands?: unknown;
    source?: unknown;
  };
  const rawInput = Array.isArray(body.commands)
    ? body.commands.map((c) => String(c ?? ''))
    : typeof body.cmd === 'string'
    ? body.cmd
    : '';
  const detectedGame = resolveActiveDetectedGameSource();
  const bridgeTargetGame = cs2CommandBridge.getStatus(detectedGame).targetGame;
  const effectiveGame = hlaeManager.getEffectiveGame(detectedGame, bridgeTargetGame);
  const validated = sanitizeHlaeCommandBatch(rawInput, effectiveGame);
  if (!validated.ok) {
    res.status(400).json({ ok: false, error: validated.error });
    return;
  }
  const dispatchRes = await cs2CommandBridge.executeValidatedHlaeCommands(
    validated.commands,
    typeof body.source === 'string' ? body.source : 'hlae',
    effectiveGame,
  );
  if (!dispatchRes.ok) {
    res.status(dispatchRes.record ? 503 : 400).json(dispatchRes);
    return;
  }
  for (const item of validated.commands) {
    inspectConsoleLineForTimescale(item, 'COMMAND');
  }
  res.json(dispatchRes);
});

app.post('/api/hlae/xray/apply', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    xray?: unknown;
  };
  const detectedGame = resolveActiveDetectedGameSource();
  const bridgeTargetGame = cs2CommandBridge.getStatus(detectedGame).targetGame;
  if (body.xray && typeof body.xray === 'object') {
    const updated = hlaeManager.updateConfig(
      { xray: body.xray as Record<string, unknown> },
      detectedGame,
      bridgeTargetGame,
    );
    if (!updated.ok) {
      res.status(400).json(updated);
      return;
    }
  }
  const status = getCurrentHlaeStatus();
  const dispatchRes = await cs2CommandBridge.executeValidatedHlaeCommands(
    status.xrayCommands,
    'hlae_xray',
    status.effectiveGame,
  );
  res.status(dispatchRes.ok ? 200 : 503).json({
    ...dispatchRes,
    status,
  });
});

app.post('/api/hlae/names/apply', async (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    nameOverrides?: unknown;
  };
  const detectedGame = resolveActiveDetectedGameSource();
  const bridgeTargetGame = cs2CommandBridge.getStatus(detectedGame).targetGame;
  if (Array.isArray(body.nameOverrides)) {
    const updated = hlaeManager.updateConfig(
      { nameOverrides: body.nameOverrides },
      detectedGame,
      bridgeTargetGame,
    );
    if (!updated.ok) {
      res.status(400).json(updated);
      return;
    }
  }
  const status = getCurrentHlaeStatus();
  const dispatchRes = await cs2CommandBridge.executeValidatedHlaeCommands(
    status.nameOverrideCommands,
    'hlae_names',
    status.effectiveGame,
  );
  res.status(dispatchRes.ok ? 200 : 503).json({
    ...dispatchRes,
    status,
  });
});

app.post('/api/hlae/campath/import-xml', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    xml?: unknown;
  };
  try {
    const keyframes = parseHlaeCampathXml(typeof body.xml === 'string' ? body.xml : '');
    const detectedGame = resolveActiveDetectedGameSource();
    const bridgeTargetGame = cs2CommandBridge.getStatus(detectedGame).targetGame;
    const current = getCurrentHlaeStatus().config.campath;
    const updated = hlaeManager.updateConfig(
      {
        campath: {
          ...current,
          keyframes,
        },
      },
      detectedGame,
      bridgeTargetGame,
    );
    if (!updated.ok) {
      res.status(400).json(updated);
      return;
    }
    res.json({ ok: true, importedCount: keyframes.length, status: updated.status });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to parse Campath XML.',
    });
  }
});

app.post('/api/hlae/campath/export-xml', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const status = getCurrentHlaeStatus();
  const writeResult = hlaeManager.writeCampathXmlToCs2Dir(status.effectiveGame);
  res.json({
    ok: true,
    writtenToDisk: writeResult.ok,
    filePath: writeResult.filePath ?? null,
    loadCommand:
      writeResult.loadCommand ?? `mirv_campath load "${status.config.campath.campathFilename}"`,
    xmlContent: buildHlaeCampathXml(status.config.campath.keyframes),
    notice: writeResult.error ?? null,
  });
});

app.post('/api/hlae/export-cfg', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  const status = getCurrentHlaeStatus();
  const effectiveGame = status.effectiveGame;
  const targetCfgDir =
    effectiveGame === 'CSGO_LEGACY'
      ? status.csgoGsiConfig?.cfgDir || detectLocalCsgoCfgDir()
      : status.gsiConfig?.cfgDir || detectLocalCs2CfgDir();
  const result = hlaeManager.writeHlaeCfgToCs2CfgDir(targetCfgDir, effectiveGame);
  res.json({
    ok: true,
    writtenToDisk: result.ok,
    filePath: result.filePath ?? null,
    cfgContent: result.cfgContent,
    notice: result.error ?? null,
  });
});

function setDemoProgress(next: DemoAnalysisProgress) {
  demoAnalysisProgress = next;
  io.emit('director:demo_progress', demoAnalysisProgress);
}

app.get('/api/director/timeline', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    timeline: authoritativeDirectorTimeline,
    progress: demoAnalysisProgress,
  });
});

app.post('/api/director/timeline/override', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  if (!authoritativeDirectorTimeline) {
    res.status(404).json({ ok: false, error: 'No demo timeline is currently loaded.' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    roundNumber?: unknown;
    targetSteamId64?: unknown;
  };
  const roundNumber = Number(body.roundNumber);
  if (!Number.isInteger(roundNumber) || roundNumber < 1) {
    res.status(400).json({ ok: false, error: 'Invalid roundNumber.' });
    return;
  }
  const roundIdx = authoritativeDirectorTimeline.rounds.findIndex(
    (r) => r.roundNumber === roundNumber,
  );
  if (roundIdx === -1) {
    res.status(404).json({ ok: false, error: `Round ${roundNumber} not found in timeline.` });
    return;
  }

  const targetSteamId64 =
    typeof body.targetSteamId64 === 'string' ? body.targetSteamId64.trim() : '';
  const targetRound = authoritativeDirectorTimeline.rounds[roundIdx];

  if (!targetSteamId64) {
    targetRound.manualOverride = null;
  } else {
    const matchedPlayer =
      targetRound.players.find((p) => p.steamId64 === targetSteamId64) ??
      authoritativeDirectorTimeline.players.find((p) => p.steamId64 === targetSteamId64);
    if (!matchedPlayer) {
      res.status(400).json({ ok: false, error: 'Selected player does not exist in this round.' });
      return;
    }
    targetRound.manualOverride = {
      targetSteamId64: matchedPlayer.steamId64,
      targetSlot: matchedPlayer.observerSlot,
      targetName: matchedPlayer.name,
      lockedAtMs: Date.now(),
    };
  }

  try {
    writeDirectorTimelineToDisk(authoritativeDirectorTimeline);
  } catch (err) {
    console.warn('[StageX Demo Pre-Analyser] Failed saving round override:', err);
  }
  io.emit('director:timeline', authoritativeDirectorTimeline);
  res.json({ ok: true, timeline: authoritativeDirectorTimeline });
});

app.post('/api/director/timeline/cam-angles', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  if (!authoritativeDirectorTimeline) {
    res.status(404).json({ ok: false, error: 'No demo timeline is currently loaded.' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    roundNumber?: unknown;
    triggerAtLiveSec?: unknown;
    label?: unknown;
    specGotoArgs?: unknown;
    reason?: unknown;
  };

  const roundNumber = Number(body.roundNumber);
  if (!Number.isInteger(roundNumber) || roundNumber < 1) {
    res.status(400).json({ ok: false, error: 'Invalid roundNumber.' });
    return;
  }
  const roundIdx = authoritativeDirectorTimeline.rounds.findIndex(
    (r) => r.roundNumber === roundNumber,
  );
  if (roundIdx === -1) {
    res.status(404).json({ ok: false, error: `Round ${roundNumber} not found in timeline.` });
    return;
  }

  const triggerAtLiveSecRaw = Number(body.triggerAtLiveSec);
  if (!Number.isFinite(triggerAtLiveSecRaw) || triggerAtLiveSecRaw < -30 || triggerAtLiveSecRaw > 300) {
    res.status(400).json({
      ok: false,
      error: 'Invalid triggerAtLiveSec (expected a number between -30 and 300 seconds).',
    });
    return;
  }
  const triggerAtLiveSec = Number(triggerAtLiveSecRaw.toFixed(2));

  const label = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : '';
  if (!label) {
    res.status(400).json({ ok: false, error: 'Camera angle label is required.' });
    return;
  }

  const rawCoords = typeof body.specGotoArgs === 'string' ? body.specGotoArgs : '';
  const cleanArgs = parseFreezetimeCameraCoords(rawCoords);
  if (!cleanArgs) {
    res.status(400).json({
      ok: false,
      error:
        'Invalid camera coordinates. Provide numeric "x y z [pitch yaw]" or CS2 "getpos" output.',
    });
    return;
  }

  const reason =
    typeof body.reason === 'string' && body.reason.trim()
      ? body.reason.trim().slice(0, 120)
      : 'Queued Camera Angle';

  const targetRound = authoritativeDirectorTimeline.rounds[roundIdx];
  const tickRate =
    Number.isFinite(authoritativeDirectorTimeline.tickRate) &&
    authoritativeDirectorTimeline.tickRate > 0
      ? authoritativeDirectorTimeline.tickRate
      : 64;
  const plantedEv = targetRound.events.find((ev) => ev.kind === 'bomb_planted');
  const plantedAtLiveSec = plantedEv ? plantedEv.liveElapsedSec : null;

  const cut: DemoTimelineCut = {
    id: `r${roundNumber}-cam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'QUEUED_CAM_ANGLE',
    triggerAtLiveSec,
    triggerTick: Math.max(0, Math.round(targetRound.freezeEndTick + triggerAtLiveSec * tickRate)),
    displayClock: formatDemoClock(triggerAtLiveSec, plantedAtLiveSec),
    targetSlot: 0,
    targetSteamId64: null,
    targetName: label,
    targetTeamSide: null,
    command: `spec_mode 6; spec_goto ${cleanArgs}`,
    specGotoArgs: cleanArgs,
    reason,
    isUserQueued: true,
  };

  targetRound.cuts.push(cut);
  targetRound.cuts.sort((a, b) => a.triggerAtLiveSec - b.triggerAtLiveSec);
  authoritativeDirectorTimeline.totalCuts = authoritativeDirectorTimeline.rounds.reduce(
    (sum, r) => sum + r.cuts.length,
    0,
  );

  try {
    writeDirectorTimelineToDisk(authoritativeDirectorTimeline);
  } catch (err) {
    console.warn('[StageX Demo Pre-Analyser] Failed saving queued cam angle:', err);
  }
  io.emit('director:timeline', authoritativeDirectorTimeline);
  res.json({ ok: true, timeline: authoritativeDirectorTimeline, cut });
});

app.delete('/api/director/timeline/cam-angles', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  if (!authoritativeDirectorTimeline) {
    res.status(404).json({ ok: false, error: 'No demo timeline is currently loaded.' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    roundNumber?: unknown;
    cutId?: unknown;
  };
  const roundNumber = Number(body.roundNumber);
  const cutId = typeof body.cutId === 'string' ? body.cutId.trim() : '';
  if (!Number.isInteger(roundNumber) || roundNumber < 1 || !cutId) {
    res.status(400).json({ ok: false, error: 'Valid roundNumber and cutId are required.' });
    return;
  }

  const roundIdx = authoritativeDirectorTimeline.rounds.findIndex(
    (r) => r.roundNumber === roundNumber,
  );
  if (roundIdx === -1) {
    res.status(404).json({ ok: false, error: `Round ${roundNumber} not found in timeline.` });
    return;
  }

  const targetRound = authoritativeDirectorTimeline.rounds[roundIdx];
  const beforeLen = targetRound.cuts.length;
  targetRound.cuts = targetRound.cuts.filter((c) => c.id !== cutId);
  if (targetRound.cuts.length === beforeLen) {
    res.status(404).json({ ok: false, error: 'Queued camera cut not found in this round.' });
    return;
  }

  authoritativeDirectorTimeline.totalCuts = authoritativeDirectorTimeline.rounds.reduce(
    (sum, r) => sum + r.cuts.length,
    0,
  );

  try {
    writeDirectorTimelineToDisk(authoritativeDirectorTimeline);
  } catch (err) {
    console.warn('[StageX Demo Pre-Analyser] Failed deleting queued cam angle:', err);
  }
  io.emit('director:timeline', authoritativeDirectorTimeline);
  res.json({ ok: true, timeline: authoritativeDirectorTimeline });
});

app.delete('/api/director/timeline', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  authoritativeDirectorTimeline = null;
  try {
    if (fs.existsSync(DIRECTOR_TIMELINE_JSON_PATH)) {
      fs.unlinkSync(DIRECTOR_TIMELINE_JSON_PATH);
    }
  } catch (err) {
    console.warn('[StageX Demo Pre-Analyser] Failed deleting timeline file:', err);
  }
  setDemoProgress({
    status: 'IDLE',
    progressPct: 0,
    stageLabel: 'Timeline cleared · Live Reactive mode active',
    error: null,
  });
  io.emit('director:timeline', null);
  res.json({ ok: true, timeline: null });
});

app.post('/api/director/upload-demo', (req: Request, res: Response) => {
  const handleJsonOrMultipart = async () => {
    if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
      res.status(401).json({
        ok: false,
        error: 'Unauthorized: invalid or missing command token for demo analysis.',
      });
      return;
    }

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    const isMultipart = contentType.includes('multipart/form-data');

    if (isMultipart) {
      await new Promise<void>((resolve, reject) => {
        demoUpload.single('demo')(req, res, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }

    const uploadedFile = (req as Request & { file?: Express.Multer.File }).file;
    let demoPathToParse = '';
    let displayFileName = '';
    let shouldDeleteTempFile = false;

    try {
      if (uploadedFile) {
        const resolvedTemp = path.resolve(uploadedFile.path);
        const safePrefix = `${path.resolve(DEMO_UPLOADS_DIR)}${path.sep}`;
        if (!resolvedTemp.startsWith(safePrefix)) {
          throw new Error('Uploaded demo temp path escaped upload directory.');
        }
        demoPathToParse = resolvedTemp;
        displayFileName = path.basename(uploadedFile.originalname || 'match.dem');
        shouldDeleteTempFile = true;
      } else {
        if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
          res.status(401).json({
            ok: false,
            error: 'Unauthorized: invalid or missing command token for local file path access.',
          });
          return;
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          filePath?: unknown;
        };
        const rawPath = typeof body.filePath === 'string' ? body.filePath.trim().replace(/^"(.*)"$/, '$1') : '';
        if (!rawPath || rawPath.length > 500 || /[\r\n\0]/.test(rawPath)) {
          res.status(400).json({
            ok: false,
            error: 'Provide a valid .dem file upload or local .dem file path.',
          });
          return;
        }
        const resolvedLocal = path.resolve(rawPath);
        if (path.extname(resolvedLocal).toLowerCase() !== '.dem') {
          res.status(400).json({
            ok: false,
            error: 'Selected file must have a .dem extension.',
          });
          return;
        }
        if (!fs.existsSync(resolvedLocal)) {
          res.status(404).json({
            ok: false,
            error: `Demo file not found: ${resolvedLocal}`,
          });
          return;
        }
        const stat = fs.statSync(resolvedLocal);
        if (!stat.isFile()) {
          res.status(400).json({ ok: false, error: 'Target path is not a regular file.' });
          return;
        }
        if (stat.size > 2 * 1024 * 1024 * 1024) {
          res.status(400).json({ ok: false, error: 'Demo file exceeds 2 GB safety limit.' });
          return;
        }
        demoPathToParse = resolvedLocal;
        displayFileName = path.basename(resolvedLocal);
      }

      setDemoProgress({
        status: 'ANALYSING',
        progressPct: 1,
        stageLabel: `Opening ${displayFileName}...`,
        fileName: displayFileName,
        error: null,
      });

      const timeline = await parseCsgoDemoAndBuildTimeline({
        demoPath: demoPathToParse,
        originalFileName: displayFileName,
        onProgress: (progressPct, stageLabel) => {
          setDemoProgress({
            status: 'ANALYSING',
            progressPct,
            stageLabel,
            fileName: displayFileName,
            error: null,
          });
        },
      });

      const killsCount =
        timeline.killsCount ??
        timeline.rounds.reduce(
          (sum, r) => sum + r.events.filter((ev) => ev.kind === 'player_death').length,
          0,
        );
      const rawEventsCount =
        timeline.rawEventsCount ??
        timeline.rounds.reduce((sum, r) => sum + r.events.length, 0);
      const parserWarning = timeline.parserWarning ?? null;

      authoritativeDirectorTimeline = timeline;
      writeDirectorTimelineToDisk(timeline);
      setDemoProgress({
        status: 'READY',
        progressPct: 100,
        stageLabel: `Analysed ${timeline.totalRounds} rounds · ${killsCount} kills · ${timeline.totalCuts} cuts`,
        fileName: timeline.fileName,
        error: null,
      });
      io.emit('director:timeline', timeline);
      res.json({
        ok: true,
        timeline,
        map: timeline.mapName,
        tickrate: timeline.tickRate,
        roundsCount: timeline.totalRounds,
        rawEventsCount,
        killsCount,
        cutsCount: timeline.totalCuts,
        parserWarning,
      });
    } finally {
      if (shouldDeleteTempFile && demoPathToParse && fs.existsSync(demoPathToParse)) {
        try {
          fs.unlinkSync(demoPathToParse);
        } catch {
          // Best-effort cleanup of temp .dem upload
        }
      }
    }
  };

  void handleJsonOrMultipart().catch((err) => {
    const msg = err instanceof Error ? err.message : String(err || 'Failed to analyse demo.');
    setDemoProgress({
      status: 'ERROR',
      progressPct: 0,
      stageLabel: 'Analysis failed',
      error: msg,
    });
    if (!res.headersSent) {
      res.status(400).json({ ok: false, error: msg });
    }
  });
});

const jsonTimelineUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB cap for pre-parsed match JSON uploads
    files: 1,
  },
});

app.post('/api/director/upload-json', (req: Request, res: Response) => {
  const handlePreParsedJson = async () => {
    if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
      res.status(401).json({
        ok: false,
        error: 'Unauthorized: invalid or missing command token for JSON analysis.',
      });
      return;
    }

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    const isMultipart = contentType.includes('multipart/form-data');

    if (isMultipart) {
      await new Promise<void>((resolve, reject) => {
        jsonTimelineUpload.single('json')(req, res, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }

    const uploadedFile = (req as Request & { file?: Express.Multer.File }).file;
    let rawJsonText = '';
    let displayFileName = 'match-data.json';

    if (uploadedFile) {
      const cleanName = path.basename(uploadedFile.originalname || 'match-data.json');
      if (!cleanName.toLowerCase().endsWith('.json')) {
        res.status(400).json({
          ok: false,
          error: 'Selected file must have a .json extension.',
        });
        return;
      }
      displayFileName = cleanName;
      rawJsonText = uploadedFile.buffer.toString('utf8');
    } else {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        fileName?: unknown;
        jsonText?: unknown;
      };
      if (typeof body.jsonText !== 'string' || !body.jsonText.trim()) {
        res.status(400).json({
          ok: false,
          error: 'Upload a pre-parsed .json file to analyse camera cuts, fight heats, and utility timelines.',
        });
        return;
      }
      if (Buffer.byteLength(body.jsonText, 'utf8') > 50 * 1024 * 1024) {
        res.status(400).json({
          ok: false,
          error: 'Pre-parsed JSON exceeds 50 MB safety limit.',
        });
        return;
      }
      if (typeof body.fileName === 'string' && body.fileName.trim()) {
        displayFileName = path.basename(body.fileName.trim());
      }
      rawJsonText = body.jsonText;
    }

    setDemoProgress({
      status: 'ANALYSING',
      progressPct: 15,
      stageLabel: `Analysing ${displayFileName}...`,
      fileName: displayFileName,
      error: null,
    });

    const result = analysePreParsedDemoJsonText(rawJsonText, displayFileName);
    const { timeline, detectedFormat, rawEventsCount, killsCount, utilityCount } = result;

    authoritativeDirectorTimeline = timeline;
    writeDirectorTimelineToDisk(timeline);
    setDemoProgress({
      status: 'READY',
      progressPct: 100,
      stageLabel: `Analysed ${timeline.totalRounds} rounds · ${killsCount} kills · ${utilityCount} utility · ${timeline.totalCuts} cuts`,
      fileName: timeline.fileName,
      error: null,
    });
    io.emit('director:timeline', timeline);
    res.json({
      ok: true,
      timeline,
      detectedFormat,
      map: timeline.mapName,
      tickrate: timeline.tickRate,
      roundsCount: timeline.totalRounds,
      rawEventsCount,
      killsCount,
      utilityCount,
      cutsCount: timeline.totalCuts,
      parserWarning: timeline.parserWarning ?? null,
    });
  };

  void handlePreParsedJson().catch((err) => {
    const msg =
      err instanceof Error ? err.message : String(err || 'Failed to analyse pre-parsed JSON.');
    setDemoProgress({
      status: 'ERROR',
      progressPct: 0,
      stageLabel: 'JSON analysis failed',
      error: msg,
    });
    if (!res.headersSent) {
      res.status(400).json({ ok: false, error: msg });
    }
  });
});

function setDemoParserProgress(next: DemoAnalysisProgress) {
  demoParserProgress = next;
  io.emit('demo:parser_progress', demoParserProgress);
}

app.get('/api/demo/report', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  res.json({
    ok: true,
    report: authoritativeDemoReport,
    progress: demoParserProgress,
  });
});

app.get('/api/demo/report/export', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  if (!authoritativeDemoReport) {
    res.status(404).json({ ok: false, error: 'No parsed demo report available to export.' });
    return;
  }
  const stem =
    (authoritativeDemoReport.matchMetadata.fileName || 'match')
      .replace(/\.dem$/i, '')
      .replace(/[^a-z0-9_-]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'stagex-demo';
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${stem}.parsed.json"`);
  res.send(JSON.stringify(authoritativeDemoReport, null, 2));
});

app.delete('/api/demo/report', (req: Request, res: Response) => {
  if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
    res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing command token.' });
    return;
  }
  authoritativeDemoReport = null;
  try {
    if (fs.existsSync(DEMO_REPORT_JSON_PATH)) {
      fs.unlinkSync(DEMO_REPORT_JSON_PATH);
    }
  } catch {
    // ignore cleanup errors
  }
  setDemoParserProgress({
    status: 'IDLE',
    progressPct: 0,
    stageLabel: 'No demo parsed yet',
    error: null,
  });
  res.json({ ok: true, report: null });
});

app.post('/api/demo/parse', (req: Request, res: Response) => {
  const handleParseRequest = async () => {
    if (!cs2CommandBridge.isTokenValid(extractCommandToken(req))) {
      res.status(401).json({
        ok: false,
        error: 'Unauthorized: invalid or missing command token for demo parsing.',
      });
      return;
    }

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    const isMultipart = contentType.includes('multipart/form-data');

    if (isMultipart) {
      await new Promise<void>((resolve, reject) => {
        demoUpload.single('demo')(req, res, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }

    const uploadedFile = (req as Request & { file?: Express.Multer.File }).file;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawStep = Number(body.telemetryStep);
    const telemetryStep =
      Number.isFinite(rawStep) && rawStep >= 1 ? Math.min(256, Math.round(rawStep)) : 16;
    const includeTelemetry =
      body.includeTelemetry === false || body.includeTelemetry === 'false' ? false : true;
    const syncSmartObserver =
      body.syncSmartObserver === false || body.syncSmartObserver === 'false' ? false : true;
    const persistReport =
      body.persistReport === false || body.persistReport === 'false' ? false : true;
    const effectiveSyncSmartObserver = persistReport && syncSmartObserver;

    let demoPathToParse = '';
    let displayFileName = '';
    let shouldDeleteTempFile = false;

    try {
      if (uploadedFile) {
        const resolvedTemp = path.resolve(uploadedFile.path);
        const safePrefix = `${path.resolve(DEMO_UPLOADS_DIR)}${path.sep}`;
        if (!resolvedTemp.startsWith(safePrefix)) {
          throw new Error('Uploaded demo temp path escaped upload directory.');
        }
        demoPathToParse = resolvedTemp;
        displayFileName = path.basename(uploadedFile.originalname || 'match.dem');
        shouldDeleteTempFile = true;
      } else {
        const rawPath =
          typeof body.filePath === 'string'
            ? body.filePath.trim().replace(/^"(.*)"$/, '$1')
            : '';
        if (!rawPath || rawPath.length > 500 || /[\r\n\0]/.test(rawPath)) {
          res.status(400).json({
            ok: false,
            error: 'Provide a valid .dem file upload or local .dem file path.',
          });
          return;
        }
        const resolvedLocal = path.resolve(rawPath);
        if (path.extname(resolvedLocal).toLowerCase() !== '.dem') {
          res.status(400).json({ ok: false, error: 'Selected file must have a .dem extension.' });
          return;
        }
        if (!fs.existsSync(resolvedLocal)) {
          res.status(404).json({ ok: false, error: `Demo file not found: ${resolvedLocal}` });
          return;
        }
        const stat = fs.statSync(resolvedLocal);
        if (!stat.isFile()) {
          res.status(400).json({ ok: false, error: 'Target path is not a regular file.' });
          return;
        }
        if (stat.size > 2 * 1024 * 1024 * 1024) {
          res.status(400).json({ ok: false, error: 'Demo file exceeds 2 GB safety limit.' });
          return;
        }
        demoPathToParse = resolvedLocal;
        displayFileName = path.basename(resolvedLocal);
      }

      if (persistReport) {
        setDemoParserProgress({
          status: 'ANALYSING',
          progressPct: 2,
          stageLabel: `Opening ${displayFileName}...`,
          fileName: displayFileName,
          error: null,
        });
      }

      const report = await parseDemoFileToReport({
        demoPath: demoPathToParse,
        originalFileName: displayFileName,
        telemetryStep,
        includeTelemetry,
        onProgress: persistReport
          ? (progressPct, stageLabel) => {
              setDemoParserProgress({
                status: 'ANALYSING',
                progressPct: effectiveSyncSmartObserver
                  ? Math.min(82, Math.round(progressPct * 0.82))
                  : progressPct,
                stageLabel,
                fileName: displayFileName,
                error: null,
              });
            }
          : undefined,
      });

      if (persistReport) {
        authoritativeDemoReport = report;
        writeDemoReportToDisk(report);
      }

      let syncedTimeline: DirectorTimeline | null = null;
      if (effectiveSyncSmartObserver) {
        try {
          setDemoParserProgress({
            status: 'ANALYSING',
            progressPct: 86,
            stageLabel: 'Syncing Smart Observer Pre-Scripted Director timeline...',
            fileName: displayFileName,
            error: null,
          });
          syncedTimeline = await parseCsgoDemoAndBuildTimeline({
            demoPath: demoPathToParse,
            originalFileName: displayFileName,
          });
          authoritativeDirectorTimeline = syncedTimeline;
          writeDirectorTimelineToDisk(syncedTimeline);
          setDemoProgress({
            status: 'READY',
            progressPct: 100,
            stageLabel: `Synced ${syncedTimeline.totalRounds} rounds · ${syncedTimeline.totalCuts} cuts from Demo Parser`,
            fileName: syncedTimeline.fileName,
            error: null,
          });
          io.emit('director:timeline', syncedTimeline);
        } catch {
          // Non-fatal if synthetic/minimal demo cannot produce full director cuts
        }
      }

      if (persistReport) {
        setDemoParserProgress({
          status: 'READY',
          progressPct: 100,
          stageLabel: `Parsed ${report.matchMetadata.mapName} (${report.matchMetadata.engine}) · ${report.rounds.length} rounds · ${report.players.length} players`,
          fileName: report.matchMetadata.fileName,
          error: null,
        });
      }

      res.json({
        ok: true,
        report,
        syncedSmartObserver: Boolean(syncedTimeline),
        timelineCutsCount: syncedTimeline?.totalCuts ?? 0,
      });
    } finally {
      if (shouldDeleteTempFile && demoPathToParse && fs.existsSync(demoPathToParse)) {
        try {
          fs.unlinkSync(demoPathToParse);
        } catch {
          // Best-effort cleanup
        }
      }
    }
  };

  void handleParseRequest().catch((err) => {
    const msg = err instanceof Error ? err.message : String(err || 'Failed to parse demo.');
    if (
      !(
        req.body &&
        typeof req.body === 'object' &&
        ((req.body as Record<string, unknown>).persistReport === false ||
          (req.body as Record<string, unknown>).persistReport === 'false')
      )
    ) {
      setDemoParserProgress({
        status: 'ERROR',
        progressPct: 0,
        stageLabel: 'Demo parse failed',
        error: msg,
      });
    }
    if (!res.headersSent) {
      res.status(400).json({ ok: false, error: msg });
    }
  });
});

app.get('/api/setup/detect-steam', (req: Request, res: Response) => {
  const customPath = typeof req.query.customPath === 'string' ? req.query.customPath : undefined;
  const endpointUri = typeof req.query.endpoint === 'string' ? req.query.endpoint : undefined;
  const result = detectSteamCsInstallations({
    customDir: customPath,
    endpointUri,
  });
  res.json(result);
});

app.post('/api/setup/install-gsi', (req: Request, res: Response) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    targetDir?: unknown;
    game?: unknown;
    endpointUri?: unknown;
  };
  const targetDir = typeof body.targetDir === 'string' ? body.targetDir : '';
  const game = body.game === 'CSGO_LEGACY' ? 'CSGO_LEGACY' : 'CS2';
  const endpointUri = typeof body.endpointUri === 'string' ? body.endpointUri : undefined;

  const result = installStageXGsiConfig({
    targetDir,
    game,
    endpointUri,
  });
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.get('/api/setup/first-run', (_req: Request, res: Response) => {
  const status = getFirstRunStatus({
    dataDir: DATA_DIR,
    hasExistingDbData: db.hasAnyData(),
  });
  res.json(status);
});

app.post('/api/setup/first-run/complete', (req: Request, res: Response) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    reason?: unknown;
  };
  const reason = typeof body.reason === 'string' ? body.reason : 'wizard_completed';
  const result = markFirstRunCompleted({
    dataDir: DATA_DIR,
    reason,
  });
  res.json(result);
});

app.post('/api/hud-mode', (req: Request, res: Response) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    hudMode?: unknown;
  };
  if (body.hudMode !== undefined) {
    authoritativeHudMode = sanitizeHudMode(body.hudMode);
  }
  broadcastHudModeState();
  res.json({
    ok: true,
    hudMode: authoritativeHudMode,
  });
});

io.on('connection', (socket) => {
  const rawTransportSocket = (
    socket.conn as unknown as {
      transport?: { socket?: { _socket?: { setNoDelay?: (noDelay?: boolean) => void } } };
    }
  )?.transport?.socket?._socket;
  rawTransportSocket?.setNoDelay?.(true);

  const authMeta = (socket.handshake.auth ?? {}) as {
    role?: string;
    isObs?: boolean;
    isOverlay?: boolean;
    gsiPayloadOnly?: boolean;
  };
  const isGsiPayloadOnly = Boolean(authMeta.gsiPayloadOnly);
  if (!isGsiPayloadOnly) {
    void socket.join('legacy-gsi');
  }
  connectedClientsMap.set(socket.id, {
    role: authMeta.role === 'hud' ? 'hud' : 'operator',
    isObs: Boolean(authMeta.isObs),
    isOverlay: Boolean(authMeta.isOverlay),
  });
  emitClientStats();

  console.log(`[StageX GSI Bridge] Broadcast client connected: ${socket.id}`);

  if (cache.debugLogs.length > 0) {
    socket.emit('gsi:debug_history', cache.debugLogs);
  }

  socket.emit('stagex:timescale_sync', {
    hostTimescale: activeHostTimescale,
    source: activeHostTimescaleSource,
    updatedAtMs: activeHostTimescaleUpdatedAtMs,
  });

  socket.emit('stagex:obs_replay_status', obsReplayBridge.getStatus());

  const replayCachedGsiToSocket = () => {
    const cachedPayload = lastGsiPayload ?? cache.lastPayload;
    if (cachedPayload) {
      const cachedAtMs = cache.lastUpdatedMs ?? Date.now();
      const ageMs = Math.max(0, Date.now() - cachedAtMs);
      if (!isGsiPayloadOnly) {
        socket.emit('gsi', cachedPayload);
      }
      socket.emit('gsi:payload', {
        payload: cachedPayload,
        receivedAtMs: cachedAtMs,
        ageMs,
        isCachedReplay: true,
        heartbeatCount: gsiHeartbeatCount,
        hostTimescale: activeHostTimescale,
        playerStatsPatch: getTrackerComputedStats(gsiStatsTracker),
        winStreaks: {
          teamAWinStreak: authoritativeState.matchConfig?.teamAWinStreak ?? 0,
          teamBWinStreak: authoritativeState.matchConfig?.teamBWinStreak ?? 0,
          roundWinnersByNumber: consecutiveWinTracker.roundWinnersByNumber,
        },
      });
    } else if (authoritativeManualLive) {
      socket.emit('stagex:live_sync', authoritativeManualLive);
    }
  };

  replayCachedGsiToSocket();

  const ensureAuthoritativeMediaReady = () => {
    if (!hasServerAuthoritativeState && db.hasAnyData()) {
      authoritativeState = db.getState();
      hasServerAuthoritativeState = true;
      gsiStatsTracker = hydrateGsiStatsTrackerFromPlayers(authoritativeState.players, gsiStatsTracker);
    }
    if (hasServerAuthoritativeState || db.hasAnyData()) {
      verifySnapshotUploadedMedia(authoritativeState, uploadsDir, legacyPublicUploadsDir);
      return true;
    }
    return false;
  };

  if (ensureAuthoritativeMediaReady()) {
    socket.emit('stagex:sync', buildAuthoritativeSyncPayload());
  }
  socket.emit('stagex:hud_mode_sync', {
    hudMode: authoritativeHudMode,
  });
  socket.emit('stagex:match_history', authoritativeMatchHistory);
  socket.emit('stagex:timeout_sync', authoritativeTimeoutState);
  socket.emit('director:timeline', authoritativeDirectorTimeline);
  socket.emit('director:demo_progress', demoAnalysisProgress);
  socket.emit(
    'stagex:profiles_sync',
    db.ensureDefaultProfile(authoritativeState, authoritativeMatchHistory),
  );
  socket.emit('stagex:game_source', buildGameSourceSyncPayload());
  socket.emit('stagex:preferences_sync', authoritativeSharedPreferences);
  socket.emit('stagex:killfeed_sync', {
    events: killfeedEngine.getActiveEvents(),
    serverNowMs: Date.now(),
    status: getKillfeedServiceStatus(),
  });

  socket.on('stagex:register_client', (meta: { role?: string; isObs?: boolean; isOverlay?: boolean }) => {
    const prevMeta = connectedClientsMap.get(socket.id);
    const nextMeta: ConnectedClientMeta = {
      role: meta?.role === 'hud' ? 'hud' : 'operator',
      isObs: Boolean(meta?.isObs),
      isOverlay: Boolean(meta?.isOverlay),
    };
    const roleChanged =
      !prevMeta ||
      prevMeta.role !== nextMeta.role ||
      prevMeta.isObs !== nextMeta.isObs ||
      prevMeta.isOverlay !== nextMeta.isOverlay;
    connectedClientsMap.set(socket.id, nextMeta);
    if (roleChanged) {
      emitClientStats();
    } else {
      socket.emit('stagex:clients', computeClientStats());
    }
    if (roleChanged && (nextMeta.role === 'hud' || nextMeta.isObs)) {
      if (ensureAuthoritativeMediaReady()) {
        socket.emit('stagex:sync', buildAuthoritativeSyncPayload());
      }
      socket.emit('stagex:hud_mode_sync', {
        hudMode: authoritativeHudMode,
      });
      socket.emit('stagex:preferences_sync', authoritativeSharedPreferences);
      socket.emit('stagex:game_source', buildGameSourceSyncPayload());
      socket.emit('stagex:match_history', authoritativeMatchHistory);
      socket.emit('stagex:timeout_sync', authoritativeTimeoutState);
      replayCachedGsiToSocket();
      socket.emit('stagex:killfeed_sync', {
        events: killfeedEngine.getActiveEvents(),
        serverNowMs: Date.now(),
      });
    }
  });

  socket.on('stagex:request_sync', () => {
    if (ensureAuthoritativeMediaReady()) {
      socket.emit('stagex:sync', buildAuthoritativeSyncPayload());
    }
    socket.emit('stagex:hud_mode_sync', {
      hudMode: authoritativeHudMode,
    });
    socket.emit('stagex:preferences_sync', authoritativeSharedPreferences);
    socket.emit('stagex:game_source', buildGameSourceSyncPayload());
    socket.emit('stagex:match_history', authoritativeMatchHistory);
    replayCachedGsiToSocket();
    socket.emit('stagex:timeout_sync', authoritativeTimeoutState);
    socket.emit('director:timeline', authoritativeDirectorTimeline);
    socket.emit('director:demo_progress', demoAnalysisProgress);
    socket.emit('stagex:profiles_sync', db.getProfilesPayload());
    socket.emit('stagex:clients', computeClientStats());
    socket.emit('stagex:killfeed_sync', {
      events: killfeedEngine.getActiveEvents(),
      serverNowMs: Date.now(),
      status: getKillfeedServiceStatus(),
    });
  });

  socket.on(
    'stagex:push_state',
    (
      snapshot: StageXDatabaseSnapshot,
      ack?: (result: { ok: boolean; error?: string }) => void,
    ) => {
      if (!snapshot || !Array.isArray(snapshot.teams) || !Array.isArray(snapshot.players)) {
        ack?.({ ok: false, error: 'Invalid StageX snapshot payload' });
        return;
      }
      try {
        persistAndBroadcastSnapshot(snapshot, socket.id);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to persist state',
        });
      }
    },
  );

  socket.on('stagex:push_preferences', (payload: unknown) => {
    const patched = mergeSharedClientPreferencesPatch(
      authoritativeSharedPreferences,
      payload,
    );
    const merged: SharedClientPreferences = {
      ...patched,
      updatedAtMs: Math.max(
        Date.now(),
        patched.updatedAtMs || 0,
        authoritativeSharedPreferences.updatedAtMs + 1,
      ),
    };
    authoritativeSharedPreferences = merged;
    serverDbRevision += 1;
    lastServerStateUpdatedAtMs = Date.now();
    saveSharedPreferencesToDisk(merged);
    socket.broadcast.emit('stagex:preferences_sync', merged);
  });

  socket.on(
    'stagex:set_hud_mode',
    (payload: { hudMode?: unknown }) => {
      if (!payload || typeof payload !== 'object') return;
      if (payload.hudMode !== undefined) {
        authoritativeHudMode = sanitizeHudMode(payload.hudMode);
      }
      broadcastHudModeState();
    },
  );

  socket.on('stagex:live_sync', (telemetry: import('../src/types/stagex').LiveGsiTelemetry) => {
    if (!telemetry || !telemetry.map || !telemetry.round) return;
    const stepped = stepTimeoutFromGsi(authoritativeTimeoutState, {
      phaseCountdownType: telemetry.round.phaseCountdownType,
      phaseEndsInSec: telemetry.round.phaseEndsInSec,
      ctTimeoutsRemaining: telemetry.map.ctTimeoutsRemaining,
      tTimeoutsRemaining: telemetry.map.tTimeoutsRemaining,
      ...resolveTimeoutTeamNames(),
      nowMs: Date.now(),
    });
    if (stepped.changed) {
      setAuthoritativeTimeoutState(stepped.state, false);
    }
    authoritativeManualLive = telemetry;
    updateFreezetimeClockAnchor(
      telemetry.round.phase,
      telemetry.round.phaseCountdownType,
      telemetry.round.phaseEndsInSec,
      Date.now(),
    );
    hasServerAuthoritativeState = true;

    const currentManualSide: TeamSide = authoritativeState.matchConfig?.teamASide === 'T' ? 'T' : 'CT';
    const sockTeamA = (authoritativeState.teams ?? []).find((t) => t.id === authoritativeState.matchConfig?.teamAId);
    const sockTeamB = (authoritativeState.teams ?? []).find((t) => t.id === authoritativeState.matchConfig?.teamBId);
    const autoSwap = evaluateAutoSideSwap(autoSideSwapTracker, {
      mapName: telemetry.map.name,
      mapPhase: telemetry.map.phase,
      roundPhase: telemetry.round.phase,
      round: telemetry.map.round ?? 0,
      ctScore: telemetry.map.ctScore ?? 0,
      tScore: telemetry.map.tScore ?? 0,
      halftimeFormat: authoritativeState.audioConfig?.halftimeFormat,
      currentTeamASide: currentManualSide,
      teamAId: authoritativeState.matchConfig?.teamAId,
      teamBId: authoritativeState.matchConfig?.teamBId,
      teamAName: sockTeamA?.name,
      teamAShortName: sockTeamA?.shortName,
      teamBName: sockTeamB?.name,
      teamBShortName: sockTeamB?.shortName,
      ctTeamName: telemetry.map.ctTeamName,
      tTeamName: telemetry.map.tTeamName,
      players: authoritativeState.players,
      livePlayers: telemetry.players,
    });
    autoSideSwapTracker = autoSwap.tracker;
    if (autoSwap.swapped) {
      authoritativeState = db.syncState({
        ...authoritativeState,
        matchConfig: {
          ...authoritativeState.matchConfig,
          teamASide: autoSwap.nextTeamASide,
        },
      });
      io.emit('stagex:sync', authoritativeState);
    }

    writePersistedEnvelope();
    socket.broadcast.emit('stagex:live_sync', telemetry);
    runServerPhaseAudioAutomation(Date.now(), true);
  });

  socket.on('stagex:timeout_command', (command: TacticalTimeoutCommand) => {
    if (!command || typeof command.type !== 'string') return;
    const next = applyTimeoutCommand(
      authoritativeTimeoutState,
      command,
      resolveTimeoutTeamNames(),
      Date.now(),
    );
    setAuthoritativeTimeoutState(next, true);
  });

  socket.on('stagex:map_win_trigger', () => {
    triggerServerManualMapWin(Date.now());
  });

  socket.on('stagex:audio_command', (command: BroadcastAudioCommand) => {
    if (!command || typeof command.type !== 'string') return;
    lastAudioCommand = command;
    clearPendingAutoFadeOutTimer();
    if (command.type === 'STOP' && authoritativeState.audioConfig.isPlaying) {
      const stoppedSnapshot: StageXDatabaseSnapshot = {
        ...authoritativeState,
        audioConfig: {
          ...authoritativeState.audioConfig,
          isPlaying: false,
        },
      };
      authoritativeState = db.syncState(stoppedSnapshot);
      writePersistedEnvelope();
      io.emit('stagex:sync', authoritativeState);
    }
    if (command.type === 'FADE_OUT_STOP') {
      const expectedTriggeredAt = command.triggeredAtMs;
      const stopDelayMs = Math.max(250, (command.fadeDurationMs ?? 2000) + 100);
      pendingAutoFadeOutStopTimer = setTimeout(() => {
        pendingAutoFadeOutStopTimer = null;
        if (
          lastAudioCommand?.triggeredAtMs === expectedTriggeredAt &&
          authoritativeState.audioConfig.isPlaying
        ) {
          const stoppedSnapshot: StageXDatabaseSnapshot = {
            ...authoritativeState,
            audioConfig: {
              ...authoritativeState.audioConfig,
              isPlaying: false,
            },
          };
          authoritativeState = db.syncState(stoppedSnapshot);
          writePersistedEnvelope();
          io.emit('stagex:sync', authoritativeState);
        }
      }, stopDelayMs);
    }
    socket.broadcast.emit('stagex:audio_command', command);
  });

  socket.on('stagex:audio_ended', (payload: { trackId?: string; category?: string }) => {
    if (!payload || typeof payload !== 'object') return;
    if (!authoritativeState.audioConfig.isPlaying) return;
    const matchesTrack =
      !payload.trackId || authoritativeState.audioConfig.currentTrackId === payload.trackId;
    const matchesStartRound =
      payload.category === 'START_ROUND' &&
      authoritativeState.audioConfig.activeCategory === 'START_ROUND';
    if (!matchesTrack && !matchesStartRound) return;

    clearPendingAutoFadeOutTimer();
    const stoppedSnapshot: StageXDatabaseSnapshot = {
      ...authoritativeState,
      audioConfig: {
        ...authoritativeState.audioConfig,
        isPlaying: false,
      },
    };
    authoritativeState = db.syncState(stoppedSnapshot);
    writePersistedEnvelope();
    io.emit('stagex:sync', authoritativeState);
  });

  socket.on('stagex:stinger_command', (command: BroadcastStingerCommand) => {
    if (!command || typeof command.action !== 'string') return;
    if (typeof command.mediaUrl === 'string' && /^blob:/i.test(command.mediaUrl.trim())) {
      return;
    }
    lastStingerCommand = command;
    socket.broadcast.emit('stagex:stinger_command', command);
  });

  socket.on('stagex:broll_advance', (action: BrollAdvanceAction) => {
    if (!action || typeof action !== 'object') return;
    processServerBrollAdvance(action);
  });

  socket.on('stagex:force_sync', (snapshot?: StageXDatabaseSnapshot) => {
    if (snapshot && Array.isArray(snapshot.teams) && Array.isArray(snapshot.players)) {
      persistAndBroadcastSnapshot(snapshot);
    } else {
      io.emit('stagex:sync', authoritativeState);
    }
    if (authoritativeManualLive && !cache.lastPayload) {
      io.emit('stagex:live_sync', authoritativeManualLive);
    }
    io.emit('stagex:match_history', authoritativeMatchHistory);
    io.emit('stagex:timeout_sync', authoritativeTimeoutState);
    io.emit('stagex:force_refresh', { triggeredAtMs: Date.now() });
  });

  const joinedVetoRooms = new Set<string>();

  socket.on('stagex:veto_join', (payload: { roomId?: string; role?: WebVetoRole }) => {
    const rawId = payload?.roomId;
    if (!isValidWebVetoRoomId(rawId)) return;
    const roomId = rawId.trim();
    const role: WebVetoRole =
      payload?.role === 'TEAM_A' || payload?.role === 'TEAM_B' || payload?.role === 'OPERATOR'
        ? payload.role
        : 'SPECTATOR';

    socket.join(`veto-room:${roomId}`);
    joinedVetoRooms.add(roomId);
    let peers = webVetoPresenceByRoom.get(roomId);
    if (!peers) {
      peers = new Map<string, WebVetoRole>();
      webVetoPresenceByRoom.set(roomId, peers);
    }
    peers.set(socket.id, role);
    broadcastWebVetoPresence(roomId);

    const existingRoom = webVetoRooms.get(roomId);
    if (existingRoom) {
      socket.emit('stagex:veto_room_sync', { roomId, room: existingRoom });
    }
  });

  socket.on('stagex:veto_leave', (payload: { roomId?: string }) => {
    const rawId = payload?.roomId;
    if (!isValidWebVetoRoomId(rawId)) return;
    const roomId = rawId.trim();
    socket.leave(`veto-room:${roomId}`);
    joinedVetoRooms.delete(roomId);
    const peers = webVetoPresenceByRoom.get(roomId);
    if (peers) {
      peers.delete(socket.id);
      if (peers.size === 0) {
        webVetoPresenceByRoom.delete(roomId);
      }
    }
    broadcastWebVetoPresence(roomId);
  });

  socket.on('disconnect', (reason) => {
    connectedClientsMap.delete(socket.id);
    emitClientStats();
    for (const roomId of joinedVetoRooms) {
      const peers = webVetoPresenceByRoom.get(roomId);
      if (peers) {
        peers.delete(socket.id);
        if (peers.size === 0) {
          webVetoPresenceByRoom.delete(roomId);
        }
      }
      broadcastWebVetoPresence(roomId);
    }
    joinedVetoRooms.clear();
    console.log(`[StageX GSI Bridge] Broadcast client disconnected: ${socket.id} (${reason})`);
  });
});

// Ensure static routes resolve to public/uploads and public/icons cleanly

let companionServerRef: http.Server | null = null;

function startCompanionGsiPort(companionPort: number) {
  if (companionPort === PORT) return;
  const companionApp = express();
  companionApp.use(cors({ origin: '*' }));
  companionApp.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.method === 'POST' && !req.headers['content-type']) {
      req.headers['content-type'] = 'application/json';
    }
    next();
  });
  companionApp.use(
    express.json({
      limit: '4mb',
      type: ['application/json', 'application/*+json', 'text/plain'],
    }),
  );
  companionApp.post('/gsi', (req: Request, res: Response) => {
    processIncomingGsi(req, res, companionPort);
  });
  companionApp.post('/', (req: Request, res: Response) => {
    processIncomingGsi(req, res, companionPort);
  });
  companionApp.post('/command', (req: Request, res: Response) => {
    void handleCs2CommandRequest(req, res);
  });
  companionApp.post('/api/command/batch', (req: Request, res: Response) => {
    void handleCommandBatchRequest(req, res);
  });
  companionApp.get('/api/command/status', (req: Request, res: Response) => {
    void handleCommandStatusRequest(req, res);
  });
  companionApp.post('/api/command/config', (req: Request, res: Response) => {
    handleCommandConfigRequest(req, res);
  });
  companionApp.post('/api/command/netcon-test', (req: Request, res: Response) => {
    void handleNetconTestRequest(req, res);
  });
  companionApp.post('/api/command/rcon-test', (req: Request, res: Response) => {
    void handleRconTestRequest(req, res);
  });
  companionApp.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'stagex-gsi-companion-bridge',
      port: companionPort,
      primaryPort: PORT,
      gameSource: resolveActiveDetectedGameSource(),
      lastPacketMs: cache.lastUpdatedMs,
    });
  });

  const companionServer = http.createServer({ noDelay: true }, companionApp);
  companionServerRef = companionServer;
  mirvBridge.attachToHttpServer(companionServer, '/mirv');
  companionServer.keepAliveTimeout = 65000;
  companionServer.headersTimeout = 66000;
  companionServer.on('connection', (tcpSocket) => {
    tcpSocket.setNoDelay(true);
    tcpSocket.setKeepAlive(true, 5000);
  });
  companionServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(
        `[StageX GSI Bridge] Companion port ${companionPort} is already in use; continuing on primary port ${PORT}.`,
      );
      return;
    }
    console.warn(`[StageX GSI Bridge] Companion listener error on ${companionPort}:`, err.message);
  });
  companionServer.listen(companionPort, '0.0.0.0', () => {
    console.log(
      `[StageX GSI Bridge] Companion GSI listener active on http://127.0.0.1:${companionPort}/gsi · MIRV WebSocket on ws://127.0.0.1:${companionPort}/mirv`,
    );
  });
}

function isCloudProductionRuntime(isDevMode: boolean): boolean {
  if (process.env.STAGEX_DESKTOP === '1') return false;
  return Boolean(
    process.env.K_SERVICE ||
      process.env.K_REVISION ||
      process.env.K_CONFIGURATION ||
      process.env.CLOUD_RUN_JOB ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.RAILWAY_ENVIRONMENT ||
      process.env.RAILWAY_PROJECT_ID ||
      process.env.RENDER ||
      process.env.RENDER_EXTERNAL_URL ||
      (!isDevMode && process.env.NODE_ENV === 'production'),
  );
}

process.on('unhandledRejection', (reason) => {
  console.warn('[StageX Server] Unhandled promise rejection:', reason);
});

let shuttingDown = false;
function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[StageX Server] Shutting down (${signal})...`);
  try {
    clearInterval(killfeedMaintenanceTimer);
    consoleLogTailer.stop();
    mirvBridge.close();
    cs2CommandBridge.clearStartupTimers();
  } catch {
    // ignore
  }
  try {
    io.close();
  } catch {
    // ignore
  }
  try {
    companionServerRef?.close();
  } catch {
    // ignore
  }
  try {
    httpServer.close(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    });
  } catch {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  }
  setTimeout(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  }, 1200).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

async function startServer() {
  const isDevMode = process.argv.includes('--dev');
  const isCloudRuntime = isCloudProductionRuntime(isDevMode);
  const distDir = path.resolve(APP_ROOT, 'dist');
  const distIndexHtml = path.join(distDir, 'index.html');

  if (isDevMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distIndexHtml)) {
    app.use(express.static(distDir));
    app.use(express.static(publicDir, { index: false }));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (
        req.path === '/api' ||
        req.path.startsWith('/api/') ||
        req.path === '/command' ||
        req.path === '/gsi' ||
        req.path.startsWith('/gsi/') ||
        req.path.startsWith('/uploads/') ||
        req.path.startsWith('/icons/') ||
        req.path.startsWith('/mapicons/') ||
        req.path.startsWith('/mapscreenshot/') ||
        req.path.startsWith('/csgomapscreenshots/') ||
        req.path.startsWith('/minimaps/') ||
        req.path.startsWith('/docs/') ||
        req.path.startsWith('/bghud/') ||
        req.path === '/sx.png' ||
        req.path === '/favicon.ico' ||
        req.path === '/scenebg.png' ||
        req.path === '/blinded.svg' ||
        req.path === '/nothing.png' ||
        req.path === '/stained-glass-bg.jpg' ||
        req.path === '/stinger.mp3' ||
        req.path === '/timeout01.mp3' ||
        req.path === '/timeout02.mp3' ||
        req.path === '/timeout03.mp3' ||
        req.path === '/GAMEON.mp4' ||
        req.path === '/firevfx.mp4' ||
        req.path === '/fire.mp4' ||
        req.path === '/smoke.mp4' ||
        req.path === '/health'
      ) {
        next();
        return;
      }
      res.sendFile(distIndexHtml);
    });
  } else {
    app.get('/', (_req: Request, res: Response) => {
      res.status(200).json({
        ok: true,
        service: 'stagex-gsi-bridge',
        status: 'ready',
      });
    });
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`[StageX Server] HTTP listener error on ${HOST}:${PORT}:`, err);
    process.exitCode = 1;
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`[StageX Server] Listening on http://${HOST}:${PORT}`);
    console.log(`[StageX GSI Bridge] CS2/CS:GO POST /gsi ready at /gsi (CORS: *)`);
    const bridgeStatus = cs2CommandBridge.getStatus();
    console.log(
      `[StageX NetCon Bridge] POST /command ready -> netcon://${bridgeStatus.netconHost}:${bridgeStatus.netconPort}`,
    );
    console.log(`[StageX GSI Bridge] SQLite state API active at /api/state`);
    console.log(`[StageX GSI Bridge] Socket.io relay active on port ${PORT} · MIRV WebSocket on ws://127.0.0.1:${PORT}/mirv`);
    if (isDevMode || fs.existsSync(distIndexHtml)) {
      console.log(`[StageX App] HUD Manager: /manager (or /director) · OBS HUD: /hud?obs=true`);
    }
    setTimeout(() => {
      void ensureDefaultOnFireVideoCached(isCloudRuntime);
    }, 1500);
  });

  if (!isCloudRuntime) {
    startCompanionGsiPort(3001);
  }
}

void startServer();
