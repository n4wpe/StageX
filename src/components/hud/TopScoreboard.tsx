import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import { useHudTranslation } from '../../context/LanguageContext';
import { HudComponentAnchor } from './HudComponentAnchor';
import {
  BOMB_DURATION_SECONDS,
  buildScoreboardEyebrowContent,
  clampHostTimescale,
  computeDisplayRoundNumber,
  computeLiveGsiBombRemaining,
  formatSingleMinuteCountdown,
  getOnFireStreakTier,
  getSeriesWinsNeeded,
  isRoundClockWarningActive,
  isScoreboardMatchPausedState,
  FREEZETIME_OPENING_WING_DELAY_MS,
  FREEZETIME_SUBPANEL_EXIT_MS,
  LIVE_OPENING_WING_HOLD_MS,
  MATCH_POINT_CHAMPIONSHIP_DELAY_MS,
  MATCH_POINT_STANDARD_DELAY_MS,
  MATCH_WIN_RETRACT_MS,
  MATCH_WIN_ROUND_HOLD_MS,
  type MatchEndWinnerBannerResult,
  normalizeHexColor,
  OVERTIME_PANEL_SLIDE_MS,
  type OnFireStreakState,
  resolveHighContrastTextColor,
  resolveMatchEndWinnerBanner,
  resolveMatchPointCallout,
  resolveRoundWinWingState,
  resolveScoreboardBombBarAlignment,
  resolveScoreboardOvertimeInfo,
  resolveScoreboardShortTag,
  resolveScoreboardWingFadeTransitions,
  resolveScoreboardWingTextState,
  resolveTeamBroadcastName,
  resolveTeamFullName,
  scaleDurationMs,
  shouldShowMatchPointWingCallout,
  WING_CALLOUT_SLIDE_DURATION_MS,
} from '../../utils/stagexLogic';
import {
  buildWingCalloutLayerStack,
  computeWingCalloutLayerSlideStyle,
  isHigherWingCalloutActive,
  resolveActiveBombWingStates,
  resolveNextWingCalloutLayerPhase,
  resolveRoundWinWings,
  WING_CALLOUT_LAYER_ORDER,
  WING_CALLOUT_LAYER_Z_INDEX,
  type WingCalloutKind,
  type WingCalloutLayerAnimPhase,
  type WingCalloutLayerStackState,
  type WingCalloutState,
} from '../../utils/wingCalloutLayers';
import type { ChromaKeyConfig, TeamSide } from '../../types/stagex';
import {
  getLogoColorFilter,
  resolveTeamLogoBgColor,
} from '../../utils/logoColorMode';
import {
  computeTimeoutHudTransition,
  resolveGsiTimeoutSide,
  resolveTimeoutCalloutWing,
  useTimeoutHudChoreography,
} from '../../utils/timeoutHudChoreography';
import {
  computeTimeoutsCalledSummary,
  TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC,
  TACTICAL_TIMEOUT_MAX_COUNT,
  TACTICAL_TIMEOUT_UPPER_LIMIT,
} from '../../utils/tacticalTimeoutLogic';
import {
  HUD_COMPONENT_TRIGGER_DURATION_MS,
  HUD_COMPONENT_TRIGGER_EASE,
} from '../../utils/hudComponentTriggers';
import {
  HUD_CUBIC_EASE,
  HUD_CUBIC_IN,
  HUD_CUBIC_OUT,
  HUD_EASE_IN,
  HUD_EASE_OUT,
} from '../../utils/hudEasingPresets';
import { useHudComponentTrigger } from './useHudComponentTrigger';
import { useHudWindowBackground } from '../../utils/hudBgLoader';
import type { HudThemeConfig } from '../../types/stagex';
import {
  DEFAULT_HUD_THEME_CONFIG,
  hexWithOpacityPct,
  resolveHudTheme,
  resolveThemedSideColors,
  resolveThemedSideVerticalGradient,
} from '../../utils/hudTheme';
import { ChromaKeyVideoCanvas } from '../shared/ChromaKeyVideoCanvas';
import { SquareWarpText, useUnifiedSquareWarpScale } from '../shared/SquareWarpText';
import {
  scheduleUnthrottledTimeout,
  subscribeUnthrottledInterval,
  triggerUnthrottledReveal,
} from '../../utils/unthrottledTicker';

// TODO: Insert Mockplus SVG/CSS layout here - Top Scoreboard with Center Tournament Emblem Eyebrow, Solid Accent Crest Tiles, Vertical Flanking Map-Win Pips, Directional Planting/Defusing Wings, and Split Bomb-vs-Defuse Bars

const SCORE_ODOMETER_EXIT_MS = 320;
const SCORE_ODOMETER_ENTER_MS = 360;
const SCOREBOARD_WING_EXPAND_DURATION_MS = 520;

const ZERO_METRIC_TRIM_STYLE: React.CSSProperties = {
  lineHeight: 1,
  padding: 0,
  margin: 0,
  textBoxTrim: 'trim-both',
  textBoxEdge: 'cap alphabetic',
};

interface WingCalloutLayerProps {
  kind: WingCalloutKind;
  callout: WingCalloutState | null;
  coveredByHigherLayer: boolean;
  align: 'left' | 'right';
  wingExpanded: boolean;
  fallbackTeamSide: TeamSide;
  hudTheme: HudThemeConfig;
}

const WING_CALLOUT_LINE_SLOT_STYLE: React.CSSProperties = {
  height: 'auto',
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflow: 'visible',
  margin: 0,
  padding: 0,
};

const WING_CALLOUT_CALPS_TEXT_STYLE: React.CSSProperties = {
  fontFamily: "var(--stagex-hud-font-calps, 'Calps Sans', 'Legend', ui-sans-serif, sans-serif)",
  fontSize: 'calc(25px * var(--stagex-hud-scale-calps, 1))',
  fontWeight: 400,
  textTransform: 'uppercase',
  lineHeight: 1,
  overflow: 'visible',
  textShadow: 'none',
  margin: 0,
  padding: 0,
};

const ScorebugCalloutLayerContent: React.FC<{
  callout: WingCalloutState;
  isActive: boolean;
  coveredByHigherLayer: boolean;
  align: 'left' | 'right';
  wingExpanded: boolean;
  fallbackTeamSide: TeamSide;
  hudTheme: HudThemeConfig;
}> = ({
  callout,
  isActive,
  coveredByHigherLayer,
  align,
  wingExpanded,
  fallbackTeamSide,
  hudTheme,
}) => {
  const { hud } = useHudTranslation();
  const [phase, setPhase] = useState<WingCalloutLayerAnimPhase>('hidden');
  const phaseRef = useRef<WingCalloutLayerAnimPhase>('hidden');
  phaseRef.current = phase;
  const cancelRevealRef = useRef<(() => void) | null>(null);
  const cancelResetRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (cancelRevealRef.current) {
      cancelRevealRef.current();
      cancelRevealRef.current = null;
    }
    if (cancelResetRef.current) {
      cancelResetRef.current();
      cancelResetRef.current = null;
    }

    const plan = resolveNextWingCalloutLayerPhase(phaseRef.current, {
      isActive,
      coveredByHigherLayer,
    });

    if (plan.needsRevealRaf) {
      cancelRevealRef.current = triggerUnthrottledReveal(() => {
        cancelRevealRef.current = null;
        phaseRef.current = 'visible';
        setPhase('visible');
      }, 20);
    } else {
      if (phaseRef.current !== plan.nextPhase) {
        phaseRef.current = plan.nextPhase;
        setPhase(plan.nextPhase);
      }
      if (plan.scheduleHoldReset || plan.scheduleExitHidden) {
        cancelResetRef.current = scheduleUnthrottledTimeout(() => {
          cancelResetRef.current = null;
          phaseRef.current = 'hidden';
          setPhase('hidden');
        }, WING_CALLOUT_SLIDE_DURATION_MS + 60);
      }
    }

    return () => {
      if (cancelRevealRef.current) {
        cancelRevealRef.current();
        cancelRevealRef.current = null;
      }
      if (cancelResetRef.current) {
        cancelResetRef.current();
        cancelResetRef.current = null;
      }
    };
  }, [isActive, coveredByHigherLayer]);

  const slideStyle = computeWingCalloutLayerSlideStyle(phase, align);
  const layerZIndex = WING_CALLOUT_LAYER_Z_INDEX[callout.kind];

  const panelBackground =
    callout.kind === 'planting'
      ? resolveThemedSideVerticalGradient('T', hudTheme)
      : callout.kind === 'defusing'
      ? resolveThemedSideVerticalGradient('CT', hudTheme)
      : resolveThemedSideVerticalGradient(callout.teamSide ?? fallbackTeamSide, hudTheme);

  const activeTestId = isActive
    ? callout.kind === 'win'
      ? `scorebug-${align}-win-callout`
      : callout.kind === 'defusing'
      ? `scorebug-${align}-defusing-callout`
      : callout.kind === 'planting'
      ? `scorebug-${align}-planting-callout`
      : callout.kind === 'timeout'
      ? `scorebug-${align}-timeout-callout`
      : `scorebug-${align}-matchpoint-callout`
    : undefined;

  const topTestId = isActive
    ? callout.kind === 'win'
      ? `scorebug-${align}-win-alias`
      : callout.kind === 'planting'
      ? 'scorebug-planter-alias'
      : callout.kind === 'defusing'
      ? 'scorebug-defuser-alias'
      : callout.kind === 'timeout'
      ? `scorebug-${align}-timeout-top`
      : `scorebug-${align}-matchpoint-top`
    : undefined;

  const localizeMatchPointTop = (raw: string): string => {
    switch (raw.trim().toUpperCase()) {
      case 'MATCH':
        return hud.scoreboard.matchUpper;
      case 'SERIES':
        return hud.scoreboard.seriesUpper;
      case 'MAP':
        return hud.scoreboard.mapUpper;
      case 'CHAMPIONSHIP':
        return hud.scoreboard.championshipUpper;
      default:
        return raw;
    }
  };

  const topLineText =
    callout.kind === 'win'
      ? hud.scoreboard.winsThe
      : callout.kind === 'matchpoint'
      ? localizeMatchPointTop(callout.alias)
      : callout.alias;
  const bottomLineText =
    callout.kind === 'win'
      ? hud.scoreboard.roundUpper
      : callout.kind === 'planting' && callout.subtitle === 'IS PLANTING'
      ? hud.scoreboard.isPlantingUpper
      : callout.kind === 'defusing' && callout.subtitle === 'IS DEFUSING'
      ? hud.scoreboard.isDefusingUpper
      : callout.kind === 'matchpoint' && callout.subtitle === 'POINT'
      ? hud.scoreboard.pointUpper
      : callout.subtitle;
  const contentWidthPx = (wingExpanded ? 255 : 127) - 2;
  const isDefusingWithKit = callout.kind === 'defusing' && Boolean(callout.hasKit);
  // Reserve exact 2px free zone on each side (4px total) + 3.7px gap + 16.6px defuse kit icon
  const defuseTextMaxWidthPx = Math.max(20, contentWidthPx - 4 - 3.7 - 16.6);
  const { unifiedScaleX, lineReporters } = useUnifiedSquareWarpScale(2);

  return (
    <div
      data-testid={activeTestId}
      data-callout-kind={callout.kind}
      data-callout-layer={callout.kind}
      data-layer-phase={phase}
      data-active={String(isActive)}
      data-slide-duration-ms={String(WING_CALLOUT_SLIDE_DURATION_MS)}
      data-slide-easing={slideStyle.shown ? 'ease-out-smooth-end' : 'ease-in-smooth-start'}
      aria-hidden={!isActive}
      style={{
        zIndex: layerZIndex,
        background: panelBackground,
        transform: slideStyle.transform,
        transitionProperty: 'transform',
        transitionDuration: slideStyle.transitionDuration,
        transitionTimingFunction: slideStyle.transitionTimingFunction,
        backfaceVisibility: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        rowGap: '5.5px',
        paddingTop: 0,
        paddingBottom: 0,
        paddingLeft: align === 'left' ? '2px' : '0px',
        paddingRight: align === 'right' ? '2px' : '0px',
        boxShadow: 'none',
      }}
      className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden border-0 text-center shadow-none"
    >
      {/* Outermost 2px Solid Black Vertical Edge Line (#000000) — flush against the team logo tile boundary, riding in sync with the 1000ms wing slide */}
      <div
        data-testid={isActive ? `scorebug-${align}-callout-outer-line` : undefined}
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          width: '2px',
          backgroundColor: '#000000',
          boxShadow: 'none',
          ...(align === 'left' ? { left: 0 } : { right: 0 }),
        }}
        className="pointer-events-none z-10 border-0 shadow-none"
      />

      {/* Unified Line 1 (Cap-trimmed Calps Sans Regular, 5.5px gap above Line 2 across win/plant/defuse/matchpoint/timeout, whole-block warped) */}
      <div style={WING_CALLOUT_LINE_SLOT_STYLE}>
        <SquareWarpText
          text={topLineText}
          align="center"
          availableWidthPx={contentWidthPx}
          sidePaddingPx={isDefusingWithKit ? 2 : 8}
          externalScaleX={unifiedScaleX}
          onScaleMeasure={lineReporters[0]}
          testId={topTestId}
          style={WING_CALLOUT_CALPS_TEXT_STYLE}
          containerClassName="w-full overflow-visible"
          className="font-calps font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
          innerClassName="wing-callout-line-trim overflow-visible"
        />
      </div>

      {/* Unified Line 2 (Cap-trimmed Calps Sans Regular, paired with defuse kit icon when defuser has a kit, whole-block warped) */}
      <div style={WING_CALLOUT_LINE_SLOT_STYLE}>
        {isDefusingWithKit ? (
          <div
            data-testid={`scorebug-${align}-defuse-with-kit-row`}
            className="inline-flex max-w-full items-center justify-center gap-[3.7px] overflow-visible px-[2px]"
          >
            <SquareWarpText
              text={bottomLineText}
              align="center"
              availableWidthPx={defuseTextMaxWidthPx}
              sidePaddingPx={0}
              externalScaleX={unifiedScaleX}
              onScaleMeasure={lineReporters[1]}
              fitLayoutWidth
              style={WING_CALLOUT_CALPS_TEXT_STYLE}
              containerClassName="overflow-visible"
              className="font-calps font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
              innerClassName="wing-callout-line-trim overflow-visible"
            />
            <span
              data-testid={`scorebug-${align}-defuse-kit-icon`}
              aria-label={hud.scoreboard.defuseKitAria}
              style={{
                width: '16.6px',
                height: '17.3px',
                backgroundColor: '#A5F3FC',
                WebkitMaskImage: "url('/icons/defusekit.svg')",
                maskImage: "url('/icons/defusekit.svg')",
                WebkitMaskRepeat: 'no-repeat',
                maskRepeat: 'no-repeat',
                WebkitMaskPosition: 'center',
                maskPosition: 'center',
                WebkitMaskSize: 'contain',
                maskSize: 'contain',
                flexShrink: 0,
                display: 'inline-block',
              }}
            />
          </div>
        ) : (
          <SquareWarpText
            text={bottomLineText}
            align="center"
            availableWidthPx={contentWidthPx}
            sidePaddingPx={8}
            externalScaleX={unifiedScaleX}
            onScaleMeasure={lineReporters[1]}
            style={WING_CALLOUT_CALPS_TEXT_STYLE}
            containerClassName="w-full overflow-visible"
            className="font-calps font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
            innerClassName="wing-callout-line-trim overflow-visible"
          />
        )}
      </div>
    </div>
  );
};

