import type {
  HalftimeFormat,
  LivePlayerState,
  RoundHistoryEntry,
  RoundWinCondition,
  SeriesFormat,
  TacticalTimeoutState,
  TeamMetadata,
  TeamSide,
  TimeoutCallingSide,
  VetoStep,
} from '../types/stagex';
import { MAP_DISPLAY_NAMES } from './defaultData';

export const TACTICAL_TIMEOUT_MAX_COUNT = 4;
export const TACTICAL_TIMEOUT_UPPER_LIMIT = 6;
export const TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC = 30;
export const TIMEOUT_CAROUSEL_INTERVAL_MS = 4500;
export const TIMEOUT_CAROUSEL_CARD_COUNT = 2;

export interface Cs2LossBonusInfo {
  consecutiveLosses: number;
  amount: number;
  tier: number; // 1..5
  maxTier: number;
}

export interface TeamTimeoutEconomySummary {
  teamBank: number;
  equipmentValue: number;
  minNextRoundMoney: number;
  lossBonus: number;
  lossBonusTier: number;
  consecutiveLosses: number;
  playerCount: number;
}

export interface DualTeamTimeoutEconomy {
  teamA: TeamTimeoutEconomySummary;
  teamB: TeamTimeoutEconomySummary;
}

export type TimeoutEconomyPlayerInput = Pick<LivePlayerState, 'money'> &
  Partial<
    Pick<
      LivePlayerState,
      'equipValue' | 'isAlive' | 'armor' | 'helmet' | 'hasDefuseKit' | 'weapons' | 'utility'
    >
  >;

const WEAPON_PRICE_MAP: Record<string, number> = {
  awp: 4750,
  scar20: 5000,
  g3sg1: 5000,
  m249: 5200,
  aug: 3300,
  sg556: 3000,
  m4a1: 3100,
  m4a4: 3100,
  m4a1_silencer: 2900,
  ak47: 2700,
  p90: 2350,
  famas: 2050,
  galilar: 1800,
  ssg08: 1700,
  negev: 1700,
  xm1014: 2000,
  mp7: 1500,
  mp5sd: 1500,
  bizon: 1400,
  mag7: 1300,
  sawedoff: 1100,
  mp9: 1250,
  ump45: 1200,
  mac10: 1050,
  nova: 1050,
  deagle: 700,
  revolver: 600,
  fiveseven: 500,
  tec9: 500,
  cz75a: 500,
  elite: 300,
  p250: 300,
  usp_silencer: 200,
  hkp2000: 200,
  glock: 200,
  taser: 200,
};

const UTILITY_PRICE_MAP: Record<string, number> = {
  smoke: 300,
  flash: 200,
  he: 300,
  molotov: 400,
  incgrenade: 500,
};

export function estimatePlayerEquipmentValue(player: TimeoutEconomyPlayerInput): number {
  if (player.isAlive === false) return 0;

  if (typeof player.equipValue === 'number' && Number.isFinite(player.equipValue)) {
    return Math.max(0, Math.round(player.equipValue));
  }

  let total = 0;

  if (typeof player.armor === 'number' && player.armor > 0) {
    total += player.helmet ? 1000 : 650;
  }
  if (player.hasDefuseKit) {
    total += 400;
  }

  const weapons = Array.isArray(player.weapons) ? player.weapons : [];
  for (const rawWep of weapons) {
    const clean = (rawWep || '').toLowerCase().replace(/^weapon_/, '').trim();
    if (!clean || clean.includes('knife') || clean === 'c4') continue;
    if (WEAPON_PRICE_MAP[clean]) {
      total += WEAPON_PRICE_MAP[clean];
    }
  }

  const utility = Array.isArray(player.utility) ? player.utility : [];
  for (const util of utility) {
    total += UTILITY_PRICE_MAP[util] ?? 0;
  }

  return total;
}

export interface HalfByHalfRecord {
  h1A: number;
  h1B: number;
  h2A: number;
  h2B: number;
  otA: number;
  otB: number;
  hasSecondHalf: boolean;
  hasOt: boolean;
  currentHalfLabel: '1ST HALF' | '2ND HALF' | 'OVERTIME';
}

export interface SeriesVetoMapEntry {
  id: string;
  mapName: string;
  displayName: string;
  action: 'PICK' | 'DECIDER';
  pickerTag: string;
  status: VetoStep['status'];
  scoreA?: number;
  scoreB?: number;
  isCurrent: boolean;
}

export interface SeriesVetoStatusSummary {
  seriesFormat: SeriesFormat;
  maps: SeriesVetoMapEntry[];
  activeMap: SeriesVetoMapEntry | null;
}

export type TacticalTimeoutCommand =
  | {
      type: 'START';
      side: TimeoutCallingSide;
      durationSec?: number;
    }
  | {
      type: 'STOP';
    }
  | {
      type: 'SET_SLIDE';
      slideIndex: number;
    }
  | {
      type: 'SET_COUNTS';
      ctTimeoutsRemaining?: number;
      tTimeoutsRemaining?: number;
      maxTimeouts?: number;
    };

export function createInitialTacticalTimeoutState(): TacticalTimeoutState {
  return {
    isActive: false,
    callingSide: null,
    callingTeamName: '',
    durationSec: TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC,
    startedAtMs: null,
    endsAtMs: null,
    ctTimeoutsRemaining: TACTICAL_TIMEOUT_MAX_COUNT,
    tTimeoutsRemaining: TACTICAL_TIMEOUT_MAX_COUNT,
    maxTimeouts: TACTICAL_TIMEOUT_MAX_COUNT,
    carouselSlideIndex: 0,
    carouselIntervalMs: TIMEOUT_CAROUSEL_INTERVAL_MS,
    carouselLastAdvancedAtMs: null,
    source: 'NONE',
  };
}

