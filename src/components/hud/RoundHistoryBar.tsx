import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import { useHudTranslation } from '../../context/LanguageContext';
import type { RoundWinCondition } from '../../types/stagex';
import {
  FREEZETIME_SUBPANEL_EXIT_MS,
  resolveScoreboardShortTag,
} from '../../utils/stagexLogic';
import {
  buildRoundHistoryBarModel,
  type RoundHistoryCellModel,
  type RoundHistoryTimeoutPipsModel,
} from '../../utils/roundHistoryBarLogic';
import {
  TACTICAL_TIMEOUT_MAX_COUNT,
  TACTICAL_TIMEOUT_UPPER_LIMIT,
} from '../../utils/tacticalTimeoutLogic';
import {
  resolveGsiTimeoutSide,
  TIMEOUT_HEADER_ENTER_DELAY_MS,
  TIMEOUT_HEADER_EXIT_DELAY_MS,
  TIMEOUT_LAYER_ENTER_DURATION_MS,
  TIMEOUT_LAYER_EXIT_DURATION_MS,
  TIMEOUT_SMOOTH_EASE,
  TIMEOUT_UNMOUNT_GRACE_MS,
  useTimeoutHudChoreography,
} from '../../utils/timeoutHudChoreography';
import {
  DEFAULT_HUD_THEME_CONFIG,
  hexWithOpacityPct,
  resolveHudTheme,
} from '../../utils/hudTheme';
import { HUD_CUBIC_IN, HUD_CUBIC_OUT } from '../../utils/hudEasingPresets';
import {
  scheduleUnthrottledTimeout,
  triggerUnthrottledReveal,
} from '../../utils/unthrottledTicker';
import { SquareWarpText } from '../shared/SquareWarpText';
import { HudComponentAnchor } from './HudComponentAnchor';
import { useHudDemoPreview } from './HudModeContext';
import { useFreezetimeSubPanelSchedule } from './useFreezetimeSubPanelSchedule';

// TODO: Insert Mockplus SVG/CSS layout here - 706x207 Round History Bar (MR12 / MR15 / 6-round OT + Timeout Pips)

const ZERO_METRIC_TRIM_STYLE: React.CSSProperties = {
  lineHeight: 1,
  padding: 0,
  margin: 0,
  textBoxTrim: 'trim-both',
  textBoxEdge: 'cap alphabetic',
};

const RoundWinReasonIcon: React.FC<{
  reason: RoundWinCondition;
  isChinaVersion: boolean;
}> = ({ reason, isChinaVersion }) => {
  if (reason === 'TIME') {
    return (
      <svg
        viewBox="0 0 16 16"
        width={13}
        height={13}
        aria-hidden="true"
        className="h-[13px] w-[13px] shrink-0"
      >
        <circle
          cx="8"
          cy="8.5"
          r="5.6"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.5"
        />
        <path
          d="M6.2 1.8H9.8M8 1.8V2.9M8 5.4V8.6L10.3 10"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  const src =
    reason === 'DEFUSE'
      ? '/icons/defusekit.svg'
      : reason === 'BOMB'
      ? '/icons/c4_explosion.svg'
      : isChinaVersion
      ? '/x.svg'
      : '/icons/elimination.svg';

  const size = reason === 'ELIMINATION' && isChinaVersion ? 11 : 13;

  return (
    <span
      aria-hidden="true"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        backgroundColor: '#FFFFFF',
        WebkitMaskImage: `url('${src}')`,
        maskImage: `url('${src}')`,
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        display: 'inline-block',
        flexShrink: 0,
      }}
    />
  );
};

interface RoundHistoryColumnProps {
  cell: RoundHistoryCellModel;
  widthPx: number;
  ctWinColor: string;
  tWinColor: string;
  isChinaVersion: boolean;
}

