import type {
  AudioDirectorConfig,
  BroadcastAudioCommand,
  BroadcastAudioTriggerReason,
  BroadcastScene,
  HalftimeFormat,
  MusicCategoryId,
  MusicTrack,
  StageXDatabaseSnapshot,
  TimeoutCallingSide,
} from '../types/stagex';

import {
  BUILT_IN_TIMEOUT_TRACKS,
  isTimeoutMusicTrack,
  resolveEffectiveMusicCategories,
} from './defaultData';

/** Universal swift 1.2-second ease-out fade-in when any music category goes on air */
export const AUTO_FADE_IN_DURATION_MS = 1200;

/** Smooth 1.75-second crossfade-out for outgoing tracks when switching categories (within 1.5s–2.0s) */
export const AUTO_CROSSFADE_OUT_DURATION_MS = 1750;

/** Clean 2.0-second fade-out when Pre-Match transitions into Match Start / Live HUD */
export const AUTO_PREMATCH_EXIT_FADEOUT_MS = 2000;

/** 0.5-second smooth fade-out for Tactical Timeout music when next round freezetime ends */
export const AUTO_TIMEOUT_FADEOUT_DURATION_MS = 500;

/** Exact 1.5-second fade-out ramp when Timeout hands off to Start Round at 10s remaining in freezetime */
export const AUTO_TIMEOUT_TO_STARTROUND_FADEOUT_MS = 1500;

/** Crisp pop-free fade-in for Start Round music tracks */
export const START_ROUND_FADE_IN_MS = 250;

/** Trigger the Timeout -> Start Round handoff when <= 10.0s (and > 0s) remain in freezetime */
export const FREEZETIME_START_ROUND_TRIGGER_SEC = 10.0;

/** Legacy alias preserved for backward imports */
export const TIMEOUT_EARLY_FADEOUT_TRIGGER_SEC = FREEZETIME_START_ROUND_TRIGGER_SEC;

/** Clean 1.5-second breathing delay before auto-switching OBS to Winner Scene after map completion */
export const AUTO_WINNER_SCENE_DELAY_MS = 1500;

export interface PhaseAudioObservation {
  activeScene: BroadcastScene;
  isTimeoutActive: boolean;
  timeoutCallingSide: TimeoutCallingSide | null;
  timeoutRemainingSec?: number | null;
  freezetimeRemainingSec?: number | null;
  phaseCountdownType?: string | null;
  mapPhase: string | null;
  roundPhase: string | null;
  ctScore?: number | null;
  tScore?: number | null;
  halftimeFormat?: HalftimeFormat;
  activeFixtureId?: string | null;
}

export interface PhaseAudioTrackerState {
  initialized: boolean;
  lastScene: BroadcastScene;
  lastTimeoutActive: boolean;
  lastTimeoutSide: TimeoutCallingSide | null;
  lastMapPhase: string | null;
  lastRoundPhase: string | null;
  lastMapWinnerDeclared: boolean;
  lastFixtureId: string | null;
  activeAutoCategory: MusicCategoryId | null;
  autoStartedByTimeout: boolean;
  timeoutEarlyFadeTriggered: boolean;
  timeoutMusicActive: boolean;
  startRoundQueuedAfterTimeout: boolean;
  startRoundTriggeredForThisTimeout: boolean;
}

export type PhaseAudioAction =
  | {
      type: 'PLAY_TRACK';
      category: MusicCategoryId;
      track: MusicTrack;
      trackName: string;
      trackAuthor: string;
      fadeInDurationMs: number;
      crossfadeOutDurationMs: number;
      reason: BroadcastAudioTriggerReason;
      triggeredAtMs: number;
    }
  | {
      type: 'FADE_OUT_STOP';
      fadeDurationMs: number;
      fadeOutNonce: number;
      reason: BroadcastAudioTriggerReason;
      triggeredAtMs: number;
    };

/**
 * Ease-out cubic volume curve for pop-free 1.2s fade-in from 0% to target master volume.
 */
export function computeEaseOutFadeInVolume(progress: number, targetVolume: number): number {
  const clampedProgress = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const safeTarget = Math.max(0, Math.min(1, Number.isFinite(targetVolume) ? targetVolume : 0));
  const eased = 1 - Math.pow(1 - clampedProgress, 3);
  return safeTarget * eased;
}

/**
 * Determines whether a CS2 (MR12) or CS:GO (MR15) map score has reached the official map-win threshold,
 * including MR3 overtime blocks (e.g., 13-11, 16-14, 19-17 for MR12; 16-14, 19-17 for MR15).
 */
export function hasReachedMapWinThreshold(
  ctScore: number,
  tScore: number,
  halftimeFormat: HalftimeFormat = 'CS2_MR12',
): boolean {
  if (!Number.isFinite(ctScore) || !Number.isFinite(tScore)) return false;
  const a = Math.max(0, Math.floor(ctScore));
  const b = Math.max(0, Math.floor(tScore));
  const maxScore = Math.max(a, b);
  const minScore = Math.min(a, b);
  const halfLength = halftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const regWinTarget = halfLength + 1;

  if (maxScore < regWinTarget) return false;
  if (minScore < halfLength) {
    return maxScore >= regWinTarget;
  }

  // Overtime (MR3 per half -> 6 rounds per OT block, 4 rounds needed in an OT block to clinch)
  const otBlockIndex = Math.floor((minScore - halfLength) / 3);
  const otWinTarget = halfLength + (otBlockIndex + 1) * 3 + 1;
  return maxScore >= otWinTarget;
}