export function clampTimeoutCount(value: number | undefined, maxCount = TACTICAL_TIMEOUT_MAX_COUNT): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return maxCount;
  return Math.max(0, Math.min(maxCount, Math.round(value)));
}

/**
 * Converts remaining tactical timeouts into timeouts CALLED so far (1/4 -> 4/4).
 * Clamps strictly to [1, maxTimeouts] while a timeout is active so the 1st timeout
 * always reads 1/4 even before GSI updates the remaining counter.
 */
export function computeTimeoutsCalledSummary(
  remainingTimeouts: number,
  maxTimeouts = TACTICAL_TIMEOUT_MAX_COUNT,
  isActive = true,
): { timeoutsCalled: number; maxTimeouts: number; remainingTimeouts: number } {
  const safeMax = Math.max(1, Math.round(maxTimeouts || TACTICAL_TIMEOUT_MAX_COUNT));
  const safeRemaining = clampTimeoutCount(remainingTimeouts, safeMax);
  const rawCalled = safeMax - safeRemaining;
  const timeoutsCalled = isActive
    ? Math.max(1, Math.min(safeMax, rawCalled))
    : Math.max(0, Math.min(safeMax, rawCalled));
  return {
    timeoutsCalled,
    maxTimeouts: safeMax,
    remainingTimeouts: safeRemaining,
  };
}

/**
 * Computes official CS2 round loss bonus ($1400..$3400) from consecutive round losses (0..4+).
 */
export function computeCs2LossBonus(consecutiveLosses?: number): Cs2LossBonusInfo {
  const safeLosses =
    typeof consecutiveLosses === 'number' && Number.isFinite(consecutiveLosses)
      ? Math.max(0, Math.min(4, Math.round(consecutiveLosses)))
      : 0;
  return {
    consecutiveLosses: safeLosses,
    amount: 1400 + safeLosses * 500,
    tier: safeLosses + 1,
    maxTier: 5,
  };
}

export function computeTeamTimeoutEconomy(
  players: TimeoutEconomyPlayerInput[],
  consecutiveLosses?: number,
): TeamTimeoutEconomySummary {
  const teamBank = players.reduce(
    (sum, p) => sum + (Number.isFinite(p.money) ? Math.max(0, Math.round(p.money)) : 0),
    0,
  );
  const equipmentValue = players.reduce(
    (sum, p) => sum + estimatePlayerEquipmentValue(p),
    0,
  );
  const playerCount = Math.max(1, players.length || 5);
  const bonus = computeCs2LossBonus(consecutiveLosses);
  return {
    teamBank,
    equipmentValue,
    minNextRoundMoney: teamBank + playerCount * bonus.amount,
    lossBonus: bonus.amount,
    lossBonusTier: bonus.tier,
    consecutiveLosses: bonus.consecutiveLosses,
    playerCount,
  };
}

export function computeDualTeamTimeoutEconomy(params: {
  teamAPlayers: TimeoutEconomyPlayerInput[];
  teamBPlayers: TimeoutEconomyPlayerInput[];
  teamASide: 'CT' | 'T';
  ctConsecutiveRoundLosses?: number;
  tConsecutiveRoundLosses?: number;
}): DualTeamTimeoutEconomy {
  const teamALosses =
    params.teamASide === 'CT'
      ? params.ctConsecutiveRoundLosses ?? 0
      : params.tConsecutiveRoundLosses ?? 0;
  const teamBLosses =
    params.teamASide === 'CT'
      ? params.tConsecutiveRoundLosses ?? 0
      : params.ctConsecutiveRoundLosses ?? 0;

  return {
    teamA: computeTeamTimeoutEconomy(params.teamAPlayers, teamALosses),
    teamB: computeTeamTimeoutEconomy(params.teamBPlayers, teamBLosses),
  };
}

export function parseGsiRoundWinOutcome(rawOutcome: string): {
  winnerSide: TeamSide;
  reason: RoundWinCondition;
} | null {
  const clean = (rawOutcome || '').trim().toLowerCase();
  if (!clean) return null;

  let winnerSide: TeamSide | null = null;
  if (clean.startsWith('ct_') || clean === 'ct') {
    winnerSide = 'CT';
  } else if (clean.startsWith('t_') || clean === 't') {
    winnerSide = 'T';
  }
  if (!winnerSide) return null;

  let reason: RoundWinCondition = 'ELIMINATION';
  if (clean.includes('defuse')) {
    reason = 'DEFUSE';
  } else if (clean.includes('bomb') || clean.includes('explod')) {
    reason = 'BOMB';
  } else if (clean.includes('time')) {
    reason = 'TIME';
  } else {
    reason = 'ELIMINATION';
  }

  return { winnerSide, reason };
}

export function formatRoundWinOutcomeString(
  winnerSide: TeamSide,
  winReason?: string,
  bombState?: string | null,
): string {
  const reasonClean = (winReason || '').trim().toLowerCase();
  const bombClean = (bombState || '').trim().toLowerCase();

  if (winnerSide === 'CT') {
    if (bombClean === 'defused' || reasonClean.includes('defuse')) {
      return 'ct_win_defuse';
    }
    if (reasonClean.includes('time')) {
      return 'ct_win_time';
    }
    return 'ct_win_elimination';
  }

  if (bombClean === 'exploded' || reasonClean.includes('bomb') || reasonClean.includes('explod')) {
    return 't_win_bomb';
  }
  return 't_win_elimination';
}

