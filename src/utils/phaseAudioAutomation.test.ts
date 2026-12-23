import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_MUSIC_CATEGORY_DEFINITIONS,
  normalizeMusicCategories,
} from './defaultData';
import type { AudioDirectorConfig, MusicTrack } from '../types/stagex';
import {
  AUTO_CROSSFADE_OUT_DURATION_MS,
  AUTO_FADE_IN_DURATION_MS,
  AUTO_PREMATCH_EXIT_FADEOUT_MS,
  AUTO_TIMEOUT_FADEOUT_DURATION_MS,
  AUTO_TIMEOUT_TO_STARTROUND_FADEOUT_MS,
  AUTO_WINNER_SCENE_DELAY_MS,
  FREEZETIME_START_ROUND_TRIGGER_SEC,
  computeEaseOutFadeInVolume,
  createInitialPhaseAudioTracker,
  evaluatePhaseAudioTransition,
  hasReachedMapWinThreshold,
  resolveSceneMusicCategory,
  selectTrackForPhaseAutoPlay,
} from './phaseAudioAutomation';

function makeTrack(
  id: string,
  category: MusicTrack['category'],
  trackName: string,
  trackAuthor = 'STAGE SOUND',
): MusicTrack {
  return {
    id,
    category,
    title: trackName,
    url: `/uploads/${id}.mp3`,
    trackName,
    trackAuthor,
  };
}

function makeAudioConfig(overrides: Partial<AudioDirectorConfig> = {}): AudioDirectorConfig {
  return {
    ...DEFAULT_AUDIO_CONFIG,
    tracks: [
      makeTrack('sw-1', 'STREAM_WAIT', 'Arena Waiting', 'StageX Band'),
      makeTrack('sw-2', 'STREAM_WAIT', 'Intermission Pulse', 'StageX Band'),
      makeTrack('pm-1', 'PRE_MATCH_VETO', 'Draft Tension', 'Veto Audio'),
      makeTrack('ms-1', 'MATCH_START', 'Live Ignition', 'Broadcast FX'),
      makeTrack('to-1', 'TACTICAL_TIMEOUT', 'Tactical Pause 1', 'Clutch Beats'),
      makeTrack('to-2', 'TACTICAL_TIMEOUT', 'Tactical Pause 2', 'Clutch Beats'),
      makeTrack('to-3', 'TACTICAL_TIMEOUT', 'Tactical Pause 3', 'Clutch Beats'),
      makeTrack('wn-1', 'WINNER_CELEBRATION', 'Champions Rise', 'Trophy Brass'),
      makeTrack('rc-1', 'POST_MATCH_RECAP', 'Aftermath Recap', 'Analyst Desk'),
    ],
    ...overrides,
  };
}

