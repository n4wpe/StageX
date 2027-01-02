import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStageX } from '../../../context/StageXContext';
import { useHudTranslation } from '../../../context/LanguageContext';
import type { LogoColorMode } from '../../../types/stagex';
import {
  computeMaxWidthScaleX,
  resolveFixtureSceneSideDisplay,
  resolveFixtureSceneTimeLabel,
} from '../../../utils/stagexLogic';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { useHudEmbedded } from '../HudModeContext';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Fixtures Schedule Scene

const LEGEND_FONT =
  "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";
const TEAM_NAME_SLOT_MAX_PX = 460;
const ROW_STAGGER_STEP_MS = 70;
const TILE_ENTRANCE_BASE_DELAY_MS = 520;
const NAME_OUTWARD_OFFSET_MS = 85;

function resolveTileLogoMode(mode?: LogoColorMode): LogoColorMode {
  return mode ?? 'ORIGINAL';
}

interface AutoFitTeamNameProps {
  text: string;
  align: 'left' | 'right';
  animateDelayMs: number;
  settled: boolean;
  testId: string;
}

function AutoFitTeamName({
  text,
  align,
  animateDelayMs,
  settled,
  testId,
}: AutoFitTeamNameProps) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const [scaleX, setScaleX] = useState(1);

  useLayoutEffect(() => {
    const measure = () => {
      const el = spanRef.current;
      if (!el) return;
      setScaleX(computeMaxWidthScaleX(el.scrollWidth, TEAM_NAME_SLOT_MAX_PX));
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && spanRef.current) {
      ro.observe(spanRef.current);
    }

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [text]);

  const isRight = align === 'right';
  const slideAnimClass = settled
    ? ''
    : isRight
    ? 'animate-fixture-name-out-left'
    : 'animate-fixture-name-out-right';

  return (
    <div
      data-testid={testId}
      className={`flex h-full min-w-0 flex-1 items-center overflow-hidden ${
        isRight ? 'justify-end pr-[24px]' : 'justify-start pl-[24px]'
      }`}
    >
      <div
        className={`flex w-full items-center ${isRight ? 'justify-end' : 'justify-start'} ${slideAnimClass}`}
        style={settled ? undefined : { animationDelay: `${animateDelayMs}ms` }}
      >
        <span
          ref={spanRef}
          style={{
            fontFamily: LEGEND_FONT,
            fontSize: 'calc(38px * var(--stagex-hud-scale-legend, 1))',
            fontWeight: 700,
            lineHeight: 1,
            letterSpacing: '0.025em',
            transform: `scaleX(${scaleX})`,
            transformOrigin: isRight ? 'right center' : 'left center',
          }}
          className={`legend-trim inline-block whitespace-nowrap uppercase text-[#FFFFFF] ${
            isRight ? 'text-right' : 'text-left'
          }`}
        >
          {text}
        </span>
      </div>
    </div>
  );
}