export function parseRoundHistory(roundWins?: Record<string, string>): RoundHistoryEntry[] {
  if (!roundWins || typeof roundWins !== 'object') return [];
  const entries: RoundHistoryEntry[] = [];
  for (const [key, rawValue] of Object.entries(roundWins)) {
    const round = Number.parseInt(key, 10);
    if (!Number.isFinite(round) || round < 1) continue;
    if (typeof rawValue !== 'string') continue;
    const parsed = parseGsiRoundWinOutcome(rawValue);
    if (!parsed) continue;
    entries.push({
      round,
      winnerSide: parsed.winnerSide,
      reason: parsed.reason,
    });
  }
  return entries.sort((a, b) => a.round - b.round);
}

export interface MergeGsiRoundWinsParams {
  previousRoundWins?: Record<string, string>;
  incomingRoundWins?: Record<string, string> | null;
  ctScore: number;
  tScore: number;
  prevCtScore?: number;
  prevTScore?: number;
  roundPhase?: string;
  winTeam?: TeamSide | null;
  bombState?: string | null;
  hasAliveTerrorist?: boolean;
  halftimeFormat?: HalftimeFormat;
  isMapChanged?: boolean;
  isFreshMatchReset?: boolean;
  isBackwardSeek?: boolean;
  isForwardSeek?: boolean;
}

/**
 * Merges incoming CS2 / CS:GO GSI `map.round_wins` into the accumulated round history map.
 * Handles all real-world CS2 Overtime quirks:
 * 1. Absolute OT keys (`"25"`, `"26"`, ...) — merged directly.
 * 2. Per-OT relative resets (`"1".."6"` while `totalScore > regMax`) — remapped onto the active OT period (`25..30`, `31..36`, ...).
 * 3. Continuous OT-from-1 resets (`"1".."N"` across multiple OTs) — remapped onto `regMax + k`.
 * 4. Regulation-frozen payloads (`"1".."24"` resent during OT) — preserves recorded OT rounds and synthesizes missing OT completions unconditionally on `round.phase === 'over'` or single-round score increments.
 */
