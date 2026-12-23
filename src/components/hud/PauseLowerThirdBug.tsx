import React, { useEffect, useRef, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import { useHudTranslation } from '../../context/LanguageContext';
import { resolveTeamLogoBgColor } from '../../utils/logoColorMode';
import { hexWithOpacityPct, resolveHudTheme } from '../../utils/hudTheme';
import { resolveActivePauseBugState } from '../../utils/stagexLogic';
import { resolveGsiTimeoutSide } from '../../utils/timeoutHudChoreography';
import { SquareWarpText, useUnifiedSquareWarpScale } from '../shared/SquareWarpText';
import { TeamLogo } from '../shared/TeamLogo';
import {
  scheduleUnthrottledTimeout,
  triggerUnthrottledReveal,
} from '../../utils/unthrottledTicker';
import { HudComponentAnchor } from './HudComponentAnchor';
import { HUD_CUBIC_IN, HUD_CUBIC_OUT } from '../../utils/hudEasingPresets';

/**
 * ESL Rio 2023 Lower-Third Pause Bug (1920 x 1080 Reference Scale)
 * ----------------------------------------------------------------------------
 * Exact measured pixel layout (zero drop shadows, zero outer borders):
 * - Left Solid #FFE314 Yellow Label Box: 187.4px x 118.2px
 *   Two-line uppercase ESL Legend Bold #0B0E14, 26.6px glyph cap-height per line,
 *   exact 14.2px vertical line gap, dead-middle centered.
 * - Spacer After Yellow Box: exact 9.5px transparent gap
 * - Left Team Logo Square: 118.2px x 117.9px solid Team Accent BG w/ registered logo_tint
 * - Center VS & Score Column: 91.7px x 116.4px solid #000000 column stacking:
 *   1. Top #FFE314 Yellow VS Badge: 42.2px x 44.4px with 26.2px cap-height bold #0B0E14 "VS"
 *   2. Bottom Live Score (Team A - Team B): 28px cap-height bold #FFFFFF ESL Legend
 * - Right Team Logo Square: 118.2px x 117.9px solid Team Accent BG w/ registered logo_tint
 */
export const PauseLowerThirdBug: React.FC = () => {
  const { hud } = useHudTranslation();
  const { live, overlayFlags, timeoutState, normalizedHud, branding } = useStageX();
  const hudTheme = resolveHudTheme(branding);

  const pauseBug = resolveActivePauseBugState({
    pauseBugMode: overlayFlags.pauseBugMode,
    testMatchPausedPreview: overlayFlags.testMatchPausedPreview,
    timeoutActive: timeoutState.isActive,
    timeoutCallingSide: timeoutState.callingSide,
    gsiPhaseCountdownType: live.round.phaseCountdownType,
    gsiRoundPhase: live.round.phase,
  });

  // Check if the 1840px CT/T Tactical Timeout economy dock is simultaneously occupying bottom: 28..196px
  const gsiSide = resolveGsiTimeoutSide(live.round.phaseCountdownType, live.round.phase);
  const activeTimeoutSide = timeoutState.isActive ? timeoutState.callingSide : gsiSide;
  const isTacticalDockVisible =
    (timeoutState.isActive || gsiSide !== null) &&
    (activeTimeoutSide === 'CT' || activeTimeoutSide === 'T');

  const lastLabelRef = useRef({
    mode: pauseBug.mode,
    topLine: pauseBug.topLine,
    bottomLine: pauseBug.bottomLine,
  });
  if (pauseBug.isActive) {
    lastLabelRef.current = {
      mode: pauseBug.mode,
      topLine: pauseBug.topLine,
      bottomLine: pauseBug.bottomLine,
    };
  }
  const displayLabel = pauseBug.isActive ? pauseBug : lastLabelRef.current;

  const [shouldRender, setShouldRender] = useState<boolean>(pauseBug.isActive);
  const [entered, setEntered] = useState<boolean>(false);

  useEffect(() => {
    let cancelReveal: (() => void) | null = null;
    let cancelUnmount: (() => void) | null = null;

    if (pauseBug.isActive) {
      setShouldRender(true);
      cancelReveal = triggerUnthrottledReveal(() => {
        setEntered(true);
      });
    } else {
      setEntered(false);
      cancelUnmount = scheduleUnthrottledTimeout(() => {
        setShouldRender(false);
      }, 480);
    }

    return () => {
      if (cancelReveal) cancelReveal();
      if (cancelUnmount) cancelUnmount();
    };
  }, [pauseBug.isActive]);

  const { unifiedScaleX, lineReporters } = useUnifiedSquareWarpScale(2);

  if (!shouldRender) return null;

  const leftTeam = normalizedHud.teamA;
  const rightTeam = normalizedHud.teamB;
  const leftTileBg = resolveTeamLogoBgColor(
    leftTeam.meta,
    leftTeam.side === 'CT' ? hudTheme.ctBottomColor : hudTheme.tBottomColor,
  );
  const rightTileBg = resolveTeamLogoBgColor(
    rightTeam.meta,
    rightTeam.side === 'CT' ? hudTheme.ctBottomColor : hudTheme.tBottomColor,
  );
  const liveScoreText = `${leftTeam.roundScore}-${rightTeam.roundScore}`;
  const localizedPauseLines = (() => {
    switch (displayLabel.mode) {
      case 'TECH_PAUSE':
        return { top: hud.pauseBug.techTop, bottom: hud.pauseBug.techBottom };
      case 'TACTICAL_PAUSE':
        return { top: hud.pauseBug.tacticalTop, bottom: hud.pauseBug.tacticalBottom };
      case 'ADMIN_PAUSE':
        return { top: hud.pauseBug.adminTop, bottom: hud.pauseBug.adminBottom };
      case 'TIMEOUT':
        return { top: hud.pauseBug.timeoutTop, bottom: hud.pauseBug.timeoutBottom };
      default:
        return { top: displayLabel.topLine, bottom: displayLabel.bottomLine };
    }
  })();

  return (
    <HudComponentAnchor anchor="bottom-left" zIndex={50}>
    <div
      data-testid="hud-lower-third-pause-bug"
      data-pause-mode={displayLabel.mode}
      data-visible={String(pauseBug.isActive)}
      style={{
        left: '96px',
        bottom: isTacticalDockVisible ? '216px' : '51.8px',
        height: '118.2px',
        transform: entered ? 'translate3d(0px, 0px, 0)' : 'translate3d(0px, 24px, 0)',
        opacity: entered ? 1 : 0,
        transitionProperty: 'transform, opacity, bottom',
        transitionDuration: '450ms',
        transitionTimingFunction: entered ? HUD_CUBIC_OUT : HUD_CUBIC_IN,
      }}
      className="pointer-events-none absolute z-50 flex items-center rounded-[5px] border-0 shadow-none select-none"
    >
      {/* Block 1: Solid Yellow Label Box (187.4px x 118.2px) */}
      <div
        data-testid="pause-bug-label-box"
        style={{
          width: '187.4px',
          height: '118.2px',
          backgroundColor: hudTheme.mapScoreAccentColor,
          rowGap: '14.2px',
        }}
        className="flex shrink-0 flex-col items-center justify-center overflow-hidden rounded-[5px] border-0 shadow-none"
      >
        <SquareWarpText
          testId="pause-bug-line-1"
          text={localizedPauseLines.top}
          align="center"
          availableWidthPx={187.4}
          sidePaddingPx={10}
          externalScaleX={unifiedScaleX}
          onScaleMeasure={lineReporters[0]}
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
          testId="pause-bug-line-2"
          text={localizedPauseLines.bottom}
          align="center"
          availableWidthPx={187.4}
          sidePaddingPx={10}
          externalScaleX={unifiedScaleX}
          onScaleMeasure={lineReporters[1]}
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

      {/* Exact 9.5px Transparent Spacer After Yellow Label Box */}
      <div
        data-testid="pause-bug-spacer"
        aria-hidden="true"
        style={{ width: '9.5px', height: '118.2px' }}
        className="shrink-0 bg-transparent"
      />

      {/* Matchup Cluster: [Left 118.2x117.9 Logo] [Center 91.7x116.4 VS & Score] [Right 118.2x117.9 Logo] */}
      <div
        data-testid="pause-bug-matchup-cluster"
        style={{ height: '117.9px' }}
        className="flex shrink-0 items-center overflow-hidden rounded-[5px] border-0 shadow-none"
      >
        {/* Left Team Logo Square (118.2px x 117.9px) */}
        <div
          data-testid="pause-bug-team-a-tile"
          style={{
            width: '118.2px',
            height: '117.9px',
            backgroundColor: leftTileBg,
          }}
          className="flex shrink-0 items-center justify-center overflow-hidden border-0 p-3 shadow-none"
        >
          <TeamLogo
            team={leftTeam.meta}
            size={74}
            colorModeOverride={leftTeam.meta.logoColorMode ?? 'ORIGINAL'}
          />
        </div>

        {/* Center VS & Score Column (91.7px x 116.4px inner inside flush obsidian column) */}
        <div
          data-testid="pause-bug-vs-score-col"
          style={{
            width: '91.7px',
            height: '117.9px',
            backgroundColor: hexWithOpacityPct(hudTheme.cardSurfaceColor, hudTheme.overlaysBgOpacity),
          }}
          className="flex shrink-0 items-center justify-center border-0 shadow-none"
        >
          <div
            style={{
              width: '91.7px',
              height: '116.4px',
              rowGap: '13px',
            }}
            className="flex flex-col items-center justify-center"
          >
            {/* Top Yellow VS Badge (42.2px x 44.4px, 26.2px tall bold "VS") */}
            <div
              data-testid="pause-bug-vs-badge"
              style={{
                width: '42.2px',
                height: '44.4px',
                backgroundColor: hudTheme.mapScoreAccentColor,
              }}
              className="flex shrink-0 items-center justify-center rounded-[5px] border-0 shadow-none"
            >
              <span
                style={{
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

            {/* Bottom Live Score (Team A - Team B, 28px tall bold #FFFFFF ESL Legend) */}
            <SquareWarpText
              testId="pause-bug-live-score"
              text={liveScoreText}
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
          </div>
        </div>

        {/* Right Team Logo Square (118.2px x 117.9px) */}
        <div
          data-testid="pause-bug-team-b-tile"
          style={{
            width: '118.2px',
            height: '117.9px',
            backgroundColor: rightTileBg,
          }}
          className="flex shrink-0 items-center justify-center overflow-hidden border-0 p-3 shadow-none"
        >
          <TeamLogo
            team={rightTeam.meta}
            size={74}
            colorModeOverride={rightTeam.meta.logoColorMode ?? 'ORIGINAL'}
          />
        </div>
      </div>
    </div>
    </HudComponentAnchor>
  );
};