export function isMapWinnerDeclared(params: {
  mapPhase?: string | null;
  ctScore?: number | null;
  tScore?: number | null;
  halftimeFormat?: HalftimeFormat;
}): boolean {
  const normalizedPhase = params.mapPhase ? params.mapPhase.trim().toLowerCase() : null;
  if (normalizedPhase === 'gameover') return true;
  if (normalizedPhase === 'warmup') return false;
  if (typeof params.ctScore === 'number' && typeof params.tScore === 'number') {
    return hasReachedMapWinThreshold(params.ctScore, params.tScore, params.halftimeFormat);
  }
  return false;
}

export function isPreMatchDeskScene(scene: BroadcastScene): boolean {
  return (
    scene === 'MAP_VETO' ||
    scene === 'MATCHUP_VS' ||
    scene === 'TOURNAMENT_INFO' ||
    scene === 'STANDINGS_BRACKET' ||
    scene === 'PLAYER_STATS' ||
    scene === 'TEAM_STATS' ||
    scene === 'PLAYER_COMPARISON' ||
    scene === 'MAP_COMPARISON' ||
    scene === 'FIXTURES' ||
    scene === 'ANNOUNCEMENT'
  );
}

export function createInitialPhaseAudioTracker(
  initial?: Partial<PhaseAudioObservation>,
): PhaseAudioTrackerState {
  const initialWinnerDeclared = isMapWinnerDeclared({
    mapPhase: initial?.mapPhase,
    ctScore: initial?.ctScore,
    tScore: initial?.tScore,
    halftimeFormat: initial?.halftimeFormat,
  });

  const initialTacticalTimeout = initial ? isTacticalTimeoutStateActive(initial) : false;

  return {
    initialized: Boolean(initial),
    lastScene: initial?.activeScene ?? 'IN_GAME_HUD',
    lastTimeoutActive: initialTacticalTimeout,
    lastTimeoutSide: initial?.timeoutCallingSide ?? null,
    lastMapPhase: initial?.mapPhase ? initial.mapPhase.trim().toLowerCase() : null,
    lastRoundPhase: initial?.roundPhase ? initial.roundPhase.trim().toLowerCase() : null,
    lastMapWinnerDeclared: initialWinnerDeclared,
    lastFixtureId: initial?.activeFixtureId ?? null,
    activeAutoCategory: null,
    autoStartedByTimeout: false,
    timeoutEarlyFadeTriggered: false,
    timeoutMusicActive: initialTacticalTimeout,
    startRoundQueuedAfterTimeout: initialTacticalTimeout,
    startRoundTriggeredForThisTimeout: false,
  };
}

export function resolveMusicTrackMetadata(track: MusicTrack): {
  trackName: string;
  trackAuthor: string;
} {
  const trackName =
    (track.trackName ?? '').trim() || (track.title ?? '').trim() || 'UNTITLED TRACK';
  const trackAuthor = (track.trackAuthor ?? '').trim() || '';
  return { trackName, trackAuthor };
}

/**
 * Maps a BroadcastScene to its corresponding Broadcast Music Deck category.
 * Honors dynamic `audioConfig.categories` scene group assignments when provided,
 * falling back to the built-in scene defaults otherwise.
 * Returns null for scenes that should not interrupt currently playing audio.
 */
export function resolveSceneMusicCategory(
  scene: BroadcastScene,
  audioConfig?: Partial<AudioDirectorConfig> | null,
): MusicCategoryId | null {
  if (audioConfig?.categories && Array.isArray(audioConfig.categories) && audioConfig.categories.length > 0) {
    const effectiveCategories = resolveEffectiveMusicCategories(audioConfig);
    // Timeout music is strictly reserved for active tactical timeouts — never bind it to broadcast scenes
    const matched = effectiveCategories.find(
      (cat) => cat.id !== 'TACTICAL_TIMEOUT' && cat.scenes.includes(scene),
    );
    return matched ? matched.id : null;
  }

  switch (scene) {
    case 'STARTING_SOON':
    case 'HALFTIME_SCORE':
      return 'STREAM_WAIT';
    case 'MAP_VETO':
    case 'MATCHUP_VS':
    case 'TOURNAMENT_INFO':
    case 'STANDINGS_BRACKET':
    case 'PLAYER_STATS':
    case 'TEAM_STATS':
    case 'PLAYER_COMPARISON':
    case 'MAP_COMPARISON':
    case 'FIXTURES':
    case 'ANNOUNCEMENT':
      return 'PRE_MATCH_VETO';
    case 'IN_GAME_HUD':
      return 'MATCH_START';
    case 'FINAL_MAP_SCORE':
    case 'SERIES_WINNER':
    case 'CHAMPIONS':
    case 'TOURNAMENT_MVP':
      return 'WINNER_CELEBRATION';
    case 'POST_MAP':
    case 'POST_MATCH_MVP':
    case 'MATCH_SUMMARY':
    case 'THANKS_FOR_WATCHING':
      return 'POST_MATCH_RECAP';
    default:
      return null;
  }
}

export function resolveSceneTriggerReason(
  category: MusicCategoryId,
): BroadcastAudioTriggerReason {
  switch (category) {
    case 'STREAM_WAIT':
      return 'SCENE_STREAM_WAIT';
    case 'PRE_MATCH_VETO':
      return 'SCENE_PRE_MATCH';
    case 'MATCH_START':
      return 'SCENE_MATCH_START';
    case 'TACTICAL_TIMEOUT':
      return 'TIMEOUT_START';
    case 'WINNER_CELEBRATION':
      return 'SCENE_WINNER';
    case 'POST_MATCH_RECAP':
      return 'SCENE_RECAP';
    default:
      return 'SCENE_CATEGORY';
  }
}