export function mergeGsiRoundWins(params: MergeGsiRoundWinsParams): Record<string, string> {
  const halfLength = params.halftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const regMax = halfLength * 2;
  const ctScore = Math.max(0, Math.round(Number.isFinite(params.ctScore) ? params.ctScore : 0));
  const tScore = Math.max(0, Math.round(Number.isFinite(params.tScore) ? params.tScore : 0));
  const totalScore = ctScore + tScore;
  const prevCtScore =
    typeof params.prevCtScore === 'number' && Number.isFinite(params.prevCtScore)
      ? Math.max(0, Math.round(params.prevCtScore))
      : undefined;
  const prevTScore =
    typeof params.prevTScore === 'number' && Number.isFinite(params.prevTScore)
      ? Math.max(0, Math.round(params.prevTScore))
      : undefined;
  const prevTotalScore =
    prevCtScore !== undefined && prevTScore !== undefined ? prevCtScore + prevTScore : undefined;

  const roundPhase = (params.roundPhase ?? '').trim().toLowerCase();
  const maxAllowedOnSeek = roundPhase === 'over' ? totalScore + 1 : totalScore;

  const incomingParsed: Array<[number, string]> = [];
  if (params.incomingRoundWins && typeof params.incomingRoundWins === 'object') {
    for (const [k, v] of Object.entries(params.incomingRoundWins)) {
      const rNum = Number.parseInt(k, 10);
      if (!Number.isFinite(rNum) || rNum < 1) continue;
      if (params.isBackwardSeek && rNum > maxAllowedOnSeek) continue;
      if (typeof v !== 'string' || v.trim() === '') continue;
      incomingParsed.push([rNum, v.trim()]);
    }
  }

  const hasIncoming = incomingParsed.length > 0;

  let next: Record<string, string> =
    params.isMapChanged ||
    params.isFreshMatchReset ||
    (totalScore === 0 && !hasIncoming) ||
    (params.isForwardSeek && !hasIncoming)
      ? {}
      : { ...(params.previousRoundWins ?? {}) };

  if (params.isBackwardSeek) {
    const pruned: Record<string, string> = {};
    for (const [k, v] of Object.entries(next)) {
      const rNum = Number.parseInt(k, 10);
      if (Number.isFinite(rNum) && rNum >= 1 && rNum <= maxAllowedOnSeek) {
        pruned[String(rNum)] = v;
      }
    }
    next = pruned;
  }

  const isOvertimeScores = totalScore > regMax;

  if (hasIncoming) {
    let minKey = Number.POSITIVE_INFINITY;
    let maxKey = 0;
    for (const [rNum] of incomingParsed) {
      if (rNum < minKey) minKey = rNum;
      if (rNum > maxKey) maxKey = rNum;
    }

    if (!isOvertimeScores) {
      const replaced: Record<string, string> = {};
      for (const [rNum, val] of incomingParsed) {
        replaced[String(rNum)] = val;
      }
      next = replaced;
    } else {
      const otCompleted = totalScore - regMax;
      const currentOtPeriodIndex = Math.floor((otCompleted - 1) / 6);
      const currentOtPeriodStart = regMax + currentOtPeriodIndex * 6 + 1;
      const otCompletedInPeriod = otCompleted - currentOtPeriodIndex * 6;

      if (maxKey > regMax) {
        // Authoritative absolute overtime keys (e.g., "25", "26", ...)
        if (minKey === 1) {
          const rebuilt: Record<string, string> = {};
          for (const [rNum, val] of incomingParsed) {
            rebuilt[String(rNum)] = val;
          }
          // Preserve any already-synthesized latest OT round if GSI lags by 1 tick
          for (const [k, val] of Object.entries(next)) {
            const rNum = Number.parseInt(k, 10);
            if (
              Number.isFinite(rNum) &&
              rNum > maxKey &&
              rNum <= maxAllowedOnSeek &&
              !rebuilt[String(rNum)]
            ) {
              rebuilt[String(rNum)] = val;
            }
          }
          next = rebuilt;
        } else {
          for (const [rNum, val] of incomingParsed) {
            next[String(rNum)] = val;
          }
        }
      } else if (
        maxKey <= 6 &&
        incomingParsed.length <= 6 &&
        maxKey <= otCompletedInPeriod
      ) {
        // CS2 per-OT reset: keys "1".."6" represent rounds within the active 6-round OT period
        for (const [rNum, val] of incomingParsed) {
          const mappedRound = currentOtPeriodStart + (rNum - 1);
          next[String(mappedRound)] = val;
        }
      } else if (
        currentOtPeriodIndex >= 1 &&
        maxKey > 6 &&
        maxKey <= otCompleted &&
        maxKey < regMax
      ) {
        // Server reset round_wins once when OT1 began ("1".."N" across multiple OTs)
        for (const [rNum, val] of incomingParsed) {
          const mappedRound = regMax + rNum;
          next[String(mappedRound)] = val;
        }
      } else if (maxKey > 6) {
        // Regulation-frozen payload (e.g. "1".."24" resent during OT): update regulation keys without wiping OT keys
        for (const [rNum, val] of incomingParsed) {
          next[String(rNum)] = val;
        }
      }
      // Note: If maxKey <= 6 && maxKey > otCompletedInPeriod (e.g. stale OT1 "1".."6" lingering on OT2 R1),
      // skip overwriting so neither regulation "1".."6" nor OT2 "31".."36" is corrupted.
    }
  }

  // Unconditionally synthesize the just-finished round if round_wins did not include it (critical in CS2 OT)
  if (roundPhase === 'over' && (params.winTeam === 'CT' || params.winTeam === 'T')) {
    const completedRound = totalScore;
    if (completedRound >= 1 && !next[String(completedRound)]) {
      const inferredReason =
        params.winTeam === 'CT' &&
        (params.bombState ?? '').trim().toLowerCase() !== 'defused' &&
        params.hasAliveTerrorist === true
          ? 'time'
          : undefined;
      next[String(completedRound)] = formatRoundWinOutcomeString(
        params.winTeam,
        inferredReason,
        params.bombState ?? null,
      );
    }
  }

  // Score-delta fallback if a round-over tick was missed/dropped between packets
  if (
    !params.isMapChanged &&
    !params.isFreshMatchReset &&
    !params.isBackwardSeek &&
    !params.isForwardSeek &&
    prevCtScore !== undefined &&
    prevTScore !== undefined &&
    prevTotalScore !== undefined &&
    totalScore === prevTotalScore + 1 &&
    !next[String(totalScore)]
  ) {
    const isSwapBoundary =
      totalScore === halfLength ||
      (totalScore > regMax && (totalScore - regMax) % 3 === 0);
    const didSidesSwapAlready = isSwapBoundary && roundPhase !== 'over';

    let inferredWinnerSide: TeamSide | null = null;
    if (didSidesSwapAlready) {
      if (tScore === prevCtScore + 1 && ctScore === prevTScore) {
        inferredWinnerSide = 'CT';
      } else if (ctScore === prevTScore + 1 && tScore === prevCtScore) {
        inferredWinnerSide = 'T';
      }
    } else {
      if (ctScore === prevCtScore + 1 && tScore === prevTScore) {
        inferredWinnerSide = 'CT';
      } else if (tScore === prevTScore + 1 && ctScore === prevCtScore) {
        inferredWinnerSide = 'T';
      }
    }

    if (inferredWinnerSide) {
      next[String(totalScore)] = formatRoundWinOutcomeString(
        inferredWinnerSide,
        undefined,
        params.bombState ?? null,
      );
    }
  }

  return next;
}

/**
 * Resolves which side (CT or T) Team A was playing on during a specific historical round,
 * taking CS2 MR12 (12-round halves, 3-round OT halves) or CS:GO MR15 halftime swaps into account.
 */
export function resolveTeamASideForHistoricalRound(
  roundNumber: number,
  totalCompletedRounds: number,
  currentTeamASide: TeamSide,
  halftimeFormat?: HalftimeFormat,
): TeamSide {
  const halfLength = halftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const regMax = halfLength * 2;
  const flipSide = (side: TeamSide): TeamSide => (side === 'CT' ? 'T' : 'CT');

  const getHalfParity = (r: number): number => {
    if (r <= halfLength) return 0; // H1
    if (r <= regMax) return 1; // H2
    // OT halves are 3 rounds each; first OT half (rounds 25..27) matches H2 side
    const otOffset = r - regMax - 1;
    const otHalfIndex = Math.floor(otOffset / 3);
    return (1 + otHalfIndex) % 2;
  };

  // Current playing round parity is based on totalCompletedRounds + 1
  const currentRound = Math.max(1, totalCompletedRounds + 1);
  const currentParity = getHalfParity(currentRound);
  const targetParity = getHalfParity(Math.max(1, roundNumber));

  return currentParity === targetParity ? currentTeamASide : flipSide(currentTeamASide);
}

