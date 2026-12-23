import React, { useEffect, useRef, useState } from 'react';
import { Swords } from 'lucide-react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import type { TeamMetadata, TeamSide } from '../../../types/stagex';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import {
  computeMapVetoCardPhaseState,
  computeMapVetoOverlayLifecycle,
  computeMapVetoTimelineExitCompleteMs,
  MAP_VETO_CARD_COUNT,
  MAP_VETO_EXIT_DURATION_MS,
  MAP_VETO_INNER_SNAP_DELAY_MS,
  resolveVetoStepPickerSlot,
  resolveVetoStepSidePickerSlot,
  type MapVetoOverlayLifecycle,
} from '../../../utils/mapVetoLogic';
import {
  normalizeForfeitLabel,
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
} from '../../../utils/defaultData';
import {
  resolveForfeitSeriesScores,
  resolveMapScreenshot,
} from '../../../utils/stagexLogic';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { useHudEmbedded } from '../HudModeContext';
import {
  subscribeUnthrottledInterval,
  triggerUnthrottledReveal,
} from '../../../utils/unthrottledTicker';
import {
  HUD_EASE_IN,
  HUD_EASE_IN_OUT,
  HUD_EASE_OUT,
} from '../../../utils/hudEasingPresets';

// TODO: Insert Mockplus SVG/CSS layout here - IEM-Style Lower-Third Map Veto Scene

const CLEAN_MAP_TITLES: Record<string, string> = {
  de_mirage: 'MIRAGE',
  de_inferno: 'INFERNO',
  de_nuke: 'NUKE',
  de_overpass: 'OVERPASS',
  de_vertigo: 'VERTIGO',
  de_ancient: 'ANCIENT',
  de_anubis: 'ANUBIS',
  de_dust2: 'DUST 2',
  de_train: 'TRAIN',
  de_cache: 'CACHE',
};

