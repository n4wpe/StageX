import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStageX } from '../../../context/StageXContext';
import { getLogoColorFilter } from '../../../utils/logoColorMode';
import { buildVerticalRailSceneBgStyle } from '../../../utils/hudBgLoader';
import { VerticalWarpText } from '../../shared/SquareWarpText';
import { useHudTransition } from '../HudModeContext';
import { scheduleUnthrottledTimeout } from '../../../utils/unthrottledTicker';

interface IemArenaShellProps {
  testId: string;
  verticalTitle?: string;
  verticalSubtitle?: string;
  hideVerticalLockup?: boolean;
  dataAttrs?: Record<string, string>;
  railTestId?: string;
  children: React.ReactNode;
}

interface EslYellowBadgeProps {
  children: React.ReactNode;
  size?: 'md' | 'lg';
  className?: string;
  testId?: string;
}

const RAIL_LEFT_INSET_PX = 32;
const RAIL_BOTTOM_OFFSET_PX = 39.7;
const SUBTITLE_BADGE_HEIGHT_PX = 47.9;
const SUBTITLE_TO_TITLE_GAP_PX = 18.5;
const MAX_VERTICAL_TITLE_LEN_PX = 908.3;
const WIPE_SETTLE_MS = 1160;

export const EslYellowBadge: React.FC<EslYellowBadgeProps> = ({
  children,
  size = 'md',
  className = '',
  testId,
}) => {
  const sizeClass =
    size === 'lg'
      ? 'px-[20px] py-[9px] text-[24px]'
      : 'px-[18px] py-[8px] text-[20px]';

  return (
    <span
      data-testid={testId}
      style={{ fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)" }}
      className={`legend-trim inline-flex items-center justify-center rounded-none bg-[#FFEE00] ${sizeClass} font-bold uppercase leading-none tracking-[0.14em] text-[#05070B] whitespace-nowrap ${className}`}
    >
      {children}
    </span>
  );
};

/**
 * Unified Two-Zone ESL Broadcast Scene Shell (1920x1080):
 * - FIRST_ENTRY (entering from gameplay / transparent scene / initial mount):
 *   Pure GPU counter-translate 1920px Main Zone wipe synchronized at 0px seam with Tourney Panel
 *   sweep (-1920px -> 0px over 2000ms smooth-end) and a 1pt (1.33px) crisp white leading-edge line across 988px height.
 * - RAIL_TO_RAIL (cutting between two vertical-rail scenes):
 *   Right-edge Tourney Panel stays completely stationary; only the 13px-rounded Main Zone
 *   (1751x988px) wipes over the stationary outgoing scene with the 1pt white leading-edge line over 2000ms.
 * - SETTLED / Embedded Monitor preview renders immediately with zero wipe delay and zero will-change.
 */
export const IemArenaShell: React.FC<IemArenaShellProps> = ({
  testId,
  verticalTitle,
  verticalSubtitle,
  hideVerticalLockup = false,
  dataAttrs,
  railTestId = 'tourney-panel',
  children,
}) => {
  const { branding, tournament } = useStageX();
  const {
    embedded: isEmbeddedMonitor,
    railTransitionKind,
  } = useHudTransition();

  const isFirstEntry = !isEmbeddedMonitor && railTransitionKind === 'FIRST_ENTRY';
  const isRailToRail = !isEmbeddedMonitor && railTransitionKind === 'RAIL_TO_RAIL';

  const [entranceSettled, setEntranceSettled] = useState<boolean>(
    () => isEmbeddedMonitor || railTransitionKind === 'SETTLED',
  );
  const [organizerLogoFailed, setOrganizerLogoFailed] = useState(false);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [titleScaleX, setTitleScaleX] = useState(1);

  useEffect(() => {
    if (isEmbeddedMonitor || railTransitionKind === 'SETTLED') {
      setEntranceSettled(true);
      return;
    }
    setEntranceSettled(false);
    return scheduleUnthrottledTimeout(() => {
      setEntranceSettled(true);
    }, WIPE_SETTLE_MS);
  }, [isEmbeddedMonitor, railTransitionKind]);

  useEffect(() => {
    setOrganizerLogoFailed(false);
  }, [branding.organizerLogoUrl]);

  const seasonLabel = (
    branding.tourneyPanelSeasonLabel ||
    tournament.season ||
    ''
  )
    .trim()
    .toUpperCase();

  const tournamentLabel = (
    branding.tourneyPanelTournamentLabel ||
    branding.tournamentTitle ||
    tournament.name ||
    'STAGEX'
  )
    .trim()
    .toUpperCase();

  const organizerLogoUrl = (branding.organizerLogoUrl || '').trim();
  const organizerFilter = getLogoColorFilter(branding.organizerLogoColorMode);
  const showVerticalLockup = !hideVerticalLockup && Boolean(verticalTitle?.trim());
  const trimmedSubtitle = verticalSubtitle?.trim() || '';
  const hasSubtitle = Boolean(trimmedSubtitle);
  const titleLeftPx = hasSubtitle
    ? RAIL_LEFT_INSET_PX + SUBTITLE_BADGE_HEIGHT_PX + SUBTITLE_TO_TITLE_GAP_PX
    : RAIL_LEFT_INSET_PX;

  useLayoutEffect(() => {
    if (!showVerticalLockup) {
      setTitleScaleX(1);
      return;
    }
    const measure = () => {
      const el = titleRef.current;
      if (!el) return;
      const naturalW = el.scrollWidth;
      if (naturalW > MAX_VERTICAL_TITLE_LEN_PX) {
        setTitleScaleX(MAX_VERTICAL_TITLE_LEN_PX / naturalW);
      } else {
        setTitleScaleX(1);
      }
    };
    measure();
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [showVerticalLockup, verticalTitle]);

  const activeFirstEntry = isFirstEntry && !entranceSettled;
  const activeRailCut = isRailToRail && !entranceSettled;
  const keepOuterFrameTransparent = isRailToRail && !entranceSettled;

  return (
    <div
      data-testid={testId}
      data-esl-two-zone="true"
      data-esl-transition={railTransitionKind}
      data-esl-settled={entranceSettled ? 'true' : 'false'}
      {...dataAttrs}
      className="stagex-non-hud-scene relative h-[1080px] w-[1920px] overflow-hidden bg-transparent text-[#FFFFFF] select-none"
    >
      {/* OUTER 1920px WIPE CLIPPER: animates ONLY on FIRST_ENTRY at 0px seam with Tourney Panel */}
      <div
        data-testid="esl-main-zone-wipe"
        className={`${
          activeFirstEntry ? 'animate-gpu-wipe-in-mask' : ''
        } absolute top-0 bottom-0 -left-[153px] w-[1920px] overflow-hidden`}
      >
        <div
          className={`${
            activeFirstEntry ? 'animate-gpu-wipe-in-counter' : ''
          } absolute inset-0`}
        >
          {/* FULL-BLEED PURE BLACK BACKDROP FRAME (#000000): transparent during RAIL_TO_RAIL cut so stationary outgoing scene holds margin */}
          <div
            data-testid="esl-main-zone-frame"
            style={{ border: 'none', outline: 'none', boxShadow: 'none' }}
            className={`absolute top-0 bottom-0 left-[153px] w-[1767px] ${
              keepOuterFrameTransparent ? 'bg-transparent' : 'bg-[#000000]'
            }`}
          >
            {/* LEFT MAIN ZONE: 1751 x 988px @ (16, 46), sharp 0px corners */}
            <div
              data-testid="esl-main-zone"
              style={{ borderRadius: '0px', border: 'none', outline: 'none', boxShadow: 'none' }}
              className="absolute top-[46px] right-0 bottom-[46px] left-[16px] overflow-hidden"
            >
              {/* INNER RAIL-TO-RAIL CURTAIN MASK: animates ONLY on RAIL_TO_RAIL cuts */}
              <div
                data-testid="esl-main-zone-rail-mask"
                className={`${
                  activeRailCut ? 'animate-gpu-wipe-in-mask' : ''
                } relative h-full w-full overflow-hidden`}
              >
                <div
                  data-testid="esl-main-zone-bg"
                  data-custom-scene-bg={branding.verticalRailSceneBgUrl?.trim() ? 'true' : 'false'}
                  style={buildVerticalRailSceneBgStyle(branding.verticalRailSceneBgUrl)}
                  className={`${
                    activeRailCut ? 'animate-gpu-wipe-in-counter' : ''
                  } relative h-full w-full overflow-hidden`}
                >
                  {/* Unified StageX Broadcast Scrim — keeps branding.verticalRailSceneBgUrl 100% synced and legible across every director scene */}
                  <div
                    aria-hidden="true"
                    data-testid="esl-synced-backdrop-scrim"
                    style={{
                      background:
                        'radial-gradient(ellipse 85% 75% at 50% 44%, rgba(5, 9, 20, 0.28) 0%, rgba(4, 7, 15, 0.62) 100%), linear-gradient(180deg, rgba(4, 7, 15, 0.42) 0%, rgba(4, 7, 15, 0.22) 48%, rgba(4, 7, 15, 0.56) 100%)',
                    }}
                    className="pointer-events-none absolute inset-0 z-[1]"
                  />

                  {/* Left Vertical Rotated Scene Title Lockup (Unrotated Horizontal Coordinates -> rotate(-90deg) + Legend Cap-Trim) */}
                  {showVerticalLockup && (
                    <div
                      data-testid="esl-vertical-scene-lockup"
                      className="pointer-events-none absolute inset-0 z-20"
                    >
                      {hasSubtitle && (
                        <div
                          data-testid="esl-vertical-scene-subtitle"
                          style={{
                            position: 'absolute',
                            left: `${RAIL_LEFT_INSET_PX}px`,
                            top: `calc(100% - ${RAIL_BOTTOM_OFFSET_PX}px)`,
                            transformOrigin: 'top left',
                            transform: 'rotate(-90deg)',
                            writingMode: 'horizontal-tb',
                            fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                            height: `${SUBTITLE_BADGE_HEIGHT_PX}px`,
                            width: 'auto',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '11.1px 12.7px',
                            fontSize: 'calc(26.7px * var(--stagex-hud-scale-legend, 1))',
                            fontWeight: 700,
                            lineHeight: 1,
                            letterSpacing: '10.2px',
                            backgroundColor: '#FFEE00',
                            color: '#05070B',
                            whiteSpace: 'nowrap',
                            borderRadius: '0px',
                            boxSizing: 'border-box',
                          }}
                        >
                          <span
                            className="legend-trim"
                            style={{ marginRight: '-10.2px', textTransform: 'uppercase' }}
                          >
                            {trimmedSubtitle}
                          </span>
                        </div>
                      )}

                      <h1
                        ref={titleRef}
                        data-testid="esl-vertical-scene-title"
                        className="legend-trim m-0 p-0"
                        style={{
                          position: 'absolute',
                          left: `${titleLeftPx}px`,
                          top: `calc(100% - ${RAIL_BOTTOM_OFFSET_PX}px)`,
                          transformOrigin: 'top left',
                          transform:
                            titleScaleX < 1
                              ? `rotate(-90deg) scaleX(${titleScaleX})`
                              : 'rotate(-90deg)',
                          writingMode: 'horizontal-tb',
                          fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
                          fontSize: 'calc(85.6px * var(--stagex-hud-scale-legend, 1))',
                          fontWeight: 700,
                          lineHeight: 1,
                          letterSpacing: '0.04em',
                          color: '#FFFFFF',
                          whiteSpace: 'nowrap',
                          textTransform: 'uppercase',
                        }}
                      >
                        {verticalTitle}
                      </h1>
                    </div>
                  )}

                  {/* Unboxed Scene Content Stage */}
                  <div
                    className={`relative z-10 flex h-full w-full flex-col overflow-hidden ${
                      showVerticalLockup
                        ? hasSubtitle
                          ? 'pl-[174px] pr-[28px] py-[24px]'
                          : 'pl-[130px] pr-[28px] py-[24px]'
                        : ''
                    }`}
                  >
                    {children}
                  </div>
                </div>

                {/* 1pt (1.33px) White Leading-Edge Wipe Line for RAIL_TO_RAIL across full 988px height */}
                {activeRailCut && (
                  <div
                    data-testid="rail-wipe-leading-line"
                    aria-hidden="true"
                    style={{
                      width: '1.33px',
                      backgroundColor: '#FFFFFF',
                      boxShadow: 'none',
                    }}
                    className="animate-main-zone-wipe-line-fade pointer-events-none absolute top-0 bottom-0 right-0 z-40"
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 1pt (1.33px) White Leading-Edge Wipe Line for FIRST_ENTRY across 988px Main Zone height */}
        {activeFirstEntry && (
          <div
            data-testid="rail-wipe-leading-line"
            aria-hidden="true"
            style={{
              width: '1.33px',
              backgroundColor: '#FFFFFF',
              boxShadow: 'none',
            }}
            className="animate-main-zone-wipe-line-fade pointer-events-none absolute top-[46px] bottom-[46px] right-0 z-40"
          />
        )}
      </div>

      {/* RIGHT-EDGE TOURNEY PANEL: solid #000000 seamlessly merged with frame; sweeps ONLY on FIRST_ENTRY; stationary on RAIL_TO_RAIL */}
      <aside
        data-testid={railTestId}
        style={{
          backgroundColor: '#000000',
          border: 'none',
          outline: 'none',
          boxShadow: 'none',
        }}
        className={`${
          activeFirstEntry ? 'animate-tourney-panel-sweep' : ''
        } absolute top-0 right-0 z-30 flex h-[1080px] w-[153px] flex-col items-center justify-between py-[52px]`}
      >
        {/* Top Vertical Rotated Season / Edition */}
        <div className="flex flex-1 items-start justify-center overflow-hidden pt-2">
          {seasonLabel && (
            <VerticalWarpText
              testId="tourney-panel-season"
              text={seasonLabel}
              availableHeightPx={340}
              style={{
                fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
              }}
              className="legend-trim text-[21px] font-bold uppercase leading-none tracking-[4px] text-[#FFFFFF]/85"
            />
          )}
        </div>

        {/* Middle Vertical Rotated Tournament Title */}
        <div className="my-4 flex flex-[1.4] items-center justify-center overflow-hidden">
          <VerticalWarpText
            testId="tourney-panel-tournament"
            text={tournamentLabel}
            availableHeightPx={420}
            style={{
              fontFamily: "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)",
            }}
            className="legend-trim text-[21px] font-bold uppercase leading-none tracking-[4px] text-[#FFFFFF]"
          />
        </div>

        {/* Bottom Tournament Organizer Logo (blank if empty or failed) */}
        <div
          data-testid="tourney-panel-organizer-logo"
          className="flex h-[96px] w-[108px] shrink-0 items-center justify-center overflow-hidden pb-1"
        >
          {organizerLogoUrl && !organizerLogoFailed && (
            <img
              src={organizerLogoUrl}
              alt="Tournament Organizer"
              referrerPolicy="no-referrer"
              onError={() => setOrganizerLogoFailed(true)}
              style={organizerFilter ? { filter: organizerFilter } : undefined}
              className="max-h-[82px] max-w-[96px] object-contain"
            />
          )}
        </div>
      </aside>
    </div>
  );
};

