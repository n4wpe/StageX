import type {
  ForfeitWinnerSlot,
  MatchConfig,
  SeriesFormat,
  TeamMetadata,
  VetoSidePick,
  VetoStep,
} from '../types/stagex';
import {
  normalizeForfeitWinner,
  normalizeMapDefaultWinLabel,
} from './defaultData';

export const MAP_VETO_CARD_COUNT = 7;
export const MAP_VETO_CARD_STAGGER_MS = 1000;
export const MAP_VETO_PHOTO_ENTER_MS = 480;
export const MAP_VETO_INNER_SNAP_DELAY_MS = 250;
export const MAP_VETO_INNER_SNAP_MS = 400;
export const MAP_VETO_HOLD_AFTER_7TH_MS = 10000;
export const MAP_VETO_EXIT_STAGGER_MS = 250;
export const MAP_VETO_EXIT_DURATION_MS = 450;

const FALLBACK_ACTIVE_MAPS = [
  'de_ancient',
  'de_anubis',
  'de_dust2',
  'de_inferno',
  'de_mirage',
  'de_nuke',
  'de_train',
];

export interface VetoTeamMatchContext {
  teamAId?: string | null;
  teamBId?: string | null;
  teamAMeta?: Pick<TeamMetadata, 'id' | 'name' | 'shortName'> | null;
  teamBMeta?: Pick<TeamMetadata, 'id' | 'name' | 'shortName'> | null;
  roomTeamAId?: string | null;
  roomTeamBId?: string | null;
}

function normalizeTeamToken(raw?: string | null): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function matchesTeamSlotToken(
  token: string,
  slot: 'A' | 'B',
  ctx: VetoTeamMatchContext,
): boolean {
  if (!token) return false;
  const candidates =
    slot === 'A'
      ? [
          ctx.teamAId,
          ctx.teamAMeta?.id,
          ctx.teamAMeta?.shortName,
          ctx.teamAMeta?.name,
          ctx.roomTeamAId,
          'team-a',
          'teama',
          'team_a',
          'placeholder-team-a',
          'a',
          'tma',
        ]
      : [
          ctx.teamBId,
          ctx.teamBMeta?.id,
          ctx.teamBMeta?.shortName,
          ctx.teamBMeta?.name,
          ctx.roomTeamBId,
          'team-b',
          'teamb',
          'team_b',
          'placeholder-team-b',
          'b',
          'tmb',
        ];
  return candidates.some((c) => {
    const norm = normalizeTeamToken(c);
    return norm.length > 0 && norm === token;
  });
}

/**
 * Resolves the exact PICKER dropdown value (`TEAM_A` | `TEAM_B` | `DECIDER`) for a VetoStep.
 * Guarantees that `BAN` and `PICK` rows map accurately to Team A or Team B and NEVER
 * fall back to `DECIDER` (which is reserved strictly for `action === 'DECIDER'`).
 */
export function resolveVetoStepPickerSlot(
  step: Pick<VetoStep, 'action' | 'teamId' | 'teamSlot'>,
  ctx: VetoTeamMatchContext,
): 'TEAM_A' | 'TEAM_B' | 'DECIDER' {
  if (step.action === 'DECIDER') return 'DECIDER';
  if (step.teamSlot === 'teamA') return 'TEAM_A';
  if (step.teamSlot === 'teamB') return 'TEAM_B';

  const token = normalizeTeamToken(step.teamId);
  if (token) {
    // Check explicit IDs first before shortName/alias fallbacks
    const exactA = normalizeTeamToken(ctx.teamAId);
    const exactB = normalizeTeamToken(ctx.teamBId);
    if (exactA && token === exactA) return 'TEAM_A';
    if (exactB && token === exactB) return 'TEAM_B';

    const roomA = normalizeTeamToken(ctx.roomTeamAId);
    const roomB = normalizeTeamToken(ctx.roomTeamBId);
    if (roomA && token === roomA) return 'TEAM_A';
    if (roomB && token === roomB) return 'TEAM_B';

    const metaA = normalizeTeamToken(ctx.teamAMeta?.id);
    const metaB = normalizeTeamToken(ctx.teamBMeta?.id);
    if (metaA && token === metaA) return 'TEAM_A';
    if (metaB && token === metaB) return 'TEAM_B';

    if (matchesTeamSlotToken(token, 'A', ctx)) return 'TEAM_A';
    if (matchesTeamSlotToken(token, 'B', ctx)) return 'TEAM_B';
  }

  // Never fall back to DECIDER on BAN or PICK rows
  return 'TEAM_A';
}