function formatVetoMapTitle(rawMap: string): string {
  const key = rawMap.trim().toLowerCase();
  if (CLEAN_MAP_TITLES[key]) return CLEAN_MAP_TITLES[key];
  return rawMap
    .replace(/^workshop\/\d+\//i, '')
    .replace(/^(de_|cs_)/i, '')
    .replace(/_/g, ' ')
    .trim()
    .toUpperCase();
}

export interface MapVetoSceneProps {
  forceDismissed?: boolean;
  onLifecycleChange?: (lifecycle: MapVetoOverlayLifecycle) => void;
}

export function MapVetoScene({
  forceDismissed = false,
  onLifecycleChange,
}: MapVetoSceneProps = {}) {
  const { hud } = useHudTranslation();
  const { matchConfig, overlayFlags, hydratedTeamA, hydratedTeamB, teams, screenshotGameVersion } = useStageX();
  const embedded = useHudEmbedded();

  const cards = matchConfig.vetoSteps.slice(0, MAP_VETO_CARD_COUNT);
  const cardCount = cards.length;
  const replayNonce = overlayFlags.vetoReplayNonce ?? 0;
  const cardIdsSignature = cards.map((c) => c.id).join('|');

  const [elapsedMs, setElapsedMs] = useState<number>(() => (embedded ? 99999 : 0));
  const [liveIncrementalNowMs, setLiveIncrementalNowMs] = useState<number>(0);
  const [isLiveIncrementalMode, setIsLiveIncrementalMode] = useState<boolean>(false);
  const [lifecycle, setLifecycle] = useState<MapVetoOverlayLifecycle>(() => {
    if (forceDismissed) return 'dismissed';
    if (embedded) return cardCount > 0 ? 'visible' : 'hidden';
    return 'hidden';
  });

  const lifecycleRef = useRef<MapVetoOverlayLifecycle>(lifecycle);
  lifecycleRef.current = lifecycle;
  const onLifecycleChangeRef = useRef(onLifecycleChange);
  onLifecycleChangeRef.current = onLifecycleChange;

  const prevReplayNonceRef = useRef<number>(replayNonce);
  const prevCardIdsRef = useRef<string[]>(cards.map((c) => c.id));
  const liveRevealAtRef = useRef<Map<string, number>>(new Map());

  const updateLifecycle = (next: MapVetoOverlayLifecycle) => {
    if (lifecycleRef.current === next) return;
    lifecycleRef.current = next;
    setLifecycle(next);
    onLifecycleChangeRef.current?.(next);
  };

  useEffect(() => {
    if (forceDismissed) {
      liveRevealAtRef.current.clear();
      setIsLiveIncrementalMode(false);
      setElapsedMs(0);
      updateLifecycle('dismissed');
      return undefined;
    }

    if (embedded) {
      setIsLiveIncrementalMode(false);
      setElapsedMs(99999);
      updateLifecycle(cardCount > 0 ? 'visible' : 'hidden');
      return undefined;
    }

    const currIds = cards.map((c) => c.id);
    const prevIds = prevCardIdsRef.current;
    const replayBumped = replayNonce !== prevReplayNonceRef.current;

    // Once dismissed, never re-enter or flash cards back up unless the producer explicitly
    // re-triggers Show / Start Map Veto (replayNonce bump or fresh component mount).
    if (lifecycleRef.current === 'dismissed' && !replayBumped) {
      prevCardIdsRef.current = currIds;
      return undefined;
    }

    const isPrefixGrowth =
      !replayBumped &&
      currIds.length > 0 &&
      currIds.length >= prevIds.length &&
      prevIds.every((id, i) => currIds[i] === id) &&
      (currIds.length > prevIds.length || isLiveIncrementalMode) &&
      currIds.length <= MAP_VETO_CARD_COUNT;

    prevReplayNonceRef.current = replayNonce;
    prevCardIdsRef.current = currIds;

    if (cardCount === 0) {
      liveRevealAtRef.current.clear();
      setIsLiveIncrementalMode(false);
      setElapsedMs(0);
      updateLifecycle('hidden');
      return undefined;
    }

    if (isPrefixGrowth) {
      const now = performance.now();
      const map = liveRevealAtRef.current;
      currIds.forEach((id, i) => {
        if (!map.has(id)) {
          // Newly added step starts hidden at translateY(100%) on the first frame so it rises cleanly out of the baseline
          const newlyAdded = i >= prevIds.length;
          map.set(id, newlyAdded ? now + 16 : now - 5000);
        }
      });
      setIsLiveIncrementalMode(true);
      setLiveIncrementalNowMs(now);
      updateLifecycle('visible');

      const animEnd = now + 1000;
      let cancelInterval: (() => void) | null = null;
      const tickLive = () => {
        const ts = performance.now();
        setLiveIncrementalNowMs(ts);
        if (ts >= animEnd && cancelInterval) {
          cancelInterval();
          cancelInterval = null;
        }
      };
      cancelInterval = subscribeUnthrottledInterval(tickLive, 33);
      return () => {
        if (cancelInterval) {
          cancelInterval();
          cancelInterval = null;
        }
      };
    }

    // Standard full broadcast replay timeline:
    // Start in 'hidden' (translateY(100%)) for initial paint, then advance promptly via unthrottled reveal
    // through 'entering' -> 'visible' -> 'exiting' -> 'dismissed' (unmount).
    liveRevealAtRef.current.clear();
    setIsLiveIncrementalMode(false);
    setElapsedMs(0);
    updateLifecycle('hidden');

    const exitCompleteMs = computeMapVetoTimelineExitCompleteMs(Math.max(1, cardCount));
    const unmountBufferMs = 80;
    const unmountAtMs = exitCompleteMs + unmountBufferMs;

    let cancelReveal: (() => void) | null = null;
    let cancelTimelineInterval: (() => void) | null = null;
    let startedAt = 0;

    const startTimeline = () => {
      startedAt = performance.now();
      updateLifecycle('entering');

      const tick = () => {
        const now = performance.now();
        const nextElapsed = Math.max(0, now - startedAt);
        setElapsedMs(nextElapsed);

        if (nextElapsed < unmountAtMs) {
          const computedLifecycle = computeMapVetoOverlayLifecycle({
            cardCount,
            elapsedMs: nextElapsed,
            hasStartedEntry: true,
            isLiveIncrementalMode: false,
            settledImmediately: false,
          });
          updateLifecycle(computedLifecycle === 'dismissed' ? 'exiting' : computedLifecycle);
        } else {
          if (cancelTimelineInterval) {
            cancelTimelineInterval();
            cancelTimelineInterval = null;
          }
          // Reset animation state once dismissed so nothing lingers
          liveRevealAtRef.current.clear();
          setElapsedMs(0);
          updateLifecycle('dismissed');
        }
      };

      cancelTimelineInterval = subscribeUnthrottledInterval(tick, 33);
    };

    cancelReveal = triggerUnthrottledReveal(startTimeline, 24);

    return () => {
      if (cancelReveal) {
        cancelReveal();
        cancelReveal = null;
      }
      if (cancelTimelineInterval) {
        cancelTimelineInterval();
        cancelTimelineInterval = null;
      }
    };
  }, [embedded, forceDismissed, replayNonce, cardIdsSignature, cardCount]);

  const resolveTeamMetaBySlotOrId = (
    slot: 'TEAM_A' | 'TEAM_B' | 'DECIDER' | null,
    teamId: string | null | undefined,
  ): TeamMetadata | null => {
    if (slot === 'TEAM_A') return hydratedTeamA.meta;
    if (slot === 'TEAM_B') return hydratedTeamB.meta;
    if (!teamId) return null;
    if (teamId === matchConfig.teamAId && matchConfig.teamAId !== '') return hydratedTeamA.meta;
    if (teamId === matchConfig.teamBId && matchConfig.teamBId !== '') return hydratedTeamB.meta;
    return teams.find((t) => t.id === teamId) ?? null;
  };

  const forfeitWinner = normalizeForfeitWinner(matchConfig.forfeitWinner);
  const forfeitLabel = normalizeForfeitLabel(matchConfig.forfeitLabel);
  const isForfeitActive = forfeitWinner !== null;
  const forfeitScores = resolveForfeitSeriesScores(matchConfig.seriesFormat, forfeitWinner) ?? {
    teamASeriesScore: 0,
    teamBSeriesScore: 0,
  };

  const winnerTeam = forfeitWinner === 'teamB' ? hydratedTeamB : hydratedTeamA;
  const loserTeam = forfeitWinner === 'teamB' ? hydratedTeamA : hydratedTeamB;
  const winnerLogoBg = resolveTeamLogoBgColor(
    winnerTeam.meta,
    forfeitWinner === 'teamB' ? '#BF8008' : '#0086F8',
  );
  const loserLogoBg = resolveTeamLogoBgColor(
    loserTeam.meta,
    forfeitWinner === 'teamB' ? '#0086F8' : '#BF8008',
  );

  // Completely unmount once the Map Veto overlay finishes its exit slide-down animation
  if ((forceDismissed || (!embedded && lifecycle === 'dismissed')) && !isForfeitActive) {
    return null;
  }

  if (cards.length === 0 && !isForfeitActive) {
    return (
      <div
        data-testid="scene-map-veto"
        data-veto-lifecycle={lifecycle}
        className="relative h-[1080px] w-[1920px] overflow-hidden bg-transparent select-none"
      />
    );
  }

  return (
    <div
      data-testid="scene-map-veto"
      data-veto-lifecycle={lifecycle}
      data-veto-replay-nonce={String(replayNonce)}
      data-forfeit-active={String(isForfeitActive)}
      className="relative h-[1080px] w-[1920px] overflow-hidden bg-transparent select-none"
    >
      {/* ESL Rio 2023 Full-Width Forfeit / Walkover Banner */}
      {isForfeitActive && (
        <div
          data-testid="map-veto-forfeit-banner"
          style={{
            left: '154.4px',
            right: '154.4px',
            top: '50%',
            transform: 'translate3d(0, -56%, 0)',
            backgroundColor: '#030918',
            boxShadow: 'none',
          }}
          className="pointer-events-none absolute z-30 flex items-stretch overflow-hidden rounded-[5px] border border-white/12 border-t-[4px] border-t-[#FFE314]"
        >
          {/* Winning Team Accent Square Logo Tile */}
          <div
            data-testid="map-veto-forfeit-winner-tile"
            style={{ backgroundColor: winnerLogoBg }}
            className="flex h-[208px] w-[208px] shrink-0 items-center justify-center p-5"
          >
            <TeamLogo
              team={winnerTeam.meta}
              size={140}
              colorModeOverride={winnerTeam.meta.logoColorMode ?? 'ORIGINAL'}
            />
          </div>

          {/* Center Winner Info & Yellow Status Badge */}
          <div className="flex flex-1 min-w-0 flex-col justify-center gap-[16px] px-[44px] py-[28px]">
            <div className="flex items-center gap-[16px]">
              <span
                data-testid="map-veto-forfeit-badge"
                style={{
                  fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                  backgroundColor: '#FFE314',
                }}
                className="legend-trim inline-flex items-center justify-center rounded-[5px] px-[18px] py-[9px] text-[22px] font-bold uppercase leading-none tracking-[0.14em] text-[#0B0E14]"
              >
                {forfeitLabel}
              </span>
              <span
                style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
                className="legend-trim text-[19px] font-bold uppercase leading-none tracking-[0.14em] text-[#9FB0D1]"
              >
                {matchConfig.seriesFormat}
              </span>
            </div>

            <SquareWarpText
              text={winnerTeam.meta.name}
              align="left"
              availableWidthPx={760}
              sidePaddingPx={4}
              testId="map-veto-forfeit-winner-name"
              containerClassName="w-full"
              style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
              className="legend-trim text-[62px] font-bold uppercase tracking-[0.04em] text-[#FFFFFF]"
              innerClassName="optical-legend"
            />
          </div>

          {/* Resulting Series Score Column */}
          <div className="flex shrink-0 items-center justify-center border-l border-white/15 bg-[#060F26] px-[38px] tabular-nums">
            <div
              data-testid="map-veto-forfeit-series-score"
              className="flex items-center gap-[14px]"
            >
              <span
                style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
                className={`legend-trim text-[64px] font-bold leading-none ${
                  forfeitWinner === 'teamA' ? 'text-[#FFE314]' : 'text-[#FFFFFF]/35'
                }`}
              >
                {forfeitScores.teamASeriesScore}
              </span>
              <span
                style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
                className="legend-trim text-[36px] font-bold leading-none text-[#FFFFFF]/35"
              >
                –
              </span>
              <span
                style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
                className={`legend-trim text-[64px] font-bold leading-none ${
                  forfeitWinner === 'teamB' ? 'text-[#FFE314]' : 'text-[#FFFFFF]/35'
                }`}
              >
                {forfeitScores.teamBSeriesScore}
              </span>
            </div>
          </div>

          {/* Dimmed Opposing / Eliminated Team Wing */}
          <div
            data-testid="map-veto-forfeit-loser-wing"
            className="flex w-[270px] shrink-0 flex-col items-center justify-center gap-[12px] border-l border-white/15 bg-[#020611] px-[24px] opacity-55"
          >
            <div
              style={{
                backgroundColor: loserLogoBg,
                filter: 'grayscale(100%) brightness(0.75)',
              }}
              className="flex h-[74px] w-[74px] items-center justify-center overflow-hidden rounded-[5px] p-2.5"
            >
              <TeamLogo
                team={loserTeam.meta}
                size={52}
                colorModeOverride={loserTeam.meta.logoColorMode ?? 'ORIGINAL'}
              />
            </div>
            <SquareWarpText
              text={loserTeam.meta.shortName}
              align="center"
              sidePaddingPx={0}
              containerClassName="w-full"
              style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
              className="legend-trim text-[22px] font-bold uppercase leading-none tracking-[0.06em] text-[#FFFFFF]/65 line-through"
            />
            <span
              style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
              className="legend-trim rounded-[5px] bg-white/10 px-[10px] py-[4px] text-[13px] font-bold uppercase leading-none tracking-[0.14em] text-[#FFFFFF]/70"
            >
              {hud.scenes.forfeited}
            </span>
          </div>
        </div>
      )}

      {/* Strictly horizontal lower-third row anchored at left: 154.4px, bottom: 95.8px */}
      {cards.length > 0 && (
      <div
        data-testid="map-veto-strip"
        style={{
          left: '154.4px',
          bottom: '95.8px',
          gap: '20.2px',
          opacity: isForfeitActive ? 0.24 : 1,
          filter: isForfeitActive ? 'grayscale(100%) brightness(0.5)' : 'none',
          transform: isForfeitActive ? 'translate3d(0, 18px, 0) scale(0.96)' : 'translate3d(0, 0, 0) scale(1)',
          transformOrigin: 'bottom center',
          transition: embedded
            ? 'none'
            : `opacity 720ms ${HUD_EASE_OUT}, filter 720ms ${HUD_EASE_IN_OUT}, transform 760ms ${HUD_EASE_OUT}`,
        }}
        className="pointer-events-none absolute flex items-end"
      >
        {cards.map((step, idx) => {
          const liveRevealAt = liveRevealAtRef.current.get(step.id);
          const phase =
            isLiveIncrementalMode && !embedded && liveRevealAt !== undefined
              ? (() => {
                  const isRevealed = liveIncrementalNowMs >= liveRevealAt;
                  const cardAgeMs = Math.max(0, liveIncrementalNowMs - liveRevealAt);
                  const innerVisible = isRevealed && cardAgeMs >= MAP_VETO_INNER_SNAP_DELAY_MS;
                  return {
                    photoVisible: isRevealed,
                    innerBarsVisible: innerVisible,
                    banDimmed: step.action === 'BAN' && innerVisible,
                    exiting: false,
                    exited: false,
                    exitDelayMs: 0,
                  };
                })()
              : !embedded && lifecycle === 'hidden'
              ? {
                  photoVisible: false,
                  innerBarsVisible: false,
                  banDimmed: false,
                  exiting: false,
                  exited: false,
                  exitDelayMs: 0,
                }
              : computeMapVetoCardPhaseState({
                  cardIndex: idx,
                  cardCount,
                  elapsedMs,
                  action: step.action,
                  settledImmediately: embedded,
                });

          const isBan = step.action === 'BAN';
          const isPick = step.action === 'PICK';
          const isDecider = step.action === 'DECIDER';

          const pickerSlot = resolveVetoStepPickerSlot(step, {
            teamAId: matchConfig.teamAId,
            teamBId: matchConfig.teamBId,
            teamAMeta: hydratedTeamA.meta,
            teamBMeta: hydratedTeamB.meta,
          });
          const pickerTeam = isDecider
            ? null
            : resolveTeamMetaBySlotOrId(pickerSlot, step.teamId);
          const pickerAccent = pickerSlot === 'TEAM_B' ? '#BF8008' : '#0086F8';
          const pickerSquareBg = pickerTeam
            ? resolveTeamLogoBgColor(pickerTeam, pickerAccent)
            : pickerAccent;

          const isKnifeSide = isDecider && step.sidePick === 'KNIFE';
          const hasExplicitSidePick = step.sidePick === 'CT' || step.sidePick === 'T';
          const sidePick: TeamSide = step.sidePick === 'T' ? 'T' : 'CT';
          const sidePickSlot = resolveVetoStepSidePickerSlot(step, {
            teamAId: matchConfig.teamAId,
            teamBId: matchConfig.teamBId,
            teamAMeta: hydratedTeamA.meta,
            teamBMeta: hydratedTeamB.meta,
          });
          const sidePickTeam = resolveTeamMetaBySlotOrId(sidePickSlot, step.sidePickTeamId);
          const sidePickFallbackAccent =
            sidePickSlot === 'TEAM_B' ? '#BF8008' : '#0086F8';
          const sidePickSquareBg = sidePickTeam
            ? resolveTeamLogoBgColor(sidePickTeam, sidePickFallbackAccent)
            : sidePickFallbackAccent;

          const mapDefaultWinner =
            (isPick || isDecider) && !isForfeitActive
              ? normalizeForfeitWinner(step.defaultWinner)
              : null;
          const mapDefaultWinLabel = mapDefaultWinner
            ? normalizeMapDefaultWinLabel(step.defaultWinLabel)
            : null;
          const mapDefaultWinTeam =
            mapDefaultWinner === 'teamA'
              ? hydratedTeamA.meta
              : mapDefaultWinner === 'teamB'
              ? hydratedTeamB.meta
              : null;
          const mapDefaultWinBg = mapDefaultWinTeam
            ? resolveTeamLogoBgColor(
                mapDefaultWinTeam,
                mapDefaultWinner === 'teamB' ? '#BF8008' : '#0086F8',
              )
            : '#0086F8';

          const mapTitle = formatVetoMapTitle(step.mapName);
          const mapShot = resolveMapScreenshot(step.mapName, screenshotGameVersion);

          // Hard bottom-baseline clipped slot motion: rise from 100% -> 0% with opacity: 1
          // and retract cleanly from 0% -> 100% back beneath the clipped floor line on exit.
          const cardTranslateY = phase.exiting
            ? '100%'
            : phase.photoVisible
            ? '0%'
            : '100%';
          const cardTransition = embedded
            ? 'none'
            : phase.exiting
            ? `transform ${MAP_VETO_EXIT_DURATION_MS}ms ${HUD_EASE_IN}`
            : `transform 860ms ${HUD_EASE_OUT}`;

          // Map title shifts downward cleanly when the front top header bar flies in
          const titleOffsetY = isBan && phase.banDimmed
            ? '25px'
            : phase.innerBarsVisible
            ? '22px'
            : '0px';
          const titleColor = isBan && phase.banDimmed
            ? 'rgba(255, 255, 255, 0.55)'
            : '#FFFFFF';

          return (
            /* Fixed-height overflow: hidden baseline slot (209.7px x 191.4px) clipping card rise/retract cleanly at the horizontal floor line */
            <div
              key={`${replayNonce}-${step.id}`}
              data-testid={`map-veto-card-slot-${idx}`}
              style={{
                width: '209.7px',
                height: '191.4px',
                overflow: 'hidden',
              }}
              className="relative shrink-0 overflow-hidden rounded-[5px] border-0 bg-transparent shadow-none"
            >
            {/* Exact 209.7px x 191.4px ESL Rio 2023 Map Veto Card Container (overflow: hidden, zero drop shadows) */}
            <div
              data-testid={`map-veto-card-${idx}`}
              data-action={step.action}
              data-photo-visible={String(phase.photoVisible)}
              data-inner-bars-visible={String(phase.innerBarsVisible)}
              data-ban-dimmed={String(phase.banDimmed)}
              data-exiting={String(phase.exiting)}
              style={{
                width: '209.7px',
                height: '191.4px',
                transform: `translate3d(0, ${cardTranslateY}, 0)`,
                opacity: 1,
                transition: cardTransition,
                backfaceVisibility: 'hidden',
              }}
              className="relative h-full w-full overflow-hidden rounded-[5px] border-0 bg-[#060C18] shadow-none will-change-transform"
            >
              {/* Layer 0 (z-0): Full-Bleed Map Background Artwork — smoothly transitions to grayscale on BAN */}
              <div
                data-testid={`map-veto-card-${idx}-photo-box`}
                className="absolute inset-0 z-0 overflow-hidden"
              >
                {mapShot && (
                  <img
                    src={mapShot}
                    alt={mapTitle}
                    style={{
                      filter:
                        isBan && phase.banDimmed
                          ? 'grayscale(100%) brightness(0.6)'
                          : 'grayscale(0%) brightness(1)',
                      transition: embedded
                        ? 'none'
                        : `filter 780ms ${HUD_EASE_OUT}`,
                    }}
                    className="h-full w-full object-cover"
                  />
                )}

                {/* Subtle Contrast Scrim for Title Legibility */}
                <div
                  aria-hidden="true"
                  style={{
                    background:
                      isBan && phase.banDimmed
                        ? 'linear-gradient(180deg, rgba(4,7,14,0.45) 0%, rgba(4,7,14,0.68) 100%)'
                        : 'linear-gradient(180deg, rgba(4,7,14,0.28) 0%, rgba(4,7,14,0.58) 100%)',
                    transition: embedded ? 'none' : `background 720ms ${HUD_EASE_OUT}`,
                  }}
                  className="pointer-events-none absolute inset-0"
                />
              </div>

              {/* Layer 1 (z-10): Uppercase ESL Legend Map Name (exact 26.9px cap-height) */}
              <div
                data-testid={`map-veto-card-${idx}-title`}
                style={{
                  transform: `translate3d(0, ${titleOffsetY}, 0)`,
                  transition: embedded
                    ? 'none'
                    : `transform 760ms ${HUD_EASE_OUT}`,
                }}
                className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-2.5 text-center"
              >
                <SquareWarpText
                  text={mapTitle}
                  align="center"
                  availableWidthPx={190}
                  sidePaddingPx={4}
                  containerClassName="w-full"
                  style={{
                    fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                    fontSize: 'calc(26.9px / var(--legend-cap-ratio, 0.7))',
                    height: 'auto',
                    minHeight: '26.9px',
                    lineHeight: 1,
                    color: titleColor,
                    textBoxTrim: 'trim-both',
                    textBoxEdge: 'cap alphabetic',
                    transition: embedded ? 'none' : `color 680ms ${HUD_EASE_OUT}`,
                  }}
                  className="font-legend font-bold uppercase tracking-[0.04em]"
                  innerClassName="optical-legend"
                />
              </div>

              {/* Layer 2 (z-20): Front Top Header Bar (209.7px x 50.4px) flying in directly over the top edge */}
              <div
                data-testid={`map-veto-card-${idx}-top-bar`}
                style={{
                  position: 'absolute',
                  top: '0px',
                  left: '0px',
                  width: '209.7px',
                  height: '50.4px',
                  transform: phase.innerBarsVisible
                    ? 'translate3d(0, 0, 0)'
                    : 'translate3d(0, -100%, 0)',
                  opacity: phase.innerBarsVisible ? 1 : 0,
                  transition: embedded
                    ? 'none'
                    : `transform 740ms ${HUD_EASE_OUT}, opacity 440ms ${HUD_EASE_OUT}`,
                  backfaceVisibility: 'hidden',
                }}
                className="z-20 flex items-stretch overflow-hidden rounded-none border-0 shadow-none"
              >
                {isDecider ? (
                  <div
                    style={{ height: '50.4px', backgroundColor: '#FFE314' }}
                    className="flex flex-1 items-center justify-center px-2"
                  >
                    <span
                      style={{
                        fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                        fontSize: 'calc(20px / var(--legend-cap-ratio, 0.7))',
                        height: 'auto',
                        minHeight: '20px',
                        lineHeight: 1,
                        textBoxTrim: 'trim-both',
                        textBoxEdge: 'cap alphabetic',
                      }}
                      className="font-legend block font-bold uppercase tracking-[0.05em] text-[#0B0E14]"
                    >
                      <span className="optical-legend">{hud.scenes.decider}</span>
                    </span>
                  </div>
                ) : (
                  <>
                    {/* Left Team Accent Square Logo Tile (50px x 50.4px) */}
                    <div
                      style={{
                        width: '50px',
                        height: '50.4px',
                        backgroundColor: pickerSquareBg,
                      }}
                      className="flex shrink-0 items-center justify-center p-1.5"
                    >
                      {pickerTeam ? (
                        <TeamLogo
                          team={pickerTeam}
                          size={34}
                          colorModeOverride={pickerTeam.logoColorMode ?? 'ORIGINAL'}
                        />
                      ) : (
                        <span className="font-legend legend-trim text-[14px] font-bold uppercase text-white">
                          TM
                        </span>
                      )}
                    </div>

                    {/* Right Action Banner: Solid #FFFFFF for BAN, Solid #FFE314 Yellow for PICK */}
                    <div
                      style={{
                        height: '50.4px',
                        backgroundColor: isBan ? '#FFFFFF' : '#FFE314',
                      }}
                      className="flex flex-1 items-center justify-center px-2"
                    >
                      <span
                        style={{
                          fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                          fontSize: 'calc(20px / var(--legend-cap-ratio, 0.7))',
                          height: 'auto',
                          minHeight: '20px',
                          lineHeight: 1,
                          textBoxTrim: 'trim-both',
                          textBoxEdge: 'cap alphabetic',
                        }}
                        className="font-legend block font-bold uppercase tracking-[0.05em] text-[#0B0E14]"
                      >
                        <span className="optical-legend">{isBan ? hud.scenes.ban : hud.scenes.pick}</span>
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Layer 2 (z-20): Mode A Single-Map Default Win Strip OR Starting-Side / Knife Badge */}
              {mapDefaultWinner && mapDefaultWinTeam ? (
                <div
                  data-testid={`map-veto-card-${idx}-default-win`}
                  data-default-winner={mapDefaultWinner}
                  style={{
                    position: 'absolute',
                    left: '0px',
                    right: '0px',
                    bottom: '0px',
                    height: '32px',
                    backgroundColor: '#FFE314',
                    transform: phase.innerBarsVisible
                      ? 'translate3d(0, 0, 0)'
                      : 'translate3d(0, 100%, 0)',
                    opacity: phase.innerBarsVisible ? 1 : 0,
                    transition: embedded
                      ? 'none'
                      : `transform 720ms ${HUD_EASE_OUT}, opacity 440ms ${HUD_EASE_OUT}`,
                  }}
                  className="z-20 flex items-stretch overflow-hidden rounded-none border-0 shadow-none"
                >
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      backgroundColor: mapDefaultWinBg,
                    }}
                    className="flex shrink-0 items-center justify-center p-1"
                  >
                    <TeamLogo
                      team={mapDefaultWinTeam}
                      size={22}
                      colorModeOverride={mapDefaultWinTeam.logoColorMode ?? 'ORIGINAL'}
                    />
                  </div>
                  <div className="flex flex-1 min-w-0 items-center justify-between gap-1.5 px-2 text-[#0B0E14]">
                    <SquareWarpText
                      text={mapDefaultWinLabel ?? ''}
                      align="left"
                      sidePaddingPx={0}
                      containerClassName="min-w-0 flex-1"
                      style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
                      className="legend-trim text-[10px] font-bold uppercase tracking-[0.04em]"
                    />
                    <span
                      style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
                      className="legend-trim shrink-0 text-[10px] font-bold uppercase tracking-[0.05em]"
                    >
                      {mapDefaultWinTeam.shortName} · W
                    </span>
                  </div>
                </div>
              ) : isKnifeSide ? (
                <div
                  data-testid={`map-veto-card-${idx}-bottom-bar`}
                  data-side-pick="KNIFE"
                  style={{
                    position: 'absolute',
                    right: '8px',
                    bottom: '8px',
                    height: '24px',
                    backgroundColor: '#FFE314',
                    transform: phase.innerBarsVisible
                      ? 'translate3d(0, 0, 0)'
                      : 'translate3d(0, 14px, 0)',
                    opacity: phase.innerBarsVisible ? 1 : 0,
                    transition: embedded
                      ? 'none'
                      : `transform 720ms ${HUD_EASE_OUT}, opacity 440ms ${HUD_EASE_OUT}`,
                  }}
                  className="z-20 flex items-center gap-1.5 overflow-hidden rounded-[5px] border-0 px-2 text-[#0B0E14] shadow-none"
                >
                  <Swords className="h-[13px] w-[13px] shrink-0 text-[#0B0E14]" />
                  <span
                    style={{
                      fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                      fontSize: 'calc(10.5px / var(--legend-cap-ratio, 0.7))',
                      height: 'auto',
                      minHeight: '10.5px',
                      lineHeight: 1,
                      textBoxTrim: 'trim-both',
                      textBoxEdge: 'cap alphabetic',
                    }}
                    className="font-legend font-bold uppercase tracking-[0.05em]"
                  >
                    <span className="optical-legend">KNIFE FOR SIDES</span>
                  </span>
                </div>
              ) : (isPick || isDecider) && hasExplicitSidePick ? (
                <div
                  data-testid={`map-veto-card-${idx}-bottom-bar`}
                  data-side-pick={sidePick}
                  style={{
                    position: 'absolute',
                    right: '8px',
                    bottom: '8px',
                    height: '24px',
                    transform: phase.innerBarsVisible
                      ? 'translate3d(0, 0, 0)'
                      : 'translate3d(0, 14px, 0)',
                    opacity: phase.innerBarsVisible ? 1 : 0,
                    transition: embedded
                      ? 'none'
                      : `transform 720ms ${HUD_EASE_OUT}, opacity 440ms ${HUD_EASE_OUT}`,
                  }}
                  className="z-20 flex items-stretch overflow-hidden rounded-[5px] border-0 bg-[#030918] shadow-none"
                >
                  <div
                    style={{
                      width: '24px',
                      height: '24px',
                      backgroundColor: sidePickSquareBg,
                    }}
                    className="flex shrink-0 items-center justify-center p-0.5"
                  >
                    {sidePickTeam ? (
                      <TeamLogo
                        team={sidePickTeam}
                        size={18}
                        colorModeOverride={sidePickTeam.logoColorMode ?? 'ORIGINAL'}
                      />
                    ) : (
                      <span className="font-legend text-[10px] font-bold uppercase text-white">
                        TM
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 px-2">
                    <img
                      src={sidePick === 'CT' ? '/icons/ct_logo.svg' : '/icons/t_logo.svg'}
                      alt={`${sidePick} Starting Side`}
                      data-testid={`map-veto-card-${idx}-side-emblem`}
                      className="h-[14px] w-[14px] shrink-0 object-contain"
                    />
                    <span
                      style={{
                        color: sidePick === 'CT' ? '#27BFEF' : '#EEBB26',
                        fontSize: 'calc(11px / var(--legend-cap-ratio, 0.7))',
                        height: 'auto',
                        minHeight: '11px',
                        lineHeight: 1,
                        textBoxTrim: 'trim-both',
                        textBoxEdge: 'cap alphabetic',
                      }}
                      className="font-legend font-bold uppercase tracking-[0.06em]"
                    >
                      <span className="optical-legend">{sidePick}</span>
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}
