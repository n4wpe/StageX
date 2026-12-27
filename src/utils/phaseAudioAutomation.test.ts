import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialPhaseAudioTracker,
  evaluatePhaseAudioTransition,
  shouldMuteHudAudioOutput,
  shouldPermitHudTimeoutPlayback,
} from './phaseAudioAutomation';
import { BUILT_IN_TIMEOUT_TRACKS, DEFAULT_AUDIO_CONFIG } from './defaultData';

test('shouldPermitHudTimeoutPlayback allows timeout playback from raw GSI phaseCountdownType even before timeoutState syncs', () => {
  assert.equal(
    shouldPermitHudTimeoutPlayback({
      timeoutIsActive: false,
      timeoutCallingSide: null,
      phaseCountdownType: 'timeout_ct',
      roundPhase: 'over',
      activeScene: 'IN_GAME_HUD',
      lastAudioCommand: null,
    }),
    true,
  );

  assert.equal(
    shouldPermitHudTimeoutPlayback({
      timeoutIsActive: false,
      timeoutCallingSide: null,
      phaseCountdownType: 'timeout_t',
      roundPhase: 'freezetime',
      activeScene: 'IN_GAME_HUD',
      lastAudioCommand: null,
    }),
    true,
  );
});

test('shouldPermitHudTimeoutPlayback allows TIMEOUT_START command during over/freezetime handoff and blocks once live', () => {
  const timeoutStartCmd = {
    type: 'PLAY_TRACK' as const,
    category: 'TACTICAL_TIMEOUT' as const,
    trackId: 'builtin-timeout-01',
    trackUrl: '/timeout01.mp3',
    reason: 'TIMEOUT_START' as const,
    triggeredAtMs: 1000,
  };

  assert.equal(
    shouldPermitHudTimeoutPlayback({
      timeoutIsActive: false,
      timeoutCallingSide: null,
      phaseCountdownType: 'freezetime',
      roundPhase: 'over',
      activeScene: 'IN_GAME_HUD',
      lastAudioCommand: timeoutStartCmd,
    }),
    true,
  );

  assert.equal(
    shouldPermitHudTimeoutPlayback({
      timeoutIsActive: false,
      timeoutCallingSide: null,
      phaseCountdownType: 'live',
      roundPhase: 'live',
      activeScene: 'IN_GAME_HUD',
      lastAudioCommand: timeoutStartCmd,
    }),
    false,
  );

  // Technical/admin pause without active timeout command must not play timeout music
  assert.equal(
    shouldPermitHudTimeoutPlayback({
      timeoutIsActive: true,
      timeoutCallingSide: 'PAUSED',
      phaseCountdownType: 'paused',
      roundPhase: 'freezetime',
      activeScene: 'IN_GAME_HUD',
      lastAudioCommand: null,
    }),
    false,
  );
});

test('shouldMuteHudAudioOutput enables timeout music in Open Overlay when no OBS Browser Source is connected and mutes cleanly when OBS is active', () => {
  const timeoutTrack = BUILT_IN_TIMEOUT_TRACKS[0];

  // Open Overlay only (no OBS Browser Source connected): tactical timeout music MUST play
  assert.equal(
    shouldMuteHudAudioOutput({
      previewVisualOnly: false,
      isObsMode: true,
      muteLocalPreview: true,
      audioOnly: true,
      obsBrowserClients: 0,
      activeCategory: 'TACTICAL_TIMEOUT',
      currentTrack: timeoutTrack,
      lastAudioCommandCategory: 'TACTICAL_TIMEOUT',
    }),
    false,
  );

  // Open Overlay + OBS Browser Source connected: Open Overlay MUST mute to prevent double-audio echo
  assert.equal(
    shouldMuteHudAudioOutput({
      previewVisualOnly: false,
      isObsMode: true,
      muteLocalPreview: true,
      audioOnly: true,
      obsBrowserClients: 1,
      activeCategory: 'TACTICAL_TIMEOUT',
      currentTrack: timeoutTrack,
      lastAudioCommandCategory: 'TACTICAL_TIMEOUT',
    }),
    true,
  );

  // Open Overlay must NOT play non-HUD desk/waiting-screen music even when OBS is disconnected
  assert.equal(
    shouldMuteHudAudioOutput({
      previewVisualOnly: false,
      isObsMode: true,
      muteLocalPreview: true,
      audioOnly: true,
      obsBrowserClients: 0,
      activeCategory: 'STREAM_WAIT',
      currentTrack: {
        id: 'wait-1',
        category: 'STREAM_WAIT',
        title: 'Waiting',
        fileName: 'wait.mp3',
        url: '/uploads/wait.mp3',
      },
      lastAudioCommandCategory: 'STREAM_WAIT',
    }),
    true,
  );

  // Standalone OBS Browser Source (/hud?obs=true, audioOnly=false) always plays
  assert.equal(
    shouldMuteHudAudioOutput({
      previewVisualOnly: false,
      isObsMode: true,
      muteLocalPreview: true,
      audioOnly: false,
      obsBrowserClients: 1,
      activeCategory: 'TACTICAL_TIMEOUT',
      currentTrack: timeoutTrack,
    }),
    false,
  );
});

test('evaluatePhaseAudioTransition triggers built-in timeout01..03 track on tactical timeout entry and fades out when live resumes', () => {
  const tracker0 = createInitialPhaseAudioTracker({
    activeScene: 'IN_GAME_HUD',
    isTimeoutActive: false,
    timeoutCallingSide: null,
    mapPhase: 'live',
    roundPhase: 'freezetime',
  });

  const audioConfig = {
    ...DEFAULT_AUDIO_CONFIG,
    autoPlayPhaseTracks: true,
    autoPlayOnTimeout: true,
    tracks: [...BUILT_IN_TIMEOUT_TRACKS],
  };

  const entry = evaluatePhaseAudioTransition(
    tracker0,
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

  assert.equal(entry.action?.type, 'PLAY_TRACK');
  assert.equal(entry.action?.category, 'TACTICAL_TIMEOUT');
  assert.equal(entry.action?.track.url, '/timeout01.mp3');

  const liveEnd = evaluatePhaseAudioTransition(
    entry.nextTracker,
    {
      activeScene: 'IN_GAME_HUD',
      isTimeoutActive: false,
      timeoutCallingSide: null,
      phaseCountdownType: 'live',
      mapPhase: 'live',
      roundPhase: 'live',
    },
    {
      ...audioConfig,
      isPlaying: true,
      activeCategory: 'TACTICAL_TIMEOUT',
      currentTrackId: entry.action.track.id,
    },
    45000,
  );

  assert.equal(liveEnd.action?.type, 'FADE_OUT_STOP');
  assert.equal(liveEnd.action?.reason, 'TIMEOUT_END');
});