test('tactical timeout entry triggers Timeout category track once and never re-triggers on repeated GSI ticks', () => {
  const audioConfig = makeAudioConfig({ shuffle: false });
  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'IN_GAME_HUD',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'live',
    roundPhase: 'freezetime',
  });

  // 1. Timeout starts (CT tactical timeout) -> randomly picks a Timeout track (deterministic via randomFn)
  const enter = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'CT',
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    audioConfig,
    1000,
    () => 0.0,
  );
  tracker = enter.nextTracker;
  assert.equal(enter.action?.type, 'PLAY_TRACK');
  assert.equal(enter.action?.category, 'TACTICAL_TIMEOUT');
  assert.equal(enter.action?.track.id, 'to-1');
  assert.equal(enter.action?.trackName, 'Tactical Pause 1');
  assert.equal(enter.action?.trackAuthor, 'Clutch Beats');
  assert.equal(enter.action?.reason, 'TIMEOUT_START');

  const playingConfig = makeAudioConfig({
    activeCategory: 'TACTICAL_TIMEOUT',
    currentTrackId: 'to-1',
    isPlaying: true,
    categoryTrackCursor: { TACTICAL_TIMEOUT: 'to-1' },
  });

  // 2. Repeated GSI ticks during the exact same active timeout must NOT re-trigger
  for (let tick = 1; tick <= 5; tick += 1) {
    const repeated = evaluatePhaseAudioTransition(
      tracker,
      {
        activeScene: 'IN_GAME_HUD',
        isTimeoutActive: true,
        timeoutCallingSide: 'CT',
        mapPhase: 'live',
        roundPhase: 'freezetime',
      },
      playingConfig,
      1000 + tick * 250,
    );
    tracker = repeated.nextTracker;
    assert.equal(repeated.action, null);
  }

  // 3. Timeout ends directly into live play -> smooth 1.5s fade-out stop
  const exit = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'live',
      roundPhase: 'live',
    },
    playingConfig,
    35000,
  );
  tracker = exit.nextTracker;
  assert.equal(exit.action?.type, 'FADE_OUT_STOP');
  assert.equal(exit.action?.fadeDurationMs, AUTO_TIMEOUT_FADEOUT_DURATION_MS);
  assert.equal(exit.action?.reason, 'TIMEOUT_END');

  // 4. Subsequent Timeout #2 avoids repeating to-1
  const enterSecond = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'T',
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    { ...playingConfig, isPlaying: false },
    90000,
    () => 0.0,
  );
  assert.equal(enterSecond.action?.type, 'PLAY_TRACK');
  assert.equal(enterSecond.action?.track.id, 'to-2');
});

test('master Auto-Play Phase Tracks toggle OFF suppresses all automatic scene and timeout triggers', () => {
  const audioConfig = makeAudioConfig({ autoPlayPhaseTracks: false });
  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'IN_GAME_HUD',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'warmup',
    roundPhase: 'freezetime',
  });

  const timeoutRes = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'CT',
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    audioConfig,
    2000,
  );
  tracker = timeoutRes.nextTracker;
  assert.equal(timeoutRes.action, null);

  const sceneRes = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'STARTING_SOON',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    audioConfig,
    3000,
  );
  assert.equal(sceneRes.action, null);
});

test('all broadcast scene transitions trigger their mapped categories once on entry', () => {
  const audioConfig = makeAudioConfig({ shuffle: false });
  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'TOURNAMENT_INFO',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'warmup',
    roundPhase: 'freezetime',
  });

  // Stream Wait / Break (STARTING_SOON)
  const s1 = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'STARTING_SOON',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    },
    audioConfig,
    1000,
  );
  tracker = s1.nextTracker;
  assert.equal(s1.action?.type, 'PLAY_TRACK');
  assert.equal(s1.action?.category, 'STREAM_WAIT');
  assert.equal(s1.action?.track.id, 'sw-1');

  // Pre-Match (MAP_VETO)
  const s2 = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'MAP_VETO',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    },
    audioConfig,
    2000,
  );
  tracker = s2.nextTracker;
  assert.equal(s2.action?.type, 'PLAY_TRACK');
  assert.equal(s2.action?.category, 'PRE_MATCH_VETO');
  assert.equal(s2.action?.track.id, 'pm-1');

  // Staying inside Pre-Match group (MAP_VETO -> MATCHUP_VS) while already playing PRE_MATCH_VETO does not restart
  const s2b = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'MATCHUP_VS',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    },
    { ...audioConfig, activeCategory: 'PRE_MATCH_VETO', currentTrackId: 'pm-1', isPlaying: true },
    2500,
  );
  tracker = s2b.nextTracker;
  assert.equal(s2b.action, null);

  // Match Start when switching into IN_GAME_HUD
  const s3 = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    },
    audioConfig,
    3000,
  );
  tracker = s3.nextTracker;
  assert.equal(s3.action?.type, 'PLAY_TRACK');
  assert.equal(s3.action?.category, 'MATCH_START');
  assert.equal(s3.action?.track.id, 'ms-1');

  // Final Map Score (FINAL_MAP_SCORE)
  const s4 = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'FINAL_MAP_SCORE',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'gameover',
      roundPhase: 'over',
    },
    audioConfig,
    4000,
  );
  tracker = s4.nextTracker;
  assert.equal(s4.action?.type, 'PLAY_TRACK');
  assert.equal(s4.action?.category, 'WINNER_CELEBRATION');
  assert.equal(s4.action?.track.id, 'wn-1');

  // Post-Match Recap (THANKS_FOR_WATCHING)
  const s5 = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'THANKS_FOR_WATCHING',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'gameover',
      roundPhase: 'over',
    },
    audioConfig,
    5000,
  );
  assert.equal(s5.action?.type, 'PLAY_TRACK');
  assert.equal(s5.action?.category, 'POST_MATCH_RECAP');
  assert.equal(s5.action?.track.id, 'rc-1');
});