export function isCategoryAutoPlayEnabled(
  audioConfig: Partial<AudioDirectorConfig> | null | undefined,
  category: MusicCategoryId,
): boolean {
  if (!audioConfig) return false;
  if (audioConfig.autoPlayPhaseTracks === false) return false;

  const catDef = resolveEffectiveMusicCategories(audioConfig).find((c) => c.id === category);
  if (catDef && catDef.autoPlayEnabled === false) return false;

  switch (category) {
    case 'TACTICAL_TIMEOUT':
      return audioConfig.autoPlayOnTimeout !== false;
    case 'STREAM_WAIT':
      return audioConfig.autoPlayOnStartingSoon !== false;
    case 'PRE_MATCH_VETO':
      return audioConfig.autoPlayOnPreMatch !== false;
    case 'WINNER_CELEBRATION':
      // Winner music always auto-plays on map completion / winner scene when phase automation is ON,
      // even when auto-switching the OBS scene to Winner Scene is disabled.
      return true;
    case 'MATCH_START':
    case 'POST_MATCH_RECAP':
    default:
      return true;
  }
}

/**
 * Selects the next track in a category according to Sequential (shuffle=false) or Shuffle (shuffle=true),
 * remembering the previously played track in that category so repeated phase entries cycle cleanly.
 */
export function selectTrackForPhaseAutoPlay(params: {
  tracks: MusicTrack[];
  category: MusicCategoryId;
  shuffle: boolean;
  lastTrackIdInCategory?: string | null;
  randomFn?: () => number;
}): MusicTrack | null {
  const catTracks = params.tracks.filter(
    (t) =>
      t &&
      t.category === params.category &&
      typeof t.url === 'string' &&
      t.url.trim() !== '' &&
      (params.category === 'TACTICAL_TIMEOUT' || !isTimeoutMusicTrack(t)),
  );
  if (catTracks.length === 0) return null;
  if (catTracks.length === 1) return catTracks[0];

  const lastId = params.lastTrackIdInCategory ?? null;

  if (params.shuffle) {
    const candidates = lastId ? catTracks.filter((t) => t.id !== lastId) : catTracks;
    const pool = candidates.length > 0 ? candidates : catTracks;
    const rand = (params.randomFn ?? Math.random)();
    const idx = Math.floor(Math.max(0, Math.min(0.999999, rand)) * pool.length);
    return pool[idx] ?? pool[0];
  }

  if (!lastId) {
    return catTracks[0];
  }
  const prevIdx = catTracks.findIndex((t) => t.id === lastId);
  if (prevIdx === -1) {
    return catTracks[0];
  }
  return catTracks[(prevIdx + 1) % catTracks.length];
}

export function buildAudioSignature(audioConfig: Partial<AudioDirectorConfig> | null | undefined): string {
  if (!audioConfig) return '';
  return [
    audioConfig.activeCategory ?? '',
    audioConfig.currentTrackId ?? '',
    audioConfig.isPlaying ? '1' : '0',
    String(audioConfig.fadeOutNonce ?? 0),
  ].join('|');
}

/**
 * Strictly edge-triggered evaluator for automatic category-based phase audio playback.
 * Never re-triggers on repeated GSI ticks while remaining in the same active timeout, winner state, or scene.
 */