const ScorebugCalloutLayer: React.FC<WingCalloutLayerProps> = ({
  callout,
  coveredByHigherLayer,
  align,
  wingExpanded,
  fallbackTeamSide,
  hudTheme,
}) => {
  const lastCalloutRef = useRef<WingCalloutState | null>(null);
  const lastWingExpandedRef = useRef<boolean>(wingExpanded);
  if (callout) {
    lastCalloutRef.current = callout;
    lastWingExpandedRef.current = wingExpanded;
  }
  const displayCallout = callout ?? lastCalloutRef.current;
  const displayWingExpanded = callout ? wingExpanded : lastWingExpandedRef.current;
  if (!displayCallout) return null;

  return (
    <ScorebugCalloutLayerContent
      callout={displayCallout}
      isActive={Boolean(callout)}
      coveredByHigherLayer={coveredByHigherLayer}
      align={align}
      wingExpanded={displayWingExpanded}
      fallbackTeamSide={fallbackTeamSide}
      hudTheme={hudTheme}
    />
  );
};

const ScorebugWingCalloutStack: React.FC<{
  stack: WingCalloutLayerStackState;
  align: 'left' | 'right';
  wingExpanded: boolean;
  fallbackTeamSide: TeamSide;
  hudTheme: HudThemeConfig;
}> = ({ stack, align, wingExpanded, fallbackTeamSide, hudTheme }) => (
  <>
    {WING_CALLOUT_LAYER_ORDER.map((kind) => (
      <ScorebugCalloutLayer
        key={kind}
        kind={kind}
        callout={stack[kind]}
        coveredByHigherLayer={isHigherWingCalloutActive(kind, stack)}
        align={align}
        wingExpanded={wingExpanded}
        fallbackTeamSide={fallbackTeamSide}
        hudTheme={hudTheme}
      />
    ))}
  </>
);

const CenterBombResultSpotlight: React.FC<{
  c4State: 'exploded' | 'defused';
  topLine: string;
  bottomLine: string;
}> = ({ c4State, topLine, bottomLine }) => {
  const { unifiedScaleX, lineReporters } = useUnifiedSquareWarpScale(2);
  const lineStyle: React.CSSProperties = {
    lineHeight: 1,
    textBoxTrim: 'trim-both',
    textBoxEdge: 'cap alphabetic',
  };
  return (
    <div
      data-testid="scorebug-center-c4-spotlight"
      data-c4-state={c4State}
      style={{
        rowGap: '9.2px',
        border: 'none',
        boxShadow: 'none',
      }}
      className="flex h-full w-full flex-col items-center justify-center border-0 text-center shadow-none"
    >
      <SquareWarpText
        text={topLine}
        align="center"
        availableWidthPx={110}
        sidePaddingPx={6}
        externalScaleX={unifiedScaleX}
        onScaleMeasure={lineReporters[0]}
        containerClassName="w-full"
        style={lineStyle}
        className="font-intel-clear intel-cap-121 font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
        innerClassName="optical-intel"
      />
      <SquareWarpText
        text={bottomLine}
        align="center"
        availableWidthPx={110}
        sidePaddingPx={6}
        externalScaleX={unifiedScaleX}
        onScaleMeasure={lineReporters[1]}
        containerClassName="w-full"
        style={lineStyle}
        className="font-intel-clear intel-cap-121 font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
        innerClassName="optical-intel"
      />
    </div>
  );
};

const CenterMatchPausedCallout: React.FC = () => {
  const { hud } = useHudTranslation();
  const { unifiedScaleX, lineReporters } = useUnifiedSquareWarpScale(2);
  const pausedWords = hud.scoreboard.matchPausedUpper.trim().split(/\s+/).filter(Boolean);
  const splitIdx = pausedWords.length >= 2 ? Math.ceil(pausedWords.length / 2) : 1;
  const pausedTop = pausedWords.length >= 2 ? pausedWords.slice(0, splitIdx).join(' ') : hud.scoreboard.matchPausedUpper;
  const pausedBottom = pausedWords.length >= 2 ? pausedWords.slice(splitIdx).join(' ') : hud.timeout.pause;
  return (
    <div
      data-testid="scorebug-center-match-paused"
      style={{
        rowGap: '5.5px',
        paddingTop: 0,
        paddingBottom: 0,
        border: 'none',
        boxShadow: 'none',
      }}
      className="flex h-full w-full flex-col items-center justify-center border-0 text-center shadow-none"
    >
      <div style={WING_CALLOUT_LINE_SLOT_STYLE}>
        <SquareWarpText
          text={pausedTop}
          align="center"
          availableWidthPx={110}
          sidePaddingPx={8}
          externalScaleX={unifiedScaleX}
          onScaleMeasure={lineReporters[0]}
          testId="scorebug-center-match-paused-top"
          style={WING_CALLOUT_CALPS_TEXT_STYLE}
          containerClassName="w-full overflow-visible"
          className="font-calps font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
          innerClassName="wing-callout-line-trim overflow-visible"
        />
      </div>
      <div style={WING_CALLOUT_LINE_SLOT_STYLE}>
        <SquareWarpText
          text={pausedBottom}
          align="center"
          availableWidthPx={110}
          sidePaddingPx={8}
          externalScaleX={unifiedScaleX}
          onScaleMeasure={lineReporters[1]}
          testId="scorebug-center-match-paused-bottom"
          style={WING_CALLOUT_CALPS_TEXT_STYLE}
          containerClassName="w-full overflow-visible"
          className="font-calps font-normal uppercase tracking-[0.02em] text-[#FFFFFF]"
          innerClassName="wing-callout-line-trim overflow-visible"
        />
      </div>
    </div>
  );
};

const CenterTimeoutHourglass: React.FC<{ color: string; label: string }> = ({ color, label }) => (
  <div
    data-testid="scorebug-center-hourglass"
    aria-label={label}
    className="flex h-full w-full items-center justify-center"
  >
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ color }}
      aria-hidden="true"
    >
      <path
        d="M6.5 3.5H17.5M6.5 20.5H17.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="square"
      />
      <path
        d="M8 3.5V7.2C8 8.8 9.1 10.2 10.6 11L12 12L10.6 13C9.1 13.8 8 15.2 8 16.8V20.5H16V16.8C16 15.2 14.9 13.8 13.4 13L12 12L13.4 11C14.9 10.2 16 8.8 16 7.2V3.5H8Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="miter"
      />
      <path
        d="M9.7 7.3H14.3L12 10.1L9.7 7.3Z"
        fill="currentColor"
        fillOpacity="0.85"
      />
      <path
        d="M9.3 19H14.7L12 15.9L9.3 19Z"
        fill="currentColor"
      />
    </svg>
  </div>
);

type MatchEndSequencePhase = 'ROUND_WIN_HOLD' | 'RETRACTING' | 'MATCH_WIN_BANNER';

interface MatchEndSequenceState extends MatchEndWinnerBannerResult {
  phase: MatchEndSequencePhase;
  isPreviewTest: boolean;
}

interface ScoreOdometerDigitProps {
  score: number;
  color: string;
  testId: string;
}

const ScoreOdometerDigit: React.FC<ScoreOdometerDigitProps> = ({ score, color, testId }) => {
  const prevScoreRef = useRef<number>(score);
  const cancelTimerRef = useRef<(() => void) | null>(null);
  const [rollState, setRollState] = useState<{
    outgoing: number | null;
    incoming: number;
    phase: 'idle' | 'exiting' | 'entering';
    nonce: number;
  }>({
    outgoing: null,
    incoming: score,
    phase: 'idle',
    nonce: 0,
  });

  useEffect(() => {
    const prev = prevScoreRef.current;
    if (score === prev) return;

    if (cancelTimerRef.current) {
      cancelTimerRef.current();
      cancelTimerRef.current = null;
    }

    if (score > prev) {
      const nextNonce = Date.now();
      // Phase 1: slide the previous map score completely out first
      setRollState({
        outgoing: prev,
        incoming: score,
        phase: 'exiting',
        nonce: nextNonce,
      });
      cancelTimerRef.current = scheduleUnthrottledTimeout(() => {
        // Phase 2: only after the old score has fully exited, slide the new score in
        setRollState({
          outgoing: null,
          incoming: score,
          phase: 'entering',
          nonce: nextNonce,
        });
        cancelTimerRef.current = scheduleUnthrottledTimeout(() => {
          setRollState((cur) => ({ ...cur, phase: 'idle' }));
          cancelTimerRef.current = null;
        }, SCORE_ODOMETER_ENTER_MS + 40);
      }, SCORE_ODOMETER_EXIT_MS);
    } else {
      setRollState((cur) => ({
        outgoing: null,
        incoming: score,
        phase: 'idle',
        nonce: cur.nonce,
      }));
    }

    prevScoreRef.current = score;
  }, [score]);

  useEffect(() => {
    return () => {
      if (cancelTimerRef.current) {
        cancelTimerRef.current();
      }
    };
  }, []);

  const isRolling = rollState.phase !== 'idle';

  return (
    <div
      data-testid={`${testId}-odometer`}
      data-rolling={String(isRolling)}
      data-phase={rollState.phase}
      className="relative h-full w-full overflow-hidden"
    >
      {rollState.phase === 'exiting' && rollState.outgoing !== null ? (
        <span
          key={`out-${rollState.nonce}`}
          data-testid={`${testId}-outgoing`}
          aria-hidden="true"
          style={{ color }}
          className="animate-score-odometer-out absolute inset-0 flex items-center justify-center font-legend scorebug-cap-58 font-normal tracking-normal tabular-nums"
        >
          <span className="optical-legend">{rollState.outgoing}</span>
        </span>
      ) : (
        <span
          key={rollState.phase === 'entering' ? `in-${rollState.nonce}` : 'rest'}
          data-testid={testId}
          style={{ color }}
          className={`${
            rollState.phase === 'entering' ? 'animate-score-odometer-in' : ''
          } absolute inset-0 flex items-center justify-center font-legend scorebug-cap-58 font-normal tracking-normal tabular-nums`}
        >
          <span className="optical-legend">{rollState.incoming}</span>
        </span>
      )}
    </div>
  );
};

interface VerticalMapWinPipsProps {
  winsNeeded: number;
  seriesScore: number;
  sideColor: string;
  teamSide: 'CT' | 'T';
  side: 'left' | 'right';
  winnerPipColor: string;
  hidePips?: boolean;
  hudTheme: HudThemeConfig;
}

const VerticalMapWinPips: React.FC<VerticalMapWinPipsProps> = ({
  winsNeeded,
  seriesScore,
  sideColor,
  teamSide,
  side,
  winnerPipColor,
  hidePips = false,
  hudTheme,
}) => {
  const prevScoreRef = useRef(seriesScore);
  const [flashingIndex, setFlashingIndex] = useState<number | null>(null);

  useEffect(() => {
    if (seriesScore > prevScoreRef.current) {
      setFlashingIndex(seriesScore - 1);
      const cancel = scheduleUnthrottledTimeout(() => setFlashingIndex(null), 480);
      prevScoreRef.current = seriesScore;
      return cancel;
    }
    prevScoreRef.current = seriesScore;
    return undefined;
  }, [seriesScore]);

  const pipCount = hidePips || winsNeeded <= 1 ? 0 : winsNeeded >= 3 ? 3 : 2;
  const gapClass = pipCount >= 3 ? 'gap-[5.3px]' : 'gap-[12px]';
  const columnGradient = resolveThemedSideVerticalGradient(teamSide, hudTheme);

  return (
    <div
      data-testid={`scorebug-${side}-series-pips`}
      data-pip-count={String(pipCount)}
      data-side-color={sideColor}
      style={{
        background: columnGradient,
      }}
      className={`relative z-10 box-border flex h-[50px] w-[32px] shrink-0 flex-col-reverse items-center justify-center ${gapClass} border-0 shadow-none`}
    >
      {Array.from({ length: pipCount }).map((_, idx) => {
        const won = idx < seriesScore;
        const isFlashing = won && flashingIndex === idx;
        return (
          <span
            key={idx}
            data-testid={`scorebug-${side}-pip-${idx}`}
            data-won={String(won)}
            data-winner-color={won ? winnerPipColor : undefined}
            style={
              won
                ? {
                    backgroundColor: winnerPipColor,
                    transitionTimingFunction: HUD_EASE_OUT,
                  }
                : {
                    backgroundColor: '#000000',
                    transitionTimingFunction: HUD_EASE_IN,
                  }
            }
            className={`block h-[9px] w-[24px] shrink-0 rounded-none border-0 shadow-none transition-colors duration-[400ms] ${
              won && isFlashing ? 'animate-pip-flash' : ''
            }`}
          />
        );
      })}
    </div>
  );
};

interface OnFireLogoAuraProps {
  fireState: OnFireStreakState;
  sideColor: string;
  testIdPrefix: string;
  videoUrl?: string;
  chromaKey?: ChromaKeyConfig;
}