/**
 * Resolves which team (`TEAM_A` | `TEAM_B`) chose the starting side on a PICK or DECIDER step.
 */
export function resolveVetoStepSidePickerSlot(
  step: Pick<VetoStep, 'action' | 'teamId' | 'teamSlot' | 'sidePickTeamId' | 'sidePickSlot'>,
  ctx: VetoTeamMatchContext,
): 'TEAM_A' | 'TEAM_B' {
  if (step.sidePickSlot === 'teamA') return 'TEAM_A';
  if (step.sidePickSlot === 'teamB') return 'TEAM_B';

  const sideToken = normalizeTeamToken(step.sidePickTeamId);
  if (sideToken) {
    const exactA = normalizeTeamToken(ctx.teamAId);
    const exactB = normalizeTeamToken(ctx.teamBId);
    if (exactA && sideToken === exactA) return 'TEAM_A';
    if (exactB && sideToken === exactB) return 'TEAM_B';
    if (matchesTeamSlotToken(sideToken, 'A', ctx)) return 'TEAM_A';
    if (matchesTeamSlotToken(sideToken, 'B', ctx)) return 'TEAM_B';
  }

  const pickerSlot = resolveVetoStepPickerSlot(step, ctx);
  if (pickerSlot === 'TEAM_A') return 'TEAM_B';
  if (pickerSlot === 'TEAM_B') return 'TEAM_A';
  return 'TEAM_B';
}

/**
 * Normalizes any CS2/CS:GO/demo/workshop map identifier (e.g.
 * `workshop/3070244462/de_inferno`, `de_inferno_se`, `Inferno (Lower)`, `de_dust2_cs2`)
 * into a canonical lowercase `de_<name>` key for reliable veto matching.
 */
export function normalizeVetoMapKey(mapName: string | null | undefined): string {
  const cleaned = (mapName ?? '')
    .trim()
    .replace(/\s*\((?:lower|upper)\)\s*$/i, '')
    .replace(/_(?:lower|upper)$/i, '')
    .toLowerCase();
  if (!cleaned) return '';
  const segments = cleaned.split(/[/\\]/).filter(Boolean);
  const rawBase = segments.length > 0 ? segments[segments.length - 1] : cleaned;
  const base = rawBase
    .replace(/\.bsp$/i, '')
    .replace(/_(?:lower|upper|se|scrimmagemap|cs2|s2|old|compat|new|wingman)$/i, '');
  const norm = base.replace(/^(?:de|cs)_/, '').replace(/[^a-z0-9]/g, '');
  if (!norm) return '';
  if (norm === 'dust2' || norm === 'dustii') return 'de_dust2';
  if (norm === 'mirage') return 'de_mirage';
  if (norm === 'inferno') return 'de_inferno';
  if (norm === 'nuke') return 'de_nuke';
  if (norm === 'train') return 'de_train';
  if (norm === 'overpass') return 'de_overpass';
  if (norm === 'cache') return 'de_cache';
  if (norm === 'vertigo') return 'de_vertigo';
  if (norm === 'ancient' || norm === 'ancientnight') return 'de_ancient';
  if (norm === 'anubis') return 'de_anubis';
  if (norm === 'cobblestone' || norm === 'cbble') return 'de_cbble';
  return base.startsWith('de_') || base.startsWith('cs_') ? base : `de_${norm}`;
}