export function evaluatePhaseAudioTransition(
  tracker: PhaseAudioTrackerState,
  nextObs: PhaseAudioObservation,
  audioConfig: AudioDirectorConfig,
  nowMs: number,
  randomFn: () => number = Math.random,
): { nextTracker: PhaseAudioTrackerState; action: PhaseAudioAction | null } {
  const normalizedMapPhase = nextObs.mapPhase ? nextObs.mapPhase.trim().toLowerCase() : null;
  const normalizedRoundPhase = nextObs.roundPhase ? nextObs.roundPhase.trim().toLowerCase() : null;
  const mapWinnerDeclaredNow = isMapWinnerDeclared({
    mapPhase: normalizedMapPhase,
    ctScore: nextObs.ctScore,
    tScore: nextObs.tScore,
    halftimeFormat: nextObs.halftimeFormat ?? audioConfig.halftimeFormat,
  });
  const nextFixtureId =
    nextObs.activeFixtureId !== undefined ? nextObs.activeFixtureId : tracker.lastFixtureId;

  const isTacticalTimeoutNow = isTacticalTimeoutStateActive(nextObs);

  const baseNextTracker: PhaseAudioTrackerState = {
    ...tracker,
    initialized: true,
    lastScene: nextObs.activeScene,
    lastTimeoutActive: isTacticalTimeoutNow,
    lastTimeoutSide: nextObs.timeoutCallingSide,
    lastMapPhase: normalizedMapPhase,
    lastRoundPhase: normalizedRoundPhase,
    lastMapWinnerDeclared: mapWinnerDeclaredNow,
    lastFixtureId: nextFixtureId,
  };

  // Never fire on cold initialization; establish baseline first
  if (!tracker.initialized) {
    return { nextTracker: baseNextTracker, action: null };
  }

  // Master toggle OFF: keep baseline updated so re-enabling doesn't fire stale transitions
  if (audioConfig.autoPlayPhaseTracks === false) {
    return {
      nextTracker: {
        ...baseNextTracker,
        autoStartedByTimeout: isTacticalTimeoutNow ? tracker.autoStartedByTimeout : false,
        timeoutEarlyFadeTriggered: isTacticalTimeoutNow
          ? tracker.timeoutEarlyFadeTriggered
          : false,
        timeoutMusicActive: false,
        startRoundQueuedAfterTimeout: false,
        startRoundTriggeredForThisTimeout: false,
      },
      action: null,
    };
  }

  const pickAndBuildPlay = (
    category: MusicCategoryId,
    reason: BroadcastAudioTriggerReason,
    fromTimeout: boolean,
    crossfadeOutDurationMs = AUTO_CROSSFADE_OUT_DURATION_MS,
    options?: {
      forceShuffle?: boolean;
      fadeInDurationMs?: number;
      fallbackTracks?: MusicTrack[];
      trackerOverrides?: Partial<PhaseAudioTrackerState>;
    },
  ): { nextTracker: PhaseAudioTrackerState; action: PhaseAudioAction | null } => {
    if (!isCategoryAutoPlayEnabled(audioConfig, category)) {
      return {
        nextTracker: { ...baseNextTracker, ...(options?.trackerOverrides ?? {}) },
        action: null,
      };
    }

    const lastTrackIdInCategory =
      audioConfig.categoryTrackCursor?.[category] ??
      (audioConfig.activeCategory === category ? audioConfig.currentTrackId : null);

    let track = selectTrackForPhaseAutoPlay({
      tracks: audioConfig.tracks,
      category,
      shuffle: options?.forceShuffle ?? Boolean(audioConfig.shuffle),
      lastTrackIdInCategory,
      randomFn,
    });

    if (!track && options?.fallbackTracks && options.fallbackTracks.length > 0) {
      track = selectTrackForPhaseAutoPlay({
        tracks: options.fallbackTracks,
        category,
        shuffle: options?.forceShuffle ?? Boolean(audioConfig.shuffle),
        lastTrackIdInCategory,
        randomFn,
      });
    }

    if (!track) {
      return {
        nextTracker: { ...baseNextTracker, ...(options?.trackerOverrides ?? {}) },
        action: null,
      };
    }

    const { trackName, trackAuthor } = resolveMusicTrackMetadata(track);
    return {
      nextTracker: {
        ...baseNextTracker,
        activeAutoCategory: category,
        autoStartedByTimeout: fromTimeout,
        timeoutMusicActive: fromTimeout ? true : false,
        startRoundQueuedAfterTimeout: fromTimeout ? true : false,
        timeoutEarlyFadeTriggered: fromTimeout ? false : baseNextTracker.timeoutEarlyFadeTriggered,
        ...(options?.trackerOverrides ?? {}),
      },
      action: {
        type: 'PLAY_TRACK',
        category,
        track,
        trackName,
        trackAuthor,
        fadeInDurationMs: options?.fadeInDurationMs ?? AUTO_FADE_IN_DURATION_MS,
        crossfadeOutDurationMs,
        reason,
        triggeredAtMs: nowMs,
      },
    };
  };

  // 1. Tactical Timeout Entry Edge (inactive -> active)
  // Timeout music (timeout01 -> timeout02 -> timeout03) is ONLY used for tactical timeouts
  // (never technical/admin pauses, scenes, or non-timeout phases) and runs from timeout start
  // through the end of the next round's freezetime.
  const enteredTimeout = !tracker.lastTimeoutActive && isTacticalTimeoutNow;
  if (enteredTimeout) {
    return pickAndBuildPlay('TACTICAL_TIMEOUT', 'TIMEOUT_START', true, AUTO_CROSSFADE_OUT_DURATION_MS, {
      forceShuffle: Boolean(audioConfig.shuffle),
      fadeInDurationMs: 350,
      fallbackTracks: BUILT_IN_TIMEOUT_TRACKS,
      trackerOverrides: {
        timeoutMusicActive: true,
        startRoundQueuedAfterTimeout: true,
        startRoundTriggeredForThisTimeout: false,
        timeoutEarlyFadeTriggered: false,
      },
    });
  }

  // 2. While Tactical Timeout Remains Active: Keep the Timeout track playing continuously
  if (isTacticalTimeoutNow) {
    return {
      nextTracker: {
        ...baseNextTracker,
        timeoutMusicActive: tracker.timeoutMusicActive || tracker.autoStartedByTimeout,
        startRoundQueuedAfterTimeout: true,
      },
      action: null,
    };
  }

  // 3. Post-Timeout Freezetime:
  // Let the timeout track (timeout01, 02, 03) continue playing through the subsequent freezetime
  // until the round goes live, then fade out smoothly over 0.5s.
  const isWarmupOrGameOver =
    normalizedMapPhase === 'warmup' ||
    normalizedMapPhase === 'gameover' ||
    normalizedMapPhase === 'intermission';
  const isFreezetimeActive = normalizedRoundPhase === 'freezetime' && !isWarmupOrGameOver;
  const isLiveRound = normalizedRoundPhase === 'live' && !isWarmupOrGameOver;
  const isSceneSwitch = tracker.lastScene !== nextObs.activeScene;
  const hasQueuedPostTimeout =
    tracker.startRoundQueuedAfterTimeout || tracker.timeoutMusicActive || tracker.autoStartedByTimeout;

  if (isFreezetimeActive && hasQueuedPostTimeout && nextObs.activeScene === 'IN_GAME_HUD') {
    return {
      nextTracker: {
        ...baseNextTracker,
        timeoutMusicActive: true,
        startRoundQueuedAfterTimeout: true,
      },
      action: null,
    };
  }

  // 3b. When next round starts (round phase transitions to 'live'):
  // Fade away active timeout music with a smooth 0.5-second (500ms) fade.
  if (
    isLiveRound &&
    (tracker.timeoutMusicActive ||
      tracker.autoStartedByTimeout ||
      tracker.startRoundQueuedAfterTimeout ||
      audioConfig.activeCategory === 'TACTICAL_TIMEOUT')
  ) {
    const lingeringTimeoutAudio =
      audioConfig.isPlaying &&
      (tracker.autoStartedByTimeout ||
        tracker.timeoutMusicActive ||
        tracker.startRoundQueuedAfterTimeout ||
        audioConfig.activeCategory === 'TACTICAL_TIMEOUT');

    const resetTracker: PhaseAudioTrackerState = {
      ...baseNextTracker,
      activeAutoCategory: lingeringTimeoutAudio ? null : tracker.activeAutoCategory,
      autoStartedByTimeout: false,
      timeoutMusicActive: false,
      startRoundQueuedAfterTimeout: false,
      startRoundTriggeredForThisTimeout: false,
      timeoutEarlyFadeTriggered: false,
    };

    if (lingeringTimeoutAudio) {
      return {
        nextTracker: resetTracker,
        action: {
          type: 'FADE_OUT_STOP',
          fadeDurationMs: AUTO_TIMEOUT_FADEOUT_DURATION_MS, // smooth 0.5s fade away
          fadeOutNonce: nowMs,
          reason: 'TIMEOUT_END',
          triggeredAtMs: nowMs,
        },
      };
    }

    return {
      nextTracker: resetTracker,
      action: null,
    };
  }

  if (isWarmupOrGameOver && (tracker.timeoutMusicActive || tracker.autoStartedByTimeout || tracker.startRoundQueuedAfterTimeout)) {
    const lingeringTimeoutAudio =
      audioConfig.isPlaying &&
      (tracker.autoStartedByTimeout ||
        tracker.timeoutMusicActive ||
        tracker.startRoundQueuedAfterTimeout ||
        audioConfig.activeCategory === 'TACTICAL_TIMEOUT');

    const resetTracker: PhaseAudioTrackerState = {
      ...baseNextTracker,
      activeAutoCategory: lingeringTimeoutAudio ? null : tracker.activeAutoCategory,
      autoStartedByTimeout: false,
      timeoutMusicActive: false,
      startRoundQueuedAfterTimeout: false,
      startRoundTriggeredForThisTimeout: false,
      timeoutEarlyFadeTriggered: false,
    };

    if (lingeringTimeoutAudio) {
      return {
        nextTracker: resetTracker,
        action: {
          type: 'FADE_OUT_STOP',
          fadeDurationMs: AUTO_TIMEOUT_FADEOUT_DURATION_MS,
          fadeOutNonce: nowMs,
          reason: 'TIMEOUT_END',
          triggeredAtMs: nowMs,
        },
      };
    }
  }

  // 4. Map Winner Declared Edge (GSI map.phase === 'gameover' or winning round threshold reached)
  const declaredMapWinner = !tracker.lastMapWinnerDeclared && mapWinnerDeclaredNow;
  if (declaredMapWinner) {
    const alreadyPlayingWinner =
      audioConfig.isPlaying && audioConfig.activeCategory === 'WINNER_CELEBRATION';
    if (!alreadyPlayingWinner) {
      const winnerReason: BroadcastAudioTriggerReason =
        nextObs.activeScene === 'FINAL_MAP_SCORE'
          ? 'SCENE_WINNER'
          : 'GSI_MAP_WINNER';
      const result = pickAndBuildPlay('WINNER_CELEBRATION', winnerReason, false);
      if (result.action) {
        return result;
      }
    }
  }

  // 5. Broadcast Scene Transition Edge
  if (tracker.lastScene !== nextObs.activeScene) {
    // Honor explicit category-to-scene mapping first; fall back to Pre-Match when leaving Starting Soon for an unassigned desk scene
    const explicitTargetCategory = resolveSceneMusicCategory(nextObs.activeScene, audioConfig);
    const transitionedOutOfStreamWaitToDesk =
      tracker.lastScene === 'STARTING_SOON' && isPreMatchDeskScene(nextObs.activeScene);

    const targetCategory: MusicCategoryId | null =
      explicitTargetCategory ?? (transitionedOutOfStreamWaitToDesk ? 'PRE_MATCH_VETO' : null);
    const prevCategory = resolveSceneMusicCategory(tracker.lastScene, audioConfig);

    // Do not interrupt an active tactical timeout when returning to IN_GAME_HUD
    if (isTacticalTimeoutNow && nextObs.activeScene === 'IN_GAME_HUD') {
      return { nextTracker: baseNextTracker, action: null };
    }

    if (targetCategory) {
      const alreadyPlayingWinner =
        targetCategory === 'WINNER_CELEBRATION' &&
        audioConfig.isPlaying &&
        audioConfig.activeCategory === 'WINNER_CELEBRATION';

      const alreadyPlayingPreMatchInDesk =
        targetCategory === 'PRE_MATCH_VETO' &&
        audioConfig.isPlaying &&
        audioConfig.activeCategory === 'PRE_MATCH_VETO' &&
        isPreMatchDeskScene(tracker.lastScene);

      const alreadyPlayingTargetCategory =
        alreadyPlayingWinner ||
        alreadyPlayingPreMatchInDesk ||
        (audioConfig.isPlaying &&
          audioConfig.activeCategory === targetCategory &&
          prevCategory === targetCategory);

      if (!alreadyPlayingTargetCategory) {
        const crossfadeMs =
          targetCategory === 'MATCH_START' &&
          (audioConfig.activeCategory === 'PRE_MATCH_VETO' ||
            audioConfig.activeCategory === 'STREAM_WAIT')
            ? AUTO_PREMATCH_EXIT_FADEOUT_MS
            : AUTO_CROSSFADE_OUT_DURATION_MS;

        const result = pickAndBuildPlay(
          targetCategory,
          resolveSceneTriggerReason(targetCategory),
          false,
          crossfadeMs,
        );
        if (result.action) {
          return result;
        }

        // If entering Match Start / Live HUD without a Match Start track assigned,
        // cleanly fade out Pre-Match / Stream Wait music over 2.0s
        if (
          targetCategory === 'MATCH_START' &&
          audioConfig.isPlaying &&
          (audioConfig.activeCategory === 'PRE_MATCH_VETO' ||
            audioConfig.activeCategory === 'STREAM_WAIT')
        ) {
          return {
            nextTracker: {
              ...baseNextTracker,
              activeAutoCategory: null,
            },
            action: {
              type: 'FADE_OUT_STOP',
              fadeDurationMs: AUTO_PREMATCH_EXIT_FADEOUT_MS,
              fadeOutNonce: nowMs,
              reason: 'SCENE_MATCH_START',
              triggeredAtMs: nowMs,
            },
          };
        }
      }
    }

    // Timeout music must NEVER linger onto non-gameplay broadcast scenes (e.g. Starting Soon, Halftime, Post-Map)
    if (
      nextObs.activeScene !== 'IN_GAME_HUD' &&
      audioConfig.isPlaying &&
      (audioConfig.activeCategory === 'TACTICAL_TIMEOUT' ||
        tracker.timeoutMusicActive ||
        tracker.autoStartedByTimeout)
    ) {
      return {
        nextTracker: {
          ...baseNextTracker,
          activeAutoCategory: null,
          autoStartedByTimeout: false,
          timeoutMusicActive: false,
          startRoundQueuedAfterTimeout: false,
          startRoundTriggeredForThisTimeout: false,
          timeoutEarlyFadeTriggered: false,
        },
        action: {
          type: 'FADE_OUT_STOP',
          fadeDurationMs: AUTO_TIMEOUT_FADEOUT_DURATION_MS,
          fadeOutNonce: nowMs,
          reason: 'TIMEOUT_END',
          triggeredAtMs: nowMs,
        },
      };
    }
  }

  // 6. Match Goes Live Transition Edge (GSI warmup -> live)
  const matchWentLive =
    tracker.lastMapPhase === 'warmup' &&
    normalizedMapPhase === 'live' &&
    !nextObs.isTimeoutActive;

  if (matchWentLive) {
    const alreadyPlayingMatchStart =
      audioConfig.isPlaying && audioConfig.activeCategory === 'MATCH_START';
    if (!alreadyPlayingMatchStart) {
      const result = pickAndBuildPlay(
        'MATCH_START',
        'GSI_MATCH_LIVE',
        false,
        AUTO_PREMATCH_EXIT_FADEOUT_MS,
      );
      if (result.action) {
        return result;
      }

      // Fade out Pre-Match / Stream Wait cleanly over 2.0s when match goes live with no Match Start track
      if (
        audioConfig.isPlaying &&
        (audioConfig.activeCategory === 'PRE_MATCH_VETO' ||
          audioConfig.activeCategory === 'STREAM_WAIT')
      ) {
        return {
          nextTracker: {
            ...baseNextTracker,
            activeAutoCategory: null,
          },
          action: {
            type: 'FADE_OUT_STOP',
            fadeDurationMs: AUTO_PREMATCH_EXIT_FADEOUT_MS,
            fadeOutNonce: nowMs,
            reason: 'GSI_MATCH_LIVE',
            triggeredAtMs: nowMs,
          },
        };
      }
    }
  }

  // 7. Pre-Match Match Lobby Loaded Edge (warmup entered or new match fixture loaded prior to live)
  const enteredWarmupLobby =
    tracker.lastMapPhase !== 'warmup' &&
    normalizedMapPhase === 'warmup' &&
    !nextObs.isTimeoutActive &&
    !mapWinnerDeclaredNow &&
    nextObs.activeScene !== 'STARTING_SOON';

  const loadedNewFixturePreMatch =
    Boolean(nextFixtureId) &&
    nextFixtureId !== tracker.lastFixtureId &&
    normalizedMapPhase !== 'live' &&
    !nextObs.isTimeoutActive &&
    !mapWinnerDeclaredNow &&
    nextObs.activeScene !== 'STARTING_SOON' &&
    nextObs.activeScene !== 'FINAL_MAP_SCORE' &&
    nextObs.activeScene !== 'SERIES_WINNER' &&
    nextObs.activeScene !== 'CHAMPIONS' &&
    nextObs.activeScene !== 'TOURNAMENT_MVP' &&
    nextObs.activeScene !== 'THANKS_FOR_WATCHING' &&
    nextObs.activeScene !== 'POST_MATCH_MVP' &&
    nextObs.activeScene !== 'POST_MAP';

  if (enteredWarmupLobby || loadedNewFixturePreMatch) {
    const alreadyPlayingPreMatch =
      audioConfig.isPlaying && audioConfig.activeCategory === 'PRE_MATCH_VETO';
    if (!alreadyPlayingPreMatch) {
      const result = pickAndBuildPlay('PRE_MATCH_VETO', 'SCENE_PRE_MATCH', false);
      if (result.action) {
        return result;
      }
    }
  }

  return { nextTracker: baseNextTracker, action: null };
}