test('GSI warmup -> live triggers Match Start once and never restarts on subsequent live ticks', () => {
  const audioConfig = makeAudioConfig();
  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'IN_GAME_HUD',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'warmup',
    roundPhase: 'freezetime',
  });

  const liveEdge = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    audioConfig,
    1000,
  );
  tracker = liveEdge.nextTracker;
  assert.equal(liveEdge.action?.type, 'PLAY_TRACK');
  assert.equal(liveEdge.action?.category, 'MATCH_START');
  assert.equal(liveEdge.action?.reason, 'GSI_MATCH_LIVE');

  const repeatedLive = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'live',
      roundPhase: 'live',
    },
    { ...audioConfig, activeCategory: 'MATCH_START', currentTrackId: 'ms-1', isPlaying: true },
    2000,
  );
  assert.equal(repeatedLive.action, null);
});

test('selectTrackForPhaseAutoPlay supports Sequential wrap-around and Shuffle non-repeating selection', () => {
  const tracks = [
    makeTrack('to-1', 'TACTICAL_TIMEOUT', 'T1'),
    makeTrack('to-2', 'TACTICAL_TIMEOUT', 'T2'),
    makeTrack('to-3', 'TACTICAL_TIMEOUT', 'T3'),
  ];

  // Sequential
  assert.equal(
    selectTrackForPhaseAutoPlay({ tracks, category: 'TACTICAL_TIMEOUT', shuffle: false, lastTrackIdInCategory: null })?.id,
    'to-1',
  );
  assert.equal(
    selectTrackForPhaseAutoPlay({ tracks, category: 'TACTICAL_TIMEOUT', shuffle: false, lastTrackIdInCategory: 'to-1' })?.id,
    'to-2',
  );
  assert.equal(
    selectTrackForPhaseAutoPlay({ tracks, category: 'TACTICAL_TIMEOUT', shuffle: false, lastTrackIdInCategory: 'to-3' })?.id,
    'to-1',
  );

  // Shuffle never repeats lastTrackIdInCategory when multiple tracks exist
  const shuffled = selectTrackForPhaseAutoPlay({
    tracks,
    category: 'TACTICAL_TIMEOUT',
    shuffle: true,
    lastTrackIdInCategory: 'to-1',
    randomFn: () => 0.0,
  });
  assert.notEqual(shuffled?.id, 'to-1');
  assert.equal(shuffled?.id, 'to-2');
});

test('universal 1.2s ease-out fade-in curve and crossfade timing constants match broadcast specs', () => {
  assert.equal(AUTO_FADE_IN_DURATION_MS, 1200);
  assert.ok(AUTO_CROSSFADE_OUT_DURATION_MS >= 1500 && AUTO_CROSSFADE_OUT_DURATION_MS <= 2000);
  assert.equal(AUTO_TIMEOUT_FADEOUT_DURATION_MS, 500);
  assert.equal(AUTO_TIMEOUT_TO_STARTROUND_FADEOUT_MS, 1500);
  assert.equal(FREEZETIME_START_ROUND_TRIGGER_SEC, 10.0);
  assert.equal(AUTO_WINNER_SCENE_DELAY_MS, 1500);

  assert.equal(computeEaseOutFadeInVolume(0, 0.8), 0);
  assert.ok(Math.abs(computeEaseOutFadeInVolume(0.5, 0.8) - 0.7) < 0.0001);
  assert.equal(computeEaseOutFadeInVolume(1, 0.8), 0.8);
});