export interface ResolvedVetoMapPick {
  kind: 'NONE' | 'DECIDER' | 'PICK';
  step: VetoStep | null;
  team: Pick<TeamMetadata, 'id' | 'name' | 'shortName'> | null;
}

/**
 * Resolves the veto pick/decider attribution for a live or demo map name.
 * Handles workshop/demo map path prefixes, LIVE-priority selection, direct teamId lookups,
 * case-insensitive shortName/name lookups, and `teamSlot` / Team A-B context fallback so
 * `"Playing on Inferno | Picked by G2 Esports"` stays accurate even after switching fixtures
 * or playing demos with stale placeholder teamIds.
 */
export function resolveVetoMapPickTeam(params: {
  mapName: string | null | undefined;
  vetoSteps: VetoStep[];
  teams: TeamMetadata[];
  matchContext?: VetoTeamMatchContext;
}): ResolvedVetoMapPick {
  const { mapName, vetoSteps, teams, matchContext } = params;
  const targetKey = normalizeVetoMapKey(mapName);
  if (!targetKey || !Array.isArray(vetoSteps) || vetoSteps.length === 0) {
    return { kind: 'NONE', step: null, team: null };
  }

  const matchingSteps = vetoSteps.filter(
    (s) => s.action !== 'BAN' && normalizeVetoMapKey(s.mapName) === targetKey,
  );
  const step =
    matchingSteps.find((s) => s.status === 'LIVE') ??
    matchingSteps.find((s) => s.status !== 'COMPLETED') ??
    matchingSteps[0] ??
    null;

  if (!step) {
    return { kind: 'NONE', step: null, team: null };
  }

  if (step.action === 'DECIDER') {
    return { kind: 'DECIDER', step, team: null };
  }

  // 1. Direct exact teamId match in registered teams
  const rawTeamId = typeof step.teamId === 'string' ? step.teamId.trim() : '';
  if (rawTeamId) {
    const exactTeam = teams.find((t) => t.id === rawTeamId);
    if (exactTeam) {
      return { kind: 'PICK', step, team: exactTeam };
    }
    // 2. Case-insensitive name or shortName match in registered teams
    const lowerToken = rawTeamId.toLowerCase();
    const byNameOrTag = teams.find(
      (t) =>
        t.shortName.trim().toLowerCase() === lowerToken ||
        t.name.trim().toLowerCase() === lowerToken,
    );
    if (byNameOrTag) {
      return { kind: 'PICK', step, team: byNameOrTag };
    }
  }

  // 3. Fallback to match team slot context (handles teamSlot='teamA'/'teamB',
  //    placeholder 'team-a'/'team-b', web-veto room team IDs, or fixture switches)
  if (matchContext) {
    const slot = resolveVetoStepPickerSlot(step, matchContext);
    if (slot === 'TEAM_A') {
      const teamA =
        (matchContext.teamAId ? teams.find((t) => t.id === matchContext.teamAId) : undefined) ??
        matchContext.teamAMeta ??
        null;
      if (teamA && (teamA.name?.trim() || teamA.shortName?.trim())) {
        return { kind: 'PICK', step, team: teamA };
      }
    } else if (slot === 'TEAM_B') {
      const teamB =
        (matchContext.teamBId ? teams.find((t) => t.id === matchContext.teamBId) : undefined) ??
        matchContext.teamBMeta ??
        null;
      if (teamB && (teamB.name?.trim() || teamB.shortName?.trim())) {
        return { kind: 'PICK', step, team: teamB };
      }
    }
  }

  // 4. Legacy fallback: if step has no teamId AND no teamSlot AND no matchContext, treat as DECIDER only when teamId is absent
  if (!rawTeamId && !step.teamSlot) {
    return { kind: 'DECIDER', step, team: null };
  }

  return { kind: 'NONE', step, team: null };
}

/**
 * Re-binds existing vetoSteps' `teamId` and `sidePickTeamId` when the active match's
 * Team A or Team B changes (for example, when activating a new fixture from the Fixtures tab).
 */