export function buildBroadcastAudioCommand(action: PhaseAudioAction): BroadcastAudioCommand {
  if (action.type === 'PLAY_TRACK') {
    return {
      type: 'PLAY_TRACK',
      category: action.category,
      trackId: action.track.id,
      trackUrl: action.track.url,
      youtubeId: action.track.youtubeId,
      trackName: action.trackName,
      trackAuthor: action.trackAuthor,
      fadeInDurationMs: action.fadeInDurationMs,
      crossfadeOutDurationMs: action.crossfadeOutDurationMs,
      reason: action.reason,
      triggeredAtMs: action.triggeredAtMs,
    };
  }

  return {
    type: 'FADE_OUT_STOP',
    fadeDurationMs: action.fadeDurationMs,
    fadeOutNonce: action.fadeOutNonce,
    reason: action.reason,
    triggeredAtMs: action.triggeredAtMs,
  };
}

export function applyPhaseAudioActionToSnapshot(
  snapshot: StageXDatabaseSnapshot,
  action: PhaseAudioAction,
): StageXDatabaseSnapshot {
  if (action.type === 'PLAY_TRACK') {
    const nextCursor: Partial<Record<MusicCategoryId, string>> = {
      ...(snapshot.audioConfig.categoryTrackCursor ?? {}),
      [action.category]: action.track.id,
    };
    return {
      ...snapshot,
      audioConfig: {
        ...snapshot.audioConfig,
        activeCategory: action.category,
        currentTrackId: action.track.id,
        isPlaying: true,
        categoryTrackCursor: nextCursor,
      },
      breakTimer: {
        ...snapshot.breakTimer,
        trackName: action.trackName,
        trackAuthor: action.trackAuthor,
      },
    };
  }

  // FADE_OUT_STOP: bump fadeOutNonce while leaving isPlaying true for the duration of the smooth fade ramp
  return {
    ...snapshot,
    audioConfig: {
      ...snapshot.audioConfig,
      fadeOutNonce: action.fadeOutNonce,
    },
  };
}