test('tactical timeout plays timeout01 -> timeout02 -> timeout03 from timeout start through end of next round freezetime, then 500ms smooth fade out', () => {
  const audioConfig = makeAudioConfig({ shuffle: false });
  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'IN_GAME_HUD',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'live',
    roundPhase: 'freezetime',
  });

  // Timeout #1 starts -> plays first timeout track (to-1)
  const start = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'CT',
      timeoutRemainingSec: 30,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    audioConfig,
    1000,
    () => 0.0,
  );
  tracker = start.nextTracker;
  assert.equal(start.action?.type, 'PLAY_TRACK');
  assert.equal(start.action?.category, 'TACTICAL_TIMEOUT');
  assert.equal(start.action?.track.id, 'to-1');
  assert.equal(tracker.timeoutMusicActive, true);

  const playingTimeoutConfig = makeAudioConfig({
    shuffle: false,
    activeCategory: 'TACTICAL_TIMEOUT',
    currentTrackId: 'to-1',
    isPlaying: true,
    categoryTrackCursor: { TACTICAL_TIMEOUT: 'to-1' },
  });

  // Late in timeout (3.5s remaining) -> keep playing continuously
  const lateTimeout = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'CT',
      timeoutRemainingSec: 3.5,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    playingTimeoutConfig,
    26500,
  );
  tracker = lateTimeout.nextTracker;
  assert.equal(lateTimeout.action, null);
  assert.equal(tracker.timeoutMusicActive, true);

  // Timeout exits into next round freezetime -> keep timeout track playing through freezetime
  const freezetimeStart = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      freezetimeRemainingSec: 14.5,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    playingTimeoutConfig,
    30000,
  );
  tracker = freezetimeStart.nextTracker;
  assert.equal(freezetimeStart.action, null);
  assert.equal(tracker.timeoutMusicActive, true);

  // Still in freezetime (5s left) -> still playing continuously
  const at5s = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      freezetimeRemainingSec: 5.0,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    playingTimeoutConfig,
    39500,
  );
  tracker = at5s.nextTracker;
  assert.equal(at5s.action, null);
  assert.equal(tracker.timeoutMusicActive, true);

  // Freezetime ends (round goes live) -> exact 500ms smooth fade out
  const onLive = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      freezetimeRemainingSec: null,
      mapPhase: 'live',
      roundPhase: 'live',
    },
    playingTimeoutConfig,
    44500,
  );
  tracker = onLive.nextTracker;
  assert.equal(onLive.action?.type, 'FADE_OUT_STOP');
  assert.equal(onLive.action?.fadeDurationMs, 500);
  assert.equal(onLive.action?.reason, 'TIMEOUT_END');
  assert.equal(tracker.timeoutMusicActive, false);

  // Ordinary non-timeout freezetime must NOT play timeout music
  const ordinaryFreezetime = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      freezetimeRemainingSec: 15.0,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    { ...playingTimeoutConfig, isPlaying: false },
    60000,
  );
  tracker = ordinaryFreezetime.nextTracker;
  assert.equal(ordinaryFreezetime.action, null);

  // Timeout #2 starts -> cycles cleanly to second timeout track (to-2)
  const secondTimeout = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'T',
      timeoutRemainingSec: 30,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    { ...playingTimeoutConfig, isPlaying: false },
    70000,
  );
  tracker = secondTimeout.nextTracker;
  assert.equal(secondTimeout.action?.type, 'PLAY_TRACK');
  assert.equal(secondTimeout.action?.category, 'TACTICAL_TIMEOUT');
  assert.equal(secondTimeout.action?.track.id, 'to-2');

  // Timeout #2 ends directly into live -> 500ms smooth fade out
  const midRoundResume = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      freezetimeRemainingSec: null,
      mapPhase: 'live',
      roundPhase: 'live',
    },
    { ...playingTimeoutConfig, currentTrackId: 'to-2', isPlaying: true },
    100000,
  );
  tracker = midRoundResume.nextTracker;
  assert.equal(midRoundResume.action?.type, 'FADE_OUT_STOP');
  assert.equal(midRoundResume.action?.fadeDurationMs, 500);
  assert.equal(tracker.timeoutMusicActive, false);
});