export function remapVetoStepsForTeams(
  vetoSteps: VetoStep[],
  prevTeamAId: string,
  prevTeamBId: string,
  nextTeamAId: string,
  nextTeamBId: string,
): VetoStep[] {
  if (!Array.isArray(vetoSteps) || vetoSteps.length === 0) return vetoSteps;
  const ctx: VetoTeamMatchContext = {
    teamAId: prevTeamAId,
    teamBId: prevTeamBId,
  };
  return vetoSteps.map((step) => {
    if (step.action === 'DECIDER') return step;
    const pickerSlot = resolveVetoStepPickerSlot(step, ctx);
    const nextTeamSlot: 'teamA' | 'teamB' | null =
      pickerSlot === 'TEAM_B' ? 'teamB' : pickerSlot === 'TEAM_A' ? 'teamA' : null;
    const nextTeamId =
      nextTeamSlot === 'teamA'
        ? nextTeamAId || 'team-a'
        : nextTeamSlot === 'teamB'
        ? nextTeamBId || 'team-b'
        : null;

    if (step.action === 'PICK' && (step.sidePick === 'CT' || step.sidePick === 'T')) {
      const sideSlot = resolveVetoStepSidePickerSlot(step, ctx);
      const nextSideSlot: 'teamA' | 'teamB' = sideSlot === 'TEAM_B' ? 'teamB' : 'teamA';
      const nextSideTeamId =
        nextSideSlot === 'teamA' ? nextTeamAId || 'team-a' : nextTeamBId || 'team-b';
      return {
        ...step,
        teamId: nextTeamId,
        teamSlot: nextTeamSlot,
        sidePickTeamId: nextSideTeamId,
        sidePickSlot: nextSideSlot,
      };
    }

    return {
      ...step,
      teamId: nextTeamId,
      teamSlot: nextTeamSlot,
    };
  });
}