export function computeWinStreaksFromRoundHistory(
  history: RoundHistoryEntry[],
  currentTeamASide: TeamSide,
  halftimeFormat?: HalftimeFormat,
): { teamAWinStreak: number; teamBWinStreak: number } {
  if (history.length === 0) {
    return { teamAWinStreak: 0, teamBWinStreak: 0 };
  }

  const totalCompletedRounds = history[history.length - 1].round;
  const resolveWinnerIsTeamA = (entry: RoundHistoryEntry): boolean => {
    const teamASideInRound = resolveTeamASideForHistoricalRound(
      entry.round,
      totalCompletedRounds,
      currentTeamASide,
      halftimeFormat,
    );
    return entry.winnerSide === teamASideInRound;
  };

  const latestWinnerIsA = resolveWinnerIsTeamA(history[history.length - 1]);
  let streak = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (i < history.length - 1 && history[i].round !== history[i + 1].round - 1) {
      break;
    }
    if (resolveWinnerIsTeamA(history[i]) === latestWinnerIsA) {
      streak += 1;
    } else {
      break;
    }
  }

  return latestWinnerIsA
    ? { teamAWinStreak: streak, teamBWinStreak: 0 }
    : { teamAWinStreak: 0, teamBWinStreak: streak };
}

export interface DualTeamWinStreakSummary {
  teamAWinStreak: number;
  teamBWinStreak: number;
  teamAOnFire: boolean;
  teamBOnFire: boolean;
}

export function resolveDualTeamWinStreaks(params: {
  teamAWinStreak?: number;
  teamBWinStreak?: number;
  roundHistory: RoundHistoryEntry[];
  teamASide: TeamSide;
  halftimeFormat?: HalftimeFormat;
}): DualTeamWinStreakSummary {
  const explicitA = Math.max(0, Math.floor(params.teamAWinStreak ?? 0));
  const explicitB = Math.max(0, Math.floor(params.teamBWinStreak ?? 0));

  let resolvedA = explicitA;
  let resolvedB = explicitB;

  if (explicitA === 0 && explicitB === 0 && params.roundHistory.length > 0) {
    const fromHistory = computeWinStreaksFromRoundHistory(
      params.roundHistory,
      params.teamASide,
      params.halftimeFormat,
    );
    resolvedA = fromHistory.teamAWinStreak;
    resolvedB = fromHistory.teamBWinStreak;
  }

  return {
    teamAWinStreak: resolvedA,
    teamBWinStreak: resolvedB,
    teamAOnFire: resolvedA >= 5,
    teamBOnFire: resolvedB >= 5,
  };
}

/**
 * Computes half-by-half round score breakdown (`H1`, `H2`, and `OT` if applicable).
 */
export function computeHalfByHalfRecord(params: {
  teamAScore: number;
  teamBScore: number;
  teamAFirstHalfScore?: number;
  teamBFirstHalfScore?: number;
  halftimeFormat?: HalftimeFormat;
}): HalfByHalfRecord {
  const halfLength = params.halftimeFormat === 'CSGO_MR15' ? 15 : 12;
  const regMax = halfLength * 2;
  const safeA = Math.max(0, Math.round(params.teamAScore));
  const safeB = Math.max(0, Math.round(params.teamBScore));
  const total = safeA + safeB;

  if (total <= halfLength && safeA <= halfLength && safeB <= halfLength) {
    return {
      h1A: safeA,
      h1B: safeB,
      h2A: 0,
      h2B: 0,
      otA: 0,
      otB: 0,
      hasSecondHalf: false,
      hasOt: false,
      currentHalfLabel: '1ST HALF',
    };
  }

  let h1A =
    typeof params.teamAFirstHalfScore === 'number' && Number.isFinite(params.teamAFirstHalfScore)
      ? Math.max(0, Math.min(halfLength, Math.round(params.teamAFirstHalfScore)))
      : Math.min(halfLength, safeA);
  let h1B =
    typeof params.teamBFirstHalfScore === 'number' && Number.isFinite(params.teamBFirstHalfScore)
      ? Math.max(0, Math.min(halfLength, Math.round(params.teamBFirstHalfScore)))
      : Math.max(0, halfLength - h1A);

  if (h1A + h1B !== halfLength) {
    h1A = Math.min(halfLength, Math.min(safeA, halfLength));
    h1B = Math.max(0, halfLength - h1A);
    if (h1B > safeB) {
      h1B = Math.min(halfLength, safeB);
      h1A = Math.max(0, halfLength - h1B);
    }
  }

  if (total > regMax) {
    const otA = Math.max(0, safeA - halfLength);
    const otB = Math.max(0, safeB - halfLength);
    const h2A = Math.max(0, halfLength - h1A);
    const h2B = Math.max(0, halfLength - h1B);
    return {
      h1A,
      h1B,
      h2A,
      h2B,
      otA,
      otB,
      hasSecondHalf: true,
      hasOt: true,
      currentHalfLabel: 'OVERTIME',
    };
  }

  return {
    h1A,
    h1B,
    h2A: Math.max(0, safeA - h1A),
    h2B: Math.max(0, safeB - h1B),
    otA: 0,
    otB: 0,
    hasSecondHalf: true,
    hasOt: false,
    currentHalfLabel: '2ND HALF',
  };
}