test('hasReachedMapWinThreshold handles CS2 MR12 and CS:GO MR15 regulation and MR3 overtimes accurately', () => {
  // MR12 regulation & overtime
  assert.equal(hasReachedMapWinThreshold(12, 11, 'CS2_MR12'), false);
  assert.equal(hasReachedMapWinThreshold(12, 12, 'CS2_MR12'), false);
  assert.equal(hasReachedMapWinThreshold(13, 11, 'CS2_MR12'), true);
  assert.equal(hasReachedMapWinThreshold(15, 14, 'CS2_MR12'), false);
  assert.equal(hasReachedMapWinThreshold(15, 15, 'CS2_MR12'), false);
  assert.equal(hasReachedMapWinThreshold(16, 14, 'CS2_MR12'), true);
  assert.equal(hasReachedMapWinThreshold(18, 17, 'CS2_MR12'), false);
  assert.equal(hasReachedMapWinThreshold(19, 17, 'CS2_MR12'), true);

  // MR15 regulation & overtime
  assert.equal(hasReachedMapWinThreshold(15, 14, 'CSGO_MR15'), false);
  assert.equal(hasReachedMapWinThreshold(16, 14, 'CSGO_MR15'), true);
  assert.equal(hasReachedMapWinThreshold(18, 16, 'CSGO_MR15'), false);
  assert.equal(hasReachedMapWinThreshold(19, 17, 'CSGO_MR15'), true);
});

test('map winner threshold immediately fades in Winner music on IN_GAME_HUD and does not restart when Winner Scene switches 1.5s later', () => {
  const audioConfig = makeAudioConfig({ autoPlayOnWinnerScene: false });
  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'IN_GAME_HUD',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'live',
    roundPhase: 'live',
    ctScore: 12,
    tScore: 10,
  });

  // 13-10 reached while staying on IN_GAME_HUD -> immediately play Winner track
  const mapWon = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'live',
      roundPhase: 'over',
      ctScore: 13,
      tScore: 10,
    },
    audioConfig,
    50000,
  );
  tracker = mapWon.nextTracker;
  assert.equal(mapWon.action?.type, 'PLAY_TRACK');
  assert.equal(mapWon.action?.category, 'WINNER_CELEBRATION');
  assert.equal(mapWon.action?.track.id, 'wn-1');
  assert.equal(mapWon.action?.reason, 'GSI_MAP_WINNER');
  assert.equal(mapWon.action?.fadeInDurationMs, 1200);

  // 1.5s later, Auto: Final Map Score transitions activeScene -> FINAL_MAP_SCORE; Winner music must continue without restarting
  const delayedSceneSwitch = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'FINAL_MAP_SCORE',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'gameover',
      roundPhase: 'over',
      ctScore: 13,
      tScore: 10,
    },
    { ...audioConfig, activeCategory: 'WINNER_CELEBRATION', currentTrackId: 'wn-1', isPlaying: true },
    51500,
  );
  assert.equal(delayedSceneSwitch.action, null);
});

