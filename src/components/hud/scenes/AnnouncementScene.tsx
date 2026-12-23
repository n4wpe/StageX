import React, { useMemo } from 'react';
import { useStageX } from '../../../context/StageXContext';
import { sanitizeAnnouncementConfig } from '../../../utils/defaultData';
import { useHudEmbedded } from '../HudModeContext';
import { IemArenaShell } from './IemArenaShell';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Broadcast Announcement Scene

const LEGEND_FONT =
  "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

function computeAnnouncementHeadlineSize(headline: string): number {
  const len = headline.trim().length;
  if (len <= 24) return 76;
  if (len <= 40) return 64;
  if (len <= 64) return 54;
  return 44;
}

function computeAnnouncementBodyScale(body: string): {
  fontSizePx: number;
  lineHeight: number;
} {
  const len = body.trim().length;
  const lineCount = body.split('\n').length;
  if (len <= 110 && lineCount <= 2) {
    return { fontSizePx: 36, lineHeight: 1.44 };
  }
  if (len <= 220 && lineCount <= 4) {
    return { fontSizePx: 31, lineHeight: 1.46 };
  }
  if (len <= 380 && lineCount <= 6) {
    return { fontSizePx: 26, lineHeight: 1.48 };
  }
  return { fontSizePx: 22, lineHeight: 1.5 };
}

export function AnnouncementScene() {
  const { sceneSettings } = useStageX();
  const embedded = useHudEmbedded();
  const animate = !embedded;

  const announcement = useMemo(
    () => sanitizeAnnouncementConfig(sceneSettings.announcement),
    [sceneSettings.announcement],
  );

  const headlineSizePx = computeAnnouncementHeadlineSize(announcement.headline);
  const bodyScale = computeAnnouncementBodyScale(announcement.body);

  const bodyLines = announcement.body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return (
    <IemArenaShell
      testId="scene-announcement"
      verticalTitle="ANNOUNCEMENT"
      verticalSubtitle={announcement.tag || 'OFFICIAL'}
      railTestId="announcement-right-identity-strip"
    >
      <div className="stagex-announcement-wrapper flex h-full w-full items-center justify-center px-[36px]">
        <article className="flex w-full max-w-[1320px] flex-col overflow-hidden rounded-[5px] border border-white/12 bg-[#050A16]/62 backdrop-blur-[6px]">
          {/* Clean Top Gold Broadcast Rule (no thick left border cliché) */}
          <div className="h-[4px] w-full bg-[#FFEE00]" />

          <div className="flex flex-col gap-[28px] px-[56px] py-[52px]">
            <h1
              data-testid="announcement-headline"
              style={{
                fontFamily: LEGEND_FONT,
                fontSize: `calc(${headlineSizePx}px * var(--stagex-hud-scale-legend, 1))`,
                lineHeight: 1.08,
                textWrap: 'balance',
                ...(animate ? { animationDelay: '140ms' } : {}),
              }}
              className={`m-0 font-bold uppercase tracking-[0.03em] text-white ${
                animate ? 'animate-announcement-reveal' : ''
              }`}
            >
              {announcement.headline}
            </h1>

            <div
              aria-hidden="true"
              style={animate ? { animationDelay: '260ms' } : undefined}
              className={`h-[1px] w-full bg-white/15 ${animate ? 'animate-announcement-reveal' : ''}`}
            />

            <div
              data-testid="announcement-body"
              style={{
                fontFamily: LEGEND_FONT,
                fontSize: `calc(${bodyScale.fontSizePx}px * var(--stagex-hud-scale-legend, 1))`,
                lineHeight: bodyScale.lineHeight,
                ...(animate ? { animationDelay: '360ms' } : {}),
              }}
              className={`space-y-[18px] font-normal tracking-[0.015em] text-[#E2E8F0] ${
                animate ? 'animate-announcement-reveal' : ''
              }`}
            >
              {bodyLines.length > 0 ? (
                bodyLines.map((paragraph, idx) => (
                  <p key={idx} className="m-0">
                    {paragraph}
                  </p>
                ))
              ) : (
                <p className="m-0 text-white/60">—</p>
              )}
            </div>
          </div>
        </article>
      </div>
    </IemArenaShell>
  );
}