const OnFireLogoAura: React.FC<OnFireLogoAuraProps> = ({
  fireState,
  sideColor,
  testIdPrefix,
  videoUrl,
  chromaKey,
}) => {
  const [videoFailed, setVideoFailed] = useState(false);
  const trimmedVideoUrl = (videoUrl ?? '').trim();

  useEffect(() => {
    setVideoFailed(false);
  }, [trimmedVideoUrl]);

  const useCustomVideo = fireState.isOnFire && Boolean(trimmedVideoUrl) && !videoFailed;
  const isGifVideo = useCustomVideo && /\.gif(?:[?#]|$)/i.test(trimmedVideoUrl);

  return (
    <div
      data-testid={`${testIdPrefix}-on-fire-aura`}
      data-active={String(fireState.isOnFire)}
      data-tier={fireState.tier}
      data-vfx-mode={useCustomVideo ? 'video' : 'fallback'}
      style={{
        opacity: fireState.isOnFire ? 1 : 0,
        transition: `opacity 450ms ${fireState.isOnFire ? HUD_CUBIC_OUT : HUD_CUBIC_IN}`,
      }}
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <div
        style={{
          background: `radial-gradient(110% 95% at 50% 100%, rgba(255, 69, 0, ${
            0.55 * fireState.glowIntensity
          }) 0%, rgba(255, 140, 0, ${0.38 * fireState.glowIntensity}) 44%, ${sideColor}22 78%, transparent 100%)`,
        }}
        className="absolute inset-0"
      />

      {useCustomVideo ? (
        <div className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden">
          {isGifVideo ? (
            <img
              src={trimmedVideoUrl}
              alt=""
              data-testid={`${testIdPrefix}-on-fire-video`}
              onError={() => setVideoFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <ChromaKeyVideoCanvas
              src={trimmedVideoUrl}
              chromaKey={chromaKey}
              muted
              autoPlay
              loop
              playsInline
              preload="auto"
              width={140}
              height={100}
              onError={() => setVideoFailed(true)}
              className="h-full w-full object-cover object-bottom"
              testId={`${testIdPrefix}-on-fire-video`}
            />
          )}
        </div>
      ) : (
        <svg
          viewBox="0 0 70 50"
          preserveAspectRatio="none"
          className="animate-stagex-flame-a absolute inset-x-0 bottom-0 h-full w-full opacity-90"
        >
          <defs>
            <linearGradient id={`${testIdPrefix}-flame-grad-a`} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#FF4500" stopOpacity="0.88" />
              <stop offset="48%" stopColor="#FF8C00" stopOpacity="0.62" />
              <stop offset="85%" stopColor="#FFD000" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#FFD000" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0,50 L0,32 Q10,16 17,31 Q26,8 35,27 Q45,7 54,28 Q62,16 70,31 L70,50 Z"
            fill={`url(#${testIdPrefix}-flame-grad-a)`}
          />
        </svg>
      )}

      <div
        data-testid={`${testIdPrefix}-on-fire-rim`}
        className="animate-stagex-fire-rim absolute inset-0"
      />
    </div>
  );
};

interface ScoreboardEyebrowHeaderProps {
  panelRef?: (node: HTMLDivElement | null) => void;
  eyebrowBgStyle: React.CSSProperties;
  bgOpacity: number;
  trophyBaseColor: string;
  leftTournamentTitle: string;
  rightCombinedText: string;
  hasCustomTrophyIcon: boolean;
  trophyIconUrl: string;
  trophyIconFilter?: string;
  onTrophyError: () => void;
}

const ScoreboardEyebrowHeader = React.memo<ScoreboardEyebrowHeaderProps>(
  function ScoreboardEyebrowHeader({
    panelRef,
    eyebrowBgStyle,
    bgOpacity,
    leftTournamentTitle,
    rightCombinedText,
    hasCustomTrophyIcon,
    trophyIconUrl,
    trophyIconFilter,
    onTrophyError,
  }) {
    return (
      <div
        data-testid="scorebug-eyebrow-row"
        style={{ width: '708px', height: '23px' }}
        className="relative grid h-[23px] w-[708px] shrink-0 grid-cols-[1fr_52px_1fr] items-center overflow-visible rounded-t-none rounded-b-none border-0 px-3 ring-0 shadow-none"
      >
        <div
          ref={panelRef}
          aria-hidden="true"
          style={{ ...eyebrowBgStyle, opacity: bgOpacity }}
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-t-none rounded-b-none"
        />
        <div
          data-testid="scorebug-eyebrow-left"
          className="relative z-10 flex h-full min-w-0 items-center justify-end pr-2 overflow-visible"
        >
          {leftTournamentTitle && (
            <SquareWarpText
              text={leftTournamentTitle}
              align="right"
              availableWidthPx={308}
              sidePaddingPx={2}
              containerClassName="h-full w-full"
              style={{
                ...ZERO_METRIC_TRIM_STYLE,
                fontSize: 'calc(18.6px * var(--stagex-hud-scale-calps, 1))',
                height: 'auto',
              }}
              className="font-calps font-normal tracking-[0.02em] text-[#F4F6FA]/95"
              innerClassName="inline-flex items-center"
            />
          )}
        </div>

        {/* Center Spacer Column for Tournament Emblem */}
        <span aria-hidden="true" className="block h-full w-[52px]" />

        {/* Center Tournament Emblem Overlay (Exact 32.7 × 31.4 px, vertically centered on top header bar) */}
        <div
          data-testid="scorebug-eyebrow-center-emblem"
          data-emblem-kind={hasCustomTrophyIcon ? 'custom-trophy' : 'default-trophy'}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: '32.7px',
            height: '31.4px',
          }}
          className="pointer-events-none z-[25] flex items-center justify-center overflow-visible"
        >
          {hasCustomTrophyIcon ? (
            <img
              src={trophyIconUrl}
              alt={leftTournamentTitle ? `${leftTournamentTitle} Trophy` : 'Trophy'}
              referrerPolicy="no-referrer"
              onError={onTrophyError}
              style={{
                width: '32.7px',
                height: '31.4px',
                ...(trophyIconFilter ? { filter: trophyIconFilter } : {}),
              }}
              className="h-full w-full object-contain object-center"
            />
          ) : (
            <img
              src="/nothing.png"
              alt=""
              aria-label="Trophy Icon"
              draggable={false}
              style={{
                width: '32.7px',
                height: '31.4px',
                ...(trophyIconFilter ? { filter: trophyIconFilter } : {}),
              }}
              className="h-full w-full shrink-0 object-contain object-center select-none pointer-events-none"
            />
          )}
        </div>

        <div
          data-testid="scorebug-eyebrow-right"
          className="relative z-10 flex h-full min-w-0 items-center justify-start gap-1.5 pl-2 overflow-visible"
        >
          <SquareWarpText
            text={rightCombinedText}
            align="left"
            availableWidthPx={308}
            sidePaddingPx={2}
            containerClassName="h-full w-full"
            style={{
              ...ZERO_METRIC_TRIM_STYLE,
              fontSize: 'calc(18.6px * var(--stagex-hud-scale-calps, 1))',
              height: 'auto',
            }}
            className="font-calps font-normal tracking-[0.02em] text-[#F4F6FA]/95"
            innerClassName="inline-flex items-center"
          />
        </div>
      </div>
    );
  },
);

interface ScoreboardTeamLogoTileProps {
  side: 'left' | 'right';
  seriesFormat: string;
  pipCount: number;
  logoBg: string;
  logoUrl: string;
  logoFilter?: string;
  fullName: string;
  shortName: string;
  sideColor: string;
  fireState: OnFireStreakState;
  onFireVideoUrl?: string;
  onFireChromaKey?: ChromaKeyConfig;
}

const ScoreboardTeamLogoTile = React.memo<ScoreboardTeamLogoTileProps>(
  function ScoreboardTeamLogoTile({
    side,
    seriesFormat,
    pipCount,
    logoBg,
    logoUrl,
    logoFilter,
    fullName,
    shortName,
    sideColor,
    fireState,
    onFireVideoUrl,
    onFireChromaKey,
  }) {
    return (
      <div
        data-testid={`scorebug-${side}-logo-box`}
        data-series-format={seriesFormat}
        data-pip-count={String(pipCount)}
        data-on-fire={String(fireState.isOnFire)}
        data-fire-tier={fireState.tier}
        data-win-streak={String(fireState.winStreak)}
        style={{ backgroundColor: logoBg }}
        className="relative z-10 box-border flex h-[50px] w-[70px] shrink-0 items-center justify-center overflow-hidden border-0 p-0"
      >
        <OnFireLogoAura
          fireState={fireState}
          sideColor={sideColor}
          testIdPrefix={`scorebug-${side}`}
          videoUrl={onFireVideoUrl}
          chromaKey={onFireChromaKey}
        />
        <div className="relative z-10 flex h-full w-full items-center justify-center">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={fullName}
              referrerPolicy="no-referrer"
              style={logoFilter ? { filter: logoFilter } : undefined}
              className="h-[35px] w-[35px] object-contain"
            />
          ) : (
            <SquareWarpText
              text={shortName}
              align="center"
              availableWidthPx={70}
              sidePaddingPx={6}
              containerClassName="h-full w-full"
              className="font-legend text-[20px] font-bold uppercase leading-none tracking-normal text-[#0B0E14]"
              innerClassName="optical-legend"
            />
          )}
        </div>
      </div>
    );
  },
  (prev, next) =>
    prev.side === next.side &&
    prev.seriesFormat === next.seriesFormat &&
    prev.pipCount === next.pipCount &&
    prev.logoBg === next.logoBg &&
    prev.logoUrl === next.logoUrl &&
    prev.logoFilter === next.logoFilter &&
    prev.fullName === next.fullName &&
    prev.shortName === next.shortName &&
    prev.sideColor === next.sideColor &&
    prev.fireState.isOnFire === next.fireState.isOnFire &&
    prev.fireState.tier === next.fireState.tier &&
    prev.fireState.winStreak === next.fireState.winStreak &&
    (prev.onFireVideoUrl ?? '') === (next.onFireVideoUrl ?? '') &&
    prev.onFireChromaKey?.enabled === next.onFireChromaKey?.enabled &&
    prev.onFireChromaKey?.keyColor === next.onFireChromaKey?.keyColor &&
    prev.onFireChromaKey?.similarity === next.onFireChromaKey?.similarity &&
    prev.onFireChromaKey?.smoothness === next.onFireChromaKey?.smoothness &&
    prev.onFireChromaKey?.spillReduction === next.onFireChromaKey?.spillReduction,
);

export interface TopScoreboardProps {
  hideMapWinPips?: boolean;
  hideEyebrowHeader?: boolean;
}

