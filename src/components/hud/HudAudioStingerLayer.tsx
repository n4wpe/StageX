import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import type { ChromaKeyConfig } from '../../types/stagex';
import {
  createInitialFaceOffTimelineState,
  evaluateFaceOffStingerTimelineTick,
  evaluatePistolRoundStingerTrigger,
  FACE_OFF_GAMEON_VIDEO_URL,
  FACE_OFF_STINGER_AUDIO_URL,
  FACE_OFF_STINGER_EXIT_DURATION_MS,
  isCustomStingerGifUrl,
  shouldTriggerIntroStinger,
  type FaceOffStingerTimelineState,
} from '../../utils/stagexLogic';
import {
  AUTO_CROSSFADE_OUT_DURATION_MS,
  AUTO_FADE_IN_DURATION_MS,
  AUTO_TIMEOUT_FADEOUT_DURATION_MS,
  computeEaseOutFadeInVolume,
  resolveMusicTrackMetadata,
  shouldMuteHudAudioOutput,
  shouldPermitHudTimeoutPlayback,
} from '../../utils/phaseAudioAutomation';
import { BUILT_IN_TIMEOUT_TRACKS, isTimeoutMusicTrack } from '../../utils/defaultData';
import { getYouTubeEmbedUrl } from '../../utils/youtubeUtils';
import { isAudioFileUrl } from '../../utils/youtubeAudio';
import { ChromaKeyVideoCanvas } from '../shared/ChromaKeyVideoCanvas';
import { FaceOffBroadcastStinger } from './FaceOffBroadcastStinger';
import {
  scheduleUnthrottledTimeout,
  subscribeUnthrottledInterval,
} from '../../utils/unthrottledTicker';

interface HudAudioStingerLayerProps {
  previewVisualOnly?: boolean;
  isObsMode?: boolean;
  /** Floating in-game overlay mode: zero visual stingers/videos, plays timeout audio only when no OBS Browser Source is connected. */
  audioOnly?: boolean;
  /** Persistent main-app shell audio outside /hud: plays all music categories when OBS is disconnected (yielding timeout/start-round audio to an open overlay). */
  allowAllCategoriesWhenNoObs?: boolean;
}