const RoundHistoryColumn: React.FC<RoundHistoryColumnProps> = React.memo(
  function RoundHistoryColumn({ cell, widthPx, ctWinColor, tWinColor, isChinaVersion }) {
    const topWon = cell.isPlayed && cell.winnerTeam === 'left';
    const bottomWon = cell.isPlayed && cell.winnerTeam === 'right';
    const winBg =
      cell.winnerSide === 'CT' ? ctWinColor : cell.winnerSide === 'T' ? tWinColor : '#1B181C';

    const topBg = topWon ? winBg : cell.isPlayed ? '#0E0D13' : '#1B181C';
    const bottomBg = bottomWon ? winBg : cell.isPlayed ? '#0E0D13' : '#1B181C';

    return (
      <div
        data-testid={`round-history-col-${cell.roundNumber}`}
        data-played={String(cell.isPlayed)}
        data-winner-team={cell.winnerTeam ?? ''}
        data-winner-side={cell.winnerSide ?? ''}
        data-win-reason={cell.reason ?? ''}
        style={{ width: `${widthPx}px` }}
        className="flex h-[75px] shrink-0 flex-col rounded-none"
      >
        {/* Top Band: Left Team Win Cell (19px exact) */}
        <div
          style={{ backgroundColor: topBg }}
          className="flex h-[19px] w-full shrink-0 items-center justify-center rounded-none"
        >
          {topWon && cell.reason && (
            <RoundWinReasonIcon reason={cell.reason} isChinaVersion={isChinaVersion} />
          )}
        </div>

        {/* Middle Band: Round Number Strip (36px exact, #1B181C) */}
        <div className="flex h-[36px] w-full shrink-0 items-center justify-center rounded-none bg-[#1B181C]">
          <span
            style={{
              ...ZERO_METRIC_TRIM_STYLE,
              fontSize: 'calc(10px / var(--calps-cap-ratio, 0.618))',
            }}
            className="font-calps font-medium text-[#FFFFFF] tabular-nums"
          >
            {cell.roundNumber}
          </span>
        </div>

        {/* Bottom Band: Right Team Win Cell (20px exact) */}
        <div
          style={{ backgroundColor: bottomBg }}
          className="flex h-[20px] w-full shrink-0 items-center justify-center rounded-none"
        >
          {bottomWon && cell.reason && (
            <RoundWinReasonIcon reason={cell.reason} isChinaVersion={isChinaVersion} />
          )}
        </div>
      </div>
    );
  },
);

interface TimeoutPipsClusterProps {
  testIdPrefix: string;
  pipsModel: RoundHistoryTimeoutPipsModel;
  label: string;
}

const TimeoutPipsCluster: React.FC<TimeoutPipsClusterProps> = ({
  testIdPrefix,
  pipsModel,
  label,
}) => {
  const isCompactPips = pipsModel.maxTimeouts >= 5;
  const pipWidthPx = isCompactPips ? 18 : 23;
  const pipGapPx = isCompactPips ? 6 : 10;

  return (
    <div
      data-testid={`${testIdPrefix}-timeouts`}
      data-remaining={String(pipsModel.remaining)}
      data-max={String(pipsModel.maxTimeouts)}
      className="flex w-[128px] shrink-0 flex-col items-center"
    >
      <div className="flex h-[15px] w-[128px] items-center justify-center">
        <SquareWarpText
          text={label}
          align="center"
          availableWidthPx={126}
          sidePaddingPx={0}
          containerClassName="h-full w-full"
          style={{
            ...ZERO_METRIC_TRIM_STYLE,
            fontSize: 'calc(14px / var(--legend-cap-ratio, 0.7))',
          }}
          className="font-legend font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
        />
      </div>
      <div
        style={{ gap: `${pipGapPx}px` }}
        className="mt-[6px] flex h-[9px] items-center justify-center"
      >
        {pipsModel.pips.map((pip) => (
          <span
            key={pip.index}
            data-testid={`${testIdPrefix}-timeout-pip-${pip.index}`}
            data-remaining={String(pip.isRemaining)}
            style={{
              width: `${pipWidthPx}px`,
              height: '9px',
              backgroundColor: '#FFFFFF',
              opacity: pip.isRemaining ? 1 : 0.5,
            }}
            className="block shrink-0 rounded-none transition-opacity duration-300"
          />
        ))}
      </div>
    </div>
  );
};

