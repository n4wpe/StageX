import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useHudTranslation } from '../../../context/LanguageContext';
import { useStageX } from '../../../context/StageXContext';
import type { BrollLoopMode, BrollPlaylistItem, TeamMetadata } from '../../../types/stagex';
import {
  resolveActiveBrollClip,
  resolveBrollLoopMode,
} from '../../../utils/brollPlaybackLogic';
import {
  filterSameDayFixtures,
  formatFixtureTimeHHMM,
  getNextHeadlineIndex,
  normalizeSponsorRotationIntervalMs,
  resolveEffectiveBrollPlaylist,
  resolveStandbyNowPlayingTrack,
} from '../../../utils/stagexLogic';
import { getLogoColorFilter, resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import { buildVerticalRailSceneBgStyle } from '../../../utils/hudBgLoader';
import { getYouTubeEmbedUrl, parseYouTubeId } from '../../../utils/youtubeUtils';
import { BreakCountdownClock } from '../../shared/BreakCountdownClock';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { subscribeUnthrottledInterval } from '../../../utils/unthrottledTicker';

// TODO: Insert Mockplus SVG/CSS layout here - Snapped Lower-Third ESL Break & Starting Soon Scene (y: 910px, h: 118px)

const NEUTRAL_TEAM_A: TeamMetadata = {
  id: 'neutral-a',
  name: 'TEAM A',
  shortName: 'TMA',
  logoUrl: '',
  primaryColor: '#0086F8',
  country: '--',
};

const NEUTRAL_TEAM_B: TeamMetadata = {
  id: 'neutral-b',
  name: 'TEAM B',
  shortName: 'TMB',
  logoUrl: '',
  primaryColor: '#BF8008',
  country: '--',
};

interface BrollBackgroundPlayerProps {
  playlist: BrollPlaylistItem[];
  activeVideoId?: string | null;
  activeIndex: number;
  isActiveScene: boolean;
  previewVisualOnly?: boolean;
  isVideoMuted: boolean;
  brollIsPlaying?: boolean;
  brollVolume?: number;
  brollLoopMode?: BrollLoopMode;
  brollShuffle?: boolean;
  brollVersion?: number;
  brollPlaybackNonce?: number;
  onAdvanceEnded: (endedVideoId: string, transitionToken: string) => void;
}

interface DualVideoSlotState {
  id: string;
  url: string;
}

const BrollBackgroundPlayer = React.memo(function BrollBackgroundPlayer({
  playlist,
  activeVideoId = null,
  activeIndex,
  isActiveScene,
  previewVisualOnly = false,
  isVideoMuted,
  brollIsPlaying = true,
  brollVolume = 1.0,
  brollLoopMode = 'REPEAT_ALL',
  brollShuffle = false,
  brollVersion = 0,
  brollPlaybackNonce = 0,
  onAdvanceEnded,
}: BrollBackgroundPlayerProps) {
  const videoRefs = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const [slotMedia, setSlotMedia] = useState<[DualVideoSlotState | null, DualVideoSlotState | null]>([
    null,
    null,
  ]);

  const activeSlotRef = useRef<0 | 1>(0);
  const slotMediaRef = useRef<[DualVideoSlotState | null, DualVideoSlotState | null]>([null, null]);
  const pendingSwapTargetRef = useRef<{ slot: 0 | 1; id: string; url: string } | null>(null);
  const lastEndedAtMsRef = useRef<number>(0);
  const prevPlaybackNonceRef = useRef<number>(brollPlaybackNonce);

  const resolvedActive = useMemo(
    () =>
      resolveActiveBrollClip(playlist, {
        brollActiveVideoId: activeVideoId,
        brollActiveIndex: activeIndex,
      }),
    [playlist, activeVideoId, activeIndex],
  );

  const activeItem = resolvedActive.item;
  const activeUrl = activeItem?.url ?? '';
  const activeFailed = activeItem ? Boolean(failedIds[activeItem.id]) : false;
  const activeYoutubeId = activeItem ? activeItem.youtubeId || parseYouTubeId(activeUrl) : null;

  useEffect(() => {
    activeSlotRef.current = activeSlot;
  }, [activeSlot]);

  useEffect(() => {
    slotMediaRef.current = slotMedia;
  }, [slotMedia]);

  useEffect(() => {
    setFailedIds({});
  }, [playlist]);

  const safePlayVideo = (video: HTMLVideoElement | null) => {
    if (!video) return;
    const targetVol = Math.max(0, Math.min(1, brollVolume));
    video.muted = isVideoMuted;
    video.volume = isVideoMuted ? 0 : targetVol;
    const p = video.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        video.muted = true;
        video.play().catch(() => undefined);
      });
    }
  };

  // Dual-buffer preload & zero-flash swap when active clip changes
  useEffect(() => {
    if (!activeItem || !activeUrl || activeFailed || activeYoutubeId) {
      pendingSwapTargetRef.current = null;
      return;
    }

    const currentSlotIdx = activeSlotRef.current;
    const currentMedia = slotMediaRef.current[currentSlotIdx];

    // First clip initialization directly into slot 0
    if (!currentMedia) {
      const nextSlots: [DualVideoSlotState | null, DualVideoSlotState | null] = [
        { id: activeItem.id, url: activeUrl },
        null,
      ];
      slotMediaRef.current = nextSlots;
      setSlotMedia(nextSlots);
      setActiveSlot(0);
      activeSlotRef.current = 0;
      const vid = videoRefs.current[0];
      if (vid) {
        vid.pause();
        if (vid.getAttribute('src') !== activeUrl) {
          vid.src = activeUrl;
          vid.load();
        }
        if (isActiveScene && brollIsPlaying) {
          safePlayVideo(vid);
        }
      }
      return;
    }

    // Same clip already mounted in active slot
    if (currentMedia.id === activeItem.id && currentMedia.url === activeUrl) {
      pendingSwapTargetRef.current = null;
      return;
    }

    // Load next clip into standby buffer, keep current frame visible until standby decodes first frame
    const standbySlotIdx: 0 | 1 = currentSlotIdx === 0 ? 1 : 0;
    pendingSwapTargetRef.current = {
      slot: standbySlotIdx,
      id: activeItem.id,
      url: activeUrl,
    };

    setSlotMedia((prev) => {
      const next: [DualVideoSlotState | null, DualVideoSlotState | null] = [prev[0], prev[1]];
      next[standbySlotIdx] = { id: activeItem.id, url: activeUrl };
      slotMediaRef.current = next;
      return next;
    });

    const standbyVideo = videoRefs.current[standbySlotIdx];
    if (standbyVideo) {
      standbyVideo.pause();
      standbyVideo.muted = true;
      standbyVideo.src = activeUrl;
      standbyVideo.load();
    }
  }, [activeItem?.id, activeUrl, activeFailed, activeYoutubeId, isActiveScene, brollIsPlaying]);

  // Apply play/pause/volume/mute changes to the active visible buffer
  useEffect(() => {
    if (activeYoutubeId) return;
    const currentSlotIdx = activeSlotRef.current;
    const standbySlotIdx: 0 | 1 = currentSlotIdx === 0 ? 1 : 0;
    const activeVideo = videoRefs.current[currentSlotIdx];
    const standbyVideo = videoRefs.current[standbySlotIdx];

    if (standbyVideo && !pendingSwapTargetRef.current) {
      standbyVideo.pause();
    }

    if (!activeVideo || !activeUrl || activeFailed) return;
    if (!isActiveScene || !brollIsPlaying) {
      activeVideo.pause();
      return;
    }
    safePlayVideo(activeVideo);
  }, [
    activeSlot,
    isActiveScene,
    activeUrl,
    activeFailed,
    activeYoutubeId,
    isVideoMuted,
    brollIsPlaying,
    brollVolume,
  ]);

  // Handle explicit re-selection / restart nonce on the SAME active clip
  useEffect(() => {
    if (brollPlaybackNonce === prevPlaybackNonceRef.current) return;
    prevPlaybackNonceRef.current = brollPlaybackNonce;
    if (activeYoutubeId || !activeItem) return;
    const currentSlotIdx = activeSlotRef.current;
    const currentMedia = slotMediaRef.current[currentSlotIdx];
    if (!currentMedia || currentMedia.id !== activeItem.id) return;
    const activeVideo = videoRefs.current[currentSlotIdx];
    if (!activeVideo) return;
    try {
      activeVideo.currentTime = 0;
      if (isActiveScene && brollIsPlaying) {
        safePlayVideo(activeVideo);
      }
    } catch {
      // Ignore seek errors before metadata loads
    }
  }, [brollPlaybackNonce, activeItem?.id, activeYoutubeId, isActiveScene, brollIsPlaying]);

  const commitStandbySwap = (slotIdx: 0 | 1) => {
    const pending = pendingSwapTargetRef.current;
    if (!pending || pending.slot !== slotIdx) return;
    const targetVideo = videoRefs.current[slotIdx];
    const outgoingSlotIdx: 0 | 1 = slotIdx === 0 ? 1 : 0;
    const outgoingVideo = videoRefs.current[outgoingSlotIdx];

    pendingSwapTargetRef.current = null;
    activeSlotRef.current = slotIdx;
    setActiveSlot(slotIdx);

    if (targetVideo && isActiveScene && brollIsPlaying) {
      try {
        targetVideo.currentTime = 0;
      } catch {
        // ignore seek before ready
      }
      safePlayVideo(targetVideo);
    }
    if (outgoingVideo) {
      outgoingVideo.pause();
    }
  };

  const handleSlotEnded = (slotIdx: 0 | 1) => {
    // 1. Only the active visible buffer may trigger ended handling
    if (slotIdx !== activeSlotRef.current) return;
    const media = slotMediaRef.current[slotIdx];
    if (!media || !activeItem) return;

    // 2. Strict stale ended-event guard: ignore ended events from swapped-out clips
    if (media.id !== activeItem.id) return;

    // 3. 500ms debounce lock against duplicate ended firings
    const now = Date.now();
    if (now - lastEndedAtMsRef.current < 500) return;
    lastEndedAtMsRef.current = now;

    const video = videoRefs.current[slotIdx];

    // 4. REPEAT_ONE (or single-clip REPEAT_ALL): seamlessly seek to 0 & play without resetting activeVideoId
    if (
      brollLoopMode === 'REPEAT_ONE' ||
      (playlist.length <= 1 && brollLoopMode === 'REPEAT_ALL')
    ) {
      if (video && isActiveScene && brollIsPlaying) {
        try {
          video.currentTime = 0;
        } catch {
          // ignore
        }
        safePlayVideo(video);
      }
      return;
    }

    // 5. Embedded Manager preview thumbnails never drive playlist auto-advance
    if (previewVisualOnly) return;

    // 6. OFF mode at final clip stops cleanly
    if (brollLoopMode === 'OFF' && !brollShuffle && resolvedActive.index >= playlist.length - 1) {
      return;
    }

    // 7. Emit single-driver authoritative advance action
    onAdvanceEnded(media.id, `ended-${media.id}-v${brollVersion}-${now}`);
  };

  if (!activeItem || !activeUrl || activeFailed) return null;

  if (activeYoutubeId) {
    return (
      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#0B0E14]">
        <iframe
          key={activeItem.id}
          title={activeItem.title || 'B-Roll Video'}
          src={getYouTubeEmbedUrl(activeYoutubeId, {
            autoplay: isActiveScene && brollIsPlaying,
            mute: isVideoMuted,
            loop: brollLoopMode !== 'OFF',
          })}
          allow="autoplay; encrypted-media"
          className="pointer-events-none h-full w-full border-0"
        />
      </div>
    );
  }

  return (
    <div
      data-testid="broll-dual-buffer-player"
      data-active-video-id={activeItem.id}
      data-broll-loop-mode={brollLoopMode}
      data-broll-shuffle={String(brollShuffle)}
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#0B0E14]"
    >
      {([0, 1] as const).map((slotIdx) => {
        const media = slotMedia[slotIdx];
        const isVisible = activeSlot === slotIdx;
        return (
          <video
            key={slotIdx}
            ref={(el) => {
              videoRefs.current[slotIdx] = el;
            }}
            data-testid={`broll-video-slot-${slotIdx}`}
            data-slot-active={String(isVisible)}
            data-slot-video-id={media?.id ?? ''}
            src={media?.url || undefined}
            autoPlay={isVisible && isActiveScene && brollIsPlaying}
            loop={false}
            muted={!isVisible || isVideoMuted}
            playsInline
            preload="auto"
            onLoadedData={() => commitStandbySwap(slotIdx)}
            onCanPlay={() => commitStandbySwap(slotIdx)}
            onEnded={() => handleSlotEnded(slotIdx)}
            onError={() => {
              if (media?.id) {
                setFailedIds((prev) => ({ ...prev, [media.id]: true }));
              }
            }}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-150 ${
              isVisible ? 'z-10 opacity-100' : 'z-0 opacity-0'
            }`}
          />
        );
      })}
    </div>
  );
});

interface StartingSoonSceneProps {
  isPreviewActive?: boolean;
  previewVisualOnly?: boolean;
  isObsMode?: boolean;
}

export function StartingSoonScene({
  isPreviewActive = true,
  previewVisualOnly = false,
  isObsMode = false,
}: StartingSoonSceneProps) {
  const {
    teams,
    matchConfig,
    breakTimer,
    branding,
    tournament,
    fixtures,
    audioConfig,
    hydratedTeamA,
    hydratedTeamB,
    advanceBrollClip,
  } = useStageX();
  const { hud } = useHudTranslation();

  const effectivePlaylist = useMemo(
    () => resolveEffectiveBrollPlaylist(branding),
    [branding],
  );

  // Only render opaque full-screen B-roll if user explicitly disabled transparent cutout AND uploaded video
  const showOpaqueBrollBackdrop =
    !branding.brollTransparentCutout && effectivePlaylist.length > 0;

  const isVideoMuted =
    previewVisualOnly ||
    (!isObsMode && Boolean(audioConfig.muteLocalPreview)) ||
    Boolean(audioConfig.isPlaying);

  const sceneMode = breakTimer.sceneMode ?? 'START';
  const teamA = teams.find((t) => t.id === matchConfig.teamAId) ?? teams[0] ?? NEUTRAL_TEAM_A;
  const teamB = teams.find((t) => t.id === matchConfig.teamBId) ?? teams[1] ?? NEUTRAL_TEAM_B;

  const validHeadlines = useMemo(
    () => breakTimer.rotatingHeadlines.map((h) => h.trim()).filter(Boolean),
    [breakTimer.rotatingHeadlines],
  );

  const [headlineIndex, setHeadlineIndex] = useState(0);
  useEffect(() => {
    setHeadlineIndex(0);
  }, [validHeadlines.length]);

  useEffect(() => {
    if (!breakTimer.autoRotateHeadlines || validHeadlines.length <= 1) return;
    const cycleMs = Math.max(2000, (breakTimer.headlineCycleSeconds || 6) * 1000);
    return subscribeUnthrottledInterval(() => {
      setHeadlineIndex((prev) => getNextHeadlineIndex(prev, validHeadlines.length));
    }, cycleMs);
  }, [breakTimer.autoRotateHeadlines, breakTimer.headlineCycleSeconds, validHeadlines.length]);

  const activeHeadline =
    validHeadlines.length > 0
      ? validHeadlines[headlineIndex % validHeadlines.length]
      : breakTimer.headline.trim() ||
        `${teamA.name} VS ${teamB.name} — ${branding.stageSubtitle || 'LIVE BROADCAST'}`;

  const todayFixtures = useMemo(() => filterSameDayFixtures(fixtures, new Date()), [fixtures]);

  const effectiveTickerItems = useMemo(() => {
    const custom = breakTimer.tickerItems.map((item) => item.trim()).filter(Boolean);
    if (custom.length > 0) return custom;

    if (todayFixtures.length > 0) {
      return todayFixtures.map((f) => {
        const fA = teams.find((t) => t.id === f.teamAId);
        const fB = teams.find((t) => t.id === f.teamBId);
        const timeStr = formatFixtureTimeHHMM(f.scheduledAt);
        const aName = fA?.name || fA?.shortName || 'TBA';
        const bName = fB?.name || fB?.shortName || 'TBA';
        const scorePart =
          f.status === 'COMPLETED'
            ? `${f.scoreA ?? 0}-${f.scoreB ?? 0}`
            : f.status === 'LIVE'
            ? hud.scenes.live
            : `${timeStr}`;
        return `${aName} vs ${bName} (${scorePart}) ${f.seriesFormat}`;
      });
    }

    const fallbackItems: string[] = [];
    if (branding.tournamentTitle || tournament.name) {
      fallbackItems.push((branding.tournamentTitle || tournament.name).trim());
    }
    if (branding.stageSubtitle) {
      fallbackItems.push(branding.stageSubtitle.trim());
    }
    if (breakTimer.subtext.trim()) {
      fallbackItems.push(breakTimer.subtext.trim());
    }
    fallbackItems.push(
      `${teamA.name} vs ${teamB.name} — ${matchConfig.seriesFormat}`,
    );
    return fallbackItems;
  }, [
    breakTimer.tickerItems,
    breakTimer.subtext,
    todayFixtures,
    teams,
    branding.tournamentTitle,
    branding.stageSubtitle,
    tournament.name,
    teamA.name,
    teamB.name,
    matchConfig.seriesFormat,
    hud.scenes.live,
  ]);

  const sponsorItems = useMemo(() => {
    const list = (branding.sponsorLogos ?? []).filter((s) => Boolean(s.logoUrl));
    if (list.length > 0) return list;
    if (branding.sponsorLogoUrl) {
      return [
        {
          id: 'legacy-sponsor',
          name: branding.sponsorName || 'Sponsor',
          logoUrl: branding.sponsorLogoUrl,
        },
      ];
    }
    return [];
  }, [branding.sponsorLogos, branding.sponsorLogoUrl, branding.sponsorName]);

  const [sponsorIdx, setSponsorIdx] = useState(0);
  useEffect(() => {
    setSponsorIdx(0);
  }, [sponsorItems.length]);

  useEffect(() => {
    if (sponsorItems.length <= 1) return;
    const intervalMs = normalizeSponsorRotationIntervalMs(branding.sponsorRotationIntervalMs);
    return subscribeUnthrottledInterval(() => {
      setSponsorIdx((prev) => (prev + 1) % sponsorItems.length);
    }, intervalMs);
  }, [sponsorItems.length, branding.sponsorRotationIntervalMs]);

  const [tourneyLogoFailed, setTourneyLogoFailed] = useState(false);
  useEffect(() => {
    setTourneyLogoFailed(false);
  }, [branding.keyArtUrl]);

  const activeSponsor = sponsorItems[sponsorIdx % Math.max(1, sponsorItems.length)] ?? null;
  const countdownHeaderLabel = (
    breakTimer.statusLabel?.trim() ||
    (sceneMode === 'TECH_BREAK'
      ? 'TECH BREAK'
      : sceneMode === 'BREAK'
      ? 'NEXT MAP IN'
      : 'SHOW STARTS IN')
  ).toUpperCase();

  const standbyNowPlaying = useMemo(
    () => resolveStandbyNowPlayingTrack(audioConfig),
    [audioConfig],
  );
  const nowPlayingTrackName =
    standbyNowPlaying.trackName || breakTimer.trackName?.trim() || '';
  const nowPlayingTrackAuthor = standbyNowPlaying.trackName
    ? standbyNowPlaying.trackAuthor
    : breakTimer.trackAuthor?.trim() || '';
  const showNowPlayingPanel = breakTimer.showNowPlaying !== false;
  const isMusicActivelyPlaying = Boolean(audioConfig.isPlaying && nowPlayingTrackName);

  return (
    <div
      data-testid="scene-starting-soon"
      data-scene-mode={sceneMode}
      className="stagex-starting-soon-wrapper relative h-[1080px] w-[1920px] overflow-hidden bg-transparent text-[#FFFFFF] select-none"
    >
      {/* Synced arena backdrop when transparent cutout is disabled and no B-roll video is queued */}
      {!branding.brollTransparentCutout && effectivePlaylist.length === 0 && (
        <div
          aria-hidden="true"
          data-testid="starting-soon-synced-bg"
          style={{
            ...buildVerticalRailSceneBgStyle(branding.verticalRailSceneBgUrl),
            borderRadius: 0,
          }}
          className="pointer-events-none absolute inset-0 z-0"
        />
      )}

      {/* Optional full-bleed B-roll video ONLY when transparent cutout is explicitly turned off */}
      {showOpaqueBrollBackdrop && (
        <BrollBackgroundPlayer
          playlist={effectivePlaylist}
          activeVideoId={branding.brollActiveVideoId ?? null}
          activeIndex={branding.brollActiveIndex ?? 0}
          isActiveScene={isPreviewActive}
          previewVisualOnly={previewVisualOnly}
          isVideoMuted={isVideoMuted}
          brollIsPlaying={branding.brollIsPlaying ?? true}
          brollVolume={branding.brollVolume ?? 1.0}
          brollLoopMode={resolveBrollLoopMode(branding)}
          brollShuffle={Boolean(branding.brollShuffle)}
          brollVersion={branding.brollVersion ?? 0}
          brollPlaybackNonce={branding.brollPlaybackNonce ?? branding.brollRestartNonce ?? 0}
          onAdvanceEnded={(endedVideoId, transitionToken) => {
            advanceBrollClip({
              endedVideoId,
              transitionToken,
              trigger: 'ENDED',
            });
          }}
        />
      )}

      {/* Optional ESL Rio 2023 NOW PLAYING Panel (right-aligned cleanly above lower-third countdown block) */}
      {showNowPlayingPanel && (
        <div
          data-testid="starting-soon-now-playing"
          style={{
            right: '96px',
            bottom: '182px',
            minWidth: '296px',
            maxWidth: '460px',
          }}
          className="animate-swift-slide-up absolute z-20 flex flex-col overflow-hidden rounded-[5px] border-0 shadow-none"
        >
          {/* Yellow Header Strip */}
          <div
            style={{
              height: '32px',
              backgroundColor: '#FFE314',
              paddingLeft: '14px',
              paddingRight: '14px',
            }}
            className="flex items-center gap-2.5 rounded-none border-0 shadow-none"
          >
            <div
              aria-hidden="true"
              className="flex h-[14px] items-end gap-[2.5px]"
            >
              <span
                style={{ backgroundColor: '#0B0E14', width: '3px', height: isMusicActivelyPlaying ? '14px' : '6px' }}
                className={`block ${isMusicActivelyPlaying ? 'animate-eq-bar-1' : ''}`}
              />
              <span
                style={{ backgroundColor: '#0B0E14', width: '3px', height: isMusicActivelyPlaying ? '14px' : '11px' }}
                className={`block ${isMusicActivelyPlaying ? 'animate-eq-bar-2' : ''}`}
              />
              <span
                style={{ backgroundColor: '#0B0E14', width: '3px', height: isMusicActivelyPlaying ? '14px' : '8px' }}
                className={`block ${isMusicActivelyPlaying ? 'animate-eq-bar-3' : ''}`}
              />
            </div>

            <span
              style={{
                fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                fontSize: 'calc(14.5px / var(--legend-cap-ratio, 0.7))',
                lineHeight: 1,
                color: '#0B0E14',
                textBoxTrim: 'trim-both',
                textBoxEdge: 'cap alphabetic',
              }}
              className="optical-legend font-legend font-bold uppercase tracking-[0.04em] text-[#0B0E14]"
            >
              {hud.scenes.nowPlaying}
            </span>
          </div>

          {/* Pure Black Track Metadata Strip */}
          <div
            style={{
              backgroundColor: '#000000',
              padding: '12px 16px',
            }}
            className="flex min-w-0 flex-col justify-center rounded-none border-0 shadow-none"
          >
            <SquareWarpText
              testId="starting-soon-now-playing-title"
              text={nowPlayingTrackName || hud.scenes.noTrackSelected}
              align="left"
              sidePaddingPx={0}
              containerClassName="w-full"
              style={{
                fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                fontSize: 'calc(20px / var(--legend-cap-ratio, 0.7))',
                lineHeight: 1.15,
                color: nowPlayingTrackName ? '#FFFFFF' : 'rgba(255, 255, 255, 0.52)',
              }}
              className="font-legend block w-full font-bold uppercase tracking-[0.02em]"
            />
            {nowPlayingTrackAuthor && (
              <SquareWarpText
                testId="starting-soon-now-playing-author"
                text={nowPlayingTrackAuthor}
                align="left"
                sidePaddingPx={0}
                containerClassName="mt-[5px] w-full"
                style={{
                  fontFamily: "var(--stagex-hud-font-calps, 'Calps Sans', 'Legend', ui-sans-serif, sans-serif)",
                  fontWeight: 400,
                  fontSize: 'calc(17.5px * var(--stagex-hud-scale-calps, 1))',
                  lineHeight: 1.15,
                  color: 'rgba(255, 255, 255, 0.8)',
                }}
                className="block w-full"
              />
            )}
          </div>
        </div>
      )}

      {/* Snapped 4-Block ESL Rio 2023 Lower-Third Broadcast Desk Bar (y: 910px, h: 118.2px, x: 96px..1824px) */}
      <div
        data-testid="starting-soon-lower-third"
        style={{
          top: '910px',
          left: '96px',
          height: '118.2px',
          width: '1728px',
        }}
        className="animate-swift-slide-up absolute z-20 flex items-stretch rounded-none border-0 shadow-none"
      >
        {/* Block 1: Left Brand Tile or TECH PAUSE Box (187.4px x 118.2px) + exact 9.5px gap */}
        {sceneMode === 'TECH_BREAK' ? (
          <div
            data-testid="starting-soon-brand-block"
            style={{
              width: '187.4px',
              height: '118.2px',
              marginRight: '9.5px',
              backgroundColor: '#FFE314',
              rowGap: '14.2px',
            }}
            className="flex shrink-0 flex-col items-center justify-center overflow-hidden rounded-[5px] border-0 shadow-none"
          >
            <SquareWarpText
              text={hud.pauseBug.techTop}
              align="center"
              availableWidthPx={187.4}
              sidePaddingPx={10}
              containerClassName="w-full"
              style={{
                fontSize: 'calc(26.6px / var(--legend-cap-ratio, 0.7))',
                height: 'auto',
                minHeight: '26.6px',
                lineHeight: 1,
                color: '#0B0E14',
                textBoxTrim: 'trim-both',
                textBoxEdge: 'cap alphabetic',
              }}
              className="font-legend font-bold uppercase tracking-[0.02em] text-[#0B0E14]"
              innerClassName="optical-legend"
            />
            <SquareWarpText
              text={hud.pauseBug.techBottom}
              align="center"
              availableWidthPx={187.4}
              sidePaddingPx={10}
              containerClassName="w-full"
              style={{
                fontSize: 'calc(26.6px / var(--legend-cap-ratio, 0.7))',
                height: 'auto',
                minHeight: '26.6px',
                lineHeight: 1,
                color: '#0B0E14',
                textBoxTrim: 'trim-both',
                textBoxEdge: 'cap alphabetic',
              }}
              className="font-legend font-bold uppercase tracking-[0.02em] text-[#0B0E14]"
              innerClassName="optical-legend"
            />
          </div>
        ) : (
          <div
            data-testid="starting-soon-brand-block"
            style={{
              width: '187.4px',
              height: '118.2px',
              marginRight: '9.5px',
              backgroundColor: '#000000',
            }}
            className="flex shrink-0 items-center justify-center overflow-hidden rounded-[5px] border-0 px-4 shadow-none"
          >
            {branding.keyArtUrl && !tourneyLogoFailed ? (
              <img
                src={branding.keyArtUrl}
                alt={branding.tournamentTitle || tournament.name || 'Tournament Logo'}
                referrerPolicy="no-referrer"
                onError={() => setTourneyLogoFailed(true)}
                style={
                  getLogoColorFilter(branding.tournamentLogoColorMode)
                    ? { filter: getLogoColorFilter(branding.tournamentLogoColorMode) }
                    : undefined
                }
                className="max-h-[78px] max-w-[144px] object-contain"
              />
            ) : activeSponsor ? (
              <img
                key={activeSponsor.id}
                src={activeSponsor.logoUrl}
                alt={activeSponsor.name || 'Partner'}
                referrerPolicy="no-referrer"
                style={
                  getLogoColorFilter(branding.sponsorLogoColorMode)
                    ? { filter: getLogoColorFilter(branding.sponsorLogoColorMode) }
                    : undefined
                }
                className="max-h-[72px] max-w-[144px] object-contain"
              />
            ) : null}
          </div>
        )}

        {/* Block 2: Matchup Crest Cluster (118.2 + 91.7 + 118.2 = 328.1px) + 12px gap */}
        <div
          data-testid="starting-soon-matchup-strip"
          style={{
            width: '328.1px',
            height: '118.2px',
            marginRight: '12px',
          }}
          className="flex shrink-0 items-center overflow-hidden rounded-[5px] border-0 shadow-none"
        >
          {/* Team A Tile (118.2 x 117.9) */}
          <div
            data-testid="starting-soon-team-a-badge"
            style={{
              width: '118.2px',
              height: '117.9px',
              backgroundColor: resolveTeamLogoBgColor(teamA, '#0086F8'),
            }}
            className="flex shrink-0 items-center justify-center overflow-hidden rounded-none border-0 p-3 shadow-none"
          >
            <TeamLogo
              team={teamA}
              size={74}
              colorModeOverride={teamA.logoColorMode ?? 'ORIGINAL'}
            />
          </div>

          {/* Center VS & Live Score Column (91.7 x 117.9, pure #000000) */}
          <div
            style={{
              width: '91.7px',
              height: '117.9px',
              backgroundColor: '#000000',
              rowGap: '13px',
            }}
            className="flex shrink-0 flex-col items-center justify-center rounded-none border-0 shadow-none"
          >
            <div
              style={{
                width: '42.2px',
                height: '44.4px',
                backgroundColor: '#FFE314',
              }}
              className="flex shrink-0 items-center justify-center rounded-[5px] border-0 shadow-none"
            >
              <span
                style={{
                  fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                  fontSize: 'calc(26.2px / var(--legend-cap-ratio, 0.7))',
                  height: 'auto',
                  minHeight: '26.2px',
                  lineHeight: 1,
                  color: '#0B0E14',
                  textBoxTrim: 'trim-both',
                  textBoxEdge: 'cap alphabetic',
                }}
                className="font-legend font-bold uppercase tracking-[0.02em] text-[#0B0E14]"
              >
                <span className="optical-legend">{hud.overlays.vs}</span>
              </span>
            </div>

            {(sceneMode === 'TECH_BREAK' ||
              hydratedTeamA.roundScore > 0 ||
              hydratedTeamB.roundScore > 0) && (
              <SquareWarpText
                testId="starting-soon-live-score"
                text={`${hydratedTeamA.roundScore}-${hydratedTeamB.roundScore}`}
                align="center"
                availableWidthPx={84}
                sidePaddingPx={4}
                containerClassName="w-[84px]"
                style={{
                  fontSize: 'calc(28px / var(--legend-cap-ratio, 0.7))',
                  height: 'auto',
                  minHeight: '28px',
                  lineHeight: 1,
                  color: '#FFFFFF',
                  textBoxTrim: 'trim-both',
                  textBoxEdge: 'cap alphabetic',
                }}
                className="font-legend font-bold tracking-[0.03em] text-[#FFFFFF] tabular-nums"
                innerClassName="optical-legend"
              />
            )}
          </div>

          {/* Team B Tile (118.2 x 117.9) */}
          <div
            data-testid="starting-soon-team-b-badge"
            style={{
              width: '118.2px',
              height: '117.9px',
              backgroundColor: resolveTeamLogoBgColor(teamB, '#BF8008'),
            }}
            className="flex shrink-0 items-center justify-center overflow-hidden rounded-none border-0 p-3 shadow-none"
          >
            <TeamLogo
              team={teamB}
              size={74}
              colorModeOverride={teamB.logoColorMode ?? 'ORIGINAL'}
            />
          </div>
        </div>

        {/* Block 3: Center Headline & News Ticker (995px x 118.2px) + 8px gap */}
        <div
          data-testid="starting-soon-center-tier"
          style={{
            height: '118.2px',
            marginRight: '8px',
          }}
          className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[5px] border-0 shadow-none"
        >
          {/* Top White Headline Strip (ESL Legend Bold #0B0E14, 10px horizontal wrap margin, 34.2px glyph height) */}
          <div
            data-testid="starting-soon-headline-banner"
            style={{
              height: '71px',
              paddingLeft: '10px',
              paddingRight: '10px',
              backgroundColor: '#FFFFFF',
            }}
            className="flex w-full items-center overflow-hidden rounded-none border-0 shadow-none"
          >
            <div
              key={`${headlineIndex}-${activeHeadline}`}
              className="animate-headline-in flex w-full min-w-0 items-center"
            >
              <SquareWarpText
                testId="starting-soon-headline-text"
                text={activeHeadline}
                align="left"
                availableWidthPx={975}
                sidePaddingPx={0}
                containerClassName="w-full"
                style={{
                  fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                  fontSize: 'calc(34.2px / var(--legend-cap-ratio, 0.7))',
                  height: 'auto',
                  minHeight: '34.2px',
                  lineHeight: 1,
                  color: '#0B0E14',
                  textBoxTrim: 'trim-both',
                  textBoxEdge: 'cap alphabetic',
                }}
                className="font-legend font-bold uppercase tracking-[0.02em] text-[#0B0E14]"
                innerClassName="optical-legend"
              />
            </div>
          </div>

          {/* Bottom Pure Black News Ticker Strip (#000000, Calps Sans Regular 400, mixed-case #FFFFFF, 28.8px text-box height) */}
          <div
            data-testid="starting-soon-ticker-bar"
            style={{
              height: '47.2px',
              backgroundColor: '#000000',
            }}
            className="relative flex w-full items-center overflow-hidden rounded-none border-0 shadow-none"
          >
            {breakTimer.showTicker ? (
              <div className="animate-ticker-scroll flex w-max items-center whitespace-nowrap will-change-transform">
                {[0, 1].map((dupIdx) => (
                  <div key={dupIdx} className="flex shrink-0 items-center">
                    {effectiveTickerItems.map((item, idx) => (
                      <div key={`${dupIdx}-${idx}`} className="flex shrink-0 items-center">
                        <span
                          aria-hidden="true"
                          style={{
                            fontFamily: "var(--stagex-hud-font-calps, 'Calps Sans', 'Legend', ui-sans-serif, sans-serif)",
                            fontWeight: 400,
                            fontSize: 'calc(28.8px * var(--stagex-hud-scale-calps, 1))',
                            height: 'auto',
                            lineHeight: 1,
                            color: '#FFFFFF',
                          }}
                          className="inline-flex items-center px-[14px] text-[#FFFFFF]"
                        >
                          |
                        </span>
                        <span
                          style={{
                            fontFamily: "var(--stagex-hud-font-calps, 'Calps Sans', 'Legend', ui-sans-serif, sans-serif)",
                            fontWeight: 400,
                            fontSize: 'calc(28.8px * var(--stagex-hud-scale-calps, 1))',
                            height: 'auto',
                            lineHeight: 1,
                            color: '#FFFFFF',
                          }}
                          className="inline-flex items-center text-[#FFFFFF] tabular-nums"
                        >
                          {item}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <div
                style={{ paddingLeft: '10px', paddingRight: '10px' }}
                className="flex w-full items-center overflow-hidden"
              >
                <SquareWarpText
                  text={
                    breakTimer.subtext.trim() ||
                    `${teamA.name} vs ${teamB.name} — ${branding.stageSubtitle || tournament.name || 'StageX'}`
                  }
                  align="left"
                  sidePaddingPx={0}
                  containerClassName="w-full"
                  style={{
                    fontFamily: "var(--stagex-hud-font-calps, 'Calps Sans', 'Legend', ui-sans-serif, sans-serif)",
                    fontWeight: 400,
                    fontSize: 'calc(28.8px * var(--stagex-hud-scale-calps, 1))',
                    height: 'auto',
                    lineHeight: 1.15,
                    color: '#FFFFFF',
                  }}
                  className="block w-full text-[#FFFFFF]"
                />
              </div>
            )}
          </div>
        </div>

        {/* Block 4: Right Countdown Block (188px x 118.2px — ESL Rio 2023 Two-Tier Stacked Box, zero borders/shadows) */}
        <div
          data-testid="starting-soon-countdown-block"
          style={{
            width: '188px',
            height: '118.2px',
            border: 'none',
            boxShadow: 'none',
            borderRadius: '5px',
          }}
          className="flex shrink-0 flex-col overflow-hidden rounded-[5px] border-0 shadow-none"
        >
          {/* Top Pure Black Header Bar (#000000, #FFFFFF ESL Legend at exact 22.5px glyph cap-height, dead-middle centered) */}
          <div
            data-testid="starting-soon-countdown-label"
            style={{
              height: '45px',
              backgroundColor: '#000000',
              border: 'none',
              boxShadow: 'none',
            }}
            className="flex w-full shrink-0 items-center justify-center overflow-hidden rounded-none border-0 shadow-none"
          >
            <SquareWarpText
              text={countdownHeaderLabel}
              align="center"
              availableWidthPx={188}
              sidePaddingPx={8}
              containerClassName="w-full"
              style={{
                fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                fontSize: 'calc(22.5px / var(--legend-cap-ratio, 0.7))',
                height: 'auto',
                minHeight: '22.5px',
                lineHeight: 1,
                color: '#FFFFFF',
                textBoxTrim: 'trim-both',
                textBoxEdge: 'cap alphabetic',
              }}
              className="legend-trim font-legend font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
              innerClassName="optical-legend"
            />
          </div>

          {/* Bottom Solid #FFE314 Yellow Clock Block (flush beneath header, #0B0E14 ESL Legend tabular-nums at exact 51.4px glyph height) */}
          <div
            data-testid="starting-soon-countdown-clock-box"
            style={{
              height: '73.2px',
              backgroundColor: '#FFE314',
              border: 'none',
              boxShadow: 'none',
            }}
            className="flex w-full flex-1 items-center justify-center overflow-hidden rounded-none border-0 shadow-none"
          >
            <BreakCountdownClock
              timer={breakTimer}
              testId="starting-soon-countdown-clock"
              style={{
                fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                fontSize: 'calc(51.4px / var(--legend-cap-ratio, 0.7))',
                height: 'auto',
                minHeight: '51.4px',
                lineHeight: 1,
                color: '#0B0E14',
                textBoxTrim: 'trim-both',
                textBoxEdge: 'cap alphabetic',
              }}
              className="legend-trim inline-flex items-center justify-center font-legend font-bold tracking-[0.02em] text-[#0B0E14] tabular-nums"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