export function normalizeMapDisplayName(rawMapName: string): string {
  const clean = (rawMapName || '').trim().toLowerCase();
  if (!clean) return 'MIRAGE';
  if (MAP_DISPLAY_NAMES[clean]) return MAP_DISPLAY_NAMES[clean].toUpperCase();
  const withPrefix = clean.startsWith('de_') ? clean : `de_${clean}`;
  if (MAP_DISPLAY_NAMES[withPrefix]) return MAP_DISPLAY_NAMES[withPrefix].toUpperCase();
  return clean.replace(/^de_/, '').toUpperCase();
}

export function summarizeSeriesVetoStatus(
  vetoSteps: VetoStep[],
  currentMapName: string,
  teams: TeamMetadata[],
  seriesFormat: SeriesFormat,
): SeriesVetoStatusSummary {
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const normalizedCurrent = (currentMapName || '').trim().toLowerCase().replace(/^de_/, '');

  const playableSteps = (Array.isArray(vetoSteps) ? vetoSteps : []).filter(
    (step) => step && step.action !== 'BAN',
  );

  const hasExplicitLive = playableSteps.some((step) => step.status === 'LIVE');

  const maps: SeriesVetoMapEntry[] = playableSteps.map((step) => {
    const team = step.teamId ? teamById.get(step.teamId) : undefined;
    const shortTag = (team?.displayShortName || team?.shortName || '').trim().toUpperCase();
    const action: 'PICK' | 'DECIDER' = step.action === 'DECIDER' ? 'DECIDER' : 'PICK';
    const pickerTag =
      action === 'DECIDER' ? 'DECIDER' : shortTag ? `${shortTag} PICK` : 'TEAM PICK';
    const stepCleanMap = (step.mapName || '').trim().toLowerCase().replace(/^de_/, '');
    const isCurrent =
      step.status === 'LIVE' ||
      (!hasExplicitLive && Boolean(normalizedCurrent) && stepCleanMap === normalizedCurrent);

    return {
      id: step.id,
      mapName: step.mapName,
      displayName: normalizeMapDisplayName(step.mapName),
      action,
      pickerTag,
      status: step.status,
      scoreA: step.scoreA,
      scoreB: step.scoreB,
      isCurrent,
    };
  });

  if (maps.length === 0) {
    const fallbackMap: SeriesVetoMapEntry = {
      id: 'active-series-map',
      mapName: currentMapName || 'de_mirage',
      displayName: normalizeMapDisplayName(currentMapName || 'de_mirage'),
      action: seriesFormat === 'BO1' ? 'DECIDER' : 'PICK',
      pickerTag: seriesFormat === 'BO1' ? 'DECIDER' : 'ACTIVE MAP',
      status: 'LIVE',
      isCurrent: true,
    };
    return {
      seriesFormat,
      maps: [fallbackMap],
      activeMap: fallbackMap,
    };
  }

  const activeMap = maps.find((m) => m.isCurrent) ?? maps[0] ?? null;
  return {
    seriesFormat,
    maps,
    activeMap,
  };
}