test('Pre-Match automation triggers after leaving Stream Wait, respects Auto: Pre-Match Desk toggle, and fades out over 2.0s into live match', () => {
  const tracksWithoutMatchStart = makeAudioConfig().tracks.filter(
    (t) => t.category !== 'MATCH_START',
  );
  const configNoMatchStart = makeAudioConfig({
    tracks: tracksWithoutMatchStart,
    autoPlayOnPreMatch: true,
  });

  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'STARTING_SOON',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'warmup',
    roundPhase: 'freezetime',
  });

  // Transition out of STARTING_SOON into Pre-Match Desk (TOURNAMENT_INFO) -> plays PRE_MATCH_VETO
  const desk = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'TOURNAMENT_INFO',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    },
    { ...configNoMatchStart, activeCategory: 'STREAM_WAIT', currentTrackId: 'sw-1', isPlaying: true },
    10000,
  );
  tracker = desk.nextTracker;
  assert.equal(desk.action?.type, 'PLAY_TRACK');
  assert.equal(desk.action?.category, 'PRE_MATCH_VETO');
  assert.equal(desk.action?.track.id, 'pm-1');

  // Transition into IN_GAME_HUD without Match Start tracks -> cleanly fades out Pre-Match over 2.0s
  const intoHud = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    {
      ...configNoMatchStart,
      activeCategory: 'PRE_MATCH_VETO',
      currentTrackId: 'pm-1',
      isPlaying: true,
    },
    20000,
  );
  assert.equal(intoHud.action?.type, 'FADE_OUT_STOP');
  assert.equal(intoHud.action?.fadeDurationMs, AUTO_PREMATCH_EXIT_FADEOUT_MS);

  // When Auto: Pre-Match Desk is OFF, switching into MAP_VETO does not auto-play Pre-Match
  const disabledTracker = createInitialPhaseAudioTracker({
    activeScene: 'STARTING_SOON',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'warmup',
    roundPhase: 'freezetime',
  });
  const suppressed = evaluatePhaseAudioTransition(
    disabledTracker,
    {
      activeScene: 'MAP_VETO',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    },
    makeAudioConfig({ autoPlayOnPreMatch: false }),
    30000,
  );
  assert.equal(suppressed.action, null);
});

test('normalizeMusicCategories enforces scene exclusivity and preserves built-in + custom categories', () => {
  const normalized = normalizeMusicCategories([
    {
      id: 'CUSTOM_ANALYST',
      label: 'Analyst Desk',
      shortLabel: 'Analyst',
      scenes: ['TOURNAMENT_INFO', 'STANDINGS_BRACKET', 'STARTING_SOON'],
      autoPlayEnabled: true,
    },
    {
      id: 'STREAM_WAIT',
      label: 'Stream Wait / Break',
      shortLabel: 'Stream Wait',
      // STARTING_SOON already claimed above, so it stays exclusive to CUSTOM_ANALYST
      scenes: ['STARTING_SOON', 'HALFTIME_SCORE'],
    },
  ]);

  assert.ok(normalized.some((c) => c.id === 'STREAM_WAIT' && c.isBuiltIn));
  assert.ok(normalized.some((c) => c.id === 'POST_MATCH_RECAP' && c.isBuiltIn));
  const custom = normalized.find((c) => c.id === 'CUSTOM_ANALYST');
  const streamWait = normalized.find((c) => c.id === 'STREAM_WAIT');
  assert.deepEqual(custom?.scenes, ['TOURNAMENT_INFO', 'STANDINGS_BRACKET', 'STARTING_SOON']);
  assert.deepEqual(streamWait?.scenes, ['HALFTIME_SCORE']);
});