function resolveBuiltInTimeoutFallbackUrl(
  category?: string,
  trackUrl?: string,
  fileName?: string,
  title?: string,
): string | null {
  for (const candidate of [fileName, trackUrl, title]) {
    if (typeof candidate !== 'string') continue;
    const match = /timeout0([123])(?:[-_.\s][^/]*)?(?:\.mp3)?$/i.exec(
      candidate.trim().split(/[?#]/, 1)[0],
    );
    if (match) {
      return `/timeout0${match[1]}.mp3`;
    }
  }
  if (category === 'TACTICAL_TIMEOUT') {
    return BUILT_IN_TIMEOUT_TRACKS[0]?.url ?? '/timeout01.mp3';
  }
  return null;
}

export function HudAudioStingerLayer({
  previewVisualOnly = false,
  isObsMode = false,
  audioOnly = false,
  allowAllCategoriesWhenNoObs = false,
}: HudAudioStingerLayerProps) {
  const {
    live,
    activeScene,
    timeoutState,
    branding,
    audioConfig,
    clientStats,
    lastAudioCommand,
    lastStingerCommand,
    playNextMusicTrack,
    notifyAudioTrackEnded,
  } = useStageX();

  const currentTrack =
    audioConfig.tracks.find(
      (t) =>
        t.id === audioConfig.currentTrackId &&
        t.category === audioConfig.activeCategory &&
        (audioConfig.activeCategory === 'TACTICAL_TIMEOUT' || !isTimeoutMusicTrack(t)),
    ) ??
    (audioConfig.activeCategory === 'TACTICAL_TIMEOUT'
      ? BUILT_IN_TIMEOUT_TRACKS.find((t) => t.id === audioConfig.currentTrackId) ??
        audioConfig.tracks.find((t) => t.category === 'TACTICAL_TIMEOUT') ??
        BUILT_IN_TIMEOUT_TRACKS[0]
      : audioConfig.tracks.find(
          (t) => t.category === audioConfig.activeCategory && !isTimeoutMusicTrack(t),
        ) ?? null);

  // Honor Director's "Mute Local Preview (OBS Only)" toggle and prevent OBS + Overlay double-audio echo:
  // - OBS Browser Source (/hud?obs=true) ALWAYS plays immediately without manual clicks.
  // - Floating In-Game Overlay (audioOnly) plays timeout/start-round audio ONLY when no OBS Browser Source is connected.
  // - Local /hud preview is muted when muteLocalPreview is ON (zero echo).
  // - Embedded Director monitor (previewVisualOnly) stays silent.
  const isAudioOutputMuted = shouldMuteHudAudioOutput({
    previewVisualOnly,
    isObsMode,
    muteLocalPreview: Boolean(audioConfig.muteLocalPreview),
    audioOnly,
    obsBrowserClients: clientStats.obsBrowserClients ?? 0,
    overlayClients: clientStats.overlayClients ?? 0,
    allowAllCategoriesWhenNoObs,
    activeCategory: audioConfig.activeCategory,
    currentTrack,
    lastAudioCommandCategory: lastAudioCommand?.category ?? null,
  });

  // Dual music decks for pop-free 1.2s ease-out fade-in and true 1.5s–2.0s category crossfades
  const deckARef = useRef<HTMLAudioElement | null>(null);
  const deckBRef = useRef<HTMLAudioElement | null>(null);
  const activeDeckRef = useRef<'A' | 'B'>('A');
  const [activeDeck, setActiveDeck] = useState<'A' | 'B'>('A');

  const ytAudioFrameRef = useRef<HTMLIFrameElement | null>(null);
  const stingerVideoRef = useRef<HTMLVideoElement | null>(null);
  const stingerAudioRef = useRef<HTMLAudioElement | null>(null);
  const stingerGifTimerRef = useRef<(() => void) | null>(null);
  const faceOffAudioRef = useRef<HTMLAudioElement | null>(null);
  const gameonVideoRef = useRef<HTMLVideoElement | null>(null);
  const faceOffTimelineRafRef = useRef<(() => void) | null>(null);
  const faceOffExitTimerRef = useRef<(() => void) | null>(null);
  const faceOffFinishTimerRef = useRef<(() => void) | null>(null);
  const faceOffPendingSeekSecRef = useRef<number>(0);
  const faceOffStartedAtPerfMsRef = useRef<number>(0);
  const faceOffGameonStartedAtPerfMsRef = useRef<number>(0);
  const faceOffStartOffsetSecRef = useRef<number>(0);
  const faceOffTimelineRef = useRef<FaceOffStingerTimelineState>(
    createInitialFaceOffTimelineState(),
  );
  const faceOffAudioErrorRef = useRef<boolean>(false);
  const faceOffAudioEndedRef = useRef<boolean>(false);
  const gameonVideoErrorRef = useRef<boolean>(false);
  const gameonVideoEndedRef = useRef<boolean>(false);

  const lastFadeNonceRef = useRef<number>(audioConfig.fadeOutNonce);
  const lastCommandTsRef = useRef<number>(0);
  const lastStingerNonceRef = useRef<number>(audioConfig.stingerTriggerNonce);
  const lastStingerCmdTsRef = useRef<number>(0);
  const lastVideoCmdPlayTimeRef = useRef<number>(0);

  const fadeInRafRef = useRef<(() => void) | null>(null);
  const fadeOutRafRef = useRef<(() => void) | null>(null);
  const crossfadeOutRafRef = useRef<(() => void) | null>(null);
  const ytFadeInRafRef = useRef<(() => void) | null>(null);
  const stingerFadeRafRef = useRef<(() => void) | null>(null);

  const isFadingInRef = useRef<boolean>(false);
  const isFadingOutRef = useRef<boolean>(false);
  const isCrossfadingOutRef = useRef<boolean>(false);
  const isAudioOutputMutedRef = useRef<boolean>(isAudioOutputMuted);
  const isYouTubeTrackRef = useRef<boolean>(false);
  const masterVolumeRef = useRef<number>(audioConfig.masterVolume);
  const lastAudioCommandRef = useRef(lastAudioCommand);
  const notifyAudioTrackEndedRef = useRef(notifyAudioTrackEnded);
  const lastYtStartedKeyRef = useRef<string>('');
  isAudioOutputMutedRef.current = isAudioOutputMuted;
  masterVolumeRef.current = audioConfig.masterVolume;
  lastAudioCommandRef.current = lastAudioCommand;
  notifyAudioTrackEndedRef.current = notifyAudioTrackEnded;

  const roundTriggeredRef = useRef<boolean>(false);
  const pistolRoundKeyRef = useRef<string | null>(null);

  const [isFadingIn, setIsFadingIn] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [isCrossfadingOut, setIsCrossfadingOut] = useState(false);
  const [isStingerVisible, setIsStingerVisible] = useState(false);
  const [stingerKind, setStingerKind] = useState<'VIDEO' | 'BUILTIN'>('VIDEO');
  const [activeStingerPlayId, setActiveStingerPlayId] = useState('');
  const [isFaceOffVisible, setIsFaceOffVisible] = useState(false);
  const [isFaceOffExiting, setIsFaceOffExiting] = useState(false);
  const [isGameonVisible, setIsGameonVisible] = useState(false);
  const [faceOffChromaOverride, setFaceOffChromaOverride] = useState<ChromaKeyConfig | undefined>(
    undefined,
  );
  const [isAutoplayBlocked, setIsAutoplayBlocked] = useState(false);

  const isTimeoutPlaybackPermitted = shouldPermitHudTimeoutPlayback({
    timeoutIsActive: timeoutState.isActive,
    timeoutCallingSide: timeoutState.callingSide,
    phaseCountdownType: live.round.phaseCountdownType,
    roundPhase: live.round.phase,
    activeScene,
    lastAudioCommand,
  });

  const resolvedTrackMeta = currentTrack
    ? resolveMusicTrackMetadata(currentTrack)
    : {
        trackName: lastAudioCommand?.trackName ?? '',
        trackAuthor: lastAudioCommand?.trackAuthor ?? '',
      };

  const isYouTubeTrack = Boolean(currentTrack?.youtubeId);
  isYouTubeTrackRef.current = isYouTubeTrack;
  const pendingAudioRetryRef = useRef<boolean>(false);
  const pendingFadeInMsRef = useRef<number>(AUTO_FADE_IN_DURATION_MS);
  const pendingStingerVideoRetryRef = useRef<boolean>(false);

  const getActiveAudioEl = useCallback((): HTMLAudioElement | null => {
    return activeDeckRef.current === 'A' ? deckARef.current : deckBRef.current;
  }, []);

  const getOutgoingAudioEl = useCallback((): HTMLAudioElement | null => {
    return activeDeckRef.current === 'A' ? deckBRef.current : deckARef.current;
  }, []);

  const cancelActiveFadeIn = useCallback(() => {
    if (fadeInRafRef.current !== null) {
      fadeInRafRef.current();
      fadeInRafRef.current = null;
    }
    if (isFadingInRef.current) {
      isFadingInRef.current = false;
      setIsFadingIn(false);
    }
  }, []);

  const cancelActiveFadeOut = useCallback(() => {
    if (fadeOutRafRef.current !== null) {
      fadeOutRafRef.current();
      fadeOutRafRef.current = null;
    }
    if (isFadingOutRef.current) {
      isFadingOutRef.current = false;
      setIsFadingOut(false);
    }
  }, []);

  const cancelOutgoingCrossfade = useCallback((pauseOutgoing = true) => {
    if (crossfadeOutRafRef.current !== null) {
      crossfadeOutRafRef.current();
      crossfadeOutRafRef.current = null;
    }
    if (isCrossfadingOutRef.current) {
      isCrossfadingOutRef.current = false;
      setIsCrossfadingOut(false);
    }
    if (pauseOutgoing) {
      const outgoing = getOutgoingAudioEl();
      if (outgoing) {
        outgoing.pause();
        outgoing.volume = 0;
      }
    }
  }, [getOutgoingAudioEl]);

  const cancelYtFadeIn = useCallback(() => {
    if (ytFadeInRafRef.current !== null) {
      ytFadeInRafRef.current();
      ytFadeInRafRef.current = null;
    }
  }, []);

  const cancelStingerFadeOut = useCallback(() => {
    if (stingerFadeRafRef.current !== null) {
      stingerFadeRafRef.current();
      stingerFadeRafRef.current = null;
    }
  }, []);

  // Cancel any in-flight fade animations on unmount only
  useEffect(() => {
    return () => {
      if (fadeInRafRef.current !== null) {
        fadeInRafRef.current();
        fadeInRafRef.current = null;
      }
      if (fadeOutRafRef.current !== null) {
        fadeOutRafRef.current();
        fadeOutRafRef.current = null;
      }
      if (crossfadeOutRafRef.current !== null) {
        crossfadeOutRafRef.current();
        crossfadeOutRafRef.current = null;
      }
      if (ytFadeInRafRef.current !== null) {
        ytFadeInRafRef.current();
        ytFadeInRafRef.current = null;
      }
      if (stingerFadeRafRef.current !== null) {
        stingerFadeRafRef.current();
        stingerFadeRafRef.current = null;
      }
      if (stingerGifTimerRef.current !== null) {
        stingerGifTimerRef.current();
        stingerGifTimerRef.current = null;
      }
      if (faceOffTimelineRafRef.current !== null) {
        faceOffTimelineRafRef.current();
        faceOffTimelineRafRef.current = null;
      }
      if (faceOffExitTimerRef.current !== null) {
        faceOffExitTimerRef.current();
        faceOffExitTimerRef.current = null;
      }
      if (faceOffFinishTimerRef.current !== null) {
        faceOffFinishTimerRef.current();
        faceOffFinishTimerRef.current = null;
      }
    };
  }, []);

  const startEaseOutFadeIn = useCallback(
    (el: HTMLAudioElement, durationMs = AUTO_FADE_IN_DURATION_MS) => {
      cancelActiveFadeIn();
      cancelActiveFadeOut();

      const safeDurationMs = Math.max(150, durationMs);
      isFadingInRef.current = true;
      setIsFadingIn(true);
      el.muted = false;
      el.volume = 0;

      const startMs = performance.now();
      const stepIn = () => {
        if (!isFadingInRef.current || isAudioOutputMutedRef.current) {
          if (fadeInRafRef.current) {
            fadeInRafRef.current();
            fadeInRafRef.current = null;
          }
          return;
        }
        const progress = Math.min(1, (performance.now() - startMs) / safeDurationMs);
        el.volume = computeEaseOutFadeInVolume(progress, masterVolumeRef.current);
        if (progress >= 1) {
          if (fadeInRafRef.current) {
            fadeInRafRef.current();
            fadeInRafRef.current = null;
          }
          isFadingInRef.current = false;
          setIsFadingIn(false);
          el.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
        }
      };

      fadeInRafRef.current = subscribeUnthrottledInterval(stepIn, 33);
    },
    [cancelActiveFadeIn, cancelActiveFadeOut],
  );

  const startOutgoingCrossfadeOut = useCallback(
    (outgoingEl: HTMLAudioElement, durationMs = AUTO_CROSSFADE_OUT_DURATION_MS) => {
      if (crossfadeOutRafRef.current !== null) {
        crossfadeOutRafRef.current();
        crossfadeOutRafRef.current = null;
      }
      if (outgoingEl.paused || outgoingEl.volume <= 0.001) {
        outgoingEl.pause();
        outgoingEl.volume = 0;
        isCrossfadingOutRef.current = false;
        setIsCrossfadingOut(false);
        return;
      }

      const safeDurationMs = Math.max(400, durationMs);
      const startVol = outgoingEl.volume;
      const startMs = performance.now();
      isCrossfadingOutRef.current = true;
      setIsCrossfadingOut(true);

      const stepOut = () => {
        if (!isCrossfadingOutRef.current || isAudioOutputMutedRef.current) {
          if (crossfadeOutRafRef.current) {
            crossfadeOutRafRef.current();
            crossfadeOutRafRef.current = null;
          }
          outgoingEl.pause();
          outgoingEl.volume = 0;
          return;
        }
        const progress = Math.min(1, (performance.now() - startMs) / safeDurationMs);
        outgoingEl.volume = Math.max(0, startVol * (1 - progress));
        if (progress >= 1) {
          if (crossfadeOutRafRef.current) {
            crossfadeOutRafRef.current();
            crossfadeOutRafRef.current = null;
          }
          isCrossfadingOutRef.current = false;
          setIsCrossfadingOut(false);
          outgoingEl.pause();
          outgoingEl.volume = 0;
        }
      };

      crossfadeOutRafRef.current = subscribeUnthrottledInterval(stepOut, 33);
    },
    [],
  );

  const playMediaWithUnmuteRecovery = useCallback(
    (
      el: HTMLMediaElement | null,
      targetVol: number,
      muted: boolean,
      pendingRef: React.MutableRefObject<boolean>,
      onPlaybackStarted?: () => void,
    ) => {
      if (!el) return;
      const safeVol = Math.max(0, Math.min(1, targetVol));
      el.dataset.playInFlight = 'true';
      el.muted = muted;
      el.volume = muted ? 0 : safeVol;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          el.dataset.playInFlight = 'false';
          pendingRef.current = false;
          setIsAutoplayBlocked(false);
          onPlaybackStarted?.();
        }).catch(() => {
          if (!muted) {
            // Try muted start -> immediate unmute for strict Chromium policies
            el.muted = true;
            el.play()
              .then(() => {
                el.muted = false;
                el.volume = safeVol;
                el.dataset.playInFlight = 'false';
                if (el.paused) {
                  pendingRef.current = true;
                  setIsAutoplayBlocked(true);
                  return;
                }
                pendingRef.current = false;
                setIsAutoplayBlocked(false);
                onPlaybackStarted?.();
              })
              .catch(() => {
                el.dataset.playInFlight = 'false';
                pendingRef.current = true;
                setIsAutoplayBlocked(true);
              });
          } else {
            el.dataset.playInFlight = 'false';
            pendingRef.current = true;
          }
        });
      } else {
        el.dataset.playInFlight = 'false';
        pendingRef.current = false;
        onPlaybackStarted?.();
      }
    },
    [],
  );

  /**
   * Starts a native audio track with a swift 1.2s ease-out fade-in from 0% volume.
   * If a different track is currently playing on the active deck, rotates decks so the
   * outgoing track smoothly crossfades out over 1.5s–2.0s while the incoming track fades in.
   */
  const startTrackWithFadeInAndCrossfade = useCallback(
    (params: {
      trackId: string;
      trackUrl: string;
      fadeInDurationMs?: number;
      crossfadeOutDurationMs?: number;
      restartIfSame?: boolean;
    }) => {
      if (isAudioOutputMutedRef.current || !params.trackUrl) return;

      const fadeInMs = Math.max(200, params.fadeInDurationMs ?? AUTO_FADE_IN_DURATION_MS);
      const crossfadeMs = Math.max(
        400,
        params.crossfadeOutDurationMs ?? AUTO_CROSSFADE_OUT_DURATION_MS,
      );
      pendingFadeInMsRef.current = fadeInMs;

      const currentActiveEl = getActiveAudioEl();
      if (!currentActiveEl) return;

      const isSameTrack =
        currentActiveEl.dataset.trackId === params.trackId &&
        currentActiveEl.dataset.trackUrl === params.trackUrl;
      const wasActivelyPlaying =
        !currentActiveEl.paused &&
        Boolean(currentActiveEl.dataset.trackUrl) &&
        currentActiveEl.volume > 0.001;

      if (isSameTrack && !params.restartIfSame && (!currentActiveEl.paused || isFadingInRef.current)) {
        return;
      }

      let targetEl = currentActiveEl;

      // True dual-deck crossfade when switching from an actively playing track to a different track
      if (wasActivelyPlaying && !isSameTrack) {
        // Stop any older crossfade on the alternate deck before repurposing it as the incoming deck
        cancelOutgoingCrossfade(true);
        cancelActiveFadeIn();
        cancelActiveFadeOut();

        const outgoingEl = currentActiveEl;
        const nextDeck: 'A' | 'B' = activeDeckRef.current === 'A' ? 'B' : 'A';
        activeDeckRef.current = nextDeck;
        setActiveDeck(nextDeck);

        startOutgoingCrossfadeOut(outgoingEl, crossfadeMs);
        targetEl = nextDeck === 'A' ? deckARef.current ?? outgoingEl : deckBRef.current ?? outgoingEl;
      } else {
        cancelActiveFadeIn();
        cancelActiveFadeOut();
      }

      if (
        targetEl.dataset.trackId !== params.trackId ||
        targetEl.dataset.trackUrl !== params.trackUrl
      ) {
        targetEl.src = params.trackUrl;
        targetEl.dataset.trackId = params.trackId;
        targetEl.dataset.trackUrl = params.trackUrl;
        targetEl.dataset.fallbackRetried = 'false';
        targetEl.load();
      }

      try {
        targetEl.currentTime = 0;
      } catch {
        // Ignore seek errors before metadata loads
      }

      // Start at 0% volume and smoothly ramp via 1.2s ease-out fade-in once playback starts
      playMediaWithUnmuteRecovery(targetEl, 0, false, pendingAudioRetryRef, () => {
        if (!isAudioOutputMutedRef.current && getActiveAudioEl() === targetEl) {
          startEaseOutFadeIn(targetEl, fadeInMs);
        }
      });
    },
    [
      getActiveAudioEl,
      cancelOutgoingCrossfade,
      cancelActiveFadeIn,
      cancelActiveFadeOut,
      startOutgoingCrossfadeOut,
      playMediaWithUnmuteRecovery,
      startEaseOutFadeIn,
    ],
  );

  const attemptAudioPlay = useCallback(() => {
    const audio = getActiveAudioEl();
    if (!audio || isAudioOutputMuted || !audioConfig.isPlaying || isYouTubeTrack || !currentTrack) {
      return;
    }
    if (!audio.paused || audio.dataset.playInFlight === 'true') return;
    playMediaWithUnmuteRecovery(audio, 0, false, pendingAudioRetryRef, () => {
      if (!isAudioOutputMutedRef.current && getActiveAudioEl() === audio) {
        startEaseOutFadeIn(audio, pendingFadeInMsRef.current || AUTO_FADE_IN_DURATION_MS);
      }
    });
  }, [
    getActiveAudioEl,
    isAudioOutputMuted,
    audioConfig.isPlaying,
    isYouTubeTrack,
    currentTrack,
    playMediaWithUnmuteRecovery,
    startEaseOutFadeIn,
  ]);

  // 1. Sync native <audio> playback, source, local-preview mute, and master volume
  useEffect(() => {
    const audio = getActiveAudioEl();
    const outgoing = getOutgoingAudioEl();
    if (!audio) return;

    if (isAudioOutputMuted || isYouTubeTrack) {
      cancelActiveFadeIn();
      cancelActiveFadeOut();
      cancelOutgoingCrossfade(true);
      audio.muted = true;
      audio.pause();
      if (outgoing) {
        outgoing.muted = true;
        outgoing.pause();
      }
      pendingAudioRetryRef.current = false;
      return;
    }

    audio.muted = false;
    if (!isFadingOutRef.current && !isFadingInRef.current) {
      audio.volume = Math.max(0, Math.min(1, audioConfig.masterVolume));
    }

    if (!currentTrack || !audioConfig.isPlaying) {
      cancelActiveFadeIn();
      cancelActiveFadeOut();
      cancelOutgoingCrossfade(true);
      audio.pause();
      pendingAudioRetryRef.current = false;
      return;
    }

    // START_ROUND tracks are one-shot cues started exclusively by explicit PLAY_TRACK commands
    // (post-timeout freezetime handoff or manual Audio Deck trigger). Never start or replay them
    // from passive state syncs such as Broadcast Scene switches.
    if (currentTrack.category === 'START_ROUND' || audioConfig.activeCategory === 'START_ROUND') {
      return;
    }

    // Timeout music (timeout01..03 / TACTICAL_TIMEOUT) is strictly ONLY used for active tactical timeouts
    // (and their post-timeout freezetime tail). Never start or keep playing them on non-timeout states.
    if (
      (currentTrack.category === 'TACTICAL_TIMEOUT' ||
        audioConfig.activeCategory === 'TACTICAL_TIMEOUT' ||
        isTimeoutMusicTrack(currentTrack)) &&
      !isTimeoutPlaybackPermitted
    ) {
      cancelActiveFadeIn();
      cancelActiveFadeOut();
      cancelOutgoingCrossfade(true);
      audio.pause();
      pendingAudioRetryRef.current = false;
      return;
    }

    // If an explicit PLAY_TRACK WebSocket command arrived on this render, defer to Effect #2 so
    // it starts the track once with its exact fade/crossfade timings instead of double-starting play().
    if (
      lastAudioCommand &&
      lastAudioCommand.type === 'PLAY_TRACK' &&
      lastAudioCommand.triggeredAtMs !== lastCommandTsRef.current
    ) {
      return;
    }

    const isDifferentTrack =
      audio.dataset.trackId !== currentTrack.id || audio.dataset.trackUrl !== currentTrack.url;

    if (isDifferentTrack) {
      startTrackWithFadeInAndCrossfade({
        trackId: currentTrack.id,
        trackUrl: currentTrack.url,
        fadeInDurationMs: AUTO_FADE_IN_DURATION_MS,
        crossfadeOutDurationMs: AUTO_CROSSFADE_OUT_DURATION_MS,
        restartIfSame: false,
      });
      return;
    }

    if (!isFadingOutRef.current && audio.paused) {
      attemptAudioPlay();
    }
  }, [
    getActiveAudioEl,
    getOutgoingAudioEl,
    isAudioOutputMuted,
    currentTrack,
    isYouTubeTrack,
    audioConfig.activeCategory,
    audioConfig.isPlaying,
    audioConfig.masterVolume,
    isTimeoutPlaybackPermitted,
    lastAudioCommand,
    attemptAudioPlay,
    cancelActiveFadeIn,
    cancelActiveFadeOut,
    cancelOutgoingCrossfade,
    startTrackWithFadeInAndCrossfade,
  ]);

  // 2. React instantaneously to WebSocket BroadcastAudioCommand events (PLAY_TRACK / FADE_OUT_STOP / STOP)
  useEffect(() => {
    if (!lastAudioCommand || lastAudioCommand.triggeredAtMs === lastCommandTsRef.current) {
      return;
    }
    lastCommandTsRef.current = lastAudioCommand.triggeredAtMs;

    if (lastAudioCommand.type === 'PLAY_TRACK') {
      if (isAudioOutputMuted) return;

      const targetUrl = lastAudioCommand.trackUrl ?? currentTrack?.url ?? '';
      const targetId = lastAudioCommand.trackId ?? currentTrack?.id ?? '';

      if (targetUrl && !lastAudioCommand.youtubeId) {
        startTrackWithFadeInAndCrossfade({
          trackId: targetId,
          trackUrl: targetUrl,
          fadeInDurationMs: lastAudioCommand.fadeInDurationMs ?? AUTO_FADE_IN_DURATION_MS,
          crossfadeOutDurationMs:
            lastAudioCommand.crossfadeOutDurationMs ?? AUTO_CROSSFADE_OUT_DURATION_MS,
          restartIfSame: true,
        });
      }
      return;
    }

    if (lastAudioCommand.type === 'FADE_OUT_STOP') {
      const fadeNonce = lastAudioCommand.fadeOutNonce ?? lastAudioCommand.triggeredAtMs;
      const fadeDurationMs = Math.max(
        200,
        lastAudioCommand.fadeDurationMs ?? AUTO_TIMEOUT_FADEOUT_DURATION_MS,
      );
      if (fadeNonce && fadeNonce !== lastFadeNonceRef.current && !isAudioOutputMutedRef.current) {
        lastFadeNonceRef.current = fadeNonce;
        cancelActiveFadeIn();
        cancelActiveFadeOut();
        cancelYtFadeIn();
        const audio = getActiveAudioEl();
        if (audio && !audio.paused) {
          isFadingOutRef.current = true;
          setIsFadingOut(true);
          const startVol = audio.volume;
          const startMs = performance.now();
          const step = () => {
            if (!isFadingOutRef.current) {
              if (fadeOutRafRef.current) {
                fadeOutRafRef.current();
                fadeOutRafRef.current = null;
              }
              return;
            }
            const progress = Math.min(1, (performance.now() - startMs) / fadeDurationMs);
            // Smooth ease-out curve for click-free 0.5s fade out
            const gain = Math.pow(1 - progress, 2);
            audio.volume = Math.max(0, startVol * gain);
            if (progress >= 1) {
              if (fadeOutRafRef.current) {
                fadeOutRafRef.current();
                fadeOutRafRef.current = null;
              }
              isFadingOutRef.current = false;
              setIsFadingOut(false);
              audio.pause();
              audio.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
            }
          };
          fadeOutRafRef.current = subscribeUnthrottledInterval(step, 16);
        }
      }
      return;
    }

    if (lastAudioCommand.type === 'STOP') {
      cancelActiveFadeIn();
      cancelActiveFadeOut();
      cancelOutgoingCrossfade(true);
      const audio = getActiveAudioEl();
      if (audio) {
        audio.pause();
      }
    }
  }, [
    lastAudioCommand,
    isAudioOutputMuted,
    currentTrack,
    getActiveAudioEl,
    cancelActiveFadeIn,
    cancelActiveFadeOut,
    cancelOutgoingCrossfade,
    cancelYtFadeIn,
    startTrackWithFadeInAndCrossfade,
  ]);

  // Retry audio playback cleanly on focus, visibility, or user gesture if browser initially gated autoplay
  useEffect(() => {
    if (isAudioOutputMuted) return;
    const handleUnlock = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => {});
          }
          void ctx.close().catch(() => {});
        }
      } catch {
        // Ignore AudioContext availability issues
      }

      if (pendingAudioRetryRef.current && audioConfig.isPlaying && currentTrack) {
        attemptAudioPlay();
      }
      if (pendingStingerVideoRetryRef.current && stingerVideoRef.current) {
        playMediaWithUnmuteRecovery(
          stingerVideoRef.current,
          masterVolumeRef.current,
          !audioConfig.stingerHasAudio,
          pendingStingerVideoRetryRef,
        );
      }
    };
    window.addEventListener('pointerdown', handleUnlock);
    window.addEventListener('keydown', handleUnlock);
    window.addEventListener('focus', handleUnlock);
    document.addEventListener('visibilitychange', handleUnlock);
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
      window.removeEventListener('focus', handleUnlock);
      document.removeEventListener('visibilitychange', handleUnlock);
    };
  }, [
    isAudioOutputMuted,
    audioConfig.isPlaying,
    audioConfig.stingerHasAudio,
    currentTrack,
    attemptAudioPlay,
    playMediaWithUnmuteRecovery,
  ]);

  // Sync YouTube audio volume/commands via postMessage with swift 1.2s ease-out fade-in
  useEffect(() => {
    if (isAudioOutputMuted || !isYouTubeTrack) {
      cancelYtFadeIn();
      lastYtStartedKeyRef.current = '';
      return;
    }
    const frame = ytAudioFrameRef.current;
    if (!frame?.contentWindow) return;

    const ytKey = `${currentTrack?.id ?? ''}:${currentTrack?.youtubeId ?? ''}`;

    if (audioConfig.isPlaying) {
      const isFreshStart = lastYtStartedKeyRef.current !== ytKey;
      if (isFreshStart) {
        lastYtStartedKeyRef.current = ytKey;
        cancelYtFadeIn();
        frame.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: 'setVolume', args: [0] }),
          '*',
        );
        frame.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
          '*',
        );
        const startMs = performance.now();
        const stepYtIn = () => {
          if (isFadingOutRef.current || isAudioOutputMutedRef.current) {
            if (ytFadeInRafRef.current) {
              ytFadeInRafRef.current();
              ytFadeInRafRef.current = null;
            }
            return;
          }
          const progress = Math.min(1, (performance.now() - startMs) / AUTO_FADE_IN_DURATION_MS);
          const pct = Math.round(
            computeEaseOutFadeInVolume(progress, masterVolumeRef.current) * 100,
          );
          ytAudioFrameRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: 'command', func: 'setVolume', args: [pct] }),
            '*',
          );
          if (progress >= 1 && ytFadeInRafRef.current) {
            ytFadeInRafRef.current();
            ytFadeInRafRef.current = null;
          }
        };
        ytFadeInRafRef.current = subscribeUnthrottledInterval(stepYtIn, 40);
      } else if (!isFadingOutRef.current && ytFadeInRafRef.current === null) {
        const volumePercent = Math.round(audioConfig.masterVolume * 100);
        frame.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: 'setVolume', args: [volumePercent] }),
          '*',
        );
      }
    } else {
      cancelYtFadeIn();
      lastYtStartedKeyRef.current = '';
      frame.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
        '*',
      );
    }
  }, [
    isAudioOutputMuted,
    isYouTubeTrack,
    currentTrack?.id,
    currentTrack?.youtubeId,
    audioConfig.isPlaying,
    audioConfig.masterVolume,
    cancelYtFadeIn,
  ]);

  // 3. Smooth volume Fade Out & Stop when fadeOutNonce updates (manual Fade Out 2s or automatic timeout/pre-match end)
  useEffect(() => {
    if (audioConfig.fadeOutNonce === 0 || audioConfig.fadeOutNonce === lastFadeNonceRef.current) {
      return;
    }
    lastFadeNonceRef.current = audioConfig.fadeOutNonce;
    cancelActiveFadeIn();
    cancelActiveFadeOut();
    cancelYtFadeIn();

    // Muted local previews must stay completely passive and never mutate server playback state.
    if (isAudioOutputMutedRef.current) {
      return;
    }

    const cmd = lastAudioCommandRef.current;
    const fadeDurationMs = Math.max(
      200,
      cmd?.type === 'FADE_OUT_STOP' && cmd.fadeDurationMs
        ? cmd.fadeDurationMs
        : AUTO_TIMEOUT_FADEOUT_DURATION_MS,
    );

    const audio = getActiveAudioEl();
    const ytFrame = ytAudioFrameRef.current;

    if (isYouTubeTrackRef.current && ytFrame?.contentWindow) {
      isFadingOutRef.current = true;
      setIsFadingOut(true);
      const startVolPct = Math.round(Math.max(0, Math.min(1, masterVolumeRef.current)) * 100);
      const startMs = performance.now();

      const stepYt = () => {
        if (!isFadingOutRef.current) {
          if (fadeOutRafRef.current) {
            fadeOutRafRef.current();
            fadeOutRafRef.current = null;
          }
          return;
        }
        const progress = Math.min(1, (performance.now() - startMs) / fadeDurationMs);
        const nextPct = Math.max(0, Math.round(startVolPct * Math.pow(1 - progress, 2)));
        ytFrame.contentWindow?.postMessage(
          JSON.stringify({ event: 'command', func: 'setVolume', args: [nextPct] }),
          '*',
        );
        if (progress >= 1) {
          if (fadeOutRafRef.current) {
            fadeOutRafRef.current();
            fadeOutRafRef.current = null;
          }
          isFadingOutRef.current = false;
          setIsFadingOut(false);
          ytFrame.contentWindow?.postMessage(
            JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
            '*',
          );
          ytFrame.contentWindow?.postMessage(
            JSON.stringify({ event: 'command', func: 'setVolume', args: [startVolPct] }),
            '*',
          );
        }
      };

      fadeOutRafRef.current = subscribeUnthrottledInterval(stepYt, 16);
      return;
    }

    if (!audio || audio.paused) {
      return;
    }

    isFadingOutRef.current = true;
    setIsFadingOut(true);
    const startVol = audio.volume;
    const startMs = performance.now();

    const step = () => {
      if (!isFadingOutRef.current) {
        if (fadeOutRafRef.current) {
          fadeOutRafRef.current();
          fadeOutRafRef.current = null;
        }
        return;
      }
      const progress = Math.min(1, (performance.now() - startMs) / fadeDurationMs);
      audio.volume = Math.max(0, startVol * Math.pow(1 - progress, 2));
      if (progress >= 1) {
        if (fadeOutRafRef.current) {
          fadeOutRafRef.current();
          fadeOutRafRef.current = null;
        }
        isFadingOutRef.current = false;
        setIsFadingOut(false);
        audio.pause();
        audio.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
      }
    };

    fadeOutRafRef.current = subscribeUnthrottledInterval(step, 16);
  }, [
    audioConfig.fadeOutNonce,
    getActiveAudioEl,
    cancelActiveFadeIn,
    cancelActiveFadeOut,
    cancelYtFadeIn,
  ]);

  // 4. Reset per-round trigger guards outside freezetime / Round 1
  useEffect(() => {
    if (live.map.round !== 0 || live.round.phase !== 'freezetime') {
      roundTriggeredRef.current = false;
    }
    if (live.round.phase !== 'freezetime') {
      pistolRoundKeyRef.current = null;
    }
  }, [live.map.round, live.round.phase]);

  const clearFaceOffTimersAndRaf = useCallback(() => {
    if (faceOffTimelineRafRef.current !== null) {
      faceOffTimelineRafRef.current();
      faceOffTimelineRafRef.current = null;
    }
    if (faceOffExitTimerRef.current !== null) {
      faceOffExitTimerRef.current();
      faceOffExitTimerRef.current = null;
    }
    if (faceOffFinishTimerRef.current !== null) {
      faceOffFinishTimerRef.current();
      faceOffFinishTimerRef.current = null;
    }
  }, []);

  const resetFaceOffVisualAndMedia = useCallback(
    (pauseAudio = true) => {
      clearFaceOffTimersAndRaf();
      faceOffTimelineRef.current = createInitialFaceOffTimelineState();
      setIsFaceOffVisible(false);
      setIsFaceOffExiting(false);
      setIsGameonVisible(false);
      setIsStingerVisible(false);

      const gameonEl = gameonVideoRef.current;
      if (gameonEl) {
        gameonEl.pause();
        try {
          gameonEl.currentTime = 0;
        } catch {
          // Ignore seek errors before metadata loads
        }
      }

      if (pauseAudio) {
        const audioEl = faceOffAudioRef.current;
        if (audioEl) {
          audioEl.pause();
          try {
            audioEl.currentTime = 0;
          } catch {
            // Ignore seek errors before metadata loads
          }
          audioEl.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
        }
      }
    },
    [clearFaceOffTimersAndRaf],
  );

  // Sync Face-Off /stinger.mp3 audio mute & volume dynamically when Director settings change
  useEffect(() => {
    const audioEl = faceOffAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = isAudioOutputMuted;
    if (faceOffTimelineRef.current.isActive && stingerFadeRafRef.current === null) {
      audioEl.volume = isAudioOutputMuted ? 0 : Math.max(0, Math.min(1, audioConfig.masterVolume));
    }
  }, [isAudioOutputMuted, audioConfig.masterVolume]);

  // Start /GAMEON.mp4 from t = 0.0s immediately when Face-Off timeline reaches 16.0s
  useEffect(() => {
    if (!isGameonVisible) return;
    const kickVideo = () => {
      const videoEl = gameonVideoRef.current;
      if (!videoEl) return;
      try {
        videoEl.currentTime = 0;
      } catch {
        // Seek will apply on loadedmetadata
      }
      videoEl.muted = true;
      videoEl.volume = 0;
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          gameonVideoErrorRef.current = true;
        });
      }
    };
    return scheduleUnthrottledTimeout(kickVideo, 16);
  }, [isGameonVisible, activeStingerPlayId]);

  const startFaceOffTimelineLoop = useCallback(() => {
    clearFaceOffTimersAndRaf();

    const stepTimeline = () => {
      const state = faceOffTimelineRef.current;
      if (!state.isActive) {
        if (faceOffTimelineRafRef.current) {
          faceOffTimelineRafRef.current();
          faceOffTimelineRafRef.current = null;
        }
        return;
      }

      const nowMs = performance.now();
      const elapsedWallMs = Math.max(0, nowMs - faceOffStartedAtPerfMsRef.current);
      const audioEl = faceOffAudioRef.current;
      const videoEl = gameonVideoRef.current;

      const audioTimeSec = audioEl ? audioEl.currentTime : 0;
      const isAudioStalled =
        !audioEl ||
        Boolean(audioEl.error) ||
        faceOffAudioErrorRef.current ||
        (elapsedWallMs > 900 &&
          audioEl.paused &&
          audioTimeSec <= faceOffStartOffsetSecRef.current + 0.04);

      const gameonElapsedMs =
        faceOffGameonStartedAtPerfMsRef.current > 0
          ? Math.max(0, nowMs - faceOffGameonStartedAtPerfMsRef.current)
          : 0;
      const videoTimeSec = videoEl ? videoEl.currentTime : 0;
      const isVideoStalled =
        state.hasTriggeredGameon &&
        (!videoEl ||
          Boolean(videoEl.error) ||
          gameonVideoErrorRef.current ||
          (gameonElapsedMs > 900 && videoEl.paused && videoTimeSec <= 0.04));

      const decision = evaluateFaceOffStingerTimelineTick(state, {
        stingerAudioTimeSec: audioTimeSec,
        stingerAudioEnded: Boolean(audioEl?.ended || faceOffAudioEndedRef.current),
        stingerAudioError: Boolean(audioEl?.error || faceOffAudioErrorRef.current),
        stingerAudioStalled: isAudioStalled,
        gameonVideoTimeSec: videoTimeSec,
        gameonVideoEnded: Boolean(videoEl?.ended || gameonVideoEndedRef.current),
        gameonVideoError: Boolean(videoEl?.error || gameonVideoErrorRef.current),
        gameonVideoStalled: isVideoStalled,
        elapsedWallMs,
        nowMs,
        startOffsetSec: faceOffStartOffsetSecRef.current,
      });

      if (decision.shouldTriggerGameon) {
        faceOffGameonStartedAtPerfMsRef.current = nowMs;
        faceOffTimelineRef.current = {
          ...faceOffTimelineRef.current,
          hasTriggeredGameon: true,
          isGameonVisible: true,
          gameonTriggeredAtAudioSec: decision.effectiveTimelineSec,
        };
        setIsGameonVisible(true);
      }

      if (decision.shouldTriggerFaceOffExit) {
        faceOffTimelineRef.current = {
          ...faceOffTimelineRef.current,
          hasTriggeredFaceOffExit: true,
          faceOffExitStartedAtMs: nowMs,
        };
        setIsFaceOffExiting(true);

        if (faceOffExitTimerRef.current !== null) {
          faceOffExitTimerRef.current();
        }
        faceOffExitTimerRef.current = scheduleUnthrottledTimeout(() => {
          faceOffExitTimerRef.current = null;
          faceOffTimelineRef.current = {
            ...faceOffTimelineRef.current,
            isFaceOffHidden: true,
          };
          setIsFaceOffVisible(false);
        }, FACE_OFF_STINGER_EXIT_DURATION_MS + 40);
      }

      if (decision.shouldHideFaceOffNow) {
        faceOffTimelineRef.current = {
          ...faceOffTimelineRef.current,
          isFaceOffHidden: true,
        };
        setIsFaceOffVisible(false);
      }

      if (decision.shouldFinishSession) {
        resetFaceOffVisualAndMedia(false);
        return;
      }
    };

    faceOffTimelineRafRef.current = subscribeUnthrottledInterval(stepTimeline, 33);
  }, [clearFaceOffTimersAndRaf, resetFaceOffVisualAndMedia]);

  const startStingerPlayback = useCallback(
    (
      overrideUrl?: string,
      overrideVolume?: number,
      playId?: string,
      preferredKind?: 'VIDEO' | 'BUILTIN',
      seekToSec = 0,
      chromaOverride?: ChromaKeyConfig,
    ) => {
      if (audioOnly) return;
      const targetUrl = (overrideUrl ?? audioConfig.stingerVideoUrl).trim();
      const hasValidCustomUrl = Boolean(targetUrl && !/^blob:/i.test(targetUrl));
      const resolvedKind: 'VIDEO' | 'BUILTIN' =
        preferredKind === 'BUILTIN' || !hasValidCustomUrl ? 'BUILTIN' : 'VIDEO';

      cancelStingerFadeOut();
      if (stingerGifTimerRef.current !== null) {
        stingerGifTimerRef.current();
        stingerGifTimerRef.current = null;
      }
      resetFaceOffVisualAndMedia(true);

      if (playId) setActiveStingerPlayId(playId);
      setStingerKind(resolvedKind);
      setIsStingerVisible(true);

      if (resolvedKind === 'BUILTIN') {
        const safeOffset = Math.max(0, Number.isFinite(seekToSec) ? seekToSec : 0);
        faceOffStartOffsetSecRef.current = safeOffset;
        faceOffPendingSeekSecRef.current = safeOffset;
        faceOffStartedAtPerfMsRef.current = performance.now();
        faceOffGameonStartedAtPerfMsRef.current = 0;
        faceOffAudioErrorRef.current = false;
        faceOffAudioEndedRef.current = false;
        gameonVideoErrorRef.current = false;
        gameonVideoEndedRef.current = false;
        faceOffTimelineRef.current = {
          ...createInitialFaceOffTimelineState(),
          isActive: true,
        };
        setFaceOffChromaOverride(chromaOverride);
        setIsFaceOffVisible(true);
        setIsFaceOffExiting(false);
        setIsGameonVisible(false);

        const audioEl = faceOffAudioRef.current;
        if (audioEl) {
          audioEl.pause();
          const targetVol = Math.max(0, Math.min(1, overrideVolume ?? masterVolumeRef.current));
          audioEl.muted = isAudioOutputMutedRef.current;
          audioEl.volume = isAudioOutputMutedRef.current ? 0 : targetVol;
          try {
            if (audioEl.readyState >= 1) {
              audioEl.currentTime = safeOffset;
            }
          } catch {
            // Seek will apply inside onLoadedMetadata once audio metadata loads
          }
          const p = audioEl.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {
              if (!isAudioOutputMutedRef.current) {
                audioEl.muted = true;
                audioEl.volume = 0;
                audioEl.play().catch(() => {
                  faceOffAudioErrorRef.current = true;
                });
              }
            });
          }
        } else {
          faceOffAudioErrorRef.current = true;
        }

        startFaceOffTimelineLoop();
        return;
      }

      if (isCustomStingerGifUrl(targetUrl)) {
        const gifDurationMs = Math.max(
          500,
          Math.round((audioConfig.stingerDurationSec > 0 ? audioConfig.stingerDurationSec : 2.5) * 1000),
        );
        stingerGifTimerRef.current = scheduleUnthrottledTimeout(() => {
          stingerGifTimerRef.current = null;
          setIsStingerVisible(false);
        }, gifDurationMs);
        return;
      }

      scheduleUnthrottledTimeout(() => {
        const mediaEl = isAudioFileUrl(targetUrl) ? stingerAudioRef.current : stingerVideoRef.current;
        if (!mediaEl) return;
        mediaEl.currentTime = 0;
        const targetVol = overrideVolume ?? audioConfig.masterVolume;
        const shouldMuteMedia = isAudioOutputMuted || !audioConfig.stingerHasAudio;
        playMediaWithUnmuteRecovery(
          mediaEl,
          targetVol,
          shouldMuteMedia,
          pendingStingerVideoRetryRef,
        );
      }, 0);
    },
    [
      audioOnly,
      audioConfig.stingerVideoUrl,
      audioConfig.stingerDurationSec,
      audioConfig.stingerHasAudio,
      audioConfig.masterVolume,
      isAudioOutputMuted,
      cancelStingerFadeOut,
      resetFaceOffVisualAndMedia,
      startFaceOffTimelineLoop,
      playMediaWithUnmuteRecovery,
    ],
  );

  const stopOrFadeStingerAudio = useCallback(
    (fadeOut: boolean, fadeDurationMs = 600) => {
      cancelStingerFadeOut();
      if (stingerGifTimerRef.current !== null) {
        stingerGifTimerRef.current();
        stingerGifTimerRef.current = null;
      }
      const stingerVid = stingerVideoRef.current;
      const stingerAud = stingerAudioRef.current;
      const faceOffAud = faceOffAudioRef.current;

      if (!fadeOut) {
        if (stingerVid) {
          stingerVid.pause();
          stingerVid.currentTime = 0;
          stingerVid.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
        }
        if (stingerAud) {
          stingerAud.pause();
          stingerAud.currentTime = 0;
          stingerAud.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
        }
        resetFaceOffVisualAndMedia(true);
        return;
      }

      const startVidVol = stingerVid && !stingerVid.paused ? stingerVid.volume : 0;
      const startStingerAudVol = stingerAud && !stingerAud.paused ? stingerAud.volume : 0;
      const startFaceOffAudVol = faceOffAud && !faceOffAud.paused ? faceOffAud.volume : 0;
      const startMs = performance.now();

      const stepFade = () => {
        const progress = Math.min(1, (performance.now() - startMs) / Math.max(150, fadeDurationMs));
        if (stingerVid && !stingerVid.paused) {
          stingerVid.volume = Math.max(0, startVidVol * (1 - progress));
        }
        if (stingerAud && !stingerAud.paused) {
          stingerAud.volume = Math.max(0, startStingerAudVol * (1 - progress));
        }
        if (faceOffAud && !faceOffAud.paused) {
          faceOffAud.volume = Math.max(0, startFaceOffAudVol * (1 - progress));
        }
        if (progress >= 1) {
          if (stingerFadeRafRef.current) {
            stingerFadeRafRef.current();
            stingerFadeRafRef.current = null;
          }
          if (stingerVid) {
            stingerVid.pause();
            stingerVid.currentTime = 0;
            stingerVid.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
          }
          if (stingerAud) {
            stingerAud.pause();
            stingerAud.currentTime = 0;
            stingerAud.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
          }
          resetFaceOffVisualAndMedia(true);
        }
      };
      stingerFadeRafRef.current = subscribeUnthrottledInterval(stepFade, 33);
    },
    [cancelStingerFadeOut, resetFaceOffVisualAndMedia],
  );

  // Instantaneous BroadcastStingerCommand listener (supports VIDEO & synced BUILTIN Face-Off)
  useEffect(() => {
    if (!lastStingerCommand || lastStingerCommand.triggeredAtMs === lastStingerCmdTsRef.current) {
      return;
    }
    lastStingerCmdTsRef.current = lastStingerCommand.triggeredAtMs;

    if (lastStingerCommand.action === 'STOP') {
      stopOrFadeStingerAudio(false);
      return;
    }
    if (lastStingerCommand.action === 'FADE_OUT') {
      stopOrFadeStingerAudio(true, lastStingerCommand.fadeDurationMs ?? 600);
      return;
    }

    lastVideoCmdPlayTimeRef.current = Date.now();
    startStingerPlayback(
      lastStingerCommand.mediaUrl || undefined,
      lastStingerCommand.volume,
      lastStingerCommand.playId,
      lastStingerCommand.kind,
      lastStingerCommand.seekToSec ?? 0,
      lastStingerCommand.chromaKey,
    );
  }, [lastStingerCommand, startStingerPlayback, stopOrFadeStingerAudio]);

  // Manual trigger via nonce (deduped if already triggered by BroadcastStingerCommand within 400ms)
  useEffect(() => {
    if (
      audioConfig.stingerTriggerNonce === 0 ||
      audioConfig.stingerTriggerNonce === lastStingerNonceRef.current
    ) {
      return;
    }
    lastStingerNonceRef.current = audioConfig.stingerTriggerNonce;
    if (Date.now() - lastVideoCmdPlayTimeRef.current < 400) return;
    startStingerPlayback();
  }, [audioConfig.stingerTriggerNonce, startStingerPlayback]);

  // Freezetime Round-Start Auto-Stinger (strictly requires uploaded custom stinger file)
  useEffect(() => {
    const roundKey = `${live.map.round}:${live.map.ctScore + live.map.tScore}`;
    const alreadyForRound = pistolRoundKeyRef.current === roundKey;

    const modeToFire = evaluatePistolRoundStingerTrigger({
      pistolRoundAutoStinger: audioConfig.pistolRoundAutoStinger,
      mode: audioConfig.pistolRoundStingerMode,
      halftimeFormat: audioConfig.halftimeFormat,
      stingerVideoUrl: audioConfig.stingerVideoUrl,
      stingerDurationSec: audioConfig.stingerDurationSec,
      roundNumber: live.map.round,
      ctScore: live.map.ctScore,
      tScore: live.map.tScore,
      roundPhase: live.round.phase,
      phaseEndsInSec: live.round.phaseEndsInSec,
      alreadyTriggeredForRound: alreadyForRound,
    });

    if (modeToFire !== null) {
      pistolRoundKeyRef.current = roundKey;
      roundTriggeredRef.current = true;
      startStingerPlayback();
      return;
    }

    const shouldFireLegacy = shouldTriggerIntroStinger({
      stingerAutoSync: audioConfig.stingerAutoSync,
      stingerVideoUrl: audioConfig.stingerVideoUrl,
      stingerDurationSec: audioConfig.stingerDurationSec,
      roundNumber: live.map.round,
      roundPhase: live.round.phase,
      phaseEndsInSec: live.round.phaseEndsInSec,
      alreadyTriggeredForRound: roundTriggeredRef.current,
    });

    if (shouldFireLegacy) {
      roundTriggeredRef.current = true;
      startStingerPlayback();
    }
  }, [
    audioConfig.pistolRoundAutoStinger,
    audioConfig.pistolRoundStingerMode,
    audioConfig.halftimeFormat,
    audioConfig.stingerAutoSync,
    audioConfig.stingerVideoUrl,
    audioConfig.stingerDurationSec,
    live.map.round,
    live.map.ctScore,
    live.map.tScore,
    live.round.phase,
    live.round.phaseEndsInSec,
    startStingerPlayback,
  ]);

  const handleAudioEnded = (deck: 'A' | 'B') => {
    if (activeDeckRef.current !== deck) return;
    const audio = deck === 'A' ? deckARef.current : deckBRef.current;
    if (!audio || isAudioOutputMuted) return;
    const finishedTrackId = audio.dataset.trackId || currentTrack?.id || '';
    if (isFadingOutRef.current || !audioConfig.isPlaying) {
      cancelActiveFadeIn();
      cancelActiveFadeOut();
      audio.pause();
      audio.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
      notifyAudioTrackEndedRef.current(finishedTrackId, audioConfig.activeCategory);
      return;
    }
    if (audioConfig.activeCategory === 'START_ROUND' || currentTrack?.category === 'START_ROUND') {
      // One-shot Start Round cue finished naturally — clear playing state locally & on server so scene switches never replay it
      notifyAudioTrackEndedRef.current(finishedTrackId, 'START_ROUND');
      return;
    }
    if (
      (audioConfig.activeCategory === 'TACTICAL_TIMEOUT' ||
        currentTrack?.category === 'TACTICAL_TIMEOUT' ||
        isTimeoutMusicTrack(currentTrack)) &&
      !isTimeoutPlaybackPermitted
    ) {
      notifyAudioTrackEndedRef.current(finishedTrackId, 'TACTICAL_TIMEOUT');
      return;
    }
    const catTracks = audioConfig.tracks.filter(
      (t) =>
        t.category === audioConfig.activeCategory &&
        (audioConfig.activeCategory === 'TACTICAL_TIMEOUT' || !isTimeoutMusicTrack(t)),
    );
    if (catTracks.length <= 1 && audioConfig.loop) {
      audio.currentTime = 0;
      audio.volume = Math.max(0, Math.min(1, masterVolumeRef.current));
      audio.play().catch(() => {});
      return;
    }
    if (audioConfig.loop || audioConfig.shuffle) {
      playNextMusicTrack();
    } else {
      notifyAudioTrackEndedRef.current(finishedTrackId, audioConfig.activeCategory);
    }
  };

  const preloadStingerUrl =
    isObsMode &&
    !previewVisualOnly &&
    !audioOnly &&
    audioConfig.stingerVideoUrl &&
    !/^blob:/i.test(audioConfig.stingerVideoUrl)
      ? audioConfig.stingerVideoUrl
      : '';
  const preloadBrollUrl =
    isObsMode &&
    !previewVisualOnly &&
    !audioOnly &&
    branding.brollVideoUrl &&
    !/^blob:/i.test(branding.brollVideoUrl) &&
    !/youtube\.com|youtu\.be/i.test(branding.brollVideoUrl)
      ? branding.brollVideoUrl
      : '';

  const renderMusicDeckElement = (deck: 'A' | 'B') => {
    const isPrimary = activeDeck === deck;
    const ref = deck === 'A' ? deckARef : deckBRef;

    if (isPrimary) {
      return (
        <audio
          key={`music-deck-${deck}`}
          ref={ref}
          data-testid="hud-music-player"
          data-deck={deck}
          data-obs-mode={isObsMode ? 'true' : 'false'}
          data-local-muted={isAudioOutputMuted ? 'true' : 'false'}
          data-playing={audioConfig.isPlaying && !isAudioOutputMuted ? 'true' : 'false'}
          data-autoplay-blocked={isAutoplayBlocked ? 'true' : 'false'}
          data-category={audioConfig.activeCategory}
          data-current-track-id={currentTrack?.id ?? ''}
          data-track-name={resolvedTrackMeta.trackName}
          data-track-author={resolvedTrackMeta.trackAuthor}
          data-fading-in={isFadingIn ? 'true' : 'false'}
          data-fade-in-ms={String(AUTO_FADE_IN_DURATION_MS)}
          data-fading-out={isFadingOut ? 'true' : 'false'}
          data-crossfading={isCrossfadingOut ? 'true' : 'false'}
          data-last-reason={lastAudioCommand?.reason ?? ''}
          muted={isAudioOutputMuted}
          autoPlay={Boolean(
            !isAudioOutputMuted &&
              audioConfig.isPlaying &&
              currentTrack &&
              currentTrack.category !== 'START_ROUND' &&
              audioConfig.activeCategory !== 'START_ROUND' &&
              !isYouTubeTrack,
          )}
          onCanPlay={() => {
            const deckEl = deck === 'A' ? deckARef.current : deckBRef.current;
            if (
              activeDeckRef.current === deck &&
              !isAudioOutputMuted &&
              audioConfig.isPlaying &&
              currentTrack &&
              !isYouTubeTrack &&
              !isFadingOutRef.current &&
              !deckEl?.ended &&
              deckEl?.dataset.playInFlight !== 'true' &&
              ((currentTrack.category !== 'START_ROUND' &&
                audioConfig.activeCategory !== 'START_ROUND') ||
                pendingAudioRetryRef.current)
            ) {
              attemptAudioPlay();
            }
          }}
          onError={() => {
            const deckEl = deck === 'A' ? deckARef.current : deckBRef.current;
            if (
              !deckEl ||
              activeDeckRef.current !== deck ||
              isAudioOutputMuted ||
              !audioConfig.isPlaying ||
              isYouTubeTrack ||
              deckEl.dataset.fallbackRetried === 'true'
            ) {
              return;
            }
            const fallbackUrl = resolveBuiltInTimeoutFallbackUrl(
              currentTrack?.category ?? audioConfig.activeCategory,
              deckEl.dataset.trackUrl || currentTrack?.url,
              currentTrack?.fileName,
              currentTrack?.title,
            );
            if (!fallbackUrl || fallbackUrl === deckEl.dataset.trackUrl) {
              return;
            }
            deckEl.dataset.fallbackRetried = 'true';
            deckEl.dataset.trackUrl = fallbackUrl;
            deckEl.src = fallbackUrl;
            deckEl.load();
            playMediaWithUnmuteRecovery(deckEl, 0, false, pendingAudioRetryRef, () => {
              if (!isAudioOutputMutedRef.current && getActiveAudioEl() === deckEl) {
                startEaseOutFadeIn(deckEl, pendingFadeInMsRef.current || AUTO_FADE_IN_DURATION_MS);
              }
            });
          }}
          onEnded={() => handleAudioEnded(deck)}
          preload="auto"
        />
      );
    }

    return (
      <audio
        key={`music-deck-${deck}`}
        ref={ref}
        data-testid="hud-music-crossfade-player"
        data-deck={deck}
        data-crossfading={isCrossfadingOut ? 'true' : 'false'}
        muted={isAudioOutputMuted}
        preload="auto"
      />
    );
  };

  return (
    <>
      {!audioOnly && (
        <audio
          ref={faceOffAudioRef}
          src={FACE_OFF_STINGER_AUDIO_URL}
          data-testid="hud-faceoff-stinger-audio"
          preload="auto"
          muted={isAudioOutputMuted}
          onLoadedMetadata={(e) => {
            const targetSeek = faceOffPendingSeekSecRef.current;
            if (targetSeek > 0 && faceOffTimelineRef.current.isActive) {
              try {
                e.currentTarget.currentTime = targetSeek;
              } catch {
                // Ignore seek errors
              }
            }
          }}
          onEnded={() => {
            faceOffAudioEndedRef.current = true;
          }}
          onError={() => {
            faceOffAudioErrorRef.current = true;
          }}
        />
      )}

      {isObsMode && !previewVisualOnly && !audioOnly && (
        <video
          data-testid="obs-preload-gameon-video"
          src={FACE_OFF_GAMEON_VIDEO_URL}
          preload="metadata"
          muted
          playsInline
          aria-hidden="true"
          className="hidden"
        />
      )}

      {!previewVisualOnly && (
        <>
          {renderMusicDeckElement('A')}
          {renderMusicDeckElement('B')}
          {preloadStingerUrl && !isCustomStingerGifUrl(preloadStingerUrl) && (
            <video
              data-testid="obs-preload-stinger"
              src={preloadStingerUrl}
              preload="metadata"
              muted
              playsInline
              aria-hidden="true"
              className="hidden"
            />
          )}
          {preloadBrollUrl && (
            <video
              data-testid="obs-preload-broll"
              src={preloadBrollUrl}
              preload="metadata"
              muted
              playsInline
              aria-hidden="true"
              className="hidden"
            />
          )}
          {!isAudioOutputMuted && isYouTubeTrack && currentTrack?.youtubeId && (
            <iframe
              ref={ytAudioFrameRef}
              title="YouTube Audio Player"
              src={getYouTubeEmbedUrl(currentTrack.youtubeId, {
                autoplay: audioConfig.isPlaying,
                mute: false,
                loop: audioConfig.loop,
                controls: false,
              })}
              className="absolute -top-96 -left-96 w-1 h-1 opacity-0 pointer-events-none"
              allow="autoplay"
            />
          )}
        </>
      )}

      {!audioOnly &&
        isStingerVisible &&
        stingerKind === 'BUILTIN' && (
          <>
            {isFaceOffVisible && (
              <FaceOffBroadcastStinger
                key={activeStingerPlayId}
                playId={activeStingerPlayId}
                isExiting={isFaceOffExiting}
              />
            )}
            {isGameonVisible && (
              <div
                data-testid="hud-gameon-video-overlay"
                data-stinger-play-id={activeStingerPlayId}
                className="pointer-events-none absolute inset-0 z-[60] h-[1080px] w-[1920px] overflow-hidden bg-transparent"
              >
                <ChromaKeyVideoCanvas
                  videoRef={gameonVideoRef}
                  src={FACE_OFF_GAMEON_VIDEO_URL}
                  chromaKey={faceOffChromaOverride ?? audioConfig.stingerChromaKey}
                  autoPlay
                  muted
                  playsInline
                  preload="auto"
                  onLoadedMetadata={(e) => {
                    try {
                      e.currentTarget.currentTime = 0;
                    } catch {
                      // Ignore seek errors
                    }
                    const p = e.currentTarget.play();
                    if (p && typeof p.catch === 'function') {
                      p.catch(() => {
                        gameonVideoErrorRef.current = true;
                      });
                    }
                  }}
                  onEnded={() => {
                    gameonVideoEndedRef.current = true;
                    setIsGameonVisible(false);
                    if (faceOffExitTimerRef.current === null && !isFaceOffVisible) {
                      resetFaceOffVisualAndMedia(false);
                    }
                  }}
                  onError={() => {
                    gameonVideoErrorRef.current = true;
                    setIsGameonVisible(false);
                  }}
                  className="h-[1080px] w-[1920px] object-cover bg-transparent"
                  testId="hud-gameon-chroma-video"
                />
              </div>
            )}
          </>
        )}

      {!audioOnly &&
        isStingerVisible &&
        stingerKind === 'VIDEO' &&
        audioConfig.stingerVideoUrl &&
        !/^blob:/i.test(audioConfig.stingerVideoUrl) && (
          <div
            data-testid="hud-intro-stinger-overlay"
            data-stinger-kind="VIDEO"
            data-stinger-play-id={activeStingerPlayId}
            className="animate-broadcast-in pointer-events-none absolute inset-0 z-50 flex h-[1080px] w-[1920px] items-center justify-center bg-transparent"
          >
            {isCustomStingerGifUrl(audioConfig.stingerVideoUrl) ? (
              <img
                data-testid="hud-intro-stinger-gif"
                src={audioConfig.stingerVideoUrl}
                alt="Broadcast Stinger"
                className="h-[1080px] w-[1920px] object-cover bg-transparent"
                onError={() => setIsStingerVisible(false)}
              />
            ) : isAudioFileUrl(audioConfig.stingerVideoUrl) ? (
              <audio
                ref={stingerAudioRef}
                data-testid="hud-intro-stinger-audio"
                src={audioConfig.stingerVideoUrl}
                autoPlay
                muted={isAudioOutputMuted || !audioConfig.stingerHasAudio}
                preload="auto"
                onEnded={() => setIsStingerVisible(false)}
                onError={() => setIsStingerVisible(false)}
                className="hidden"
              />
            ) : (
              <ChromaKeyVideoCanvas
                videoRef={stingerVideoRef}
                src={audioConfig.stingerVideoUrl}
                chromaKey={audioConfig.stingerChromaKey}
                autoPlay
                muted={isAudioOutputMuted || !audioConfig.stingerHasAudio}
                playsInline
                preload="auto"
                onEnded={() => setIsStingerVisible(false)}
                onError={() => setIsStingerVisible(false)}
                className="h-[1080px] w-[1920px] object-cover bg-transparent"
                testId="hud-intro-stinger-video"
              />
            )}
          </div>
        )}
    </>
  );
}