export function stepTimeoutFromGsi(
  prev: TacticalTimeoutState,
  params: {
    phaseCountdownType?: string | null;
    roundPhase?: string | null;
    mapPhase?: string | null;
    roundNumber?: number;
    phaseEndsInSec?: number;
    ctTimeoutsRemaining?: number;
    tTimeoutsRemaining?: number;
    ctTeamName: string;
    tTeamName: string;
    nowMs: number;
  },
): { state: TacticalTimeoutState; changed: boolean } {
  const phaseType = (params.phaseCountdownType ?? '').trim().toLowerCase();
  const roundType = (params.roundPhase ?? '').trim().toLowerCase();
  const mapPhase = (params.mapPhase ?? '').trim().toLowerCase();

  const isCtTimeout = phaseType === 'timeout_ct' || roundType === 'timeout_ct';
  const isTTimeout = phaseType === 'timeout_t' || roundType === 'timeout_t';
  const isAdminPause =
    phaseType === 'admin_pause' ||
    phaseType === 'admin_paused' ||
    roundType === 'admin_pause' ||
    roundType === 'admin_paused';
  const isTechPause =
    phaseType === 'paused' ||
    phaseType === 'pause' ||
    roundType === 'paused' ||
    roundType === 'pause';
  const isPausedNoTimer = isAdminPause || isTechPause;

  const rawCt =
    typeof params.ctTimeoutsRemaining === 'number' && Number.isFinite(params.ctTimeoutsRemaining)
      ? Math.max(0, Math.round(params.ctTimeoutsRemaining))
      : undefined;
  const rawT =
    typeof params.tTimeoutsRemaining === 'number' && Number.isFinite(params.tTimeoutsRemaining)
      ? Math.max(0, Math.round(params.tTimeoutsRemaining))
      : undefined;

  let nextMaxTimeouts = Math.max(
    1,
    Math.min(TACTICAL_TIMEOUT_UPPER_LIMIT, Math.round(prev.maxTimeouts || TACTICAL_TIMEOUT_MAX_COUNT)),
  );

  // Proactively expand max circles if OT or server config grants more timeouts than current cap
  if (rawCt !== undefined && rawCt > nextMaxTimeouts) {
    nextMaxTimeouts = Math.min(TACTICAL_TIMEOUT_UPPER_LIMIT, rawCt);
  }
  if (rawT !== undefined && rawT > nextMaxTimeouts) {
    nextMaxTimeouts = Math.min(TACTICAL_TIMEOUT_UPPER_LIMIT, rawT);
  }

  // Proactively calibrate initial circle count (e.g. 3 for Premier/MM vs 4 for tournament MR12) during warmup / round 0
  const isPreMatchOrRoundZero =
    mapPhase === 'warmup' || (typeof params.roundNumber === 'number' && params.roundNumber <= 0);
  if (
    isPreMatchOrRoundZero &&
    !prev.isActive &&
    !isCtTimeout &&
    !isTTimeout &&
    !isPausedNoTimer &&
    rawCt !== undefined &&
    rawT !== undefined &&
    rawCt === rawT &&
    rawCt >= 1 &&
    rawCt <= TACTICAL_TIMEOUT_UPPER_LIMIT
  ) {
    nextMaxTimeouts = rawCt;
  }

  const nextCtCount =
    rawCt !== undefined
      ? clampTimeoutCount(rawCt, nextMaxTimeouts)
      : clampTimeoutCount(prev.ctTimeoutsRemaining, nextMaxTimeouts);
  const nextTCount =
    rawT !== undefined
      ? clampTimeoutCount(rawT, nextMaxTimeouts)
      : clampTimeoutCount(prev.tTimeoutsRemaining, nextMaxTimeouts);

  if (isCtTimeout || isTTimeout || isPausedNoTimer) {
    const callingSide: TimeoutCallingSide = isAdminPause
      ? 'ADMIN_PAUSE'
      : isTechPause
      ? 'PAUSED'
      : isCtTimeout
      ? 'CT'
      : 'T';
    const callingTeamName =
      callingSide === 'ADMIN_PAUSE'
        ? 'ADMIN PAUSE'
        : callingSide === 'PAUSED'
        ? 'TECHNICAL PAUSE'
        : callingSide === 'CT'
        ? params.ctTeamName
        : params.tTeamName;
    const isContinuingSameSide = prev.isActive && prev.callingSide === callingSide;
    const endsIn =
      typeof params.phaseEndsInSec === 'number' && Number.isFinite(params.phaseEndsInSec)
        ? Math.max(0, params.phaseEndsInSec)
        : TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC;
    const durationSec = isPausedNoTimer
      ? 0
      : isContinuingSameSide
      ? Math.max(prev.durationSec, Math.ceil(endsIn), TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC)
      : Math.max(TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC, Math.ceil(endsIn));
    const endsAtMs = isPausedNoTimer ? null : params.nowMs + endsIn * 1000;

    const next: TacticalTimeoutState = {
      ...prev,
      isActive: true,
      callingSide,
      callingTeamName,
      durationSec,
      startedAtMs: isContinuingSameSide ? prev.startedAtMs ?? params.nowMs : params.nowMs,
      endsAtMs,
      ctTimeoutsRemaining: nextCtCount,
      tTimeoutsRemaining: nextTCount,
      maxTimeouts: nextMaxTimeouts,
      carouselSlideIndex: isContinuingSameSide
        ? ((prev.carouselSlideIndex % TIMEOUT_CAROUSEL_CARD_COUNT) + TIMEOUT_CAROUSEL_CARD_COUNT) %
          TIMEOUT_CAROUSEL_CARD_COUNT
        : 0,
      carouselLastAdvancedAtMs: isContinuingSameSide
        ? prev.carouselLastAdvancedAtMs ?? params.nowMs
        : params.nowMs,
      source: 'GSI',
    };

    const changed =
      prev.isActive !== next.isActive ||
      prev.callingSide !== next.callingSide ||
      prev.callingTeamName !== next.callingTeamName ||
      prev.ctTimeoutsRemaining !== next.ctTimeoutsRemaining ||
      prev.tTimeoutsRemaining !== next.tTimeoutsRemaining ||
      prev.maxTimeouts !== next.maxTimeouts ||
      prev.source !== next.source ||
      Math.abs((prev.endsAtMs ?? 0) - (next.endsAtMs ?? 0)) > 750;

    return { state: next, changed };
  }

  // Non-timeout GSI phase: close active GSI timeout, but leave active manual DIRECTOR timeout intact
  if (prev.source === 'GSI' && prev.isActive) {
    const next: TacticalTimeoutState = {
      ...prev,
      isActive: false,
      callingSide: null,
      callingTeamName: '',
      startedAtMs: null,
      endsAtMs: null,
      ctTimeoutsRemaining: nextCtCount,
      tTimeoutsRemaining: nextTCount,
      maxTimeouts: nextMaxTimeouts,
      carouselLastAdvancedAtMs: null,
      source: 'NONE',
    };
    return { state: next, changed: true };
  }

  if (
    nextCtCount !== prev.ctTimeoutsRemaining ||
    nextTCount !== prev.tTimeoutsRemaining ||
    nextMaxTimeouts !== prev.maxTimeouts
  ) {
    return {
      state: {
        ...prev,
        ctTimeoutsRemaining: nextCtCount,
        tTimeoutsRemaining: nextTCount,
        maxTimeouts: nextMaxTimeouts,
      },
      changed: true,
    };
  }

  return { state: prev, changed: false };
}