test('default music categories assign all 21 broadcast scenes without duplicates', () => {
  const seen = new Set<string>();
  for (const cat of DEFAULT_MUSIC_CATEGORY_DEFINITIONS) {
    for (const s of cat.scenes) {
      assert.equal(seen.has(s), false, `Duplicate default scene assignment: ${s}`);
      seen.add(s);
    }
  }
  assert.equal(seen.size, 21);
  assert.equal(resolveSceneMusicCategory('FIXTURES'), 'PRE_MATCH_VETO');
  assert.equal(resolveSceneMusicCategory('ANNOUNCEMENT'), 'PRE_MATCH_VETO');
  assert.equal(resolveSceneMusicCategory('PLAYER_STATS'), 'PRE_MATCH_VETO');
  assert.equal(resolveSceneMusicCategory('POST_MAP'), 'POST_MATCH_RECAP');
});

test('custom category plays automatically when transitioning onto any scene in its assigned scene group', () => {
  const customCategories = normalizeMusicCategories([
    {
      id: 'CUSTOM_DESK',
      label: 'Analyst Desk',
      shortLabel: 'Analyst',
      scenes: ['TOURNAMENT_INFO', 'STANDINGS_BRACKET'],
      autoPlayEnabled: true,
    },
    ...DEFAULT_AUDIO_CONFIG.categories!,
  ]);

  const audioConfig = makeAudioConfig({
    categories: customCategories,
    tracks: [
      ...makeAudioConfig().tracks,
      makeTrack('desk-1', 'CUSTOM_DESK', 'Desk Groove', 'Broadcast Synth'),
    ],
  });

  assert.equal(resolveSceneMusicCategory('TOURNAMENT_INFO', audioConfig), 'CUSTOM_DESK');
  assert.equal(resolveSceneMusicCategory('STANDINGS_BRACKET', audioConfig), 'CUSTOM_DESK');
  assert.equal(resolveSceneMusicCategory('STARTING_SOON', audioConfig), 'STREAM_WAIT');

  // Leaving STARTING_SOON into TOURNAMENT_INFO triggers CUSTOM_DESK (taking priority over unassigned desk fallback)
  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'STARTING_SOON',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'warmup',
    roundPhase: 'freezetime',
  });

  const enterDesk = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'TOURNAMENT_INFO',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    },
    { ...audioConfig, activeCategory: 'STREAM_WAIT', currentTrackId: 'sw-1', isPlaying: true },
    1000,
  );
  tracker = enterDesk.nextTracker;
  assert.equal(enterDesk.action?.type, 'PLAY_TRACK');
  assert.equal(enterDesk.action?.category, 'CUSTOM_DESK');
  assert.equal(enterDesk.action?.track.id, 'desk-1');
  assert.equal(enterDesk.action?.reason, 'SCENE_CATEGORY');

  // Switching to another scene inside the same group (STANDINGS_BRACKET) keeps playback uninterrupted
  const stayInGroup = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'STANDINGS_BRACKET',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    },
    { ...audioConfig, activeCategory: 'CUSTOM_DESK', currentTrackId: 'desk-1', isPlaying: true },
    2000,
  );
  assert.equal(stayInGroup.action, null);

  // Per-category autoPlayEnabled: false suppresses auto-play on its assigned scene group
  const mutedCatConfig = makeAudioConfig({
    categories: normalizeMusicCategories([
      {
        id: 'CUSTOM_DESK',
        label: 'Analyst Desk',
        shortLabel: 'Analyst',
        scenes: ['TOURNAMENT_INFO', 'STANDINGS_BRACKET'],
        autoPlayEnabled: false,
      },
      ...DEFAULT_AUDIO_CONFIG.categories!,
    ]),
    tracks: [
      ...makeAudioConfig().tracks,
      makeTrack('desk-1', 'CUSTOM_DESK', 'Desk Groove', 'Broadcast Synth'),
    ],
  });
  const suppressedDesk = evaluatePhaseAudioTransition(
    createInitialPhaseAudioTracker({
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    }),
    {
      activeScene: 'TOURNAMENT_INFO',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'warmup',
      roundPhase: 'freezetime',
    },
    mutedCatConfig,
    3000,
  );
  assert.equal(suppressedDesk.action, null);
});

