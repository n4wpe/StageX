import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  AudioDirectorConfig,
  AutoDirectorRules,
  BreakTimerState,
  BroadcastAudioCommand,
  BroadcastClientStats,
  BroadcastScene,
  BroadcastStingerCommand,
  BrollLoopMode,
  BrollPlaylistItem,
  FixtureItem,
  FixturesSceneConfig,
  ForfeitWinnerSlot,
  GsiDebugLogEntry,
  GsiGameSource,
  HudMode,
  KillfeedEvent,
  KillfeedIngestConfig,
  KillfeedServiceStatus,
  LiveGsiTelemetry,
  LiveMatchPlayerLedger,
  MatchConfig,
  MatchHistoryDatabase,
  MusicCategoryDefinition,
  MusicCategoryId,
  MusicTrack,
  OverlayFlags,
  PlayerMetadata,
  RawCs2GsiPayload,
  SceneSettings,
  SocketStatus,
  StageXDatabaseSnapshot,
  StageXState,
  TacticalTimeoutState,
  TeamMetadata,
  TeamSide,
  TimeoutCallingSide,
  TournamentBranding,
  TournamentConfig,
  TournamentGroup,
  TournamentProfileMode,
  TournamentProfileRecord,
  TournamentProfilesPayload,
  TournamentProfileSummary,
  VetoStep,
  WebVetoPresenceState,
  WebVetoPublishedSession,
  WebVetoRoomState,
} from '../types/stagex';
import type { DemoAnalysisProgress, DirectorTimeline } from '../types/directorTimeline';
import type { ObsReplayStatus } from '../services/obsReplayClient';
import {
  buildTournamentProfileSnapshot,
  cloneSnapshotDeep,
  createTournamentProfileId,
  summarizeTournamentProfile,
} from '../utils/tournamentProfileLogic';
import { saveHlaeConfig } from '../services/hlaeClient';
import { updateCommandBridgeConfig } from '../services/cs2CommandClient';
import {
  vetoSyncService,
  resolvePublicVetoBaseUrl,
  type VetoRoomSubscriptionHandle,
  type VetoSyncTransportMode,
} from '../services/vetoSyncService';
import {
  convertWebVetoRoomToStageXVetoSteps,
  createEmptyPresenceState,
  createWebVetoRoom,
  resolveFirstPlayableMapFromRoom,
} from '../utils/webVetoEngine';
import { normalizeChromaKeyConfig } from '../utils/chromaKey';
import { normalizeHudThemeConfig } from '../utils/hudTheme';
import { normalizeHudFontsConfig } from '../utils/hudFonts';
import {
  applyBrollAdvanceAction,
  applyBrollSelectAction,
  hasBrollPatchField,
  nextMonotonicBrollVersion,
  resolveActiveBrollClip,
  resolveBrollLoopMode,
  type BrollAdvanceAction,
} from '../utils/brollPlaybackLogic';
import {
  evaluateSeriesClinch,
  resolvePostGameWinnerScene,
} from '../utils/seriesWinnerLogic';
import { shouldAutoHideDynamicScene } from '../utils/sceneComposerEngine';
import {
  createInitialLiveTelemetry,
  DEFAULT_ACTIVE_7_MAPS,
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_AUTO_DIRECTOR,
  DEFAULT_BRANDING,
  DEFAULT_BREAK_TIMER,
  DEFAULT_FIXTURES,
  DEFAULT_FIXTURES_SCENE,
  DEFAULT_HUD_MODE,
  DEFAULT_MATCH_CONFIG,
  DEFAULT_ON_FIRE_VIDEO_FILENAME,
  DEFAULT_ON_FIRE_VIDEO_URL,
  DEFAULT_OVERLAY_FLAGS,
  DEFAULT_PLAYERS,
  DEFAULT_SCENE_SETTINGS,
  DEFAULT_TEAMS,
  DEFAULT_TOURNAMENT,
  DEFAULT_FORFEIT_LABEL,
  ensureBuiltInStartRoundTracks,
  isBuiltInMusicCategoryId,
  isBuiltInTimeoutTrack,
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  normalizeMusicCategories,
  resolveEffectiveMusicCategories,
  resolveMasterHudBgUrlWithDefaultMigration,
  resolveOnFireChromaKeyWithBuiltinUpgrade,
  sanitizeFixturesSceneConfig,
  sanitizeOverlayFlags,
  sanitizeSceneSettings,
} from '../utils/defaultData';
import {
  createEmptyMatchHistoryDatabase,
  sanitizeMatchHistoryDatabase,
  syncSeriesAndVetoToMatchHistory,
} from '../utils/matchHistoryTracker';
import {
  applyVetoStepDefaultWin,
  buildDefaultVetoPreset,
  remapVetoStepsForTeams,
} from '../utils/mapVetoLogic';
import {
  bundleSnapshotUploadedFilesInBrowser,
  uploadAssetToServer,
} from '../utils/mediaUpload';
import {
  clearAllMediaBlobs,
  deleteMediaBlob,
} from '../utils/mediaStorage';
import {
  advanceLiveLedgerFromTelemetry,
  applyExclusiveLiveVetoStep,
  applyTeamUpsert,
  buildAutoSideSwapHalfKey,
  buildExportTournamentDb,
  buildGsiDebugEntry,
  clampHostTimescale,
  type AutoSideSwapTrackerState,
  type ComputedGsiPlayerStats,
  computeBreakRemainingSeconds,
  computeLiveKastPercent,
  computeLivePlayerRating,
  type ConsecutiveWinTrackerState,
  countImportedDbSummary,
  createInitialAutoSideSwapTracker,
  createInitialConsecutiveWinTracker,
  createInitialMapEndSeriesTracker,
  createLedgerSeedFromLive,
  createRoundRegressionGuardState,
  deriveDefaultTeamShortName,
  normalizeTeamMetadata,
  type TeamUpsertPreviousRef,
  detectGsiGameVersion,
  evaluateAutoDirector,
  evaluateAutoSideSwap,
  evaluateGsiRoundProgression,
  extractBundledFilesFromRawImport,
  type HlaeTargetGameSetting,
  type ImportedDbCounts,
  type MapEndSeriesTrackerState,
  mergeGsiStatsIntoPlayers,
  mergeIncomingBranding,
  normalizeAiTournamentBlueprint,
  normalizeSponsorRotationIntervalMs,
  normalizeStingerCutPointMs,
  parseImportedTournamentDb,
  parseRawGsiPayload,
  purgeLegacySeedEntries,
  type RawAiTournamentBlueprint,
  reorderVetoSteps,
  resetPlayersGsiStats,
  resolveCanonicalCompletedRounds,
  resolveForfeitSeriesScores,
  resolveMapScreenshotGameVersion,
  resolveTopSignatureWeapon,
  resolveWinnerModeForGameOver,
  syncActiveFixtureWithSeriesScores,
  syncVetoStepsWithLiveGsi,
  sanitizeBroadcastScene,
  sanitizeHudMode,
  sanitizeSponsorLogos,
  type ScreenshotGameVersion,
  selectNextMusicTrack,
  sortMapIdsAlphabetically,
  stepConsecutiveWinTracker,
  stepMapEndSeriesTracker,
} from '../utils/stagexLogic';
import {
  advanceRoundDamageTracker,
  buildNormalizedHudState,
  createInitialRoundDamageTracker,
  type NormalizedHudState,
  type RoundDamageTracker,
} from '../utils/gsiDataHandler';
import {
  parseAndPlanCsvRosterImport,
  type CsvImportMode,
  type CsvRosterImportResult,
} from '../utils/csvRosterImport';
import {
  deduplicatePlayersByName,
  upsertPlayerWithNameMerge,
  upsertPlayersBatchWithNameMerge,
} from '../utils/playerMatcher';
import {
  DEFAULT_VDO_NINJA_ROOM,
  ensureNewPlayerVdoNinjaUrl,
  ensureNewPlayersBatchVdoNinjaUrls,
} from '../utils/vdoNinja';
import {
  advanceTimeoutCarouselTick,
  applyTimeoutCommand,
  computeTimeoutRemainingSec,
  createInitialTacticalTimeoutState,
  type TacticalTimeoutCommand,
} from '../utils/tacticalTimeoutLogic';
import {
  scheduleUnthrottledTimeout,
  subscribeUnthrottledInterval,
} from '../utils/unthrottledTicker';
import {
  AUTO_CROSSFADE_OUT_DURATION_MS,
  AUTO_FADE_IN_DURATION_MS,
  AUTO_WINNER_SCENE_DELAY_MS,
  buildBroadcastAudioCommand,
  createInitialPhaseAudioTracker,
  evaluatePhaseAudioTransition,
  isMapWinnerDeclared,
  resolveMusicTrackMetadata,
  selectTrackForPhaseAutoPlay,
  type PhaseAudioTrackerState,
} from '../utils/phaseAudioAutomation';
import {
  loadMatchHistoryMirrorFromIndexedDb,
  loadSnapshotMirrorFromIndexedDb,
  saveMatchHistoryMirrorToIndexedDb,
  saveSnapshotMirrorToIndexedDb,
  shouldBootstrapServerFromClient,
} from '../utils/clientDbMirror';
import {
  broadcastSharedPreferences,
  loadSharedPreferencesFromIndexedDb,
  loadSharedPreferencesFromStorage,
  mergeSharedClientPreferencesPatch,
  sanitizeSharedClientPreferences,
  saveSharedPreferencesToIndexedDb,
  saveSharedPreferencesToStorage,
  subscribeSharedPreferencesBroadcast,
  type SharedClientPreferences,
} from '../utils/clientPreferences';

const STORAGE_KEYS = {
  TOURNAMENT: 'stagex_tournament_v2',
  TEAMS: 'stagex_teams_v2',
  PLAYERS: 'stagex_players_v2',
  FIXTURES: 'stagex_fixtures_v2',
  ACTIVE_FIXTURE: 'stagex_active_fixture_v2',
  MATCH_CONFIG: 'stagex_match_config_v2',
  OVERLAY_FLAGS: 'stagex_overlay_flags_v2',
  BRANDING: 'stagex_branding_v2',
  AUTO_DIRECTOR: 'stagex_auto_director_v2',
  ACTIVE_SCENE: 'stagex_active_scene_v2',
  BREAK_TIMER: 'stagex_break_timer_v2',
  SCENE_SETTINGS: 'stagex_scene_settings_v2',
  FIXTURES_SCENE: 'stagex_fixtures_scene_v1',
  AUDIO_CONFIG: 'stagex_audio_config_v2',
  AUTO_SYNC_LIVE_STATS: 'stagex_auto_sync_live_stats_v1',
  MATCH_HISTORY: 'stagex_match_history_v1',
  WEB_VETO_SESSION: 'stagex_web_veto_session_v1',
  TOURNAMENT_PROFILES: 'stagex_tournament_profiles_v1',
  ACTIVE_PROFILE_ID: 'stagex_active_profile_id_v1',
};

const LEGACY_CLEAN_SLATE_KEY = 'stagex_clean_slate_v3';
const LEGACY_SEED_TEAM_IDS = new Set([
  'team-vgd',
  'team-nsf',
  'team-apx',
  'team-irl',
  'team-slr',
  'team-cwl',
  'team-phn',
  'team-znt',
]);
const LEGACY_SEED_FIXTURE_IDS = new Set([
  'fix-grp-1',
  'fix-grp-2',
  'fix-grp-3',
  'fix-active-match',
  'fix-sf-1',
  'fix-gf-1',
]);

let legacyPurgeExecuted = false;

function purgeLegacySeedStorageOnce(): void {
  if (legacyPurgeExecuted || typeof window === 'undefined') return;
  legacyPurgeExecuted = true;
  try {
    if (window.localStorage.getItem(LEGACY_CLEAN_SLATE_KEY) === '1') return;

    const rawTeams = window.localStorage.getItem(STORAGE_KEYS.TEAMS);
    if (rawTeams) {
      const parsedTeams = JSON.parse(rawTeams);
      if (Array.isArray(parsedTeams)) {
        const filteredTeams = parsedTeams.filter(
          (t: { id?: string }) => !t?.id || !LEGACY_SEED_TEAM_IDS.has(t.id),
        );
        if (filteredTeams.length !== parsedTeams.length) {
          window.localStorage.setItem(STORAGE_KEYS.TEAMS, JSON.stringify(filteredTeams));
        }
      }
    }

    const rawPlayers = window.localStorage.getItem(STORAGE_KEYS.PLAYERS);
    if (rawPlayers) {
      const parsedPlayers = JSON.parse(rawPlayers);
      if (Array.isArray(parsedPlayers)) {
        const filteredPlayers = parsedPlayers.filter(
          (p: { teamId?: string }) => !p?.teamId || !LEGACY_SEED_TEAM_IDS.has(p.teamId),
        );
        if (filteredPlayers.length !== parsedPlayers.length) {
          window.localStorage.setItem(STORAGE_KEYS.PLAYERS, JSON.stringify(filteredPlayers));
        }
      }
    }

    const rawFixtures = window.localStorage.getItem(STORAGE_KEYS.FIXTURES);
    if (rawFixtures) {
      const parsedFixtures = JSON.parse(rawFixtures);
      if (Array.isArray(parsedFixtures)) {
        const filteredFixtures = parsedFixtures.filter(
          (f: { id?: string; teamAId?: string; teamBId?: string }) =>
            !LEGACY_SEED_FIXTURE_IDS.has(f?.id ?? '') &&
            !LEGACY_SEED_TEAM_IDS.has(f?.teamAId ?? '') &&
            !LEGACY_SEED_TEAM_IDS.has(f?.teamBId ?? ''),
        );
        if (filteredFixtures.length !== parsedFixtures.length) {
          window.localStorage.setItem(STORAGE_KEYS.FIXTURES, JSON.stringify(filteredFixtures));
        }
      }
    }

    const rawActiveFixture = window.localStorage.getItem(STORAGE_KEYS.ACTIVE_FIXTURE);
    if (rawActiveFixture) {
      const parsedActive = JSON.parse(rawActiveFixture);
      if (typeof parsedActive === 'string' && LEGACY_SEED_FIXTURE_IDS.has(parsedActive)) {
        window.localStorage.setItem(STORAGE_KEYS.ACTIVE_FIXTURE, JSON.stringify(null));
      }
    }

    const rawMatchConfig = window.localStorage.getItem(STORAGE_KEYS.MATCH_CONFIG);
    if (rawMatchConfig) {
      const parsedConfig = JSON.parse(rawMatchConfig) as Partial<MatchConfig>;
      if (
        LEGACY_SEED_TEAM_IDS.has(parsedConfig?.teamAId ?? '') ||
        LEGACY_SEED_TEAM_IDS.has(parsedConfig?.teamBId ?? '')
      ) {
        window.localStorage.setItem(STORAGE_KEYS.MATCH_CONFIG, JSON.stringify(DEFAULT_MATCH_CONFIG));
      }
    }

    const rawTournament = window.localStorage.getItem(STORAGE_KEYS.TOURNAMENT);
    if (rawTournament) {
      const parsedTournament = JSON.parse(rawTournament) as Partial<TournamentConfig>;
      if (parsedTournament?.id === 'stagex-main-event') {
        window.localStorage.setItem(STORAGE_KEYS.TOURNAMENT, JSON.stringify(DEFAULT_TOURNAMENT));
      }
    }

    window.localStorage.setItem(LEGACY_CLEAN_SLATE_KEY, '1');
  } catch {
    // Ignore storage access errors
  }
}