export const POST_TIMEOUT_ROUND_START_TRACKS = [
  '/startround_01.mp3',
  '/startround_02.mp3',
  '/startround_03.mp3',
] as const;

export interface PostTimeoutRoundStartObservation {
  isTimeoutActive: boolean;
  timeoutCallingSide?: TimeoutCallingSide | null;
  phaseCountdownType?: string | null;
  roundPhase?: string | null;
  mapPhase?: string | null;
}

export interface PostTimeoutRoundStartTrackerState {
  initialized: boolean;
  wasInTacticalTimeout: boolean;
  pendingFreezetimeCue: boolean;
  isPlayingStartRound: boolean;
  lastPlayedSrc: string | null;
}

export type PostTimeoutRoundStartAction =
  | { type: 'PLAY_STARTROUND'; src: string }
  | { type: 'STOP_STARTROUND' };

function isTacticalTimeoutStateActive(obs: Partial<PostTimeoutRoundStartObservation>): boolean {
  const countdown = (obs.phaseCountdownType ?? '').trim().toLowerCase();
  if (countdown === 'timeout_ct' || countdown === 'timeout_t') {
    return true;
  }
  return Boolean(
    obs.isTimeoutActive &&
      obs.timeoutCallingSide !== 'PAUSED' &&
      obs.timeoutCallingSide !== 'ADMIN_PAUSE',
  );
}