export const TopScoreboard: React.FC<TopScoreboardProps> = ({
  hideMapWinPips = false,
  hideEyebrowHeader = false,
}) => {
  const { hud, format } = useHudTranslation();
  const {
    live,
    matchConfig,
    audioConfig,
    overlayFlags,
    updateOverlayFlags,
    timeoutState,
    branding,
    tournament,
    fixtures,
    normalizedHud,
    preferredCsVersion,
  } = useStageX();
  const { standardHudHidden, standardHudReturnDelayMs } = useTimeoutHudChoreography();
  const gsiTimeoutSide = resolveGsiTimeoutSide(
    live.round.phaseCountdownType,
    live.round.phase,
  );
  const activeTimeoutCallingSide = timeoutState.isActive
    ? timeoutState.callingSide
    : gsiTimeoutSide;
  const isTacticalTimeoutOnScoreboard =
    (timeoutState.isActive || gsiTimeoutSide !== null) &&
    (activeTimeoutCallingSide === 'CT' || activeTimeoutCallingSide === 'T');
  const effectiveHudHidden =
    !hideMapWinPips &&
    !hideEyebrowHeader &&
    standardHudHidden &&
    !isTacticalTimeoutOnScoreboard;
  const showScoreboard = overlayFlags.showScoreboard ?? true;
  const scoreboardTrigger = useHudComponentTrigger({
    isVisible: showScoreboard,
    component: 'SCOREBOARD',
    triggerNonce: overlayFlags.hudTriggerNonce,
    triggerTarget: overlayFlags.hudTriggerTarget,
  });
  const scoreboardHidden = effectiveHudHidden || scoreboardTrigger.isConcealed;
  const choreoTransition = computeTimeoutHudTransition(
    effectiveHudHidden,
    standardHudReturnDelayMs,
  );
  const scoreboardTransitionDurationMs = scoreboardTrigger.skipTransition
    ? 0
    : !effectiveHudHidden && scoreboardTrigger.isConcealed
    ? HUD_COMPONENT_TRIGGER_DURATION_MS
    : choreoTransition.durationMs;
  const scoreboardTransitionDelayMs =
    scoreboardTrigger.skipTransition || scoreboardTrigger.isConcealed
      ? 0
      : choreoTransition.delayMs;
  const scoreboardTransitionEasing =
    !effectiveHudHidden && scoreboardTrigger.isConcealed
      ? HUD_COMPONENT_TRIGGER_EASE
      : choreoTransition.easing;
  const masterHudBgUrl = branding.masterHudBgUrl;
  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);

  const [trophyIconFailed, setTrophyIconFailed] = useState(false);
  const handleTrophyError = useCallback(() => setTrophyIconFailed(true), []);
  useEffect(() => {
    setTrophyIconFailed(false);
  }, [branding.trophyIconUrl]);

  const leftTeam = normalizedHud.leftTeam;
  const rightTeam = normalizedHud.rightTeam;

  const leftFullName = resolveTeamFullName(leftTeam.meta);
  const rightFullName = resolveTeamFullName(rightTeam.meta);
  const leftShortTag = resolveScoreboardShortTag(leftTeam.meta);
  const rightShortTag = resolveScoreboardShortTag(rightTeam.meta);

  const leftFire = getOnFireStreakTier(leftTeam.winStreak);
  const rightFire = getOnFireStreakTier(rightTeam.winStreak);

  const effectiveHalftimeFormat =
    live.gameSource === 'CSGO_LEGACY'
      ? 'CSGO_MR15'
      : live.gameSource === 'CS2'
      ? 'CS2_MR12'
      : preferredCsVersion === 'CSGO_LEGACY'
      ? 'CSGO_MR15'
      : preferredCsVersion === 'CS2'
      ? 'CS2_MR12'
      : audioConfig.halftimeFormat;
  const isRegulationMr15 = effectiveHalftimeFormat === 'CSGO_MR15';
  const regulationMaxRounds = isRegulationMr15 ? 30 : 24;
  const isOverlayMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('overlay') === 'true';

  const hostTimescale = clampHostTimescale(live.round.hostTimescale, 1);

  const [displayPhaseSec, setDisplayPhaseSec] = useState<number>(live.round.phaseEndsInSec);
  const isPhaseClockPaused =
    live.round.phaseCountdownType === 'paused' ||
    live.round.phaseCountdownType === 'admin_pause';
  const lastPhaseSyncRef = useRef<{ sec: number; atMs: number; paused: boolean; timescale: number }>({
    sec: live.round.phaseEndsInSec,
    atMs: Date.now(),
    paused: isPhaseClockPaused,
    timescale: hostTimescale,
  });

  useEffect(() => {
    lastPhaseSyncRef.current = {
      sec: live.round.phaseEndsInSec,
      atMs: Date.now(),
      paused: isPhaseClockPaused,
      timescale: hostTimescale,
    };
    setDisplayPhaseSec(live.round.phaseEndsInSec);
  }, [live.round.phaseEndsInSec, live.round.phase, live.round.phaseCountdownType, isPhaseClockPaused]);

  useEffect(() => {
    const prev = lastPhaseSyncRef.current;
    if (Math.abs(prev.timescale - hostTimescale) < 0.004) return;
    const now = Date.now();
    const currentSec = prev.paused
      ? Math.max(0, prev.sec)
      : Math.max(0, prev.sec - Math.max(0, (now - prev.atMs) / 1000) * prev.timescale);
    lastPhaseSyncRef.current = {
      sec: currentSec,
      atMs: now,
      paused: prev.paused,
      timescale: hostTimescale,
    };
  }, [hostTimescale]);

  useEffect(() => {
    return subscribeUnthrottledInterval(() => {
      const { sec, atMs, paused, timescale } = lastPhaseSyncRef.current;
      const nextRaw = paused
        ? Math.max(0, sec)
        : Math.max(0, sec - Math.max(0, (Date.now() - atMs) / 1000) * timescale);
      const nextCeil = Math.ceil(nextRaw);
      setDisplayPhaseSec((prev) => (Math.ceil(prev) === nextCeil ? prev : nextRaw));
    }, 100);
  }, []);

  const winsNeeded = getSeriesWinsNeeded(matchConfig.seriesFormat);
  const bestOfNum =
    matchConfig.seriesFormat === 'BO5'
      ? 5
      : matchConfig.seriesFormat === 'BO3'
      ? 3
      : matchConfig.seriesFormat === 'BO2'
      ? 2
      : 1;

  // Split Eyebrow Header Strings
  const activeFixture =
    fixtures.find(
      (f) =>
        (f.teamAId === matchConfig.teamAId && f.teamBId === matchConfig.teamBId) ||
        (f.teamAId === matchConfig.teamBId && f.teamBId === matchConfig.teamAId),
    ) ?? fixtures.find((f) => f.status === 'LIVE');

  const eyebrow = buildScoreboardEyebrowContent({
    tournamentTitle: branding.tournamentTitle,
    tournamentName: tournament.name,
    stageSubtitle: branding.stageSubtitle,
    season: tournament.season,
    fixtureStageSubtitle: activeFixture?.stageSubtitle,
    fixtureBroadcastHeadline: activeFixture?.broadcastHeadline,
    bestOf: bestOfNum,
  });

  const bombState = normalizedHud.c4.state;
  const isPlanting = bombState === 'planting';
  const isPlanted = bombState === 'planted';
  const isDefusing = bombState === 'defusing';
  const isDefused =
    bombState === 'defused' ||
    (live.round.phase === 'over' && live.round.winReason === 'bomb_defused');
  const isExploded =
    bombState === 'exploded' ||
    (live.round.phase === 'over' && live.round.winReason === 'bomb_exploded');

  const defuseStartedAtRef = useRef<{
    baseRemainingSec: number;
    anchoredAtMs: number;
    totalSec: number;
    timescale: number;
  } | null>(null);
  const defuseFillRef = useRef<HTMLDivElement | null>(null);
  const bombFillRef = useRef<HTMLDivElement | null>(null);
  const timeoutFillRef = useRef<HTMLDivElement | null>(null);

  const plantingPlayer =
    normalizedHud.tTeam.players.find(
      (p) =>
        (normalizedHud.c4.playerAlias &&
          p.alias.toLowerCase() === normalizedHud.c4.playerAlias.toLowerCase()) ||
        p.hasBomb,
    ) ??
    normalizedHud.tTeam.players.find((p) => p.isAlive) ??
    null;

  const defusingPlayer =
    normalizedHud.ctTeam.players.find(
      (p) =>
        normalizedHud.c4.playerAlias &&
        p.alias.toLowerCase() === normalizedHud.c4.playerAlias.toLowerCase(),
    ) ??
    normalizedHud.ctTeam.players.find((p) => p.isAlive && p.hasDefuseKit) ??
    normalizedHud.ctTeam.players.find((p) => p.isAlive) ??
    null;

  const defuserHasKit = Boolean(overlayFlags.testDefusingPreview)
    ? Boolean(overlayFlags.testDefusingHasKitPreview)
    : Boolean(defusingPlayer?.hasDefuseKit);
  const defuseTotalSec = defuserHasKit ? 5 : 10;

  useEffect(() => {
    if (isDefusing) {
      if (
        defuseStartedAtRef.current === null ||
        defuseStartedAtRef.current.totalSec !== defuseTotalSec
      ) {
        const countdownHint =
          typeof normalizedHud.c4.defuseRemainingSec === 'number' &&
          Number.isFinite(normalizedHud.c4.defuseRemainingSec) &&
          normalizedHud.c4.defuseRemainingSec > 0 &&
          normalizedHud.c4.defuseRemainingSec <= defuseTotalSec + 0.25
            ? Math.min(defuseTotalSec, normalizedHud.c4.defuseRemainingSec)
            : live.round.phaseCountdownType === 'defuse' &&
              live.round.phaseEndsInSec > 0 &&
              live.round.phaseEndsInSec <= defuseTotalSec
            ? live.round.phaseEndsInSec
            : defuseTotalSec;
        defuseStartedAtRef.current = {
          baseRemainingSec: countdownHint,
          anchoredAtMs: performance.now(),
          totalSec: defuseTotalSec,
          timescale: hostTimescale,
        };
      } else if (Math.abs(defuseStartedAtRef.current.timescale - hostTimescale) >= 0.004) {
        const nowPerf = performance.now();
        const prev = defuseStartedAtRef.current;
        const elapsedSec = Math.max(0, (nowPerf - prev.anchoredAtMs) / 1000) * prev.timescale;
        defuseStartedAtRef.current = {
          baseRemainingSec: Math.max(0, prev.baseRemainingSec - elapsedSec),
          anchoredAtMs: nowPerf,
          totalSec: prev.totalSec,
          timescale: hostTimescale,
        };
      }
    } else {
      defuseStartedAtRef.current = null;
    }
  }, [
    isDefusing,
    defuseTotalSec,
    normalizedHud.c4.defuseRemainingSec,
    live.round.phaseCountdownType,
    live.round.phaseEndsInSec,
    hostTimescale,
  ]);

  const nowWallMs = Date.now();
  const nowPerfMs = performance.now();
  const hasLiveGsiDefuseClock =
    isDefusing &&
    !overlayFlags.testDefusingPreview &&
    typeof normalizedHud.c4.defuseRemainingSec === 'number' &&
    Number.isFinite(normalizedHud.c4.defuseRemainingSec) &&
    typeof normalizedHud.c4.defuseSyncedAtMs === 'number' &&
    Number.isFinite(normalizedHud.c4.defuseSyncedAtMs);

  const liveDefuseStats = hasLiveGsiDefuseClock
    ? computeLiveGsiBombRemaining({
        isActive: true,
        totalSeconds: defuseTotalSec,
        gsiRemainingSec: normalizedHud.c4.defuseRemainingSec,
        gsiSyncedAtMs: normalizedHud.c4.defuseSyncedAtMs,
        gsiPaused: normalizedHud.c4.bombPaused,
        liveUpdatedAtMs: live.updatedAt,
        nowMs: nowWallMs,
        timescale: hostTimescale,
      })
    : null;

  const fallbackRemainingDefuseSec =
    isDefusing && defuseStartedAtRef.current !== null
      ? Math.max(
          0,
          defuseStartedAtRef.current.baseRemainingSec -
            Math.max(0, (nowPerfMs - defuseStartedAtRef.current.anchoredAtMs) / 1000) *
              defuseStartedAtRef.current.timescale,
        )
      : 0;

  const remainingDefuseSec = liveDefuseStats
    ? liveDefuseStats.remainingSec
    : fallbackRemainingDefuseSec;
  const defuseRemainingPct = isDefusing
    ? Math.max(
        0,
        Math.min(100, (remainingDefuseSec / defuseTotalSec) * 100),
      )
    : 0;

  const bombTotalSec =
    typeof normalizedHud.c4.bombTotalSeconds === 'number' &&
    Number.isFinite(normalizedHud.c4.bombTotalSeconds) &&
    normalizedHud.c4.bombTotalSeconds > 0
      ? normalizedHud.c4.bombTotalSeconds
      : BOMB_DURATION_SECONDS;

  const bombPlantedLatchRef = useRef<number | null>(null);
  useEffect(() => {
    if (isPlanted || isDefusing) {
      if (normalizedHud.c4.bombPlantedAtMs) {
        bombPlantedLatchRef.current = normalizedHud.c4.bombPlantedAtMs;
      } else if (bombPlantedLatchRef.current === null) {
        const remainingGuess =
          live.round.phaseCountdownType === 'bomb' &&
          live.round.phaseEndsInSec > 0 &&
          live.round.phaseEndsInSec <= bombTotalSec
            ? live.round.phaseEndsInSec
            : bombTotalSec;
        bombPlantedLatchRef.current =
          Date.now() - ((bombTotalSec - remainingGuess) * 1000) / hostTimescale;
      }
    } else {
      bombPlantedLatchRef.current = null;
    }
  }, [
    isPlanted,
    isDefusing,
    normalizedHud.c4.bombPlantedAtMs,
    live.round.phaseCountdownType,
    live.round.phaseEndsInSec,
    bombTotalSec,
    hostTimescale,
  ]);

  const effectivePlantedAtMs =
    normalizedHud.c4.bombPlantedAtMs ?? bombPlantedLatchRef.current;

  const liveBombStats = computeLiveGsiBombRemaining({
    isActive: isPlanted || isDefusing,
    totalSeconds: bombTotalSec,
    gsiRemainingSec: normalizedHud.c4.bombRemainingSec,
    gsiSyncedAtMs: normalizedHud.c4.bombSyncedAtMs,
    gsiPaused: normalizedHud.c4.bombPaused,
    liveUpdatedAtMs: live.updatedAt,
    bombPlantedAtMs: effectivePlantedAtMs,
    nowMs: nowWallMs,
    timescale: hostTimescale,
  });
  const bombProgressPct = liveBombStats.progressPct;
  const c4PulseScale = 1;

  const liveBombInputsRef = useRef({
    isPlanted: false,
    isDefusing: false,
    hasLiveGsiDefuseClock: false,
    defuseTotalSec: 10,
    defuseRemainingSec: normalizedHud.c4.defuseRemainingSec,
    defuseSyncedAtMs: normalizedHud.c4.defuseSyncedAtMs,
    bombTotalSec: BOMB_DURATION_SECONDS,
    bombRemainingSec: normalizedHud.c4.bombRemainingSec,
    bombSyncedAtMs: normalizedHud.c4.bombSyncedAtMs,
    bombPaused: normalizedHud.c4.bombPaused,
    liveUpdatedAt: live.updatedAt,
    effectivePlantedAtMs,
    hostTimescale,
  });
  liveBombInputsRef.current = {
    isPlanted,
    isDefusing,
    hasLiveGsiDefuseClock,
    defuseTotalSec,
    defuseRemainingSec: normalizedHud.c4.defuseRemainingSec,
    defuseSyncedAtMs: normalizedHud.c4.defuseSyncedAtMs,
    bombTotalSec,
    bombRemainingSec: normalizedHud.c4.bombRemainingSec,
    bombSyncedAtMs: normalizedHud.c4.bombSyncedAtMs,
    bombPaused: normalizedHud.c4.bombPaused,
    liveUpdatedAt: live.updatedAt,
    effectivePlantedAtMs,
    hostTimescale,
  };

  useEffect(() => {
    if (!isPlanted && !isDefusing) return undefined;
    const syncBarDom = () => {
      const inputs = liveBombInputsRef.current;
      const wallMs = Date.now();
      const perfMs = performance.now();
      if (bombFillRef.current) {
        const stats = computeLiveGsiBombRemaining({
          isActive: inputs.isPlanted || inputs.isDefusing,
          totalSeconds: inputs.bombTotalSec,
          gsiRemainingSec: inputs.bombRemainingSec,
          gsiSyncedAtMs: inputs.bombSyncedAtMs,
          gsiPaused: inputs.bombPaused,
          liveUpdatedAtMs: inputs.liveUpdatedAt,
          bombPlantedAtMs: inputs.effectivePlantedAtMs,
          nowMs: wallMs,
          timescale: inputs.hostTimescale,
        });
        bombFillRef.current.style.transform = `scaleX(${Math.max(0, Math.min(1, stats.progressPct / 100))})`;
      }
      if (defuseFillRef.current && inputs.isDefusing) {
        let defusePct = 0;
        if (inputs.hasLiveGsiDefuseClock) {
          const stats = computeLiveGsiBombRemaining({
            isActive: true,
            totalSeconds: inputs.defuseTotalSec,
            gsiRemainingSec: inputs.defuseRemainingSec,
            gsiSyncedAtMs: inputs.defuseSyncedAtMs,
            gsiPaused: inputs.bombPaused,
            liveUpdatedAtMs: inputs.liveUpdatedAt,
            nowMs: wallMs,
            timescale: inputs.hostTimescale,
          });
          defusePct = (stats.remainingSec / inputs.defuseTotalSec) * 100;
        } else if (defuseStartedAtRef.current !== null) {
          const rem = Math.max(
            0,
            defuseStartedAtRef.current.baseRemainingSec -
              Math.max(0, (perfMs - defuseStartedAtRef.current.anchoredAtMs) / 1000) *
                defuseStartedAtRef.current.timescale,
          );
          defusePct = (rem / inputs.defuseTotalSec) * 100;
        }
        defuseFillRef.current.style.transform = `scaleX(${Math.max(0, Math.min(1, defusePct / 100))})`;
      }
    };
    syncBarDom();
    return subscribeUnthrottledInterval(syncBarDom, 50);
  }, [isPlanted, isDefusing]);

  const isFreezetime = live.round.phase === 'freezetime';

  // Symmetric 5-second wing choreography:
  // - Retract team long names -> team tags 5 seconds into the live round (LIVE_OPENING_WING_HOLD_MS)
  // - Expand team tags -> team long names 5 seconds into freezetime (FREEZETIME_OPENING_WING_DELAY_MS)
  const prevRoundPhaseRef = useRef(live.round.phase);
  const prevMapPhaseRef = useRef(live.map.phase);
  const liveOpeningHoldCancelRef = useRef<(() => void) | null>(null);
  const freezetimeOpeningDelayCancelRef = useRef<(() => void) | null>(null);
  const [liveOpeningHoldActive, setLiveOpeningHoldActive] = useState(false);
  const [freezetimeOpeningDelayActive, setFreezetimeOpeningDelayActive] = useState(false);

  useEffect(() => {
    const prevPhase = prevRoundPhaseRef.current;
    const prevMapPhase = prevMapPhaseRef.current;
    const currentPhase = live.round.phase;
    const currentMapPhase = live.map.phase;
    prevMapPhaseRef.current = currentMapPhase;
    if (prevPhase === currentPhase) return;
    prevRoundPhaseRef.current = currentPhase;

    if (
      currentPhase === 'freezetime' &&
      (prevPhase === 'live' || prevPhase === 'over') &&
      prevMapPhase !== 'warmup'
    ) {
      if (
        overlayFlags.testRoundWinPreview ||
        overlayFlags.testMatchPausedPreview ||
        overlayFlags.testPlantingPreview ||
        overlayFlags.testDefusingPreview ||
        overlayFlags.testMatchPointPreview
      ) {
        updateOverlayFlags({
          testRoundWinPreview: null,
          testMatchPausedPreview: false,
          testPlantingPreview: false,
          testDefusingPreview: false,
          testMatchPointPreview: null,
        });
      }

      if (freezetimeOpeningDelayCancelRef.current) {
        freezetimeOpeningDelayCancelRef.current();
      }
      setFreezetimeOpeningDelayActive(true);
      freezetimeOpeningDelayCancelRef.current = scheduleUnthrottledTimeout(() => {
        setFreezetimeOpeningDelayActive(false);
        freezetimeOpeningDelayCancelRef.current = null;
      }, scaleDurationMs(FREEZETIME_OPENING_WING_DELAY_MS, hostTimescale));
    } else if (currentPhase !== 'freezetime') {
      if (freezetimeOpeningDelayCancelRef.current) {
        freezetimeOpeningDelayCancelRef.current();
        freezetimeOpeningDelayCancelRef.current = null;
      }
      setFreezetimeOpeningDelayActive(false);
    }

    if (currentPhase === 'live' && prevPhase === 'freezetime') {
      if (liveOpeningHoldCancelRef.current) {
        liveOpeningHoldCancelRef.current();
      }
      setLiveOpeningHoldActive(true);
      liveOpeningHoldCancelRef.current = scheduleUnthrottledTimeout(() => {
        setLiveOpeningHoldActive(false);
        liveOpeningHoldCancelRef.current = null;
      }, scaleDurationMs(LIVE_OPENING_WING_HOLD_MS, hostTimescale));
    } else if (currentPhase !== 'live') {
      if (liveOpeningHoldCancelRef.current) {
        liveOpeningHoldCancelRef.current();
        liveOpeningHoldCancelRef.current = null;
      }
      setLiveOpeningHoldActive(false);
    }
  }, [
    live.round.phase,
    hostTimescale,
    overlayFlags.testRoundWinPreview,
    overlayFlags.testMatchPausedPreview,
    overlayFlags.testPlantingPreview,
    overlayFlags.testDefusingPreview,
    overlayFlags.testMatchPointPreview,
    updateOverlayFlags,
  ]);

  useEffect(() => {
    return () => {
      if (liveOpeningHoldCancelRef.current) {
        liveOpeningHoldCancelRef.current();
      }
      if (freezetimeOpeningDelayCancelRef.current) {
        freezetimeOpeningDelayCancelRef.current();
      }
    };
  }, []);

  // Freezetime matchpoint wing timers:
  // - MAP / POINT & SERIES / POINT slide in 1.0s (1000ms) after freezetime begins
  // - CHAMPIONSHIP / POINT slides in 5.0s (5000ms) after freezetime begins
  // - Immediately resets to 0 when freezetime ends so the wing slides cleanly back out (1000ms)
  const [freezetimeMatchPointElapsedMs, setFreezetimeMatchPointElapsedMs] = useState(0);

  useEffect(() => {
    if (!isFreezetime) {
      setFreezetimeMatchPointElapsedMs(0);
      return undefined;
    }

    setFreezetimeMatchPointElapsedMs(0);
    const cancelStandard = scheduleUnthrottledTimeout(() => {
      setFreezetimeMatchPointElapsedMs((prev) =>
        Math.max(prev, MATCH_POINT_STANDARD_DELAY_MS),
      );
    }, MATCH_POINT_STANDARD_DELAY_MS);
    const cancelChampionship = scheduleUnthrottledTimeout(() => {
      setFreezetimeMatchPointElapsedMs((prev) =>
        Math.max(prev, MATCH_POINT_CHAMPIONSHIP_DELAY_MS),
      );
    }, MATCH_POINT_CHAMPIONSHIP_DELAY_MS);

    return () => {
      cancelStandard();
      cancelChampionship();
    };
  }, [isFreezetime]);

  const isTimeout = gsiTimeoutSide === 'CT' || gsiTimeoutSide === 'T';
  const isMatchPausedCenter = isScoreboardMatchPausedState(
    live.round.phaseCountdownType,
    Boolean(overlayFlags.testMatchPausedPreview),
    {
      pauseBugMode: overlayFlags.pauseBugMode,
      timeoutActive: timeoutState.isActive,
      timeoutCallingSide: timeoutState.callingSide,
      roundPhase: live.round.phase,
      excludeTeamTimeouts: true,
    },
  );

  const displayRound = computeDisplayRoundNumber(live.map.round, live.round.phase, {
    ctScore: live.map.ctScore,
    tScore: live.map.tScore,
    mapPhase: live.map.phase,
  });

  const overtimeInfo = resolveScoreboardOvertimeInfo({
    displayRound,
    regulationMaxRounds,
    leftScore: leftTeam.roundScore,
    rightScore: rightTeam.roundScore,
    roundPhase: live.round.phase,
    mapPhase: live.map.phase,
  });

  const roundLabel =
    live.map.phase === 'warmup'
      ? hud.scoreboard.warmup
      : isTimeout
      ? hud.scoreboard.timeout
      : format(hud.scoreboard.roundLabel, { round: displayRound });

  const isClockWarningRed = isRoundClockWarningActive({
    remainingSeconds: displayPhaseSec,
    roundPhase: live.round.phase,
    mapPhase: live.map.phase,
    hasLiveSignal: Boolean(live.updatedAt && live.updatedAt > 0),
  });

  const leftSideColor = resolveThemedSideColors(leftTeam.side, hudTheme).bottom;
  const rightSideColor = resolveThemedSideColors(rightTeam.side, hudTheme).bottom;

  const leftLogoBg = resolveTeamLogoBgColor(leftTeam.meta, leftSideColor);
  const rightLogoBg = resolveTeamLogoBgColor(rightTeam.meta, rightSideColor);
  const leftWinnerPipColor = hudTheme.mapScoreAccentColor;
  const rightWinnerPipColor = hudTheme.mapScoreAccentColor;

  const planterAlias =
    normalizedHud.c4.playerAlias || plantingPlayer?.alias || hud.scoreboard.terroristFallback;
  const defuserAlias =
    normalizedHud.c4.playerAlias || defusingPlayer?.alias || hud.scoreboard.counterTerroristFallback;

  const {
    isRoundOver: rawIsRoundOver,
    isDefusedLive: rawIsDefusedLive,
    isExplodedLive: rawIsExplodedLive,
  } = resolveRoundWinWingState({
    roundPhase: live.round.phase,
    mapPhase: live.map.phase,
    winTeam: live.round.winTeam,
    winReason: live.round.winReason,
    bombState,
  });

  // Two-Stage Match-End Sequence:
  // Stage 1 (0..5000ms): 965px WINS THE ROUND celebration ->
  // Retract (5000..5850ms): 965px -> 709px smooth retract ->
  // Stage 2 (5850ms+): Center Split-Out [TEAM BROADCAST NAME] WINS THE MATCH Banner
  const [matchEndSeq, setMatchEndSeq] = useState<MatchEndSequenceState | null>(null);
  const matchWinHoldCancelRef = useRef<(() => void) | null>(null);
  const matchWinRetractCancelRef = useRef<(() => void) | null>(null);
  const prevTestMatchWinNonceRef = useRef<number>(
    overlayFlags.testMatchWinBannerNonce ?? 0,
  );
  const prevClearMatchWinNonceRef = useRef<number>(
    overlayFlags.testMatchWinClearNonce ?? 0,
  );
  const prevDetectedMatchWinnerKeyRef = useRef<string | null>(null);

  const clearMatchWinTimers = () => {
    if (matchWinHoldCancelRef.current) {
      matchWinHoldCancelRef.current();
      matchWinHoldCancelRef.current = null;
    }
    if (matchWinRetractCancelRef.current) {
      matchWinRetractCancelRef.current();
      matchWinRetractCancelRef.current = null;
    }
  };

  const startMatchEndSequence = (
    winner: MatchEndWinnerBannerResult,
    isPreviewTest: boolean,
  ) => {
    clearMatchWinTimers();
    if (winner.isDraw && !winner.roundWinnerSide) {
      setMatchEndSeq({
        ...winner,
        phase: 'MATCH_WIN_BANNER',
        isPreviewTest,
      });
      return;
    }
    setMatchEndSeq({
      ...winner,
      phase: 'ROUND_WIN_HOLD',
      isPreviewTest,
    });
    matchWinHoldCancelRef.current = scheduleUnthrottledTimeout(() => {
      matchWinHoldCancelRef.current = null;
      setMatchEndSeq((cur) =>
        cur ? { ...cur, phase: 'RETRACTING' } : { ...winner, phase: 'RETRACTING', isPreviewTest },
      );
      matchWinRetractCancelRef.current = scheduleUnthrottledTimeout(() => {
        matchWinRetractCancelRef.current = null;
        setMatchEndSeq((cur) =>
          cur
            ? { ...cur, phase: 'MATCH_WIN_BANNER' }
            : { ...winner, phase: 'MATCH_WIN_BANNER', isPreviewTest },
        );
      }, MATCH_WIN_RETRACT_MS);
    }, MATCH_WIN_ROUND_HOLD_MS);
  };

  useEffect(() => {
    return () => {
      clearMatchWinTimers();
    };
  }, []);

  const detectedMatchWinner = resolveMatchEndWinnerBanner({
    mapPhase: live.map.phase,
    roundPhase: live.round.phase,
    roundWinTeam: live.round.winTeam,
    bombState,
    winReason: live.round.winReason,
    leftTeam,
    rightTeam,
    halftimeFormat: effectiveHalftimeFormat,
  });

  const currentTestNonce = overlayFlags.testMatchWinBannerNonce ?? 0;
  const currentClearNonce = overlayFlags.testMatchWinClearNonce ?? 0;

  useEffect(() => {
    if (currentClearNonce !== prevClearMatchWinNonceRef.current) {
      prevClearMatchWinNonceRef.current = currentClearNonce;
      clearMatchWinTimers();
      setMatchEndSeq(null);
    }
  }, [currentClearNonce]);

  useEffect(() => {
    if (currentTestNonce === prevTestMatchWinNonceRef.current) {
      return;
    }
    prevTestMatchWinNonceRef.current = currentTestNonce;
    if (currentTestNonce <= 0) {
      return;
    }
    if (leftTeam.roundScore > 0 && leftTeam.roundScore === rightTeam.roundScore) {
      startMatchEndSequence(
        {
          side: 'draw',
          isDraw: true,
          roundWinnerSide: null,
          winnerBroadcastName: 'DRAW',
          accentColor: '#282828',
          textColor: '#FFFFFF',
          bannerText: 'MATCH DRAW',
        },
        true,
      );
      return;
    }
    const previewSide: 'left' | 'right' =
      rightTeam.roundScore > leftTeam.roundScore ? 'right' : 'left';
    const previewTeam = previewSide === 'left' ? leftTeam : rightTeam;
    const previewFallback = previewSide === 'left' ? leftSideColor : rightSideColor;
    const accentColor = normalizeHexColor(
      previewTeam.meta.primaryColor || previewTeam.meta.logoBgColor,
      previewFallback,
    );
    const textColor = resolveHighContrastTextColor(accentColor);
    const winnerBroadcastName = resolveTeamBroadcastName(previewTeam.meta);
    startMatchEndSequence(
      {
        side: previewSide,
        winnerBroadcastName,
        accentColor,
        textColor,
        bannerText: `${winnerBroadcastName} WINS THE MATCH`,
      },
      true,
    );
  }, [
    currentTestNonce,
    leftTeam,
    rightTeam,
    leftSideColor,
    rightSideColor,
  ]);

  useEffect(() => {
    if (!detectedMatchWinner) {
      prevDetectedMatchWinnerKeyRef.current = null;
      if (
        matchEndSeq &&
        !matchEndSeq.isPreviewTest &&
        (live.map.phase === 'warmup' ||
          (live.map.phase === 'live' && live.round.phase === 'freezetime') ||
          (leftTeam.roundScore === 0 && rightTeam.roundScore === 0))
      ) {
        clearMatchWinTimers();
        setMatchEndSeq(null);
      }
      return;
    }

    const nextKey = `${detectedMatchWinner.side}:${detectedMatchWinner.bannerText}:${live.map.phase}:${leftTeam.roundScore}-${rightTeam.roundScore}`;
    const prevKey = prevDetectedMatchWinnerKeyRef.current;
    if (prevKey === null) {
      prevDetectedMatchWinnerKeyRef.current = nextKey;
      startMatchEndSequence(detectedMatchWinner, false);
    } else if (prevKey !== nextKey && (!matchEndSeq || matchEndSeq.isPreviewTest)) {
      prevDetectedMatchWinnerKeyRef.current = nextKey;
      startMatchEndSequence(detectedMatchWinner, false);
    }
  }, [
    detectedMatchWinner,
    live.map.phase,
    live.round.phase,
    leftTeam.roundScore,
    rightTeam.roundScore,
    matchEndSeq,
  ]);

  const isMatchEndHold = matchEndSeq?.phase === 'ROUND_WIN_HOLD';
  const isMatchEndRetracting = matchEndSeq?.phase === 'RETRACTING';
  const isMatchEndBanner = matchEndSeq?.phase === 'MATCH_WIN_BANNER';
  const isMatchEndActive = Boolean(matchEndSeq);

  const isRoundOver = isMatchEndHold
    ? true
    : isMatchEndRetracting || isMatchEndBanner
    ? false
    : rawIsRoundOver;
  const isDefusedLive =
    isMatchEndActive && matchEndSeq?.isPreviewTest
      ? false
      : isMatchEndRetracting || isMatchEndBanner
      ? false
      : rawIsDefusedLive;
  const isExplodedLive =
    isMatchEndActive && matchEndSeq?.isPreviewTest
      ? false
      : isMatchEndRetracting || isMatchEndBanner
      ? false
      : rawIsExplodedLive;

  const isPreviewRoundWinLeft =
    !isMatchEndActive && overlayFlags.testRoundWinPreview === 'left';
  const isPreviewRoundWinRight =
    !isMatchEndActive && overlayFlags.testRoundWinPreview === 'right';
  const isCenterClockRoundOver =
    live.round.phase === 'over' ||
    live.round.phaseCountdownType === 'over' ||
    isPreviewRoundWinLeft ||
    isPreviewRoundWinRight;
  const isPreviewPlanting =
    !isMatchEndActive && Boolean(overlayFlags.testPlantingPreview);
  const isPreviewDefusing =
    !isMatchEndActive && Boolean(overlayFlags.testDefusingPreview);

  const matchEndRoundWinSide = matchEndSeq
    ? matchEndSeq.roundWinnerSide !== undefined
      ? matchEndSeq.roundWinnerSide
      : matchEndSeq.side === 'left' || matchEndSeq.side === 'right'
      ? matchEndSeq.side
      : null
    : null;

  const previewRoundWinSide: 'left' | 'right' | null = isPreviewRoundWinLeft
    ? 'left'
    : isPreviewRoundWinRight
    ? 'right'
    : null;

  const { leftWinsRound, rightWinsRound } = resolveRoundWinWings({
    leftTeamSide: leftTeam.side,
    rightTeamSide: rightTeam.side,
    isMatchEndHold,
    isMatchEndRetracting,
    isMatchEndBanner,
    matchEndRoundWinSide,
    previewRoundWinSide,
    isRoundOver,
    winTeam: live.round.winTeam,
    isDefusedLive,
    isExplodedLive,
    winReason: live.round.winReason,
  });

  const { isActivelyPlanting, isActivelyDefusing, isBombPlantedLive } =
    resolveActiveBombWingStates({
      isMatchEndActive,
      hasRoundWinCallout: Boolean(leftWinsRound || rightWinsRound),
      isRoundOver,
      isDefusedLive,
      isExplodedLive,
      isPreviewPlanting,
      isPreviewDefusing,
      isPlanting,
      isPlanted,
      isDefusing,
    });

  const isPreviewPointCallout =
    !isMatchEndActive && Boolean(overlayFlags.testMatchPointPreview);
  const previewPointWing: 'left' | 'right' =
    overlayFlags.testMatchPointSidePreview === 'right' ? 'right' : 'left';

  const hasRoundWinCallout = Boolean(leftWinsRound || rightWinsRound);
  const hasUrgentCalloutForWing = Boolean(
    hasRoundWinCallout ||
      (isActivelyPlanting && (leftTeam.side === 'T' || rightTeam.side === 'T')) ||
      (isActivelyDefusing && (leftTeam.side === 'CT' || rightTeam.side === 'CT')),
  );
  const isScoreboardNoTagMode = Boolean(overlayFlags.scoreboardNoTagMode);
  const baseWingTextState = resolveScoreboardWingTextState(
    live.round.phase,
    live.map.phase,
    {
      liveOpeningHoldActive,
      freezetimeOpeningDelayActive,
      hasLivePlantOrDefuseCallout: Boolean(
        !isMatchEndActive && (isActivelyPlanting || isActivelyDefusing),
      ),
      hasRoundWinCallout,
      noTagMode: isScoreboardNoTagMode,
    },
  );
  const isWingExpanded = isScoreboardNoTagMode
    ? true
    : isMatchEndRetracting || isMatchEndBanner
    ? false
    : isPreviewRoundWinLeft ||
      isPreviewRoundWinRight ||
      isPreviewPlanting ||
      isPreviewDefusing ||
      isMatchEndHold
    ? false
    : (isTacticalTimeoutOnScoreboard || isPreviewPointCallout) && !hasUrgentCalloutForWing
    ? true
    : baseWingTextState.isWingExpanded;

  const [isWingExpandedSettled, setIsWingExpandedSettled] = useState<boolean>(isWingExpanded);
  useEffect(() => {
    if (!isWingExpanded) {
      setIsWingExpandedSettled(false);
      return undefined;
    }
    if (isWingExpandedSettled) {
      return undefined;
    }
    return scheduleUnthrottledTimeout(() => {
      setIsWingExpandedSettled(true);
    }, SCOREBOARD_WING_EXPAND_DURATION_MS);
  }, [isWingExpanded, isWingExpandedSettled]);

  const hasUrgentWingCallout = hasUrgentCalloutForWing;
  const isTimeoutBannerBlockingMatchPoint = Boolean(
    isTimeout || isTacticalTimeoutOnScoreboard || isMatchPausedCenter || effectiveHudHidden,
  );

  const stageStrings = [
    branding.stageSubtitle,
    activeFixture?.stageSubtitle,
    tournament.season,
  ];

  const leftMatchPointCandidate = resolveMatchPointCallout({
    teamScore: leftTeam.roundScore,
    opponentScore: rightTeam.roundScore,
    teamSeriesScore: leftTeam.seriesScore,
    seriesFormat: matchConfig.seriesFormat,
    halftimeFormat: effectiveHalftimeFormat,
    stageStrings,
  });

  const rightMatchPointCandidate = resolveMatchPointCallout({
    teamScore: rightTeam.roundScore,
    opponentScore: leftTeam.roundScore,
    teamSeriesScore: rightTeam.seriesScore,
    seriesFormat: matchConfig.seriesFormat,
    halftimeFormat: effectiveHalftimeFormat,
    stageStrings,
  });

  const canSlideExtendedWingCallouts = isWingExpanded && isWingExpandedSettled;

  const leftLiveMatchPoint =
    canSlideExtendedWingCallouts &&
    shouldShowMatchPointWingCallout({
      callout: leftMatchPointCandidate,
      roundPhase: live.round.phase,
      mapPhase: live.map.phase,
      freezetimeElapsedMs: freezetimeMatchPointElapsedMs,
      isMatchEndActive,
      hasUrgentWingCallout,
      isTimeoutActive: isTimeoutBannerBlockingMatchPoint,
    })
      ? leftMatchPointCandidate
      : null;

  const rightLiveMatchPoint =
    canSlideExtendedWingCallouts &&
    shouldShowMatchPointWingCallout({
      callout: rightMatchPointCandidate,
      roundPhase: live.round.phase,
      mapPhase: live.map.phase,
      freezetimeElapsedMs: freezetimeMatchPointElapsedMs,
      isMatchEndActive,
      hasUrgentWingCallout,
      isTimeoutActive: isTimeoutBannerBlockingMatchPoint,
    })
      ? rightMatchPointCandidate
      : null;

  const previewPointPayload =
    isPreviewPointCallout &&
    overlayFlags.testMatchPointPreview &&
    canSlideExtendedWingCallouts &&
    !hasUrgentWingCallout &&
    !isTacticalTimeoutOnScoreboard &&
    !isMatchPausedCenter
      ? {
          labelTop: overlayFlags.testMatchPointPreview,
          labelBottom: 'POINT' as const,
        }
      : null;

  const leftMatchPoint =
    previewPointPayload && previewPointWing === 'left'
      ? previewPointPayload
      : isPreviewPointCallout
      ? null
      : leftLiveMatchPoint;

  const rightMatchPoint =
    previewPointPayload && previewPointWing === 'right'
      ? previewPointPayload
      : isPreviewPointCallout
      ? null
      : rightLiveMatchPoint;

  const liveCtTimeoutsRemaining =
    timeoutState.isActive && timeoutState.source !== 'GSI'
      ? timeoutState.ctTimeoutsRemaining
      : typeof live.map.ctTimeoutsRemaining === 'number' &&
        Number.isFinite(live.map.ctTimeoutsRemaining)
      ? Math.max(0, Math.round(live.map.ctTimeoutsRemaining))
      : timeoutState.ctTimeoutsRemaining;
  const liveTTimeoutsRemaining =
    timeoutState.isActive && timeoutState.source !== 'GSI'
      ? timeoutState.tTimeoutsRemaining
      : typeof live.map.tTimeoutsRemaining === 'number' &&
        Number.isFinite(live.map.tTimeoutsRemaining)
      ? Math.max(0, Math.round(live.map.tTimeoutsRemaining))
      : timeoutState.tTimeoutsRemaining;
  const calibratedMaxTimeouts = Math.max(
    1,
    Math.min(
      TACTICAL_TIMEOUT_UPPER_LIMIT,
      Math.max(
        timeoutState.maxTimeouts || TACTICAL_TIMEOUT_MAX_COUNT,
        liveCtTimeoutsRemaining,
        liveTTimeoutsRemaining,
      ),
    ),
  );
  const timeoutRawRemaining =
    activeTimeoutCallingSide === 'CT'
      ? liveCtTimeoutsRemaining
      : liveTTimeoutsRemaining;
  const { maxTimeouts: timeoutMaxCount, timeoutsCalled: timeoutUsedCount } =
    computeTimeoutsCalledSummary(timeoutRawRemaining, calibratedMaxTimeouts, true);
  const activeTimeoutCallout =
    isTacticalTimeoutOnScoreboard &&
    canSlideExtendedWingCallouts &&
    !isMatchEndActive &&
    !hasUrgentWingCallout &&
    !isMatchPausedCenter
      ? {
          topLine: hud.scoreboard.tacticalTimeoutUpper,
          bottomLine: format(hud.scoreboard.usedCount, {
            used: timeoutUsedCount,
            max: timeoutMaxCount,
          }),
        }
      : null;
  const timeoutCallingWing = resolveTimeoutCalloutWing(
    activeTimeoutCallingSide,
    rightTeam.side,
  );
  const leftTacticalTimeout =
    activeTimeoutCallout && timeoutCallingWing === 'left'
      ? activeTimeoutCallout
      : null;
  const rightTacticalTimeout =
    activeTimeoutCallout && timeoutCallingWing === 'right'
      ? activeTimeoutCallout
      : null;

  const leftLayerStack = buildWingCalloutLayerStack({
    winsRound: leftWinsRound,
    isActivelyPlanting,
    isActivelyDefusing,
    teamSide: leftTeam.side,
    sideColor: leftSideColor,
    planterAlias,
    defuserAlias,
    defuserHasKit,
    tacticalTimeout: leftTacticalTimeout,
    matchPoint: leftMatchPoint,
  });

  const rightLayerStack = buildWingCalloutLayerStack({
    winsRound: rightWinsRound,
    isActivelyPlanting,
    isActivelyDefusing,
    teamSide: rightTeam.side,
    sideColor: rightSideColor,
    planterAlias,
    defuserAlias,
    defuserHasKit,
    tacticalTimeout: rightTacticalTimeout,
    matchPoint: rightMatchPoint,
  });

  const lastDisplayDefusePctRef = useRef<number>(100);
  if (isActivelyDefusing) {
    lastDisplayDefusePctRef.current = defuseRemainingPct;
  }
  const renderedDefusePct = isActivelyDefusing
    ? defuseRemainingPct
    : lastDisplayDefusePctRef.current;

  const lastDisplayBombPctRef = useRef<number>(100);
  if (isBombPlantedLive) {
    lastDisplayBombPctRef.current = bombProgressPct;
  }
  const renderedBombPct = isBombPlantedLive
    ? bombProgressPct
    : lastDisplayBombPctRef.current;

  const isTimeoutTimerBarVisible =
    isTacticalTimeoutOnScoreboard &&
    !isBombPlantedLive &&
    !isActivelyDefusing &&
    !isMatchEndActive;

  const hasManualSubPanelOpen =
    Boolean(overlayFlags.showRoundHistory) ||
    Boolean(overlayFlags.testFreezetimePanel && overlayFlags.testFreezetimePanel !== 'AUTO');

  const shouldShowOvertimeBar =
    overtimeInfo.isOvertime &&
    !isFreezetime &&
    !isBombPlantedLive &&
    !isActivelyDefusing &&
    !isTimeoutTimerBarVisible &&
    !hasManualSubPanelOpen;
  const [otBarVisible, setOtBarVisible] = useState<boolean>(shouldShowOvertimeBar);
  const prevIsFreezetimeForOtRef = useRef<boolean>(isFreezetime);

  useEffect(() => {
    const justLeftFreezetime = prevIsFreezetimeForOtRef.current && !isFreezetime;
    prevIsFreezetimeForOtRef.current = isFreezetime;

    if (!shouldShowOvertimeBar) {
      setOtBarVisible(false);
      return undefined;
    }

    if (justLeftFreezetime) {
      // Wait until the Economy sub-panel finishes sliding out before bringing the OT panel back
      return scheduleUnthrottledTimeout(() => {
        setOtBarVisible(true);
      }, FREEZETIME_SUBPANEL_EXIT_MS);
    }

    setOtBarVisible(true);
    return undefined;
  }, [shouldShowOvertimeBar, isFreezetime]);

  const activeTimeoutTeamSide: TeamSide | null =
    activeTimeoutCallingSide === 'CT' || activeTimeoutCallingSide === 'T'
      ? activeTimeoutCallingSide
      : null;

  const lastTimeoutBarSnapshotRef = useRef<{
    side: TeamSide;
    wing: 'left' | 'right';
  }>({
    side: activeTimeoutTeamSide ?? leftTeam.side,
    wing: timeoutCallingWing,
  });
  if (isTimeoutTimerBarVisible && activeTimeoutTeamSide) {
    lastTimeoutBarSnapshotRef.current = {
      side: activeTimeoutTeamSide,
      wing: timeoutCallingWing,
    };
  }
  const timeoutBarSide: TeamSide = isTimeoutTimerBarVisible && activeTimeoutTeamSide
    ? activeTimeoutTeamSide
    : lastTimeoutBarSnapshotRef.current.side;
  const timeoutBarWing: 'left' | 'right' = isTimeoutTimerBarVisible
    ? timeoutCallingWing
    : lastTimeoutBarSnapshotRef.current.wing;

  const timeoutMaxObservedSecRef = useRef<{ side: TeamSide | null; maxSec: number }>({
    side: null,
    maxSec: TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC,
  });
  if (isTimeoutTimerBarVisible && activeTimeoutTeamSide) {
    const candidateSec =
      timeoutState.isActive && timeoutState.source === 'DIRECTOR'
        ? Math.max(1, timeoutState.durationSec || TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC)
        : Math.max(
            TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC,
            timeoutState.durationSec || TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC,
            gsiTimeoutSide !== null && Number.isFinite(live.round.phaseEndsInSec)
              ? Math.ceil(live.round.phaseEndsInSec)
              : 0,
          );
    if (timeoutMaxObservedSecRef.current.side !== activeTimeoutTeamSide) {
      timeoutMaxObservedSecRef.current = {
        side: activeTimeoutTeamSide,
        maxSec: candidateSec,
      };
    } else if (candidateSec > timeoutMaxObservedSecRef.current.maxSec) {
      timeoutMaxObservedSecRef.current.maxSec = candidateSec;
    }
  } else if (timeoutMaxObservedSecRef.current.side !== null) {
    timeoutMaxObservedSecRef.current = {
      side: null,
      maxSec: TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC,
    };
  }

  const liveTimeoutInputsRef = useRef({
    isVisible: false,
    timeoutState,
    gsiTimeoutSide,
  });
  liveTimeoutInputsRef.current = {
    isVisible: isTimeoutTimerBarVisible,
    timeoutState,
    gsiTimeoutSide,
  };

  const computeTimeoutBarPct = useCallback((wallMs: number): number => {
    const { isVisible, timeoutState: ts, gsiTimeoutSide: gsiSide } = liveTimeoutInputsRef.current;
    if (!isVisible) return 0;

    if (ts.isActive && ts.source === 'DIRECTOR' && ts.endsAtMs !== null) {
      const totalSec = Math.max(1, ts.durationSec || TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC);
      const remainingSec = Math.max(0, (ts.endsAtMs - wallMs) / 1000);
      return Math.max(0, Math.min(100, (remainingSec / totalSec) * 100));
    }

    const phaseSync = lastPhaseSyncRef.current;
    const hasLiveGsiClock =
      (gsiSide === 'CT' || gsiSide === 'T') &&
      Number.isFinite(phaseSync.sec) &&
      phaseSync.sec > 0;
    const remainingSec = hasLiveGsiClock
      ? phaseSync.paused
        ? Math.max(0, phaseSync.sec)
        : Math.max(
            0,
            phaseSync.sec - Math.max(0, (wallMs - phaseSync.atMs) / 1000) * phaseSync.timescale,
          )
      : ts.isActive && ts.endsAtMs !== null
      ? Math.max(0, (ts.endsAtMs - wallMs) / 1000)
      : 0;
    const totalSec = Math.max(
      1,
      ts.durationSec || TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC,
      timeoutMaxObservedSecRef.current.maxSec,
      remainingSec,
    );
    return Math.max(0, Math.min(100, (remainingSec / totalSec) * 100));
  }, []);

  const timeoutProgressPct = isTimeoutTimerBarVisible ? computeTimeoutBarPct(nowWallMs) : 0;
  const lastDisplayTimeoutPctRef = useRef<number>(100);
  if (isTimeoutTimerBarVisible) {
    lastDisplayTimeoutPctRef.current = timeoutProgressPct;
  }
  const renderedTimeoutPct = isTimeoutTimerBarVisible
    ? timeoutProgressPct
    : lastDisplayTimeoutPctRef.current;

  useEffect(() => {
    if (!isTimeoutTimerBarVisible) return undefined;
    const syncTimeoutBarDom = () => {
      if (!timeoutFillRef.current) return;
      const pct = computeTimeoutBarPct(Date.now());
      lastDisplayTimeoutPctRef.current = pct;
      timeoutFillRef.current.style.transform = `scaleX(${Math.max(0, Math.min(1, pct / 100))})`;
    };
    syncTimeoutBarDom();
    return subscribeUnthrottledInterval(syncTimeoutBarDom, 50);
  }, [isTimeoutTimerBarVisible, computeTimeoutBarPct]);

  const rawSite = (normalizedHud.c4.site || '').trim().toUpperCase();
  const isSiteA = rawSite === 'A' || rawSite === 'A SITE';
  const isSiteB = rawSite === 'B' || rawSite === 'B SITE';
  const plantedSiteTop = isSiteA ? 'A' : isSiteB ? 'B' : 'C4';
  const plantedSiteBottom = hud.scoreboard.siteUpper;

  const hasCustomTrophyIcon =
    Boolean((branding.trophyIconUrl || '').trim()) && !trophyIconFailed;
  const trophyIconFilter = getLogoColorFilter(branding.trophyIconColorMode);

  const leftLogoEffectiveMode =
    leftTeam.meta.logoColorMode ?? overlayFlags.mapsPanelLogoMode;
  const rightLogoEffectiveMode =
    rightTeam.meta.logoColorMode ?? overlayFlags.mapsPanelLogoMode;
  const leftLogoFilter = getLogoColorFilter(leftLogoEffectiveMode);
  const rightLogoFilter = getLogoColorFilter(rightLogoEffectiveMode);

  const showFullName = isWingExpanded;
  const showShortTag = !showFullName;
  const wingFade = resolveScoreboardWingFadeTransitions(showFullName);

  // Synced 1080p widths: 964px in Freezetime / Warmup / Timeout / Point Previews (255px Long Name wings) <-> 708px during Live / Over / Callouts (127px Short Tag wings)
  // Exact even integers keep every panel boundary (70 + 127/255 + 70 + 32 + 110 + 32 + 70 + 127/255 + 70) free of subpixel 0.5px drift
  // Center clock box stays strictly 110px wide (never expands during planting)
  const scoreboardWidthPx = isWingExpanded ? 964 : 708;

  const scoreboardCellBgColor = '#1E1E1E';
  const scoreboardOpacity = hudTheme.scoreboardBgOpacity / 100;

  const eyebrowBg = useHudWindowBackground({
    fallbackColor: hudTheme.panelSurfaceColor,
    masterHudBgUrl,
    watchDeps: [isWingExpanded, effectiveHudHidden, hideEyebrowHeader],
    pauseMeasure: effectiveHudHidden,
    enabled: !hideEyebrowHeader,
  });
  const defuseTimerBarBg = useHudWindowBackground({
    fallbackColor: hudTheme.panelSurfaceColor,
    masterHudBgUrl,
    watchDeps: [isActivelyDefusing, isWingExpanded, effectiveHudHidden],
    pauseMeasure: effectiveHudHidden || !isActivelyDefusing,
  });
  const bombTimerBarBg = useHudWindowBackground({
    fallbackColor: hudTheme.panelSurfaceColor,
    masterHudBgUrl,
    watchDeps: [isBombPlantedLive, isWingExpanded, effectiveHudHidden],
    pauseMeasure: effectiveHudHidden || !isBombPlantedLive,
  });
  const timeoutTimerBarBg = useHudWindowBackground({
    fallbackColor: hudTheme.panelSurfaceColor,
    masterHudBgUrl,
    watchDeps: [isTimeoutTimerBarVisible, isWingExpanded, effectiveHudHidden],
    pauseMeasure: effectiveHudHidden || !isTimeoutTimerBarVisible,
  });

  return (
    <HudComponentAnchor anchor="top-center" zIndex={30}>
    <header
      data-testid="hud-top-scoreboard"
      data-freezetime-expanded={String(isWingExpanded)}
      data-no-tag-mode={String(isScoreboardNoTagMode)}
      style={{
        width: `${scoreboardWidthPx}px`,
        transition: `width ${SCOREBOARD_WING_EXPAND_DURATION_MS}ms ${HUD_CUBIC_EASE}`,
      }}
      className="animate-scoreboard-enter pointer-events-none absolute top-[13px] left-1/2 z-30 flex -translate-x-1/2 flex-col items-center overflow-visible select-none shadow-none"
    >
      <div
        data-testid="hud-top-scoreboard-choreo"
        data-component-visible={String(!scoreboardHidden)}
        style={{
          transform: scoreboardHidden ? 'translate3d(0, -120px, 0)' : 'translate3d(0, 0, 0)',
          opacity: scoreboardHidden ? 0 : 1,
          transitionProperty: 'transform, opacity',
          transitionDuration: `${scoreboardTransitionDurationMs}ms`,
          transitionTimingFunction: scoreboardTransitionEasing,
          transitionDelay: `${scoreboardTransitionDelayMs}ms`,
        }}
        className="flex w-full flex-col items-center overflow-visible"
      >
      {/* SPLIT EYEBROW HEADER ROW (Memoized static leaf — locked permanently to 708px x 23px; replaced with 23px spacer when hidden so main bar Y stays intact) */}
      {hideEyebrowHeader ? (
        <div
          aria-hidden="true"
          data-testid="scorebug-eyebrow-spacer"
          className="h-[23px] w-[708px] shrink-0 bg-transparent pointer-events-none"
        />
      ) : (
        <ScoreboardEyebrowHeader
          panelRef={eyebrowBg.ref}
          eyebrowBgStyle={eyebrowBg.style}
          bgOpacity={scoreboardOpacity}
          trophyBaseColor={hudTheme.mapScoreAccentColor}
          leftTournamentTitle={eyebrow.leftTournamentTitle}
          rightCombinedText={eyebrow.rightCombinedText}
          hasCustomTrophyIcon={hasCustomTrophyIcon}
          trophyIconUrl={branding.trophyIconUrl || ''}
          trophyIconFilter={trophyIconFilter}
          onTrophyError={handleTrophyError}
        />
      )}

      {/* MAIN HORIZONTAL SCOREBUG ROW (Exact 50px Row Height) */}
      {(() => {
        const barAlign = resolveScoreboardBombBarAlignment(leftTeam.side, rightTeam.side);
        const topCornersClass =
          hideEyebrowHeader || isWingExpanded ? 'rounded-t-none' : 'rounded-t-none';
        const hasFlushLeftBottomBar =
          (isBombPlantedLive && barAlign.bombSide === 'left') ||
          (isActivelyDefusing && barAlign.defuseSide === 'left') ||
          (isTimeoutTimerBarVisible && timeoutBarWing === 'left');
        const hasFlushRightBottomBar =
          (isBombPlantedLive && barAlign.bombSide === 'right') ||
          (isActivelyDefusing && barAlign.defuseSide === 'right') ||
          (isTimeoutTimerBarVisible && timeoutBarWing === 'right');
        const bottomLeftClass = hasFlushLeftBottomBar ? 'rounded-bl-none' : 'rounded-bl-none';
        const bottomRightClass = hasFlushRightBottomBar ? 'rounded-br-none' : 'rounded-br-none';
        const mainBarRadiusClass = `${topCornersClass} ${bottomLeftClass} ${bottomRightClass}`;

        return (
      <div
        data-testid="scorebug-unified-row"
        data-center-locked="true"
        className={`relative box-border flex h-[50px] w-full items-stretch overflow-visible border-0 shadow-none ${mainBarRadiusClass}`}
      >
        {/* UNIFIED INNER CLIPPED SCOREBUG BAR (50px exact height, zero borders/rings) */}
        <div
          style={
            {
              '--scorebug-panel-height': '50px',
              backgroundColor: hexWithOpacityPct(
                hudTheme.panelSurfaceColor,
                hudTheme.scoreboardBgOpacity,
                1,
              ),
            } as React.CSSProperties
          }
          className={`relative flex h-[50px] w-full items-stretch overflow-hidden border-0 ring-0 shadow-none transition-[border-radius] duration-300 ${mainBarRadiusClass}`}
        >
          {/* LEFT TEAM BLOCK: [70x50 Logo] -> [255/127x50 Wing] -> [70x50 Score] -> [32x50 Pips] */}
          <div className="relative flex h-[50px] min-w-0 flex-1 items-stretch">
            {/* Left Team Logo Cell (Memoized static leaf — 70px x 50px) */}
            <ScoreboardTeamLogoTile
              side="left"
              seriesFormat={matchConfig.seriesFormat}
              pipCount={hideMapWinPips || winsNeeded <= 1 ? 0 : winsNeeded >= 3 ? 3 : 2}
              logoBg={leftLogoBg}
              logoUrl={leftTeam.meta.logoUrl || ''}
              logoFilter={leftLogoFilter}
              fullName={leftFullName}
              shortName={leftTeam.meta.shortName}
              sideColor={leftSideColor}
              fireState={leftFire}
              onFireVideoUrl={branding.onFireVideoUrl}
              onFireChromaKey={branding.onFireChromaKey}
            />

            {/* Left Team Name Wing (255px Freezetime Long Name <-> 127px Live Tag; 100% stationary z-[1] behind sliding z-[2] callouts) */}
            <div
              data-testid="scorebug-left-team-banner"
              style={{
                background: resolveThemedSideVerticalGradient(leftTeam.side, hudTheme),
              }}
              className="relative z-10 box-border flex h-[50px] min-w-0 flex-1 items-center justify-center overflow-hidden px-0"
            >
              <div
                data-testid="scorebug-left-wing-stationary"
                style={{
                  opacity: 1,
                  transform: 'translate3d(0, 0, 0)',
                }}
                className="relative z-[1] flex h-full w-full items-center justify-center"
              >
                {/* Freezetime / Warmup Full Broadcast Team Name (255px wide wing) */}
                <div
                  data-testid="scorebug-left-wing-fullname"
                  aria-hidden={!showFullName}
                  style={{
                    opacity: wingFade.fullNameOpacity,
                    transition: wingFade.fullNameTransition,
                  }}
                  className="pointer-events-none absolute inset-0 flex items-center justify-center px-0"
                >
                  <SquareWarpText
                    text={leftFullName}
                    align="center"
                    availableWidthPx={255}
                    sidePaddingPx={17.5}
                    containerClassName="h-full w-full"
                    className="text-center font-legend scorebug-cap-56 font-normal uppercase tracking-normal text-[#F4F6FA]"
                    innerClassName="optical-legend"
                  />
                </div>

                {/* Live Play Compact 2–4 Letter Team Tag (127px retracted wing — stationary underneath sliding callouts) */}
                <div
                  data-testid="scorebug-left-wing-name"
                  aria-hidden={!showShortTag}
                  style={{
                    opacity: wingFade.shortTagOpacity,
                    transition: wingFade.shortTagTransition,
                  }}
                  className="pointer-events-none absolute inset-0 flex items-center justify-center px-0"
                >
                  <SquareWarpText
                    text={leftShortTag}
                    align="center"
                    availableWidthPx={127}
                    sidePaddingPx={17.5}
                    containerClassName="h-full w-full"
                    className="text-center font-legend scorebug-cap-56 font-normal uppercase tracking-normal text-[#F4F6FA]"
                    innerClassName="optical-legend"
                  />
                </div>
              </div>

              <ScorebugWingCalloutStack
                stack={leftLayerStack}
                align="left"
                wingExpanded={isWingExpanded}
                fallbackTeamSide={leftTeam.side}
                hudTheme={hudTheme}
              />
            </div>

            {/* Left Round Score Cell (70px x 50px) */}
            <div
              data-testid="scorebug-left-score-box"
              className="relative z-10 box-border flex h-[50px] w-[70px] shrink-0 items-center justify-center overflow-hidden border-0 shadow-none"
            >
              <div
                aria-hidden="true"
                style={{ backgroundColor: scoreboardCellBgColor, opacity: scoreboardOpacity }}
                className="pointer-events-none absolute inset-0 z-0"
              />
              <div className="relative z-10 h-full w-full">
                <ScoreOdometerDigit
                  score={leftTeam.roundScore}
                  color="#FFFFFF"
                  testId="scorebug-left-score"
                />
              </div>
            </div>

            {/* Left Vertical Stack of Map-Win Bars (32px x 50px column, 24px x 9px pips; placeholder column stays visible even when pips are hidden) */}
            <VerticalMapWinPips
              winsNeeded={winsNeeded}
              seriesScore={leftTeam.seriesScore}
              sideColor={leftSideColor}
              teamSide={leftTeam.side}
              side="left"
              winnerPipColor={leftWinnerPipColor}
              hidePips={hideMapWinPips}
              hudTheme={hudTheme}
            />
          </div>

          {/* CENTER MODULE (Fixed 110px x 50px) */}
          <div
            data-testid="scorebug-center-clock-box"
            data-bomb-callout-bg={
              isBombPlantedLive || isExplodedLive
                ? hudTheme.bombActiveColor
                : isDefusedLive
                ? '#15803D'
                : 'default'
            }
            style={{
              width: '110px',
              border: 'none',
              boxShadow: 'none',
            }}
            className="relative z-10 box-border flex h-[50px] w-[110px] shrink-0 flex-col items-center justify-center gap-[4px] overflow-hidden border-0 px-0 shadow-none"
          >
            <div
              aria-hidden="true"
              style={{
                backgroundColor:
                  isBombPlantedLive || isExplodedLive
                    ? hudTheme.bombActiveColor
                    : isDefusedLive
                    ? '#15803D'
                    : scoreboardCellBgColor,
                opacity:
                  isBombPlantedLive || isExplodedLive || isDefusedLive ? 1 : scoreboardOpacity,
              }}
              className="pointer-events-none absolute inset-0 z-0 transition-colors duration-[450ms] ease-[var(--stagex-ease-in-out)]"
            />
            <div className="relative z-10 flex h-full w-full flex-col items-center justify-center gap-[4px]">
            {isBombPlantedLive ? (
              <div
                data-testid="scorebug-center-c4-spotlight"
                data-c4-state={bombState ?? ''}
                style={{
                  border: 'none',
                  boxShadow: 'none',
                }}
                className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden border-0 shadow-none"
              >
                <div
                  data-testid="scorebug-planted-site-label"
                  style={{
                    rowGap: '9.2px',
                  }}
                  className="flex flex-col items-center justify-center text-center"
                >
                  <span
                    style={{
                      lineHeight: 1,
                      textBoxTrim: 'trim-both',
                      textBoxEdge: 'cap alphabetic',
                    }}
                    className="font-intel-clear intel-cap-121 font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
                  >
                    <span className="optical-intel">{plantedSiteTop}</span>
                  </span>
                  <span
                    style={{
                      lineHeight: 1,
                      textBoxTrim: 'trim-both',
                      textBoxEdge: 'cap alphabetic',
                    }}
                    className="font-intel-clear intel-cap-121 font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
                  >
                    <span className="optical-intel">{plantedSiteBottom}</span>
                  </span>
                </div>
              </div>
            ) : isExplodedLive ? (
              <CenterBombResultSpotlight
                c4State="exploded"
                topLine={hud.scoreboard.bombUpper}
                bottomLine={hud.scoreboard.explodedUpper}
              />
            ) : isDefusedLive ? (
              <CenterBombResultSpotlight
                c4State="defused"
                topLine={hud.scoreboard.bombUpper}
                bottomLine={hud.scoreboard.defusedUpper}
              />
            ) : isMatchPausedCenter ? (
              <CenterMatchPausedCallout />
            ) : isTacticalTimeoutOnScoreboard ? (
              <CenterTimeoutHourglass
                color={hudTheme.timerTextColor}
                label={hud.scoreboard.tacticalTimeoutUpper}
              />
            ) : (
              <>
                <SquareWarpText
                  text={roundLabel}
                  align="center"
                  availableWidthPx={110}
                  sidePaddingPx={4}
                  testId="scorebug-round-label"
                  containerClassName="w-full"
                  style={{
                    ...ZERO_METRIC_TRIM_STYLE,
                    fontSize: 'calc(18px * var(--stagex-hud-scale-calps, 1))',
                    height: 'auto',
                    color: hudTheme.timerTextColor,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                  className="text-center font-calps font-normal tracking-[0.01em] tabular-nums"
                  innerClassName="inline-flex items-center justify-center"
                />
                <div
                  data-testid="scorebug-center-clock"
                  data-clock-warning={
                    !isCenterClockRoundOver && isClockWarningRed ? 'true' : 'false'
                  }
                  style={{
                    color:
                      !isCenterClockRoundOver && isClockWarningRed
                        ? hudTheme.timerWarningColor
                        : hudTheme.timerTextColor,
                    transition: 'color 400ms ease-out',
                  }}
                  className="font-legend legend-cap-22 font-normal tracking-[0.03em] tabular-nums"
                >
                  <span className="optical-legend">
                    {isCenterClockRoundOver
                      ? 'OVER'
                      : formatSingleMinuteCountdown(displayPhaseSec)}
                  </span>
                </div>
              </>
            )}
            </div>
          </div>

          {/* RIGHT TEAM BLOCK: [32x50 Pips] -> [70x50 Score] -> [255/127x50 Wing] -> [70x50 Logo] */}
          <div className="relative flex h-[50px] min-w-0 flex-1 items-stretch">
            {/* Right Vertical Stack of Map-Win Bars */}
            <VerticalMapWinPips
              winsNeeded={winsNeeded}
              seriesScore={rightTeam.seriesScore}
              sideColor={rightSideColor}
              teamSide={rightTeam.side}
              side="right"
              winnerPipColor={rightWinnerPipColor}
              hidePips={hideMapWinPips}
              hudTheme={hudTheme}
            />

            {/* Right Round Score Cell (70px x 50px) */}
            <div
              data-testid="scorebug-right-score-box"
              className="relative z-10 box-border flex h-[50px] w-[70px] shrink-0 items-center justify-center overflow-hidden border-0 shadow-none"
            >
              <div
                aria-hidden="true"
                style={{ backgroundColor: scoreboardCellBgColor, opacity: scoreboardOpacity }}
                className="pointer-events-none absolute inset-0 z-0"
              />
              <div className="relative z-10 h-full w-full">
                <ScoreOdometerDigit
                  score={rightTeam.roundScore}
                  color="#FFFFFF"
                  testId="scorebug-right-score"
                />
              </div>
            </div>

            {/* Right Team Name Wing */}
            <div
              data-testid="scorebug-right-team-banner"
              style={{
                background: resolveThemedSideVerticalGradient(rightTeam.side, hudTheme),
              }}
              className="relative z-10 box-border flex h-[50px] min-w-0 flex-1 items-center justify-center overflow-hidden px-0"
            >
              <div
                data-testid="scorebug-right-wing-stationary"
                style={{
                  opacity: 1,
                  transform: 'translate3d(0, 0, 0)',
                }}
                className="relative z-[1] flex h-full w-full items-center justify-center"
              >
                {/* Freezetime / Warmup Full Broadcast Team Name (255px wide wing) */}
                <div
                  data-testid="scorebug-right-wing-fullname"
                  aria-hidden={!showFullName}
                  style={{
                    opacity: wingFade.fullNameOpacity,
                    transition: wingFade.fullNameTransition,
                  }}
                  className="pointer-events-none absolute inset-0 flex items-center justify-center px-0"
                >
                  <SquareWarpText
                    text={rightFullName}
                    align="center"
                    availableWidthPx={255}
                    sidePaddingPx={17.5}
                    containerClassName="h-full w-full"
                    className="text-center font-legend scorebug-cap-56 font-normal uppercase tracking-normal text-[#F4F6FA]"
                    innerClassName="optical-legend"
                  />
                </div>

                {/* Live Play Compact 2–4 Letter Team Tag (127px retracted wing — stationary underneath sliding callouts) */}
                <div
                  data-testid="scorebug-right-wing-name"
                  aria-hidden={!showShortTag}
                  style={{
                    opacity: wingFade.shortTagOpacity,
                    transition: wingFade.shortTagTransition,
                  }}
                  className="pointer-events-none absolute inset-0 flex items-center justify-center px-0"
                >
                  <SquareWarpText
                    text={rightShortTag}
                    align="center"
                    availableWidthPx={127}
                    sidePaddingPx={17.5}
                    containerClassName="h-full w-full"
                    className="text-center font-legend scorebug-cap-56 font-normal uppercase tracking-normal text-[#F4F6FA]"
                    innerClassName="optical-legend"
                  />
                </div>
              </div>

              <ScorebugWingCalloutStack
                stack={rightLayerStack}
                align="right"
                wingExpanded={isWingExpanded}
                fallbackTeamSide={rightTeam.side}
                hudTheme={hudTheme}
              />
            </div>

            {/* Right Team Logo Cell (Memoized static leaf — 70px x 50px) */}
            <ScoreboardTeamLogoTile
              side="right"
              seriesFormat={matchConfig.seriesFormat}
              pipCount={hideMapWinPips || winsNeeded <= 1 ? 0 : winsNeeded >= 3 ? 3 : 2}
              logoBg={rightLogoBg}
              logoUrl={rightTeam.meta.logoUrl || ''}
              logoFilter={rightLogoFilter}
              fullName={rightFullName}
              shortName={rightTeam.meta.shortName}
              sideColor={rightSideColor}
              fireState={rightFire}
              onFireVideoUrl={branding.onFireVideoUrl}
              onFireChromaKey={branding.onFireChromaKey}
            />
          </div>

          {/* STAGE 2 MATCH WINNER SPLIT-OUT BANNER:
              Covers exact inner scoreboard core [left: 70px .. right: 70px] (Wings + Scores + Pips + Center Block)
              leaving both outer 70px x 50px Team Logo boxes framing the left and right ends */}
          {isMatchEndBanner && matchEndSeq && (
            <div
              data-testid="scorebug-match-win-banner"
              data-winner-side={matchEndSeq.side}
              data-accent-color={matchEndSeq.accentColor}
              data-text-color={matchEndSeq.textColor}
              style={{
                backgroundColor: matchEndSeq.accentColor,
                backgroundImage:
                  'linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0) 46%, rgba(0,0,0,0.14) 100%)',
              }}
              className="animate-match-win-split-out pointer-events-none absolute top-0 right-[70px] bottom-0 left-[70px] z-30 flex items-center justify-center overflow-hidden rounded-none border-0 px-0 shadow-none"
            >
              <SquareWarpText
                text={
                  matchEndSeq.isDraw
                    ? hud.scoreboard.matchDraw
                    : format(hud.scoreboard.winsTheMatch, { team: matchEndSeq.winnerBroadcastName })
                }
                align="center"
                availableWidthPx={isWingExpanded ? 824 : 568}
                sidePaddingPx={16}
                testId="scorebug-match-win-banner-text"
                containerClassName="h-full w-full"
                style={{ color: matchEndSeq.textColor }}
                className="text-center font-legend scorebug-cap-60 font-bold uppercase tracking-[0.06em]"
                innerClassName="optical-legend"
              />
            </div>
          )}
        </div>

        {/* DYNAMIC TEAM-SIDE ALIGNED SPLIT BOTTOM BARS:
            - Scoreboard geometry (708px): Left Team 299px + Center Timer 110px (x=299..409, mid=354) + Right Team 299px.
            - Bomb Fuse Bar (409px x 34px when alone, 365px x 34px when defuse is active) sits flush with the far edge
              of the 110px center timer panel (299 + 110 = 409px), keeping the 22x26 C4 icon dead-centered at x=343..365
              (mid=354px) and the 327px x 15px progress track symmetric across the 708px bar.
            - Active Defuse Bar (343px x 34px, 8px symmetric padding, 327px x 15px track) meets the 365px Bomb Fuse Bar
              seamlessly at 365 + 343 = 708px with zero overlap and identical track lengths on both sides of C4. */}
        {(() => {
          const bombBarAlignment = resolveScoreboardBombBarAlignment(
            leftTeam.side,
            rightTeam.side,
          );
          const isBombOnLeft = bombBarAlignment.bombSide === 'left';
          const isDefuseOnLeft = bombBarAlignment.defuseSide === 'left';

          const bombBarPanelHex = hudTheme.panelSurfaceColor;

          // Symmetric geometry derived from active scoreboardWidthPx (708px compact or 964px expanded No-Tag):
          // Keeps 22px C4 icon dead-centered at x = W/2, Bomb bar flush with far edge of 110px timer (W/2 + 55) alone,
          // and Bomb (W/2 + 11) + Defuse (W/2 - 11) meeting seamlessly at W with identical (W/2 - 27) tracks.
          const halfScoreboardPx = scoreboardWidthPx / 2;
          const defuseBarWidthPx = halfScoreboardPx - 11;
          const bombBarTrackWidthPx = defuseBarWidthPx - 16;
          const bombBarWidthPx = isActivelyDefusing
            ? halfScoreboardPx + 11
            : halfScoreboardPx + 55;

          const defuseCornerClass = isDefuseOnLeft
            ? isBombPlantedLive
              ? 'rounded-t-none rounded-bl-none rounded-br-none'
              : 'rounded-t-none rounded-b-none'
            : isBombPlantedLive
            ? 'rounded-t-none rounded-br-none rounded-bl-none'
            : 'rounded-t-none rounded-b-none';

          const bombCornerClass = isBombOnLeft
            ? isActivelyDefusing
              ? 'rounded-t-none rounded-bl-none rounded-br-none'
              : 'rounded-t-none rounded-b-none'
            : isActivelyDefusing
            ? 'rounded-t-none rounded-br-none rounded-bl-none'
            : 'rounded-t-none rounded-b-none';

          return (
            <div
              data-testid="scorebug-bomb-bars-clipper"
              data-bomb-side={bombBarAlignment.bombSide}
              data-defuse-side={bombBarAlignment.defuseSide}
              className="pointer-events-none absolute top-full right-0 left-0 h-[34px] overflow-hidden rounded-t-none rounded-b-none border-0 shadow-none"
            >
              {/* CT-SIDE ACTIVE DEFUSE BAR (343px at 708px / 471px at 964px, 8px symmetric padding, shrinking inward toward center C4 icon) */}
              <div
                data-testid={isActivelyDefusing ? 'scorebug-defuse-timer-bar' : undefined}
                data-active={String(isActivelyDefusing)}
                data-defuse-side={bombBarAlignment.defuseSide}
                style={{
                  ...(isDefuseOnLeft ? { left: 0 } : { right: 0 }),
                  width: `${defuseBarWidthPx}px`,
                  height: '34px',
                  transform: isActivelyDefusing
                    ? 'translate3d(0, 0px, 0)'
                    : 'translate3d(0, -100%, 0)',
                  opacity: isActivelyDefusing ? 1 : 0,
                  transitionProperty: 'transform, opacity, width',
                  transitionDuration: '480ms',
                  transitionTimingFunction: isActivelyDefusing ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
                }}
                className={`pointer-events-none absolute top-0 z-10 flex items-center overflow-hidden border-0 px-[8px] shadow-none ${defuseCornerClass}`}
              >
                <div
                  ref={defuseTimerBarBg.ref}
                  aria-hidden="true"
                  style={{
                    backgroundColor: bombBarPanelHex,
                    ...(defuseTimerBarBg.isMasterActive ? defuseTimerBarBg.style : {}),
                    opacity: scoreboardOpacity,
                  }}
                  className="pointer-events-none absolute inset-0 z-0"
                />
                <div
                  style={{ width: `${bombBarTrackWidthPx}px` }}
                  className="relative z-10 h-[15px] shrink-0 overflow-hidden rounded-none border-0 bg-[#10131A] shadow-none"
                >
                  <div
                    ref={defuseFillRef}
                    data-testid={isActivelyDefusing ? 'scorebug-ct-defuse-progress' : undefined}
                    style={{
                      transform: `scaleX(${renderedDefusePct / 100})`,
                      transformOrigin: bombBarAlignment.defuseOrigin,
                      background: resolveThemedSideVerticalGradient('CT', hudTheme),
                    }}
                    className="h-full w-full"
                  />
                </div>
              </div>

              {/* T-SIDE BOMB FUSE BAR (flush with 110px center timer panel alone / seamless with defuse bar when defusing; center-locked 22x26 C4 icon) */}
              <div
                data-testid={isBombPlantedLive ? 'scorebug-bomb-timer-bar' : undefined}
                data-active={String(isBombPlantedLive)}
                data-bomb-side={bombBarAlignment.bombSide}
                style={{
                  ...(isBombOnLeft ? { left: 0 } : { right: 0 }),
                  width: `${bombBarWidthPx}px`,
                  height: '34px',
                  transform: isBombPlantedLive
                    ? 'translate3d(0, 0px, 0)'
                    : 'translate3d(0, -100%, 0)',
                  opacity: isBombPlantedLive ? 1 : 0,
                  transitionProperty: 'transform, opacity, width',
                  transitionDuration: '480ms',
                  transitionTimingFunction: isBombPlantedLive ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
                }}
                className={`pointer-events-none absolute top-0 z-0 flex items-center justify-start gap-[8px] overflow-hidden border-0 shadow-none ${bombCornerClass} ${
                  isBombOnLeft ? 'flex-row pl-[8px]' : 'flex-row-reverse pr-[8px]'
                }`}
              >
                <div
                  ref={bombTimerBarBg.ref}
                  aria-hidden="true"
                  style={{
                    backgroundColor: bombBarPanelHex,
                    ...(bombTimerBarBg.isMasterActive ? bombTimerBarBg.style : {}),
                    opacity: scoreboardOpacity,
                  }}
                  className="pointer-events-none absolute inset-0 z-0"
                />
                <div
                  style={{ width: `${bombBarTrackWidthPx}px` }}
                  className="relative z-10 h-[15px] shrink-0 overflow-hidden rounded-none border-0 bg-[#10131A] shadow-none"
                >
                  <div
                    ref={bombFillRef}
                    data-testid={isBombPlantedLive ? 'scorebug-bomb-timer-fill' : undefined}
                    style={{
                      transform: `scaleX(${renderedBombPct / 100})`,
                      transformOrigin: bombBarAlignment.bombOrigin,
                      backgroundColor: '#EA580C',
                    }}
                    className="h-full w-full"
                  />
                </div>
                <span
                  role="img"
                  aria-label="C4"
                  data-testid={isBombPlantedLive ? 'scorebug-race-c4-anchor' : undefined}
                  data-c4-icon-color="#FFE600"
                  style={{
                    width: '22px',
                    height: '26px',
                    transform: `scale(${c4PulseScale})`,
                    backgroundColor: '#FFE600',
                    WebkitMaskImage: "url('/icons/c4.svg')",
                    maskImage: "url('/icons/c4.svg')",
                    WebkitMaskRepeat: 'no-repeat',
                    maskRepeat: 'no-repeat',
                    WebkitMaskPosition: 'center',
                    maskPosition: 'center',
                    WebkitMaskSize: 'contain',
                    maskSize: 'contain',
                    display: 'inline-block',
                    flexShrink: 0,
                  }}
                  className="relative z-10"
                />
              </div>

              {/* TACTICAL TIMEOUT TIMER BAR (Exact calc(50% + 55px) flush with 110px center timer panel at both 964px and 708px widths, CT/T side gradient, no C4 icon) */}
              {(() => {
                const isTimeoutOnLeft = timeoutBarWing === 'left';
                return (
                  <div
                    data-testid={isTimeoutTimerBarVisible ? 'scorebug-timeout-timer-bar' : undefined}
                    data-active={String(isTimeoutTimerBarVisible)}
                    data-timeout-side={timeoutBarSide}
                    data-timeout-wing={timeoutBarWing}
                    style={{
                      ...(isTimeoutOnLeft ? { left: 0 } : { right: 0 }),
                      width: 'calc(50% + 55px)',
                      height: '34px',
                      transform: isTimeoutTimerBarVisible
                        ? 'translate3d(0, 0px, 0)'
                        : 'translate3d(0, -100%, 0)',
                      opacity: isTimeoutTimerBarVisible ? 1 : 0,
                      transitionProperty: 'transform, opacity',
                      transitionDuration: '480ms',
                      transitionTimingFunction: isTimeoutTimerBarVisible ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
                    }}
                    className="pointer-events-none absolute top-0 z-20 flex items-center overflow-hidden rounded-t-none rounded-b-none border-0 px-[8px] shadow-none"
                  >
                    <div
                      ref={timeoutTimerBarBg.ref}
                      aria-hidden="true"
                      style={{
                        backgroundColor: bombBarPanelHex,
                        ...(timeoutTimerBarBg.isMasterActive ? timeoutTimerBarBg.style : {}),
                        opacity: scoreboardOpacity,
                      }}
                      className="pointer-events-none absolute inset-0 z-0"
                    />
                    <div className="relative z-10 h-[15px] w-full overflow-hidden rounded-none border-0 bg-[#10131A] shadow-none">
                      <div
                        ref={timeoutFillRef}
                        data-testid={isTimeoutTimerBarVisible ? 'scorebug-timeout-timer-fill' : undefined}
                        style={{
                          transform: `scaleX(${renderedTimeoutPct / 100})`,
                          transformOrigin: isTimeoutOnLeft ? 'right center' : 'left center',
                          background: resolveThemedSideVerticalGradient(timeoutBarSide, hudTheme),
                        }}
                        className="h-full w-full"
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })()}

        {/* OVERTIME BAR — clipped slide wrapper centered directly beneath the round timer box (slides out before freezetime sub-panels enter, slides back in after they exit) */}
        {overtimeInfo.isOvertime && (
          <div
            style={{
              width: '110px',
              height: '38px',
              top: '100%',
              left: '50%',
              transform: 'translateX(-50%)',
              marginTop: isOverlayMode && (overlayFlags.showOverlayDemoSpeed ?? true) ? '52px' : '2px',
            }}
            className="pointer-events-none absolute z-20 overflow-hidden"
          >
            <div
              data-testid="scorebug-overtime-bar"
              data-visible={String(otBarVisible)}
              data-overtime-number={String(overtimeInfo.overtimeNumber)}
              data-overtime-threshold={String(overtimeInfo.winThreshold)}
              style={{
                width: '110px',
                height: '34px',
                boxSizing: 'border-box',
                paddingTop: 0,
                paddingBottom: 0,
                paddingLeft: '4px',
                paddingRight: '4px',
                rowGap: '1px',
                border: 'none',
                boxShadow: 'none',
                opacity: otBarVisible ? 1 : 0,
                transform: otBarVisible ? 'translate3d(0, 0px, 0)' : 'translate3d(0, -115%, 0)',
                transitionProperty: 'transform, opacity',
                transitionDuration: `${OVERTIME_PANEL_SLIDE_MS}ms`,
                transitionTimingFunction: otBarVisible ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
              }}
              className="relative flex flex-col items-center justify-center overflow-hidden rounded-none border-0 text-center shadow-none"
            >
              <div
                aria-hidden="true"
                style={{ backgroundColor: scoreboardCellBgColor, opacity: scoreboardOpacity }}
                className="pointer-events-none absolute inset-0 z-0"
              />
              <span
                data-testid="scorebug-overtime-number"
                style={{ lineHeight: 1.15, overflow: 'visible' }}
                className="relative z-10 whitespace-nowrap font-calps text-[13px] font-semibold tracking-[0.01em] text-[#FFFFFF] tabular-nums"
              >
                {format(hud.scoreboard.overtimeNumber, { num: overtimeInfo.overtimeNumber })}
              </span>
              <span
                data-testid="scorebug-overtime-threshold"
                style={{ lineHeight: 1.15, overflow: 'visible' }}
                className="relative z-10 whitespace-nowrap font-calps text-[13px] font-semibold tracking-[0.01em] text-[#FFFFFF] tabular-nums"
              >
                {format(hud.scoreboard.firstTo, { score: overtimeInfo.winThreshold })}
              </span>
            </div>
          </div>
        )}
      </div>
        );
      })()}
      </div>
    </header>
    </HudComponentAnchor>
  );
};