export function buildDefaultVetoPreset(
  format: SeriesFormat,
  teamAId: string,
  teamBId: string,
  mapPool: string[] = FALLBACK_ACTIVE_MAPS,
  deciderUsesKnife = false,
): VetoStep[] {
  const pool: string[] = [];
  for (const m of mapPool) {
    if (typeof m === 'string' && m.trim() && !pool.includes(m.trim())) {
      pool.push(m.trim());
    }
  }
  for (const m of FALLBACK_ACTIVE_MAPS) {
    if (pool.length >= MAP_VETO_CARD_COUNT) break;
    if (!pool.includes(m)) pool.push(m);
  }

  const maps = pool.slice(0, MAP_VETO_CARD_COUNT);
  const aId = teamAId || 'team-a';
  const bId = teamBId || 'team-b';

  const makeStep = (
    idx: number,
    action: VetoStep['action'],
    slot: 'teamA' | 'teamB' | null,
    sidePick?: VetoSidePick | null,
    sidePickSlot?: 'teamA' | 'teamB' | null,
  ): VetoStep => {
    const teamId = action === 'DECIDER' ? null : slot === 'teamB' ? bId : slot === 'teamA' ? aId : null;
    const resolvedSideSlot =
      action === 'PICK'
        ? sidePickSlot ?? (slot === 'teamA' ? 'teamB' : 'teamA')
        : null;
    const sidePickTeamId =
      resolvedSideSlot === 'teamA' ? aId : resolvedSideSlot === 'teamB' ? bId : null;

    return {
      id: `veto-${format.toLowerCase()}-${idx + 1}`,
      mapName: maps[idx] ?? FALLBACK_ACTIVE_MAPS[idx] ?? 'de_mirage',
      action,
      teamId,
      teamSlot: action === 'DECIDER' ? null : slot,
      status: action === 'DECIDER' && format === 'BO1' ? 'LIVE' : 'UPCOMING',
      ...(action === 'PICK'
        ? {
            sidePick: sidePick ?? 'CT',
            sidePickTeamId,
            sidePickSlot: resolvedSideSlot,
          }
        : action === 'DECIDER' && deciderUsesKnife
        ? {
            sidePick: 'KNIFE' as VetoSidePick,
            sidePickTeamId: null,
            sidePickSlot: null,
          }
        : {}),
    };
  };

  if (format === 'BO1') {
    // BAN, BAN, BAN, BAN, BAN, BAN, DECIDER
    return [
      makeStep(0, 'BAN', 'teamA'),
      makeStep(1, 'BAN', 'teamB'),
      makeStep(2, 'BAN', 'teamA'),
      makeStep(3, 'BAN', 'teamB'),
      makeStep(4, 'BAN', 'teamA'),
      makeStep(5, 'BAN', 'teamB'),
      makeStep(6, 'DECIDER', null),
    ];
  }

  if (format === 'BO2') {
    // BAN, BAN, PICK+Side, PICK+Side, BAN, BAN, 7th leftover BAN (no Decider)
    return [
      makeStep(0, 'BAN', 'teamA'),
      makeStep(1, 'BAN', 'teamB'),
      makeStep(2, 'PICK', 'teamA', 'CT', 'teamB'),
      makeStep(3, 'PICK', 'teamB', 'CT', 'teamA'),
      makeStep(4, 'BAN', 'teamA'),
      makeStep(5, 'BAN', 'teamB'),
      makeStep(6, 'BAN', 'teamA'),
    ];
  }

  if (format === 'BO5') {
    // BAN, BAN, PICK+Side x4, DECIDER
    return [
      makeStep(0, 'BAN', 'teamA'),
      makeStep(1, 'BAN', 'teamB'),
      makeStep(2, 'PICK', 'teamA', 'CT', 'teamB'),
      makeStep(3, 'PICK', 'teamB', 'CT', 'teamA'),
      makeStep(4, 'PICK', 'teamA', 'CT', 'teamB'),
      makeStep(5, 'PICK', 'teamB', 'CT', 'teamA'),
      makeStep(6, 'DECIDER', null),
    ];
  }

  // Default BO3: BAN, BAN, PICK+Side, PICK+Side, BAN, BAN, DECIDER
  return [
    makeStep(0, 'BAN', 'teamA'),
    makeStep(1, 'BAN', 'teamB'),
    makeStep(2, 'PICK', 'teamA', 'CT', 'teamB'),
    makeStep(3, 'PICK', 'teamB', 'CT', 'teamA'),
    makeStep(4, 'BAN', 'teamA'),
    makeStep(5, 'BAN', 'teamB'),
    makeStep(6, 'DECIDER', null),
  ];
}

export function resolveVetoSidePickTeamId(
  step: Pick<VetoStep, 'teamId' | 'teamSlot' | 'sidePickTeamId' | 'sidePickSlot'>,
  teamAId: string,
  teamBId: string,
): string | null {
  if (typeof step.sidePickTeamId === 'string' && step.sidePickTeamId.trim().length > 0) {
    return step.sidePickTeamId;
  }
  if (step.sidePickSlot === 'teamA') return teamAId || 'team-a';
  if (step.sidePickSlot === 'teamB') return teamBId || 'team-b';
  if (step.teamSlot === 'teamA') return teamBId || 'team-b';
  if (step.teamSlot === 'teamB') return teamAId || 'team-a';
  if (step.teamId && teamAId && step.teamId === teamAId) {
    return teamBId || null;
  }
  if (step.teamId && teamBId && step.teamId === teamBId) {
    return teamAId || null;
  }
  return teamBId || teamAId || null;
}

/**
 * Mode A — Single-Map Win by Default / Forfeit:
 * Awards +1 series win to the designated team on a specific PICK/DECIDER map without ending
 * the rest of the series, reverses cleanly when toggled off or switched, and promotes the next
 * unplayed map to LIVE if the defaulted map was previously LIVE.
 */