export function applyTimeoutCommand(
  prev: TacticalTimeoutState,
  command: TacticalTimeoutCommand,
  teamNames: { ctTeamName: string; tTeamName: string },
  nowMs: number,
): TacticalTimeoutState {
  if (command.type === 'STOP') {
    return {
      ...prev,
      isActive: false,
      callingSide: null,
      callingTeamName: '',
      startedAtMs: null,
      endsAtMs: null,
      carouselLastAdvancedAtMs: null,
      source: 'NONE',
    };
  }

  if (command.type === 'SET_SLIDE') {
    const wrapped =
      ((Math.trunc(command.slideIndex) % TIMEOUT_CAROUSEL_CARD_COUNT) +
        TIMEOUT_CAROUSEL_CARD_COUNT) %
      TIMEOUT_CAROUSEL_CARD_COUNT;
    return {
      ...prev,
      carouselSlideIndex: wrapped,
      carouselLastAdvancedAtMs: nowMs,
    };
  }

  if (command.type === 'SET_COUNTS') {
    const requestedMax =
      command.maxTimeouts !== undefined && Number.isFinite(command.maxTimeouts)
        ? Math.max(1, Math.min(TACTICAL_TIMEOUT_UPPER_LIMIT, Math.round(command.maxTimeouts)))
        : Math.max(
            1,
            Math.min(
              TACTICAL_TIMEOUT_UPPER_LIMIT,
              Math.max(
                prev.maxTimeouts || TACTICAL_TIMEOUT_MAX_COUNT,
                command.ctTimeoutsRemaining ?? 0,
                command.tTimeoutsRemaining ?? 0,
              ),
            ),
          );
    return {
      ...prev,
      maxTimeouts: requestedMax,
      ctTimeoutsRemaining:
        command.ctTimeoutsRemaining !== undefined
          ? clampTimeoutCount(command.ctTimeoutsRemaining, requestedMax)
          : clampTimeoutCount(prev.ctTimeoutsRemaining, requestedMax),
      tTimeoutsRemaining:
        command.tTimeoutsRemaining !== undefined
          ? clampTimeoutCount(command.tTimeoutsRemaining, requestedMax)
          : clampTimeoutCount(prev.tTimeoutsRemaining, requestedMax),
    };
  }

  // START
  const side = command.side;
  const isPauseSide = side === 'PAUSED' || side === 'ADMIN_PAUSE';
  const durationSec = isPauseSide
    ? 0
    : Math.max(5, Math.round(command.durationSec ?? TACTICAL_TIMEOUT_DEFAULT_DURATION_SEC));
  const shouldConsumeOne = !prev.isActive || prev.callingSide !== side;

  const ctTimeoutsRemaining =
    side === 'CT' && shouldConsumeOne
      ? Math.max(0, prev.ctTimeoutsRemaining - 1)
      : prev.ctTimeoutsRemaining;
  const tTimeoutsRemaining =
    side === 'T' && shouldConsumeOne
      ? Math.max(0, prev.tTimeoutsRemaining - 1)
      : prev.tTimeoutsRemaining;

  const callingTeamName =
    side === 'ADMIN_PAUSE'
      ? 'ADMIN PAUSE'
      : side === 'PAUSED'
      ? 'TECHNICAL PAUSE'
      : side === 'CT'
      ? teamNames.ctTeamName
      : teamNames.tTeamName;

  return {
    ...prev,
    isActive: true,
    callingSide: side,
    callingTeamName,
    durationSec,
    startedAtMs: nowMs,
    endsAtMs: isPauseSide ? null : nowMs + durationSec * 1000,
    ctTimeoutsRemaining,
    tTimeoutsRemaining,
    carouselSlideIndex: 0,
    carouselLastAdvancedAtMs: nowMs,
    source: 'DIRECTOR',
  };
}

export function advanceTimeoutCarouselTick(
  state: TacticalTimeoutState,
  nowMs: number,
): { state: TacticalTimeoutState; changed: boolean } {
  if (!state.isActive) {
    return { state, changed: false };
  }

  const isPauseSide = state.callingSide === 'PAUSED' || state.callingSide === 'ADMIN_PAUSE';

  if (
    state.source === 'DIRECTOR' &&
    !isPauseSide &&
    state.endsAtMs !== null &&
    nowMs >= state.endsAtMs
  ) {
    return {
      state: {
        ...state,
        isActive: false,
        callingSide: null,
        callingTeamName: '',
        startedAtMs: null,
        endsAtMs: null,
        carouselLastAdvancedAtMs: null,
        source: 'NONE',
      },
      changed: true,
    };
  }

  if (isPauseSide) {
    return { state, changed: false };
  }

  const lastAdvanced = state.carouselLastAdvancedAtMs ?? state.startedAtMs ?? nowMs;
  const interval = Math.max(1000, state.carouselIntervalMs || TIMEOUT_CAROUSEL_INTERVAL_MS);
  if (nowMs - lastAdvanced >= interval) {
    return {
      state: {
        ...state,
        carouselSlideIndex: (state.carouselSlideIndex + 1) % TIMEOUT_CAROUSEL_CARD_COUNT,
        carouselLastAdvancedAtMs: nowMs,
      },
      changed: true,
    };
  }

  return { state, changed: false };
}

export function computeTimeoutRemainingSec(state: TacticalTimeoutState, nowMs: number): number {
  if (!state.isActive || state.endsAtMs === null) return 0;
  return Math.max(0, (state.endsAtMs - nowMs) / 1000);
}
