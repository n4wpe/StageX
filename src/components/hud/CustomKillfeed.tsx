import React, { useEffect, useMemo, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import type { HudThemeConfig, KillfeedEvent, KillfeedPlayerRef, TeamSide } from '../../types/stagex';
import { buildDemoHudRoster } from '../../utils/demoHudPlayers';
import { hexWithOpacityPct, resolveHudTheme } from '../../utils/hudTheme';
import {
  HUD_COMPONENT_TRIGGER_DURATION_MS,
  HUD_COMPONENT_TRIGGER_EASE,
  HUD_COMPONENT_TRIGGER_EXIT_EASE,
} from '../../utils/hudComponentTriggers';
import { HUD_CUBIC_IN, HUD_CUBIC_OUT } from '../../utils/hudEasingPresets';
import {
  computeTimeoutHudTransition,
  useTimeoutHudChoreography,
} from '../../utils/timeoutHudChoreography';
import {
  clampHostTimescale,
  normalizePlayerMatchName,
  playerHasSteamId,
} from '../../utils/stagexLogic';
import { UploadedWeaponIcon } from '../shared/UploadedWeaponIcon';
import { useHudDemoPreview } from './HudModeContext';
import { HudComponentAnchor } from './HudComponentAnchor';
import { useHudComponentTrigger } from './useHudComponentTrigger';
import { triggerUnthrottledReveal } from '../../utils/unthrottledTicker';

// TODO: Insert Mockplus SVG/CSS layout here - StageX Custom Broadcast Killfeed Overlay

const EXIT_FADE_LEAD_MS = 500;
const KILLFEED_FADE_DURATION_MS = 500;
const KILLFEED_ROW_HEIGHT_PX = 32;
const KILLFEED_ROW_GAP_PX = 6;
const KILLFEED_ROW_PITCH_PX = KILLFEED_ROW_HEIGHT_PX + KILLFEED_ROW_GAP_PX;
const KILLFEED_SLIDE_DURATION_MS = 500;
const KILLFEED_SLIDE_EASE = HUD_CUBIC_OUT;

const KILLFEED_TEXT_STYLE = {
  fontFamily:
    'var(--stagex-killfeed-font-stack, "Source Sans 3", "Source Sans Pro", "Source Han Sans SC", "Noto Sans SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif)',
  fontWeight: 500,
  fontSize: '20px',
  lineHeight: 1.15,
  height: 'auto',
  padding: 0,
  margin: 0,
} as React.CSSProperties;

interface KillfeedModIconProps {
  src: string;
  alt: string;
  testId: string;
}

const KillfeedModIcon: React.FC<KillfeedModIconProps> = ({ src, alt, testId }) => (
  <img
    src={src}
    alt={alt}
    draggable={false}
    data-testid={testId}
    className="h-[18px] w-[18px] shrink-0 object-contain select-none pointer-events-none"
  />
);

function resolveKillfeedPlayerSide(
  player: KillfeedPlayerRef | null | undefined,
  rosterPlayers: ReadonlyArray<{
    steamId64: string;
    additionalSteamIds?: string[];
    name: string;
    alias: string;
    realName?: string;
    teamSide: TeamSide;
  }>,
): TeamSide | null {
  if (!player) return null;
  if (player.side === 'CT' || player.side === 'T') return player.side;

  if (player.steamId64) {
    const bySteam = rosterPlayers.find((p) => playerHasSteamId(p, player.steamId64));
    if (bySteam) return bySteam.teamSide;
  }

  const norm = normalizePlayerMatchName(player.name);
  if (norm) {
    const byName = rosterPlayers.find(
      (p) =>
        normalizePlayerMatchName(p.alias) === norm ||
        normalizePlayerMatchName(p.name) === norm ||
        normalizePlayerMatchName(p.realName) === norm,
    );
    if (byName) return byName.teamSide;
  }

  return null;
}

function resolveSideColor(side: TeamSide | null | undefined, theme: HudThemeConfig): string {
  if (side === 'CT') return theme.ctAccentColor;
  if (side === 'T') return theme.tAccentColor;
  return '#E2E8F0';
}

function resolvePlayerTeamTag(
  player: KillfeedPlayerRef | null | undefined,
  rosterPlayers: ReadonlyArray<{
    steamId64: string;
    additionalSteamIds?: string[];
    name: string;
    alias: string;
    realName?: string;
    teamSide: TeamSide;
  }>,
  teamA: { side: TeamSide; meta: { shortName: string } },
  teamB: { side: TeamSide; meta: { shortName: string } },
): string {
  if (!player) return '';
  const tagA = (teamA.meta.shortName || '').trim();
  const tagB = (teamB.meta.shortName || '').trim();
  const side = resolveKillfeedPlayerSide(player, rosterPlayers);
  if (side === teamA.side) return tagA;
  if (side === teamB.side) return tagB;
  if (player.side === 'CT') return teamA.side === 'CT' ? tagA : tagB;
  if (player.side === 'T') return teamA.side === 'T' ? tagA : tagB;
  return '';
}

function stripRedundantTeamTagPrefix(rawName: string, teamTag: string): string {
  const cleanName = (rawName || '').trim();
  const cleanTag = teamTag.trim();
  if (!cleanName || !cleanTag) return cleanName;
  const escaped = cleanTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Avoid "NAVI NAVI s1mple" when player name already starts with "[NAVI] ", "NAVI | ", "NAVI. ", or "NAVI "
  const stripped = cleanName.replace(
    new RegExp(`^(?:\\[|\\(|\\{)?${escaped}(?:\\]|\\)|\\})?(?:\\s*[|\\-./:•]+\\s*|\\s+)`, 'i'),
    '',
  ).trim();
  return stripped.length > 0 ? stripped : cleanName;
}

interface KillfeedRowProps {
  event: KillfeedEvent;
  slotIndex: number;
  nowMs: number;
  hostTimescale: number;
  hudTheme: HudThemeConfig;
  rosterPlayers: ReadonlyArray<{
    steamId64: string;
    additionalSteamIds?: string[];
    name: string;
    alias: string;
    realName?: string;
    teamSide: TeamSide;
  }>;
  teamA: { side: TeamSide; meta: { shortName: string } };
  teamB: { side: TeamSide; meta: { shortName: string } };
  showTeamTags: boolean;
  isDemoPreview?: boolean;
}

const KillfeedRow: React.FC<KillfeedRowProps> = React.memo(function KillfeedRow({
  event,
  slotIndex,
  nowMs,
  hostTimescale,
  hudTheme,
  rosterPlayers,
  teamA,
  teamB,
  showTeamTags,
  isDemoPreview = false,
}) {
  const [entered, setEntered] = useState(isDemoPreview);

  useEffect(() => {
    if (isDemoPreview) {
      setEntered(true);
      return undefined;
    }
    return triggerUnthrottledReveal(() => {
      setEntered(true);
    });
  }, [isDemoPreview]);

  const scaleFactor = clampHostTimescale(hostTimescale, 1);
  const scaledFadeMs = Math.round(KILLFEED_FADE_DURATION_MS / scaleFactor);
  const scaledSlideMs = Math.round(KILLFEED_SLIDE_DURATION_MS / scaleFactor);
  const scaledExitLeadMs = Math.round(EXIT_FADE_LEAD_MS / scaleFactor);
  const effectiveExpiresAtMs = event.timescaleApplied
    ? event.expiresAtMs
    : event.timestampMs + Math.round((event.expiresAtMs - event.timestampMs) / scaleFactor);

  const isExiting = !isDemoPreview && effectiveExpiresAtMs - nowMs <= scaledExitLeadMs;
  const killerColor = resolveSideColor(resolveKillfeedPlayerSide(event.killer, rosterPlayers), hudTheme);
  const victimColor = resolveSideColor(resolveKillfeedPlayerSide(event.victim, rosterPlayers), hudTheme);
  const assisterColor = resolveSideColor(
    resolveKillfeedPlayerSide(event.assister, rosterPlayers),
    hudTheme,
  );

  const killerTeamTag = showTeamTags
    ? resolvePlayerTeamTag(event.killer, rosterPlayers, teamA, teamB)
    : '';
  const victimTeamTag = showTeamTags
    ? resolvePlayerTeamTag(event.victim, rosterPlayers, teamA, teamB)
    : '';
  const assisterTeamTag =
    showTeamTags && event.assister
      ? resolvePlayerTeamTag(event.assister, rosterPlayers, teamA, teamB)
      : '';

  const killerDisplayName = event.killer
    ? stripRedundantTeamTagPrefix(event.killer.name, killerTeamTag)
    : '';
  const assisterDisplayName = event.assister
    ? stripRedundantTeamTagPrefix(event.assister.name, assisterTeamTag)
    : '';
  const victimDisplayName = stripRedundantTeamTagPrefix(event.victim.name, victimTeamTag);

  // Black 100% opacity scaled by Overlays Opacity
  const rowBg = hexWithOpacityPct('#000000', hudTheme.overlaysBgOpacity, 1);

  const slotYOffsetPx = slotIndex * KILLFEED_ROW_PITCH_PX;

  return (
    <div
      data-testid={`killfeed-row-${event.id}`}
      data-weapon={event.weapon}
      data-source={event.source}
      data-exiting={String(isExiting)}
      data-slot-index={slotIndex}
      style={{
        height: `${KILLFEED_ROW_HEIGHT_PX}px`,
        paddingLeft: '14px',
        paddingRight: '14px',
        backgroundColor: rowBg,
        boxShadow: 'none',
        transform: `translate3d(0, ${slotYOffsetPx}px, 0)`,
        opacity: !entered || isExiting ? 0 : 1,
        transitionProperty: 'transform, opacity',
        transitionDuration: `${scaledSlideMs}ms, ${scaledFadeMs}ms`,
        transitionTimingFunction: `${KILLFEED_SLIDE_EASE}, ${isExiting ? HUD_CUBIC_IN : KILLFEED_SLIDE_EASE}`,
      }}
      className="pointer-events-none absolute top-0 right-0 flex h-[32px] w-auto max-w-[780px] items-center overflow-hidden rounded-[5px] border-0 px-[14px]"
    >
      <div className="flex h-full items-center gap-[9px] whitespace-nowrap">
        {/* Killer + Optional Assister */}
        {!event.isSuicide && event.killer && (
          <div className="flex items-center gap-[6px]">
            {event.attackerBlind && (
              <KillfeedModIcon
                src="/icons/blind_kill.svg"
                alt="Flashed Killer"
                testId="killfeed-mod-blind"
              />
            )}
            <span
              data-testid="killfeed-killer-name"
              style={{ ...KILLFEED_TEXT_STYLE, color: killerColor }}
              className="font-killfeed max-w-[220px] overflow-hidden font-medium"
            >
              <span className="truncate leading-[1.15]">
                {killerTeamTag && (
                  <span
                    style={{
                      fontFamily:
                        'var(--stagex-killfeed-font-stack, "Source Sans 3", "Source Sans Pro", "Source Han Sans SC", "Noto Sans SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif)',
                      fontWeight: 700,
                    }}
                    className="font-bold mr-1"
                  >
                    {killerTeamTag}
                  </span>
                )}
                {killerDisplayName}
              </span>
            </span>

            {event.assister && (
              <>
                <span
                  style={{ ...KILLFEED_TEXT_STYLE, color: 'rgba(255, 255, 255, 0.65)' }}
                  className="font-killfeed font-medium"
                >
                  <span className="leading-[1.15]">+</span>
                </span>
                {event.flashAssist && (
                  <KillfeedModIcon
                    src="/icons/flashbang_assist.svg"
                    alt="Flash Assist"
                    testId="killfeed-mod-flash-assist"
                  />
                )}
                <span
                  data-testid="killfeed-assister-name"
                  style={{ ...KILLFEED_TEXT_STYLE, color: assisterColor }}
                  className="font-killfeed max-w-[200px] overflow-hidden font-medium"
                >
                  <span className="truncate leading-[1.15]">
                    {assisterTeamTag && (
                      <span
                        style={{
                          fontFamily:
                            'var(--stagex-killfeed-font-stack, "Source Sans 3", "Source Sans Pro", "Source Han Sans SC", "Noto Sans SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif)',
                          fontWeight: 700,
                        }}
                        className="font-bold mr-1"
                      >
                        {assisterTeamTag}
                      </span>
                    )}
                    {assisterDisplayName}
                  </span>
                </span>
              </>
            )}
          </div>
        )}

        {/* Weapon / Suicide / Explosion Silhouette + Kill Event Modifiers */}
        <div className="flex items-center gap-[4px]">
          <UploadedWeaponIcon
            weaponKey={
              event.weapon === 'c4'
                ? 'c4_explosion'
                : event.isSuicide && event.weapon === 'world'
                ? 'world'
                : event.weapon
            }
            fallbackWeaponKey="elimination"
            alt={event.weapon}
            className="h-[18px] w-auto max-w-[64px]"
          />

          {event.attackerInAir && (
            <KillfeedModIcon
              src="/icons/inairkill.svg"
              alt="Airborne Kill"
              testId="killfeed-mod-inair"
            />
          )}
          {event.noScope && (
            <KillfeedModIcon
              src="/icons/noscope.svg"
              alt="No-Scope"
              testId="killfeed-mod-noscope"
            />
          )}
          {event.throughSmoke && (
            <KillfeedModIcon
              src="/icons/smoke_kill.svg"
              alt="Through Smoke"
              testId="killfeed-mod-smoke"
            />
          )}
          {event.wallbang && (
            <KillfeedModIcon
              src="/icons/penetrate.svg"
              alt="Wallbang"
              testId="killfeed-mod-wallbang"
            />
          )}
          {event.headshot && (
            <KillfeedModIcon
              src="/icons/icon_headshot.svg"
              alt="Headshot"
              testId="killfeed-mod-headshot"
            />
          )}
        </div>

        {/* Victim */}
        <span
          data-testid="killfeed-victim-name"
          style={{ ...KILLFEED_TEXT_STYLE, color: victimColor }}
          className="font-killfeed max-w-[220px] overflow-hidden font-medium"
        >
          <span className="truncate leading-[1.15]">
            {victimTeamTag && (
              <span
                style={{
                  fontFamily:
                    'var(--stagex-killfeed-font-stack, "Source Sans 3", "Source Sans Pro", "Source Han Sans SC", "Noto Sans SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif)',
                  fontWeight: 700,
                }}
                className="font-bold mr-1"
              >
                {victimTeamTag}
              </span>
            )}
            {victimDisplayName}
          </span>
        </span>
      </div>
    </div>
  );
});

export interface CustomKillfeedProps {
  replayMinimalOnly?: boolean;
}

export const CustomKillfeed: React.FC<CustomKillfeedProps> = ({
  replayMinimalOnly = false,
}) => {
  const {
    killfeedEvents,
    killfeedClockOffsetMs,
    overlayFlags,
    branding,
    matchConfig,
    players,
    live,
    normalizedHud,
  } = useStageX();
  const {
    demoCardsEnabled,
    demoPhasePreview,
    demoFocusedSteamId,
    isObsMode,
  } = useHudDemoPreview();

  const { standardHudHidden, standardHudReturnDelayMs } = useTimeoutHudChoreography();
  const effectiveHudHidden = !replayMinimalOnly && standardHudHidden;
  const choreoTransition = computeTimeoutHudTransition(
    effectiveHudHidden,
    standardHudReturnDelayMs,
  );

  const killfeedTrigger = useHudComponentTrigger({
    isVisible: overlayFlags.showKillfeed ?? true,
    component: 'KILLFEED',
    triggerNonce: overlayFlags.hudTriggerNonce,
    triggerTarget: overlayFlags.hudTriggerTarget,
  });

  const topRightTrigger = useHudComponentTrigger({
    isVisible: overlayFlags.showTopRightPanel ?? true,
    component: 'TOP_RIGHT',
    triggerNonce: overlayFlags.hudTriggerNonce,
    triggerTarget: overlayFlags.hudTriggerTarget,
  });

  const effectiveTimescale = clampHostTimescale(live.round.hostTimescale, 1);
  const scaledExitLeadMs = Math.round(EXIT_FADE_LEAD_MS / effectiveTimescale);

  const [nowMs, setNowMs] = useState<number>(() => Date.now() + killfeedClockOffsetMs);

  const getEffExp = (ev: KillfeedEvent) =>
    ev.timescaleApplied
      ? ev.expiresAtMs
      : ev.timestampMs + Math.round((ev.expiresAtMs - ev.timestampMs) / effectiveTimescale);

  const activeEvents = useMemo(
    () => killfeedEvents.filter((ev) => getEffExp(ev) > nowMs),
    [killfeedEvents, nowMs, effectiveTimescale],
  );

  // Schedule exact wakeups at each row's fade-out start and removal aligned to server clock & host_timescale
  useEffect(() => {
    const currentNow = Date.now() + killfeedClockOffsetMs;
    if (killfeedEvents.length > 0 && Math.abs(currentNow - nowMs) > 250) {
      setNowMs(currentNow);
      return undefined;
    }
    if (
      killfeedEvents.length > 0 &&
      currentNow - nowMs > 25 &&
      killfeedEvents.some((ev) => {
        const effExp = getEffExp(ev);
        return effExp > nowMs && (effExp - scaledExitLeadMs <= currentNow || effExp <= currentNow);
      })
    ) {
      setNowMs(currentNow);
      return undefined;
    }

    let nextMilestoneMs = Infinity;
    for (const ev of killfeedEvents) {
      const effExp = getEffExp(ev);
      if (effExp <= nowMs) continue;
      const fadeStartMs = effExp - scaledExitLeadMs;
      if (fadeStartMs > nowMs && fadeStartMs < nextMilestoneMs) {
        nextMilestoneMs = fadeStartMs;
      }
      if (effExp > nowMs && effExp < nextMilestoneMs) {
        nextMilestoneMs = effExp;
      }
    }

    if (!Number.isFinite(nextMilestoneMs)) {
      return undefined;
    }

    const delayMs = Math.max(0, nextMilestoneMs - (Date.now() + killfeedClockOffsetMs)) + 2;
    const id = window.setTimeout(() => {
      setNowMs(Date.now() + killfeedClockOffsetMs);
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [killfeedEvents, killfeedClockOffsetMs, nowMs, effectiveTimescale, scaledExitLeadMs]);

  const hudTheme = useMemo(() => resolveHudTheme(branding), [branding]);

  const isDemoModeActive =
    !isObsMode && demoCardsEnabled && normalizedHud.players1To10.length === 0;
  const isFreezetime = isDemoModeActive
    ? demoPhasePreview === 'freezetime'
    : live.round.phase === 'freezetime' &&
      live.map.phase !== 'warmup' &&
      live.map.phase !== 'gameover';

  const demoPreviewEvents = useMemo<KillfeedEvent[]>(() => {
    if (!isDemoModeActive) return [];
    const demoRoster = buildDemoHudRoster({
      teamASide: normalizedHud.teamA.side,
      teamBSide: normalizedHud.teamB.side,
      teamAId: matchConfig.teamAId,
      teamBId: matchConfig.teamBId,
      configuredPlayers: players,
      focusedDemoSteamId: demoFocusedSteamId,
      mapName: live.map.name,
    });
    const left = demoRoster.teamAPlayers;
    const right = demoRoster.teamBPlayers;
    const farFuture = 4_102_444_800_000;

    return [
      {
        id: 'demo-kf-1',
        timestampMs: 1,
        expiresAtMs: farFuture,
        source: 'TEST',
        killer: {
          name: left[0]?.alias || 'Player 1',
          steamId64: left[0]?.steamId64 ?? null,
          side: left[0]?.teamSide ?? normalizedHud.teamA.side,
        },
        assister: {
          name: left[1]?.alias || 'Player 2',
          steamId64: left[1]?.steamId64 ?? null,
          side: left[1]?.teamSide ?? normalizedHud.teamA.side,
        },
        flashAssist: true,
        victim: {
          name: right[4]?.alias || 'Player 10',
          steamId64: right[4]?.steamId64 ?? null,
          side: right[4]?.teamSide ?? normalizedHud.teamB.side,
        },
        weapon: 'awp',
        noScope: true,
        throughSmoke: true,
      },
      {
        id: 'demo-kf-2',
        timestampMs: 2,
        expiresAtMs: farFuture,
        source: 'TEST',
        killer: {
          name: right[0]?.alias || 'Player 6',
          steamId64: right[0]?.steamId64 ?? null,
          side: right[0]?.teamSide ?? normalizedHud.teamB.side,
        },
        victim: {
          name: left[4]?.alias || 'Player 5',
          steamId64: left[4]?.steamId64 ?? null,
          side: left[4]?.teamSide ?? normalizedHud.teamA.side,
        },
        weapon: 'ak47',
        wallbang: true,
        headshot: true,
      },
      {
        id: 'demo-kf-3',
        timestampMs: 3,
        expiresAtMs: farFuture,
        source: 'TEST',
        killer: {
          name: right[1]?.alias || 'Player 7',
          steamId64: right[1]?.steamId64 ?? null,
          side: right[1]?.teamSide ?? normalizedHud.teamB.side,
        },
        victim: {
          name: left[2]?.alias || 'Player 3',
          steamId64: left[2]?.steamId64 ?? null,
          side: left[2]?.teamSide ?? normalizedHud.teamA.side,
        },
        weapon: 'deagle',
        attackerBlind: true,
        headshot: true,
      },
    ];
  }, [
    isDemoModeActive,
    normalizedHud.teamA.side,
    normalizedHud.teamB.side,
    matchConfig.teamAId,
    matchConfig.teamBId,
    players,
    demoFocusedSteamId,
    live.map.name,
  ]);

  const usingDemoPreview = activeEvents.length === 0 && isDemoModeActive;
  const renderedEvents = usingDemoPreview ? demoPreviewEvents : activeEvents;

  const seriesMapStepsCount = useMemo(
    () =>
      matchConfig.vetoSteps.filter((s) => s.action === 'PICK' || s.action === 'DECIDER').length,
    [matchConfig.vetoSteps],
  );

  const showFreezetimeSeriesStack =
    !replayMinimalOnly &&
    (isFreezetime || (!isDemoModeActive && live.map.phase === 'warmup')) &&
    seriesMapStepsCount > 0;

  const topRightVisible = !effectiveHudHidden && !topRightTrigger.isConcealed;
  const topOffsetPx = !topRightVisible
    ? 20
    : showFreezetimeSeriesStack
    ? 20 + 25 + seriesMapStepsCount * 63 + 14
    : 114;

  const containerHidden = effectiveHudHidden || killfeedTrigger.isConcealed;
  const durationMs = killfeedTrigger.skipTransition
    ? 0
    : !effectiveHudHidden && killfeedTrigger.isConcealed
    ? HUD_COMPONENT_TRIGGER_DURATION_MS
    : choreoTransition.durationMs;
  const delayMs =
    killfeedTrigger.skipTransition || killfeedTrigger.isConcealed ? 0 : choreoTransition.delayMs;
  const easing =
    !effectiveHudHidden && killfeedTrigger.isConcealed
      ? HUD_COMPONENT_TRIGGER_EXIT_EASE
      : choreoTransition.easing;

  const stackHeightPx =
    renderedEvents.length > 0
      ? renderedEvents.length * KILLFEED_ROW_PITCH_PX - KILLFEED_ROW_GAP_PX
      : 0;

  const showKillfeedTeamTags = overlayFlags.showKillfeedTeamTags ?? true;

  return (
    <HudComponentAnchor anchor="top-right" zIndex={30}>
    <div
      data-testid="hud-custom-killfeed"
      data-component-visible={String(!containerHidden)}
      data-demo-preview={String(usingDemoPreview)}
      data-team-tags={String(showKillfeedTeamTags)}
      aria-hidden={containerHidden}
      style={{
        top: `${topOffsetPx}px`,
        width: '780px',
        height: `${stackHeightPx}px`,
        transform: containerHidden ? 'translate3d(440px, 0, 0)' : 'translate3d(0, 0, 0)',
        opacity: containerHidden ? 0 : 1,
        transitionProperty: 'top, height, transform, opacity',
        transitionDuration: `450ms, ${KILLFEED_SLIDE_DURATION_MS}ms, ${durationMs}ms, ${durationMs}ms`,
        transitionTimingFunction: `${HUD_CUBIC_OUT}, ${KILLFEED_SLIDE_EASE}, ${easing}, ${easing}`,
        transitionDelay: `0ms, 0ms, ${delayMs}ms, ${delayMs}ms`,
      }}
      className="pointer-events-none absolute right-[41px] z-30 block select-none tabular-nums"
    >
      {renderedEvents.map((ev, idx) => (
        <KillfeedRow
          key={ev.id}
          event={ev}
          slotIndex={idx}
          nowMs={nowMs}
          hostTimescale={effectiveTimescale}
          hudTheme={hudTheme}
          rosterPlayers={normalizedHud.players1To10}
          teamA={normalizedHud.teamA}
          teamB={normalizedHud.teamB}
          showTeamTags={showKillfeedTeamTags}
          isDemoPreview={usingDemoPreview}
        />
      ))}
    </div>
    </HudComponentAnchor>
  );
};