export function applyVetoStepDefaultWin(
  prevConfig: MatchConfig,
  stepId: string,
  rawWinner: ForfeitWinnerSlot,
  rawLabel?: string | null,
): MatchConfig {
  const targetIdx = prevConfig.vetoSteps.findIndex((s) => s.id === stepId);
  if (targetIdx < 0) return prevConfig;

  const target = prevConfig.vetoSteps[targetIdx];
  if (target.action === 'BAN') return prevConfig;

  const prevWinner = normalizeForfeitWinner(target.defaultWinner);
  const nextWinner = normalizeForfeitWinner(rawWinner);
  const nextLabel = nextWinner
    ? normalizeMapDefaultWinLabel(rawLabel ?? target.defaultWinLabel)
    : null;

  const deltaA = (nextWinner === 'teamA' ? 1 : 0) - (prevWinner === 'teamA' ? 1 : 0);
  const deltaB = (nextWinner === 'teamB' ? 1 : 0) - (prevWinner === 'teamB' ? 1 : 0);

  const nextTeamASeriesScore = Math.max(0, (prevConfig.teamASeriesScore ?? 0) + deltaA);
  const nextTeamBSeriesScore = Math.max(0, (prevConfig.teamBSeriesScore ?? 0) + deltaB);

  const wasLive = target.status === 'LIVE';
  let nextSteps: VetoStep[] = prevConfig.vetoSteps.map((step) => {
    if (step.id !== stepId) return step;
    if (nextWinner) {
      return {
        ...step,
        defaultWinner: nextWinner,
        defaultWinLabel: nextLabel,
        status: 'COMPLETED',
        scoreA: undefined,
        scoreB: undefined,
      };
    }
    const hasScores = typeof step.scoreA === 'number' && typeof step.scoreB === 'number';
    return {
      ...step,
      defaultWinner: null,
      defaultWinLabel: null,
      status: hasScores ? step.status : 'UPCOMING',
    };
  });

  let nextCurrentMapName = prevConfig.currentMapName;
  if (nextWinner && wasLive) {
    // Advance LIVE automatically to the next uncompleted playable map in the series
    const nextPlayable = nextSteps.find(
      (s) =>
        s.id !== stepId &&
        (s.action === 'PICK' || s.action === 'DECIDER') &&
        !s.defaultWinner &&
        s.status !== 'COMPLETED',
    );
    if (nextPlayable) {
      nextSteps = nextSteps.map((s) =>
        s.id === nextPlayable.id ? { ...s, status: 'LIVE' } : s,
      );
      nextCurrentMapName = nextPlayable.mapName;
    }
  }

  return {
    ...prevConfig,
    teamASeriesScore: nextTeamASeriesScore,
    teamBSeriesScore: nextTeamBSeriesScore,
    currentMapName: nextCurrentMapName,
    vetoSteps: nextSteps,
  };
}

export type MapVetoOverlayLifecycle =
  | 'hidden'
  | 'entering'
  | 'visible'
  | 'exiting'
  | 'dismissed';

export interface MapVetoCardPhaseState {
  photoVisible: boolean;
  innerBarsVisible: boolean;
  banDimmed: boolean;
  exiting: boolean;
  exited: boolean;
  exitDelayMs: number;
}

export function computeMapVetoTimelineExitStartMs(cardCount: number): number {
  const safeCount = Math.max(1, Math.min(MAP_VETO_CARD_COUNT, cardCount));
  const lastCardStartMs = (safeCount - 1) * MAP_VETO_CARD_STAGGER_MS;
  const lastCardFinishMs =
    lastCardStartMs +
    Math.max(
      MAP_VETO_PHOTO_ENTER_MS,
      MAP_VETO_INNER_SNAP_DELAY_MS + MAP_VETO_INNER_SNAP_MS,
    );
  return lastCardFinishMs + MAP_VETO_HOLD_AFTER_7TH_MS;
}

export function computeMapVetoTimelineExitCompleteMs(cardCount: number): number {
  const safeCount = Math.max(1, Math.min(MAP_VETO_CARD_COUNT, cardCount));
  const exitStartMs = computeMapVetoTimelineExitStartMs(safeCount);
  return (
    exitStartMs +
    Math.max(0, safeCount - 1) * MAP_VETO_EXIT_STAGGER_MS +
    MAP_VETO_EXIT_DURATION_MS
  );
}