test('timeout music is strictly ONLY used for tactical timeouts (never pauses, scenes, intermission, or non-timeout categories)', () => {
  // 1. normalizeMusicCategories forces scenes: [] on TACTICAL_TIMEOUT even if saved with scenes
  const normalized = normalizeMusicCategories([
    {
      id: 'TACTICAL_TIMEOUT',
      label: 'Tactical Timeout',
      shortLabel: 'Timeout',
      scenes: ['STARTING_SOON', 'IN_GAME_HUD', 'HALFTIME_SCORE'],
      autoPlayEnabled: true,
    },
  ]);
  const timeoutCat = normalized.find((c) => c.id === 'TACTICAL_TIMEOUT');
  assert.deepEqual(timeoutCat?.scenes, []);
  assert.equal(resolveSceneMusicCategory('STARTING_SOON', { categories: normalized }), 'STREAM_WAIT');
  assert.equal(resolveSceneMusicCategory('IN_GAME_HUD', { categories: normalized }), 'MATCH_START');

  // 2. Non-timeout categories never pick built-in timeout01..03 files even if misfiled
  const misfiledTracks: MusicTrack[] = [
    {
      id: 'bad-1',
      category: 'STREAM_WAIT',
      title: 'timeout01.mp3',
      fileName: 'timeout01.mp3',
      url: '/timeout01.mp3',
    },
  ];
  assert.equal(
    selectTrackForPhaseAutoPlay({ tracks: misfiledTracks, category: 'STREAM_WAIT', shuffle: false }),
    null,
  );

  // 3. Technical Pause (PAUSED) and Admin Pause (ADMIN_PAUSE) must NOT trigger timeout music
  const audioConfig = makeAudioConfig({ shuffle: false });
  let tracker = createInitialPhaseAudioTracker({
    activeScene: 'IN_GAME_HUD',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'live',
    roundPhase: 'freezetime',
  });
  const techPause = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'PAUSED',
      phaseCountdownType: 'paused',
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    audioConfig,
    5000,
  );
  tracker = techPause.nextTracker;
  assert.equal(techPause.action, null);
  assert.equal(tracker.timeoutMusicActive, false);

  const adminPause = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'ADMIN_PAUSE',
      phaseCountdownType: 'admin_pause',
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    audioConfig,
    6000,
  );
  tracker = adminPause.nextTracker;
  assert.equal(adminPause.action, null);
  assert.equal(tracker.timeoutMusicActive, false);

  // 4. Switching to a non-gameplay scene with no tracks while timeout music is playing immediately fades out timeout music
  const timeoutStart = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: true,
      timeoutCallingSide: 'CT',
      phaseCountdownType: 'timeout_ct',
      mapPhase: 'live',
      roundPhase: 'freezetime',
    },
    audioConfig,
    10000,
  );
  tracker = timeoutStart.nextTracker;
  assert.equal(timeoutStart.action?.type, 'PLAY_TRACK');
  assert.equal(timeoutStart.action?.category, 'TACTICAL_TIMEOUT');

  const noStreamWaitConfig = makeAudioConfig({
    tracks: makeAudioConfig().tracks.filter((t) => t.category !== 'STREAM_WAIT'),
    activeCategory: 'TACTICAL_TIMEOUT',
    currentTrackId: 'to-1',
    isPlaying: true,
  });
  const switchedToHalftime = evaluatePhaseAudioTransition(
    tracker,
    {
      activeScene: 'HALFTIME_SCORE',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      mapPhase: 'intermission',
      roundPhase: 'freezetime',
    },
    noStreamWaitConfig,
    15000,
  );
  assert.equal(switchedToHalftime.action?.type, 'FADE_OUT_STOP');
  assert.equal(switchedToHalftime.action?.fadeDurationMs, AUTO_TIMEOUT_FADEOUT_DURATION_MS);
  assert.equal(switchedToHalftime.nextTracker.timeoutMusicActive, false);
});



