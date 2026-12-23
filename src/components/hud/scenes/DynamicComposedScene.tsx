import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStageX } from '../../../context/StageXContext';
import type {
  DynamicDetectedMap,
  DynamicSceneBlock,
  DynamicSceneComposition,
  DynamicSceneEntity,
  TeamMetadata,
} from '../../../types/stagex';
import { resolveTeamLogoBgColor } from '../../../utils/logoColorMode';
import {
  buildDynamicCompositionKey,
  sanitizeDynamicSceneComposition,
} from '../../../utils/sceneComposerEngine';
import { PlayerAvatar } from '../../shared/PlayerAvatar';
import { SquareWarpText } from '../../shared/SquareWarpText';
import { TeamLogo } from '../../shared/TeamLogo';
import { useHudTransition } from '../HudModeContext';
import { HUD_EASE_IN, HUD_EASE_OUT } from '../../../utils/hudEasingPresets';
import { IemArenaShell } from './IemArenaShell';

interface DynamicComposedSceneProps {
  /** Optional draft composition for Control Panel live preview */
  compositionOverride?: DynamicSceneComposition;
}

const LEGEND_FONT_STACK =
  "var(--stagex-hud-font-legend, 'Legend', 'Calps Sans', ui-sans-serif, sans-serif)";

function normalizeLookup(val: string): string {
  return (val || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Geometric broadcast trophy SVG emblem (solid gold when earned, subtle hollow outline when 0).
 */
function BroadcastTrophyGlyph({
  active,
  size = 36,
  accentColor = '#FFEE00',
}: {
  active: boolean;
  size?: number;
  accentColor?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M7 4H17V10C17 12.7614 14.7614 15 12 15C9.23858 15 7 12.7614 7 10V4Z"
        fill={active ? accentColor : 'transparent'}
        stroke={active ? accentColor : 'rgba(255,255,255,0.28)'}
        strokeWidth="1.75"
      />
      <path
        d="M7 6H4.5C4.5 9 5.5 10.75 7 11M17 6H19.5C19.5 9 18.5 10.75 17 11"
        stroke={active ? accentColor : 'rgba(255,255,255,0.28)'}
        strokeWidth="1.75"
        strokeLinecap="square"
      />
      <path
        d="M12 15V19M8.5 20H15.5"
        stroke={active ? accentColor : 'rgba(255,255,255,0.28)'}
        strokeWidth="2"
        strokeLinecap="square"
      />
    </svg>
  );
}

/**
 * Highlights numbers, percentages, rankings, money figures, and trophy counts inside narrative
 * text in StageX gold (#FFEE00) so quantitative anchors pop immediately on broadcast.
 */
function HighlightedNarrativeText({ text }: { text: string }) {
  const tokens = useMemo(
    () =>
      text.split(
        /([+-]?\d+(?:\.\d+)?%|\$\d[\d,]*(?:\.\d+)?[kKmMbB]?|#\d{1,2}\b|\btop\s+\d{1,2}\b|\b(?:\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:events?|troph(?:y|ies)|titles?|majors?|championships?|clutches?|retakes?|aces?|kills?|wins?|maps?|rounds?|finals?)\b|\b\d{1,2}[-–:]\d{1,2}\b|\b\d{1,2}x\b|\b\d+\.\d+\b)/gi,
      ),
    [text],
  );
  return (
    <>
      {tokens.map((part, idx) =>
        idx % 2 === 1 ? (
          <span key={idx} className="font-bold text-[#FFEE00] tabular-nums">
            {part}
          </span>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        ),
      )}
    </>
  );
}

/**
 * Crisp angular broadcast highlight badges strip (never bubbly pills — hard broadcast geometry).
 */
function HighlightBadgesBar({ badges }: { badges: ReadonlyArray<string> }) {
  if (!badges || badges.length === 0) return null;
  return (
    <div
      data-testid="dynamic-block-highlight-badges"
      className="flex flex-wrap items-center gap-[10px]"
    >
      {badges.slice(0, 4).map((badge, idx) => (
        <div
          key={`${badge}-${idx}`}
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className={`flex items-center gap-2 rounded-[5px] px-3.5 py-1.5 text-[16px] font-bold uppercase leading-none tracking-[0.16em] tabular-nums whitespace-nowrap ${
            idx === 0
              ? 'bg-[#FFEE00] text-[#05070B]'
              : 'border border-white/22 bg-[#070E20]/90 text-white'
          }`}
        >
          {idx > 0 && <span className="h-[8px] w-[8px] shrink-0 bg-[#FFEE00]" aria-hidden="true" />}
          <span>{badge}</span>
        </div>
      ))}
    </div>
  );
}

function EntityVisualBadge({
  entity,
  teams,
  size = 96,
}: {
  entity: DynamicSceneEntity;
  teams: ReadonlyArray<TeamMetadata>;
  size?: number;
}) {
  const matchedTeam = useMemo(
    () =>
      teams.find(
        (t) =>
          normalizeLookup(t.shortName) === normalizeLookup(entity.shortName) ||
          normalizeLookup(t.name) === normalizeLookup(entity.name),
      ),
    [teams, entity.shortName, entity.name],
  );

  if (entity.kind === 'player') {
    return (
      <div
        style={{ width: size, height: size, borderColor: `${entity.accentColor}88` }}
        className="relative shrink-0 overflow-hidden rounded-[5px] border bg-[#070C18]"
      >
        <PlayerAvatar
          avatarUrl={entity.avatarUrl}
          alt={entity.name}
          className="h-full w-full"
          iconClassName="h-[58%] w-[58%] text-white/22"
        />
      </div>
    );
  }

  const bg = resolveTeamLogoBgColor(matchedTeam, entity.accentColor || '#0F172A');
  return (
    <div
      style={{ width: size, height: size, backgroundColor: bg }}
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-[5px] border border-white/18 p-2.5"
    >
      <TeamLogo
        team={{
          name: entity.name,
          shortName: entity.shortName,
          logoUrl: entity.logoUrl || matchedTeam?.logoUrl || '',
          primaryColor: entity.accentColor || matchedTeam?.primaryColor || '#FFEE00',
          logoColorMode: matchedTeam?.logoColorMode,
        }}
        fill
      />
    </div>
  );
}

/**
 * Primitive 1: Split Opposing Team/Player Header Wings
 */
function SplitEntitiesHeader({
  entityA,
  entityB,
  headlineBadge,
  teams,
  compact = false,
}: {
  entityA: DynamicSceneEntity;
  entityB: DynamicSceneEntity;
  headlineBadge?: string;
  teams: ReadonlyArray<TeamMetadata>;
  compact?: boolean;
}) {
  const tileSize = compact ? 74 : 104;
  return (
    <div
      data-testid="dynamic-block-split-entities"
      className={`grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-[24px] overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/84 ${
        compact ? 'px-[26px] py-[16px]' : 'px-[36px] py-[24px]'
      }`}
    >
      {/* Left Entity */}
      <div className="flex items-center gap-5 min-w-0">
        <EntityVisualBadge entity={entityA} teams={teams} size={tileSize} />
        <div className="min-w-0 flex-1">
          <div
            className="mb-1.5 h-[4px] w-[54px]"
            style={{ backgroundColor: entityA.accentColor }}
          />
          <SquareWarpText
            text={entityA.name.toUpperCase()}
            align="left"
            sidePaddingPx={4}
            style={{ fontFamily: LEGEND_FONT_STACK }}
            className={`${
              compact ? 'text-[36px]' : 'text-[52px]'
            } font-bold uppercase leading-none tracking-[0.03em] text-white`}
          />
          {entityA.kind === 'player' && (entityA.teamTag || entityA.role) && (
            <div className="mt-1.5 text-[15px] font-bold uppercase tracking-[0.2em] text-white/60">
              {[entityA.teamTag, entityA.role].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
      </div>

      {/* Center Contrast Marker */}
      <div className="flex flex-col items-center justify-center px-3">
        <span
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className={`${
            compact ? 'text-[28px]' : 'text-[40px]'
          } font-bold uppercase leading-none tracking-[0.12em] text-[#FFEE00]`}
        >
          VS
        </span>
        {headlineBadge && (
          <span
            style={{ fontFamily: LEGEND_FONT_STACK }}
            className="mt-2 rounded-[5px] bg-[#FFEE00] px-3 py-1 text-[14px] font-bold uppercase leading-none tracking-[0.16em] text-[#05070B] whitespace-nowrap"
          >
            {headlineBadge}
          </span>
        )}
      </div>

      {/* Right Entity */}
      <div className="flex items-center justify-end gap-5 min-w-0">
        <div className="min-w-0 flex-1">
          <div
            className="mb-1.5 ml-auto h-[4px] w-[54px]"
            style={{ backgroundColor: entityB.accentColor }}
          />
          <SquareWarpText
            text={entityB.name.toUpperCase()}
            align="right"
            sidePaddingPx={4}
            style={{ fontFamily: LEGEND_FONT_STACK }}
            className={`${
              compact ? 'text-[36px]' : 'text-[52px]'
            } font-bold uppercase leading-none tracking-[0.03em] text-white`}
          />
          {entityB.kind === 'player' && (entityB.role || entityB.teamTag) && (
            <div className="mt-1.5 text-right text-[15px] font-bold uppercase tracking-[0.2em] text-white/60">
              {[entityB.role, entityB.teamTag].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
        <EntityVisualBadge entity={entityB} teams={teams} size={tileSize} />
      </div>
    </div>
  );
}

/**
 * Primitive 2: Animated Percentage Comparison Bar (smooth GPU scaleX sweep)
 */
function AnimatedPercentageComparisonBlock({
  block,
  entityA,
  entityB,
  teams,
  barsArmed,
  embedded,
  tall = false,
}: {
  block: Extract<DynamicSceneBlock, { type: 'percentage_comparison' }>;
  entityA?: DynamicSceneEntity;
  entityB?: DynamicSceneEntity;
  teams: ReadonlyArray<TeamMetadata>;
  barsArmed: boolean;
  embedded: boolean;
  tall?: boolean;
}) {
  const colorA = block.leader === 'A' ? '#FFEE00' : entityA?.accentColor || '#94A3B8';
  const colorB = block.leader === 'B' ? '#FFEE00' : entityB?.accentColor || '#38BDF8';
  const scaleA = barsArmed ? Math.max(0.04, block.percentA / 100) : 0;
  const scaleB = barsArmed ? Math.max(0.04, block.percentB / 100) : 0;

  return (
    <div
      data-testid="dynamic-block-percentage-comparison"
      className={`flex flex-col justify-center gap-4 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 ${
        tall ? 'px-[38px] py-[30px]' : 'px-[32px] py-[22px]'
      }`}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-6">
        <div>
          <div className="flex items-center gap-2.5">
            {entityA && <EntityVisualBadge entity={entityA} teams={teams} size={30} />}
            <span className="text-[14px] font-bold uppercase tracking-[0.18em] text-white/65">
              {entityA?.shortName || 'TEAM A'}
            </span>
          </div>
          <div
            style={{ fontFamily: LEGEND_FONT_STACK }}
            className={`mt-1.5 ${
              tall ? 'text-[88px]' : 'text-[66px]'
            } font-bold leading-none tabular-nums ${
              block.leader === 'A' ? 'text-[#FFEE00]' : 'text-white'
            }`}
          >
            {block.valueA}
          </div>
        </div>

        <div className="flex flex-col items-center pb-1.5 text-center">
          <SquareWarpText
            text={block.label.toUpperCase()}
            align="center"
            sidePaddingPx={6}
            style={{ fontFamily: LEGEND_FONT_STACK }}
            className="text-[24px] font-bold uppercase leading-none tracking-[0.16em] text-white"
          />
          {block.deltaLabel && (
            <span className="mt-2 rounded-[5px] bg-[#FFEE00] px-3 py-1 text-[13px] font-bold uppercase leading-none tracking-[0.16em] text-[#05070B] tabular-nums whitespace-nowrap">
              {block.deltaLabel}
            </span>
          )}
        </div>

        <div className="text-right">
          <div className="flex items-center justify-end gap-2.5">
            <span className="text-[14px] font-bold uppercase tracking-[0.18em] text-white/65">
              {entityB?.shortName || 'TEAM B'}
            </span>
            {entityB && <EntityVisualBadge entity={entityB} teams={teams} size={30} />}
          </div>
          <div
            style={{ fontFamily: LEGEND_FONT_STACK }}
            className={`mt-1.5 ${
              tall ? 'text-[88px]' : 'text-[66px]'
            } font-bold leading-none tabular-nums ${
              block.leader === 'B' ? 'text-[#FFEE00]' : 'text-white'
            }`}
          >
            {block.valueB}
          </div>
        </div>
      </div>

      {/* Dual Animated 0..100% Scale Bars with 50% Midline Tick */}
      <div className="grid grid-cols-2 gap-[12px]">
        <div className="relative h-[18px] w-full overflow-hidden rounded-[5px] bg-white/10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/2 w-[1px] bg-white/18 z-10"
          />
          <div
            style={{
              backgroundColor: colorA,
              transform: `scaleX(${scaleA})`,
              transformOrigin: 'left center',
              transition: embedded
                ? 'none'
                : `transform 750ms ${HUD_EASE_OUT}`,
            }}
            className="h-full w-full"
          />
        </div>
        <div className="relative h-[18px] w-full overflow-hidden rounded-[5px] bg-white/10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/2 w-[1px] bg-white/18 z-10"
          />
          <div
            style={{
              backgroundColor: colorB,
              transform: `scaleX(${scaleB})`,
              transformOrigin: 'right center',
              transition: embedded
                ? 'none'
                : `transform 750ms ${HUD_EASE_OUT}`,
            }}
            className="h-full w-full"
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Primitive 3: Trophy / Event Milestone Counter (Head-to-Head or Solo)
 */
function TrophyCounterBlock({
  block,
  entityA,
  entityB,
}: {
  block: Extract<DynamicSceneBlock, { type: 'trophy_counter' }>;
  entityA?: DynamicSceneEntity;
  entityB?: DynamicSceneEntity;
}) {
  const isDual = block.countB !== undefined;

  const renderTrophyIcons = (count: number, align: 'left' | 'right', highlight: boolean) => {
    const capped = Math.min(Math.max(count, 0), 8);
    if (capped === 0) {
      return (
        <div className={`flex items-center gap-2 ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
          <BroadcastTrophyGlyph active={false} size={34} />
          <span className="text-[14px] font-bold uppercase tracking-[0.16em] text-white/40">
            NO {block.unitLabel}S
          </span>
        </div>
      );
    }
    return (
      <div
        className={`flex flex-wrap items-center gap-2 ${
          align === 'right' ? 'justify-end' : 'justify-start'
        }`}
      >
        {Array.from({ length: capped }).map((_, idx) => (
          <BroadcastTrophyGlyph
            key={idx}
            active
            size={36}
            accentColor={highlight ? '#FFEE00' : '#FFFFFF'}
          />
        ))}
        {count > 8 && (
          <span
            style={{ fontFamily: LEGEND_FONT_STACK }}
            className="text-[22px] font-bold text-[#FFEE00] tabular-nums"
          >
            +{count - 8}
          </span>
        )}
      </div>
    );
  };

  if (!isDual) {
    return (
      <div
        data-testid="dynamic-block-trophy-counter"
        className="flex items-center justify-between gap-6 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[32px] py-[22px]"
      >
        <div>
          <div className="flex items-center gap-2.5">
            {block.entityName && (
              <span
                style={{ fontFamily: LEGEND_FONT_STACK }}
                className="rounded-[5px] bg-[#FFEE00] px-2.5 py-0.5 text-[13px] font-bold uppercase leading-none tracking-[0.16em] text-[#05070B]"
              >
                {block.entityName}
              </span>
            )}
            <span className="text-[16px] font-bold uppercase tracking-[0.18em] text-white/70">
              {block.label}
            </span>
          </div>
          <div className="mt-3">{renderTrophyIcons(block.countA, 'left', true)}</div>
        </div>
        <div
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className="text-[82px] font-bold leading-none tabular-nums text-[#FFEE00]"
        >
          {block.displayA}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="dynamic-block-trophy-counter"
      className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-6 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[32px] py-[22px]"
    >
      {/* Left Trophy Counter */}
      <div className="flex items-center justify-between gap-5">
        <div className="flex flex-col gap-2">
          <span className="text-[14px] font-bold uppercase tracking-[0.18em] text-white/60">
            {entityA?.shortName || 'TEAM A'}
          </span>
          {renderTrophyIcons(block.countA, 'left', block.leader === 'A')}
        </div>
        <span
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className={`text-[76px] font-bold leading-none tabular-nums ${
            block.leader === 'A'
              ? 'text-[#FFEE00]'
              : block.countA === 0
                ? 'text-white/40'
                : 'text-white'
          }`}
        >
          {block.displayA}
        </span>
      </div>

      {/* Center Milestone Label */}
      <div className="flex flex-col items-center border-x border-white/15 px-7 py-2 text-center">
        <SquareWarpText
          text={block.label.toUpperCase()}
          align="center"
          sidePaddingPx={4}
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className="text-[24px] font-bold uppercase leading-none tracking-[0.16em] text-white"
        />
      </div>

      {/* Right Trophy Counter */}
      <div className="flex items-center justify-between gap-5">
        <span
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className={`text-[76px] font-bold leading-none tabular-nums ${
            block.leader === 'B'
              ? 'text-[#FFEE00]'
              : (block.countB ?? 0) === 0
                ? 'text-white/40'
                : 'text-white'
          }`}
        >
          {block.displayB}
        </span>
        <div className="flex flex-col items-end gap-2">
          <span className="text-[14px] font-bold uppercase tracking-[0.18em] text-white/60">
            {entityB?.shortName || 'TEAM B'}
          </span>
          {renderTrophyIcons(block.countB ?? 0, 'right', block.leader === 'B')}
        </div>
      </div>
    </div>
  );
}

/**
 * Primitive 4: Generic Head-to-Head Metric Comparison Row
 */
function MetricComparisonBlock({
  block,
  entityA,
  entityB,
}: {
  block: Extract<DynamicSceneBlock, { type: 'metric_comparison' }>;
  entityA?: DynamicSceneEntity;
  entityB?: DynamicSceneEntity;
}) {
  return (
    <div
      data-testid="dynamic-block-metric-comparison"
      className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-6 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[32px] py-[20px]"
    >
      <div className="flex items-baseline gap-4">
        <span
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className={`text-[62px] font-bold leading-none tabular-nums ${
            block.leader === 'A' ? 'text-[#FFEE00]' : 'text-white'
          }`}
        >
          {block.valueA}
        </span>
        <span className="text-[15px] font-bold uppercase tracking-[0.18em] text-white/55">
          {entityA?.shortName}
        </span>
      </div>

      <div className="flex flex-col items-center text-center">
        <SquareWarpText
          text={block.label.toUpperCase()}
          align="center"
          sidePaddingPx={4}
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className="text-[22px] font-bold uppercase leading-none tracking-[0.16em] text-white/85"
        />
        {block.deltaLabel && (
          <span className="mt-1.5 rounded-[5px] border border-white/15 bg-white/10 px-2.5 py-0.5 text-[13px] font-bold uppercase tracking-[0.16em] text-[#FFEE00] tabular-nums">
            {block.deltaLabel}
          </span>
        )}
      </div>

      <div className="flex items-baseline justify-end gap-4">
        <span className="text-[15px] font-bold uppercase tracking-[0.18em] text-white/55">
          {entityB?.shortName}
        </span>
        <span
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className={`text-[62px] font-bold leading-none tabular-nums ${
            block.leader === 'B' ? 'text-[#FFEE00]' : 'text-white'
          }`}
        >
          {block.valueB}
        </span>
      </div>
    </div>
  );
}

/**
 * Primitive 5: Oversized Hero Stat Typography Card (with animated percentage bar when percentFill is set)
 */
function HeroStatBlock({
  block,
  barsArmed,
  embedded,
  monument = false,
}: {
  block: Extract<DynamicSceneBlock, { type: 'hero_stat' }>;
  barsArmed: boolean;
  embedded: boolean;
  monument?: boolean;
}) {
  const fillScale =
    block.percentFill !== undefined
      ? barsArmed
        ? Math.max(0.04, block.percentFill / 100)
        : 0
      : null;

  const isLongWord = block.value.length > 8;

  return (
    <div
      data-testid="dynamic-block-hero-stat"
      className="relative flex flex-col justify-between overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[30px] py-[24px]"
    >
      {/* Top Broadcast Accent Strip */}
      <div
        aria-hidden="true"
        style={{ backgroundColor: block.accentColor || '#FFEE00' }}
        className="absolute inset-x-0 top-0 h-[4px]"
      />

      <div className="flex items-center justify-between gap-3">
        <SquareWarpText
          text={block.label.toUpperCase()}
          align="left"
          sidePaddingPx={4}
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className="text-[21px] font-bold uppercase leading-none tracking-[0.16em] text-white/80"
        />
        {(block.entityName || block.sublabel) && (
          <span
            style={{ fontFamily: LEGEND_FONT_STACK }}
            className="rounded-[5px] border border-white/18 bg-white/8 px-2.5 py-0.5 text-[13px] font-bold uppercase tracking-[0.16em] text-[#FFEE00] whitespace-nowrap"
          >
            {block.entityName || block.sublabel}
          </span>
        )}
      </div>

      <div
        style={{
          fontFamily: LEGEND_FONT_STACK,
          color: block.accentColor || '#FFEE00',
        }}
        className={`my-3 ${
          monument
            ? isLongWord
              ? 'text-[76px]'
              : 'text-[116px]'
            : isLongWord
              ? 'text-[54px]'
              : 'text-[84px]'
        } font-bold leading-none tabular-nums`}
      >
        <SquareWarpText
          text={block.value.toUpperCase()}
          align="left"
          sidePaddingPx={2}
          style={{ fontFamily: LEGEND_FONT_STACK, color: block.accentColor || '#FFEE00' }}
          className="leading-none font-bold uppercase tabular-nums"
        />
      </div>

      {fillScale !== null ? (
        <div className="space-y-1.5">
          <div className="relative h-[14px] w-full overflow-hidden rounded-[5px] bg-white/12">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-1/2 w-[1px] bg-white/20 z-10"
            />
            <div
              style={{
                backgroundColor: block.accentColor || '#FFEE00',
                transform: `scaleX(${fillScale})`,
                transformOrigin: 'left center',
                transition: embedded
                  ? 'none'
                  : `transform 750ms ${HUD_EASE_OUT}`,
              }}
              className="h-full w-full"
            />
          </div>
          <div className="flex justify-between text-[11px] font-bold uppercase tracking-[0.16em] text-white/40 tabular-nums">
            <span>0%</span>
            <span>50%</span>
            <span>100%</span>
          </div>
        </div>
      ) : (
        block.sublabel &&
        block.entityName && (
          <div className="text-[13px] font-bold uppercase tracking-[0.18em] text-white/45">
            {block.sublabel}
          </div>
        )
      )}
    </div>
  );
}

/**
 * Primitive 6: Detected Map Artwork Banner Strip
 */
function MapStripBlock({ maps }: { maps: DynamicDetectedMap[] }) {
  return (
    <div
      data-testid="dynamic-block-map-strip"
      className="grid gap-[16px]"
      style={{ gridTemplateColumns: `repeat(${Math.min(maps.length, 3)}, minmax(0, 1fr))` }}
    >
      {maps.map((map) => (
        <div
          key={map.name}
          className="relative flex h-[104px] items-center justify-between overflow-hidden rounded-[5px] border border-white/15 bg-[#050914] px-7"
        >
          <img
            src={map.thumbnailUrl}
            alt={map.displayName}
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-44"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(5,9,20,0.92) 0%, rgba(5,9,20,0.5) 60%, rgba(5,9,20,0.88) 100%)',
            }}
          />
          <div className="relative z-10">
            <SquareWarpText
              text={map.displayName}
              align="left"
              sidePaddingPx={4}
              style={{ fontFamily: LEGEND_FONT_STACK }}
              className="text-[42px] font-bold uppercase leading-none tracking-[0.05em] text-white"
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function MajorTrophiesBlock({
  block,
}: {
  block: Extract<DynamicSceneBlock, { type: 'major_trophies' }>;
}) {
  return (
    <div
      data-testid="dynamic-block-major-trophies"
      className="space-y-4 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/88 px-[34px] py-[22px]"
    >
      <div className="flex items-center justify-between">
        <span
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className="rounded-[5px] bg-[#FFEE00] px-3.5 py-1 text-[14px] font-bold uppercase tracking-[0.18em] text-[#05070B]"
        >
          TROPHIES
        </span>
        {block.entityName && (
          <span className="text-[14px] font-bold uppercase tracking-[0.18em] text-[#FFEE00]">
            {block.entityName}
          </span>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {block.trophies.map((tr, idx) => (
          <div key={idx} className="flex items-center gap-4 rounded-[5px] border border-white/12 bg-white/5 p-3.5">
            <BroadcastTrophyGlyph
              active
              size={44}
              accentColor={tr.tier === 'major' ? '#FFEE00' : '#38BDF8'}
            />
            <div>
              <div className="text-[12px] font-bold uppercase tracking-[0.16em] text-[#FFEE00]">
                {tr.tier.toUpperCase()} · {tr.year || '2026'}
              </div>
              <div
                style={{ fontFamily: LEGEND_FONT_STACK }}
                className="text-[20px] font-bold uppercase text-white"
              >
                {tr.title} ({tr.count}x)
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EventsAttendedBlock({
  block,
}: {
  block: Extract<DynamicSceneBlock, { type: 'events_attended' }>;
}) {
  return (
    <div
      data-testid="dynamic-block-events-attended"
      className="flex items-center justify-between gap-6 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/88 px-[34px] py-[20px]"
    >
      <div>
        <div className="text-[13px] font-bold uppercase tracking-[0.18em] text-white/60">
          EVENTS ({block.eventsAttended.period || '2026'})
        </div>
        <div className="flex flex-wrap gap-2 mt-2">
          {block.eventsAttended.eventNames.map((ev, i) => (
            <span
              key={i}
              className="rounded-[5px] border border-white/18 bg-white/10 px-3 py-1 text-[13px] font-bold uppercase tracking-[0.16em] text-white"
            >
              {ev}
            </span>
          ))}
        </div>
      </div>
      <div
        style={{ fontFamily: LEGEND_FONT_STACK }}
        className="text-[64px] font-bold text-[#FFEE00] tabular-nums"
      >
        {block.eventsAttended.count}
      </div>
    </div>
  );
}

function AccoladesBlock({ block }: { block: Extract<DynamicSceneBlock, { type: 'accolades' }> }) {
  return (
    <div
      data-testid="dynamic-block-accolades"
      className="space-y-3 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/88 px-[34px] py-[22px]"
    >
      <div
        style={{ fontFamily: LEGEND_FONT_STACK }}
        className="text-[16px] font-bold uppercase tracking-[0.18em] text-[#FFEE00]"
      >
        ACCOLADES
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {block.accolades.map((acc, idx) => (
          <div key={idx} className="flex items-center justify-between rounded-[5px] border border-white/12 bg-white/5 p-3">
            <span className="text-[14px] font-bold uppercase tracking-[0.16em] text-white/80">
              {acc.label}
            </span>
            <span
              style={{ fontFamily: LEGEND_FONT_STACK }}
              className="text-[26px] font-bold text-[#FFEE00] tabular-nums"
            >
              {acc.count}x
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Primitive 7: Broadcast Narrative Callout Banner
 */
function NarrativeCalloutBlock({
  block,
  large = false,
}: {
  block: Extract<DynamicSceneBlock, { type: 'narrative_callout' }>;
  large?: boolean;
}) {
  return (
    <div
      data-testid="dynamic-block-narrative-callout"
      className={`overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/88 ${
        large ? 'px-[40px] py-[30px]' : 'px-[34px] py-[20px]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <span
          style={{ fontFamily: LEGEND_FONT_STACK }}
          className="rounded-[5px] bg-[#FFEE00] px-3.5 py-1 text-[15px] font-bold uppercase leading-none tracking-[0.18em] text-[#05070B]"
        >
          {block.eyebrow}
        </span>
        {block.highlights.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            {block.highlights.map((h, i) => (
              <span
                key={i}
                style={{ fontFamily: LEGEND_FONT_STACK }}
                className="rounded-[5px] border border-white/18 bg-white/8 px-2.5 py-1 text-[15px] font-bold uppercase leading-none tracking-[0.14em] text-[#FFEE00] tabular-nums"
              >
                {h}
              </span>
            ))}
          </div>
        )}
      </div>
      <p
        className={`${
          large ? 'text-[28px] leading-[1.38]' : 'text-[22px] leading-[1.36]'
        } font-medium text-white/92`}
      >
        <HighlightedNarrativeText text={block.text} />
      </p>
    </div>
  );
}

function DynamicStageBody({
  composition,
  teams,
  barsArmed,
  embedded,
}: {
  composition: DynamicSceneComposition;
  teams: ReadonlyArray<TeamMetadata>;
  barsArmed: boolean;
  embedded: boolean;
}) {
  const entityA = composition.entities[0];
  const entityB = composition.entities[1];
  const badges = composition.highlightBadges ?? [];

  const splitBlock = composition.blocks.find(
    (b): b is Extract<DynamicSceneBlock, { type: 'split_entities' }> => b.type === 'split_entities',
  );
  const spotlightBlock = composition.blocks.find(
    (b): b is Extract<DynamicSceneBlock, { type: 'entity_spotlight' }> =>
      b.type === 'entity_spotlight',
  );
  const pctBlocks = composition.blocks.filter(
    (b): b is Extract<DynamicSceneBlock, { type: 'percentage_comparison' }> =>
      b.type === 'percentage_comparison',
  );
  const trophyBlocks = composition.blocks.filter(
    (b): b is Extract<DynamicSceneBlock, { type: 'trophy_counter' }> => b.type === 'trophy_counter',
  );
  const metricCompBlocks = composition.blocks.filter(
    (b): b is Extract<DynamicSceneBlock, { type: 'metric_comparison' }> =>
      b.type === 'metric_comparison',
  );
  const rawHeroStatBlocks = composition.blocks.filter(
    (b): b is Extract<DynamicSceneBlock, { type: 'hero_stat' }> => b.type === 'hero_stat',
  );
  const majorTrophyBlocks = composition.blocks.filter(
    (b): b is Extract<DynamicSceneBlock, { type: 'major_trophies' }> => b.type === 'major_trophies',
  );
  const eventsAttendedBlocks = composition.blocks.filter(
    (b): b is Extract<DynamicSceneBlock, { type: 'events_attended' }> => b.type === 'events_attended',
  );
  const accoladesBlocks = composition.blocks.filter(
    (b): b is Extract<DynamicSceneBlock, { type: 'accolades' }> => b.type === 'accolades',
  );
  const mapBlock = composition.blocks.find(
    (b): b is Extract<DynamicSceneBlock, { type: 'map_strip' }> => b.type === 'map_strip',
  );
  const narrativeBlock = composition.blocks.find(
    (b): b is Extract<DynamicSceneBlock, { type: 'narrative_callout' }> =>
      b.type === 'narrative_callout',
  );

  // Defense-in-depth: guarantee visual graphic stat modules even if a legacy payload arrives with none
  const heroStatBlocks: Array<Extract<DynamicSceneBlock, { type: 'hero_stat' }>> =
    pctBlocks.length === 0 &&
    trophyBlocks.length === 0 &&
    metricCompBlocks.length === 0 &&
    rawHeroStatBlocks.length === 0
      ? [
          {
            id: 'blk-runtime-hero-1',
            type: 'hero_stat',
            label: 'BROADCAST FOCUS',
            value: badges[0] || composition.subtitle || 'LIVE DESK',
            sublabel: composition.title,
            accentColor: '#FFEE00',
          },
          {
            id: 'blk-runtime-hero-2',
            type: 'hero_stat',
            label: 'KEY ANGLE',
            value: badges[1] || 'MATCH INSIGHT',
            sublabel: 'STAGEX GRAPHIC',
            accentColor: '#38BDF8',
          },
        ]
      : rawHeroStatBlocks;

  // 1. EDITORIAL_MAGAZINE: Asymmetric 2-column Tier-1 feature layout (NO duplicate title heading since IemArenaShell renders verticalTitle)
  if (composition.layoutStyle === 'EDITORIAL_MAGAZINE') {
    const rightModules = [
      ...majorTrophyBlocks.map((b) => <MajorTrophiesBlock key={b.id} block={b} />),
      ...eventsAttendedBlocks.map((b) => <EventsAttendedBlock key={b.id} block={b} />),
      ...accoladesBlocks.map((b) => <AccoladesBlock key={b.id} block={b} />),
      ...pctBlocks.map((b) => (
        <AnimatedPercentageComparisonBlock
          key={b.id}
          block={b}
          entityA={entityA}
          entityB={entityB}
          teams={teams}
          barsArmed={barsArmed}
          embedded={embedded}
        />
      )),
      ...trophyBlocks.map((b) => (
        <TrophyCounterBlock key={b.id} block={b} entityA={entityA} entityB={entityB} />
      )),
      ...metricCompBlocks.map((b) => (
        <MetricComparisonBlock key={b.id} block={b} entityA={entityA} entityB={entityB} />
      )),
      ...heroStatBlocks.map((b) => (
        <HeroStatBlock key={b.id} block={b} barsArmed={barsArmed} embedded={embedded} />
      )),
    ];

    return (
      // TODO: Insert Mockplus SVG/CSS layout here
      <div
        data-testid="dynamic-layout-editorial-magazine"
        className="grid h-full w-full grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-stretch gap-[26px]"
      >
        {/* Left Editorial Thesis, Highlight Badges & Entity Identity Column */}
        <div className="flex flex-col justify-between gap-[20px] min-w-0">
          <div className="flex flex-1 flex-col justify-between overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[36px] py-[32px]">
            <div>
              <div className="mb-4 flex flex-wrap items-center gap-2.5">
                <div
                  style={{ fontFamily: LEGEND_FONT_STACK }}
                  className="inline-block rounded-[5px] bg-[#FFEE00] px-4 py-1.5 text-[16px] font-bold uppercase leading-none tracking-[0.2em] text-[#05070B]"
                >
                  {composition.subtitle || 'BROADCAST FEATURE'}
                </div>
              </div>
              {badges.length > 0 && (
                <div className="mt-2">
                  <HighlightBadgesBar badges={badges} />
                </div>
              )}
              {composition.context && (
                <p className="mt-5 border-t border-white/12 pt-5 text-[25px] font-medium leading-[1.4] text-white/92">
                  <HighlightedNarrativeText text={composition.context} />
                </p>
              )}
            </div>

            {/* Entity Crest / Portrait Strip */}
            {composition.entities.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center gap-5 border-t border-white/12 pt-5">
                {composition.entities.slice(0, 2).map((ent) => (
                  <div key={ent.id} className="flex items-center gap-3.5">
                    <EntityVisualBadge entity={ent} teams={teams} size={74} />
                    <div
                      style={{ fontFamily: LEGEND_FONT_STACK }}
                      className="text-[30px] font-bold uppercase leading-none text-white"
                    >
                      {ent.name}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {mapBlock && <MapStripBlock maps={mapBlock.maps} />}
        </div>

        {/* Right Stacked Visual Data Modules (Guaranteed non-empty) */}
        <div className="flex flex-col justify-center gap-[18px] min-w-0">
          {rightModules}
        </div>
      </div>
    );
  }

  // 2. HERO_MONUMENT: Giant headline stat centerpiece framed by entity anchors & highlight badges
  if (composition.layoutStyle === 'HERO_MONUMENT') {
    const primaryPct = pctBlocks[0];
    const primaryHero = !primaryPct ? heroStatBlocks[0] : undefined;
    const remainingHeroBlocks = primaryHero ? heroStatBlocks.slice(1) : heroStatBlocks;

    return (
      // TODO: Insert Mockplus SVG/CSS layout here
      <div
        data-testid="dynamic-layout-hero-monument"
        className="flex h-full w-full flex-col justify-between gap-[18px]"
      >
        {splitBlock ? (
          <SplitEntitiesHeader
            entityA={splitBlock.entityA}
            entityB={splitBlock.entityB}
            headlineBadge={splitBlock.headlineBadge}
            teams={teams}
            compact
          />
        ) : spotlightBlock ? (
          <div className="flex items-center justify-between gap-6 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[34px] py-[18px]">
            <div className="flex items-center gap-5 min-w-0">
              <EntityVisualBadge entity={spotlightBlock.entity} teams={teams} size={78} />
              <div className="min-w-0">
                <SquareWarpText
                  text={spotlightBlock.entity.name.toUpperCase()}
                  align="left"
                  sidePaddingPx={4}
                  style={{ fontFamily: LEGEND_FONT_STACK }}
                  className="text-[46px] font-bold uppercase leading-none text-white"
                />
                <div className="mt-1 text-[16px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]">
                  {composition.subtitle || 'PLAYER SPOTLIGHT'}
                </div>
              </div>
            </div>
            <HighlightBadgesBar badges={badges.slice(0, 2)} />
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[34px] py-[18px]">
            <div className="text-[15px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]">
              {composition.subtitle || 'BROADCAST MONUMENT'}
            </div>
            <HighlightBadgesBar badges={badges} />
          </div>
        )}

        {/* Giant Center Monument */}
        <div className="flex flex-1 flex-col justify-center gap-[16px] min-h-0">
          {primaryPct ? (
            <AnimatedPercentageComparisonBlock
              block={primaryPct}
              entityA={entityA}
              entityB={entityB}
              teams={teams}
              barsArmed={barsArmed}
              embedded={embedded}
              tall
            />
          ) : primaryHero ? (
            <HeroStatBlock
              block={primaryHero}
              barsArmed={barsArmed}
              embedded={embedded}
              monument
            />
          ) : null}

          {/* Secondary visual modules */}
          <div className="grid grid-cols-1 gap-[16px]">
            {majorTrophyBlocks.map((b) => (
              <MajorTrophiesBlock key={b.id} block={b} />
            ))}
            {eventsAttendedBlocks.map((b) => (
              <EventsAttendedBlock key={b.id} block={b} />
            ))}
            {accoladesBlocks.map((b) => (
              <AccoladesBlock key={b.id} block={b} />
            ))}
            {pctBlocks.slice(1).map((b) => (
              <AnimatedPercentageComparisonBlock
                key={b.id}
                block={b}
                entityA={entityA}
                entityB={entityB}
                teams={teams}
                barsArmed={barsArmed}
                embedded={embedded}
              />
            ))}
            {trophyBlocks.map((b) => (
              <TrophyCounterBlock key={b.id} block={b} entityA={entityA} entityB={entityB} />
            ))}
            {metricCompBlocks.map((b) => (
              <MetricComparisonBlock key={b.id} block={b} entityA={entityA} entityB={entityB} />
            ))}
            {remainingHeroBlocks.length > 0 && (
              <div
                className="grid gap-[16px]"
                style={{
                  gridTemplateColumns: `repeat(${Math.min(remainingHeroBlocks.length, 3)}, minmax(0, 1fr))`,
                }}
              >
                {remainingHeroBlocks.map((b) => (
                  <HeroStatBlock
                    key={b.id}
                    block={b}
                    barsArmed={barsArmed}
                    embedded={embedded}
                  />
                ))}
              </div>
            )}
            {mapBlock && <MapStripBlock maps={mapBlock.maps} />}
          </div>
        </div>

        {narrativeBlock && <NarrativeCalloutBlock block={narrativeBlock} />}
      </div>
    );
  }

  // 3. DATA_MATRIX: Modular telemetry grid board
  if (composition.layoutStyle === 'DATA_MATRIX') {
    const gridItems = [
      ...majorTrophyBlocks.map((b) => <MajorTrophiesBlock key={b.id} block={b} />),
      ...eventsAttendedBlocks.map((b) => <EventsAttendedBlock key={b.id} block={b} />),
      ...accoladesBlocks.map((b) => <AccoladesBlock key={b.id} block={b} />),
      ...pctBlocks.map((b) => (
        <AnimatedPercentageComparisonBlock
          key={b.id}
          block={b}
          entityA={entityA}
          entityB={entityB}
          teams={teams}
          barsArmed={barsArmed}
          embedded={embedded}
        />
      )),
      ...trophyBlocks.map((b) => (
        <TrophyCounterBlock key={b.id} block={b} entityA={entityA} entityB={entityB} />
      )),
      ...metricCompBlocks.map((b) => (
        <MetricComparisonBlock key={b.id} block={b} entityA={entityA} entityB={entityB} />
      )),
      ...heroStatBlocks.map((b) => (
        <HeroStatBlock key={b.id} block={b} barsArmed={barsArmed} embedded={embedded} />
      )),
    ];

    return (
      // TODO: Insert Mockplus SVG/CSS layout here
      <div
        data-testid="dynamic-layout-data-matrix"
        className="flex h-full w-full flex-col justify-between gap-[18px]"
      >
        {/* Compact Top Bar with Logos & Highlight Badges */}
        <div className="flex flex-col gap-3 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[34px] py-[18px]">
          <div className="flex items-center justify-between gap-6">
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]">
                {composition.subtitle || 'TELEMETRY BREAKDOWN'}
              </div>
            </div>

            {composition.entities.length > 0 && (
              <div className="flex shrink-0 items-center gap-4">
                {composition.entities.slice(0, 2).map((ent, idx) => (
                  <React.Fragment key={ent.id}>
                    {idx === 1 && (
                      <span
                        style={{ fontFamily: LEGEND_FONT_STACK }}
                        className="text-[24px] font-bold text-[#FFEE00]"
                      >
                        VS
                      </span>
                    )}
                    <div className="flex items-center gap-3">
                      <EntityVisualBadge entity={ent} teams={teams} size={60} />
                      <span
                        style={{ fontFamily: LEGEND_FONT_STACK }}
                        className="text-[28px] font-bold uppercase text-white"
                      >
                        {ent.shortName}
                      </span>
                    </div>
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
          <HighlightBadgesBar badges={badges} />
        </div>

        {/* Modular 2-Column Data Grid */}
        <div
          className="grid flex-1 gap-[18px] min-h-0"
          style={{
            gridTemplateColumns:
              gridItems.length === 1 ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))',
          }}
        >
          {gridItems}
        </div>

        {mapBlock && <MapStripBlock maps={mapBlock.maps} />}
        {narrativeBlock && <NarrativeCalloutBlock block={narrativeBlock} />}
      </div>
    );
  }

  // 4. Default: SPLIT_CONTRAST — Full Broadcast Contrast Deck
  return (
    // TODO: Insert Mockplus SVG/CSS layout here
    <div
      data-testid="dynamic-layout-split-contrast"
      className="flex h-full w-full flex-col justify-between gap-[18px]"
    >
      {splitBlock ? (
        <SplitEntitiesHeader
          entityA={splitBlock.entityA}
          entityB={splitBlock.entityB}
          headlineBadge={splitBlock.headlineBadge}
          teams={teams}
        />
      ) : spotlightBlock ? (
        <div className="flex items-center justify-between gap-6 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[36px] py-[22px]">
          <div className="flex items-center gap-6 min-w-0">
            <EntityVisualBadge entity={spotlightBlock.entity} teams={teams} size={96} />
            <div className="min-w-0">
              <div className="text-[15px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]">
                {spotlightBlock.entity.kind === 'player'
                  ? [spotlightBlock.entity.teamTag, spotlightBlock.entity.role]
                      .filter(Boolean)
                      .join(' · ') || 'PLAYER SPOTLIGHT'
                  : 'TEAM SPOTLIGHT'}
              </div>
              <SquareWarpText
                text={spotlightBlock.entity.name.toUpperCase()}
                align="left"
                sidePaddingPx={4}
                style={{ fontFamily: LEGEND_FONT_STACK }}
                className="mt-1 text-[54px] font-bold uppercase leading-none text-white"
              />
            </div>
          </div>
          <HighlightBadgesBar badges={badges.slice(0, 2)} />
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[5px] border border-white/15 bg-[#050914]/86 px-[34px] py-[20px]">
          <div>
            <div className="text-[14px] font-bold uppercase tracking-[0.2em] text-[#FFEE00]">
              {composition.subtitle || 'BROADCAST STORYLINE'}
            </div>
          </div>
          <HighlightBadgesBar badges={badges} />
        </div>
      )}

      <div className="flex flex-1 flex-col justify-center gap-[16px] min-h-0">
        {majorTrophyBlocks.map((b) => (
          <MajorTrophiesBlock key={b.id} block={b} />
        ))}
        {eventsAttendedBlocks.map((b) => (
          <EventsAttendedBlock key={b.id} block={b} />
        ))}
        {accoladesBlocks.map((b) => (
          <AccoladesBlock key={b.id} block={b} />
        ))}
        {pctBlocks.map((b) => (
          <AnimatedPercentageComparisonBlock
            key={b.id}
            block={b}
            entityA={entityA}
            entityB={entityB}
            teams={teams}
            barsArmed={barsArmed}
            embedded={embedded}
          />
        ))}

        {trophyBlocks.map((b) => (
          <TrophyCounterBlock key={b.id} block={b} entityA={entityA} entityB={entityB} />
        ))}

        {metricCompBlocks.map((b) => (
          <MetricComparisonBlock key={b.id} block={b} entityA={entityA} entityB={entityB} />
        ))}

        {heroStatBlocks.length > 0 && (
          <div
            className="grid gap-[16px]"
            style={{
              gridTemplateColumns: `repeat(${Math.min(heroStatBlocks.length, 3)}, minmax(0, 1fr))`,
            }}
          >
            {heroStatBlocks.map((b) => (
              <HeroStatBlock key={b.id} block={b} barsArmed={barsArmed} embedded={embedded} />
            ))}
          </div>
        )}

        {mapBlock && <MapStripBlock maps={mapBlock.maps} />}
      </div>

      {narrativeBlock && <NarrativeCalloutBlock block={narrativeBlock} />}
    </div>
  );
}

const CROSS_TRANSITION_MS = 520;

export function DynamicComposedScene({ compositionOverride }: DynamicComposedSceneProps) {
  const { sceneSettings, teams } = useStageX();
  const { embedded } = useHudTransition();

  const incomingComposition = useMemo(
    () => sanitizeDynamicSceneComposition(compositionOverride ?? sceneSettings.dynamicScene),
    [compositionOverride, sceneSettings.dynamicScene],
  );
  const incomingKey = useMemo(
    () => buildDynamicCompositionKey(incomingComposition),
    [incomingComposition],
  );

  const [displayed, setDisplayed] = useState<DynamicSceneComposition>(incomingComposition);
  const [displayedKey, setDisplayedKey] = useState<string>(incomingKey);
  const [outgoing, setOutgoing] = useState<DynamicSceneComposition | null>(null);
  const [outgoingExiting, setOutgoingExiting] = useState<boolean>(false);
  const [entered, setEntered] = useState<boolean>(() => embedded);
  const [barsArmed, setBarsArmed] = useState<boolean>(() => embedded);

  const displayedRef = useRef<DynamicSceneComposition>(incomingComposition);
  const displayedKeyRef = useRef<string>(incomingKey);

  // Initial entrance animation on live HUD mount
  useEffect(() => {
    if (embedded) {
      setEntered(true);
      setBarsArmed(true);
      return;
    }
    const raf = window.requestAnimationFrame(() => setEntered(true));
    const timer = window.setTimeout(() => setBarsArmed(true), 140);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [embedded]);

  // Smooth broadcast cross-transition whenever a new dynamic composition arrives on air
  useEffect(() => {
    if (incomingKey === displayedKeyRef.current) return;

    const prevComposition = displayedRef.current;
    displayedRef.current = incomingComposition;
    displayedKeyRef.current = incomingKey;

    if (embedded) {
      setOutgoing(null);
      setOutgoingExiting(false);
      setDisplayed(incomingComposition);
      setDisplayedKey(incomingKey);
      setEntered(true);
      setBarsArmed(true);
      return;
    }

    setOutgoing(prevComposition);
    setOutgoingExiting(false);
    setDisplayed(incomingComposition);
    setDisplayedKey(incomingKey);
    setEntered(false);
    setBarsArmed(false);

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setOutgoingExiting(true);
        setEntered(true);
      });
    });

    const barTimer = window.setTimeout(() => {
      setBarsArmed(true);
    }, 180);

    const clearOutgoingTimer = window.setTimeout(() => {
      setOutgoing(null);
      setOutgoingExiting(false);
    }, CROSS_TRANSITION_MS);

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.clearTimeout(barTimer);
      window.clearTimeout(clearOutgoingTimer);
    };
  }, [incomingKey, incomingComposition, embedded]);

  return (
    <IemArenaShell
      testId="scene-dynamic-composed"
      verticalTitle={displayed.title || 'BROADCAST GRAPHIC'}
      verticalSubtitle={displayed.subtitle || undefined}
      railTestId="dynamic-scene-right-rail"
      dataAttrs={{
        'data-dynamic-layout': displayed.layoutStyle,
        'data-dynamic-variant': String(displayed.layoutVariantIndex),
        'data-dynamic-transitioning': outgoing ? 'true' : 'false',
      }}
    >
      <div className="relative h-full w-full overflow-hidden">
        {/* Outgoing Layer: smoothly glides left & fades out */}
        {outgoing && (
          <div
            data-testid="dynamic-scene-outgoing-layer"
            aria-hidden="true"
            style={{
              opacity: outgoingExiting ? 0 : 1,
              transform: outgoingExiting
                ? 'translate3d(-36px, 0, 0) scale(0.985)'
                : 'translate3d(0, 0, 0) scale(1)',
              transition: `opacity 420ms ${HUD_EASE_IN}, transform 420ms ${HUD_EASE_IN}`,
            }}
            className="pointer-events-none absolute inset-0 flex h-full w-full flex-col"
          >
            <DynamicStageBody
              composition={outgoing}
              teams={teams}
              barsArmed
              embedded={false}
            />
          </div>
        )}

        {/* Active / Incoming Layer: smoothly glides in & sweeps bars */}
        <div
          key={displayedKey}
          data-testid="dynamic-scene-active-layer"
          style={{
            opacity: entered ? 1 : 0,
            transform: entered
              ? 'translate3d(0, 0, 0)'
              : outgoing
                ? 'translate3d(38px, 0, 0)'
                : 'translate3d(0, 20px, 0)',
            transition: embedded
              ? 'none'
              : `opacity 480ms ${HUD_EASE_OUT}, transform 480ms ${HUD_EASE_OUT}`,
          }}
          className="absolute inset-0 flex h-full w-full flex-col"
        >
          <DynamicStageBody
            composition={displayed}
            teams={teams}
            barsArmed={barsArmed}
            embedded={embedded}
          />
        </div>
      </div>
    </IemArenaShell>
  );
}