export function computeMapVetoOverlayLifecycle(params: {
  cardCount: number;
  elapsedMs: number;
  hasStartedEntry: boolean;
  isLiveIncrementalMode?: boolean;
  settledImmediately?: boolean;
}): MapVetoOverlayLifecycle {
  const {
    cardCount,
    elapsedMs,
    hasStartedEntry,
    isLiveIncrementalMode = false,
    settledImmediately = false,
  } = params;

  if (cardCount <= 0) return 'hidden';
  if (settledImmediately) return 'visible';
  if (!hasStartedEntry) return 'hidden';
  if (isLiveIncrementalMode) return 'visible';

  const safeCount = Math.max(1, Math.min(MAP_VETO_CARD_COUNT, cardCount));
  const lastCardRevealDoneMs =
    (safeCount - 1) * MAP_VETO_CARD_STAGGER_MS +
    Math.max(MAP_VETO_PHOTO_ENTER_MS, MAP_VETO_INNER_SNAP_DELAY_MS + MAP_VETO_INNER_SNAP_MS);
  const exitStartMs = computeMapVetoTimelineExitStartMs(safeCount);
  const exitCompleteMs = computeMapVetoTimelineExitCompleteMs(safeCount);

  if (elapsedMs < lastCardRevealDoneMs) return 'entering';
  if (elapsedMs < exitStartMs) return 'visible';
  if (elapsedMs < exitCompleteMs) return 'exiting';
  return 'dismissed';
}

export function computeMapVetoCardPhaseState(params: {
  cardIndex: number;
  cardCount: number;
  elapsedMs: number;
  action: VetoStep['action'];
  settledImmediately?: boolean;
}): MapVetoCardPhaseState {
  const { cardIndex, cardCount, elapsedMs, action, settledImmediately } = params;
  if (settledImmediately) {
    return {
      photoVisible: true,
      innerBarsVisible: true,
      banDimmed: action === 'BAN',
      exiting: false,
      exited: false,
      exitDelayMs: 0,
    };
  }

  const cardStartMs = cardIndex * MAP_VETO_CARD_STAGGER_MS;
  const innerSnapAtMs = cardStartMs + MAP_VETO_INNER_SNAP_DELAY_MS;
  const exitStartMs = computeMapVetoTimelineExitStartMs(cardCount);
  const exitDelayMs = cardIndex * MAP_VETO_EXIT_STAGGER_MS;
  const cardExitAtMs = exitStartMs + exitDelayMs;

  const photoVisible = elapsedMs >= cardStartMs;
  const innerBarsVisible = elapsedMs >= innerSnapAtMs;
  const banDimmed = action === 'BAN' && innerBarsVisible;
  const exiting = elapsedMs >= cardExitAtMs;
  const exited = elapsedMs >= cardExitAtMs + MAP_VETO_EXIT_DURATION_MS;

  return {
    photoVisible,
    innerBarsVisible,
    banDimmed,
    exiting,
    exited,
    exitDelayMs,
  };
}

/**
 * Returns true when the in-game HUD should hide map-info panels (the top-left radar
 * Map Info bar and the top-right freezetime Series Maps stack). In BO1 matches there
 * is only a single map with no multi-map pick breakdown, so both panels stay hidden.
 */
export function shouldHideHudMapInfoPanels(seriesFormat: SeriesFormat | undefined): boolean {
  return seriesFormat === 'BO1';
}

/**
 * Resolves the playable series map steps (PICK & DECIDER) shown in the top-right
 * freezetime Series Maps panel. Returns an empty array for BO1 matches so the panel
 * stays hidden and the Players Alive module remains visible.
 */
export function resolveHudSeriesMapSteps(
  vetoSteps: VetoStep[],
  seriesFormat: SeriesFormat | undefined,
): VetoStep[] {
  if (shouldHideHudMapInfoPanels(seriesFormat)) {
    return [];
  }
  return vetoSteps.filter((step) => step.action === 'PICK' || step.action === 'DECIDER');
}