export function FixturesScene() {
  const { hud } = useHudTranslation();
  const { fixturesScene, teams } = useStageX();
  const isEmbeddedMonitor = useHudEmbedded();

  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const sceneTitle = (fixturesScene.sceneTitle || hud.scenes.fixtures).trim().toUpperCase();
  const streamSubtitle = (fixturesScene.streamSubtitle || 'A STREAM').trim().toUpperCase();
  const stageHeading = (fixturesScene.stageHeading || '').trim().toUpperCase();
  const defaultTimezone = (fixturesScene.defaultTimezone || 'BRT').trim().toUpperCase();

  const visibleRows = fixturesScene.rows.slice(0, 6);
  const rowHeightPx =
    visibleRows.length <= 3
      ? 136
      : visibleRows.length === 4
      ? 128
      : visibleRows.length === 5
      ? 118
      : 110;

  return (
    <IemArenaShell
      testId="scene-fixtures"
      verticalTitle={sceneTitle}
      verticalSubtitle={streamSubtitle}
      railTestId="fixtures-tourney-panel"
    >
      <div className="stagex-fixtures-wrapper flex h-full w-full flex-col items-stretch justify-center">
        {stageHeading && (
          <header
            data-testid="fixtures-stage-heading"
            style={
              isEmbeddedMonitor
                ? undefined
                : { animationDelay: `${TILE_ENTRANCE_BASE_DELAY_MS - 120}ms` }
            }
            className={`${
              isEmbeddedMonitor ? '' : 'animate-swift-drop-down'
            } mb-[20px] flex w-full items-center justify-start border-b border-white/12 pb-[14px]`}
          >
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[36px] font-bold uppercase leading-none tracking-[0.14em] text-white"
            >
              {stageHeading}
            </span>
          </header>
        )}

        {visibleRows.length === 0 ? (
          <div
            data-testid="fixtures-scene-empty"
            className="flex flex-col items-center justify-center rounded-none border border-white/10 bg-[#050A16]/58 px-[56px] py-[44px] text-center backdrop-blur-[6px]"
          >
            <span
              style={{ fontFamily: LEGEND_FONT }}
              className="legend-trim text-[34px] font-bold uppercase tracking-[0.12em] text-white/75"
            >
              NO MATCHUPS SCHEDULED
            </span>
          </div>
        ) : (
          <div
            data-testid="fixtures-rows-stack"
            className="flex w-full flex-col gap-[14px]"
          >
            {visibleRows.map((row, index) => {
              const tileDelayMs = TILE_ENTRANCE_BASE_DELAY_MS + index * ROW_STAGGER_STEP_MS;
              const nameDelayMs = tileDelayMs + NAME_OUTWARD_OFFSET_MS;

              const leftSide = resolveFixtureSceneSideDisplay({
                teamId: row.teamAId,
                teamName: row.teamAName,
                explicitLogoUrl: row.teamALogoUrl,
                teamById,
                fallbackAccentHex: '#0086F8',
              });

              const rightSide = resolveFixtureSceneSideDisplay({
                teamId: row.teamBId,
                teamName: row.teamBName,
                explicitLogoUrl: row.teamBLogoUrl,
                teamById,
                fallbackAccentHex: '#BF8008',
              });

              const timeLabel = resolveFixtureSceneTimeLabel(row);
              const timezoneLabel = (row.timezone || defaultTimezone || 'BRT')
                .trim()
                .toUpperCase();

              return (
                <div
                  key={row.id}
                  data-testid={`fixtures-row-${index}`}
                  style={{ height: `${rowHeightPx}px` }}
                  className="grid w-full grid-cols-[1fr_auto_132px_auto_1fr] items-center overflow-hidden rounded-none border border-white/12 bg-[#050A16]/60 backdrop-blur-[6px]"
                >
                  {/* Left Team Name */}
                  <AutoFitTeamName
                    testId={`fixtures-row-${index}-team-a-name`}
                    text={leftSide.displayName}
                    align="right"
                    animateDelayMs={nameDelayMs}
                    settled={isEmbeddedMonitor}
                  />

                  {/* Left Team Logo Tile */}
                  <div
                    data-testid={`fixtures-row-${index}-team-a-tile`}
                    style={{
                      width: `${rowHeightPx}px`,
                      height: `${rowHeightPx}px`,
                      backgroundColor: leftSide.tileBgColor,
                      ...(leftSide.isTbd ? {} : { padding: '16px' }),
                      ...(isEmbeddedMonitor ? {} : { animationDelay: `${tileDelayMs}ms` }),
                    }}
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-fixture-tile-drop'
                    } flex shrink-0 items-center justify-center overflow-hidden rounded-none`}
                  >
                    {leftSide.isTbd ? (
                      <span
                        data-testid={`fixtures-row-${index}-team-a-tbd`}
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[28px] font-bold uppercase tracking-[0.08em] text-white select-none"
                      >
                        TBD
                      </span>
                    ) : leftSide.teamMeta ? (
                      <TeamLogo
                        team={leftSide.teamMeta}
                        size={72}
                        fill
                        colorModeOverride={resolveTileLogoMode(leftSide.teamMeta.logoColorMode)}
                      />
                    ) : null}
                  </div>

                  {/* Center Time Block */}
                  <div
                    data-testid={`fixtures-row-${index}-center`}
                    style={isEmbeddedMonitor ? undefined : { animationDelay: `${tileDelayMs}ms` }}
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-fixture-tile-drop'
                    } flex h-full flex-col items-center justify-center gap-[8px] px-[12px]`}
                  >
                    <div
                      data-testid={`fixtures-row-${index}-time-pill`}
                      className="flex h-[42px] w-[92px] items-center justify-center rounded-none bg-[#FFEE00] px-1"
                    >
                      <SquareWarpText
                        text={timeLabel}
                        align="center"
                        availableWidthPx={86}
                        sidePaddingPx={4}
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[28px] font-bold uppercase leading-none text-[#05070B] tabular-nums"
                        innerClassName="optical-legend"
                      />
                    </div>
                    <span
                      data-testid={`fixtures-row-${index}-timezone`}
                      style={{ fontFamily: LEGEND_FONT }}
                      className="legend-trim text-[15px] font-bold uppercase leading-none tracking-[0.18em] text-white/65 whitespace-nowrap"
                    >
                      {timezoneLabel}
                    </span>
                  </div>

                  {/* Right Team Logo Tile */}
                  <div
                    data-testid={`fixtures-row-${index}-team-b-tile`}
                    style={{
                      width: `${rowHeightPx}px`,
                      height: `${rowHeightPx}px`,
                      backgroundColor: rightSide.tileBgColor,
                      ...(rightSide.isTbd ? {} : { padding: '16px' }),
                      ...(isEmbeddedMonitor ? {} : { animationDelay: `${tileDelayMs}ms` }),
                    }}
                    className={`${
                      isEmbeddedMonitor ? '' : 'animate-fixture-tile-drop'
                    } flex shrink-0 items-center justify-center overflow-hidden rounded-none`}
                  >
                    {rightSide.isTbd ? (
                      <span
                        data-testid={`fixtures-row-${index}-team-b-tbd`}
                        style={{ fontFamily: LEGEND_FONT }}
                        className="legend-trim text-[28px] font-bold uppercase tracking-[0.08em] text-white select-none"
                      >
                        TBD
                      </span>
                    ) : rightSide.teamMeta ? (
                      <TeamLogo
                        team={rightSide.teamMeta}
                        size={72}
                        fill
                        colorModeOverride={resolveTileLogoMode(rightSide.teamMeta.logoColorMode)}
                      />
                    ) : null}
                  </div>

                  {/* Right Team Name */}
                  <AutoFitTeamName
                    testId={`fixtures-row-${index}-team-b-name`}
                    text={rightSide.displayName}
                    align="left"
                    animateDelayMs={nameDelayMs}
                    settled={isEmbeddedMonitor}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </IemArenaShell>
  );
}