export function createInitialPostTimeoutRoundStartTracker(
  initial?: Partial<PostTimeoutRoundStartObservation>,
): PostTimeoutRoundStartTrackerState {
  const isTacticalTimeout = initial ? isTacticalTimeoutStateActive(initial) : false;
  return {
    initialized: Boolean(initial),
    wasInTacticalTimeout: isTacticalTimeout,
    pendingFreezetimeCue: false,
    isPlayingStartRound: false,
    lastPlayedSrc: null,
  };
}

export function selectPostTimeoutRoundStartTrack(
  lastPlayedSrc: string | null,
  randomFn: () => number = Math.random,
): string {
  const candidates = lastPlayedSrc
    ? POST_TIMEOUT_ROUND_START_TRACKS.filter((src) => src !== lastPlayedSrc)
    : [...POST_TIMEOUT_ROUND_START_TRACKS];
  const pool = candidates.length > 0 ? candidates : [...POST_TIMEOUT_ROUND_START_TRACKS];
  const raw = randomFn();
  const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(0.999999, raw)) : 0;
  const index = Math.floor(clamped * pool.length);
  return pool[index] ?? POST_TIMEOUT_ROUND_START_TRACKS[0];
}

/**
 * Edge-triggered evaluator for post-timeout pre-round audio cues:
 * - Plays one non-repeating track from /startround_01..03.mp3 ONLY when exiting a Tactical Timeout
 *   into pre-round freezetime (never on ordinary non-timeout freezetimes).
 * - Immediately emits STOP_STARTROUND when freezetime transitions into live play or match resets/ends.
 */
export function evaluatePostTimeoutRoundStartAudio(
  tracker: PostTimeoutRoundStartTrackerState,
  obs: PostTimeoutRoundStartObservation,
  randomFn: () => number = Math.random,
): {
  nextTracker: PostTimeoutRoundStartTrackerState;
  action: PostTimeoutRoundStartAction | null;
} {
  const isTacticalTimeout = isTacticalTimeoutStateActive(obs);
  const roundPhase = (obs.roundPhase ?? '').trim().toLowerCase();
  const mapPhase = (obs.mapPhase ?? '').trim().toLowerCase();
  const isWarmupOrEnded = mapPhase === 'warmup' || mapPhase === 'gameover';
  const isFreezetime = roundPhase === 'freezetime' && !isWarmupOrEnded;

  if (!tracker.initialized) {
    return {
      nextTracker: {
        ...tracker,
        initialized: true,
        wasInTacticalTimeout: isTacticalTimeout,
        pendingFreezetimeCue: false,
        isPlayingStartRound: false,
      },
      action: null,
    };
  }

  // Stop cue immediately if a new tactical timeout begins, round leaves freezetime (live / over), or match resets/ends
  if (tracker.isPlayingStartRound && (isTacticalTimeout || !isFreezetime)) {
    return {
      nextTracker: {
        ...tracker,
        initialized: true,
        wasInTacticalTimeout: isTacticalTimeout,
        pendingFreezetimeCue: false,
        isPlayingStartRound: false,
      },
      action: { type: 'STOP_STARTROUND' },
    };
  }

  // While inside tactical timeout, remember it for the exit edge
  if (isTacticalTimeout) {
    return {
      nextTracker: {
        ...tracker,
        initialized: true,
        wasInTacticalTimeout: true,
        pendingFreezetimeCue: false,
      },
      action: null,
    };
  }

  // Timeout just ended OR exited on a brief 'over' frame before freezetime began
  const exitedTacticalTimeout = tracker.wasInTacticalTimeout || tracker.pendingFreezetimeCue;
  if (exitedTacticalTimeout) {
    if (isFreezetime) {
      const nextSrc = selectPostTimeoutRoundStartTrack(tracker.lastPlayedSrc, randomFn);
      return {
        nextTracker: {
          initialized: true,
          wasInTacticalTimeout: false,
          pendingFreezetimeCue: false,
          isPlayingStartRound: true,
          lastPlayedSrc: nextSrc,
        },
        action: { type: 'PLAY_STARTROUND', src: nextSrc },
      };
    }

    if (roundPhase === 'over' && !isWarmupOrEnded) {
      return {
        nextTracker: {
          ...tracker,
          initialized: true,
          wasInTacticalTimeout: false,
          pendingFreezetimeCue: true,
        },
        action: null,
      };
    }

    // Round jumped directly to live / warmup / gameover without freezetime -> clear pending
    return {
      nextTracker: {
        ...tracker,
        initialized: true,
        wasInTacticalTimeout: false,
        pendingFreezetimeCue: false,
      },
      action: null,
    };
  }

  return {
    nextTracker: {
      ...tracker,
      initialized: true,
      wasInTacticalTimeout: false,
      pendingFreezetimeCue: false,
    },
    action: null,
  };
}