function loadFromStorage<T>(key: string, fallback: T): T {
  purgeLegacySeedStorageOnce();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadTournamentFromStorage(): TournamentConfig {
  const stored = loadFromStorage<Partial<TournamentConfig>>(STORAGE_KEYS.TOURNAMENT, {});
  const groups = Array.isArray(stored.groups) ? stored.groups : DEFAULT_TOURNAMENT.groups;
  return {
    ...DEFAULT_TOURNAMENT,
    ...stored,
    groups,
  };
}

function loadBrandingFromStorage(): TournamentBranding {
  const stored = loadFromStorage<Partial<TournamentBranding>>(STORAGE_KEYS.BRANDING, {});
  const merged = { ...DEFAULT_BRANDING, ...stored };
  const cleanPlaylist = Array.isArray(merged.brollPlaylist)
    ? merged.brollPlaylist.filter(
        (item) => item && typeof item.url === 'string' && !item.url.startsWith('blob:'),
      )
    : [];
  const activeIdx =
    cleanPlaylist.length > 0
      ? Math.min(Math.max(0, merged.brollActiveIndex ?? 0), cleanPlaylist.length - 1)
      : 0;
  if (merged.brollVideoUrl.startsWith('blob:')) {
    merged.brollVideoUrl = cleanPlaylist[activeIdx]?.url ?? '';
    merged.brollFileName = cleanPlaylist[activeIdx]?.fileName ?? '';
  }
  const cleanSponsorLogos = sanitizeSponsorLogos(merged.sponsorLogos);
  merged.sponsorLogos = cleanSponsorLogos;
  if (cleanSponsorLogos.length > 0 && !merged.sponsorLogoUrl) {
    merged.sponsorLogoUrl = cleanSponsorLogos[0].logoUrl;
  }
  merged.sponsorRotationIntervalMs = normalizeSponsorRotationIntervalMs(
    merged.sponsorRotationIntervalMs,
  );
  merged.brollPlaylist = cleanPlaylist;
  merged.brollActiveIndex = activeIdx;
  merged.onFireYoutubeUrl =
    typeof merged.onFireYoutubeUrl === 'string' && merged.onFireYoutubeUrl.trim()
      ? merged.onFireYoutubeUrl.trim()
      : DEFAULT_BRANDING.onFireYoutubeUrl;
  const storedOnFireUrl =
    typeof merged.onFireVideoUrl === 'string' && !merged.onFireVideoUrl.trim().startsWith('blob:')
      ? merged.onFireVideoUrl.trim()
      : '';
  merged.onFireVideoUrl = storedOnFireUrl || DEFAULT_ON_FIRE_VIDEO_URL;
  merged.onFireVideoFileName = storedOnFireUrl
    ? (merged.onFireVideoFileName ?? '').trim() || DEFAULT_ON_FIRE_VIDEO_FILENAME
    : DEFAULT_ON_FIRE_VIDEO_FILENAME;
  merged.onFireChromaKey = normalizeChromaKeyConfig(
    resolveOnFireChromaKeyWithBuiltinUpgrade(merged.onFireChromaKey, merged.onFireVideoUrl),
    true,
  );
  merged.masterHudBgUrl = resolveMasterHudBgUrlWithDefaultMigration(merged.masterHudBgUrl);
  merged.hudTheme = normalizeHudThemeConfig(merged.hudTheme);
  merged.hudFonts = normalizeHudFontsConfig(merged.hudFonts);
  return merged;
}

function loadBreakTimerFromStorage(): BreakTimerState {
  const stored = loadFromStorage<Partial<BreakTimerState> & { remainingSeconds?: number }>(
    STORAGE_KEYS.BREAK_TIMER,
    {},
  );
  const pausedRemaining =
    typeof stored.pausedRemainingSeconds === 'number'
      ? stored.pausedRemainingSeconds
      : typeof stored.remainingSeconds === 'number'
      ? stored.remainingSeconds
      : DEFAULT_BREAK_TIMER.pausedRemainingSeconds;

  return {
    ...DEFAULT_BREAK_TIMER,
    ...stored,
    pausedRemainingSeconds: pausedRemaining,
    startedAtMs: typeof stored.startedAtMs === 'number' ? stored.startedAtMs : null,
    sceneMode:
      stored.sceneMode === 'BREAK' || stored.sceneMode === 'TECH_BREAK'
        ? stored.sceneMode
        : 'START',
    trackName:
      typeof stored.trackName === 'string' && stored.trackName.trim().length > 0
        ? stored.trackName
        : DEFAULT_BREAK_TIMER.trackName,
    trackAuthor:
      typeof stored.trackAuthor === 'string' && stored.trackAuthor.trim().length > 0
        ? stored.trackAuthor
        : DEFAULT_BREAK_TIMER.trackAuthor,
    rotatingHeadlines:
      Array.isArray(stored.rotatingHeadlines) && stored.rotatingHeadlines.length > 0
        ? stored.rotatingHeadlines
        : DEFAULT_BREAK_TIMER.rotatingHeadlines,
    tickerItems: Array.isArray(stored.tickerItems)
      ? stored.tickerItems
      : DEFAULT_BREAK_TIMER.tickerItems,
    showTodayFixtures:
      typeof stored.showTodayFixtures === 'boolean'
        ? stored.showTodayFixtures
        : DEFAULT_BREAK_TIMER.showTodayFixtures,
    showNowPlaying:
      typeof stored.showNowPlaying === 'boolean'
        ? stored.showNowPlaying
        : DEFAULT_BREAK_TIMER.showNowPlaying,
  };
}

function loadSceneSettingsFromStorage(): SceneSettings {
  const stored = loadFromStorage<Partial<SceneSettings>>(STORAGE_KEYS.SCENE_SETTINGS, {});
  return sanitizeSceneSettings(stored);
}

function loadFixturesSceneFromStorage(): FixturesSceneConfig {
  const stored = loadFromStorage<Partial<FixturesSceneConfig>>(STORAGE_KEYS.FIXTURES_SCENE, {});
  return sanitizeFixturesSceneConfig(stored);
}

function loadAudioConfigFromStorage(): AudioDirectorConfig {
  const stored = loadFromStorage<Partial<AudioDirectorConfig> & Record<string, unknown>>(
    STORAGE_KEYS.AUDIO_CONFIG,
    {},
  );
  const cleanedStored = { ...stored };
  delete cleanedStored.h2hVideoUrl;
  delete cleanedStored.h2hVideoFileName;
  delete cleanedStored.h2hVideoDurationSec;
  delete cleanedStored.h2hVideoHasAudio;
  delete cleanedStored.h2hChromaKey;
  delete cleanedStored.h2hStingerTriggerNonce;

  const tracks = Array.isArray(cleanedStored.tracks)
    ? cleanedStored.tracks.filter((t) => t && typeof t.url === 'string' && !t.url.startsWith('blob:'))
    : [];
  const stingerVideoUrl =
    typeof cleanedStored.stingerVideoUrl === 'string' &&
    !cleanedStored.stingerVideoUrl.startsWith('blob:')
      ? cleanedStored.stingerVideoUrl
      : '';

  return ensureBuiltInStartRoundTracks({
    ...DEFAULT_AUDIO_CONFIG,
    ...cleanedStored,
    tracks,
    stingerVideoUrl,
    stingerFileName: stingerVideoUrl ? cleanedStored.stingerFileName ?? '' : '',
    stingerDurationSec: stingerVideoUrl ? cleanedStored.stingerDurationSec ?? 0 : 0,
    stingerCutPointMs: normalizeStingerCutPointMs(cleanedStored.stingerCutPointMs),
    stingerChromaKey: normalizeChromaKeyConfig(cleanedStored.stingerChromaKey),
    isPlaying: false,
    autoPlayPhaseTracks:
      typeof stored.autoPlayPhaseTracks === 'boolean'
        ? stored.autoPlayPhaseTracks
        : DEFAULT_AUDIO_CONFIG.autoPlayPhaseTracks,
    muteLocalPreview:
      typeof stored.muteLocalPreview === 'boolean'
        ? stored.muteLocalPreview
        : DEFAULT_AUDIO_CONFIG.muteLocalPreview,
    categoryTrackCursor:
      stored.categoryTrackCursor && typeof stored.categoryTrackCursor === 'object'
        ? stored.categoryTrackCursor
        : {},
    pistolRoundAutoStinger:
      typeof stored.pistolRoundAutoStinger === 'boolean'
        ? stored.pistolRoundAutoStinger
        : DEFAULT_AUDIO_CONFIG.pistolRoundAutoStinger,
    pistolRoundStingerMode:
      stored.pistolRoundStingerMode === 'COUNTDOWN_SHOWTIME'
        ? 'COUNTDOWN_SHOWTIME'
        : DEFAULT_AUDIO_CONFIG.pistolRoundStingerMode,
    halftimeFormat:
      stored.halftimeFormat === 'CSGO_MR15' || stored.halftimeFormat === 'CS2_MR12'
        ? stored.halftimeFormat
        : DEFAULT_AUDIO_CONFIG.halftimeFormat,
  });
}

function saveToStorage<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

interface StageXContextValue extends StageXState {
  setSocketUrl: (url: string) => void;
  setActiveScene: (scene: BroadcastScene) => void;
  updateTournament: (patch: Partial<TournamentConfig>) => void;
  applyTournamentBlueprint: (blueprint: RawAiTournamentBlueprint) => void;
  addTournamentGroup: (name: string, advanceCount?: number) => void;
  updateTournamentGroup: (groupId: string, patch: Partial<TournamentGroup>) => void;
  deleteTournamentGroup: (groupId: string) => void;
  toggleTeamInGroup: (groupId: string, teamId: string) => void;
  upsertTeam: (team: TeamMetadata, previousRef?: TeamUpsertPreviousRef | null) => void;
  deleteTeam: (teamId: string) => void;
  clearAllTeams: () => void;
  upsertPlayer: (player: PlayerMetadata, previousSteamId64?: string) => void;
  upsertPlayersBatch: (players: PlayerMetadata[]) => void;
  importCsvRoster: (rawCsv: string, mode?: CsvImportMode) => Promise<CsvRosterImportResult>;
  deletePlayer: (steamId64: string) => void;
  clearAllPlayers: () => void;
  upsertFixture: (fixture: FixtureItem) => void;
  deleteFixture: (fixtureId: string) => void;
  activateFixtureForHud: (fixtureId: string) => void;
  updateMatchConfig: (patch: Partial<MatchConfig>) => void;
  setMatchForfeit: (forfeitWinner: ForfeitWinnerSlot, forfeitLabel?: string) => Promise<void>;
  setVetoStepDefaultWin: (
    stepId: string,
    defaultWinner: ForfeitWinnerSlot,
    defaultWinLabel?: string | null,
  ) => Promise<void>;
  setTeamWinStreak: (teamKey: 'A' | 'B', streak: number) => void;
  resetWinStreaks: () => void;
  resetMapScores: () => void;
  swapSides: () => void;
  updateVetoStep: (stepId: string, patch: Partial<VetoStep>) => void;
  addVetoStep: (step?: Partial<Omit<VetoStep, 'id'>>) => void;
  removeVetoStep: (stepId: string) => void;
  reorderVetoStep: (stepId: string, direction: 'UP' | 'DOWN') => void;
  resetVetoSteps: () => void;
  replayVetoAnimation: () => void;
  updateOverlayFlags: (patch: Partial<OverlayFlags>) => void;
  updateBranding: (patch: Partial<TournamentBranding>) => void;
  setBrollLocalFile: (file: File | null) => void;
  setBrollVideoUrl: (url: string) => void;
  addBrollFiles: (files: FileList | File[]) => void;
  addBrollUrl: (url: string, title?: string) => void;
  removeBrollItem: (id: string) => void;
  selectBrollIndex: (index: number) => void;
  selectBrollClip: (videoIdOrIndex: string | number) => void;
  nextBrollVideo: () => void;
  prevBrollVideo: () => void;
  advanceBrollClip: (action: BrollAdvanceAction) => void;
  setBrollLoopMode: (mode: BrollLoopMode) => void;
  toggleBrollShuffle: () => void;
  moveBrollItem: (index: number, direction: 'UP' | 'DOWN') => void;
  clearBrollPlaylist: () => void;
  updateAutoDirector: (patch: Partial<AutoDirectorRules>) => void;
  updateSceneSettings: (patch: Partial<SceneSettings>) => void;
  updateFixturesScene: (patch: Partial<FixturesSceneConfig>) => void;
  updateAudioConfig: (patch: Partial<AudioDirectorConfig>) => void;
  addMusicCategory: (label: string, scenes?: BroadcastScene[]) => MusicCategoryId;
  updateMusicCategory: (categoryId: MusicCategoryId, patch: Partial<MusicCategoryDefinition>) => void;
  deleteMusicCategory: (categoryId: MusicCategoryId) => void;
  toggleSceneForMusicCategory: (categoryId: MusicCategoryId, scene: BroadcastScene) => void;
  addMusicFiles: (
    category: MusicCategoryId,
    files: FileList | File[],
    defaults?: { trackName?: string; trackAuthor?: string },
  ) => void;
  addMusicUrl: (category: MusicCategoryId, title: string, url: string, trackName?: string, trackAuthor?: string) => void;
  updateMusicTrack: (trackId: string, patch: Partial<MusicTrack>, immediateSync?: boolean) => void;
  removeMusicTrack: (trackId: string) => void;
  selectMusicCategory: (category: MusicCategoryId, autoStart?: boolean) => void;
  playMusicTrack: (trackId: string) => void;
  toggleMusicPlayPause: () => void;
  playNextMusicTrack: () => void;
  notifyAudioTrackEnded: (trackId: string, category: MusicCategoryId) => void;
  triggerFadeOut2s: () => void;
  triggerManualMapWin: () => void;
  setStingerLocalFile: (file: File | null, detectedDurationSec?: number) => void;
  setStingerVideoUrl: (url: string) => void;
  triggerStingerNow: () => void;
  triggerFaceOffStinger: (seekToSec?: number) => void;
  triggerSceneWithStinger: (scene: BroadcastScene) => void;
  stopStingerAudio: (fadeOut?: boolean) => void;
  startBreakTimer: () => void;
  pauseBreakTimer: () => void;
  resetBreakTimer: (durationSeconds?: number) => void;
  updateBreakTimer: (patch: Partial<BreakTimerState>) => void;
  setFocusedPlayer: (steamId64: string) => void;
  updateLiveTelemetry: (updater: React.SetStateAction<LiveGsiTelemetry>) => void;
  subscribeLiveTelemetry: (listener: (next: LiveGsiTelemetry) => void) => () => void;
  clearGsiDebugLogs: () => void;
  liveLedger: Record<string, LiveMatchPlayerLedger>;
  latestGsiPlayerStats: Record<string, ComputedGsiPlayerStats>;
  autoSyncLiveStatsToDb: boolean;
  setAutoSyncLiveStatsToDb: (enabled: boolean) => void;
  commitLiveStatsToDb: () => number;
  resetLiveLedger: () => void;
  resetPlayerGsiStats: (steamId64?: string) => Promise<void>;
  saveAllSettingsNow: (
    overridePatch?: Partial<StageXDatabaseSnapshot>,
  ) => Promise<{ ok: boolean; savedAt: number }>;
  exportTournamentDbJson: () => StageXDatabaseSnapshot;
  exportFullTournamentBundleJson: () => Promise<{
    snapshot: StageXDatabaseSnapshot;
    bundledFileCount: number;
  }>;
  importTournamentDbJson: (rawJson: string) => Promise<{
    snapshot: StageXDatabaseSnapshot;
    counts: ImportedDbCounts;
    persistedToServer: boolean;
    restoredFilesCount: number;
  }>;
  resetAllToDefaults: () => Promise<void>;
  normalizedHud: NormalizedHudState;
  isMediaUploading: boolean;
  mediaUploadError: string | null;
  isServerHydrated: boolean;
  isObsMode: boolean;
  clientStats: BroadcastClientStats;
  forceRefreshNonce: number;
  forceSyncObs: () => Promise<{ ok: boolean; triggeredAtMs?: number }>;
  timeoutState: TacticalTimeoutState;
  lastAudioCommand: BroadcastAudioCommand | null;
  lastStingerCommand: BroadcastStingerCommand | null;
  triggerTacticalTimeout: (side: TimeoutCallingSide, durationSec?: number) => Promise<void>;
  stopTacticalTimeout: () => Promise<void>;
  setTimeoutCarouselSlide: (slideIndex: number) => Promise<void>;
  setRemainingTimeoutsCount: (ctCount: number, tCount: number, maxTimeouts?: number) => Promise<void>;
  matchHistory: MatchHistoryDatabase;
  exportMatchHistoryJson: () => MatchHistoryDatabase;
  importMatchHistoryJson: (rawJson: string) => Promise<{ ok: boolean; mapsCount: number; seriesCount: number }>;
  resetMatchHistory: () => Promise<void>;
  webVetoSession: WebVetoPublishedSession | null;
  webVetoRoom: WebVetoRoomState | null;
  webVetoPresence: WebVetoPresenceState;
  webVetoTransportMode: VetoSyncTransportMode;
  publishMatchToWebVeto: () => Promise<{ ok: boolean; session?: WebVetoPublishedSession; error?: string }>;
  resetPublishedWebVeto: () => Promise<{ ok: boolean; error?: string }>;
  triggerWebVetoCoinToss: () => Promise<{ ok: boolean; error?: string }>;
  tournamentProfiles: TournamentProfileSummary[];
  activeProfileId: string | null;
  isProfileActionBusy: boolean;
  refreshTournamentProfiles: () => Promise<TournamentProfilesPayload | null>;
  createTournamentProfile: (input: {
    name: string;
    description?: string;
    mode: TournamentProfileMode;
    activate?: boolean;
  }) => Promise<{ ok: boolean; profile?: TournamentProfileSummary; error?: string }>;
  switchTournamentProfile: (profileId: string) => Promise<{ ok: boolean; error?: string }>;
  renameTournamentProfile: (
    profileId: string,
    name: string,
    description?: string,
  ) => Promise<{ ok: boolean; profile?: TournamentProfileSummary; error?: string }>;
  duplicateTournamentProfile: (
    profileId: string,
    name?: string,
  ) => Promise<{ ok: boolean; profile?: TournamentProfileSummary; error?: string }>;
  deleteTournamentProfile: (profileId: string) => Promise<{ ok: boolean; error?: string }>;
  exportTournamentProfileJson: (profileId: string) => Promise<{
    ok: boolean;
    profileName?: string;
    snapshot?: StageXDatabaseSnapshot;
    bundledFileCount?: number;
    error?: string;
  }>;
  importTournamentProfileJson: (
    rawJson: string,
    name?: string,
    activate?: boolean,
  ) => Promise<{
    ok: boolean;
    profile?: TournamentProfileSummary;
    counts?: ImportedDbCounts;
    restoredFilesCount?: number;
    error?: string;
  }>;
  directorTimeline: DirectorTimeline | null;
  demoAnalysisProgress: DemoAnalysisProgress;
  setDirectorTimeline: React.Dispatch<React.SetStateAction<DirectorTimeline | null>>;
  setDemoAnalysisProgress: React.Dispatch<React.SetStateAction<DemoAnalysisProgress>>;
  obsReplayStatus: ObsReplayStatus | null;
  setObsReplayStatus: React.Dispatch<React.SetStateAction<ObsReplayStatus | null>>;
  setHudMode: (nextHudMode: HudMode) => Promise<void>;
  killfeedEvents: KillfeedEvent[];
  killfeedClockOffsetMs: number;
  killfeedStatus: KillfeedServiceStatus | null;
  refreshKillfeedStatus: () => Promise<KillfeedServiceStatus | null>;
  updateKillfeedConfig: (
    patch: Partial<KillfeedIngestConfig>,
  ) => Promise<{ ok: boolean; error?: string; status?: KillfeedServiceStatus }>;
  triggerTestKillfeed: (
    preset?: 'AWP_TRICKSHOT' | 'RIFLE_HEADSHOT' | 'FLASH_ASSIST' | 'KNIFE' | 'C4_SUICIDE',
  ) => Promise<{ ok: boolean; error?: string }>;
  clearKillfeed: () => Promise<void>;
  screenshotGameVersion: ScreenshotGameVersion;
  preferredCsVersion: ScreenshotGameVersion | null;
  showCs2Ui: boolean;
  showCsgoUi: boolean;
  setPreferredCsVersion: (next: ScreenshotGameVersion | null) => Promise<void>;
  sharedPreferences: SharedClientPreferences;
  updateSharedPreferences: (patch: Partial<SharedClientPreferences>) => void;
}

const StageXContext = createContext<StageXContextValue | null>(null);

export function StageXProvider({ children }: { children: React.ReactNode }) {
  const isHudReceiverRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname.startsWith('/hud') ||
      window.location.pathname === '/caster' ||
      window.location.pathname.startsWith('/caster/') ||
      window.location.pathname.startsWith('/minimap'));
  const isObsMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('obs') === 'true';

  // Auto-clean any legacy built-in seed entries ("Team Vitality", "VIT", "Spirit", "Falcons", "StarPro", etc.)
  // sitting in localStorage on startup and rewrite cleaned empty state immediately.
  const [didScrubLocalStorage] = useState<boolean>(() => {
    if (isObsMode || typeof window === 'undefined') return true;
    try {
      const rawTeams = loadFromStorage<TeamMetadata[]>(STORAGE_KEYS.TEAMS, DEFAULT_TEAMS);
      const rawPlayers = loadFromStorage<PlayerMetadata[]>(STORAGE_KEYS.PLAYERS, DEFAULT_PLAYERS);
      const rawFixtures = loadFromStorage<FixtureItem[]>(STORAGE_KEYS.FIXTURES, DEFAULT_FIXTURES);
      const rawTourney = loadTournamentFromStorage();
      const rawMatch = {
        ...DEFAULT_MATCH_CONFIG,
        ...loadFromStorage<MatchConfig>(STORAGE_KEYS.MATCH_CONFIG, DEFAULT_MATCH_CONFIG),
      };
      const rawBranding = loadBrandingFromStorage();
      const rawBreak = loadBreakTimerFromStorage();
      const rawSceneSettings = loadSceneSettingsFromStorage();
      const rawActiveFixture = loadFromStorage<string | null>(STORAGE_KEYS.ACTIVE_FIXTURE, null);

      const candidate: StageXDatabaseSnapshot = {
        version: 2,
        exportedAt: new Date().toISOString(),
        tournament: rawTourney,
        teams: Array.isArray(rawTeams) ? rawTeams : [],
        players: Array.isArray(rawPlayers) ? rawPlayers : [],
        fixtures: Array.isArray(rawFixtures) ? rawFixtures : [],
        activeFixtureId: rawActiveFixture,
        matchConfig: rawMatch,
        overlayFlags: DEFAULT_OVERLAY_FLAGS,
        branding: rawBranding,
        breakTimer: rawBreak,
        autoDirector: DEFAULT_AUTO_DIRECTOR,
        activeScene: 'IN_GAME_HUD',
        sceneSettings: rawSceneSettings,
        audioConfig: DEFAULT_AUDIO_CONFIG,
      };
      const { cleaned, didPurge } = purgeLegacySeedEntries(candidate);
      if (didPurge) {
        saveToStorage(STORAGE_KEYS.TOURNAMENT, cleaned.tournament);
        saveToStorage(STORAGE_KEYS.TEAMS, cleaned.teams);
        saveToStorage(STORAGE_KEYS.PLAYERS, cleaned.players);
        saveToStorage(STORAGE_KEYS.FIXTURES, cleaned.fixtures);
        saveToStorage(STORAGE_KEYS.ACTIVE_FIXTURE, cleaned.activeFixtureId);
        saveToStorage(STORAGE_KEYS.MATCH_CONFIG, cleaned.matchConfig);
        saveToStorage(STORAGE_KEYS.BRANDING, cleaned.branding);
        saveToStorage(STORAGE_KEYS.BREAK_TIMER, cleaned.breakTimer);
        saveToStorage(STORAGE_KEYS.SCENE_SETTINGS, cleaned.sceneSettings);
      }
      window.localStorage.setItem('stagex:migration:purge_legacy_v2', '1');
    } catch {
      // Ignore storage read errors
    }
    return true;
  });
  void didScrubLocalStorage;

  const [tournament, setTournament] = useState<TournamentConfig>(() =>
    isObsMode ? DEFAULT_TOURNAMENT : loadTournamentFromStorage(),
  );
  const [teams, setTeams] = useState<TeamMetadata[]>(() => {
    if (isObsMode) return DEFAULT_TEAMS;
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEYS.TEAMS) : null;
    if (raw === null) return DEFAULT_TEAMS;
    try {
      const loaded = JSON.parse(raw);
      const arr = Array.isArray(loaded) ? loaded : DEFAULT_TEAMS;
      return arr.map(normalizeTeamMetadata);
    } catch {
      return DEFAULT_TEAMS;
    }
  });
  const [players, setPlayers] = useState<PlayerMetadata[]>(() => {
    if (isObsMode) return DEFAULT_PLAYERS;
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEYS.PLAYERS) : null;
    if (raw === null) return DEFAULT_PLAYERS;
    try {
      const loaded = JSON.parse(raw);
      return Array.isArray(loaded) ? deduplicatePlayersByName(loaded) : DEFAULT_PLAYERS;
    } catch {
      return DEFAULT_PLAYERS;
    }
  });
  const [fixtures, setFixtures] = useState<FixtureItem[]>(() => {
    if (isObsMode) return DEFAULT_FIXTURES;
    const loaded = loadFromStorage<FixtureItem[]>(STORAGE_KEYS.FIXTURES, DEFAULT_FIXTURES);
    return Array.isArray(loaded) ? loaded : DEFAULT_FIXTURES;
  });
  const [activeFixtureId, setActiveFixtureId] = useState<string | null>(() => {
    if (isObsMode) return null;
    return loadFromStorage<string | null>(STORAGE_KEYS.ACTIVE_FIXTURE, null);
  });
  const [matchConfig, setMatchConfig] = useState<MatchConfig>(() => {
    if (isObsMode) return DEFAULT_MATCH_CONFIG;
    const loaded = loadFromStorage<MatchConfig>(STORAGE_KEYS.MATCH_CONFIG, DEFAULT_MATCH_CONFIG);
    return { ...DEFAULT_MATCH_CONFIG, ...loaded };
  });
  const [overlayFlags, setOverlayFlags] = useState<OverlayFlags>(() =>
    isObsMode
      ? DEFAULT_OVERLAY_FLAGS
      : sanitizeOverlayFlags(loadFromStorage(STORAGE_KEYS.OVERLAY_FLAGS, DEFAULT_OVERLAY_FLAGS)),
  );
  const [branding, setBranding] = useState<TournamentBranding>(() =>
    isObsMode ? DEFAULT_BRANDING : loadBrandingFromStorage(),
  );
  const [autoDirector, setAutoDirector] = useState<AutoDirectorRules>(() =>
    isObsMode
      ? DEFAULT_AUTO_DIRECTOR
      : {
          ...DEFAULT_AUTO_DIRECTOR,
          ...loadFromStorage(STORAGE_KEYS.AUTO_DIRECTOR, DEFAULT_AUTO_DIRECTOR),
        },
  );
  const [activeScene, setActiveSceneState] = useState<BroadcastScene>(() =>
    isObsMode
      ? 'IN_GAME_HUD'
      : sanitizeBroadcastScene(loadFromStorage(STORAGE_KEYS.ACTIVE_SCENE, 'IN_GAME_HUD')),
  );
  const [breakTimer, setBreakTimer] = useState<BreakTimerState>(() =>
    isObsMode ? DEFAULT_BREAK_TIMER : loadBreakTimerFromStorage(),
  );
  const [sceneSettings, setSceneSettings] = useState<SceneSettings>(() =>
    isObsMode ? DEFAULT_SCENE_SETTINGS : loadSceneSettingsFromStorage(),
  );
  const [fixturesScene, setFixturesScene] = useState<FixturesSceneConfig>(() =>
    isObsMode ? DEFAULT_FIXTURES_SCENE : loadFixturesSceneFromStorage(),
  );
  const [tournamentProfiles, setTournamentProfiles] = useState<TournamentProfileSummary[]>(() => {
    if (isObsMode) return [];
    const stored = loadFromStorage<TournamentProfileRecord[]>(STORAGE_KEYS.TOURNAMENT_PROFILES, []);
    if (!Array.isArray(stored) || stored.length === 0) return [];
    return stored.map((rec) =>
      summarizeTournamentProfile({
        id: rec.id,
        name: rec.name,
        description: rec.description,
        snapshot: rec.snapshot,
        createdAt: rec.createdAt,
        updatedAt: rec.updatedAt,
      }),
    );
  });
  const [activeProfileId, setActiveProfileId] = useState<string | null>(() =>
    isObsMode ? null : loadFromStorage<string | null>(STORAGE_KEYS.ACTIVE_PROFILE_ID, null),
  );
  const [isProfileActionBusy, setIsProfileActionBusy] = useState(false);
  const [audioConfig, setAudioConfig] = useState<AudioDirectorConfig>(() =>
    isObsMode ? DEFAULT_AUDIO_CONFIG : loadAudioConfigFromStorage(),
  );

  const [socketStatus, setSocketStatus] = useState<SocketStatus>('DISCONNECTED');
  const [socketUrl, setSocketUrl] = useState<string>(() =>
    typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.host}`
      : 'http://127.0.0.1:3000',
  );
  const [gsiLastPacketMs, setGsiLastPacketMs] = useState<number | null>(null);
  const [gsiDebugLogs, setGsiDebugLogs] = useState<GsiDebugLogEntry[]>([]);

  const [live, setLive] = useState<LiveGsiTelemetry>(() =>
    createInitialLiveTelemetry(DEFAULT_MATCH_CONFIG.currentMapName),
  );
  const [liveLedger, setLiveLedger] = useState<Record<string, LiveMatchPlayerLedger>>(() =>
    createLedgerSeedFromLive(createInitialLiveTelemetry(DEFAULT_MATCH_CONFIG.currentMapName)),
  );
  const [latestGsiPlayerStats, setLatestGsiPlayerStats] = useState<Record<string, ComputedGsiPlayerStats>>({});
  const [autoSyncLiveStatsToDb, setAutoSyncLiveStatsToDbState] = useState<boolean>(() =>
    loadFromStorage<boolean>(STORAGE_KEYS.AUTO_SYNC_LIVE_STATS, true),
  );
  const [matchHistory, setMatchHistory] = useState<MatchHistoryDatabase>(() =>
    isObsMode
      ? createEmptyMatchHistoryDatabase()
      : sanitizeMatchHistoryDatabase(
          loadFromStorage<unknown>(STORAGE_KEYS.MATCH_HISTORY, createEmptyMatchHistoryDatabase()),
        ),
  );
  const [webVetoSession, setWebVetoSession] = useState<WebVetoPublishedSession | null>(() => {
    if (isObsMode || isHudReceiverRoute) return null;
    const loaded = loadFromStorage<WebVetoPublishedSession | null>(STORAGE_KEYS.WEB_VETO_SESSION, null);
    return loaded && typeof loaded.roomId === 'string' && loaded.tokens ? loaded : null;
  });
  const [webVetoRoom, setWebVetoRoom] = useState<WebVetoRoomState | null>(null);
  const [webVetoPresence, setWebVetoPresence] = useState<WebVetoPresenceState>(() =>
    createEmptyPresenceState(),
  );
  const webVetoSubRef = useRef<VetoRoomSubscriptionHandle | null>(null);
  const lastAppliedWebVetoVersionRef = useRef<string>('');
  const webVetoTransportMode: VetoSyncTransportMode = vetoSyncService.getMode();

  const [isMediaUploading, setIsMediaUploading] = useState(false);
  const [mediaUploadError, setMediaUploadError] = useState<string | null>(null);
  const [isServerHydrated, setIsServerHydrated] = useState<boolean>(() => !isObsMode);
  const [hasCompletedInitialServerFetch, setHasCompletedInitialServerFetch] = useState<boolean>(false);
  const [clientStats, setClientStats] = useState<BroadcastClientStats>({
    totalClients: 0,
    hudClients: 0,
    obsClients: 0,
    obsBrowserClients: 0,
    overlayClients: 0,
    operatorClients: 0,
  });
  const [forceRefreshNonce, setForceRefreshNonce] = useState<number>(0);
  const [timeoutState, setTimeoutState] = useState<TacticalTimeoutState>(() =>
    createInitialTacticalTimeoutState(),
  );
  const [lastAudioCommand, setLastAudioCommand] = useState<BroadcastAudioCommand | null>(null);
  const [lastStingerCommand, setLastStingerCommand] = useState<BroadcastStingerCommand | null>(null);
  const [directorTimeline, setDirectorTimeline] = useState<DirectorTimeline | null>(null);
  const [demoAnalysisProgress, setDemoAnalysisProgress] = useState<DemoAnalysisProgress>({
    status: 'IDLE',
    progressPct: 0,
    stageLabel: 'No .dem analysed · Live Reactive mode active',
    error: null,
  });
  const [obsReplayStatus, setObsReplayStatus] = useState<ObsReplayStatus | null>(null);
  const [hudMode, setHudModeState] = useState<HudMode>(DEFAULT_HUD_MODE);
  const [killfeedEvents, setKillfeedEvents] = useState<KillfeedEvent[]>([]);
  const [killfeedClockOffsetMs, setKillfeedClockOffsetMs] = useState<number>(0);
  const [killfeedStatus, setKillfeedStatus] = useState<KillfeedServiceStatus | null>(null);
  const [preferredCsVersion, setPreferredCsVersionState] = useState<ScreenshotGameVersion | null>(
    () => {
      if (typeof window === 'undefined') return null;
      try {
        const stored = window.localStorage.getItem('stagex:csVersion');
        if (stored === 'CS2' || stored === 'CSGO_LEGACY') return stored;
      } catch {
        // ignore storage errors
      }
      return null;
    },
  );
  const [hlaeTargetGame, setHlaeTargetGame] = useState<HlaeTargetGameSetting>('AUTO');
  const [bridgeTargetGame, setBridgeTargetGame] = useState<string>('AUTO');
  const offlinePhaseAudioTrackerRef = useRef<PhaseAudioTrackerState>(
    createInitialPhaseAudioTracker(),
  );

  const [sharedPreferences, setSharedPreferencesState] = useState<SharedClientPreferences>(() =>
    loadSharedPreferencesFromStorage(),
  );
  const sharedPreferencesRef = useRef<SharedClientPreferences>(sharedPreferences);
  sharedPreferencesRef.current = sharedPreferences;
  const prefSenderIdRef = useRef<string>(
    `sx-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`,
  );

  const channelRef = useRef<BroadcastChannel | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const isHudReceiverRouteRef = useRef<boolean>(isHudReceiverRoute);
  isHudReceiverRouteRef.current = isHudReceiverRoute;
  const isRemoteSyncRef = useRef(false);
  const localEditVersionRef = useRef<number>(0);
  const lastPushedLocalEditVersionRef = useRef<number>(0);
  const pendingLocalPushRef = useRef(false);
  const serverFetchSucceededRef = useRef(false);
  const serverRevisionRef = useRef<number>(0);
  const lastLocalEditAtMsRef = useRef<number>(0);
  const inFlightSyncCountRef = useRef<number>(0);
  const gsiLastPacketMsRef = useRef<number | null>(null);
  gsiLastPacketMsRef.current = gsiLastPacketMs;
  const liveRef = useRef<LiveGsiTelemetry>(live);
  liveRef.current = live;
  const liveTelemetrySubscribersRef = useRef<Set<(next: LiveGsiTelemetry) => void>>(new Set());
  const subscribeLiveTelemetry = useCallback((listener: (next: LiveGsiTelemetry) => void) => {
    liveTelemetrySubscribersRef.current.add(listener);
    return () => {
      liveTelemetrySubscribersRef.current.delete(listener);
    };
  }, []);
  const notifyLiveTelemetrySubscribers = useCallback((next: LiveGsiTelemetry) => {
    if (liveTelemetrySubscribersRef.current.size === 0) return;
    liveTelemetrySubscribersRef.current.forEach((listener) => {
      try {
        listener(next);
      } catch {
        // Isolate subscriber errors so telemetry ingest never interrupts
      }
    });
  }, []);
  const stopTacticalTimeoutRef = useRef<(() => Promise<void>) | null>(null);

  const effectivePlayers = useMemo(
    () => mergeGsiStatsIntoPlayers(players, latestGsiPlayerStats),
    [players, latestGsiPlayerStats],
  );

  const snapshotStateRef = useRef({
    tournament,
    teams,
    players: effectivePlayers,
    fixtures,
    activeFixtureId,
    matchConfig,
    overlayFlags,
    branding,
    breakTimer,
    autoDirector,
    activeScene,
    sceneSettings,
    fixturesScene,
    audioConfig,
  });
  snapshotStateRef.current = {
    tournament,
    teams,
    players: effectivePlayers,
    fixtures,
    activeFixtureId,
    matchConfig,
    overlayFlags,
    branding,
    breakTimer,
    autoDirector,
    activeScene,
    sceneSettings,
    fixturesScene,
    audioConfig,
  };

  const [roundDamageTracker, setRoundDamageTracker] = useState<RoundDamageTracker>(
    createInitialRoundDamageTracker,
  );
  const roundDamageTrackerRef = useRef<RoundDamageTracker>(roundDamageTracker);
  roundDamageTrackerRef.current = roundDamageTracker;
  const liveLedgerRef = useRef<Record<string, LiveMatchPlayerLedger>>(liveLedger);
  liveLedgerRef.current = liveLedger;
  const prevLiveForTrackerRef = useRef<LiveGsiTelemetry>(live);
  const consecutiveWinTrackerRef = useRef<ConsecutiveWinTrackerState>(
    createInitialConsecutiveWinTracker({
      teamAConsecutiveWins: matchConfig.teamAWinStreak ?? 0,
      teamBConsecutiveWins: matchConfig.teamBWinStreak ?? 0,
      lastTeamASide: matchConfig.teamASide,
      hasBaselineScore: false,
    }),
  );
  const autoSideSwapTrackerRef = useRef<AutoSideSwapTrackerState>(
    createInitialAutoSideSwapTracker({
      prevMapName: live.map.name,
    }),
  );
  const mapEndSeriesTrackerRef = useRef<MapEndSeriesTrackerState>(
    createInitialMapEndSeriesTracker(),
  );

  useEffect(() => {
    const prevLive = prevLiveForTrackerRef.current;
    if (prevLive === live) return;
    prevLiveForTrackerRef.current = live;
    setRoundDamageTracker((curr) => {
      const nextTracker = advanceRoundDamageTracker(curr, prevLive, live);
      roundDamageTrackerRef.current = nextTracker;
      return nextTracker;
    });
  }, [live]);

  const prevPhaseRef = useRef<{ roundPhase?: string; mapPhase?: string }>({
    roundPhase: live.round.phase,
    mapPhase: live.map.phase,
  });

  // Persist slices to localStorage (Operator tabs only — /hud & OBS receiver routes stay stateless against server)
  const shouldPersistLocalSlices = !isObsMode && !isHudReceiverRoute;
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.TOURNAMENT, tournament);
  }, [shouldPersistLocalSlices, tournament]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.TEAMS, teams);
  }, [shouldPersistLocalSlices, teams]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.PLAYERS, players);
  }, [shouldPersistLocalSlices, players]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.FIXTURES, fixtures);
  }, [shouldPersistLocalSlices, fixtures]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.ACTIVE_FIXTURE, activeFixtureId);
  }, [shouldPersistLocalSlices, activeFixtureId]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.MATCH_CONFIG, matchConfig);
  }, [shouldPersistLocalSlices, matchConfig]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.OVERLAY_FLAGS, overlayFlags);
  }, [shouldPersistLocalSlices, overlayFlags]);
  useEffect(() => {
    if (!shouldPersistLocalSlices) return;
    const cleanPlaylist = (Array.isArray(branding.brollPlaylist) ? branding.brollPlaylist : []).filter(
      (item) => item && typeof item.url === 'string' && !item.url.startsWith('blob:'),
    );
    const cleanIdx =
      cleanPlaylist.length > 0
        ? Math.min(Math.max(0, branding.brollActiveIndex ?? 0), cleanPlaylist.length - 1)
        : 0;
    const cleanSponsorLogos = sanitizeSponsorLogos(branding.sponsorLogos);
    const persistable: TournamentBranding = {
      ...branding,
      sponsorLogos: cleanSponsorLogos,
      sponsorRotationIntervalMs: normalizeSponsorRotationIntervalMs(
        branding.sponsorRotationIntervalMs,
      ),
      brollPlaylist: cleanPlaylist,
      brollActiveIndex: cleanIdx,
      brollVideoUrl: branding.brollVideoUrl.startsWith('blob:')
        ? cleanPlaylist[cleanIdx]?.url ?? ''
        : branding.brollVideoUrl,
      brollFileName: branding.brollVideoUrl.startsWith('blob:')
        ? cleanPlaylist[cleanIdx]?.fileName ?? ''
        : branding.brollFileName,
      onFireVideoUrl:
        typeof branding.onFireVideoUrl === 'string' &&
        !branding.onFireVideoUrl.trim().startsWith('blob:') &&
        branding.onFireVideoUrl.trim()
          ? branding.onFireVideoUrl.trim()
          : DEFAULT_ON_FIRE_VIDEO_URL,
      onFireVideoFileName:
        typeof branding.onFireVideoUrl === 'string' &&
        !branding.onFireVideoUrl.trim().startsWith('blob:') &&
        branding.onFireVideoUrl.trim()
          ? (branding.onFireVideoFileName ?? '').trim()
          : DEFAULT_ON_FIRE_VIDEO_FILENAME,
      onFireChromaKey: normalizeChromaKeyConfig(
        resolveOnFireChromaKeyWithBuiltinUpgrade(branding.onFireChromaKey, branding.onFireVideoUrl),
        true,
      ),
    };
    saveToStorage(STORAGE_KEYS.BRANDING, persistable);
  }, [shouldPersistLocalSlices, branding]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.AUTO_DIRECTOR, autoDirector);
  }, [shouldPersistLocalSlices, autoDirector]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.ACTIVE_SCENE, activeScene);
  }, [shouldPersistLocalSlices, activeScene]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.BREAK_TIMER, breakTimer);
  }, [shouldPersistLocalSlices, breakTimer]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.SCENE_SETTINGS, sceneSettings);
  }, [shouldPersistLocalSlices, sceneSettings]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.FIXTURES_SCENE, fixturesScene);
  }, [shouldPersistLocalSlices, fixturesScene]);
  useEffect(() => {
    if (!shouldPersistLocalSlices) return;
    const persistable: AudioDirectorConfig = {
      ...audioConfig,
      tracks: audioConfig.tracks.filter((t) => !t.url.startsWith('blob:')),
      stingerVideoUrl: audioConfig.stingerVideoUrl.startsWith('blob:') ? '' : audioConfig.stingerVideoUrl,
      stingerFileName: audioConfig.stingerVideoUrl.startsWith('blob:') ? '' : audioConfig.stingerFileName,
    };
    saveToStorage(STORAGE_KEYS.AUDIO_CONFIG, persistable);
  }, [shouldPersistLocalSlices, audioConfig]);
  useEffect(() => {
    if (shouldPersistLocalSlices) saveToStorage(STORAGE_KEYS.AUTO_SYNC_LIVE_STATS, autoSyncLiveStatsToDb);
  }, [shouldPersistLocalSlices, autoSyncLiveStatsToDb]);
  useEffect(() => {
    if (shouldPersistLocalSlices) {
      saveToStorage(STORAGE_KEYS.MATCH_HISTORY, matchHistory);
      void saveMatchHistoryMirrorToIndexedDb(matchHistory);
    }
  }, [shouldPersistLocalSlices, matchHistory]);

  const applyIncomingPreferences = useCallback((incomingRaw: unknown) => {
    const incoming = sanitizeSharedClientPreferences(incomingRaw, sharedPreferencesRef.current);
    setSharedPreferencesState((prev) => {
      if (incoming.updatedAtMs < prev.updatedAtMs) {
        return prev;
      }
      const next: SharedClientPreferences = {
        ...prev,
        ...incoming,
        smartObserver:
          incoming.smartObserver || prev.smartObserver
            ? { ...(prev.smartObserver ?? {}), ...(incoming.smartObserver ?? {}) }
            : undefined,
      };
      sharedPreferencesRef.current = next;
      saveSharedPreferencesToStorage(next);
      void saveSharedPreferencesToIndexedDb(next);
      setAutoSyncLiveStatsToDbState(next.autoSyncLiveStatsToDb);
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    void loadSharedPreferencesFromIndexedDb().then((idbPrefs) => {
      if (!active || !idbPrefs) return;
      if (idbPrefs.updatedAtMs > sharedPreferencesRef.current.updatedAtMs) {
        applyIncomingPreferences(idbPrefs);
      }
    });
    const unsubscribe = subscribeSharedPreferencesBroadcast((prefs, senderId) => {
      if (!active || senderId === prefSenderIdRef.current) return;
      applyIncomingPreferences(prefs);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [applyIncomingPreferences]);

  useEffect(() => {
    if (isObsMode || isHudReceiverRoute) return;
    // Hydrate from IndexedDB mirror if localStorage was wiped before server state arrives
    void loadSnapshotMirrorFromIndexedDb().then((mirror) => {
      if (!mirror || serverFetchSucceededRef.current) return;
      if (
        mirror.snapshot.teams.length > 0 &&
        snapshotStateRef.current.teams.length === 0 &&
        snapshotStateRef.current.players.length === 0
      ) {
        isRemoteSyncRef.current = true;
        setTournament(mirror.snapshot.tournament);
        setTeams((mirror.snapshot.teams ?? []).map(normalizeTeamMetadata));
        setPlayers(deduplicatePlayersByName(mirror.snapshot.players ?? []));
        setFixtures(mirror.snapshot.fixtures ?? []);
        setActiveFixtureId(mirror.snapshot.activeFixtureId ?? null);
        setMatchConfig(mirror.snapshot.matchConfig);
        setOverlayFlags(mirror.snapshot.overlayFlags);
        setBranding(mirror.snapshot.branding);
        setBreakTimer(mirror.snapshot.breakTimer);
        setAutoDirector(mirror.snapshot.autoDirector);
        setActiveSceneState(sanitizeBroadcastScene(mirror.snapshot.activeScene));
        setSceneSettings(sanitizeSceneSettings(mirror.snapshot.sceneSettings));
        setFixturesScene(sanitizeFixturesSceneConfig(mirror.snapshot.fixturesScene));
        setAudioConfig(mirror.snapshot.audioConfig);
      }
    });
    void loadMatchHistoryMirrorFromIndexedDb().then((historyMirror) => {
      if (!historyMirror || serverFetchSucceededRef.current) return;
      setMatchHistory((prev) =>
        Object.keys(prev.maps).length === 0 && Object.keys(prev.series).length === 0
          ? sanitizeMatchHistoryDatabase(historyMirror)
          : prev,
      );
    });
  }, [isHudReceiverRoute, isObsMode]);

  const updateSharedPreferences = useCallback(
    (patch: Partial<SharedClientPreferences>) => {
      const curr = sharedPreferencesRef.current;
      const updatedAtMs = Math.max(Date.now(), curr.updatedAtMs + 1);
      const sparsePatch: Partial<SharedClientPreferences> = {
        ...patch,
        updatedAtMs,
      };
      const next = mergeSharedClientPreferencesPatch(curr, sparsePatch);
      sharedPreferencesRef.current = next;
      setSharedPreferencesState(next);
      if (typeof patch.autoSyncLiveStatsToDb === 'boolean') {
        setAutoSyncLiveStatsToDbState(next.autoSyncLiveStatsToDb);
      }
      saveSharedPreferencesToStorage(next);
      void saveSharedPreferencesToIndexedDb(next);
      broadcastSharedPreferences(next, prefSenderIdRef.current);
      socketRef.current?.emit('stagex:push_preferences', sparsePatch);
      void fetch(`${socketUrl}/api/db/preferences`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: sparsePatch }),
      }).catch(() => {
        // Server unreachable; kept in localStorage + IndexedDB
      });
    },
    [socketUrl],
  );

  const applySnapshot = useCallback((snap: StageXDatabaseSnapshot) => {
    isRemoteSyncRef.current = true;
    setTournament(snap.tournament);
    setTeams((Array.isArray(snap.teams) ? snap.teams : []).map(normalizeTeamMetadata));
    setPlayers(deduplicatePlayersByName(Array.isArray(snap.players) ? snap.players : []));
    setFixtures(snap.fixtures);
    setActiveFixtureId(snap.activeFixtureId);
    setMatchConfig(snap.matchConfig);
    const incomingHalfKey = buildAutoSideSwapHalfKey(
      prevLiveForTrackerRef.current.map.name || snap.matchConfig?.currentMapName,
      snap.audioConfig?.halftimeFormat,
      prevLiveForTrackerRef.current.map.round,
      prevLiveForTrackerRef.current.map.ctScore,
      prevLiveForTrackerRef.current.map.tScore,
    );
    autoSideSwapTrackerRef.current = {
      ...autoSideSwapTrackerRef.current,
      lastSwappedHalfKey: incomingHalfKey,
      syncedSlotEvidenceHalfKey: incomingHalfKey,
      prevMapName: (
        prevLiveForTrackerRef.current.map.name ||
        snap.matchConfig?.currentMapName ||
        ''
      )
        .trim()
        .toLowerCase(),
    };
    consecutiveWinTrackerRef.current = {
      ...consecutiveWinTrackerRef.current,
      teamAConsecutiveWins: Math.max(0, Math.floor(snap.matchConfig?.teamAWinStreak ?? 0)),
      teamBConsecutiveWins: Math.max(0, Math.floor(snap.matchConfig?.teamBWinStreak ?? 0)),
      lastTeamASide: snap.matchConfig?.teamASide === 'T' ? 'T' : 'CT',
    };
    setOverlayFlags(snap.overlayFlags);
    setBranding((prev) =>
      mergeIncomingBranding(isHudReceiverRouteRef.current ? DEFAULT_BRANDING : prev, snap.branding),
    );
    setBreakTimer(snap.breakTimer);
    setAutoDirector(snap.autoDirector);
    setActiveSceneState(sanitizeBroadcastScene(snap.activeScene));
    setSceneSettings(sanitizeSceneSettings(snap.sceneSettings));
    setFixturesScene(sanitizeFixturesSceneConfig(snap.fixturesScene));
    setAudioConfig(
      ensureBuiltInStartRoundTracks({
        ...DEFAULT_AUDIO_CONFIG,
        ...(snap.audioConfig ?? {}),
        stingerCutPointMs: normalizeStingerCutPointMs(snap.audioConfig?.stingerCutPointMs),
        pistolRoundStingerMode:
          (snap.audioConfig?.pistolRoundStingerMode as string) === 'COUNTDOWN_SHOWTIME'
            ? 'COUNTDOWN_SHOWTIME'
            : 'CUSTOM_STINGER',
        autoPlayPhaseTracks:
          typeof snap.audioConfig?.autoPlayPhaseTracks === 'boolean'
            ? snap.audioConfig.autoPlayPhaseTracks
            : DEFAULT_AUDIO_CONFIG.autoPlayPhaseTracks,
        muteLocalPreview:
          typeof snap.audioConfig?.muteLocalPreview === 'boolean'
            ? snap.audioConfig.muteLocalPreview
            : DEFAULT_AUDIO_CONFIG.muteLocalPreview,
        categoryTrackCursor:
          snap.audioConfig?.categoryTrackCursor &&
          typeof snap.audioConfig.categoryTrackCursor === 'object'
            ? snap.audioConfig.categoryTrackCursor
            : {},
        tracks: Array.isArray(snap.audioConfig?.tracks)
          ? snap.audioConfig.tracks.filter((t) => t && typeof t.url === 'string' && !t.url.startsWith('blob:'))
          : [],
      }),
    );
    if (snap.hudMode !== undefined) {
      setHudModeState(sanitizeHudMode(snap.hudMode));
    }
    pendingLocalPushRef.current = false;
  }, []);

  // Cross-tab BroadcastChannel sync for multi-window OBS + Admin workflows (instant 0ms push)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('stagex-sync');
    channelRef.current = ch;

    ch.onmessage = (ev: MessageEvent<{ type: string; payload: unknown }>) => {
      const { type, payload } = ev.data || {};
      const isSnapshotSyncedBroadcast =
        type === 'SCENE' ||
        type === 'TOURNAMENT' ||
        type === 'OVERLAYS' ||
        type === 'BRANDING' ||
        type === 'MATCH_CONFIG' ||
        type === 'TEAMS' ||
        type === 'PLAYERS' ||
        type === 'FIXTURES' ||
        type === 'ACTIVE_FIXTURE' ||
        type === 'BREAK_TIMER' ||
        type === 'AUTO_DIRECTOR' ||
        type === 'SCENE_SETTINGS' ||
        type === 'FIXTURES_SCENE' ||
        type === 'AUDIO_CONFIG' ||
        type === 'FULL_SNAPSHOT';
      if (isSnapshotSyncedBroadcast) {
        isRemoteSyncRef.current = true;
      }
      if (type === 'SCENE') setActiveSceneState(sanitizeBroadcastScene(payload as string));
      else if (type === 'TOURNAMENT') setTournament(payload as TournamentConfig);
      else if (type === 'OVERLAYS') setOverlayFlags(payload as OverlayFlags);
      else if (type === 'BRANDING')
        setBranding((prev) => mergeIncomingBranding(prev, payload as TournamentBranding));
      else if (type === 'MATCH_CONFIG') setMatchConfig(payload as MatchConfig);
      else if (type === 'TEAMS')
        setTeams((Array.isArray(payload) ? payload : []).map(normalizeTeamMetadata));
      else if (type === 'PLAYERS')
        setPlayers(deduplicatePlayersByName(Array.isArray(payload) ? (payload as PlayerMetadata[]) : []));
      else if (type === 'FIXTURES') setFixtures(payload as FixtureItem[]);
      else if (type === 'ACTIVE_FIXTURE') setActiveFixtureId(payload as string | null);
      else if (type === 'BREAK_TIMER') setBreakTimer(payload as BreakTimerState);
      else if (type === 'AUTO_DIRECTOR') setAutoDirector(payload as AutoDirectorRules);
      else if (type === 'SCENE_SETTINGS') setSceneSettings(sanitizeSceneSettings(payload as Partial<SceneSettings>));
      else if (type === 'MATCH_HISTORY') setMatchHistory(sanitizeMatchHistoryDatabase(payload));
      else if (type === 'FIXTURES_SCENE')
        setFixturesScene(sanitizeFixturesSceneConfig(payload as Partial<FixturesSceneConfig>));
      else if (type === 'AUDIO_CONFIG')
        setAudioConfig({
          ...DEFAULT_AUDIO_CONFIG,
          ...(payload as Partial<AudioDirectorConfig>),
        });
      else if (type === 'AUDIO_COMMAND') {
        const cmd = payload as BroadcastAudioCommand;
        if (cmd && typeof cmd.type === 'string') {
          setLastAudioCommand(cmd);
        }
      } else if (type === 'STINGER_COMMAND') {
        const cmd = payload as BroadcastStingerCommand;
        if (cmd && typeof cmd.action === 'string') {
          setLastStingerCommand(cmd);
        }
      } else if (type === 'TIMEOUT_STATE') {
        setTimeoutState(payload as TacticalTimeoutState);
      } else if (type === 'LIVE_TELEMETRY') {
        const nextLive = payload as LiveGsiTelemetry;
        if (!nextLive || !nextLive.map || !nextLive.round) return;
        // Never allow a background tab's BroadcastChannel replay to overwrite fresh live Socket.io GSI
        if (socketRef.current?.connected) {
          return;
        }
        const lastGsiMs = gsiLastPacketMsRef.current ?? 0;
        if (
          (isHudReceiverRouteRef.current || isObsMode) &&
          lastGsiMs > 0 &&
          Date.now() - lastGsiMs <= 10000
        ) {
          return;
        }
        const currUpdatedAt = liveRef.current.updatedAt ?? 0;
        const nextUpdatedAt = nextLive.updatedAt ?? 0;
        if (currUpdatedAt > 0 && nextUpdatedAt > 0 && nextUpdatedAt < currUpdatedAt) {
          return;
        }
        liveRef.current = nextLive;
        prevLiveForTrackerRef.current = nextLive;
        setLive((prev) => {
          setLiveLedger((currLedger) =>
            advanceLiveLedgerFromTelemetry(currLedger, prev, nextLive, nextLive.updatedAt ?? Date.now()),
          );
          return nextLive;
        });
      } else if (type === 'FULL_SNAPSHOT') applySnapshot(payload as StageXDatabaseSnapshot);
      else if (type === 'HUD_MODE' && payload && typeof payload === 'object') {
        const next = payload as { hudMode?: unknown };
        if (next.hudMode !== undefined) {
          setHudModeState(sanitizeHudMode(next.hudMode));
        }
      } else if (type === 'PROFILES_SYNC' && payload && typeof payload === 'object') {
        const next = payload as TournamentProfilesPayload;
        if (Array.isArray(next.profiles)) {
          setTournamentProfiles(next.profiles);
          setActiveProfileId(next.activeProfileId ?? null);
        }
      }
    };

    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, [applySnapshot]);

  // Cross-tab localStorage storage-event fallback so /hud & /hud?obs=true tabs stay in sync even without BroadcastChannel
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.newValue === null) return;
      try {
        const parsed = JSON.parse(ev.newValue) as unknown;
        isRemoteSyncRef.current = true;
        if (ev.key === STORAGE_KEYS.TEAMS && Array.isArray(parsed)) {
          setTeams((parsed as TeamMetadata[]).map(normalizeTeamMetadata));
        } else if (ev.key === STORAGE_KEYS.MATCH_CONFIG && parsed && typeof parsed === 'object') {
          setMatchConfig({ ...DEFAULT_MATCH_CONFIG, ...(parsed as Partial<MatchConfig>) });
        } else if (ev.key === STORAGE_KEYS.PLAYERS && Array.isArray(parsed)) {
          setPlayers(deduplicatePlayersByName(parsed as PlayerMetadata[]));
        } else if (ev.key === STORAGE_KEYS.TOURNAMENT && parsed && typeof parsed === 'object') {
          setTournament(parsed as TournamentConfig);
        } else if (ev.key === STORAGE_KEYS.BRANDING && parsed && typeof parsed === 'object') {
          setBranding((prev) => mergeIncomingBranding(prev, parsed as TournamentBranding));
        } else if (ev.key === STORAGE_KEYS.FIXTURES && Array.isArray(parsed)) {
          setFixtures(parsed as FixtureItem[]);
        } else if (ev.key === STORAGE_KEYS.OVERLAY_FLAGS && parsed && typeof parsed === 'object') {
          setOverlayFlags(sanitizeOverlayFlags(parsed as Partial<OverlayFlags>));
        } else if (ev.key === STORAGE_KEYS.ACTIVE_SCENE && typeof parsed === 'string') {
          setActiveSceneState(sanitizeBroadcastScene(parsed));
        } else if (ev.key === STORAGE_KEYS.FIXTURES_SCENE && parsed && typeof parsed === 'object') {
          setFixturesScene(sanitizeFixturesSceneConfig(parsed as Partial<FixturesSceneConfig>));
        } else if (ev.key === STORAGE_KEYS.SCENE_SETTINGS && parsed && typeof parsed === 'object') {
          setSceneSettings(sanitizeSceneSettings(parsed as Partial<SceneSettings>));
        } else if (ev.key === STORAGE_KEYS.MATCH_HISTORY && parsed && typeof parsed === 'object') {
          setMatchHistory(sanitizeMatchHistoryDatabase(parsed));
        }
      } catch {
        // Ignore malformed storage payload
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const broadcastSync = useCallback(
    (type: string, payload: unknown, options?: { skipLocalEditStamp?: boolean }) => {
      if (!options?.skipLocalEditStamp) {
        lastLocalEditAtMsRef.current = Date.now();
        localEditVersionRef.current += 1;
        isRemoteSyncRef.current = false;
      }
      channelRef.current?.postMessage({ type, payload });
    },
    [],
  );

  const pushSnapshotToServer = useCallback(
    async (snapshot: StageXDatabaseSnapshot): Promise<boolean> => {
      const sock = socketRef.current;
      if (sock?.connected) {
        const socketAckOk = await new Promise<boolean>((resolve) => {
          let settled = false;
          const fallbackTimer = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            resolve(false);
          }, 4000);
          sock.emit(
            'stagex:push_state',
            snapshot,
            (ack?: { ok?: boolean }) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(fallbackTimer);
              resolve(Boolean(ack?.ok));
            },
          );
        });
        if (socketAckOk) {
          return true;
        }
      }
      try {
        const res = await fetch(`${socketUrl}/api/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(snapshot),
        });
        return res.ok;
      } catch {
        return false;
      }
    },
    [socketUrl],
  );

  const syncSnapshotNow = useCallback(
    async (overridePartial?: Partial<StageXDatabaseSnapshot>) => {
      const snapshot = buildExportTournamentDb({
        ...snapshotStateRef.current,
        ...(overridePartial ?? {}),
      });
      broadcastSync('FULL_SNAPSHOT', snapshot);
      const targetEditVersion = localEditVersionRef.current;
      pendingLocalPushRef.current = true;
      inFlightSyncCountRef.current += 1;
      lastLocalEditAtMsRef.current = Date.now();
      try {
        const ok = await pushSnapshotToServer(snapshot);
        if (ok) {
          lastPushedLocalEditVersionRef.current = Math.max(
            lastPushedLocalEditVersionRef.current,
            targetEditVersion,
          );
          if (localEditVersionRef.current <= lastPushedLocalEditVersionRef.current) {
            pendingLocalPushRef.current = false;
          }
        } else {
          pendingLocalPushRef.current = true;
        }
      } finally {
        inFlightSyncCountRef.current = Math.max(0, inFlightSyncCountRef.current - 1);
      }
    },
    [broadcastSync, pushSnapshotToServer],
  );

  // Automatic consecutive round win streak & unassigned/halftime side binding (offline fallback only;
  // when Socket.io is CONNECTED, server/gsi-server.ts is the single authoritative owner).
  useEffect(() => {
    if (socketStatus === 'CONNECTED' || isHudReceiverRoute || isObsMode) {
      return;
    }

    const teamAMeta = teams.find((t) => t.id === matchConfig.teamAId);
    const teamBMeta = teams.find((t) => t.id === matchConfig.teamBId);
    const autoSwap = evaluateAutoSideSwap(autoSideSwapTrackerRef.current, {
      mapName: live.map.name,
      mapPhase: live.map.phase,
      roundPhase: live.round.phase,
      round: live.map.round,
      ctScore: live.map.ctScore,
      tScore: live.map.tScore,
      halftimeFormat: audioConfig.halftimeFormat,
      gameSource: live.gameSource,
      currentTeamASide: matchConfig.teamASide,
      teamAId: matchConfig.teamAId,
      teamBId: matchConfig.teamBId,
      teamAName: teamAMeta?.name,
      teamAShortName: teamAMeta?.shortName,
      teamBName: teamBMeta?.name,
      teamBShortName: teamBMeta?.shortName,
      ctTeamName: live.map.ctTeamName,
      tTeamName: live.map.tTeamName,
      players: effectivePlayers,
      livePlayers: live.players,
    });
    autoSideSwapTrackerRef.current = autoSwap.tracker;
    const effectiveTeamASide: TeamSide = autoSwap.swapped
      ? autoSwap.nextTeamASide
      : matchConfig.teamASide;

    const prevTracker = consecutiveWinTrackerRef.current;
    const stepped = stepConsecutiveWinTracker(prevTracker, {
      ctScore: live.map.ctScore,
      tScore: live.map.tScore,
      teamASide: effectiveTeamASide,
      roundPhase: live.round.phase,
      roundWinTeam: live.round.winTeam ?? null,
      round: live.map.round,
      roundWins: live.map.roundWins,
      mapName: live.map.name,
      halftimeFormat: audioConfig.halftimeFormat,
    });
    consecutiveWinTrackerRef.current = stepped.state;

    // Halftime & rewind half-score tracking
    const halfLength = audioConfig.halftimeFormat === 'CSGO_MR15' ? 15 : 12;
    const totalRounds = live.map.ctScore + live.map.tScore;
    const isBeforeHalftimeOrReset = totalRounds === 0 || totalRounds < halfLength;
    const isHalftimeMark = totalRounds === halfLength;

    setMatchConfig((curr) => {
      const nextSide: TeamSide = autoSwap.swapped ? autoSwap.nextTeamASide : curr.teamASide;
      const sideChanged = nextSide !== curr.teamASide;
      const nextTeamAStreak = stepped.changed
        ? stepped.state.teamAConsecutiveWins
        : (curr.teamAWinStreak ?? 0);
      const nextTeamBStreak = stepped.changed
        ? stepped.state.teamBConsecutiveWins
        : (curr.teamBWinStreak ?? 0);

      const nextTeamAFirstHalf = isBeforeHalftimeOrReset
        ? undefined
        : isHalftimeMark
        ? nextSide === 'CT'
          ? live.map.ctScore
          : live.map.tScore
        : curr.teamAFirstHalfScore;
      const nextTeamBFirstHalf = isBeforeHalftimeOrReset
        ? undefined
        : isHalftimeMark
        ? nextSide === 'T'
          ? live.map.ctScore
          : live.map.tScore
        : curr.teamBFirstHalfScore;

      const vetoAutoSync = syncVetoStepsWithLiveGsi({
        vetoSteps: curr.vetoSteps,
        liveMapName: live.map.name,
        mapPhase: live.map.phase,
        roundPhase: live.round.phase,
        ctScore: live.map.ctScore,
        tScore: live.map.tScore,
        teamASide: nextSide,
        halftimeFormat: audioConfig.halftimeFormat,
        seriesFormat: curr.seriesFormat,
        teamASeriesScore: curr.teamASeriesScore,
        teamBSeriesScore: curr.teamBSeriesScore,
        currentMapName: curr.currentMapName,
        forfeitWinner: curr.forfeitWinner,
      });

      const mapEndStep = stepMapEndSeriesTracker(mapEndSeriesTrackerRef.current, {
        liveMapName: live.map.name,
        mapPhase: live.map.phase,
        roundPhase: live.round.phase,
        ctScore: live.map.ctScore,
        tScore: live.map.tScore,
        teamASide: nextSide,
        halftimeFormat: audioConfig.halftimeFormat,
        seriesFormat: curr.seriesFormat,
        teamASeriesScore: vetoAutoSync.teamASeriesScore,
        teamBSeriesScore: vetoAutoSync.teamBSeriesScore,
        currentMapName: vetoAutoSync.currentMapName,
        forfeitWinner: curr.forfeitWinner,
        matchedVetoStepId: vetoAutoSync.matchedStepId,
      });
      mapEndSeriesTrackerRef.current = mapEndStep.tracker;

      const resolvedSeriesA = mapEndStep.changed
        ? mapEndStep.teamASeriesScore
        : vetoAutoSync.teamASeriesScore;
      const resolvedSeriesB = mapEndStep.changed
        ? mapEndStep.teamBSeriesScore
        : vetoAutoSync.teamBSeriesScore;
      const resolvedCurrentMapName = mapEndStep.changed
        ? mapEndStep.currentMapName
        : vetoAutoSync.currentMapName;

      const streakChanged =
        nextTeamAStreak !== (curr.teamAWinStreak ?? 0) ||
        nextTeamBStreak !== (curr.teamBWinStreak ?? 0);
      const halfChanged =
        nextTeamAFirstHalf !== curr.teamAFirstHalfScore ||
        nextTeamBFirstHalf !== curr.teamBFirstHalfScore;
      const anySeriesOrVetoChanged = vetoAutoSync.changed || mapEndStep.changed;

      if (anySeriesOrVetoChanged && snapshotStateRef.current.activeFixtureId) {
        const activeFixId = snapshotStateRef.current.activeFixtureId;
        setFixtures((prevFixtures) => {
          const synced = syncActiveFixtureWithSeriesScores({
            fixtures: prevFixtures,
            activeFixtureId: activeFixId,
            teamASeriesScore: resolvedSeriesA,
            teamBSeriesScore: resolvedSeriesB,
            seriesFormat: curr.seriesFormat,
            forfeitWinner: curr.forfeitWinner,
          });
          if (!synced.changed) return prevFixtures;
          broadcastSync('FIXTURES', synced.fixtures, { skipLocalEditStamp: true });
          return synced.fixtures;
        });
      }

      if (!sideChanged && !streakChanged && !halfChanged && !anySeriesOrVetoChanged) return curr;
      const next: MatchConfig = {
        ...curr,
        teamASide: nextSide,
        teamAWinStreak: nextTeamAStreak,
        teamBWinStreak: nextTeamBStreak,
        teamAFirstHalfScore: nextTeamAFirstHalf,
        teamBFirstHalfScore: nextTeamBFirstHalf,
        ...(anySeriesOrVetoChanged
          ? {
              vetoSteps: vetoAutoSync.vetoSteps,
              teamASeriesScore: resolvedSeriesA,
              teamBSeriesScore: resolvedSeriesB,
              currentMapName: resolvedCurrentMapName,
            }
          : {}),
      };
      broadcastSync('MATCH_CONFIG', next, { skipLocalEditStamp: true });
      return next;
    });
  }, [
    live.map.ctScore,
    live.map.tScore,
    live.map.round,
    live.map.roundWins,
    live.map.name,
    live.map.phase,
    live.map.ctTeamName,
    live.map.tTeamName,
    live.round.phase,
    live.round.winTeam,
    live.players,
    teams,
    effectivePlayers,
    matchConfig.teamAId,
    matchConfig.teamBId,
    matchConfig.teamASide,
    audioConfig.halftimeFormat,
    socketStatus,
    isHudReceiverRoute,
    isObsMode,
    broadcastSync,
  ]);

  const pendingAutoWinnerTimerRef = useRef<number | null>(null);
  const prevMapWinnerDeclaredRef = useRef<boolean>(false);

  const clearPendingAutoWinnerTimer = useCallback(() => {
    if (pendingAutoWinnerTimerRef.current !== null) {
      window.clearTimeout(pendingAutoWinnerTimerRef.current);
      pendingAutoWinnerTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearPendingAutoWinnerTimer();
  }, [clearPendingAutoWinnerTimer]);

  const setActiveScene = useCallback(
    (scene: BroadcastScene) => {
      clearPendingAutoWinnerTimer();
      setActiveSceneState(scene);
      broadcastSync('SCENE', scene);
    },
    [broadcastSync, clearPendingAutoWinnerTimer],
  );

  // Auto-Director evaluation whenever live phases or scores update
  useEffect(() => {
    const nextPhase = { roundPhase: live.round.phase, mapPhase: live.map.phase };
    const mapWinnerNow = isMapWinnerDeclared({
      mapPhase: live.map.phase,
      ctScore: live.map.ctScore,
      tScore: live.map.tScore,
      halftimeFormat: audioConfig.halftimeFormat,
    });
    const justDeclaredWinner = mapWinnerNow && !prevMapWinnerDeclaredRef.current;
    if (!mapWinnerNow && prevMapWinnerDeclaredRef.current) {
      clearPendingAutoWinnerTimer();
    }
    prevMapWinnerDeclaredRef.current = mapWinnerNow;

    const prevRoundPhaseSnapshot = prevPhaseRef.current.roundPhase;
    const nextScene = evaluateAutoDirector(activeScene, prevPhaseRef.current, nextPhase, autoDirector);
    prevPhaseRef.current = nextPhase;

    // Optional Scene Composer auto-hide trigger: return to IN_GAME_HUD when a round goes live
    if (
      shouldAutoHideDynamicScene({
        activeScene,
        autoHideEnabled: Boolean(sceneSettings.dynamicScene?.autoHideOnLiveRound),
        prevRoundPhase: prevRoundPhaseSnapshot,
        nextRoundPhase: live.round.phase,
      })
    ) {
      setActiveScene('IN_GAME_HUD');
      return;
    }

    // When connected to server, let the authoritative server drive the 1.5s Winner scene switch
    // on passive HUD/OBS receivers; offline or manual local operator mode handles it directly.
    const shouldScheduleWinnerScene =
      (nextScene === 'FINAL_MAP_SCORE' || (justDeclaredWinner && autoDirector.autoSwitchWinnerOnGameOver)) &&
      activeScene !== 'FINAL_MAP_SCORE' &&
      activeScene !== 'SERIES_WINNER' &&
      !(socketStatus === 'CONNECTED' && (isHudReceiverRoute || isObsMode));

    if (shouldScheduleWinnerScene) {
      clearPendingAutoWinnerTimer();
      pendingAutoWinnerTimerRef.current = window.setTimeout(() => {
        pendingAutoWinnerTimerRef.current = null;
        if (!snapshotStateRef.current.autoDirector.autoSwitchWinnerOnGameOver) return;
        const currScene = snapshotStateRef.current.activeScene;
        const currMatchConfig = snapshotStateRef.current.matchConfig;
        const teamASide = currMatchConfig.teamASide === 'T' ? 'T' : 'CT';
        let justWonMapSlot: 'teamA' | 'teamB' | null = null;
        if (live.map.ctScore !== live.map.tScore) {
          const winningSide = live.map.ctScore > live.map.tScore ? 'CT' : 'T';
          justWonMapSlot = winningSide === teamASide ? 'teamA' : 'teamB';
        }
        const targetWinnerScene = resolvePostGameWinnerScene({
          matchConfig: currMatchConfig,
          isMapCompletionEvent: true,
          justWonMapSlot,
        });
        if (currScene === targetWinnerScene) return;
        if (snapshotStateRef.current.autoDirector.autoChooseWinnerModeOnGameOver !== false) {
          const activeFix = snapshotStateRef.current.fixtures.find(
            (f) => f.id === snapshotStateRef.current.activeFixtureId,
          );
          const resolvedMode = resolveWinnerModeForGameOver({
            activeFixture: activeFix,
            matchConfig: currMatchConfig,
          });
          setSceneSettings((prev) => {
            const next = { ...prev, winnerMode: resolvedMode };
            broadcastSync('SCENE_SETTINGS', next);
            return next;
          });
        }
        setActiveSceneState(targetWinnerScene);
        broadcastSync('SCENE', targetWinnerScene);
      }, AUTO_WINNER_SCENE_DELAY_MS);
      return;
    }

    if (nextScene && nextScene !== 'FINAL_MAP_SCORE') {
      setActiveScene(nextScene);
    }
  }, [
    live.round.phase,
    live.map.phase,
    live.map.ctScore,
    live.map.tScore,
    audioConfig.halftimeFormat,
    activeScene,
    sceneSettings.dynamicScene?.autoHideOnLiveRound,
    autoDirector,
    socketStatus,
    isHudReceiverRoute,
    isObsMode,
    broadcastSync,
    clearPendingAutoWinnerTimer,
    setActiveScene,
  ]);

  // Zero-Buffer Live CS2 & CS:GO GSI + Server Authoritative Socket.io Bridge Client
  useEffect(() => {
    let cancelled = false;
    let initialOperatorSyncChecked = false;

    const fetchAndHydrateFromServer = async (ignoreRecentEditGuard = false) => {
      try {
        const res = await fetch(`${socketUrl}/api/state`, { cache: 'no-store' });
        if (!res.ok) return false;
        const data = (await res.json()) as {
          hasData?: boolean;
          revision?: number;
          updatedAtMs?: number;
          preferences?: SharedClientPreferences;
          state?: StageXDatabaseSnapshot;
          gsiPlayerStats?: Record<string, ComputedGsiPlayerStats>;
          manualLiveTelemetry?: LiveGsiTelemetry | null;
          timeoutState?: TacticalTimeoutState | null;
          matchHistory?: MatchHistoryDatabase;
          clients?: BroadcastClientStats;
          profiles?: TournamentProfileSummary[];
          activeProfileId?: string | null;
          hudMode?: HudMode;
          gameSource?: GsiGameSource;
          killfeedEvents?: KillfeedEvent[];
        } | null;
        if (cancelled) return false;
        serverFetchSucceededRef.current = true;
        if (typeof data?.revision === 'number' && Number.isFinite(data.revision)) {
          serverRevisionRef.current = data.revision;
        }
        if (data?.preferences) {
          applyIncomingPreferences(data.preferences);
          if (
            sharedPreferencesRef.current.updatedAtMs > (data.preferences.updatedAtMs ?? 0) &&
            !isObsMode &&
            !isHudReceiverRouteRef.current
          ) {
            void fetch(`${socketUrl}/api/db/preferences`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ preferences: sharedPreferencesRef.current }),
            }).catch(() => {});
          }
        }
        if (Array.isArray(data?.killfeedEvents)) {
          setKillfeedEvents(data.killfeedEvents);
        }
        if (
          (data?.gameSource === 'CS2' || data?.gameSource === 'CSGO_LEGACY') &&
          (!gsiLastPacketMsRef.current ||
            Date.now() - gsiLastPacketMsRef.current > 10000 ||
            liveRef.current.gameSource === 'UNKNOWN')
        ) {
          const nextGameSource = data.gameSource;
          if (liveRef.current.gameSource !== nextGameSource) {
            liveRef.current = { ...liveRef.current, gameSource: nextGameSource };
            setLive((prev) =>
              prev.gameSource === nextGameSource ? prev : { ...prev, gameSource: nextGameSource },
            );
          }
        }
        if (data?.hudMode !== undefined) {
          setHudModeState(sanitizeHudMode(data.hudMode));
        } else if (data?.state?.hudMode !== undefined) {
          setHudModeState(sanitizeHudMode(data.state.hudMode));
        }
        if (data?.clients) {
          setClientStats(data.clients);
        }
        if (Array.isArray(data?.profiles)) {
          setTournamentProfiles(data.profiles);
          setActiveProfileId(data.activeProfileId ?? null);
          if (!isObsMode) {
            saveToStorage(STORAGE_KEYS.ACTIVE_PROFILE_ID, data.activeProfileId ?? null);
          }
        }
        if (data?.gsiPlayerStats) {
          setLatestGsiPlayerStats(data.gsiPlayerStats);
        }
        if (data?.matchHistory) {
          const sanitizedHist = sanitizeMatchHistoryDatabase(data.matchHistory);
          setMatchHistory(sanitizedHist);
          if (!isObsMode) {
            void saveMatchHistoryMirrorToIndexedDb(sanitizedHist);
          }
        }
        if (data?.timeoutState && typeof data.timeoutState.ctTimeoutsRemaining === 'number') {
          setTimeoutState(data.timeoutState);
        }
        if (data?.hasData && data.state?.tournament) {
          const recentlyEditedLocally =
            lastLocalEditAtMsRef.current > 0 && Date.now() - lastLocalEditAtMsRef.current < 2500;
          if (
            isHudReceiverRouteRef.current ||
            (!recentlyEditedLocally &&
              (ignoreRecentEditGuard || Date.now() - lastLocalEditAtMsRef.current >= 2500))
          ) {
            applySnapshot(data.state);
            if (!isObsMode) {
              void saveSnapshotMirrorToIndexedDb(data.state);
            }
          }
          if (
            data.manualLiveTelemetry &&
            (!gsiLastPacketMsRef.current || Date.now() - gsiLastPacketMsRef.current > 10000)
          ) {
            const nextLive = data.manualLiveTelemetry;
            liveRef.current = nextLive;
            setLive((prev) => {
              setLiveLedger((currLedger) =>
                advanceLiveLedgerFromTelemetry(currLedger, prev, nextLive, nextLive.updatedAt ?? Date.now()),
              );
              return nextLive;
            });
          }
          initialOperatorSyncChecked = true;
          return true;
        }
        if (!data?.hasData && !isObsMode && !isHudReceiverRouteRef.current) {
          const idbMirror = await loadSnapshotMirrorFromIndexedDb();
          const currentLocalSnapshot = buildExportTournamentDb(snapshotStateRef.current);
          const candidateBootstrap =
            idbMirror?.snapshot &&
            shouldBootstrapServerFromClient({
              serverHasData: false,
              serverFetchSucceeded: true,
              localSnapshot: idbMirror.snapshot,
            })
              ? idbMirror.snapshot
              : shouldBootstrapServerFromClient({
                  serverHasData: false,
                  serverFetchSucceeded: true,
                  localSnapshot: currentLocalSnapshot,
                })
              ? currentLocalSnapshot
              : null;
          if (candidateBootstrap) {
            applySnapshot(candidateBootstrap);
            void fetch(`${socketUrl}/api/sync`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(candidateBootstrap),
            }).catch(() => {});
          }
        }
        return false;
      } catch {
        return false;
      } finally {
        if (!cancelled) {
          setIsServerHydrated(true);
          setHasCompletedInitialServerFetch(true);
        }
      }
    };

    // Safety timer so OBS never hangs blank if backend takes too long or is offline
    const safetyTimer = window.setTimeout(() => {
      if (!cancelled) {
        setIsServerHydrated(true);
        setHasCompletedInitialServerFetch(true);
      }
    }, 1200);

    // Fetch complete current state BEFORE rendering defaults on OBS / receiver
    void fetchAndHydrateFromServer(true);

    let hasEverConnected = false;
    let disconnectGraceTimer: number | null = null;
    const clearDisconnectGraceTimer = () => {
      if (disconnectGraceTimer !== null) {
        window.clearTimeout(disconnectGraceTimer);
        disconnectGraceTimer = null;
      }
    };

    setSocketStatus('CONNECTING');
    const initialIsOverlay =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('overlay') === 'true';
    const socket: Socket = io(socketUrl, {
      auth: {
        role: isHudReceiverRouteRef.current ? 'hud' : 'operator',
        isObs: isObsMode,
        isOverlay: initialIsOverlay,
        gsiPayloadOnly: true,
      },
      transports: ['websocket', 'polling'],
      upgrade: true,
      rememberUpgrade: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      randomizationFactor: 0.3,
      timeout: 10000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      if (cancelled) return;
      clearDisconnectGraceTimer();
      const isReconnect = hasEverConnected;
      hasEverConnected = true;
      setSocketStatus('CONNECTED');
      const isOverlayQuery =
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('overlay') === 'true';
      socket.emit('stagex:register_client', {
        role: isHudReceiverRouteRef.current ? 'hud' : 'operator',
        isObs: isObsMode,
        isOverlay: isOverlayQuery,
      });
      if (!isReconnect && !initialOperatorSyncChecked) {
        void fetchAndHydrateFromServer(isHudReceiverRouteRef.current);
      } else if (isReconnect && pendingLocalPushRef.current && !isHudReceiverRouteRef.current && !isObsMode) {
        const pendingSnapshot = buildExportTournamentDb(snapshotStateRef.current);
        void pushSnapshotToServer(pendingSnapshot).then((ok) => {
          if (ok) pendingLocalPushRef.current = false;
        });
      }
    });

    socket.on('connect_error', (err) => {
      if (cancelled) return;
      console.warn('[StageX Socket] connect_error:', err?.message ?? err);
      if (!hasEverConnected) {
        setSocketStatus('ERROR');
        return;
      }
      if (disconnectGraceTimer === null) {
        disconnectGraceTimer = window.setTimeout(() => {
          disconnectGraceTimer = null;
          if (!cancelled && !socket.connected) {
            setSocketStatus('ERROR');
          }
        }, 1500);
      }
    });

    socket.on('disconnect', (reason) => {
      if (cancelled) return;
      console.warn('[StageX Socket] disconnect:', reason);
      if (reason === 'io client disconnect') {
        clearDisconnectGraceTimer();
        setSocketStatus('DISCONNECTED');
        return;
      }
      if (disconnectGraceTimer === null) {
        disconnectGraceTimer = window.setTimeout(() => {
          disconnectGraceTimer = null;
          if (!cancelled && !socket.connected) {
            setSocketStatus('DISCONNECTED');
          }
        }, 1500);
      }
    });

    socket.on('stagex:clients', (stats: BroadcastClientStats) => {
      if (!cancelled && stats && typeof stats.totalClients === 'number') {
        setClientStats(stats);
      }
    });

    socket.on('gsi:debug_history', (history: GsiDebugLogEntry[]) => {
      if (!cancelled && Array.isArray(history)) {
        setGsiDebugLogs(history.slice(0, 25));
      }
    });

    let activeHostTimescaleLocal = clampHostTimescale(liveRef.current.round.hostTimescale, 1);

    socket.on(
      'stagex:timescale_sync',
      (data: { hostTimescale?: number; source?: string; updatedAtMs?: number }) => {
        if (cancelled) return;
        const nextScale = clampHostTimescale(data?.hostTimescale, 1);
        activeHostTimescaleLocal = nextScale;
        const prev = liveRef.current;
        if (Math.abs((prev.round.hostTimescale ?? 1) - nextScale) < 0.004) return;
        const next: LiveGsiTelemetry = {
          ...prev,
          round: {
            ...prev.round,
            hostTimescale: nextScale,
          },
        };
        liveRef.current = next;
        setLive(next);
      },
    );

    let lastImmediateGsiSig = '';
    let lastImmediateGsiAtMs = 0;
    let lastGsiCommitPerfMs = 0;
    let lastGsiLastPacketStateMs = 0;
    let pendingGsiFlushCancel: (() => void) | null = null;
    let hasPendingGsiCommit = false;
    let pendingGsiPacketMs = 0;
    let clientRoundRegressionGuard = createRoundRegressionGuardState();

    const areGsiPlayerStatsEqual = (
      prev: Record<string, ComputedGsiPlayerStats>,
      next: Record<string, ComputedGsiPlayerStats>,
    ): boolean => {
      if (prev === next) return true;
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (prevKeys.length !== nextKeys.length) return false;
      for (let i = 0; i < nextKeys.length; i += 1) {
        const key = nextKeys[i];
        const a = prev[key];
        const b = next[key];
        if (!a || !b) return false;
        if (
          a.statKills !== b.statKills ||
          a.statDeaths !== b.statDeaths ||
          a.statHeadshots !== b.statHeadshots ||
          a.statDamage !== b.statDamage ||
          a.statRoundsPlayed !== b.statRoundsPlayed ||
          a.statAdr !== b.statAdr ||
          a.statKd !== b.statKd ||
          a.statHsPercent !== b.statHsPercent ||
          a.signatureWeapon !== b.signatureWeapon
        ) {
          return false;
        }
        const aWk = a.statWeaponKills;
        const bWk = b.statWeaponKills;
        if (aWk !== bWk) {
          const aWkKeys = aWk ? Object.keys(aWk) : [];
          const bWkKeys = bWk ? Object.keys(bWk) : [];
          if (aWkKeys.length !== bWkKeys.length) return false;
          for (let j = 0; j < bWkKeys.length; j += 1) {
            const wk = bWkKeys[j];
            if ((aWk?.[wk] ?? 0) !== (bWk?.[wk] ?? 0)) return false;
          }
        }
      }
      return true;
    };

    const isOverlayMode =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('overlay') === 'true';
    let lastCommittedTracker = roundDamageTrackerRef.current;
    let lastCommittedLedger = liveLedgerRef.current;
    let pendingWinStreaksCommit: { authA: number; authB: number } | null = null;
    let pendingPlayerStatsPatchCommit: Record<string, ComputedGsiPlayerStats> | null = null;

    const flushPendingGsiCommit = () => {
      if (pendingGsiFlushCancel) {
        pendingGsiFlushCancel();
        pendingGsiFlushCancel = null;
      }
      if (cancelled) return;
      const hadTelemetry = hasPendingGsiCommit;
      const winStreaksToCommit = pendingWinStreaksCommit;
      const playerStatsToCommit = pendingPlayerStatsPatchCommit;
      if (!hadTelemetry && !winStreaksToCommit && !playerStatsToCommit) return;

      hasPendingGsiCommit = false;
      pendingWinStreaksCommit = null;
      pendingPlayerStatsPatchCommit = null;
      lastGsiCommitPerfMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

      if (hadTelemetry) {
        const nextLive = liveRef.current;
        const nextTracker = roundDamageTrackerRef.current;
        const nextLedger = liveLedgerRef.current;
        const packetMs = pendingGsiPacketMs || Date.now();

        // Mark prevLiveForTrackerRef before setLive so the fallback useEffect([live])
        // does not schedule a redundant second full-HUD React render.
        prevLiveForTrackerRef.current = nextLive;

        const isHudOrObs = isHudReceiverRouteRef.current || isObsMode;
        if (!isHudOrObs || packetMs - lastGsiLastPacketStateMs >= 1000 || lastGsiLastPacketStateMs === 0) {
          lastGsiLastPacketStateMs = packetMs;
          setGsiLastPacketMs(packetMs);
        }
        setLive(nextLive);
        if (nextTracker !== lastCommittedTracker) {
          lastCommittedTracker = nextTracker;
          setRoundDamageTracker(nextTracker);
        }
        if (nextLedger !== lastCommittedLedger) {
          lastCommittedLedger = nextLedger;
          setLiveLedger(nextLedger);
        }
      }

      if (winStreaksToCommit) {
        const { authA, authB } = winStreaksToCommit;
        setMatchConfig((curr) => {
          if ((curr.teamAWinStreak ?? 0) === authA && (curr.teamBWinStreak ?? 0) === authB) {
            return curr;
          }
          isRemoteSyncRef.current = true;
          return {
            ...curr,
            teamAWinStreak: authA,
            teamBWinStreak: authB,
          };
        });
      }

      if (playerStatsToCommit) {
        setLatestGsiPlayerStats((prevStats) =>
          areGsiPlayerStatsEqual(prevStats, playerStatsToCommit) ? prevStats : playerStatsToCommit,
        );
      }
    };

    const summarizeAliveAndHp = (playersList: LiveGsiTelemetry['players']): [number, number] => {
      let alive = 0;
      let hpSum = 0;
      for (let i = 0; i < playersList.length; i += 1) {
        const p = playersList[i];
        if (p.hp > 0) {
          alive += 1;
          hpSum += p.hp;
        }
      }
      return [alive, hpSum];
    };

    const enqueueGsiTelemetryUpdate = (
      prev: LiveGsiTelemetry,
      next: LiveGsiTelemetry,
      packetMs: number,
    ) => {
      // Advance refs synchronously on every single packet so no damage, kill, or shot is ever lost
      liveRef.current = next;
      notifyLiveTelemetrySubscribers(next);
      gsiLastPacketMsRef.current = packetMs;
      roundDamageTrackerRef.current = advanceRoundDamageTracker(
        roundDamageTrackerRef.current,
        prev,
        next,
      );
      liveLedgerRef.current = advanceLiveLedgerFromTelemetry(
        liveLedgerRef.current,
        prev,
        next,
        packetMs,
      );
      hasPendingGsiCommit = true;
      pendingGsiPacketMs = packetMs;

      const [prevAlive, prevHpSum] = summarizeAliveAndHp(prev.players);
      const [nextAlive, nextHpSum] = summarizeAliveAndHp(next.players);

      const isStructuralTransition =
        prev.round.phase !== next.round.phase ||
        prev.map.round !== next.map.round ||
        prev.map.phase !== next.map.phase ||
        prev.map.ctScore !== next.map.ctScore ||
        prev.map.tScore !== next.map.tScore ||
        prev.round.bombState !== next.round.bombState;

      const isKillOrFocusTick =
        prev.focusedSteamId64 !== next.focusedSteamId64 || prevAlive !== nextAlive;
      const isCombatOrFocusTick = isKillOrFocusTick || nextHpSum < prevHpSum;

      const isHudOrObs = isHudReceiverRouteRef.current || isObsMode;
      const isHiddenDirector =
        !isHudOrObs &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden';
      const isUnfocusedDirector =
        !isHudOrObs &&
        !isHiddenDirector &&
        typeof document !== 'undefined' &&
        typeof document.hasFocus === 'function' &&
        !document.hasFocus();

      // Hidden/unfocused Director windows still advance liveRef/tracker/ledger synchronously on every packet
      // above, but only force immediate React UI commits on structural phase/score/bomb transitions so CS2
      // gunfights never cause 30Hz background re-render storms while StageX is behind CS2/OBS or in tray.
      // Transparent overlay and OBS Browser Source modes batch spray-damage HP ticks at 66ms (~15Hz) while
      // keeping kills, focus switches, and structural phase/score/bomb transitions instant so OBS never lags
      // behind CS2 on single-PC setups.
      const isLowOverheadBroadcast = isOverlayMode || isObsMode;
      const shouldFlushImmediately = isLowOverheadBroadcast
        ? isStructuralTransition || isKillOrFocusTick
        : isHiddenDirector || isUnfocusedDirector
          ? isStructuralTransition
          : isStructuralTransition || isCombatOrFocusTick;

      const minCommitIntervalMs = isHiddenDirector
        ? 1500
        : isUnfocusedDirector
          ? 500
          : isLowOverheadBroadcast
            ? 66
            : 16;
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsedMs = nowPerf - lastGsiCommitPerfMs;

      if (shouldFlushImmediately || elapsedMs >= minCommitIntervalMs) {
        flushPendingGsiCommit();
      } else if (!pendingGsiFlushCancel) {
        const waitMs = Math.max(4, Math.ceil(minCommitIntervalMs - elapsedMs));
        pendingGsiFlushCancel = scheduleUnthrottledTimeout(flushPendingGsiCommit, waitMs);
      }
    };

    const buildGsiPayloadSig = (raw: RawCs2GsiPayload): string => {
      let playerDigest = '';
      if (raw.allplayers) {
        const entries = Object.values(raw.allplayers);
        let aliveCount = 0;
        let hpSum = 0;
        let moneySum = 0;
        // Fast spatial/aim checksum so movement, rotation, and grenade packets arriving within
        // 40ms are NEVER falsely dropped as "rapid duplicates" by isRapidDuplicate.
        let motionHash = 2166136261 >>> 0;
        const mixStr = (s: string | undefined) => {
          if (!s) return;
          for (let j = 0; j < s.length; j += 1) {
            motionHash = Math.imul(motionHash ^ s.charCodeAt(j), 16777619) >>> 0;
          }
        };
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          const st = entry?.state;
          const hp = typeof st?.health === 'number' ? st.health : Number(st?.health ?? 0);
          const money = typeof st?.money === 'number' ? st.money : Number(st?.money ?? 0);
          if (Number.isFinite(hp) && hp > 0) {
            aliveCount += 1;
            hpSum += Math.round(hp);
          }
          if (Number.isFinite(money)) {
            moneySum += Math.round(money);
          }
          if (typeof entry?.position === 'string') mixStr(entry.position);
          if (typeof entry?.forward === 'string') mixStr(entry.forward);
        }
        const rawGrenades = raw.grenades ?? raw.allgrenades;
        let grenadeCount = 0;
        if (rawGrenades) {
          const gVals = Object.values(rawGrenades);
          grenadeCount = gVals.length;
          for (let i = 0; i < gVals.length; i += 1) {
            const g = gVals[i];
            if (typeof g?.position === 'string') mixStr(g.position);
            if (typeof g?.effecttime === 'string' || typeof g?.effecttime === 'number') {
              mixStr(String(g.effecttime));
            }
          }
        }
        playerDigest = `${entries.length}:${aliveCount}:${hpSum}:${moneySum}:${grenadeCount}:${motionHash.toString(36)}`;
      }
      return `${raw.map?.name ?? ''}|${raw.map?.phase ?? ''}|${raw.map?.round ?? ''}|${raw.map?.team_ct?.score ?? ''}:${raw.map?.team_t?.score ?? ''}|${raw.round?.phase ?? ''}|${raw.bomb?.state ?? raw.round?.bomb ?? ''}:${raw.bomb?.countdown ?? ''}|${raw.phase_countdowns?.phase ?? ''}:${raw.phase_countdowns?.phase_ends_in ?? ''}|${raw.player?.steamid ?? ''}:${raw.player?.state?.health ?? ''}:${typeof raw.player?.position === 'string' ? raw.player.position : ''}|${playerDigest}`;
    };

    const passesClientRoundGuard = (raw: RawCs2GsiPayload, nowMs: number): boolean => {
      if (!raw.map) return true;
      const rawProviderTs = raw.provider?.timestamp;
      const providerTimestamp =
        typeof rawProviderTs === 'number' && Number.isFinite(rawProviderTs)
          ? rawProviderTs
          : undefined;
      const rawCtScore =
        typeof raw.map.team_ct?.score === 'number'
          ? raw.map.team_ct.score
          : Number(raw.map.team_ct?.score ?? 0);
      const rawTScore =
        typeof raw.map.team_t?.score === 'number'
          ? raw.map.team_t.score
          : Number(raw.map.team_t?.score ?? 0);
      const rawRound =
        typeof raw.map.round === 'number' ? raw.map.round : Number(raw.map.round ?? 0);
      const canonicalRound =
        (raw.map.phase ?? '').trim().toLowerCase() === 'warmup'
          ? rawRound
          : resolveCanonicalCompletedRounds(rawRound, rawCtScore, rawTScore);
      const check = evaluateGsiRoundProgression(
        clientRoundRegressionGuard,
        {
          mapName: raw.map.name ?? '',
          mapPhase: raw.map.phase,
          round: canonicalRound,
          roundPhase: raw.round?.phase ?? '',
          ctScore: rawCtScore,
          tScore: rawTScore,
          providerTimestamp,
          phaseCountdownType: raw.phase_countdowns?.phase,
        },
        nowMs,
      );
      clientRoundRegressionGuard = check.nextState;
      return check.accepted;
    };

    socket.on(
      'gsi:payload',
      (data: {
        payload: RawCs2GsiPayload;
        receivedAtMs?: number;
        ageMs?: number;
        isCachedReplay?: boolean;
        debugEntry?: GsiDebugLogEntry;
        hostTimescale?: number;
        playerStatsPatch?: Record<string, ComputedGsiPlayerStats>;
        winStreaks?: {
          teamAWinStreak: number;
          teamBWinStreak: number;
          roundWinnersByNumber?: Record<number, 'TeamA' | 'TeamB'>;
        };
      }) => {
        if (cancelled || !data?.payload) return;
        let timescaleChanged = false;
        if (typeof data.hostTimescale === 'number' && Number.isFinite(data.hostTimescale)) {
          const clampedScale = clampHostTimescale(data.hostTimescale, 1);
          timescaleChanged = Math.abs(activeHostTimescaleLocal - clampedScale) >= 0.004;
          activeHostTimescaleLocal = clampedScale;
        }
        const incomingSig = buildGsiPayloadSig(data.payload);
        const nowLocalMs = Date.now();
        const packetMs =
          data.isCachedReplay && typeof data.ageMs === 'number' && Number.isFinite(data.ageMs)
            ? Math.max(0, nowLocalMs - Math.max(0, data.ageMs))
            : nowLocalMs;

        // Ignore stale cached reconnect replays when we already hold a fresher live state
        if (
          data.isCachedReplay &&
          (liveRef.current.updatedAt ?? 0) > 0 &&
          packetMs < (liveRef.current.updatedAt ?? 0)
        ) {
          return;
        }

        const isRapidDuplicate =
          !data.isCachedReplay &&
          Boolean(incomingSig) &&
          incomingSig === lastImmediateGsiSig &&
          nowLocalMs - lastImmediateGsiAtMs < 40 &&
          (liveRef.current.updatedAt ?? 0) > 0;

        let next = liveRef.current;
        if (!isRapidDuplicate) {
          if (!passesClientRoundGuard(data.payload, nowLocalMs)) {
            return;
          }
          lastImmediateGsiSig = incomingSig;
          lastImmediateGsiAtMs = nowLocalMs;
          const prev = liveRef.current;
          const parsed = parseRawGsiPayload(data.payload, prev, packetMs);
          next =
            parsed.round.hostTimescale === activeHostTimescaleLocal
              ? parsed
              : { ...parsed, round: { ...parsed.round, hostTimescale: activeHostTimescaleLocal } };
          enqueueGsiTelemetryUpdate(prev, next, packetMs);
        } else if (timescaleChanged) {
          next = {
            ...liveRef.current,
            round: {
              ...liveRef.current.round,
              hostTimescale: activeHostTimescaleLocal,
            },
          };
          liveRef.current = next;
          prevLiveForTrackerRef.current = next;
          setLive(next);
        }

        if (data.winStreaks) {
          const authA = Math.max(0, Math.floor(data.winStreaks.teamAWinStreak ?? 0));
          const authB = Math.max(0, Math.floor(data.winStreaks.teamBWinStreak ?? 0));
          consecutiveWinTrackerRef.current = {
            ...consecutiveWinTrackerRef.current,
            teamAConsecutiveWins: authA,
            teamBConsecutiveWins: authB,
            lastCtScore: next.map.ctScore,
            lastTScore: next.map.tScore,
            lastScoredRoundKey: next.map.ctScore + next.map.tScore,
            lastRoundPhase: next.round.phase,
            scoreIncrementedInCurrentRound: next.round.phase === 'over',
            hasBaselineScore: true,
            lastObservedRound: next.map.round,
            lastMapName: (next.map.name ?? '').trim().toLowerCase(),
            ...(data.winStreaks.roundWinnersByNumber
              ? { roundWinnersByNumber: { ...data.winStreaks.roundWinnersByNumber } }
              : {}),
          };
          pendingWinStreaksCommit = { authA, authB };
        }
        if (data.playerStatsPatch && typeof data.playerStatsPatch === 'object') {
          pendingPlayerStatsPatchCommit = data.playerStatsPatch;
        }
        // Flush secondary commits together with the throttled telemetry batch (never trigger extra
        // unthrottled React context renders between overlay throttle ticks).
        if ((pendingWinStreaksCommit || pendingPlayerStatsPatchCommit) && !hasPendingGsiCommit) {
          if (!isOverlayMode && !isObsMode) {
            flushPendingGsiCommit();
          } else if (!pendingGsiFlushCancel) {
            const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const waitMs = Math.max(4, Math.ceil(66 - (nowPerf - lastGsiCommitPerfMs)));
            if (waitMs <= 4) {
              flushPendingGsiCommit();
            } else {
              pendingGsiFlushCancel = scheduleUnthrottledTimeout(flushPendingGsiCommit, waitMs);
            }
          }
        }
        if (!isHudReceiverRoute && !isObsMode) {
          const isDirectorHidden =
            typeof document !== 'undefined' && document.visibilityState === 'hidden';
          if (!isDirectorHidden) {
            const entry =
              data.debugEntry ??
              buildGsiDebugEntry(
                data.payload,
                detectGsiGameVersion(data.payload, next.gameSource),
                packetMs,
              );
            setGsiDebugLogs((prevLogs) => {
              if (prevLogs[0]?.id === entry.id) return prevLogs;
              return [entry, ...prevLogs].slice(0, 25);
            });
          }
          if (!socket.connected) {
            broadcastSync('LIVE_TELEMETRY', next, { skipLocalEditStamp: true });
          }
        }
      },
    );

    socket.on('stagex:stats_reset', (data?: { steamId64?: string | null }) => {
      if (cancelled) return;
      const targetId = data?.steamId64 ?? null;
      if (!targetId) {
        const freshTracker = createInitialRoundDamageTracker();
        roundDamageTrackerRef.current = freshTracker;
        setLatestGsiPlayerStats({});
        setRoundDamageTracker(freshTracker);
      } else {
        setLatestGsiPlayerStats((prev) => {
          const next = { ...prev };
          delete next[targetId];
          return next;
        });
      }
      isRemoteSyncRef.current = true;
      setPlayers((prev) => resetPlayersGsiStats(prev, targetId));
    });

    socket.on('stagex:live_sync', (nextLive: LiveGsiTelemetry) => {
      if (cancelled || !nextLive || !nextLive.map) return;
      if (gsiLastPacketMsRef.current && Date.now() - gsiLastPacketMsRef.current <= 10000) {
        return;
      }
      liveRef.current = nextLive;
      setLive((prev) => {
        setLiveLedger((currLedger) =>
          advanceLiveLedgerFromTelemetry(currLedger, prev, nextLive, nextLive.updatedAt ?? Date.now()),
        );
        return nextLive;
      });
    });

    socket.on('stagex:sync', (snap: StageXDatabaseSnapshot) => {
      if (cancelled || !snap || !snap.tournament) return;
      if (!isHudReceiverRouteRef.current) {
        const activeTag =
          typeof document !== 'undefined' ? document.activeElement?.tagName : undefined;
        const isTypingInInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
        if (
          pendingLocalPushRef.current ||
          inFlightSyncCountRef.current > 0 ||
          localEditVersionRef.current > lastPushedLocalEditVersionRef.current ||
          Date.now() - lastLocalEditAtMsRef.current < 2500 ||
          isTypingInInput
        ) {
          return;
        }
      }
      applySnapshot(snap);
      if (!isObsMode && !isHudReceiverRouteRef.current) {
        void saveSnapshotMirrorToIndexedDb(snap);
      }
      setIsServerHydrated(true);
    });

    socket.on('stagex:preferences_sync', (incomingPrefs: unknown) => {
      if (cancelled || !incomingPrefs) return;
      applyIncomingPreferences(incomingPrefs);
    });

    socket.on(
      'stagex:hud_mode_sync',
      (payload: { hudMode?: unknown }) => {
        if (cancelled || !payload || typeof payload !== 'object') return;
        if (payload.hudMode !== undefined) {
          setHudModeState(sanitizeHudMode(payload.hudMode));
        }
      },
    );

    socket.on('stagex:broll_sync', (nextBranding: TournamentBranding) => {
      if (cancelled || !nextBranding || typeof nextBranding !== 'object') return;
      isRemoteSyncRef.current = true;
      setBranding((prev) => mergeIncomingBranding(prev, nextBranding));
    });

    socket.on('stagex:timeout_sync', (nextTimeout: TacticalTimeoutState) => {
      if (cancelled || !nextTimeout) return;
      setTimeoutState(nextTimeout);
    });

    socket.on('stagex:match_history', (nextHistory: MatchHistoryDatabase) => {
      if (cancelled || !nextHistory) return;
      const sanitized = sanitizeMatchHistoryDatabase(nextHistory);
      setMatchHistory(sanitized);
    });

    socket.on('stagex:profiles_sync', (payload: TournamentProfilesPayload) => {
      if (cancelled || !payload || !Array.isArray(payload.profiles)) return;
      if (isOverlayMode) return;
      setTournamentProfiles(payload.profiles);
      setActiveProfileId(payload.activeProfileId ?? null);
      if (!isObsMode && !isHudReceiverRouteRef.current) {
        saveToStorage(STORAGE_KEYS.ACTIVE_PROFILE_ID, payload.activeProfileId ?? null);
      }
    });

    socket.on('stagex:audio_command', (cmd: BroadcastAudioCommand) => {
      if (cancelled || !cmd || typeof cmd.type !== 'string') return;
      setLastAudioCommand(cmd);

      if (cmd.type === 'PLAY_TRACK' && cmd.trackId) {
        isRemoteSyncRef.current = true;
        setAudioConfig((prev) => ({
          ...prev,
          activeCategory: cmd.category ?? prev.activeCategory,
          currentTrackId: cmd.trackId ?? prev.currentTrackId,
          isPlaying: true,
          categoryTrackCursor: cmd.category
            ? { ...(prev.categoryTrackCursor ?? {}), [cmd.category]: cmd.trackId }
            : prev.categoryTrackCursor,
        }));
        if (cmd.trackName || cmd.trackAuthor) {
          setBreakTimer((prevBreak) => ({
            ...prevBreak,
            trackName: (cmd.trackName ?? '').trim() || prevBreak.trackName,
            trackAuthor: (cmd.trackAuthor ?? '').trim() || prevBreak.trackAuthor,
          }));
        }
      } else if (cmd.type === 'FADE_OUT_STOP') {
        setAudioConfig((prev) => ({
          ...prev,
          fadeOutNonce: cmd.fadeOutNonce ?? cmd.triggeredAtMs ?? Date.now(),
        }));
      } else if (cmd.type === 'STOP') {
        setAudioConfig((prev) => ({
          ...prev,
          isPlaying: false,
        }));
      }
    });

    socket.on('stagex:stinger_command', (cmd: BroadcastStingerCommand) => {
      if (cancelled || !cmd || typeof cmd.action !== 'string') return;
      setLastStingerCommand(cmd);
    });

    socket.on('stagex:force_refresh', () => {
      if (cancelled) return;
      if (isHudReceiverRouteRef.current) {
        setForceRefreshNonce((n) => n + 1);
      }
      void fetchAndHydrateFromServer(true);
    });

    socket.on('director:timeline', (timeline: DirectorTimeline | null) => {
      if (cancelled) return;
      setDirectorTimeline(timeline && typeof timeline === 'object' ? timeline : null);
    });

    socket.on('director:demo_progress', (progress: DemoAnalysisProgress) => {
      if (cancelled || !progress || typeof progress !== 'object') return;
      setDemoAnalysisProgress(progress);
    });

    socket.on('stagex:obs_replay_status', (status: ObsReplayStatus) => {
      if (cancelled || !status || typeof status !== 'object') return;
      setObsReplayStatus(status);
    });

    socket.on(
      'stagex:game_source',
      (payload: {
        gameSource?: GsiGameSource;
        hlaeTargetGame?: HlaeTargetGameSetting;
        bridgeTargetGame?: string;
        origin?: string;
        updatedAtMs?: number;
      }) => {
        if (cancelled || !payload || typeof payload !== 'object') return;
        if (
          payload.hlaeTargetGame === 'AUTO' ||
          payload.hlaeTargetGame === 'CS2' ||
          payload.hlaeTargetGame === 'CSGO_LEGACY' ||
          payload.hlaeTargetGame === 'BOTH'
        ) {
          setHlaeTargetGame(payload.hlaeTargetGame);
        }
        if (typeof payload.bridgeTargetGame === 'string' && payload.bridgeTargetGame) {
          setBridgeTargetGame(payload.bridgeTargetGame);
        }
        const nextSource = payload.gameSource;
        if (nextSource !== 'CS2' && nextSource !== 'CSGO_LEGACY') return;
        if (liveRef.current.gameSource !== nextSource) {
          liveRef.current = { ...liveRef.current, gameSource: nextSource };
          setLive((prev) =>
            prev.gameSource === nextSource ? prev : { ...prev, gameSource: nextSource },
          );
        }
      },
    );

    socket.on(
      'stagex:killfeed_sync',
      (payload: {
        events?: KillfeedEvent[];
        status?: KillfeedServiceStatus;
        serverNowMs?: number;
      }) => {
        if (cancelled || !payload || typeof payload !== 'object') return;
        if (typeof payload.serverNowMs === 'number' && Number.isFinite(payload.serverNowMs)) {
          const nextOffset = payload.serverNowMs - Date.now();
          setKillfeedClockOffsetMs((prev) =>
            Math.abs(nextOffset - prev) > 150 ? nextOffset : prev,
          );
        }
        if (Array.isArray(payload.events)) {
          setKillfeedEvents(payload.events);
        }
        if (payload.status && typeof payload.status === 'object') {
          setKillfeedStatus(payload.status);
        }
      },
    );

    const handleWindowWakeSync = () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetch(`${socketUrl}/api/db/revision`, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            rev: {
              revision?: number;
              preferencesUpdatedAtMs?: number;
            } | null,
          ) => {
            if (cancelled || !rev) return;
            const newerRevision =
              typeof rev.revision === 'number' && rev.revision > serverRevisionRef.current;
            const newerPrefs =
              typeof rev.preferencesUpdatedAtMs === 'number' &&
              rev.preferencesUpdatedAtMs > sharedPreferencesRef.current.updatedAtMs;
            if (newerRevision || newerPrefs) {
              void fetchAndHydrateFromServer(false);
            }
          },
        )
        .catch(() => {
          // ignore wake sync error
        });
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleWindowWakeSync);
      document.addEventListener('visibilitychange', handleWindowWakeSync);
    }

    return () => {
      cancelled = true;
      if (pendingGsiFlushCancel) {
        pendingGsiFlushCancel();
        pendingGsiFlushCancel = null;
      }
      clearDisconnectGraceTimer();
      window.clearTimeout(safetyTimer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleWindowWakeSync);
        document.removeEventListener('visibilitychange', handleWindowWakeSync);
      }
      socketRef.current = null;
      socket.disconnect();
    };
  }, [socketUrl, applySnapshot, applyIncomingPreferences, isObsMode, broadcastSync, pushSnapshotToServer]);

  // Update registered client role cleanly on SPA route changes without tearing down Socket.io
  useEffect(() => {
    const sock = socketRef.current;
    if (!sock?.connected) return;
    const isOverlayQuery =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('overlay') === 'true';
    sock.emit('stagex:register_client', {
      role: isHudReceiverRoute ? 'hud' : 'operator',
      isObs: isObsMode,
      isOverlay: isOverlayQuery,
    });
  }, [isHudReceiverRoute, isObsMode]);

  // Immediate authoritative sync whenever ANY Director/Admin state changes locally
  useEffect(() => {
    if (isHudReceiverRoute || isObsMode) return;
    if (!isServerHydrated || !hasCompletedInitialServerFetch) return;
    if (!serverFetchSucceededRef.current) return;
    const hasUnpushedLocalEdit =
      localEditVersionRef.current > lastPushedLocalEditVersionRef.current;
    if (isRemoteSyncRef.current && !hasUnpushedLocalEdit) {
      isRemoteSyncRef.current = false;
      return;
    }
    if (!hasUnpushedLocalEdit && !pendingLocalPushRef.current) {
      return;
    }
    isRemoteSyncRef.current = false;

    const targetEditVersion = localEditVersionRef.current;
    pendingLocalPushRef.current = true;
    const timer = window.setTimeout(() => {
      if (targetEditVersion <= lastPushedLocalEditVersionRef.current && !pendingLocalPushRef.current) {
        return;
      }
      const snapshot = buildExportTournamentDb({
        tournament,
        teams,
        players,
        fixtures,
        activeFixtureId,
        matchConfig,
        overlayFlags,
        branding,
        breakTimer,
        autoDirector,
        activeScene,
        sceneSettings,
        fixturesScene,
        audioConfig,
      });
      void saveSnapshotMirrorToIndexedDb(snapshot);
      inFlightSyncCountRef.current += 1;
      lastLocalEditAtMsRef.current = Date.now();
      void pushSnapshotToServer(snapshot)
        .then((ok) => {
          if (ok) {
            lastPushedLocalEditVersionRef.current = Math.max(
              lastPushedLocalEditVersionRef.current,
              targetEditVersion,
            );
            if (localEditVersionRef.current <= lastPushedLocalEditVersionRef.current) {
              pendingLocalPushRef.current = false;
            }
          }
        })
        .finally(() => {
          inFlightSyncCountRef.current = Math.max(0, inFlightSyncCountRef.current - 1);
        });
    }, 80);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    isHudReceiverRoute,
    isObsMode,
    isServerHydrated,
    hasCompletedInitialServerFetch,
    pushSnapshotToServer,
    tournament,
    teams,
    players,
    fixtures,
    activeFixtureId,
    matchConfig,
    overlayFlags,
    branding,
    breakTimer,
    autoDirector,
    activeScene,
    sceneSettings,
    fixturesScene,
    audioConfig,
  ]);

  // Keep matchHistory series & vetoActions synced immediately in offline/local operator mode
  useEffect(() => {
    if (isHudReceiverRoute || isObsMode) return;
    if (socketStatus === 'CONNECTED') return;
    setMatchHistory((prev) => {
      const next = syncSeriesAndVetoToMatchHistory(prev, {
        activeFixtureId,
        matchConfig,
        teams,
        fixtures,
        halftimeFormat: audioConfig.halftimeFormat,
      });
      broadcastSync('MATCH_HISTORY', next);
      return next;
    });
  }, [
    isHudReceiverRoute,
    isObsMode,
    socketStatus,
    activeFixtureId,
    matchConfig,
    teams,
    fixtures,
    audioConfig.halftimeFormat,
    broadcastSync,
  ]);

  // Tournament & Groups CRUD
  const updateTournament = useCallback(
    (patch: Partial<TournamentConfig>) => {
      const normalizedPatch: Partial<TournamentConfig> = Array.isArray(patch.activeMapPool)
        ? { ...patch, activeMapPool: sortMapIdsAlphabetically(patch.activeMapPool) }
        : patch;
      setTournament((prev) => {
        const next = { ...prev, ...normalizedPatch };
        broadcastSync('TOURNAMENT', next);
        return next;
      });
      if (typeof normalizedPatch.name === 'string') {
        setBranding((prev) => {
          const next = { ...prev, tournamentTitle: normalizedPatch.name ?? '' };
          broadcastSync('BRANDING', next);
          return next;
        });
      }
    },
    [broadcastSync],
  );

  const applyTournamentBlueprint = useCallback(
    (rawBlueprint: RawAiTournamentBlueprint) => {
      const blueprint = normalizeAiTournamentBlueprint(rawBlueprint);
      if (blueprint.tournamentFormatType || blueprint.formatName || blueprint.formatSummary || blueprint.groups) {
        setTournament((prev) => {
          const next: TournamentConfig = {
            ...prev,
            ...(blueprint.tournamentFormatType ? { format: blueprint.tournamentFormatType } : {}),
            ...(blueprint.formatName ? { name: blueprint.formatName } : {}),
            ...(blueprint.formatSummary ? { advancementRuleText: blueprint.formatSummary } : {}),
            ...(blueprint.groups && blueprint.groups.length > 0 ? { groups: blueprint.groups } : {}),
          };
          broadcastSync('TOURNAMENT', next);
          return next;
        });
        if (blueprint.formatName) {
          setBranding((prev) => {
            const next = { ...prev, tournamentTitle: blueprint.formatName || prev.tournamentTitle };
            broadcastSync('BRANDING', next);
            return next;
          });
        }
      }

      if (blueprint.fixtures && blueprint.fixtures.length > 0) {
        setFixtures(blueprint.fixtures);
        broadcastSync('FIXTURES', blueprint.fixtures);
      }
    },
    [broadcastSync],
  );

  const addTournamentGroup = useCallback(
    (name: string, advanceCount = 2) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setTournament((prev) => {
        const nextGroup: TournamentGroup = {
          id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name: trimmed,
          teamIds: [],
          advanceCount: Math.max(1, advanceCount),
        };
        const next: TournamentConfig = {
          ...prev,
          groups: [...prev.groups, nextGroup],
        };
        broadcastSync('TOURNAMENT', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const updateTournamentGroup = useCallback(
    (groupId: string, patch: Partial<TournamentGroup>) => {
      setTournament((prev) => {
        const next: TournamentConfig = {
          ...prev,
          groups: prev.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
        };
        broadcastSync('TOURNAMENT', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const deleteTournamentGroup = useCallback(
    (groupId: string) => {
      setTournament((prev) => {
        const next: TournamentConfig = {
          ...prev,
          groups: prev.groups.filter((g) => g.id !== groupId),
        };
        broadcastSync('TOURNAMENT', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const toggleTeamInGroup = useCallback(
    (groupId: string, teamId: string) => {
      setTournament((prev) => {
        const next: TournamentConfig = {
          ...prev,
          groups: prev.groups.map((g) => {
            if (g.id !== groupId) return g;
            const exists = g.teamIds.includes(teamId);
            return {
              ...g,
              teamIds: exists ? g.teamIds.filter((id) => id !== teamId) : [...g.teamIds, teamId],
            };
          }),
        };
        broadcastSync('TOURNAMENT', next);
        return next;
      });
    },
    [broadcastSync],
  );

  // Team CRUD
  const upsertTeam = useCallback(
    (team: TeamMetadata, previousRef?: TeamUpsertPreviousRef | null) => {
      const currentSnap = snapshotStateRef.current;
      const { nextTeams, nextMatchConfig, activeTeamSynced } = applyTeamUpsert(
        currentSnap.teams,
        currentSnap.matchConfig,
        team,
        previousRef,
      );

      snapshotStateRef.current = {
        ...currentSnap,
        teams: nextTeams,
        matchConfig: nextMatchConfig,
      };
      lastLocalEditAtMsRef.current = Date.now();

      setTeams(nextTeams);
      if (activeTeamSynced) {
        setMatchConfig(nextMatchConfig);
      }

      if (!isObsMode) {
        saveToStorage(STORAGE_KEYS.TEAMS, nextTeams);
        if (activeTeamSynced) {
          saveToStorage(STORAGE_KEYS.MATCH_CONFIG, nextMatchConfig);
        }
      }

      broadcastSync('TEAMS', nextTeams);
      if (activeTeamSynced) {
        broadcastSync('MATCH_CONFIG', nextMatchConfig);
      }
      void syncSnapshotNow({
        teams: nextTeams,
        matchConfig: nextMatchConfig,
      });
    },
    [broadcastSync, isObsMode, syncSnapshotNow],
  );

  const deleteTeam = useCallback(
    (teamId: string) => {
      setTeams((prev) => {
        const next = prev.filter((t) => t.id !== teamId);
        broadcastSync('TEAMS', next);
        return next;
      });
      setTournament((prev) => {
        const next: TournamentConfig = {
          ...prev,
          groups: prev.groups.map((g) => ({
            ...g,
            teamIds: g.teamIds.filter((id) => id !== teamId),
          })),
        };
        broadcastSync('TOURNAMENT', next);
        return next;
      });
      setMatchConfig((prev) => {
        if (prev.teamAId !== teamId && prev.teamBId !== teamId) return prev;
        const next: MatchConfig = {
          ...prev,
          teamAId: prev.teamAId === teamId ? '' : prev.teamAId,
          teamBId: prev.teamBId === teamId ? '' : prev.teamBId,
        };
        broadcastSync('MATCH_CONFIG', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const clearAllTeams = useCallback(() => {
    setTeams([]);
    broadcastSync('TEAMS', []);
    setTournament((prev) => {
      const next: TournamentConfig = {
        ...prev,
        groups: prev.groups.map((g) => ({ ...g, teamIds: [] })),
      };
      broadcastSync('TOURNAMENT', next);
      return next;
    });
    setMatchConfig((prev) => {
      const next: MatchConfig = { ...prev, teamAId: '', teamBId: '' };
      broadcastSync('MATCH_CONFIG', next);
      return next;
    });
  }, [broadcastSync]);

  // Player CRUD (auto-merges profiles that share a SteamID64 or normalized name)
  const upsertPlayer = useCallback(
    (player: PlayerMetadata, previousSteamId64?: string) => {
      const currentPlayers = snapshotStateRef.current.players;
      const { player: enrichedPlayer } = ensureNewPlayerVdoNinjaUrl(player, currentPlayers, {
        previousSteamId64,
        roomName: DEFAULT_VDO_NINJA_ROOM,
      });
      const { nextPlayers, mergedPlayer } = upsertPlayerWithNameMerge(
        currentPlayers,
        enrichedPlayer,
        previousSteamId64,
      );
      snapshotStateRef.current = {
        ...snapshotStateRef.current,
        players: nextPlayers,
      };
      setPlayers(nextPlayers);
      if (!isObsMode) {
        saveToStorage(STORAGE_KEYS.PLAYERS, nextPlayers);
      }
      broadcastSync('PLAYERS', nextPlayers);
      void syncSnapshotNow({ players: nextPlayers });

      const matchId = previousSteamId64 ?? enrichedPlayer.steamId64;
      setLive((prev) => ({
        ...prev,
        players: prev.players.map((lp) =>
          lp.steamId64 === matchId
            ? {
                ...lp,
                steamId64: mergedPlayer.steamId64,
                name: mergedPlayer.alias,
              }
            : lp,
        ),
        focusedSteamId64:
          prev.focusedSteamId64 === matchId
            ? mergedPlayer.steamId64
            : prev.focusedSteamId64,
      }));
    },
    [broadcastSync, isObsMode, syncSnapshotNow],
  );

  const upsertPlayersBatch = useCallback(
    (incomingPlayers: PlayerMetadata[]) => {
      if (incomingPlayers.length === 0) return;
      const currentPlayers = snapshotStateRef.current.players;
      const enrichedIncoming = ensureNewPlayersBatchVdoNinjaUrls(incomingPlayers, currentPlayers, {
        roomName: DEFAULT_VDO_NINJA_ROOM,
      });
      const next = upsertPlayersBatchWithNameMerge(
        currentPlayers,
        enrichedIncoming,
      );
      const nextSnapshotState = {
        ...snapshotStateRef.current,
        players: next,
      };
      snapshotStateRef.current = nextSnapshotState;
      lastLocalEditAtMsRef.current = Date.now();
      setPlayers(next);
      if (!isObsMode) {
        saveToStorage(STORAGE_KEYS.PLAYERS, next);
        void saveSnapshotMirrorToIndexedDb(buildExportTournamentDb(nextSnapshotState));
      }
      broadcastSync('PLAYERS', next);
      void syncSnapshotNow({ players: next });
    },
    [broadcastSync, isObsMode, syncSnapshotNow],
  );

  const importCsvRoster = useCallback(
    async (rawCsv: string, mode: CsvImportMode = 'all'): Promise<CsvRosterImportResult> => {
      const currentSnap = snapshotStateRef.current;
      const result = parseAndPlanCsvRosterImport(
        rawCsv,
        currentSnap.teams,
        currentSnap.players,
        mode,
      );
      if (result.importedTeamsCount === 0 && result.importedPlayersCount === 0) {
        return result;
      }

      const updateTeams = result.importedTeamsCount > 0;
      const updatePlayers = result.importedPlayersCount > 0;
      const nextTeams = updateTeams ? result.nextTeams : currentSnap.teams;
      const nextPlayers = updatePlayers
        ? ensureNewPlayersBatchVdoNinjaUrls(result.nextPlayers, currentSnap.players, {
            roomName: DEFAULT_VDO_NINJA_ROOM,
          })
        : currentSnap.players;

      snapshotStateRef.current = {
        ...currentSnap,
        teams: nextTeams,
        players: nextPlayers,
      };
      lastLocalEditAtMsRef.current = Date.now();

      if (updateTeams) {
        setTeams(nextTeams);
      }
      if (updatePlayers) {
        setPlayers(nextPlayers);
      }

      if (!isObsMode) {
        if (updateTeams) {
          saveToStorage(STORAGE_KEYS.TEAMS, nextTeams);
        }
        if (updatePlayers) {
          saveToStorage(STORAGE_KEYS.PLAYERS, nextPlayers);
        }
      }

      const syncPatch: Partial<Pick<StageXState, 'teams' | 'players'>> = {};
      if (updateTeams) {
        broadcastSync('TEAMS', nextTeams);
        syncPatch.teams = nextTeams;
      }
      if (updatePlayers) {
        broadcastSync('PLAYERS', nextPlayers);
        syncPatch.players = nextPlayers;
      }
      await syncSnapshotNow(syncPatch);

      return result;
    },
    [broadcastSync, isObsMode, syncSnapshotNow],
  );

  const deletePlayer = useCallback(
    (steamId64: string) => {
      const next = snapshotStateRef.current.players.filter((p) => p.steamId64 !== steamId64);
      snapshotStateRef.current = {
        ...snapshotStateRef.current,
        players: next,
      };
      setPlayers(next);
      if (!isObsMode) {
        saveToStorage(STORAGE_KEYS.PLAYERS, next);
      }
      broadcastSync('PLAYERS', next);
      void syncSnapshotNow({ players: next });
    },
    [broadcastSync, isObsMode, syncSnapshotNow],
  );

  const clearAllPlayers = useCallback(() => {
    snapshotStateRef.current = {
      ...snapshotStateRef.current,
      players: [],
    };
    setPlayers([]);
    if (!isObsMode) {
      saveToStorage(STORAGE_KEYS.PLAYERS, []);
    }
    broadcastSync('PLAYERS', []);
    void syncSnapshotNow({ players: [] });
  }, [broadcastSync, isObsMode, syncSnapshotNow]);

  // Fixture CRUD & One-Click Activation
  const upsertFixture = useCallback(
    (fixture: FixtureItem) => {
      setFixtures((prev) => {
        const exists = prev.some((f) => f.id === fixture.id);
        const next = exists ? prev.map((f) => (f.id === fixture.id ? fixture : f)) : [...prev, fixture];
        broadcastSync('FIXTURES', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const deleteFixture = useCallback(
    (fixtureId: string) => {
      setFixtures((prev) => {
        const next = prev.filter((f) => f.id !== fixtureId);
        broadcastSync('FIXTURES', next);
        return next;
      });
      setActiveFixtureId((prev) => {
        if (prev !== fixtureId) return prev;
        broadcastSync('ACTIVE_FIXTURE', null);
        return null;
      });
    },
    [broadcastSync],
  );

  const activateFixtureForHud = useCallback(
    (fixtureId: string) => {
      const target = fixtures.find((f) => f.id === fixtureId);
      if (!target) return;

      setActiveFixtureId(target.id);
      broadcastSync('ACTIVE_FIXTURE', target.id);

      setMatchConfig((prev) => {
        const remappedVetoSteps = remapVetoStepsForTeams(
          prev.vetoSteps,
          prev.teamAId,
          prev.teamBId,
          target.teamAId,
          target.teamBId,
        );
        const next: MatchConfig = {
          ...prev,
          teamAId: target.teamAId,
          teamBId: target.teamBId,
          seriesFormat: target.seriesFormat,
          teamASeriesScore: target.scoreA ?? 0,
          teamBSeriesScore: target.scoreB ?? 0,
          teamAWinStreak: 0,
          teamBWinStreak: 0,
          vetoSteps: remappedVetoSteps,
        };
        broadcastSync('MATCH_CONFIG', next);
        return next;
      });

      const subtitle = target.stageSubtitle.trim();
      if (subtitle) {
        setBranding((prev) => {
          const next: TournamentBranding = { ...prev, stageSubtitle: subtitle };
          broadcastSync('BRANDING', next);
          return next;
        });
      }

      const headline = target.broadcastHeadline.trim();
      if (headline) {
        setBreakTimer((prev) => {
          const deduped = prev.rotatingHeadlines.filter(
            (h) => h.trim().toUpperCase() !== headline.toUpperCase(),
          );
          const next: BreakTimerState = {
            ...prev,
            headline,
            rotatingHeadlines: [headline, ...deduped],
          };
          broadcastSync('BREAK_TIMER', next);
          return next;
        });
      }
    },
    [fixtures, broadcastSync],
  );

  // Match Config & Veto Handlers
  const updateMatchConfig = useCallback(
    (patch: Partial<MatchConfig>) => {
      setMatchConfig((prev) => {
        const isResettingSeries =
          patch.teamASeriesScore === 0 &&
          patch.teamBSeriesScore === 0 &&
          (prev.teamASeriesScore > 0 || prev.teamBSeriesScore > 0);
        const isChangingTeamsOrMap =
          (patch.teamAId !== undefined && patch.teamAId !== prev.teamAId) ||
          (patch.teamBId !== undefined && patch.teamBId !== prev.teamBId) ||
          (patch.currentMapName !== undefined && patch.currentMapName !== prev.currentMapName);

        const nextFormat = patch.seriesFormat ?? prev.seriesFormat;
        const nextForfeitWinner =
          patch.forfeitWinner !== undefined
            ? normalizeForfeitWinner(patch.forfeitWinner)
            : normalizeForfeitWinner(prev.forfeitWinner);
        const nextForfeitLabel =
          patch.forfeitLabel !== undefined
            ? normalizeForfeitLabel(patch.forfeitLabel)
            : prev.forfeitLabel || DEFAULT_FORFEIT_LABEL;
        const autoForfeitScores =
          (patch.forfeitWinner !== undefined || patch.seriesFormat !== undefined) &&
          nextForfeitWinner
            ? resolveForfeitSeriesScores(nextFormat, nextForfeitWinner)
            : null;

        const nextTeamAId = patch.teamAId !== undefined ? patch.teamAId : prev.teamAId;
        const nextTeamBId = patch.teamBId !== undefined ? patch.teamBId : prev.teamBId;
        const teamsChanged = nextTeamAId !== prev.teamAId || nextTeamBId !== prev.teamBId;
        const nextVetoSteps =
          patch.vetoSteps !== undefined
            ? patch.vetoSteps
            : teamsChanged
            ? remapVetoStepsForTeams(
                prev.vetoSteps,
                prev.teamAId,
                prev.teamBId,
                nextTeamAId,
                nextTeamBId,
              )
            : prev.vetoSteps;

        const next: MatchConfig = {
          ...prev,
          ...patch,
          vetoSteps: nextVetoSteps,
          forfeitWinner: nextForfeitWinner,
          forfeitLabel: nextForfeitLabel,
          ...(autoForfeitScores ? autoForfeitScores : {}),
          ...(isResettingSeries || isChangingTeamsOrMap
            ? {
                teamAWinStreak: patch.teamAWinStreak ?? 0,
                teamBWinStreak: patch.teamBWinStreak ?? 0,
              }
            : {}),
        };
        const wasClinched = evaluateSeriesClinch(prev).isClinched;
        const isNowClinched = evaluateSeriesClinch(next).isClinched;
        const manuallyClinchedSeries =
          !wasClinched &&
          isNowClinched &&
          !isResettingSeries &&
          !isChangingTeamsOrMap &&
          (patch.teamASeriesScore !== undefined ||
            patch.teamBSeriesScore !== undefined ||
            patch.forfeitWinner !== undefined);

        broadcastSync('MATCH_CONFIG', next);
        if (patch.currentMapName) {
          setLive((currLive) => ({
            ...currLive,
            map: { ...currLive.map, name: patch.currentMapName! },
          }));
        }
        if (
          manuallyClinchedSeries &&
          snapshotStateRef.current.autoDirector.autoSwitchWinnerOnGameOver !== false &&
          snapshotStateRef.current.activeScene !== 'SERIES_WINNER'
        ) {
          window.setTimeout(() => {
            setActiveScene('SERIES_WINNER');
          }, 0);
        }
        return next;
      });
    },
    [broadcastSync, setActiveScene],
  );

  const setTeamWinStreak = useCallback(
    (teamKey: 'A' | 'B', streak: number) => {
      const clamped = Math.max(0, Math.min(30, Math.floor(Number.isFinite(streak) ? streak : 0)));
      consecutiveWinTrackerRef.current = {
        ...consecutiveWinTrackerRef.current,
        ...(teamKey === 'A'
          ? { teamAConsecutiveWins: clamped }
          : { teamBConsecutiveWins: clamped }),
      };
      setMatchConfig((prev) => {
        const next: MatchConfig =
          teamKey === 'A'
            ? { ...prev, teamAWinStreak: clamped }
            : { ...prev, teamBWinStreak: clamped };
        broadcastSync('MATCH_CONFIG', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const resetWinStreaks = useCallback(() => {
    consecutiveWinTrackerRef.current = {
      ...consecutiveWinTrackerRef.current,
      teamAConsecutiveWins: 0,
      teamBConsecutiveWins: 0,
    };
    setMatchConfig((prev) => {
      const next: MatchConfig = {
        ...prev,
        teamAWinStreak: 0,
        teamBWinStreak: 0,
      };
      broadcastSync('MATCH_CONFIG', next);
      return next;
    });
  }, [broadcastSync]);

  const resetMapScores = useCallback(() => {
    consecutiveWinTrackerRef.current = createInitialConsecutiveWinTracker({
      teamAConsecutiveWins: 0,
      teamBConsecutiveWins: 0,
      lastTeamASide: matchConfig.teamASide,
      hasBaselineScore: true,
    });
    setMatchConfig((prev) => {
      const next: MatchConfig = {
        ...prev,
        teamAWinStreak: 0,
        teamBWinStreak: 0,
        teamAFirstHalfScore: undefined,
        teamBFirstHalfScore: undefined,
      };
      broadcastSync('MATCH_CONFIG', next);
      return next;
    });
    setLive((prev) => {
      const next: LiveGsiTelemetry = {
        ...prev,
        map: {
          ...prev.map,
          ctScore: 0,
          tScore: 0,
          round: 0,
        },
        round: {
          ...prev.round,
          phase: 'freezetime',
          winTeam: null,
          winReason: undefined,
          bombState: null,
          bombPlantedAtMs: null,
          bombPlayer: null,
          bombSite: null,
        },
        updatedAt: Date.now(),
      };
      broadcastSync('LIVE_TELEMETRY', next);
      return next;
    });
    void stopTacticalTimeoutRef.current?.();
  }, [broadcastSync]);

  const swapSides = useCallback(() => {
    const activeLive = prevLiveForTrackerRef.current;
    const activeMapName = (
      activeLive.map.name ||
      snapshotStateRef.current.matchConfig?.currentMapName ||
      'default'
    )
      .trim()
      .toLowerCase();
    const manualHalfKey = buildAutoSideSwapHalfKey(
      activeMapName,
      audioConfig.halftimeFormat,
      activeLive.map.round,
      activeLive.map.ctScore,
      activeLive.map.tScore,
    );
    autoSideSwapTrackerRef.current = {
      ...autoSideSwapTrackerRef.current,
      lastSwappedHalfKey: manualHalfKey,
      syncedSlotEvidenceHalfKey: manualHalfKey,
      manualLockedHalfKey: manualHalfKey,
      prevMapName: activeMapName,
      prevEffectiveRound: resolveCanonicalCompletedRounds(
        activeLive.map.round,
        activeLive.map.ctScore,
        activeLive.map.tScore,
      ),
      prevMapPhase: activeLive.map.phase ?? autoSideSwapTrackerRef.current.prevMapPhase,
    };
    const currConfig = snapshotStateRef.current.matchConfig;
    const nextSide: TeamSide = currConfig.teamASide === 'CT' ? 'T' : 'CT';
    const nextMatchConfig: MatchConfig = { ...currConfig, teamASide: nextSide };
    snapshotStateRef.current = {
      ...snapshotStateRef.current,
      matchConfig: nextMatchConfig,
    };
    setMatchConfig(nextMatchConfig);
    if (!isObsMode) {
      saveToStorage(STORAGE_KEYS.MATCH_CONFIG, nextMatchConfig);
    }
    broadcastSync('MATCH_CONFIG', nextMatchConfig);
    void syncSnapshotNow({ matchConfig: nextMatchConfig });
  }, [audioConfig.halftimeFormat, broadcastSync, isObsMode, syncSnapshotNow]);

  const updateVetoStep = useCallback(
    (stepId: string, patch: Partial<VetoStep>) => {
      setMatchConfig((prev) => {
        const nextSteps = applyExclusiveLiveVetoStep(prev.vetoSteps, stepId, patch);
        const liveStep = nextSteps.find((s) => s.id === stepId && s.status === 'LIVE');
        const next: MatchConfig = {
          ...prev,
          ...(liveStep ? { currentMapName: liveStep.mapName } : {}),
          vetoSteps: nextSteps,
        };
        broadcastSync('MATCH_CONFIG', next);
        if (liveStep) {
          setLive((currLive) => ({
            ...currLive,
            map: { ...currLive.map, name: liveStep.mapName },
          }));
        }
        return next;
      });
    },
    [broadcastSync],
  );

  const addVetoStep = useCallback(
    (step?: Partial<Omit<VetoStep, 'id'>>) => {
      setMatchConfig((prev) => {
        const newStepId = `v-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const action = step?.action ?? 'PICK';
        const pickerId = step?.teamId === undefined ? prev.teamAId || null : step.teamId;
        const defaultSidePicker =
          pickerId && pickerId === prev.teamAId
            ? prev.teamBId || null
            : pickerId && pickerId === prev.teamBId
            ? prev.teamAId || null
            : prev.teamBId || null;
        const pickerSlot: 'teamA' | 'teamB' | null =
          action === 'DECIDER'
            ? null
            : step?.teamSlot !== undefined
            ? step.teamSlot
            : pickerId && prev.teamBId && pickerId === prev.teamBId
            ? 'teamB'
            : 'teamA';
        const sidePickSlot: 'teamA' | 'teamB' | null =
          action === 'PICK'
            ? step?.sidePickSlot !== undefined
              ? step.sidePickSlot
              : pickerSlot === 'teamB'
              ? 'teamA'
              : 'teamB'
            : null;
        const newStep: VetoStep = {
          id: newStepId,
          mapName: step?.mapName ?? 'de_mirage',
          action,
          teamId: action === 'DECIDER' ? null : pickerId,
          teamSlot: pickerSlot,
          status: step?.status ?? 'UPCOMING',
          scoreA: step?.scoreA,
          scoreB: step?.scoreB,
          ...(action === 'PICK' || action === 'DECIDER'
            ? {
                sidePick:
                  step?.sidePick !== undefined ? step.sidePick : action === 'PICK' ? 'CT' : null,
                sidePickTeamId:
                  step?.sidePickTeamId !== undefined
                    ? step.sidePickTeamId
                    : action === 'PICK'
                    ? defaultSidePicker
                    : null,
                sidePickSlot,
              }
            : {}),
        };
        const combined = [...prev.vetoSteps, newStep];
        const nextSteps =
          newStep.status === 'LIVE'
            ? applyExclusiveLiveVetoStep(combined, newStepId, { status: 'LIVE' })
            : combined;
        const next: MatchConfig = {
          ...prev,
          vetoSteps: nextSteps,
        };
        broadcastSync('MATCH_CONFIG', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const removeVetoStep = useCallback(
    (stepId: string) => {
      setMatchConfig((prev) => {
        const next: MatchConfig = {
          ...prev,
          vetoSteps: prev.vetoSteps.filter((s) => s.id !== stepId),
        };
        broadcastSync('MATCH_CONFIG', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const reorderVetoStep = useCallback(
    (stepId: string, direction: 'UP' | 'DOWN') => {
      setMatchConfig((prev) => {
        const idx = prev.vetoSteps.findIndex((s) => s.id === stepId);
        if (idx === -1) return prev;
        const next: MatchConfig = {
          ...prev,
          vetoSteps: reorderVetoSteps(prev.vetoSteps, idx, direction),
        };
        broadcastSync('MATCH_CONFIG', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const resetVetoSteps = useCallback(() => {
    const mapPool =
      Array.isArray(tournament.activeMapPool) && tournament.activeMapPool.length > 0
        ? tournament.activeMapPool
        : DEFAULT_ACTIVE_7_MAPS;
    setMatchConfig((prev) => {
      const preset = buildDefaultVetoPreset(
        prev.seriesFormat,
        prev.teamAId,
        prev.teamBId,
        mapPool,
        Boolean(prev.deciderUsesKnife),
      );
      const firstPlayable = preset.find((s) => s.action === 'PICK' || s.action === 'DECIDER');
      const next: MatchConfig = {
        ...prev,
        vetoSteps: preset,
        ...(firstPlayable ? { currentMapName: firstPlayable.mapName } : {}),
      };
      broadcastSync('MATCH_CONFIG', next);
      return next;
    });
  }, [broadcastSync, tournament.activeMapPool]);

  const replayVetoAnimation = useCallback(() => {
    setOverlayFlags((prev) => {
      const next: OverlayFlags = {
        ...prev,
        vetoReplayNonce: (prev.vetoReplayNonce ?? 0) + 1,
      };
      broadcastSync('OVERLAYS', next);
      return next;
    });
  }, [broadcastSync]);

  // Persist active web veto session to localStorage (operator tabs only)
  useEffect(() => {
    if (isObsMode || isHudReceiverRoute) return;
    if (typeof window === 'undefined') return;
    if (!webVetoSession) {
      try {
        window.localStorage.removeItem(STORAGE_KEYS.WEB_VETO_SESSION);
      } catch {
        // ignore
      }
    } else {
      saveToStorage(STORAGE_KEYS.WEB_VETO_SESSION, webVetoSession);
    }
  }, [isObsMode, isHudReceiverRoute, webVetoSession]);

  const applyIncomingWebVetoRoomToHud = useCallback(
    (incomingRoom: WebVetoRoomState) => {
      const versionKey = `${incomingRoom.roomId}:${incomingRoom.version}:${incomingRoom.deciderUsesKnife ? '1' : '0'}:${incomingRoom.forfeitWinner ?? ''}:${incomingRoom.forfeitLabel ?? ''}:${incomingRoom.steps.length}:${incomingRoom.steps
        .map((s) => `${s.mapName}-${s.action}-${s.teamSlot ?? s.teamId ?? ''}-${s.sidePick ?? ''}-${s.defaultWinner ?? ''}-${s.defaultWinLabel ?? ''}`)
        .join('|')}`;
      setWebVetoRoom((prev) => {
        if (prev && prev.roomId === incomingRoom.roomId && prev.version > incomingRoom.version) {
          return prev;
        }
        return incomingRoom;
      });
      if (lastAppliedWebVetoVersionRef.current === versionKey) return;
      lastAppliedWebVetoVersionRef.current = versionKey;

      const currSnap = snapshotStateRef.current;
      const nextSteps = convertWebVetoRoomToStageXVetoSteps(incomingRoom, {
        teamAId: currSnap.matchConfig.teamAId,
        teamBId: currSnap.matchConfig.teamBId,
      });
      const firstPlayableMap = resolveFirstPlayableMapFromRoom(incomingRoom);
      const roomForfeitWinner = normalizeForfeitWinner(incomingRoom.forfeitWinner);
      const roomForfeitLabel = roomForfeitWinner
        ? normalizeForfeitLabel(incomingRoom.forfeitLabel)
        : undefined;
      const forfeitScores = roomForfeitWinner
        ? resolveForfeitSeriesScores(incomingRoom.seriesFormat, roomForfeitWinner)
        : null;

      setMatchConfig((prev) => {
        const mappedForPrev = convertWebVetoRoomToStageXVetoSteps(incomingRoom, {
          teamAId: prev.teamAId,
          teamBId: prev.teamBId,
        });
        const next: MatchConfig = {
          ...prev,
          vetoSteps: mappedForPrev,
          deciderUsesKnife: Boolean(incomingRoom.deciderUsesKnife),
          forfeitWinner: roomForfeitWinner,
          ...(roomForfeitLabel ? { forfeitLabel: roomForfeitLabel } : {}),
          ...(forfeitScores ? forfeitScores : {}),
          ...(firstPlayableMap ? { currentMapName: firstPlayableMap } : {}),
        };
        broadcastSync('MATCH_CONFIG', next);
        return next;
      });

      if (firstPlayableMap) {
        setLive((currLive) => ({
          ...currLive,
          map: { ...currLive.map, name: firstPlayableMap },
        }));
      }

      // Immediately sync updated veto steps, forfeit state & match history to local StageX server + OBS
      const updatedMatchConfig: MatchConfig = {
        ...currSnap.matchConfig,
        vetoSteps: nextSteps,
        deciderUsesKnife: Boolean(incomingRoom.deciderUsesKnife),
        forfeitWinner: roomForfeitWinner,
        ...(roomForfeitLabel ? { forfeitLabel: roomForfeitLabel } : {}),
        ...(forfeitScores ? forfeitScores : {}),
        ...(firstPlayableMap ? { currentMapName: firstPlayableMap } : {}),
      };
      void syncSnapshotNow({ matchConfig: updatedMatchConfig });
    },
    [broadcastSync, syncSnapshotNow],
  );

  // Subscribe to the active published Web Veto room in the background across all operator pages
  useEffect(() => {
    if (isObsMode || isHudReceiverRoute) return;
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/veto')) return;
    if (!webVetoSession?.roomId) {
      webVetoSubRef.current?.disconnect();
      webVetoSubRef.current = null;
      return;
    }

    let cancelled = false;
    const roomId = webVetoSession.roomId;

    void vetoSyncService.fetchRoom(roomId).then((res) => {
      if (cancelled) return;
      if (res.room) {
        applyIncomingWebVetoRoomToHud(res.room);
      }
      if (res.presence) {
        setWebVetoPresence(res.presence);
      }
    });

    const handle = vetoSyncService.subscribeToRoom(roomId, 'OPERATOR', {
      onState: (incoming) => {
        if (!cancelled) applyIncomingWebVetoRoomToHud(incoming);
      },
      onPresence: (nextPresence) => {
        if (!cancelled) setWebVetoPresence(nextPresence);
      },
    });
    webVetoSubRef.current = handle;

    return () => {
      cancelled = true;
      handle.disconnect();
      if (webVetoSubRef.current === handle) {
        webVetoSubRef.current = null;
      }
    };
  }, [isObsMode, isHudReceiverRoute, webVetoSession?.roomId, applyIncomingWebVetoRoomToHud]);

  const publishMatchToWebVeto = useCallback(async () => {
    const snap = snapshotStateRef.current;
    const activeTeamA =
      snap.teams.find((t) => t.id === snap.matchConfig.teamAId) ?? {
        id: snap.matchConfig.teamAId || 'team-a',
        name: 'TEAM A',
        shortName: 'TMA',
        logoUrl: '',
        primaryColor: '#0086F8',
        logoBgColor: '#0086F8',
        country: '',
      };
    const activeTeamB =
      snap.teams.find((t) => t.id === snap.matchConfig.teamBId) ?? {
        id: snap.matchConfig.teamBId || 'team-b',
        name: 'TEAM B',
        shortName: 'TMB',
        logoUrl: '',
        primaryColor: '#BF8008',
        logoBgColor: '#BF8008',
        country: '',
      };
    const activeMapPool =
      Array.isArray(snap.tournament.activeMapPool) && snap.tournament.activeMapPool.length > 0
        ? snap.tournament.activeMapPool
        : DEFAULT_ACTIVE_7_MAPS;
    const activeFixture = snap.fixtures.find((f) => f.id === snap.activeFixtureId) ?? null;

    const { room, tokens } = createWebVetoRoom({
      teamA: activeTeamA,
      teamB: activeTeamB,
      seriesFormat: snap.matchConfig.seriesFormat,
      mapPool: activeMapPool,
      matchTitle:
        activeFixture?.broadcastHeadline?.trim() ||
        `${activeTeamA.name} vs ${activeTeamB.name}`,
      tournamentName:
        snap.branding.tournamentTitle || snap.tournament.name || 'StageX Championship',
      stageSubtitle:
        activeFixture?.stageSubtitle ||
        snap.branding.stageSubtitle ||
        snap.matchConfig.seriesFormat,
      publishedFixtureId: snap.activeFixtureId ?? null,
      deciderUsesKnife: Boolean(snap.matchConfig.deciderUsesKnife),
      forfeitWinner: normalizeForfeitWinner(snap.matchConfig.forfeitWinner),
      forfeitLabel: snap.matchConfig.forfeitLabel || DEFAULT_FORFEIT_LABEL,
      gameVersion: resolveMapScreenshotGameVersion({
        hlaeTargetGame: preferredCsVersion ?? hlaeTargetGame,
        bridgeTargetGame: preferredCsVersion ?? bridgeTargetGame,
        liveGameSource: liveRef.current.gameSource,
        halftimeFormat: snap.audioConfig.halftimeFormat,
      }),
    });

    const pubResult = await vetoSyncService.publishRoom(room);
    const session: WebVetoPublishedSession = {
      roomId: room.roomId,
      tokens,
      publishedAtMs: room.createdAtMs,
      baseUrl: resolvePublicVetoBaseUrl(),
    };
    lastAppliedWebVetoVersionRef.current = '';
    setWebVetoSession(session);
    setWebVetoRoom(room);
    setWebVetoPresence(createEmptyPresenceState());

    // Clear local vetoSteps so live web veto cards reveal cleanly from step 1
    setMatchConfig((prev) => {
      const next: MatchConfig = { ...prev, vetoSteps: [] };
      broadcastSync('MATCH_CONFIG', next);
      return next;
    });
    void syncSnapshotNow({
      matchConfig: {
        ...snap.matchConfig,
        vetoSteps: [],
      },
    });

    return { ok: pubResult.ok, session, error: pubResult.error };
  }, [broadcastSync, bridgeTargetGame, hlaeTargetGame, syncSnapshotNow]);

  const resetPublishedWebVeto = useCallback(async () => {
    if (!webVetoSession || !webVetoRoom) {
      resetVetoSteps();
      return { ok: true };
    }
    const res = await vetoSyncService.dispatchAction({
      room: webVetoRoom,
      action: { type: 'RESET_VETO' },
      token: webVetoSession.tokens.operatorToken,
      overrideRole: 'OPERATOR',
      subscription: webVetoSubRef.current,
    });
    if (res.ok) {
      applyIncomingWebVetoRoomToHud(res.room);
      return { ok: true };
    }
    return { ok: false, error: res.error };
  }, [webVetoSession, webVetoRoom, resetVetoSteps, applyIncomingWebVetoRoomToHud]);

  const triggerWebVetoCoinToss = useCallback(async () => {
    if (!webVetoSession || !webVetoRoom) {
      return { ok: false, error: 'Publish a Web Veto room first.' };
    }
    const res = await vetoSyncService.dispatchAction({
      room: webVetoRoom,
      action: { type: 'START_COIN_TOSS' },
      token: webVetoSession.tokens.operatorToken,
      overrideRole: 'OPERATOR',
      subscription: webVetoSubRef.current,
    });
    if (res.ok) {
      applyIncomingWebVetoRoomToHud(res.room);
      return { ok: true };
    }
    return { ok: false, error: res.error };
  }, [webVetoSession, webVetoRoom, applyIncomingWebVetoRoomToHud]);

  const setMatchForfeit = useCallback(
    async (rawForfeitWinner: ForfeitWinnerSlot, rawForfeitLabel?: string) => {
      const forfeitWinner = normalizeForfeitWinner(rawForfeitWinner);
      const currSnap = snapshotStateRef.current;
      const forfeitLabel = normalizeForfeitLabel(
        rawForfeitLabel !== undefined ? rawForfeitLabel : currSnap.matchConfig.forfeitLabel,
      );
      const scores = forfeitWinner
        ? resolveForfeitSeriesScores(currSnap.matchConfig.seriesFormat, forfeitWinner)
        : null;

      const nextMatchConfig: MatchConfig = {
        ...currSnap.matchConfig,
        forfeitWinner,
        forfeitLabel,
        ...(scores ? scores : {}),
      };

      const wasClinched = evaluateSeriesClinch(currSnap.matchConfig).isClinched;
      const shouldAutoTriggerSeriesWinner =
        !wasClinched &&
        forfeitWinner !== null &&
        currSnap.autoDirector.autoSwitchWinnerOnGameOver !== false &&
        currSnap.activeScene !== 'SERIES_WINNER';

      setMatchConfig(nextMatchConfig);
      broadcastSync('MATCH_CONFIG', nextMatchConfig);
      if (shouldAutoTriggerSeriesWinner) {
        setActiveScene('SERIES_WINNER');
        void syncSnapshotNow({ matchConfig: nextMatchConfig, activeScene: 'SERIES_WINNER' });
      } else {
        void syncSnapshotNow({ matchConfig: nextMatchConfig });
      }

      if (webVetoSession && webVetoRoom) {
        const res = await vetoSyncService.dispatchAction({
          room: webVetoRoom,
          action: { type: 'SET_FORFEIT', forfeitWinner, forfeitLabel },
          token: webVetoSession.tokens.operatorToken,
          overrideRole: 'OPERATOR',
          subscription: webVetoSubRef.current,
        });
        if (res.ok) {
          setWebVetoRoom(res.room);
        }
      }
    },
    [broadcastSync, setActiveScene, syncSnapshotNow, webVetoSession, webVetoRoom],
  );

  const setVetoStepDefaultWin = useCallback(
    async (
      stepId: string,
      rawDefaultWinner: ForfeitWinnerSlot,
      rawDefaultWinLabel?: string | null,
    ) => {
      const currSnap = snapshotStateRef.current;
      const targetStep = currSnap.matchConfig.vetoSteps.find((s) => s.id === stepId);
      const nextMatchConfig = applyVetoStepDefaultWin(
        currSnap.matchConfig,
        stepId,
        rawDefaultWinner,
        rawDefaultWinLabel,
      );
      if (nextMatchConfig === currSnap.matchConfig) return;

      setMatchConfig(nextMatchConfig);
      broadcastSync('MATCH_CONFIG', nextMatchConfig);
      if (
        nextMatchConfig.currentMapName &&
        nextMatchConfig.currentMapName !== currSnap.matchConfig.currentMapName
      ) {
        setLive((currLive) => ({
          ...currLive,
          map: { ...currLive.map, name: nextMatchConfig.currentMapName },
        }));
      }
      void syncSnapshotNow({ matchConfig: nextMatchConfig });

      if (webVetoSession && webVetoRoom && targetStep) {
        const updatedStep = nextMatchConfig.vetoSteps.find((s) => s.id === stepId);
        const res = await vetoSyncService.dispatchAction({
          room: webVetoRoom,
          action: {
            type: 'SET_MAP_DEFAULT_WIN',
            stepId,
            mapName: targetStep.mapName,
            defaultWinner: updatedStep?.defaultWinner ?? null,
            defaultWinLabel: updatedStep?.defaultWinLabel ?? null,
          },
          token: webVetoSession.tokens.operatorToken,
          overrideRole: 'OPERATOR',
          subscription: webVetoSubRef.current,
        });
        if (res.ok) {
          setWebVetoRoom(res.room);
        }
      }
    },
    [broadcastSync, syncSnapshotNow, webVetoSession, webVetoRoom],
  );

  const updateOverlayFlags = useCallback(
    (patch: Partial<OverlayFlags>) => {
      setOverlayFlags((prev) => {
        const next = { ...prev, ...patch };
        broadcastSync('OVERLAYS', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const updateBranding = useCallback(
    (patch: Partial<TournamentBranding>) => {
      let syncedBranding: TournamentBranding | null = null;
      const touchesBroll = hasBrollPatchField(patch);
      setBranding((prev) => {
        const nextLoopMode =
          patch.brollLoopMode !== undefined
            ? patch.brollLoopMode
            : patch.brollLoop !== undefined
            ? patch.brollLoop
              ? resolveBrollLoopMode(prev) === 'REPEAT_ONE'
                ? 'REPEAT_ONE'
                : 'REPEAT_ALL'
              : 'OFF'
            : resolveBrollLoopMode(prev);
        const nextNonce =
          patch.brollPlaybackNonce !== undefined || patch.brollRestartNonce !== undefined
            ? Math.max(
                patch.brollPlaybackNonce ?? 0,
                patch.brollRestartNonce ?? 0,
                prev.brollPlaybackNonce ?? 0,
                prev.brollRestartNonce ?? 0,
              )
            : prev.brollPlaybackNonce ?? prev.brollRestartNonce ?? 0;

        const next: TournamentBranding = {
          ...prev,
          ...patch,
          ...(touchesBroll
            ? {
                brollLoopMode: nextLoopMode,
                brollLoop: nextLoopMode !== 'OFF',
                brollVersion:
                  typeof patch.brollVersion === 'number' && patch.brollVersion > (prev.brollVersion ?? 0)
                    ? patch.brollVersion
                    : nextMonotonicBrollVersion(prev.brollVersion),
                brollPlaybackNonce: nextNonce,
                brollRestartNonce: nextNonce,
              }
            : {}),
        };
        syncedBranding = next;
        broadcastSync('BRANDING', next);
        return next;
      });
      if (touchesBroll && syncedBranding) {
        void syncSnapshotNow({ branding: syncedBranding });
      }
      if (typeof patch.tournamentTitle === 'string') {
        setTournament((prev) => {
          const next = { ...prev, name: patch.tournamentTitle || prev.name };
          broadcastSync('TOURNAMENT', next);
          return next;
        });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const uploadMediaFile = useCallback(
    async (file: File): Promise<string | null> => {
      try {
        const url = await uploadAssetToServer(file, file.name, socketUrl);
        setMediaUploadError(null);
        return url;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Media upload failed';
        setMediaUploadError(msg);
        return null;
      }
    },
    [socketUrl],
  );

  const addBrollFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => f && f.size >= 0);
      if (list.length === 0) return;

      setIsMediaUploading(true);
      setMediaUploadError(null);
      try {
        const added: BrollPlaylistItem[] = [];
        for (const file of list) {
          const id = `broll-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const serverUrl = await uploadMediaFile(file);
          if (serverUrl) {
            added.push({
              id,
              title: file.name,
              url: serverUrl,
              fileName: file.name,
              sourceType: 'FILE',
            });
          }
        }

        if (added.length === 0) return;

        let nextBranding: TournamentBranding | null = null;
        setBranding((prev) => {
          const baseList = Array.isArray(prev.brollPlaylist) ? prev.brollPlaylist : [];
          const nextList = [...baseList, ...added];
          const resolved =
            baseList.length === 0
              ? { index: 0, item: nextList[0], videoId: nextList[0].id }
              : resolveActiveBrollClip(nextList, prev);
          const active = resolved.item ?? added[0];
          const next: TournamentBranding = {
            ...prev,
            brollPlaylist: nextList,
            brollActiveIndex: resolved.index,
            brollActiveVideoId: active.id,
            brollVideoUrl: active.url,
            brollFileName: active.fileName ?? '',
            brollTransparentCutout: false,
            brollVersion: nextMonotonicBrollVersion(prev.brollVersion),
          };
          nextBranding = next;
          broadcastSync('BRANDING', next);
          return next;
        });
        if (nextBranding) {
          void syncSnapshotNow({ branding: nextBranding });
        }
      } finally {
        setIsMediaUploading(false);
      }
    },
    [broadcastSync, syncSnapshotNow, uploadMediaFile],
  );

  const addBrollUrl = useCallback(
    (url: string, title?: string) => {
      const trimmed = url.trim();
      if (!trimmed) return;
      if (/^blob:/i.test(trimmed)) {
        setMediaUploadError(
          'Browser blob: URLs only work in one tab and cannot play in OBS. Upload the video file to the server or paste an http(s):// URL.',
        );
        return;
      }
      setMediaUploadError(null);
      const cleanTitle = title?.trim() || trimmed.split('/').pop() || trimmed;
      const item: BrollPlaylistItem = {
        id: `broll-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        url: trimmed,
        sourceType: 'URL',
      };
      let nextBranding: TournamentBranding | null = null;
      setBranding((prev) => {
        const baseList = Array.isArray(prev.brollPlaylist) ? prev.brollPlaylist : [];
        const nextList = [...baseList, item];
        const resolved =
          baseList.length === 0
            ? { index: 0, item: nextList[0], videoId: nextList[0].id }
            : resolveActiveBrollClip(nextList, prev);
        const active = resolved.item ?? item;
        const next: TournamentBranding = {
          ...prev,
          brollPlaylist: nextList,
          brollActiveIndex: resolved.index,
          brollActiveVideoId: active.id,
          brollVideoUrl: active.url,
          brollFileName: active.fileName ?? '',
          brollTransparentCutout: false,
          brollVersion: nextMonotonicBrollVersion(prev.brollVersion),
        };
        nextBranding = next;
        broadcastSync('BRANDING', next);
        return next;
      });
      if (nextBranding) {
        void syncSnapshotNow({ branding: nextBranding });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const removeBrollItem = useCallback(
    (id: string) => {
      void deleteMediaBlob('broll', id);
      let nextBranding: TournamentBranding | null = null;
      setBranding((prev) => {
        const baseList = Array.isArray(prev.brollPlaylist) ? prev.brollPlaylist : [];
        const nextList = baseList.filter((item) => item.id !== id);
        const resolved = resolveActiveBrollClip(nextList, prev);
        const active = resolved.item;
        const next: TournamentBranding = {
          ...prev,
          brollPlaylist: nextList,
          brollActiveIndex: resolved.index,
          brollActiveVideoId: active?.id ?? null,
          brollVideoUrl: active?.url ?? '',
          brollFileName: active?.fileName ?? '',
          brollVersion: nextMonotonicBrollVersion(prev.brollVersion),
        };
        nextBranding = next;
        broadcastSync('BRANDING', next);
        return next;
      });
      if (nextBranding) {
        void syncSnapshotNow({ branding: nextBranding });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const selectBrollClip = useCallback(
    (videoIdOrIndex: string | number) => {
      let nextBranding: TournamentBranding | null = null;
      setBranding((prev) => {
        const next = applyBrollSelectAction(
          prev,
          typeof videoIdOrIndex === 'string'
            ? { videoId: videoIdOrIndex }
            : { index: videoIdOrIndex },
        );
        if (next === prev) return prev;
        nextBranding = next;
        broadcastSync('BRANDING', next);
        return next;
      });
      if (nextBranding) {
        void syncSnapshotNow({ branding: nextBranding });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const selectBrollIndex = useCallback(
    (index: number) => {
      selectBrollClip(index);
    },
    [selectBrollClip],
  );

  const advanceBrollClip = useCallback(
    (action: BrollAdvanceAction) => {
      const trigger = action.trigger ?? 'ENDED';
      const token =
        action.transitionToken ??
        `broll-${trigger.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const payload: BrollAdvanceAction = {
        ...action,
        trigger,
        transitionToken: token,
        nowMs: Date.now(),
      };

      // Single-driver authoritative server advance when connected
      if (socketRef.current?.connected) {
        socketRef.current.emit('stagex:broll_advance', payload);
        return;
      }

      // Offline / no-socket fallback: advance atomically locally and relay via BroadcastChannel
      setBranding((prev) => {
        const res = applyBrollAdvanceAction(prev, payload);
        if (!res.changed) return prev;
        broadcastSync('BRANDING', res.branding);
        return res.branding;
      });
    },
    [broadcastSync],
  );

  const nextBrollVideo = useCallback(() => {
    advanceBrollClip({ trigger: 'NEXT' });
  }, [advanceBrollClip]);

  const prevBrollVideo = useCallback(() => {
    advanceBrollClip({ trigger: 'PREV' });
  }, [advanceBrollClip]);

  const setBrollLoopMode = useCallback(
    (mode: BrollLoopMode) => {
      updateBranding({
        brollLoopMode: mode,
        brollLoop: mode !== 'OFF',
      });
    },
    [updateBranding],
  );

  const toggleBrollShuffle = useCallback(() => {
    let nextBranding: TournamentBranding | null = null;
    setBranding((prev) => {
      const nextShuffle = !prev.brollShuffle;
      const nextLoopMode =
        nextShuffle && resolveBrollLoopMode(prev) === 'REPEAT_ONE'
          ? 'REPEAT_ALL'
          : resolveBrollLoopMode(prev);
      const next: TournamentBranding = {
        ...prev,
        brollShuffle: nextShuffle,
        brollLoopMode: nextLoopMode,
        brollLoop: nextLoopMode !== 'OFF',
        brollVersion: nextMonotonicBrollVersion(prev.brollVersion),
      };
      nextBranding = next;
      broadcastSync('BRANDING', next);
      return next;
    });
    if (nextBranding) {
      void syncSnapshotNow({ branding: nextBranding });
    }
  }, [broadcastSync, syncSnapshotNow]);

  const moveBrollItem = useCallback(
    (index: number, direction: 'UP' | 'DOWN') => {
      let nextBranding: TournamentBranding | null = null;
      setBranding((prev) => {
        const baseList = Array.isArray(prev.brollPlaylist) ? prev.brollPlaylist : [];
        const targetIndex = direction === 'UP' ? index - 1 : index + 1;
        if (
          index < 0 ||
          index >= baseList.length ||
          targetIndex < 0 ||
          targetIndex >= baseList.length
        ) {
          return prev;
        }
        const activeClip = resolveActiveBrollClip(baseList, prev);
        const nextList = reorderVetoSteps(baseList, index, direction);
        const nextActiveIndex = activeClip.videoId
          ? Math.max(0, nextList.findIndex((i) => i.id === activeClip.videoId))
          : 0;
        const active = nextList[nextActiveIndex];
        const next: TournamentBranding = {
          ...prev,
          brollPlaylist: nextList,
          brollActiveIndex: nextActiveIndex,
          brollActiveVideoId: active?.id ?? null,
          brollVideoUrl: active?.url ?? prev.brollVideoUrl,
          brollFileName: active?.fileName ?? prev.brollFileName,
          brollVersion: nextMonotonicBrollVersion(prev.brollVersion),
        };
        nextBranding = next;
        broadcastSync('BRANDING', next);
        return next;
      });
      if (nextBranding) {
        void syncSnapshotNow({ branding: nextBranding });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const clearBrollPlaylist = useCallback(() => {
    void clearAllMediaBlobs('broll');
    let nextBranding: TournamentBranding | null = null;
    setBranding((prev) => {
      const next: TournamentBranding = {
        ...prev,
        brollPlaylist: [],
        brollActiveIndex: 0,
        brollActiveVideoId: null,
        brollVideoUrl: '',
        brollFileName: '',
        brollVersion: nextMonotonicBrollVersion(prev.brollVersion),
      };
      nextBranding = next;
      broadcastSync('BRANDING', next);
      return next;
    });
    if (nextBranding) {
      void syncSnapshotNow({ branding: nextBranding });
    }
  }, [broadcastSync, syncSnapshotNow]);

  const setBrollLocalFile = useCallback(
    (file: File | null) => {
      if (!file) {
        clearBrollPlaylist();
        return;
      }
      addBrollFiles([file]);
    },
    [addBrollFiles, clearBrollPlaylist],
  );

  const setBrollVideoUrl = useCallback(
    (url: string) => {
      const trimmed = url.trim();
      if (!trimmed) {
        clearBrollPlaylist();
        return;
      }
      addBrollUrl(trimmed);
    },
    [addBrollUrl, clearBrollPlaylist],
  );

  const updateAutoDirector = useCallback(
    (patch: Partial<AutoDirectorRules>) => {
      setAutoDirector((prev) => {
        const next = { ...prev, ...patch };
        broadcastSync('AUTO_DIRECTOR', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const updateSceneSettings = useCallback(
    (patch: Partial<SceneSettings>) => {
      setSceneSettings((prev) => {
        const next = sanitizeSceneSettings({ ...prev, ...patch });
        broadcastSync('SCENE_SETTINGS', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const updateFixturesScene = useCallback(
    (patch: Partial<FixturesSceneConfig>) => {
      setFixturesScene((prev) => {
        const next = sanitizeFixturesSceneConfig({ ...prev, ...patch });
        broadcastSync('FIXTURES_SCENE', next);
        return next;
      });
    },
    [broadcastSync],
  );

  // Audio Deck & Freezetime Intro Stinger Actions
  const updateAudioConfig = useCallback(
    (patch: Partial<AudioDirectorConfig>) => {
      let nextAudio: AudioDirectorConfig | null = null;
      setAudioConfig((prev) => {
        const next: AudioDirectorConfig = {
          ...prev,
          ...patch,
          ...(patch.categories !== undefined
            ? { categories: normalizeMusicCategories(patch.categories) }
            : {}),
        };
        nextAudio = next;
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      if (
        nextAudio &&
        (patch.autoPlayPhaseTracks !== undefined ||
          patch.shuffle !== undefined ||
          patch.muteLocalPreview !== undefined ||
          patch.categories !== undefined)
      ) {
        void syncSnapshotNow({ audioConfig: nextAudio });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const addMusicCategory = useCallback(
    (label: string, scenes: BroadcastScene[] = []): MusicCategoryId => {
      const cleanLabel = label.trim() || 'Custom Playlist';
      const slug = cleanLabel
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 20);
      const newId: MusicCategoryId = `CUSTOM_${slug || 'CAT'}_${Date.now().toString(36).slice(-4).toUpperCase()}`;
      const assignedSet = new Set<BroadcastScene>(scenes);

      let nextAudio: AudioDirectorConfig | null = null;
      setAudioConfig((prev) => {
        const currentCats = resolveEffectiveMusicCategories(prev).map((cat) => ({
          ...cat,
          scenes: cat.scenes.filter((s) => !assignedSet.has(s)),
        }));
        const newCat: MusicCategoryDefinition = {
          id: newId,
          label: cleanLabel,
          shortLabel: cleanLabel.slice(0, 18),
          scenes: Array.from(assignedSet),
          isBuiltIn: false,
          autoPlayEnabled: true,
        };
        const next: AudioDirectorConfig = {
          ...prev,
          categories: normalizeMusicCategories([...currentCats, newCat]),
          activeCategory: newId,
        };
        nextAudio = next;
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      if (nextAudio) {
        void syncSnapshotNow({ audioConfig: nextAudio });
      }
      return newId;
    },
    [broadcastSync, syncSnapshotNow],
  );

  const updateMusicCategory = useCallback(
    (categoryId: MusicCategoryId, patch: Partial<MusicCategoryDefinition>) => {
      let nextAudio: AudioDirectorConfig | null = null;
      setAudioConfig((prev) => {
        const currentCats = resolveEffectiveMusicCategories(prev);
        const isTimeoutCategory = categoryId === 'TACTICAL_TIMEOUT';
        const effectivePatchScenes = isTimeoutCategory ? undefined : patch.scenes;
        const claimedByPatch = effectivePatchScenes
          ? new Set<BroadcastScene>(effectivePatchScenes)
          : null;
        const updated = currentCats.map((cat) => {
          if (cat.id !== categoryId) {
            return claimedByPatch
              ? { ...cat, scenes: cat.scenes.filter((s) => !claimedByPatch.has(s)) }
              : cat;
          }
          const nextLabel =
            typeof patch.label === 'string' && patch.label.trim()
              ? patch.label.trim()
              : cat.label;
          const nextShortLabel =
            typeof patch.shortLabel === 'string' && patch.shortLabel.trim()
              ? patch.shortLabel.trim()
              : typeof patch.label === 'string' && patch.label.trim()
              ? nextLabel.slice(0, 18)
              : cat.shortLabel;
          return {
            ...cat,
            ...patch,
            id: cat.id,
            isBuiltIn: cat.isBuiltIn,
            label: nextLabel,
            shortLabel: nextShortLabel,
            scenes: isTimeoutCategory ? [] : effectivePatchScenes ? [...effectivePatchScenes] : cat.scenes,
          };
        });
        const next: AudioDirectorConfig = {
          ...prev,
          categories: normalizeMusicCategories(updated),
        };
        nextAudio = next;
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      if (nextAudio) {
        void syncSnapshotNow({ audioConfig: nextAudio });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const deleteMusicCategory = useCallback(
    (categoryId: MusicCategoryId) => {
      if (isBuiltInMusicCategoryId(categoryId)) return;
      let nextAudio: AudioDirectorConfig | null = null;
      setAudioConfig((prev) => {
        const currentCats = resolveEffectiveMusicCategories(prev).filter(
          (cat) => cat.id !== categoryId,
        );
        const reassignedTracks = prev.tracks.map((t) =>
          t.category === categoryId ? { ...t, category: 'STREAM_WAIT' as MusicCategoryId } : t,
        );
        const nextCursor = { ...(prev.categoryTrackCursor ?? {}) };
        delete nextCursor[categoryId];
        const nextActiveCategory =
          prev.activeCategory === categoryId ? 'STREAM_WAIT' : prev.activeCategory;
        const next: AudioDirectorConfig = {
          ...prev,
          categories: normalizeMusicCategories(currentCats),
          tracks: reassignedTracks,
          activeCategory: nextActiveCategory,
          categoryTrackCursor: nextCursor,
        };
        nextAudio = next;
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      if (nextAudio) {
        void syncSnapshotNow({ audioConfig: nextAudio });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const toggleSceneForMusicCategory = useCallback(
    (categoryId: MusicCategoryId, scene: BroadcastScene) => {
      // Timeout music is strictly reserved for active tactical timeouts — never bind scenes to it
      if (categoryId === 'TACTICAL_TIMEOUT') return;
      let nextAudio: AudioDirectorConfig | null = null;
      setAudioConfig((prev) => {
        const currentCats = resolveEffectiveMusicCategories(prev);
        const target = currentCats.find((c) => c.id === categoryId);
        if (!target) return prev;
        const currentlyAssigned = target.scenes.includes(scene);

        const updatedCats = currentCats.map((cat) => {
          const withoutScene = cat.scenes.filter((s) => s !== scene);
          if (cat.id !== categoryId) {
            return { ...cat, scenes: withoutScene };
          }
          return {
            ...cat,
            scenes: currentlyAssigned ? withoutScene : [...withoutScene, scene],
          };
        });

        const next: AudioDirectorConfig = {
          ...prev,
          categories: normalizeMusicCategories(updatedCats),
        };
        nextAudio = next;
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      if (nextAudio) {
        void syncSnapshotNow({ audioConfig: nextAudio });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const notifyAudioTrackEnded = useCallback(
    (trackId: string, category: MusicCategoryId) => {
      setAudioConfig((prev) => {
        if (!prev.isPlaying) return prev;
        if (trackId && prev.currentTrackId && prev.currentTrackId !== trackId) {
          return prev;
        }
        const next: AudioDirectorConfig = {
          ...prev,
          isPlaying: false,
        };
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      socketRef.current?.emit('stagex:audio_ended', { trackId, category });
    },
    [broadcastSync],
  );

  const addMusicFiles = useCallback(
    async (
      category: MusicCategoryId,
      files: FileList | File[],
      defaults?: { trackName?: string; trackAuthor?: string },
    ) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      setIsMediaUploading(true);
      setMediaUploadError(null);
      try {
        const customName = (defaults?.trackName ?? '').trim();
        const customAuthor = (defaults?.trackAuthor ?? '').trim() || 'STAGE SOUND';
        const added: MusicTrack[] = [];
        for (const file of list) {
          const serverUrl = await uploadMediaFile(file);
          if (!serverUrl) continue;
          const stem = file.name.replace(/\.[^.]+$/, '');
          const resolvedName = list.length === 1 && customName ? customName : stem;
          added.push({
            id: `trk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            category,
            title: resolvedName,
            url: serverUrl,
            fileName: file.name,
            trackName: resolvedName,
            trackAuthor: customAuthor,
          });
        }

        if (added.length === 0) return;

        let nextAudio: AudioDirectorConfig | null = null;
        setAudioConfig((prev) => {
          const prevCurrentMatchesCategory =
            prev.currentTrackId &&
            prev.tracks.some((t) => t.id === prev.currentTrackId && t.category === category);
          const next: AudioDirectorConfig = {
            ...prev,
            tracks: [...prev.tracks, ...added],
            activeCategory: category,
            currentTrackId: prevCurrentMatchesCategory ? prev.currentTrackId : added[0].id,
          };
          nextAudio = next;
          broadcastSync('AUDIO_CONFIG', next);
          return next;
        });
        if (nextAudio) {
          void syncSnapshotNow({ audioConfig: nextAudio });
        }
      } finally {
        setIsMediaUploading(false);
      }
    },
    [broadcastSync, syncSnapshotNow, uploadMediaFile],
  );

  const addMusicUrl = useCallback(
    (
      category: MusicCategoryId,
      title: string,
      url: string,
      trackName?: string,
      trackAuthor?: string,
    ) => {
      const trimmedUrl = url.trim();
      if (!trimmedUrl) return;
      if (/^blob:/i.test(trimmedUrl)) {
        setMediaUploadError(
          'Browser blob: URLs only work in one tab and cannot play in OBS. Upload the audio file to the server or paste an http(s):// URL.',
        );
        return;
      }
      setMediaUploadError(null);
      const urlName = trimmedUrl.split('/').pop()?.replace(/\.[^.]+$/, '') || 'Broadcast Track';
      const resolvedTrackName = (trackName ?? '').trim() || title.trim() || urlName;
      const resolvedAuthor = (trackAuthor ?? '').trim() || 'STAGE SOUND';
      const newTrack: MusicTrack = {
        id: `trk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category,
        title: resolvedTrackName,
        url: trimmedUrl,
        trackName: resolvedTrackName,
        trackAuthor: resolvedAuthor,
      };
      let nextAudio: AudioDirectorConfig | null = null;
      setAudioConfig((prev) => {
        const prevCurrentMatchesCategory =
          prev.currentTrackId &&
          prev.tracks.some((t) => t.id === prev.currentTrackId && t.category === category);
        const next: AudioDirectorConfig = {
          ...prev,
          tracks: [...prev.tracks, newTrack],
          activeCategory: category,
          currentTrackId: prevCurrentMatchesCategory ? prev.currentTrackId : newTrack.id,
        };
        nextAudio = next;
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      if (nextAudio) {
        void syncSnapshotNow({ audioConfig: nextAudio });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const updateMusicTrack = useCallback(
    (trackId: string, patch: Partial<MusicTrack>, immediateSync = false) => {
      let nextAudioSnapshot: AudioDirectorConfig | null = null;
      let isCurrentTrack = false;
      let updatedTrackSnapshot: MusicTrack | null = null;

      setAudioConfig((prev) => {
        const nextTracks = prev.tracks.map((t) => {
          if (t.id !== trackId) return t;
          // Built-in timeout01..03 tracks are strictly reserved for TACTICAL_TIMEOUT
          const safePatch = isBuiltInTimeoutTrack(t)
            ? { ...patch, category: 'TACTICAL_TIMEOUT' as MusicCategoryId }
            : patch;
          const updated = { ...t, ...safePatch };
          updatedTrackSnapshot = updated;
          return updated;
        });
        isCurrentTrack = prev.currentTrackId === trackId;
        const next: AudioDirectorConfig = {
          ...prev,
          tracks: nextTracks,
        };
        nextAudioSnapshot = next;
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });

      let nextBreakSnapshot: BreakTimerState | null = null;
      if (isCurrentTrack && updatedTrackSnapshot) {
        const trk = updatedTrackSnapshot as MusicTrack;
        setBreakTimer((prevBreak) => {
          const nextBreak: BreakTimerState = {
            ...prevBreak,
            trackName: (trk.trackName ?? '').trim() || trk.title || prevBreak.trackName,
            trackAuthor: (trk.trackAuthor ?? '').trim() || prevBreak.trackAuthor,
          };
          nextBreakSnapshot = nextBreak;
          saveToStorage(STORAGE_KEYS.BREAK_TIMER, nextBreak);
          broadcastSync('BREAK_TIMER', nextBreak);
          return nextBreak;
        });
      }

      if (immediateSync && nextAudioSnapshot) {
        void syncSnapshotNow({
          audioConfig: nextAudioSnapshot,
          ...(nextBreakSnapshot ? { breakTimer: nextBreakSnapshot } : {}),
        });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const removeMusicTrack = useCallback(
    (trackId: string) => {
      setAudioConfig((prev) => {
        const remaining = prev.tracks.filter((t) => t.id !== trackId);
        const nextTrackId =
          prev.currentTrackId === trackId
            ? remaining.find((t) => t.category === prev.activeCategory)?.id ?? null
            : prev.currentTrackId;
        const next: AudioDirectorConfig = {
          ...prev,
          tracks: remaining,
          currentTrackId: nextTrackId,
          isPlaying: nextTrackId ? prev.isPlaying : false,
        };
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const selectMusicCategory = useCallback(
    (category: MusicCategoryId, autoStart = false) => {
      let startedTrack: MusicTrack | null = null;
      setAudioConfig((prev) => {
        const catTracks = prev.tracks.filter((t) => t.category === category);
        const firstTrack = catTracks[0] ?? null;
        const firstId = firstTrack?.id ?? null;
        // Clicking the Timeout tab to browse/manage tracks must never auto-blast timeout music on air
        const willPlay =
          category === 'TACTICAL_TIMEOUT' && !autoStart
            ? false
            : autoStart
            ? Boolean(firstId)
            : prev.isPlaying && Boolean(firstId);
        if (willPlay && firstTrack) {
          startedTrack = firstTrack;
        }
        const next: AudioDirectorConfig = {
          ...prev,
          activeCategory: category,
          currentTrackId: firstId,
          isPlaying: willPlay,
          ...(willPlay && firstId
            ? {
                categoryTrackCursor: {
                  ...(prev.categoryTrackCursor ?? {}),
                  [category]: firstId,
                },
              }
            : {}),
        };
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      if (startedTrack) {
        const trk = startedTrack as MusicTrack;
        const meta = resolveMusicTrackMetadata(trk);
        const cmd: BroadcastAudioCommand = {
          type: 'PLAY_TRACK',
          category: trk.category,
          trackId: trk.id,
          trackUrl: trk.url,
          youtubeId: trk.youtubeId,
          trackName: meta.trackName,
          trackAuthor: meta.trackAuthor,
          fadeInDurationMs: AUTO_FADE_IN_DURATION_MS,
          crossfadeOutDurationMs: AUTO_CROSSFADE_OUT_DURATION_MS,
          reason: 'MANUAL',
          triggeredAtMs: Date.now(),
        };
        setLastAudioCommand(cmd);
        broadcastSync('AUDIO_COMMAND', cmd);
        socketRef.current?.emit('stagex:audio_command', cmd);
      }
    },
    [broadcastSync],
  );

  const playMusicTrack = useCallback(
    (trackId: string) => {
      let playingTrack: MusicTrack | null = null;
      setAudioConfig((prev) => {
        const target = prev.tracks.find((t) => t.id === trackId);
        if (!target) return prev;
        playingTrack = target;
        const next: AudioDirectorConfig = {
          ...prev,
          activeCategory: target.category,
          currentTrackId: target.id,
          isPlaying: true,
          categoryTrackCursor: {
            ...(prev.categoryTrackCursor ?? {}),
            [target.category]: target.id,
          },
        };
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      if (playingTrack) {
        const trk = playingTrack as MusicTrack;
        const meta = resolveMusicTrackMetadata(trk);
        const cmd: BroadcastAudioCommand = {
          type: 'PLAY_TRACK',
          category: trk.category,
          trackId: trk.id,
          trackUrl: trk.url,
          youtubeId: trk.youtubeId,
          trackName: meta.trackName,
          trackAuthor: meta.trackAuthor,
          fadeInDurationMs: AUTO_FADE_IN_DURATION_MS,
          crossfadeOutDurationMs: AUTO_CROSSFADE_OUT_DURATION_MS,
          reason: 'MANUAL',
          triggeredAtMs: Date.now(),
        };
        setLastAudioCommand(cmd);
        broadcastSync('AUDIO_COMMAND', cmd);
        socketRef.current?.emit('stagex:audio_command', cmd);
        setBreakTimer((prevBreak) => {
          const nextBreak = {
            ...prevBreak,
            trackName: meta.trackName || prevBreak.trackName,
            trackAuthor: meta.trackAuthor || prevBreak.trackAuthor,
          };
          saveToStorage(STORAGE_KEYS.BREAK_TIMER, nextBreak);
          broadcastSync('BREAK_TIMER', nextBreak);
          return nextBreak;
        });
      }
    },
    [broadcastSync],
  );

  const toggleMusicPlayPause = useCallback(() => {
    let nextPlayingTrack: MusicTrack | null = null;
    let nextIsPlaying = false;
    setAudioConfig((prev) => {
      const catTracks = prev.tracks.filter((t) => t.category === prev.activeCategory);
      const trackId =
        prev.currentTrackId && catTracks.some((t) => t.id === prev.currentTrackId)
          ? prev.currentTrackId
          : catTracks[0]?.id ?? null;
      if (!trackId) {
        nextIsPlaying = false;
        return { ...prev, isPlaying: false };
      }
      nextIsPlaying = !prev.isPlaying;
      nextPlayingTrack = catTracks.find((t) => t.id === trackId) ?? null;
      const next: AudioDirectorConfig = {
        ...prev,
        currentTrackId: trackId,
        isPlaying: nextIsPlaying,
      };
      broadcastSync('AUDIO_CONFIG', next);
      return next;
    });
    if (nextIsPlaying && nextPlayingTrack) {
      const trk = nextPlayingTrack as MusicTrack;
      const meta = resolveMusicTrackMetadata(trk);
      const cmd: BroadcastAudioCommand = {
        type: 'PLAY_TRACK',
        category: trk.category,
        trackId: trk.id,
        trackUrl: trk.url,
        youtubeId: trk.youtubeId,
        trackName: meta.trackName,
        trackAuthor: meta.trackAuthor,
        fadeInDurationMs: AUTO_FADE_IN_DURATION_MS,
        crossfadeOutDurationMs: AUTO_CROSSFADE_OUT_DURATION_MS,
        reason: 'MANUAL',
        triggeredAtMs: Date.now(),
      };
      setLastAudioCommand(cmd);
      broadcastSync('AUDIO_COMMAND', cmd);
      socketRef.current?.emit('stagex:audio_command', cmd);
    } else if (!nextIsPlaying) {
      const cmd: BroadcastAudioCommand = {
        type: 'STOP',
        reason: 'MANUAL',
        triggeredAtMs: Date.now(),
      };
      setLastAudioCommand(cmd);
      broadcastSync('AUDIO_COMMAND', cmd);
      socketRef.current?.emit('stagex:audio_command', cmd);
    }
  }, [broadcastSync]);

  const playNextMusicTrack = useCallback(() => {
    let playingTrack: MusicTrack | null = null;
    setAudioConfig((prev) => {
      const nextTrack = selectNextMusicTrack(
        prev.tracks,
        prev.activeCategory,
        prev.currentTrackId,
        prev.shuffle,
      );
      if (!nextTrack) return { ...prev, currentTrackId: null, isPlaying: false };
      playingTrack = nextTrack;
      const next: AudioDirectorConfig = {
        ...prev,
        currentTrackId: nextTrack.id,
        isPlaying: true,
        categoryTrackCursor: {
          ...(prev.categoryTrackCursor ?? {}),
          [nextTrack.category]: nextTrack.id,
        },
      };
      broadcastSync('AUDIO_CONFIG', next);
      return next;
    });
    if (playingTrack) {
      const trk = playingTrack as MusicTrack;
      const meta = resolveMusicTrackMetadata(trk);
      const cmd: BroadcastAudioCommand = {
        type: 'PLAY_TRACK',
        category: trk.category,
        trackId: trk.id,
        trackUrl: trk.url,
        youtubeId: trk.youtubeId,
        trackName: meta.trackName,
        trackAuthor: meta.trackAuthor,
        fadeInDurationMs: AUTO_FADE_IN_DURATION_MS,
        crossfadeOutDurationMs: AUTO_CROSSFADE_OUT_DURATION_MS,
        reason: 'MANUAL',
        triggeredAtMs: Date.now(),
      };
      setLastAudioCommand(cmd);
      broadcastSync('AUDIO_COMMAND', cmd);
      socketRef.current?.emit('stagex:audio_command', cmd);
      setBreakTimer((prevBreak) => {
        const nextBreak = {
          ...prevBreak,
          trackName: meta.trackName || prevBreak.trackName,
          trackAuthor: meta.trackAuthor || prevBreak.trackAuthor,
        };
        saveToStorage(STORAGE_KEYS.BREAK_TIMER, nextBreak);
        broadcastSync('BREAK_TIMER', nextBreak);
        return nextBreak;
      });
    }
  }, [broadcastSync]);

  const triggerFadeOut2s = useCallback(() => {
    const nonce = Date.now();
    setAudioConfig((prev) => {
      const next: AudioDirectorConfig = {
        ...prev,
        fadeOutNonce: nonce,
      };
      broadcastSync('AUDIO_CONFIG', next);
      return next;
    });
    const cmd: BroadcastAudioCommand = {
      type: 'FADE_OUT_STOP',
      fadeDurationMs: 2000,
      fadeOutNonce: nonce,
      reason: 'MANUAL',
      triggeredAtMs: nonce,
    };
    setLastAudioCommand(cmd);
    broadcastSync('AUDIO_COMMAND', cmd);
    socketRef.current?.emit('stagex:audio_command', cmd);
  }, [broadcastSync]);

  const triggerManualMapWin = useCallback(() => {
    const nowMs = Date.now();
    if (socketRef.current?.connected) {
      socketRef.current.emit('stagex:map_win_trigger');
      void fetch(`${socketUrl}/api/map-win`, { method: 'POST' }).catch(() => {});
      return;
    }

    // Offline fallback: immediately fade-in Winner track and schedule 1.5s Winner Scene if enabled
    const currAudio = snapshotStateRef.current.audioConfig;
    const winnerTrack = selectTrackForPhaseAutoPlay({
      tracks: currAudio.tracks,
      category: 'WINNER_CELEBRATION',
      shuffle: Boolean(currAudio.shuffle),
      lastTrackIdInCategory: currAudio.categoryTrackCursor?.WINNER_CELEBRATION ?? null,
    });
    if (winnerTrack) {
      const meta = resolveMusicTrackMetadata(winnerTrack);
      setAudioConfig((prev) => {
        const next: AudioDirectorConfig = {
          ...prev,
          activeCategory: 'WINNER_CELEBRATION',
          currentTrackId: winnerTrack.id,
          isPlaying: true,
          categoryTrackCursor: {
            ...(prev.categoryTrackCursor ?? {}),
            WINNER_CELEBRATION: winnerTrack.id,
          },
        };
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      const cmd: BroadcastAudioCommand = {
        type: 'PLAY_TRACK',
        category: 'WINNER_CELEBRATION',
        trackId: winnerTrack.id,
        trackUrl: winnerTrack.url,
        youtubeId: winnerTrack.youtubeId,
        trackName: meta.trackName,
        trackAuthor: meta.trackAuthor,
        fadeInDurationMs: AUTO_FADE_IN_DURATION_MS,
        crossfadeOutDurationMs: AUTO_CROSSFADE_OUT_DURATION_MS,
        reason: 'GSI_MAP_WINNER',
        triggeredAtMs: nowMs,
      };
      setLastAudioCommand(cmd);
      broadcastSync('AUDIO_COMMAND', cmd);
    }

    if (snapshotStateRef.current.autoDirector.autoSwitchWinnerOnGameOver) {
      clearPendingAutoWinnerTimer();
      pendingAutoWinnerTimerRef.current = window.setTimeout(() => {
        pendingAutoWinnerTimerRef.current = null;
        if (!snapshotStateRef.current.autoDirector.autoSwitchWinnerOnGameOver) return;
        const targetScene = resolvePostGameWinnerScene({
          matchConfig: snapshotStateRef.current.matchConfig,
          isMapCompletionEvent: true,
        });
        setActiveSceneState(targetScene);
        broadcastSync('SCENE', targetScene);
      }, AUTO_WINNER_SCENE_DELAY_MS);
    }
  }, [broadcastSync, clearPendingAutoWinnerTimer, socketUrl]);

  const setStingerLocalFile = useCallback(
    async (file: File | null, detectedDurationSec = 0) => {
      if (!file) {
        let clearedAudio: AudioDirectorConfig | null = null;
        setAudioConfig((prev) => {
          const next: AudioDirectorConfig = {
            ...prev,
            stingerVideoUrl: '',
            stingerFileName: '',
            stingerDurationSec: 0,
          };
          clearedAudio = next;
          broadcastSync('AUDIO_CONFIG', next);
          return next;
        });
        if (clearedAudio) {
          void syncSnapshotNow({ audioConfig: clearedAudio });
        }
        return;
      }

      setIsMediaUploading(true);
      setMediaUploadError(null);
      try {
        const serverUrl = await uploadMediaFile(file);
        if (!serverUrl) return;
        let nextAudio: AudioDirectorConfig | null = null;
        setAudioConfig((prev) => {
          const next: AudioDirectorConfig = {
            ...prev,
            stingerVideoUrl: serverUrl,
            stingerFileName: file.name,
            stingerDurationSec: detectedDurationSec > 0 ? detectedDurationSec : prev.stingerDurationSec,
          };
          nextAudio = next;
          broadcastSync('AUDIO_CONFIG', next);
          return next;
        });
        if (nextAudio) {
          void syncSnapshotNow({ audioConfig: nextAudio });
        }
      } finally {
        setIsMediaUploading(false);
      }
    },
    [broadcastSync, syncSnapshotNow, uploadMediaFile],
  );

  const setStingerVideoUrl = useCallback(
    (url: string) => {
      const trimmed = url.trim();
      if (/^blob:/i.test(trimmed)) {
        setMediaUploadError(
          'Browser blob: URLs only work in one tab and cannot play in OBS. Upload the stinger video to the server or paste an http(s):// URL.',
        );
        return;
      }
      setMediaUploadError(null);
      setAudioConfig((prev) => {
        const next: AudioDirectorConfig = {
          ...prev,
          stingerVideoUrl: trimmed,
          stingerFileName: '',
          stingerDurationSec: trimmed ? prev.stingerDurationSec : 0,
        };
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const emitStingerCommand = useCallback(
    (cmd: BroadcastStingerCommand) => {
      setLastStingerCommand(cmd);
      broadcastSync('STINGER_COMMAND', cmd);
      socketRef.current?.emit('stagex:stinger_command', cmd);
    },
    [broadcastSync],
  );

  const pendingStingerCutTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pendingStingerCutTimerRef.current !== null) {
        window.clearTimeout(pendingStingerCutTimerRef.current);
        pendingStingerCutTimerRef.current = null;
      }
    };
  }, []);

  const triggerFaceOffStinger = useCallback(
    (seekToSec = 0) => {
      const cfg = snapshotStateRef.current.audioConfig;
      const nowMs = Date.now();
      const safeSeek = Math.max(0, Number.isFinite(seekToSec) ? seekToSec : 0);
      const cmd: BroadcastStingerCommand = {
        playId: `stinger-builtin-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'BUILTIN',
        action: 'PLAY',
        mediaUrl: '',
        volume: Math.max(0, Math.min(1, cfg.masterVolume ?? 1)),
        chromaKey: normalizeChromaKeyConfig(cfg.stingerChromaKey),
        cutPointMs: 650,
        seekToSec: safeSeek,
        triggeredAtMs: nowMs,
      };
      emitStingerCommand(cmd);
      setAudioConfig((prev) => {
        const next: AudioDirectorConfig = {
          ...prev,
          stingerTriggerNonce: Math.max(nowMs, prev.stingerTriggerNonce + 1),
        };
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
    },
    [broadcastSync, emitStingerCommand],
  );

  const triggerStingerNow = useCallback(() => {
    const cfg = snapshotStateRef.current.audioConfig;
    const rawCustomUrl = (cfg.stingerVideoUrl ?? '').trim();
    const hasCustomUrl = Boolean(rawCustomUrl && !/^blob:/i.test(rawCustomUrl));
    if (!hasCustomUrl) {
      triggerFaceOffStinger(0);
      return;
    }
    const nowMs = Date.now();
    const cmd: BroadcastStingerCommand = {
      playId: `stinger-video-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'VIDEO',
      action: 'PLAY',
      mediaUrl: rawCustomUrl,
      volume: Math.max(0, Math.min(1, cfg.masterVolume ?? 1)),
      chromaKey: normalizeChromaKeyConfig(cfg.stingerChromaKey),
      cutPointMs: normalizeStingerCutPointMs(cfg.stingerCutPointMs),
      triggeredAtMs: nowMs,
    };
    emitStingerCommand(cmd);
    setAudioConfig((prev) => {
      const next: AudioDirectorConfig = {
        ...prev,
        stingerTriggerNonce: Math.max(nowMs, prev.stingerTriggerNonce + 1),
      };
      broadcastSync('AUDIO_CONFIG', next);
      return next;
    });
  }, [broadcastSync, emitStingerCommand, triggerFaceOffStinger]);

  const triggerSceneWithStinger = useCallback(
    (targetScene: BroadcastScene) => {
      if (pendingStingerCutTimerRef.current !== null) {
        window.clearTimeout(pendingStingerCutTimerRef.current);
        pendingStingerCutTimerRef.current = null;
      }
      const cfg = snapshotStateRef.current.audioConfig;
      const rawCustomUrl = (cfg.stingerVideoUrl ?? '').trim();
      const hasCustomUrl = Boolean(rawCustomUrl && !/^blob:/i.test(rawCustomUrl));
      triggerStingerNow();
      const cutDelayMs = hasCustomUrl
        ? normalizeStingerCutPointMs(cfg.stingerCutPointMs)
        : 650;
      if (cutDelayMs <= 0) {
        setActiveScene(targetScene);
        return;
      }
      pendingStingerCutTimerRef.current = window.setTimeout(() => {
        pendingStingerCutTimerRef.current = null;
        setActiveScene(targetScene);
      }, cutDelayMs);
    },
    [setActiveScene, triggerStingerNow],
  );

  const stopStingerAudio = useCallback(
    (fadeOut = true) => {
      if (pendingStingerCutTimerRef.current !== null) {
        window.clearTimeout(pendingStingerCutTimerRef.current);
        pendingStingerCutTimerRef.current = null;
      }
      const nowMs = Date.now();
      const cmd: BroadcastStingerCommand = {
        playId: `stinger-stop-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'VIDEO',
        action: fadeOut ? 'FADE_OUT' : 'STOP',
        mediaUrl: '',
        volume: 0,
        triggeredAtMs: nowMs,
        ...(fadeOut ? { fadeDurationMs: 600 } : {}),
      };
      emitStingerCommand(cmd);
    },
    [emitStingerCommand],
  );

  const startBreakTimer = useCallback(() => {
    const now = Date.now();
    setBreakTimer((prev) => {
      const baseRemaining =
        prev.pausedRemainingSeconds <= 0 ? prev.durationSeconds : prev.pausedRemainingSeconds;
      const next: BreakTimerState = {
        ...prev,
        isRunning: true,
        startedAtMs: now,
        pausedRemainingSeconds: baseRemaining,
      };
      broadcastSync('BREAK_TIMER', next);
      return next;
    });
  }, [broadcastSync]);

  const pauseBreakTimer = useCallback(() => {
    const now = Date.now();
    setBreakTimer((prev) => {
      const remaining = computeBreakRemainingSeconds(prev, now);
      const next: BreakTimerState = {
        ...prev,
        isRunning: false,
        startedAtMs: null,
        pausedRemainingSeconds: remaining,
      };
      broadcastSync('BREAK_TIMER', next);
      return next;
    });
  }, [broadcastSync]);

  const resetBreakTimer = useCallback(
    (durationSeconds?: number) => {
      setBreakTimer((prev) => {
        const nextDur = durationSeconds ?? prev.durationSeconds;
        const next: BreakTimerState = {
          ...prev,
          durationSeconds: nextDur,
          pausedRemainingSeconds: nextDur,
          startedAtMs: null,
          isRunning: false,
        };
        broadcastSync('BREAK_TIMER', next);
        return next;
      });
    },
    [broadcastSync],
  );

  const updateBreakTimer = useCallback(
    (patch: Partial<BreakTimerState>) => {
      let nextBreakSnapshot: BreakTimerState | null = null;
      setBreakTimer((prev) => {
        const next = { ...prev, ...patch };
        nextBreakSnapshot = next;
        broadcastSync('BREAK_TIMER', next);
        return next;
      });
      if (patch.sceneMode !== undefined && nextBreakSnapshot) {
        void syncSnapshotNow({ breakTimer: nextBreakSnapshot });
      }
    },
    [broadcastSync, syncSnapshotNow],
  );

  const pushManualLiveSync = useCallback(
    (next: LiveGsiTelemetry) => {
      broadcastSync('LIVE_TELEMETRY', next);
      socketRef.current?.emit('stagex:live_sync', next);
      void fetch(`${socketUrl}/api/live-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      }).catch(() => {});
    },
    [broadcastSync, socketUrl],
  );

  const setFocusedPlayer = useCallback(
    (steamId64: string) => {
      setLive((prev) => {
        const next = { ...prev, focusedSteamId64: steamId64 };
        pushManualLiveSync(next);
        return next;
      });
    },
    [pushManualLiveSync],
  );

  const updateLiveTelemetry = useCallback(
    (updater: React.SetStateAction<LiveGsiTelemetry>) => {
      setLive((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        setLiveLedger((currLedger) =>
          advanceLiveLedgerFromTelemetry(currLedger, prev, next, next.updatedAt ?? Date.now()),
        );
        pushManualLiveSync(next);
        return next;
      });
    },
    [pushManualLiveSync],
  );

  const resolveTimeoutTeamNames = useCallback((): { ctTeamName: string; tTeamName: string } => {
    const teamA = teams.find((t) => t.id === matchConfig.teamAId);
    const teamB = teams.find((t) => t.id === matchConfig.teamBId);
    const nameA = (teamA?.name || teamA?.shortName || 'TEAM A').trim();
    const nameB = (teamB?.name || teamB?.shortName || 'TEAM B').trim();
    return {
      ctTeamName: matchConfig.teamASide === 'CT' ? nameA : nameB,
      tTeamName: matchConfig.teamASide === 'T' ? nameA : nameB,
    };
  }, [teams, matchConfig.teamAId, matchConfig.teamBId, matchConfig.teamASide]);

  const sendTimeoutCommand = useCallback(
    async (command: TacticalTimeoutCommand) => {
      const names = resolveTimeoutTeamNames();
      const nowMs = Date.now();
      setTimeoutState((prev) => {
        const next = applyTimeoutCommand(prev, command, names, nowMs);
        broadcastSync('TIMEOUT_STATE', next);
        return next;
      });
      socketRef.current?.emit('stagex:timeout_command', command);
      try {
        const res = await fetch(`${socketUrl}/api/timeout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
        });
        const data = (await res.json().catch(() => null)) as { timeoutState?: TacticalTimeoutState } | null;
        if (data?.timeoutState) {
          setTimeoutState(data.timeoutState);
        }
      } catch {
        // Offline fallback still ran locally & via BroadcastChannel
      }
    },
    [broadcastSync, resolveTimeoutTeamNames, socketUrl],
  );

  const triggerTacticalTimeout = useCallback(
    (side: TimeoutCallingSide, durationSec = 30) =>
      sendTimeoutCommand({ type: 'START', side, durationSec }),
    [sendTimeoutCommand],
  );

  const stopTacticalTimeout = useCallback(
    () => sendTimeoutCommand({ type: 'STOP' }),
    [sendTimeoutCommand],
  );
  stopTacticalTimeoutRef.current = stopTacticalTimeout;

  const setTimeoutCarouselSlide = useCallback(
    (slideIndex: number) => sendTimeoutCommand({ type: 'SET_SLIDE', slideIndex }),
    [sendTimeoutCommand],
  );

  const setRemainingTimeoutsCount = useCallback(
    (ctCount: number, tCount: number, maxTimeouts?: number) =>
      sendTimeoutCommand({
        type: 'SET_COUNTS',
        ctTimeoutsRemaining: ctCount,
        tTimeoutsRemaining: tCount,
        ...(maxTimeouts !== undefined ? { maxTimeouts } : {}),
      }),
    [sendTimeoutCommand],
  );

  const [offlineTimeoutPollTick, setOfflineTimeoutPollTick] = useState(0);
  const offlineFreezetimeAnchorRef = useRef<{ endsInSec: number; observedAtMs: number } | null>(null);

  useEffect(() => {
    const normRound = (live.round.phase ?? '').trim().toLowerCase();
    const normCountdown = (live.round.phaseCountdownType ?? '').trim().toLowerCase();
    const isTimeoutCountdown =
      normCountdown === 'timeout_ct' ||
      normCountdown === 'timeout_t' ||
      normCountdown === 'paused' ||
      normCountdown === 'admin_pause' ||
      normCountdown === 'admin_paused';
    if (
      normRound === 'freezetime' &&
      !isTimeoutCountdown &&
      typeof live.round.phaseEndsInSec === 'number' &&
      Number.isFinite(live.round.phaseEndsInSec) &&
      live.round.phaseEndsInSec > 0
    ) {
      offlineFreezetimeAnchorRef.current = {
        endsInSec: live.round.phaseEndsInSec,
        observedAtMs: Date.now(),
      };
    } else if (normRound !== 'freezetime') {
      offlineFreezetimeAnchorRef.current = null;
    }
  }, [live.round.phase, live.round.phaseCountdownType, live.round.phaseEndsInSec]);

  const needsOfflineFreezetimeTicker =
    (offlinePhaseAudioTrackerRef.current.timeoutMusicActive ||
      offlinePhaseAudioTrackerRef.current.startRoundQueuedAfterTimeout) &&
    !offlinePhaseAudioTrackerRef.current.startRoundTriggeredForThisTimeout;

  // Offline carousel & wall-clock freezetime countdown fallback ticker only when WebSocket is disconnected
  useEffect(() => {
    if ((!timeoutState.isActive && !needsOfflineFreezetimeTicker) || socketStatus === 'CONNECTED') {
      return;
    }
    return subscribeUnthrottledInterval(() => {
      if (timeoutState.isActive) {
        setTimeoutState((prev) => {
          const { state, changed } = advanceTimeoutCarouselTick(prev, Date.now());
          if (changed) {
            broadcastSync('TIMEOUT_STATE', state);
            return state;
          }
          return prev;
        });
      }
      setOfflineTimeoutPollTick((t) => (t + 1) % 10000);
    }, 250);
  }, [timeoutState.isActive, needsOfflineFreezetimeTicker, socketStatus, broadcastSync]);

  // Offline-only phase audio automation fallback (when connected, Node/Express server is single source of truth)
  useEffect(() => {
    const nowMs = Date.now();
    const timeoutRemainingSec =
      timeoutState.isActive &&
      timeoutState.callingSide !== 'PAUSED' &&
      timeoutState.callingSide !== 'ADMIN_PAUSE'
        ? timeoutState.endsAtMs !== null
          ? computeTimeoutRemainingSec(timeoutState, nowMs)
          : live.round.phaseEndsInSec
        : null;

    let freezetimeRemainingSec: number | null = null;
    if ((live.round.phase ?? '').trim().toLowerCase() === 'freezetime' && !timeoutState.isActive) {
      const anchor = offlineFreezetimeAnchorRef.current;
      if (anchor) {
        const elapsedSec = Math.max(0, (nowMs - anchor.observedAtMs) / 1000);
        freezetimeRemainingSec = Math.max(0, anchor.endsInSec - elapsedSec);
      } else if (typeof live.round.phaseEndsInSec === 'number' && Number.isFinite(live.round.phaseEndsInSec)) {
        freezetimeRemainingSec = Math.max(0, live.round.phaseEndsInSec);
      }
    }

    const obs = {
      activeScene,
      isTimeoutActive: timeoutState.isActive,
      timeoutCallingSide: timeoutState.callingSide,
      timeoutRemainingSec,
      freezetimeRemainingSec,
      phaseCountdownType: live.round.phaseCountdownType ?? null,
      mapPhase: live.map.phase ?? null,
      roundPhase: live.round.phase ?? null,
      ctScore: live.map.ctScore,
      tScore: live.map.tScore,
      halftimeFormat: audioConfig.halftimeFormat,
      activeFixtureId: activeFixtureId ?? null,
    };

    if (socketStatus === 'CONNECTED' || isHudReceiverRoute || isObsMode) {
      offlinePhaseAudioTrackerRef.current = createInitialPhaseAudioTracker(obs);
      return;
    }

    const evalRes = evaluatePhaseAudioTransition(
      offlinePhaseAudioTrackerRef.current,
      obs,
      audioConfig,
      nowMs,
    );
    offlinePhaseAudioTrackerRef.current = evalRes.nextTracker;

    if (!evalRes.action) return;
    const cmd = buildBroadcastAudioCommand(evalRes.action);
    setLastAudioCommand(cmd);
    broadcastSync('AUDIO_COMMAND', cmd);

    if (evalRes.action.type === 'PLAY_TRACK') {
      const action = evalRes.action;
      setAudioConfig((prev) => {
        const next: AudioDirectorConfig = {
          ...prev,
          activeCategory: action.category,
          currentTrackId: action.track.id,
          isPlaying: true,
          categoryTrackCursor: {
            ...(prev.categoryTrackCursor ?? {}),
            [action.category]: action.track.id,
          },
        };
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
      setBreakTimer((prevBreak) => {
        const nextBreak = {
          ...prevBreak,
          trackName: action.trackName,
          trackAuthor: action.trackAuthor,
        };
        broadcastSync('BREAK_TIMER', nextBreak);
        return nextBreak;
      });
    } else if (evalRes.action.type === 'FADE_OUT_STOP') {
      const nonce = evalRes.action.fadeOutNonce;
      setAudioConfig((prev) => {
        const next: AudioDirectorConfig = {
          ...prev,
          fadeOutNonce: nonce,
        };
        broadcastSync('AUDIO_CONFIG', next);
        return next;
      });
    }
  }, [
    socketStatus,
    isHudReceiverRoute,
    isObsMode,
    activeScene,
    activeFixtureId,
    timeoutState,
    offlineTimeoutPollTick,
    live.map.phase,
    live.map.ctScore,
    live.map.tScore,
    live.round.phase,
    live.round.phaseCountdownType,
    live.round.phaseEndsInSec,
    audioConfig,
    broadcastSync,
  ]);

  const clearGsiDebugLogs = useCallback(() => {
    setGsiDebugLogs([]);
  }, []);

  const setAutoSyncLiveStatsToDb = useCallback(
    (enabled: boolean) => {
      setAutoSyncLiveStatsToDbState(enabled);
      updateSharedPreferences({ autoSyncLiveStatsToDb: enabled });
    },
    [updateSharedPreferences],
  );

  const commitLiveStatsToDb = useCallback((): number => {
    const liveMap = new Map(liveRef.current.players.map((p) => [p.steamId64, p]));
    let updatedCount = 0;

    setPlayers((prev) => {
      const next = prev.map((pm) => {
        const serverStats = latestGsiPlayerStats[pm.steamId64];
        if (serverStats) {
          updatedCount += 1;
          return {
            ...pm,
            ...serverStats,
          };
        }
        const lp = liveMap.get(pm.steamId64);
        const led = liveLedger[pm.steamId64];
        if (!lp && !led) return pm;
        updatedCount += 1;

        const kills = led?.kills ?? lp?.kills ?? 0;
        const deaths = led?.deaths ?? lp?.deaths ?? 0;
        const kd = Number((kills / Math.max(1, deaths)).toFixed(2));
        const rounds = Math.max(1, led?.roundsPlayed ?? (liveRef.current.map.ctScore + liveRef.current.map.tScore || 0));
        const adr = led ? Number((led.damage / rounds).toFixed(1)) : Number((lp?.adr ?? pm.statAdr ?? 0).toFixed(1));
        const hsKills = led?.hsKills ?? pm.statHeadshots ?? 0;
        const hsPercent =
          kills > 0
            ? Math.min(100, Math.round((hsKills / kills) * 100))
            : Math.round(lp?.hsPercent ?? pm.statHsPercent ?? 0);
        const signatureWeapon = resolveTopSignatureWeapon(led?.weaponKills, pm.signatureWeapon);
        const kast = led ? computeLiveKastPercent(led) : pm.statKast ?? 0;
        const rating = led ? computeLivePlayerRating(led) : pm.statRating ?? 1.0;
        const multiKills = led ? led.k2 + led.k3 + led.k4 + led.k5 : pm.statMultiKills ?? 0;

        return {
          ...pm,
          statKills: kills,
          statDeaths: deaths,
          statHeadshots: hsKills,
          statDamage: led?.damage ?? pm.statDamage ?? 0,
          statRoundsPlayed: led?.roundsPlayed ?? pm.statRoundsPlayed ?? 0,
          statWeaponKills: led?.weaponKills ?? pm.statWeaponKills ?? {},
          signatureWeapon,
          statAdr: adr,
          statKd: kd,
          statHsPercent: hsPercent,
          statKast: kast,
          statRating: rating,
          statMultiKills: multiKills,
          statOpeningKills: led?.openingKills ?? pm.statOpeningKills ?? 0,
          statClutches: led?.clutchesWon ?? pm.statClutches ?? 0,
        };
      });
      broadcastSync('PLAYERS', next);
      return next;
    });

    return updatedCount;
  }, [latestGsiPlayerStats, liveLedger, broadcastSync]);

  // Auto-sync live stats to registered players when enabled & live metrics shift (offline fallback only;
  // when Socket.io is CONNECTED, server/gsi-server.ts merges & streams playerStatsPatch authoritatively).
  useEffect(() => {
    if (isHudReceiverRoute || isObsMode || socketStatus === 'CONNECTED') return;
    if (!autoSyncLiveStatsToDb || players.length === 0) return;
    const liveMap = new Map(live.players.map((p) => [p.steamId64, p]));
    let changed = false;

    const nextPlayers = players.map((pm) => {
      // Authoritative server GSI tracker already updates via latestGsiPlayerStats
      if (latestGsiPlayerStats[pm.steamId64]) return pm;
      const lp = liveMap.get(pm.steamId64);
      const led = liveLedger[pm.steamId64];
      if (!lp && !led) return pm;

      const kills = led?.kills ?? lp?.kills ?? 0;
      const deaths = led?.deaths ?? lp?.deaths ?? 0;
      const kd = Number((kills / Math.max(1, deaths)).toFixed(2));
      const rounds = Math.max(1, led?.roundsPlayed ?? (live.map.ctScore + live.map.tScore || 0));
      const adr = led ? Number((led.damage / rounds).toFixed(1)) : Number((lp?.adr ?? pm.statAdr ?? 0).toFixed(1));
      const hsKills = led?.hsKills ?? pm.statHeadshots ?? 0;
      const hsPercent =
        kills > 0
          ? Math.min(100, Math.round((hsKills / kills) * 100))
          : Math.round(lp?.hsPercent ?? pm.statHsPercent ?? 0);
      const signatureWeapon = resolveTopSignatureWeapon(led?.weaponKills, pm.signatureWeapon);
      const kast = led ? computeLiveKastPercent(led) : pm.statKast ?? 0;
      const rating = led ? computeLivePlayerRating(led) : pm.statRating ?? 1.0;
      const multiKills = led ? led.k2 + led.k3 + led.k4 + led.k5 : pm.statMultiKills ?? 0;
      const openingKills = led?.openingKills ?? pm.statOpeningKills ?? 0;
      const clutches = led?.clutchesWon ?? pm.statClutches ?? 0;

      if (
        pm.statAdr === adr &&
        pm.statKd === kd &&
        pm.statHsPercent === hsPercent &&
        pm.signatureWeapon === signatureWeapon &&
        pm.statKast === kast &&
        pm.statRating === rating &&
        pm.statMultiKills === multiKills &&
        pm.statOpeningKills === openingKills &&
        pm.statClutches === clutches
      ) {
        return pm;
      }

      changed = true;
      return {
        ...pm,
        statKills: kills,
        statDeaths: deaths,
        statHeadshots: hsKills,
        statDamage: led?.damage ?? pm.statDamage ?? 0,
        statRoundsPlayed: led?.roundsPlayed ?? pm.statRoundsPlayed ?? 0,
        statWeaponKills: led?.weaponKills ?? pm.statWeaponKills ?? {},
        signatureWeapon,
        statAdr: adr,
        statKd: kd,
        statHsPercent: hsPercent,
        statKast: kast,
        statRating: rating,
        statMultiKills: multiKills,
        statOpeningKills: openingKills,
        statClutches: clutches,
      };
    });

    if (changed) {
      setPlayers(nextPlayers);
      broadcastSync('PLAYERS', nextPlayers, { skipLocalEditStamp: true });
    }
  }, [isHudReceiverRoute, isObsMode, socketStatus, autoSyncLiveStatsToDb, live, liveLedger, latestGsiPlayerStats, players, broadcastSync]);

  const resetLiveLedger = useCallback(() => {
    const emptySeed: Record<string, LiveMatchPlayerLedger> = {};
    for (const p of liveRef.current.players) {
      emptySeed[p.steamId64] = {
        steamId64: p.steamId64,
        name: p.name,
        teamSide: p.teamSide,
        kills: 0,
        deaths: 0,
        assists: 0,
        mvps: 0,
        damage: 0,
        hsKills: 0,
        ecoKills: 0,
        roundsPlayed: 0,
        kastRounds: 0,
        weaponKills: {},
        k2: 0,
        k3: 0,
        k4: 0,
        k5: 0,
        openingKills: 0,
        openingDeaths: 0,
        clutchesWon: 0,
        clutchAttempts: 0,
      };
    }
    setLiveLedger(emptySeed);
    setRoundDamageTracker(createInitialRoundDamageTracker());
  }, []);

  const resetPlayerGsiStats = useCallback(
    async (steamId64?: string): Promise<void> => {
      const targetId = steamId64?.trim() || undefined;
      if (!targetId) {
        setLatestGsiPlayerStats({});
        setRoundDamageTracker(createInitialRoundDamageTracker());
      } else {
        setLatestGsiPlayerStats((prev) => {
          const next = { ...prev };
          delete next[targetId];
          return next;
        });
      }
      setPlayers((prev) => {
        const next = resetPlayersGsiStats(prev, targetId);
        broadcastSync('PLAYERS', next);
        return next;
      });
      setLiveLedger((prev) => {
        if (!targetId) return {};
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
      try {
        await fetch(`${socketUrl}/api/players/reset-stats`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(targetId ? { steamId64: targetId } : {}),
        });
      } catch {
        // Offline fallback still cleared local players
      }
    },
    [broadcastSync, socketUrl],
  );

  const exportTournamentDbJson = useCallback((): StageXDatabaseSnapshot => {
    return buildExportTournamentDb({
      tournament,
      teams,
      players,
      fixtures,
      activeFixtureId,
      matchConfig,
      overlayFlags,
      branding,
      breakTimer,
      autoDirector,
      activeScene,
      sceneSettings,
      fixturesScene,
      audioConfig,
      hudMode,
    });
  }, [
    tournament,
    teams,
    players,
    fixtures,
    activeFixtureId,
    matchConfig,
    overlayFlags,
    branding,
    breakTimer,
    autoDirector,
    activeScene,
    sceneSettings,
    fixturesScene,
    audioConfig,
    hudMode,
  ]);

  const saveAllSettingsNow = useCallback(
    async (
      overridePatch?: Partial<StageXDatabaseSnapshot>,
    ): Promise<{ ok: boolean; savedAt: number }> => {
      const baseSnapshot = exportTournamentDbJson();
      const snapshot: StageXDatabaseSnapshot = overridePatch
        ? { ...baseSnapshot, ...overridePatch }
        : baseSnapshot;
      saveToStorage(STORAGE_KEYS.TOURNAMENT, snapshot.tournament);
      saveToStorage(STORAGE_KEYS.TEAMS, snapshot.teams);
      saveToStorage(STORAGE_KEYS.PLAYERS, snapshot.players);
      saveToStorage(STORAGE_KEYS.FIXTURES, snapshot.fixtures);
      saveToStorage(STORAGE_KEYS.ACTIVE_FIXTURE, snapshot.activeFixtureId);
      saveToStorage(STORAGE_KEYS.MATCH_CONFIG, snapshot.matchConfig);
      saveToStorage(STORAGE_KEYS.OVERLAY_FLAGS, snapshot.overlayFlags);
      saveToStorage(STORAGE_KEYS.BRANDING, snapshot.branding);
      saveToStorage(STORAGE_KEYS.AUTO_DIRECTOR, snapshot.autoDirector);
      saveToStorage(STORAGE_KEYS.ACTIVE_SCENE, snapshot.activeScene);
      saveToStorage(STORAGE_KEYS.BREAK_TIMER, snapshot.breakTimer);
      saveToStorage(STORAGE_KEYS.SCENE_SETTINGS, snapshot.sceneSettings);
      saveToStorage(
        STORAGE_KEYS.FIXTURES_SCENE,
        sanitizeFixturesSceneConfig(snapshot.fixturesScene),
      );
      saveToStorage(STORAGE_KEYS.AUDIO_CONFIG, snapshot.audioConfig);
      broadcastSync('FULL_SNAPSHOT', snapshot);

      try {
        await fetch(`${socketUrl}/api/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(snapshot),
        });
      } catch {
        // Offline mode still persists cleanly to localStorage
      }

      return { ok: true, savedAt: Date.now() };
    },
    [exportTournamentDbJson, broadcastSync, socketUrl],
  );

  const exportFullTournamentBundleJson = useCallback(async (): Promise<{
    snapshot: StageXDatabaseSnapshot;
    bundledFileCount: number;
  }> => {
    await saveAllSettingsNow();
    try {
      const res = await fetch(`${socketUrl}/api/db/export`, { cache: 'no-store' });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        snapshot?: StageXDatabaseSnapshot;
        bundledFileCount?: number;
      };
      if (res.ok && body.ok && body.snapshot) {
        return {
          snapshot: body.snapshot,
          bundledFileCount:
            typeof body.bundledFileCount === 'number'
              ? body.bundledFileCount
              : Object.keys(body.snapshot.bundledFiles ?? {}).length,
        };
      }
    } catch {
      // Fallback to browser-side bundling below
    }

    const fallbackBase = exportTournamentDbJson();
    const browserBundled = await bundleSnapshotUploadedFilesInBrowser(fallbackBase, socketUrl);
    return {
      snapshot: browserBundled.snapshot,
      bundledFileCount: browserBundled.bundledFileCount,
    };
  }, [exportTournamentDbJson, saveAllSettingsNow, socketUrl]);

  const importTournamentDbJson = useCallback(
    async (
      rawJson: string,
    ): Promise<{
      snapshot: StageXDatabaseSnapshot;
      counts: ImportedDbCounts;
      persistedToServer: boolean;
      restoredFilesCount: number;
    }> => {
      let rawObject: unknown = null;
      try {
        rawObject = JSON.parse(rawJson);
      } catch {
        // parseImportedTournamentDb below will throw the canonical error
      }
      const bundledFiles = extractBundledFilesFromRawImport(rawObject);
      const parsed = parseImportedTournamentDb(rawJson);

      const persistLocally = (snap: StageXDatabaseSnapshot) => {
        saveToStorage(STORAGE_KEYS.TOURNAMENT, snap.tournament);
        saveToStorage(STORAGE_KEYS.TEAMS, snap.teams);
        saveToStorage(STORAGE_KEYS.PLAYERS, snap.players);
        saveToStorage(STORAGE_KEYS.FIXTURES, snap.fixtures);
        saveToStorage(STORAGE_KEYS.ACTIVE_FIXTURE, snap.activeFixtureId);
        saveToStorage(STORAGE_KEYS.MATCH_CONFIG, snap.matchConfig);
        saveToStorage(STORAGE_KEYS.OVERLAY_FLAGS, snap.overlayFlags);
        saveToStorage(STORAGE_KEYS.BRANDING, snap.branding);
        saveToStorage(STORAGE_KEYS.AUTO_DIRECTOR, snap.autoDirector);
        saveToStorage(STORAGE_KEYS.ACTIVE_SCENE, snap.activeScene);
        saveToStorage(STORAGE_KEYS.BREAK_TIMER, snap.breakTimer);
        saveToStorage(STORAGE_KEYS.SCENE_SETTINGS, snap.sceneSettings);
        saveToStorage(
          STORAGE_KEYS.FIXTURES_SCENE,
          sanitizeFixturesSceneConfig(snap.fixturesScene),
        );
        saveToStorage(STORAGE_KEYS.AUDIO_CONFIG, snap.audioConfig);
      };

      // Immediately update React state, localStorage cache, and cross-tab BroadcastChannel
      lastLocalEditAtMsRef.current = Date.now();
      inFlightSyncCountRef.current += 1;
      applySnapshot(parsed);
      persistLocally(parsed);
      broadcastSync('FULL_SNAPSHOT', parsed);

      let finalSnapshot = parsed;
      let persistedToServer = false;
      let restoredFilesCount = 0;

      const serverImportPayload =
        Object.keys(bundledFiles).length > 0 ? { ...parsed, bundledFiles } : parsed;

      try {
        const res = await fetch(`${socketUrl}/api/db/import`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(serverImportPayload),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          state?: StageXDatabaseSnapshot;
          clients?: BroadcastClientStats;
          restoredFilesCount?: number;
          error?: string;
        };
        if (res.ok && body.state) {
          finalSnapshot = body.state;
          persistedToServer = true;
          restoredFilesCount =
            typeof body.restoredFilesCount === 'number' ? body.restoredFilesCount : 0;
          applySnapshot(finalSnapshot);
          persistLocally(finalSnapshot);
          broadcastSync('FULL_SNAPSHOT', finalSnapshot);
          if (body.clients) setClientStats(body.clients);
        } else if (!res.ok) {
          throw new Error(body.error || 'Server rejected imported database payload.');
        }
      } catch (err) {
        // Fallback push via Socket.io if HTTP route is temporarily unreachable
        socketRef.current?.emit('stagex:push_state', parsed);
        if (err instanceof Error && err.message.includes('Server rejected')) {
          throw err;
        }
      } finally {
        inFlightSyncCountRef.current = Math.max(0, inFlightSyncCountRef.current - 1);
      }

      return {
        snapshot: finalSnapshot,
        counts: countImportedDbSummary(finalSnapshot),
        persistedToServer,
        restoredFilesCount,
      };
    },
    [applySnapshot, broadcastSync, socketUrl],
  );

  const persistSnapshotToLocalStorage = useCallback((snap: StageXDatabaseSnapshot) => {
    saveToStorage(STORAGE_KEYS.TOURNAMENT, snap.tournament);
    saveToStorage(STORAGE_KEYS.TEAMS, snap.teams);
    saveToStorage(STORAGE_KEYS.PLAYERS, snap.players);
    saveToStorage(STORAGE_KEYS.FIXTURES, snap.fixtures);
    saveToStorage(STORAGE_KEYS.ACTIVE_FIXTURE, snap.activeFixtureId);
    saveToStorage(STORAGE_KEYS.MATCH_CONFIG, snap.matchConfig);
    saveToStorage(STORAGE_KEYS.OVERLAY_FLAGS, snap.overlayFlags);
    saveToStorage(STORAGE_KEYS.BRANDING, snap.branding);
    saveToStorage(STORAGE_KEYS.AUTO_DIRECTOR, snap.autoDirector);
    saveToStorage(STORAGE_KEYS.ACTIVE_SCENE, snap.activeScene);
    saveToStorage(STORAGE_KEYS.BREAK_TIMER, snap.breakTimer);
    saveToStorage(STORAGE_KEYS.SCENE_SETTINGS, snap.sceneSettings);
    saveToStorage(
      STORAGE_KEYS.FIXTURES_SCENE,
      sanitizeFixturesSceneConfig(snap.fixturesScene),
    );
    saveToStorage(STORAGE_KEYS.AUDIO_CONFIG, snap.audioConfig);
    void saveSnapshotMirrorToIndexedDb(snap);
  }, []);

  const applyProfilesPayload = useCallback(
    (payload: TournamentProfilesPayload) => {
      setTournamentProfiles(payload.profiles);
      setActiveProfileId(payload.activeProfileId ?? null);
      if (!isObsMode) {
        saveToStorage(STORAGE_KEYS.ACTIVE_PROFILE_ID, payload.activeProfileId ?? null);
      }
      broadcastSync('PROFILES_SYNC', payload);
    },
    [broadcastSync, isObsMode],
  );

  const loadLocalProfileRecords = useCallback((): TournamentProfileRecord[] => {
    const stored = loadFromStorage<TournamentProfileRecord[]>(STORAGE_KEYS.TOURNAMENT_PROFILES, []);
    if (Array.isArray(stored) && stored.length > 0) {
      return stored;
    }
    const currentSnapshot = exportTournamentDbJson();
    const now = new Date().toISOString();
    const fallbackName =
      currentSnapshot.tournament.name?.trim() ||
      currentSnapshot.branding.tournamentTitle?.trim() ||
      'Default Tournament';
    const clonedSnap = cloneSnapshotDeep(currentSnapshot);
    const initialRecord: TournamentProfileRecord = {
      ...summarizeTournamentProfile({
        id: activeProfileId || 'default-tournament',
        name: fallbackName,
        description: currentSnapshot.tournament.season?.trim() || '',
        snapshot: clonedSnap,
        createdAt: now,
        updatedAt: now,
      }),
      snapshot: clonedSnap,
      matchHistory: sanitizeMatchHistoryDatabase(matchHistory),
    };
    saveToStorage(STORAGE_KEYS.TOURNAMENT_PROFILES, [initialRecord]);
    saveToStorage(STORAGE_KEYS.ACTIVE_PROFILE_ID, initialRecord.id);
    return [initialRecord];
  }, [activeProfileId, exportTournamentDbJson, matchHistory]);

  const commitLocalProfileRecords = useCallback(
    (records: TournamentProfileRecord[], nextActiveId: string | null): TournamentProfilesPayload => {
      saveToStorage(STORAGE_KEYS.TOURNAMENT_PROFILES, records);
      saveToStorage(STORAGE_KEYS.ACTIVE_PROFILE_ID, nextActiveId);
      const payload: TournamentProfilesPayload = {
        activeProfileId: nextActiveId,
        profiles: records
          .map((rec) =>
            summarizeTournamentProfile({
              id: rec.id,
              name: rec.name,
              description: rec.description,
              snapshot: rec.snapshot,
              createdAt: rec.createdAt,
              updatedAt: rec.updatedAt,
            }),
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      };
      applyProfilesPayload(payload);
      return payload;
    },
    [applyProfilesPayload],
  );

  const refreshTournamentProfiles = useCallback(async (): Promise<TournamentProfilesPayload | null> => {
    try {
      const res = await fetch(`${socketUrl}/api/profiles`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          activeProfileId?: string | null;
          profiles?: TournamentProfileSummary[];
        };
        if (Array.isArray(data.profiles)) {
          const payload: TournamentProfilesPayload = {
            activeProfileId: data.activeProfileId ?? null,
            profiles: data.profiles,
          };
          applyProfilesPayload(payload);
          return payload;
        }
      }
    } catch {
      // Fallback to localStorage profiles when offline
    }
    const localRecords = loadLocalProfileRecords();
    const resolvedActiveId =
      activeProfileId && localRecords.some((r) => r.id === activeProfileId)
        ? activeProfileId
        : localRecords[0]?.id ?? null;
    return commitLocalProfileRecords(localRecords, resolvedActiveId);
  }, [activeProfileId, applyProfilesPayload, commitLocalProfileRecords, loadLocalProfileRecords, socketUrl]);

  const createTournamentProfile = useCallback(
    async (input: {
      name: string;
      description?: string;
      mode: TournamentProfileMode;
      activate?: boolean;
    }): Promise<{ ok: boolean; profile?: TournamentProfileSummary; error?: string }> => {
      const cleanName = input.name.trim();
      if (!cleanName) {
        return { ok: false, error: 'Profile name is required' };
      }
      setIsProfileActionBusy(true);
      try {
        const res = await fetch(`${socketUrl}/api/profiles`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: cleanName,
            description: input.description?.trim() ?? '',
            mode: input.mode,
            activate: input.activate !== false,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          profile?: TournamentProfileSummary;
          profiles?: TournamentProfileSummary[];
          activeProfileId?: string | null;
          state?: StageXDatabaseSnapshot;
          matchHistory?: MatchHistoryDatabase;
          error?: string;
        };
        if (res.ok && body.ok) {
          if (body.state) {
            lastLocalEditAtMsRef.current = Date.now();
            applySnapshot(body.state);
            persistSnapshotToLocalStorage(body.state);
            broadcastSync('FULL_SNAPSHOT', body.state);
          }
          if (body.matchHistory) {
            const sanitizedHistory = sanitizeMatchHistoryDatabase(body.matchHistory);
            setMatchHistory(sanitizedHistory);
            saveToStorage(STORAGE_KEYS.MATCH_HISTORY, sanitizedHistory);
            broadcastSync('MATCH_HISTORY', sanitizedHistory);
          }
          if (Array.isArray(body.profiles)) {
            applyProfilesPayload({
              activeProfileId: body.activeProfileId ?? null,
              profiles: body.profiles,
            });
          }
          return { ok: true, profile: body.profile };
        }
        if (res.status >= 400 && res.status < 500) {
          return { ok: false, error: body.error || 'Failed to create tournament profile' };
        }
      } catch {
        // Offline fallback below
      } finally {
        setIsProfileActionBusy(false);
      }

      // Offline localStorage fallback
      const currentSnapshot = exportTournamentDbJson();
      const now = new Date().toISOString();
      const records = loadLocalProfileRecords().map((rec) =>
        rec.id === activeProfileId
          ? {
              ...rec,
              snapshot: cloneSnapshotDeep(currentSnapshot),
              matchHistory: sanitizeMatchHistoryDatabase(matchHistory),
              updatedAt: now,
            }
          : rec,
      );
      const built = buildTournamentProfileSnapshot({
        name: cleanName,
        mode: input.mode,
        currentSnapshot,
      });
      const newId = createTournamentProfileId(cleanName);
      const createdRecord: TournamentProfileRecord = {
        ...summarizeTournamentProfile({
          id: newId,
          name: cleanName,
          description: input.description?.trim() ?? '',
          snapshot: built.snapshot,
          createdAt: now,
          updatedAt: now,
        }),
        snapshot: built.snapshot,
        matchHistory: built.matchHistory,
      };
      const nextRecords = [...records, createdRecord];
      const shouldActivate = input.activate !== false;
      const nextActiveId = shouldActivate ? newId : activeProfileId ?? records[0]?.id ?? newId;
      if (shouldActivate) {
        applySnapshot(built.snapshot);
        persistSnapshotToLocalStorage(built.snapshot);
        broadcastSync('FULL_SNAPSHOT', built.snapshot);
        setMatchHistory(built.matchHistory);
        saveToStorage(STORAGE_KEYS.MATCH_HISTORY, built.matchHistory);
        broadcastSync('MATCH_HISTORY', built.matchHistory);
      }
      commitLocalProfileRecords(nextRecords, nextActiveId);
      return {
        ok: true,
        profile: summarizeTournamentProfile({
          id: createdRecord.id,
          name: createdRecord.name,
          description: createdRecord.description,
          snapshot: createdRecord.snapshot,
          createdAt: createdRecord.createdAt,
          updatedAt: createdRecord.updatedAt,
        }),
      };
    },
    [
      activeProfileId,
      applyProfilesPayload,
      applySnapshot,
      broadcastSync,
      commitLocalProfileRecords,
      exportTournamentDbJson,
      loadLocalProfileRecords,
      matchHistory,
      persistSnapshotToLocalStorage,
      socketUrl,
    ],
  );

  const switchTournamentProfile = useCallback(
    async (profileId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!profileId) return { ok: false, error: 'Profile ID is required' };
      setIsProfileActionBusy(true);
      try {
        // Flush any unsaved local state before switching so the outgoing profile preserves latest edits
        const currentSnapshot = exportTournamentDbJson();
        await fetch(`${socketUrl}/api/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(currentSnapshot),
        }).catch(() => undefined);

        const res = await fetch(`${socketUrl}/api/profiles/${encodeURIComponent(profileId)}/activate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          profiles?: TournamentProfileSummary[];
          activeProfileId?: string | null;
          state?: StageXDatabaseSnapshot;
          matchHistory?: MatchHistoryDatabase;
          clients?: BroadcastClientStats;
          error?: string;
        };
        if (res.ok && body.ok && body.state) {
          lastLocalEditAtMsRef.current = Date.now();
          applySnapshot(body.state);
          persistSnapshotToLocalStorage(body.state);
          broadcastSync('FULL_SNAPSHOT', body.state);
          if (body.matchHistory) {
            const sanitizedHistory = sanitizeMatchHistoryDatabase(body.matchHistory);
            setMatchHistory(sanitizedHistory);
            saveToStorage(STORAGE_KEYS.MATCH_HISTORY, sanitizedHistory);
            broadcastSync('MATCH_HISTORY', sanitizedHistory);
          }
          if (Array.isArray(body.profiles)) {
            applyProfilesPayload({
              activeProfileId: body.activeProfileId ?? profileId,
              profiles: body.profiles,
            });
          }
          if (body.clients) setClientStats(body.clients);
          return { ok: true };
        }
        if (res.status >= 400 && res.status < 500) {
          return { ok: false, error: body.error || 'Failed to switch tournament profile' };
        }
      } catch {
        // Offline fallback below
      } finally {
        setIsProfileActionBusy(false);
      }

      const currentSnapshot = exportTournamentDbJson();
      const now = new Date().toISOString();
      const records = loadLocalProfileRecords().map((rec) =>
        rec.id === activeProfileId
          ? {
              ...rec,
              snapshot: cloneSnapshotDeep(currentSnapshot),
              matchHistory: sanitizeMatchHistoryDatabase(matchHistory),
              updatedAt: now,
            }
          : rec,
      );
      const target = records.find((r) => r.id === profileId);
      if (!target) {
        return { ok: false, error: 'Tournament profile not found' };
      }
      const nextSnap = cloneSnapshotDeep(target.snapshot);
      const nextHistory = target.matchHistory
        ? sanitizeMatchHistoryDatabase(target.matchHistory)
        : createEmptyMatchHistoryDatabase();
      applySnapshot(nextSnap);
      persistSnapshotToLocalStorage(nextSnap);
      broadcastSync('FULL_SNAPSHOT', nextSnap);
      setMatchHistory(nextHistory);
      saveToStorage(STORAGE_KEYS.MATCH_HISTORY, nextHistory);
      broadcastSync('MATCH_HISTORY', nextHistory);
      commitLocalProfileRecords(records, target.id);
      return { ok: true };
    },
    [
      activeProfileId,
      applyProfilesPayload,
      applySnapshot,
      broadcastSync,
      commitLocalProfileRecords,
      exportTournamentDbJson,
      loadLocalProfileRecords,
      matchHistory,
      persistSnapshotToLocalStorage,
      socketUrl,
    ],
  );

  const renameTournamentProfile = useCallback(
    async (
      profileId: string,
      name: string,
      description?: string,
    ): Promise<{ ok: boolean; profile?: TournamentProfileSummary; error?: string }> => {
      const cleanName = name.trim();
      if (!cleanName) {
        return { ok: false, error: 'Profile name cannot be empty' };
      }
      setIsProfileActionBusy(true);
      try {
        const res = await fetch(`${socketUrl}/api/profiles/${encodeURIComponent(profileId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: cleanName,
            ...(description !== undefined ? { description: description.trim() } : {}),
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          profile?: TournamentProfileSummary;
          profiles?: TournamentProfileSummary[];
          activeProfileId?: string | null;
          error?: string;
        };
        if (res.ok && body.ok) {
          if (Array.isArray(body.profiles)) {
            applyProfilesPayload({
              activeProfileId: body.activeProfileId ?? activeProfileId,
              profiles: body.profiles,
            });
          }
          return { ok: true, profile: body.profile };
        }
        if (res.status >= 400 && res.status < 500) {
          return { ok: false, error: body.error || 'Failed to update tournament profile' };
        }
      } catch {
        // Offline fallback below
      } finally {
        setIsProfileActionBusy(false);
      }

      const now = new Date().toISOString();
      const records = loadLocalProfileRecords();
      let updatedRec: TournamentProfileRecord | null = null;
      const nextRecords = records.map((rec) => {
        if (rec.id !== profileId) return rec;
        updatedRec = {
          ...rec,
          name: cleanName,
          description: description !== undefined ? description.trim() : rec.description,
          updatedAt: now,
        };
        return updatedRec;
      });
      if (!updatedRec) {
        return { ok: false, error: 'Tournament profile not found' };
      }
      commitLocalProfileRecords(nextRecords, activeProfileId);
      return {
        ok: true,
        profile: summarizeTournamentProfile({
          id: (updatedRec as TournamentProfileRecord).id,
          name: (updatedRec as TournamentProfileRecord).name,
          description: (updatedRec as TournamentProfileRecord).description,
          snapshot: (updatedRec as TournamentProfileRecord).snapshot,
          createdAt: (updatedRec as TournamentProfileRecord).createdAt,
          updatedAt: (updatedRec as TournamentProfileRecord).updatedAt,
        }),
      };
    },
    [
      activeProfileId,
      applyProfilesPayload,
      commitLocalProfileRecords,
      loadLocalProfileRecords,
      socketUrl,
    ],
  );

  const duplicateTournamentProfile = useCallback(
    async (
      profileId: string,
      name?: string,
    ): Promise<{ ok: boolean; profile?: TournamentProfileSummary; error?: string }> => {
      setIsProfileActionBusy(true);
      try {
        const res = await fetch(
          `${socketUrl}/api/profiles/${encodeURIComponent(profileId)}/duplicate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(name ? { name: name.trim() } : {}),
          },
        );
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          profile?: TournamentProfileSummary;
          profiles?: TournamentProfileSummary[];
          activeProfileId?: string | null;
          error?: string;
        };
        if (res.ok && body.ok) {
          if (Array.isArray(body.profiles)) {
            applyProfilesPayload({
              activeProfileId: body.activeProfileId ?? activeProfileId,
              profiles: body.profiles,
            });
          }
          return { ok: true, profile: body.profile };
        }
        if (res.status >= 400 && res.status < 500) {
          return { ok: false, error: body.error || 'Failed to duplicate tournament profile' };
        }
      } catch {
        // Offline fallback below
      } finally {
        setIsProfileActionBusy(false);
      }

      const records = loadLocalProfileRecords();
      const source = records.find((r) => r.id === profileId);
      if (!source) {
        return { ok: false, error: 'Tournament profile not found' };
      }
      const now = new Date().toISOString();
      const copyName = (name?.trim() || `${source.name} (Copy)`).slice(0, 80);
      const copySnapshot = cloneSnapshotDeep(
        source.id === activeProfileId ? exportTournamentDbJson() : source.snapshot,
      );
      copySnapshot.exportedAt = now;
      const newRecord: TournamentProfileRecord = {
        ...summarizeTournamentProfile({
          id: createTournamentProfileId(copyName),
          name: copyName,
          description: source.description,
          snapshot: copySnapshot,
          createdAt: now,
          updatedAt: now,
        }),
        snapshot: copySnapshot,
        matchHistory: source.matchHistory
          ? sanitizeMatchHistoryDatabase(source.matchHistory)
          : createEmptyMatchHistoryDatabase(),
      };
      commitLocalProfileRecords([...records, newRecord], activeProfileId);
      return {
        ok: true,
        profile: summarizeTournamentProfile({
          id: newRecord.id,
          name: newRecord.name,
          description: newRecord.description,
          snapshot: newRecord.snapshot,
          createdAt: newRecord.createdAt,
          updatedAt: newRecord.updatedAt,
        }),
      };
    },
    [
      activeProfileId,
      applyProfilesPayload,
      commitLocalProfileRecords,
      exportTournamentDbJson,
      loadLocalProfileRecords,
      socketUrl,
    ],
  );

  const deleteTournamentProfile = useCallback(
    async (profileId: string): Promise<{ ok: boolean; error?: string }> => {
      setIsProfileActionBusy(true);
      try {
        const res = await fetch(`${socketUrl}/api/profiles/${encodeURIComponent(profileId)}`, {
          method: 'DELETE',
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          profiles?: TournamentProfileSummary[];
          activeProfileId?: string | null;
          error?: string;
        };
        if (res.ok && body.ok) {
          if (Array.isArray(body.profiles)) {
            applyProfilesPayload({
              activeProfileId: body.activeProfileId ?? activeProfileId,
              profiles: body.profiles,
            });
          }
          return { ok: true };
        }
        if (res.status >= 400 && res.status < 500) {
          return { ok: false, error: body.error || 'Failed to delete tournament profile' };
        }
      } catch {
        // Offline fallback below
      } finally {
        setIsProfileActionBusy(false);
      }

      const records = loadLocalProfileRecords();
      if (records.length <= 1) {
        return { ok: false, error: 'Cannot delete the only remaining tournament profile' };
      }
      if (profileId === activeProfileId) {
        return {
          ok: false,
          error: 'Switch to another tournament profile before deleting the active profile',
        };
      }
      const remaining = records.filter((r) => r.id !== profileId);
      if (remaining.length === records.length) {
        return { ok: false, error: 'Tournament profile not found' };
      }
      commitLocalProfileRecords(remaining, activeProfileId);
      return { ok: true };
    },
    [
      activeProfileId,
      applyProfilesPayload,
      commitLocalProfileRecords,
      loadLocalProfileRecords,
      socketUrl,
    ],
  );

  const exportTournamentProfileJson = useCallback(
    async (
      profileId: string,
    ): Promise<{
      ok: boolean;
      profileName?: string;
      snapshot?: StageXDatabaseSnapshot;
      bundledFileCount?: number;
      error?: string;
    }> => {
      try {
        const res = await fetch(
          `${socketUrl}/api/profiles/${encodeURIComponent(profileId)}/export`,
          { cache: 'no-store' },
        );
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          profileName?: string;
          snapshot?: StageXDatabaseSnapshot;
          bundledFileCount?: number;
          error?: string;
        };
        if (res.ok && body.ok && body.snapshot) {
          return {
            ok: true,
            profileName: body.profileName,
            snapshot: body.snapshot,
            bundledFileCount:
              typeof body.bundledFileCount === 'number'
                ? body.bundledFileCount
                : Object.keys(body.snapshot.bundledFiles ?? {}).length,
          };
        }
        if (res.status >= 400 && res.status < 500) {
          return { ok: false, error: body.error || 'Failed to export tournament profile' };
        }
      } catch {
        // Offline fallback below
      }

      if (profileId === activeProfileId) {
        const snap = exportTournamentDbJson();
        const bundled = await bundleSnapshotUploadedFilesInBrowser(snap, socketUrl);
        const summary = tournamentProfiles.find((p) => p.id === profileId);
        return {
          ok: true,
          profileName: summary?.name || snap.tournament.name,
          snapshot: bundled.snapshot,
          bundledFileCount: bundled.bundledFileCount,
        };
      }
      const records = loadLocalProfileRecords();
      const target = records.find((r) => r.id === profileId);
      if (!target) {
        return { ok: false, error: 'Tournament profile not found' };
      }
      const bundled = await bundleSnapshotUploadedFilesInBrowser(
        cloneSnapshotDeep(target.snapshot),
        socketUrl,
      );
      return {
        ok: true,
        profileName: target.name,
        snapshot: bundled.snapshot,
        bundledFileCount: bundled.bundledFileCount,
      };
    },
    [
      activeProfileId,
      exportTournamentDbJson,
      loadLocalProfileRecords,
      socketUrl,
      tournamentProfiles,
    ],
  );

  const importTournamentProfileJson = useCallback(
    async (
      rawJson: string,
      name?: string,
      activate = true,
    ): Promise<{
      ok: boolean;
      profile?: TournamentProfileSummary;
      counts?: ImportedDbCounts;
      restoredFilesCount?: number;
      error?: string;
    }> => {
      let rawObject: unknown = null;
      let parsed: StageXDatabaseSnapshot;
      try {
        rawObject = JSON.parse(rawJson);
        parsed = parseImportedTournamentDb(rawJson);
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Invalid StageX JSON file',
        };
      }
      const bundledFiles = extractBundledFilesFromRawImport(rawObject);
      const snapshotPayload =
        Object.keys(bundledFiles).length > 0 ? { ...parsed, bundledFiles } : parsed;

      setIsProfileActionBusy(true);
      try {
        const res = await fetch(`${socketUrl}/api/profiles/import`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            snapshot: snapshotPayload,
            name: name?.trim() || undefined,
            activate,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          profile?: TournamentProfileSummary;
          counts?: ImportedDbCounts;
          restoredFilesCount?: number;
          profiles?: TournamentProfileSummary[];
          activeProfileId?: string | null;
          state?: StageXDatabaseSnapshot;
          matchHistory?: MatchHistoryDatabase;
          error?: string;
        };
        if (res.ok && body.ok) {
          if (body.state) {
            lastLocalEditAtMsRef.current = Date.now();
            applySnapshot(body.state);
            persistSnapshotToLocalStorage(body.state);
            broadcastSync('FULL_SNAPSHOT', body.state);
          }
          if (body.matchHistory) {
            const sanitizedHistory = sanitizeMatchHistoryDatabase(body.matchHistory);
            setMatchHistory(sanitizedHistory);
            saveToStorage(STORAGE_KEYS.MATCH_HISTORY, sanitizedHistory);
            broadcastSync('MATCH_HISTORY', sanitizedHistory);
          }
          if (Array.isArray(body.profiles)) {
            applyProfilesPayload({
              activeProfileId: body.activeProfileId ?? activeProfileId,
              profiles: body.profiles,
            });
          }
          return {
            ok: true,
            profile: body.profile,
            counts: body.counts ?? countImportedDbSummary(parsed),
            restoredFilesCount:
              typeof body.restoredFilesCount === 'number' ? body.restoredFilesCount : 0,
          };
        }
        if (res.status >= 400 && res.status < 500) {
          return { ok: false, error: body.error || 'Failed to import tournament profile' };
        }
      } catch {
        // Offline fallback below
      } finally {
        setIsProfileActionBusy(false);
      }

      const now = new Date().toISOString();
      const profileName = (
        name?.trim() ||
        parsed.tournament.name?.trim() ||
        parsed.branding.tournamentTitle?.trim() ||
        'Imported Tournament'
      ).slice(0, 80);
      const records = loadLocalProfileRecords().map((rec) =>
        rec.id === activeProfileId
          ? {
              ...rec,
              snapshot: cloneSnapshotDeep(exportTournamentDbJson()),
              matchHistory: sanitizeMatchHistoryDatabase(matchHistory),
              updatedAt: now,
            }
          : rec,
      );
      const newRecord: TournamentProfileRecord = {
        ...summarizeTournamentProfile({
          id: createTournamentProfileId(profileName),
          name: profileName,
          description: parsed.tournament.season?.trim() || '',
          snapshot: parsed,
          createdAt: now,
          updatedAt: now,
        }),
        snapshot: parsed,
        matchHistory: createEmptyMatchHistoryDatabase(),
      };
      const nextActiveId = activate ? newRecord.id : activeProfileId ?? newRecord.id;
      if (activate) {
        applySnapshot(parsed);
        persistSnapshotToLocalStorage(parsed);
        broadcastSync('FULL_SNAPSHOT', parsed);
        const emptyHistory = createEmptyMatchHistoryDatabase();
        setMatchHistory(emptyHistory);
        saveToStorage(STORAGE_KEYS.MATCH_HISTORY, emptyHistory);
        broadcastSync('MATCH_HISTORY', emptyHistory);
      }
      commitLocalProfileRecords([...records, newRecord], nextActiveId);
      return {
        ok: true,
        profile: summarizeTournamentProfile({
          id: newRecord.id,
          name: newRecord.name,
          description: newRecord.description,
          snapshot: newRecord.snapshot,
          createdAt: newRecord.createdAt,
          updatedAt: newRecord.updatedAt,
        }),
        counts: countImportedDbSummary(parsed),
      };
    },
    [
      activeProfileId,
      applyProfilesPayload,
      applySnapshot,
      broadcastSync,
      commitLocalProfileRecords,
      exportTournamentDbJson,
      loadLocalProfileRecords,
      matchHistory,
      persistSnapshotToLocalStorage,
      socketUrl,
    ],
  );

  const forceSyncObs = useCallback(async (): Promise<{ ok: boolean; triggeredAtMs?: number }> => {
    const snapshot = exportTournamentDbJson();
    broadcastSync('FULL_SNAPSHOT', snapshot);
    lastLocalEditAtMsRef.current = Date.now();
    try {
      const res = await fetch(`${socketUrl}/api/force-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        triggeredAtMs?: number;
        clients?: BroadcastClientStats;
      };
      if (data?.clients) setClientStats(data.clients);
      if (liveRef.current && (!gsiLastPacketMsRef.current || Date.now() - gsiLastPacketMsRef.current > 10000)) {
        socketRef.current?.emit('stagex:live_sync', liveRef.current);
      }
      return { ok: Boolean(res.ok && data?.ok !== false), triggeredAtMs: data?.triggeredAtMs ?? Date.now() };
    } catch {
      socketRef.current?.emit('stagex:force_sync', snapshot);
      return { ok: false };
    }
  }, [exportTournamentDbJson, broadcastSync, socketUrl]);

  const resetAllToDefaults = useCallback(async () => {
    void clearAllMediaBlobs('broll');

    if (typeof window !== 'undefined') {
      Object.values(STORAGE_KEYS).forEach((key) => {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // ignore
        }
      });
    }

    lastLocalEditAtMsRef.current = Date.now();
    setTournament(DEFAULT_TOURNAMENT);
    setTeams(DEFAULT_TEAMS);
    setPlayers(DEFAULT_PLAYERS);
    setFixtures(DEFAULT_FIXTURES);
    setActiveFixtureId(null);
    setMatchConfig(DEFAULT_MATCH_CONFIG);
    setOverlayFlags(DEFAULT_OVERLAY_FLAGS);
    setBranding(DEFAULT_BRANDING);
    setBreakTimer(DEFAULT_BREAK_TIMER);
    setAutoDirector(DEFAULT_AUTO_DIRECTOR);
    setSceneSettings(DEFAULT_SCENE_SETTINGS);
    setFixturesScene(DEFAULT_FIXTURES_SCENE);
    setAudioConfig(DEFAULT_AUDIO_CONFIG);
    setActiveSceneState('IN_GAME_HUD');
    const resetLive = createInitialLiveTelemetry(DEFAULT_MATCH_CONFIG.currentMapName);
    setLive(resetLive);
    setLiveLedger(createLedgerSeedFromLive(resetLive));
    setRoundDamageTracker(createInitialRoundDamageTracker());
    setLatestGsiPlayerStats({});
    setGsiDebugLogs([]);
    setTimeoutState(createInitialTacticalTimeoutState());
    setMatchHistory(createEmptyMatchHistoryDatabase());

    try {
      await fetch(`${socketUrl}/api/reset`, { method: 'POST' });
    } catch {
      // ignore offline error
    }
  }, [socketUrl]);

  const exportMatchHistoryJson = useCallback((): MatchHistoryDatabase => {
    return sanitizeMatchHistoryDatabase(matchHistory);
  }, [matchHistory]);

  const importMatchHistoryJson = useCallback(
    async (rawJson: string): Promise<{ ok: boolean; mapsCount: number; seriesCount: number }> => {
      const parsed = JSON.parse(rawJson) as unknown;
      const sanitized = sanitizeMatchHistoryDatabase(parsed);
      setMatchHistory(sanitized);
      broadcastSync('MATCH_HISTORY', sanitized);
      try {
        const res = await fetch(`${socketUrl}/api/match-history/import`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sanitized),
        });
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as { matchHistory?: MatchHistoryDatabase };
          if (data?.matchHistory) {
            const serverSanitized = sanitizeMatchHistoryDatabase(data.matchHistory);
            setMatchHistory(serverSanitized);
            broadcastSync('MATCH_HISTORY', serverSanitized);
            return {
              ok: true,
              mapsCount: Object.keys(serverSanitized.maps).length,
              seriesCount: Object.keys(serverSanitized.series).length,
            };
          }
        }
      } catch {
        // Offline localStorage fallback preserved
      }
      return {
        ok: true,
        mapsCount: Object.keys(sanitized.maps).length,
        seriesCount: Object.keys(sanitized.series).length,
      };
    },
    [broadcastSync, socketUrl],
  );

  const resetMatchHistory = useCallback(async () => {
    const empty = createEmptyMatchHistoryDatabase();
    setMatchHistory(empty);
    broadcastSync('MATCH_HISTORY', empty);
    try {
      await fetch(`${socketUrl}/api/match-history/reset`, { method: 'POST' });
    } catch {
      // Offline fallback preserved
    }
  }, [broadcastSync, socketUrl]);

  const setHudMode = useCallback(
    async (nextHudMode: HudMode) => {
      const sanitizedMode = sanitizeHudMode(nextHudMode);
      setHudModeState(sanitizedMode);
      broadcastSync('HUD_MODE', {
        hudMode: sanitizedMode,
      });
      socketRef.current?.emit('stagex:set_hud_mode', {
        hudMode: sanitizedMode,
      });
      try {
        await fetch(`${socketUrl}/api/hud-mode`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hudMode: sanitizedMode,
          }),
        });
      } catch {
        // Local optimistic & Socket.IO state preserved
      }
    },
    [broadcastSync, socketUrl],
  );

  const refreshKillfeedStatus = useCallback(async (): Promise<KillfeedServiceStatus | null> => {
    try {
      const res = await fetch(`${socketUrl}/api/killfeed/status`, { cache: 'no-store' });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        events?: KillfeedEvent[];
        status?: KillfeedServiceStatus;
      };
      if (Array.isArray(data?.events)) {
        setKillfeedEvents(data.events);
      }
      if (data?.status) {
        setKillfeedStatus(data.status);
        return data.status;
      }
      return null;
    } catch {
      return null;
    }
  }, [socketUrl]);

  const updateKillfeedConfig = useCallback(
    async (
      patch: Partial<KillfeedIngestConfig>,
    ): Promise<{ ok: boolean; error?: string; status?: KillfeedServiceStatus }> => {
      try {
        const res = await fetch(`${socketUrl}/api/killfeed/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          events?: KillfeedEvent[];
          status?: KillfeedServiceStatus;
        };
        if (!res.ok || !data?.ok) {
          return {
            ok: false,
            error: data?.error || `Failed to update killfeed config (HTTP ${res.status})`,
          };
        }
        if (Array.isArray(data.events)) {
          setKillfeedEvents(data.events);
        }
        if (data.status) {
          setKillfeedStatus(data.status);
        }
        return { ok: true, status: data.status };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Network error updating killfeed config',
        };
      }
    },
    [socketUrl],
  );

  const triggerTestKillfeed = useCallback(
    async (
      preset: 'AWP_TRICKSHOT' | 'RIFLE_HEADSHOT' | 'FLASH_ASSIST' | 'KNIFE' | 'C4_SUICIDE' = 'AWP_TRICKSHOT',
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch(`${socketUrl}/api/killfeed/test`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preset }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          events?: KillfeedEvent[];
          status?: KillfeedServiceStatus;
        };
        if (!res.ok || !data?.ok) {
          return {
            ok: false,
            error: data?.error || `Failed to trigger test kill (HTTP ${res.status})`,
          };
        }
        if (Array.isArray(data.events)) {
          setKillfeedEvents(data.events);
        }
        if (data.status) {
          setKillfeedStatus(data.status);
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Network error triggering test kill',
        };
      }
    },
    [socketUrl],
  );

  const clearKillfeed = useCallback(async () => {
    setKillfeedEvents([]);
    try {
      const res = await fetch(`${socketUrl}/api/killfeed/clear`, { method: 'POST' });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          events?: KillfeedEvent[];
          status?: KillfeedServiceStatus;
        };
        if (Array.isArray(data.events)) {
          setKillfeedEvents(data.events);
        }
        if (data.status) {
          setKillfeedStatus(data.status);
        }
      }
    } catch {
      // ignore network error
    }
  }, [socketUrl]);

  const normalizedHud = useMemo(
    () =>
      buildNormalizedHudState(
        live,
        teams,
        effectivePlayers,
        matchConfig,
        roundDamageTracker,
        latestGsiPlayerStats,
      ),
    [live, teams, effectivePlayers, matchConfig, roundDamageTracker, latestGsiPlayerStats],
  );

  const setPreferredCsVersion = useCallback(
    async (next: ScreenshotGameVersion | null) => {
      setPreferredCsVersionState(next);
      const nextTarget: HlaeTargetGameSetting = next ?? 'AUTO';
      setHlaeTargetGame(nextTarget);
      setBridgeTargetGame(nextTarget);
      if (next === 'CS2' || next === 'CSGO_LEGACY') {
        const nextHalftime = next === 'CSGO_LEGACY' ? 'CSGO_MR15' : 'CS2_MR12';
        updateAudioConfig({ halftimeFormat: nextHalftime });
      }
      if (typeof window !== 'undefined') {
        try {
          if (next) {
            window.localStorage.setItem('stagex:csVersion', next);
          } else {
            window.localStorage.removeItem('stagex:csVersion');
          }
          window.sessionStorage.setItem('stagex:sessionCsVersionPicked', '1');
        } catch {
          // ignore storage errors
        }
      }
      await Promise.allSettled([
        saveHlaeConfig({ targetGame: nextTarget }),
        updateCommandBridgeConfig({ targetGame: nextTarget }),
      ]);
    },
    [updateAudioConfig],
  );

  const showCs2Ui = preferredCsVersion !== 'CSGO_LEGACY';
  const showCsgoUi = preferredCsVersion !== 'CS2';

  useEffect(() => {
    const resolvedGame =
      live.gameSource === 'CSGO_LEGACY' || live.gameSource === 'CS2'
        ? live.gameSource
        : preferredCsVersion === 'CSGO_LEGACY' || preferredCsVersion === 'CS2'
        ? preferredCsVersion
        : null;
    if (!resolvedGame) return;
    const expectedFormat =
      resolvedGame === 'CSGO_LEGACY' ? 'CSGO_MR15' : 'CS2_MR12';
    if (audioConfig.halftimeFormat !== expectedFormat) {
      updateAudioConfig({ halftimeFormat: expectedFormat });
    }
  }, [live.gameSource, preferredCsVersion, audioConfig.halftimeFormat, updateAudioConfig]);

  const screenshotGameVersion = useMemo(
    () =>
      resolveMapScreenshotGameVersion({
        hlaeTargetGame: preferredCsVersion ?? hlaeTargetGame,
        bridgeTargetGame: preferredCsVersion ?? bridgeTargetGame,
        liveGameSource: live.gameSource,
        halftimeFormat: audioConfig.halftimeFormat,
      }),
    [preferredCsVersion, hlaeTargetGame, bridgeTargetGame, live.gameSource, audioConfig.halftimeFormat],
  );

  const value: StageXContextValue = {
    socketStatus,
    socketUrl,
    gsiLastPacketMs,
    gsiDebugLogs,
    activeScene,
    hudMode,
    tournament,
    teams,
    players: effectivePlayers,
    fixtures,
    activeFixtureId,
    matchConfig,
    overlayFlags,
    branding,
    breakTimer,
    autoDirector,
    sceneSettings,
    fixturesScene,
    audioConfig,
    live,
    hydratedTeamA: normalizedHud.teamA,
    hydratedTeamB: normalizedHud.teamB,
    focusedPlayer: normalizedHud.focusedPlayer,
    normalizedHud,
    setSocketUrl,
    setActiveScene,
    updateTournament,
    applyTournamentBlueprint,
    addTournamentGroup,
    updateTournamentGroup,
    deleteTournamentGroup,
    toggleTeamInGroup,
    upsertTeam,
    deleteTeam,
    clearAllTeams,
    upsertPlayer,
    upsertPlayersBatch,
    importCsvRoster,
    deletePlayer,
    clearAllPlayers,
    upsertFixture,
    deleteFixture,
    activateFixtureForHud,
    updateMatchConfig,
    setMatchForfeit,
    setVetoStepDefaultWin,
    setTeamWinStreak,
    resetWinStreaks,
    resetMapScores,
    swapSides,
    updateVetoStep,
    addVetoStep,
    removeVetoStep,
    reorderVetoStep,
    resetVetoSteps,
    replayVetoAnimation,
    updateOverlayFlags,
    updateBranding,
    setBrollLocalFile,
    setBrollVideoUrl,
    addBrollFiles,
    addBrollUrl,
    removeBrollItem,
    selectBrollIndex,
    selectBrollClip,
    nextBrollVideo,
    prevBrollVideo,
    advanceBrollClip,
    setBrollLoopMode,
    toggleBrollShuffle,
    moveBrollItem,
    clearBrollPlaylist,
    updateAutoDirector,
    updateSceneSettings,
    updateFixturesScene,
    updateAudioConfig,
    addMusicCategory,
    updateMusicCategory,
    deleteMusicCategory,
    toggleSceneForMusicCategory,
    addMusicFiles,
    addMusicUrl,
    updateMusicTrack,
    removeMusicTrack,
    selectMusicCategory,
    playMusicTrack,
    toggleMusicPlayPause,
    playNextMusicTrack,
    notifyAudioTrackEnded,
    triggerFadeOut2s,
    triggerManualMapWin,
    setStingerLocalFile,
    setStingerVideoUrl,
    triggerStingerNow,
    triggerFaceOffStinger,
    triggerSceneWithStinger,
    stopStingerAudio,
    startBreakTimer,
    pauseBreakTimer,
    resetBreakTimer,
    updateBreakTimer,
    setFocusedPlayer,
    updateLiveTelemetry,
    subscribeLiveTelemetry,
    clearGsiDebugLogs,
    liveLedger,
    latestGsiPlayerStats,
    autoSyncLiveStatsToDb,
    setAutoSyncLiveStatsToDb,
    commitLiveStatsToDb,
    resetLiveLedger,
    resetPlayerGsiStats,
    saveAllSettingsNow,
    exportTournamentDbJson,
    exportFullTournamentBundleJson,
    importTournamentDbJson,
    resetAllToDefaults,
    isMediaUploading,
    mediaUploadError,
    isServerHydrated,
    isObsMode,
    clientStats,
    forceRefreshNonce,
    forceSyncObs,
    timeoutState,
    lastAudioCommand,
    lastStingerCommand,
    triggerTacticalTimeout,
    stopTacticalTimeout,
    setTimeoutCarouselSlide,
    setRemainingTimeoutsCount,
    matchHistory,
    exportMatchHistoryJson,
    importMatchHistoryJson,
    resetMatchHistory,
    webVetoSession,
    webVetoRoom,
    webVetoPresence,
    webVetoTransportMode,
    publishMatchToWebVeto,
    resetPublishedWebVeto,
    triggerWebVetoCoinToss,
    tournamentProfiles,
    activeProfileId,
    isProfileActionBusy,
    refreshTournamentProfiles,
    createTournamentProfile,
    switchTournamentProfile,
    renameTournamentProfile,
    duplicateTournamentProfile,
    deleteTournamentProfile,
    exportTournamentProfileJson,
    importTournamentProfileJson,
    directorTimeline,
    demoAnalysisProgress,
    setDirectorTimeline,
    setDemoAnalysisProgress,
    obsReplayStatus,
    setObsReplayStatus,
    setHudMode,
    killfeedEvents,
    killfeedClockOffsetMs,
    killfeedStatus,
    refreshKillfeedStatus,
    updateKillfeedConfig,
    triggerTestKillfeed,
    clearKillfeed,
    screenshotGameVersion,
    preferredCsVersion,
    showCs2Ui,
    showCsgoUi,
    setPreferredCsVersion,
    sharedPreferences,
    updateSharedPreferences,
  };

  return <StageXContext.Provider value={value}>{children}</StageXContext.Provider>;
}

export function useOptionalStageX(): StageXContextValue | null {
  return useContext(StageXContext);
}

export function useStageX(): StageXContextValue {
  const ctx = useContext(StageXContext);
  if (!ctx) {
    throw new Error('useStageX must be used inside StageXProvider');
  }
  return ctx;
}
