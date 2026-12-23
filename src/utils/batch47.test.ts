import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudioDirectorConfig, MusicTrack } from '../types/stagex';
import {
  BUILT_IN_TIMEOUT_TRACKS,
  DEFAULT_AUDIO_CONFIG,
  MUSIC_CATEGORIES,
  ensureBuiltInTimeoutTracks,
} from './defaultData';
import {
  createInitialPhaseAudioTracker,
  evaluatePhaseAudioTransition,
} from './phaseAudioAutomation';
import { isTwoZoneEslScene, resolveVerticalRailTransitionKind } from './stagexLogic';

function makeTrack(
  id: string,
  category: MusicTrack['category'],
  trackName: string,
): MusicTrack {
  return {
    id,
    category,
    title: `${id}.mp3`,
    url: `/audio/${id}.mp3`,
    trackName,
    trackAuthor: 'StageX Broadcast',
  };
}

test('Batch #47: Tactical Timeout category & built-in timeout01..03.mp3 pool are pre-registered and safely hydrated', () => {
  const timeoutCat = MUSIC_CATEGORIES.find((c) => c.id === 'TACTICAL_TIMEOUT');
  assert.ok(timeoutCat, 'TACTICAL_TIMEOUT category must exist in MUSIC_CATEGORIES');
  assert.equal(timeoutCat.label, 'Tactical Timeout');

  assert.equal(BUILT_IN_TIMEOUT_TRACKS.length, 3);
  assert.deepEqual(
    BUILT_IN_TIMEOUT_TRACKS.map((t) => t.url),
    ['/timeout01.mp3', '/timeout02.mp3', '/timeout03.mp3'],
  );

  const defaultTimeout = DEFAULT_AUDIO_CONFIG.tracks.filter((t) => t.category === 'TACTICAL_TIMEOUT');
  assert.equal(defaultTimeout.length, 3);

  const legacyConfig: AudioDirectorConfig = {
    ...DEFAULT_AUDIO_CONFIG,
    startRoundPoolInitialized: undefined,
    tracks: [makeTrack('other-1', 'STREAM_WAIT', 'Stream Wait')],
  };
  const hydrated = ensureBuiltInTimeoutTracks(legacyConfig);
  assert.equal(hydrated.startRoundPoolInitialized, true);
  assert.equal(hydrated.tracks.filter((t) => t.category === 'TACTICAL_TIMEOUT').length, 3);
});

test('Batch #47: Tactical Timeout plays through timeout and freezetime until round goes live, then 0.5s fade out', () => {
  const baseConfig: AudioDirectorConfig = {
    ...DEFAULT_AUDIO_CONFIG,
    shuffle: false,
    tracks: [
      ...BUILT_IN_TIMEOUT_TRACKS,
    ],
  };

  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'IN_GAME_HUD',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'live',
    roundPhase: 'freezetime',
  });

  // Step 1: Timeout called -> plays timeout track
  const step1 = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'T',
      timeoutRemainingSec: 30,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    baseConfig,
    1000,
    () => 0.0,
  );
  tracker = step1.nextTracker;
  assert.equal(step1.action?.type, 'PLAY_TRACK');
  assert.equal(step1.action?.category, 'TACTICAL_TIMEOUT');
  assert.equal(tracker.timeoutMusicActive, true);

  const timeoutPlayingCfg: AudioDirectorConfig = {
    ...baseConfig,
    activeCategory: 'TACTICAL_TIMEOUT',
    currentTrackId: 'builtin-timeout-01',
    isPlaying: true,
  };

  // Step 2: During timeout and subsequent freezetime, timeout music continues playing (no action)
  const freezeTick = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      freezetimeRemainingSec: 5.0,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    timeoutPlayingCfg,
    15000,
  );
  tracker = freezeTick.nextTracker;
  assert.equal(freezeTick.action, null);
  assert.equal(tracker.timeoutMusicActive, true);

  // Step 3: When round goes live -> 0.5s fade out of timeout music
  const liveTick = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      freezetimeRemainingSec: null,
      mapPhase: 'live',
      roundPhase: 'live',
    },
    timeoutPlayingCfg,
    30000,
  );
  tracker = liveTick.nextTracker;
  assert.equal(liveTick.action?.type, 'FADE_OUT_STOP');
  assert.equal(liveTick.action?.fadeDurationMs, 500);
  assert.equal(tracker.timeoutMusicActive, false);
});

test('Batch #47: ANNOUNCEMENT, CHAMPIONS, and TOURNAMENT_MVP use ESL Rio 2023 two-zone vertical railings & seamless rail-to-rail cuts', () => {
  assert.equal(isTwoZoneEslScene('ANNOUNCEMENT'), true);
  assert.equal(isTwoZoneEslScene('CHAMPIONS'), true);
  assert.equal(isTwoZoneEslScene('TOURNAMENT_MVP'), true);

  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'ANNOUNCEMENT',
      outgoingScene: 'FINAL_MAP_SCORE',
    }),
    'RAIL_TO_RAIL',
  );
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'CHAMPIONS',
      outgoingScene: 'IN_GAME_HUD',
    }),
    'FIRST_ENTRY',
  );
  assert.equal(
    resolveVerticalRailTransitionKind({
      embedded: false,
      incomingScene: 'TOURNAMENT_MVP',
      outgoingScene: 'CHAMPIONS',
    }),
    'RAIL_TO_RAIL',
  );
});