export const RoundHistoryBar: React.FC = () => {
  const {
    live,
    branding,
    normalizedHud,
    overlayFlags,
    timeoutState,
    audioConfig,
    preferredCsVersion,
  } = useStageX();
  const { demoCardsEnabled } = useHudDemoPreview();
  const { standardHudHidden } = useTimeoutHudChoreography();
  const freezetimeSchedule = useFreezetimeSubPanelSchedule();
  const { hud } = useHudTranslation();

  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);
  const isChinaVersion = overlayFlags.broadcastEdition === 'CHINA';

  const gsiTimeoutSide = resolveGsiTimeoutSide(
    live.round.phaseCountdownType,
    live.round.phase,
  );
  const resolvedCallingSide = timeoutState.isActive
    ? timeoutState.callingSide
    : gsiTimeoutSide;
  const isTacticalTimeoutActive =
    (timeoutState.isActive || gsiTimeoutSide !== null) &&
    resolvedCallingSide !== 'PAUSED' &&
    resolvedCallingSide !== 'ADMIN_PAUSE';

  const isForcedOtherPanel =
    Boolean(overlayFlags.testFreezetimePanel) &&
    overlayFlags.testFreezetimePanel !== 'AUTO' &&
    overlayFlags.testFreezetimePanel !== 'ROUND_HISTORY';
  const isManualVisible =
    !isForcedOtherPanel &&
    (Boolean(overlayFlags.showRoundHistory) ||
      overlayFlags.testFreezetimePanel === 'ROUND_HISTORY');
  const isFreezetimeScheduled =
    !standardHudHidden &&
    !isTacticalTimeoutActive &&
    !isForcedOtherPanel &&
    !freezetimeSchedule.isWaitingForOtExit &&
    freezetimeSchedule.activePanel === 'ROUND_HISTORY';
  const isVisible = isTacticalTimeoutActive || isManualVisible || isFreezetimeScheduled;

  // Slide smoothly in/out beneath TopScoreboard without snapping
  const [shouldRender, setShouldRender] = useState<boolean>(isVisible);
  const [entered, setEntered] = useState<boolean>(false);
  const cancelUnmountRef = useRef<(() => void) | null>(null);
  const cancelRevealRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (cancelUnmountRef.current) {
      cancelUnmountRef.current();
      cancelUnmountRef.current = null;
    }
    if (cancelRevealRef.current) {
      cancelRevealRef.current();
      cancelRevealRef.current = null;
    }

    if (isVisible) {
      setShouldRender(true);
      cancelRevealRef.current = triggerUnthrottledReveal(() => {
        setEntered(true);
      });
    } else {
      setEntered(false);
      cancelUnmountRef.current = scheduleUnthrottledTimeout(() => {
        cancelUnmountRef.current = null;
        setShouldRender(false);
      }, TIMEOUT_UNMOUNT_GRACE_MS);
    }

    return () => {
      if (cancelUnmountRef.current) {
        cancelUnmountRef.current();
        cancelUnmountRef.current = null;
      }
      if (cancelRevealRef.current) {
        cancelRevealRef.current();
        cancelRevealRef.current = null;
      }
    };
  }, [isVisible]);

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

  const liveCtRemaining =
    timeoutState.isActive && timeoutState.source !== 'GSI'
      ? timeoutState.ctTimeoutsRemaining
      : typeof live.map.ctTimeoutsRemaining === 'number' &&
        Number.isFinite(live.map.ctTimeoutsRemaining)
      ? Math.max(0, Math.round(live.map.ctTimeoutsRemaining))
      : timeoutState.ctTimeoutsRemaining;

  const liveTRemaining =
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
        liveCtRemaining,
        liveTRemaining,
      ),
    ),
  );

  const leftTeam = normalizedHud.leftTeam;
  const rightTeam = normalizedHud.rightTeam;
  const leftShortTag = resolveScoreboardShortTag(leftTeam.meta);
  const rightShortTag = resolveScoreboardShortTag(rightTeam.meta);

  const hasLiveGsiPlayers = normalizedHud.players1To10.length > 0;
  const allowDemoFallback =
    !hasLiveGsiPlayers &&
    (demoCardsEnabled || isManualVisible || isTacticalTimeoutActive || isFreezetimeScheduled);

  const model = useMemo(
    () =>
      buildRoundHistoryBarModel({
        roundWins: live.map.roundWins,
        leftTeamSide: leftTeam.side,
        leftScore: leftTeam.roundScore,
        rightScore: rightTeam.roundScore,
        halftimeFormat: effectiveHalftimeFormat,
        mapPhase: live.map.phase,
        roundPhase: live.round.phase,
        ctTimeoutsRemaining: liveCtRemaining,
        tTimeoutsRemaining: liveTRemaining,
        maxTimeouts: calibratedMaxTimeouts,
        previewMode: overlayFlags.testRoundHistoryMode ?? 'AUTO',
        allowDemoFallback,
      }),
    [
      live.map.roundWins,
      leftTeam.side,
      leftTeam.roundScore,
      rightTeam.roundScore,
      effectiveHalftimeFormat,
      live.map.phase,
      live.round.phase,
      liveCtRemaining,
      liveTRemaining,
      calibratedMaxTimeouts,
      overlayFlags.testRoundHistoryMode,
      allowDemoFallback,
    ],
  );

  if (!shouldRender) {
    return null;
  }

  // Exact Figma colors (#0083F3 CT / #B97C08 T) while still honoring custom user HUD themes
  const ctWinColor =
    hudTheme.ctBottomColor === DEFAULT_HUD_THEME_CONFIG.ctBottomColor
      ? '#0083F3'
      : hudTheme.ctBottomColor;
  const tWinColor =
    hudTheme.tBottomColor === DEFAULT_HUD_THEME_CONFIG.tBottomColor
      ? '#B97C08'
      : hudTheme.tBottomColor;

  const panelBgColor = hexWithOpacityPct(
    hudTheme.cardSurfaceColor,
    hudTheme.overlaysBgOpacity,
    1,
  );

  // Flush at top: 86px directly under TopScoreboard; drops cleanly to 120px when the 34px timeout timer bar is active
  const topAnchorPx = isTacticalTimeoutActive ? 120 : 86;
  const transitionDurationMs = isTacticalTimeoutActive
    ? entered
      ? TIMEOUT_LAYER_ENTER_DURATION_MS
      : TIMEOUT_LAYER_EXIT_DURATION_MS
    : entered
    ? 450
    : FREEZETIME_SUBPANEL_EXIT_MS;
  const transitionDelayMs = isTacticalTimeoutActive
    ? entered
      ? TIMEOUT_HEADER_ENTER_DELAY_MS
      : TIMEOUT_HEADER_EXIT_DELAY_MS
    : 0;
  const transitionEasing = isTacticalTimeoutActive
    ? TIMEOUT_SMOOTH_EASE
    : entered
    ? HUD_CUBIC_OUT
    : HUD_CUBIC_IN;

  const displaySource = isTacticalTimeoutActive
    ? 'timeout'
    : isManualVisible
    ? 'manual'
    : isFreezetimeScheduled
    ? 'freezetime'
    : 'hidden';

  return (
    <HudComponentAnchor anchor="top-center" zIndex={25}>
      <div
        data-testid="hud-round-history-bar-clipper"
        style={{
          top: `${topAnchorPx}px`,
          transition: `top 320ms ${HUD_CUBIC_OUT}`,
        }}
        className="pointer-events-none absolute left-1/2 z-25 h-[212px] w-[706px] -translate-x-1/2 overflow-hidden select-none"
      >
        <section
          data-testid="hud-round-history-bar"
          data-visible={String(isVisible)}
          data-entered={String(entered)}
          data-source={displaySource}
          data-mode={model.mode}
          data-overtime-number={model.overtimeNumber !== null ? String(model.overtimeNumber) : ''}
          style={{
            backgroundColor: panelBgColor,
            transform: entered ? 'translate3d(0, 0%, 0)' : 'translate3d(0, -104%, 0)',
            opacity: entered ? 1 : 0,
            transitionProperty: 'transform, opacity',
            transitionDuration: `${transitionDurationMs}ms`,
            transitionTimingFunction: transitionEasing,
            transitionDelay: `${transitionDelayMs}ms`,
          }}
          className="relative h-[207px] w-[706px] rounded-none border-0 shadow-none"
        >
          {/* HEADER TITLE: "ROUND HISTORY" (y = 10px relative to panel, 28px cap ESL Legend Bold) */}
          <div className="absolute top-[10px] right-0 left-0 flex h-[30px] items-center justify-center">
            <SquareWarpText
              text={hud.roundHistory.title}
              align="center"
              availableWidthPx={660}
              sidePaddingPx={0}
              testId="round-history-title"
              containerClassName="h-full w-[660px]"
              style={ZERO_METRIC_TRIM_STYLE}
              className="font-legend legend-cap-28 font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
            />
          </div>

          {/* ROUND TIMELINE GRID (y = 48px relative to panel, 75px exact height, centered inside 706px) */}
          <div
            data-testid="round-history-grid"
            className="absolute top-[48px] right-0 left-0 flex h-[75px] items-center justify-center"
          >
            {/* First Half Columns (12 for MR12, 15 for MR15, 3 for OT) */}
            <div
              data-testid="round-history-half-1"
              style={{ gap: `${model.columnGapPx}px` }}
              className="flex h-[75px] shrink-0 items-center"
            >
              {model.firstHalfCells.map((cell) => (
                <RoundHistoryColumn
                  key={cell.roundNumber}
                  cell={cell}
                  widthPx={model.columnWidthPx}
                  ctWinColor={ctWinColor}
                  tWinColor={tWinColor}
                  isChinaVersion={isChinaVersion}
                />
              ))}
            </div>

            {/* Center Vertical SIDE SWAP Divider (16x75px, #1B181C fill, #D5D3D3 vertical rotated text) */}
            <div
              data-testid="round-history-side-swap"
              style={{
                marginLeft: `${model.dividerGapPx}px`,
                marginRight: `${model.dividerGapPx}px`,
              }}
              className="flex h-[75px] w-[16px] shrink-0 items-center justify-center rounded-none bg-[#1B181C]"
            >
              <span
                style={{
                  writingMode: 'vertical-rl',
                  textOrientation: 'mixed',
                  fontSize: '8.5px',
                  lineHeight: 1,
                }}
                className="font-calps font-semibold uppercase tracking-[0.06em] text-[#D5D3D3] whitespace-nowrap"
              >
                {hud.roundHistory.sideSwap}
              </span>
            </div>

            {/* Second Half Columns (12 for MR12, 15 for MR15, 3 for OT) */}
            <div
              data-testid="round-history-half-2"
              style={{ gap: `${model.columnGapPx}px` }}
              className="flex h-[75px] shrink-0 items-center"
            >
              {model.secondHalfCells.map((cell) => (
                <RoundHistoryColumn
                  key={cell.roundNumber}
                  cell={cell}
                  widthPx={model.columnWidthPx}
                  ctWinColor={ctWinColor}
                  tWinColor={tWinColor}
                  isChinaVersion={isChinaVersion}
                />
              ))}
            </div>
          </div>

          {/* BOTTOM FOOTER: Team Tags + TIMEOUTS REMAINING + Timeout Pips (y = 158px relative to panel) */}
          <div className="absolute top-[158px] right-0 left-0 flex h-[29px] items-center">
            {/* Left Team Short Tag (x = 22px, max 52px width) */}
            <div className="absolute left-[22px] flex h-[29px] w-[52px] items-center justify-start">
              <SquareWarpText
                text={leftShortTag}
                align="left"
                availableWidthPx={52}
                sidePaddingPx={0}
                testId="round-history-left-tag"
                containerClassName="h-full w-full"
                style={ZERO_METRIC_TRIM_STYLE}
                className="font-legend legend-cap-22 font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
                innerClassName="optical-legend"
              />
            </div>

            {/* Left Team Timeouts Remaining + Pips (x = 80px, w = 128px) */}
            <div className="absolute top-0 left-[80px]">
              <TimeoutPipsCluster
                testIdPrefix="round-history-left"
                pipsModel={model.leftTimeoutPips}
                label={hud.roundHistory.timeoutsRemaining}
              />
            </div>

            {/* Right Team Timeouts Remaining + Pips (right = 80px, w = 128px) */}
            <div className="absolute top-0 right-[80px]">
              <TimeoutPipsCluster
                testIdPrefix="round-history-right"
                pipsModel={model.rightTimeoutPips}
                label={hud.roundHistory.timeoutsRemaining}
              />
            </div>

            {/* Right Team Short Tag (right = 22px, max 52px width) */}
            <div className="absolute right-[22px] flex h-[29px] w-[52px] items-center justify-end">
              <SquareWarpText
                text={rightShortTag}
                align="right"
                availableWidthPx={52}
                sidePaddingPx={0}
                testId="round-history-right-tag"
                containerClassName="h-full w-full"
                style={ZERO_METRIC_TRIM_STYLE}
                className="font-legend legend-cap-22 font-bold uppercase tracking-[0.02em] text-[#FFFFFF]"
                innerClassName="optical-legend"
              />
            </div>
          </div>
        </section>
      </div>
    </HudComponentAnchor>
  );
};