/**
 * Determines whether TACTICAL_TIMEOUT background music is currently permitted to play
 * on a HUD audio receiver, accounting for both synced timeoutState and raw GSI
 * phase_countdowns ('timeout_ct' / 'timeout_t') as well as explicit server/manual PLAY_TRACK commands.
 */
export function shouldPermitHudTimeoutPlayback(params: {
  timeoutIsActive: boolean;
  timeoutCallingSide: TimeoutCallingSide | null;
  phaseCountdownType?: string | null;
  roundPhase?: string | null;
  activeScene: BroadcastScene;
  lastAudioCommand?: BroadcastAudioCommand | null;
}): boolean {
  const normalizedCountdown = (params.phaseCountdownType ?? '').trim().toLowerCase();
  const isTacticalTimeoutLive =
    normalizedCountdown === 'timeout_ct' ||
    normalizedCountdown === 'timeout_t' ||
    (params.timeoutIsActive &&
      params.timeoutCallingSide !== 'PAUSED' &&
      params.timeoutCallingSide !== 'ADMIN_PAUSE');

  if (isTacticalTimeoutLive) {
    return true;
  }

  const normalizedRoundPhase = (params.roundPhase ?? '').trim().toLowerCase();
  const cmd = params.lastAudioCommand;
  const isExplicitTimeoutPlayCommand =
    cmd?.type === 'PLAY_TRACK' &&
    cmd.category === 'TACTICAL_TIMEOUT' &&
    (cmd.reason === 'TIMEOUT_START' || cmd.reason === 'MANUAL');

  if (!isExplicitTimeoutPlayCommand) {
    return false;
  }

  if (cmd?.reason === 'MANUAL') {
    return true;
  }

  // Allow server-issued TIMEOUT_START audio during freezetime, round-over handoff, or initial unknown round phase;
  // stop only once live play begins without an active timeout.
  return params.activeScene === 'IN_GAME_HUD' && normalizedRoundPhase !== 'live';
}

/**
 * Determines whether a HUD audio receiver should mute audio output:
 * - Embedded Director preview monitors (`previewVisualOnly`) are always silent.
 * - Local non-OBS `/hud` previews honor `muteLocalPreview`.
 * - Floating In-Game Overlay (`audioOnly`) plays in-game audio (TACTICAL_TIMEOUT / START_ROUND)
 *   ONLY when no standalone OBS Browser Source (`obsBrowserClients === 0`) is connected,
 *   guaranteeing audible timeout music in overlay-only setups with zero double-audio echo when OBS is active.
 */
export function shouldMuteHudAudioOutput(params: {
  previewVisualOnly: boolean;
  isObsMode: boolean;
  muteLocalPreview: boolean;
  audioOnly?: boolean;
  obsBrowserClients?: number;
  overlayClients?: number;
  allowAllCategoriesWhenNoObs?: boolean;
  activeCategory?: MusicCategoryId | null;
  currentTrack?: Pick<MusicTrack, 'category' | 'id' | 'title' | 'fileName' | 'url'> | null;
  lastAudioCommandCategory?: MusicCategoryId | null;
}): boolean {
  if (params.previewVisualOnly) {
    return true;
  }
  if (!params.isObsMode && params.muteLocalPreview) {
    return true;
  }
  if (params.audioOnly) {
    if ((params.obsBrowserClients ?? 0) > 0) {
      return true;
    }
    const isInGameAudioCategory =
      params.activeCategory === 'TACTICAL_TIMEOUT' ||
      params.activeCategory === 'START_ROUND' ||
      params.currentTrack?.category === 'TACTICAL_TIMEOUT' ||
      params.currentTrack?.category === 'START_ROUND' ||
      params.lastAudioCommandCategory === 'TACTICAL_TIMEOUT' ||
      params.lastAudioCommandCategory === 'START_ROUND' ||
      Boolean(params.currentTrack && isTimeoutMusicTrack(params.currentTrack));
    if (params.allowAllCategoriesWhenNoObs) {
      if (isInGameAudioCategory && (params.overlayClients ?? 0) > 0) {
        return true;
      }
      return false;
    }
    return !isInGameAudioCategory;
  }
  return false;
}

