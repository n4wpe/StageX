/**
 * Warmup Splitter + Engine-Reset-First / Action-Gap-Fallback Round Reconstructor
 * for CS:GO (Source 1) & CS2 (Source 2) tournament demos recorded with missing
 * `round_start` / `round_end` / `round_freeze_end` events (e.g., DM presets
 * configured with competitive rules).
 */

import type {
  DemoCombatEventRecord,
  DemoRoundEconomySummary,
  DemoRoundReconstructionSource,
  DemoRoundSummary,
  DemoUtilityAndBombEvent,
} from '../../src/types/demoParser';
import type { TeamSide } from '../../src/types/stagex';

export interface WarmupBoundarySignals {
  warmupAnnounceTicks: number[];
  matchStartTicks: number[];
  eventWarmupFlags: Array<{
    tick: number;
    isWarmup: boolean;
    totalRoundsPlayed: number | null;
  }>;
  entityWarmupTransitions?: Array<{
    tick: number;
    fromWarmup: boolean;
    toWarmup: boolean;
  }>;
}

export interface EngineResetSignals {
  totalRoundsPlayedTransitions: Array<{ tick: number; value: number }>;
  freezePeriodTransitions: Array<{ tick: number; isFreeze: boolean }>;
  teamScoreSnapshots: Array<{ tick: number; ctScore: number; tScore: number }>;
  playerSpawns: Array<{ tick: number; steamId64: string | null; team: TeamSide | 'SPEC' }>;
}

export interface ReconstructRoundsInput {
  tickRate: number;
  maxTick: number;
  roster: ReadonlyArray<{ steamId64: string; team?: TeamSide | 'SPEC' }>;
  nativeRounds: DemoRoundSummary[];
  combatEvents: DemoCombatEventRecord[];
  utilityAndBombEvents: DemoUtilityAndBombEvent[];
  warmupSignals: WarmupBoundarySignals;
  engineSignals: EngineResetSignals;
}

export interface ReconstructRoundsOutput {
  rounds: DemoRoundSummary[];
  combatEvents: DemoCombatEventRecord[];
  utilityAndBombEvents: DemoUtilityAndBombEvent[];
  ctScore: number;
  tScore: number;
  warmupEndTick: number | null;
  reconstructionMode: 'native_events' | 'engine_reset' | 'action_gap';
  reconstructionNotice: string | null;
}

const DEFAULT_ACTION_GAP_SEC = 22;
const POST_BOMB_ACTION_GAP_SEC = 16;

function emptyEconomy(): DemoRoundEconomySummary {
  return {
    ctEquipmentValue: 0,
    tEquipmentValue: 0,
    ctCashSpent: 0,
    tCashSpent: 0,
  };
}

/**
 * Canonical intra-tick priority so CS2/CS:GO events sharing the exact same tick
 * (e.g. final `player_death` + `round_end`, `round_officially_ended` + `round_start`,
 * `round_announce_match_start` + `round_start`, `round_start` + `round_freeze_end`)
 * are always processed in deterministic game-engine order regardless of demoparser array grouping.
 */
export function getDemoEventSameTickPriority(eventName: string): number {
  switch (eventName) {
    case 'round_announce_warmup':
      return 0;
    case 'weapon_fire':
      return 1;
    case 'player_hurt':
      return 2;
    case 'player_death':
      return 3;
    case 'grenade_thrown':
    case 'smokegrenade_detonate':
    case 'flashbang_detonate':
    case 'hegrenade_detonate':
    case 'molotov_detonate':
    case 'inferno_startburn':
    case 'player_blind':
    case 'bomb_planted':
    case 'bomb_begindefuse':
    case 'bomb_defused':
    case 'bomb_exploded':
      return 4;
    case 'round_end':
      return 5;
    case 'round_officially_ended':
      return 6;
    case 'round_announce_match_start':
      return 7;
    case 'round_start':
      return 8;
    case 'round_freeze_end':
      return 9;
    case 'player_spawn':
      return 10;
    default:
      return 4;
  }
}

export function sortDemoEventsChronologically<T>(
  events: ReadonlyArray<T>,
  getTick: (item: T) => number,
  getName: (item: T) => string,
): T[] {
  return [...events].sort((a, b) => {
    const dt = getTick(a) - getTick(b);
    if (dt !== 0) return dt;
    return getDemoEventSameTickPriority(getName(a)) - getDemoEventSameTickPriority(getName(b));
  });
}

export function normalizeDemoTeamSide(raw: unknown): TeamSide | 'SPEC' {
  if (raw === 3 || raw === '3' || raw === 'CT' || raw === 'COUNTERTERRORIST') return 'CT';
  if (raw === 2 || raw === '2' || raw === 'T' || raw === 'TERRORIST') return 'T';
  if (typeof raw === 'string') {
    const u = raw.trim().toUpperCase();
    if (u === 'CT' || u === 'COUNTERTERRORIST' || u === 'COUNTER-TERRORIST') return 'CT';
    if (u === 'T' || u === 'TERRORIST') return 'T';
  }
  return 'SPEC';
}

export function resolveDemoRoundWinReasonLabel(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  const n = Number(raw);
  switch (n) {
    case 1:
      return 'target_bombed';
    case 7:
      return 'bomb_defused';
    case 8:
      return 'cts_win';
    case 9:
      return 'terrorists_win';
    case 12:
      return 'target_saved';
    case 17:
      return 'terrorists_surrender';
    case 18:
      return 'cts_surrender';
    default:
      return Number.isFinite(n) && n > 0 ? `reason_${n}` : 'elimination';
  }
}

export function resolveDemoRoundWinner(rawReason: unknown, rawWinner: unknown): TeamSide | null {
  const direct = normalizeDemoTeamSide(rawWinner);
  if (direct === 'CT' || direct === 'T') return direct;

  if (typeof rawReason === 'string' && rawReason.trim()) {
    const r = rawReason.trim().toLowerCase();
    if (
      r === 'cts_win' ||
      r === 'bomb_defused' ||
      r === 'target_saved' ||
      r === 'terrorists_surrender' ||
      r === 'hostages_rescued'
    ) {
      return 'CT';
    }
    if (
      r === 'terrorists_win' ||
      r === 'target_bombed' ||
      r === 'bomb_exploded' ||
      r === 'cts_surrender' ||
      r === 'hostages_not_rescued'
    ) {
      return 'T';
    }
  }

  const n = Number(rawReason);
  if (n === 1 || n === 9 || n === 18) return 'T';
  if (n === 7 || n === 8 || n === 12 || n === 17) return 'CT';
  return null;
}

interface InternalNativeRound {
  roundNumber: number;
  winner: TeamSide | null;
  winReason: string | null;
  startTick: number;
  freezeEndTick: number;
  endTick: number;
  hasEnded: boolean;
  hasFreezeEnd: boolean;
  hasMeaningfulAction: boolean;
  lastActionTick: number;
  ctScoreBefore: number;
  tScoreBefore: number;
  ctScoreAfter: number;
  tScoreAfter: number;
  teamEconomy: DemoRoundEconomySummary;
}

/**
 * Shared native round accumulator used across Source 1 & Source 2 demo decoders.
 * Fixes phantom rounds caused by:
 * - Premature closing on `round_end` before post-round kills / `round_officially_ended`
 * - `round_start` firing immediately before `round_announce_match_start`
 * - Warmup `round_start` / `round_end` leaking when authentic warmup transitions exist
 * - Duplicate / aborted `round_start` stubs & trailing post-match `round_start` at EOF
 * - Mid-match `round_announce_match_start` (backup/OT) wiping earlier rounds
 */
export class NativeRoundAccumulator {
  readonly rounds: DemoRoundSummary[] = [];
  ctScore = 0;
  tScore = 0;
  private active: InternalNativeRound | null = null;
  private lastOfficialEndTick = -1;
  private readonly tickRate: number;
  private readonly hasAuthenticWarmupTransition: boolean;

  constructor(options: { tickRate: number; hasAuthenticWarmupTransition: boolean }) {
    this.tickRate = Math.max(1, Math.round(options.tickRate || 64));
    this.hasAuthenticWarmupTransition = options.hasAuthenticWarmupTransition;
  }

  isWarmupActive(eventWarmupFlag: boolean | undefined, totalRoundsPlayed: number | null): boolean {
    if (!this.hasAuthenticWarmupTransition) return false;
    if (!eventWarmupFlag) return false;
    if (this.rounds.length > 0 || this.ctScore > 0 || this.tScore > 0) return false;
    if (totalRoundsPlayed !== null && totalRoundsPlayed > 0) return false;
    return true;
  }

  private finalizeActive(fallbackEndTick: number, forceKeep = false): void {
    const cur = this.active;
    if (!cur) return;
    this.active = null;

    const shouldPersist =
      forceKeep ||
      cur.hasEnded ||
      cur.hasMeaningfulAction ||
      (cur.hasFreezeEnd && cur.endTick - cur.freezeEndTick > Math.round(0.5 * this.tickRate));

    if (!shouldPersist) {
      return;
    }

    const endTick = cur.hasEnded
      ? Math.max(cur.startTick, cur.endTick)
      : Math.max(cur.startTick, cur.lastActionTick > cur.startTick ? cur.lastActionTick : fallbackEndTick);

    this.rounds.push({
      roundNumber: this.rounds.length + 1,
      winner: cur.winner,
      winReason: cur.winReason,
      startTick: cur.startTick,
      freezeEndTick: Math.min(endTick, Math.max(cur.startTick, cur.freezeEndTick)),
      endTick,
      durationSec: Number(Math.max(0, (endTick - cur.startTick) / this.tickRate).toFixed(2)),
      ctScoreBefore: cur.ctScoreBefore,
      tScoreBefore: cur.tScoreBefore,
      ctScoreAfter: cur.ctScoreAfter,
      tScoreAfter: cur.tScoreAfter,
      teamEconomy: { ...cur.teamEconomy },
    });
  }

  handleMatchStart(tick: number, totalRoundsPlayed: number | null): void {
    const isFreshOrKnifeReset =
      totalRoundsPlayed !== null
        ? totalRoundsPlayed === 0
        : this.ctScore + this.tScore <= 1 && this.rounds.length <= 1;

    if (!isFreshOrKnifeReset) {
      return;
    }

    // Preserve Round 1 if `round_start` fired just before `round_announce_match_start` at 0-0
    if (
      this.active &&
      !this.active.hasEnded &&
      !this.active.hasMeaningfulAction &&
      this.rounds.length === 0 &&
      this.ctScore === 0 &&
      this.tScore === 0 &&
      tick - this.active.startTick <= this.tickRate * 5
    ) {
      this.active.roundNumber = 1;
      this.active.ctScoreBefore = 0;
      this.active.tScoreBefore = 0;
      this.active.ctScoreAfter = 0;
      this.active.tScoreAfter = 0;
      return;
    }

    this.rounds.length = 0;
    this.ctScore = 0;
    this.tScore = 0;
    this.active = null;
    this.lastOfficialEndTick = -1;
  }

  handleRoundStart(
    tick: number,
    economy?: Partial<DemoRoundEconomySummary>,
    eventWarmupFlag?: boolean,
    totalRoundsPlayed?: number | null,
  ): void {
    if (this.isWarmupActive(eventWarmupFlag, totalRoundsPlayed ?? null)) {
      return;
    }

    if (this.active) {
      const isEmptyAbortedStub =
        !this.active.hasEnded &&
        this.active.winner === null &&
        !this.active.hasMeaningfulAction &&
        (!this.active.hasFreezeEnd || tick - this.active.startTick <= this.tickRate * 3);

      if (isEmptyAbortedStub) {
        this.active.startTick = tick;
        this.active.freezeEndTick = tick;
        this.active.endTick = tick;
        this.active.hasFreezeEnd = false;
        this.active.lastActionTick = tick;
        if (economy) {
          this.active.teamEconomy = {
            ctEquipmentValue: economy.ctEquipmentValue ?? this.active.teamEconomy.ctEquipmentValue,
            tEquipmentValue: economy.tEquipmentValue ?? this.active.teamEconomy.tEquipmentValue,
            ctCashSpent: economy.ctCashSpent ?? this.active.teamEconomy.ctCashSpent,
            tCashSpent: economy.tCashSpent ?? this.active.teamEconomy.tCashSpent,
          };
        }
        return;
      }

      this.finalizeActive(tick, true);
    }

    this.active = {
      roundNumber: this.rounds.length + 1,
      winner: null,
      winReason: null,
      startTick: tick,
      freezeEndTick: tick,
      endTick: tick,
      hasEnded: false,
      hasFreezeEnd: false,
      hasMeaningfulAction: false,
      lastActionTick: tick,
      ctScoreBefore: this.ctScore,
      tScoreBefore: this.tScore,
      ctScoreAfter: this.ctScore,
      tScoreAfter: this.tScore,
      teamEconomy: {
        ctEquipmentValue: economy?.ctEquipmentValue ?? 0,
        tEquipmentValue: economy?.tEquipmentValue ?? 0,
        ctCashSpent: economy?.ctCashSpent ?? 0,
        tCashSpent: economy?.tCashSpent ?? 0,
      },
    };
  }

  handleRoundFreezeEnd(
    tick: number,
    economy?: Partial<DemoRoundEconomySummary>,
    eventWarmupFlag?: boolean,
    totalRoundsPlayed?: number | null,
  ): void {
    if (this.isWarmupActive(eventWarmupFlag, totalRoundsPlayed ?? null)) {
      return;
    }
    if (!this.active) {
      this.handleRoundStart(Math.max(0, tick - Math.round(15 * this.tickRate)), economy);
    }
    if (!this.active) return;
    this.active.freezeEndTick = Math.max(this.active.startTick, tick);
    this.active.hasFreezeEnd = true;
    this.active.endTick = Math.max(this.active.endTick, tick);
    if (economy) {
      if ((economy.ctEquipmentValue ?? 0) > 0) {
        this.active.teamEconomy.ctEquipmentValue = economy.ctEquipmentValue!;
      }
      if ((economy.tEquipmentValue ?? 0) > 0) {
        this.active.teamEconomy.tEquipmentValue = economy.tEquipmentValue!;
      }
      if ((economy.ctCashSpent ?? 0) > 0) {
        this.active.teamEconomy.ctCashSpent = economy.ctCashSpent!;
      }
      if ((economy.tCashSpent ?? 0) > 0) {
        this.active.teamEconomy.tCashSpent = economy.tCashSpent!;
      }
    }
  }

  handleRoundEnd(
    tick: number,
    rawReason: unknown,
    rawWinner: unknown,
    eventWarmupFlag?: boolean,
    totalRoundsPlayed?: number | null,
  ): void {
    if (this.isWarmupActive(eventWarmupFlag, totalRoundsPlayed ?? null)) {
      return;
    }
    if (!this.active) {
      this.handleRoundStart(Math.max(0, tick - Math.round(35 * this.tickRate)));
    }
    const cur = this.active;
    if (!cur) return;
    if (cur.hasEnded) return;

    const winner = resolveDemoRoundWinner(rawReason, rawWinner);
    cur.winner = winner;
    cur.winReason = resolveDemoRoundWinReasonLabel(rawReason);
    if (winner === 'CT') this.ctScore += 1;
    else if (winner === 'T') this.tScore += 1;
    cur.ctScoreAfter = this.ctScore;
    cur.tScoreAfter = this.tScore;
    cur.endTick = Math.max(cur.startTick, tick);
    cur.hasEnded = true;
    // Intentionally keep `this.active` open until `round_officially_ended` or next `round_start`
    // so post-round kills/damage/bomb explosions never spawn phantom extra rounds!
  }

  handleRoundOfficiallyEnded(
    tick: number,
    eventWarmupFlag?: boolean,
    totalRoundsPlayed?: number | null,
  ): void {
    if (this.isWarmupActive(eventWarmupFlag, totalRoundsPlayed ?? null)) {
      return;
    }
    this.lastOfficialEndTick = tick;
    if (this.active) {
      if (!this.active.hasEnded) {
        this.active.endTick = Math.max(this.active.startTick, tick);
        this.active.hasEnded = true;
      }
      this.finalizeActive(this.active.endTick, true);
    }
  }

  resolveRoundNumberForAction(
    tick: number,
    isMajorAction: boolean,
    eventWarmupFlag?: boolean,
    totalRoundsPlayed?: number | null,
  ): number {
    if (this.isWarmupActive(eventWarmupFlag, totalRoundsPlayed ?? null)) {
      return 0;
    }

    if (this.active) {
      if (isMajorAction) {
        this.active.hasMeaningfulAction = true;
        this.active.lastActionTick = Math.max(this.active.lastActionTick, tick);
      }
      return this.active.roundNumber;
    }

    // Post-round action right after `round_officially_ended` (or stray weapon_fire before next `round_start`)
    if (this.rounds.length > 0) {
      const inPostRoundWindow =
        this.lastOfficialEndTick >= 0 && tick - this.lastOfficialEndTick <= this.tickRate * 6;
      if (inPostRoundWindow || !isMajorAction) {
        return this.rounds[this.rounds.length - 1].roundNumber;
      }
    }

    // Major combat/bomb event with no active round (e.g. demo missing `round_start` events)
    this.handleRoundStart(Math.max(0, tick - Math.round(20 * this.tickRate)));
    const reopened = this.active as InternalNativeRound | null;
    if (reopened) {
      reopened.hasMeaningfulAction = true;
      reopened.lastActionTick = tick;
      return reopened.roundNumber;
    }
    return this.rounds.length > 0 ? this.rounds[this.rounds.length - 1].roundNumber : 1;
  }

  finish(maxTick: number): DemoRoundSummary[] {
    if (this.active) {
      const cur = this.active;
      const fallbackEnd = cur.hasEnded
        ? cur.endTick
        : cur.hasMeaningfulAction
          ? Math.max(cur.lastActionTick + Math.round(2 * this.tickRate), cur.startTick)
          : Math.min(maxTick, cur.endTick);
      this.finalizeActive(fallbackEnd, cur.hasEnded || cur.hasMeaningfulAction);
    }
    return this.rounds;
  }
}

function getLatestTeamScoreAtOrBefore(
  snapshots: ReadonlyArray<{ tick: number; ctScore: number; tScore: number }>,
  tick: number,
): { ctScore: number; tScore: number } | null {
  let match: { tick: number; ctScore: number; tScore: number } | null = null;
  for (const s of snapshots) {
    if (s.tick <= tick) match = s;
    else break;
  }
  return match ? { ctScore: match.ctScore, tScore: match.tScore } : null;
}

function detectSpawnWaves(
  spawns: ReadonlyArray<{ tick: number; steamId64: string | null }>,
  tickRate: number,
  minLiveTick: number,
  activeRosterCount: number,
): number[] {
  const filtered = spawns
    .filter((s) => s.tick >= minLiveTick)
    .sort((a, b) => a.tick - b.tick);
  if (filtered.length < 4) return [];

  const waveWindow = Math.max(1, Math.round(1.8 * tickRate));
  const minWaveGap = Math.max(1, Math.round(12 * tickRate));
  const threshold = Math.max(4, Math.min(6, Math.round(Math.max(activeRosterCount, 6) * 0.6)));

  const waves: number[] = [];
  let i = 0;
  while (i < filtered.length) {
    const startTick = filtered[i].tick;
    if (waves.length > 0 && startTick - waves[waves.length - 1] < minWaveGap) {
      i += 1;
      continue;
    }

    const seenPlayers = new Set<string>();
    let count = 0;
    let j = i;
    while (j < filtered.length && filtered[j].tick - startTick <= waveWindow) {
      count += 1;
      if (filtered[j].steamId64) seenPlayers.add(filtered[j].steamId64!);
      j += 1;
    }

    const uniqueOrCount = seenPlayers.size > 0 ? seenPlayers.size : count;
    if (uniqueOrCount >= threshold) {
      waves.push(startTick);
      i = j;
    } else {
      i += 1;
    }
  }
  return waves;
}

/**
 * Determines the tick separating pre-match warmup from live competitive rounds.
 * Returns null if no real warmup->live transition occurred (including DM-preset demos
 * where `is_warmup_period` remains stuck `true` for the entire match).
 */
export function detectWarmupEndTick(options: {
  warmupSignals: WarmupBoundarySignals;
  engineSignals: EngineResetSignals;
  combatEvents: ReadonlyArray<DemoCombatEventRecord>;
  nativeRounds?: ReadonlyArray<DemoRoundSummary>;
  tickRate: number;
}): number | null {
  const { warmupSignals, engineSignals, combatEvents, nativeRounds = [], tickRate } = options;
  const matchStarts = [...warmupSignals.matchStartTicks].sort((a, b) => a - b);
  const snapshots = [...engineSignals.teamScoreSnapshots].sort((a, b) => a.tick - b.tick);
  const flags = [...warmupSignals.eventWarmupFlags].sort((a, b) => a.tick - b.tick);

  if (matchStarts.length > 0) {
    // Pick the latest match_start that begins a 0-0 live match (handles knife round -> lo3 -> live,
    // while never picking a mid-match admin pause/backup `match_start` after scores > 0)
    let chosen = matchStarts[0];
    for (let i = matchStarts.length - 1; i >= 0; i--) {
      const t = matchStarts[i];
      const snapAfter = getLatestTeamScoreAtOrBefore(snapshots, t + Math.round(3 * tickRate));
      const snapBefore = getLatestTeamScoreAtOrBefore(snapshots, Math.max(0, t - 1));
      const flagNear = flags.find(
        (f) => f.tick >= t && f.tick <= t + Math.round(5 * tickRate) && f.totalRoundsPlayed !== null,
      );

      const isMidMatchCounter =
        flagNear !== undefined && flagNear.totalRoundsPlayed !== null && flagNear.totalRoundsPlayed > 0;
      if (isMidMatchCounter) {
        continue;
      }

      const scoreResetToZero =
        (snapAfter && snapAfter.ctScore === 0 && snapAfter.tScore === 0) ||
        (flagNear && flagNear.totalRoundsPlayed === 0);

      if (scoreResetToZero) {
        chosen = t;
        break;
      }

      if (!snapAfter && (!snapBefore || (snapBefore.ctScore === 0 && snapBefore.tScore === 0))) {
        // Without snapshots, guard against mid-match restart if scored rounds already accumulated earlier
        const scoredBefore = nativeRounds.filter((r) => r.endTick < t && r.winner !== null).length;
        if (scoredBefore <= 1) {
          chosen = t;
          break;
        }
      }
    }

    // Align if Round 1's `round_start` fired slightly (<= 5s) before `match_start`
    const matchingRoundStart = nativeRounds.find(
      (r) => !r.isWarmup && r.startTick <= chosen && chosen - r.startTick <= Math.round(5 * tickRate),
    );
    return matchingRoundStart ? matchingRoundStart.startTick : chosen;
  }

  const entityExit = (warmupSignals.entityWarmupTransitions ?? [])
    .filter((t) => t.fromWarmup && !t.toWarmup)
    .sort((a, b) => a.tick - b.tick);
  if (entityExit.length > 0) {
    return entityExit[entityExit.length - 1].tick;
  }

  let sawWarmupTrue = false;
  for (const f of flags) {
    if (f.isWarmup) {
      sawWarmupTrue = true;
    } else if (sawWarmupTrue && !f.isWarmup) {
      return f.tick;
    }
  }

  // Stuck-warmup guard: if `is_warmup_period` stayed true (or `round_announce_warmup` fired
  // without `round_announce_match_start`), only split an initial warmup section if an explicit
  // score / total_rounds_played transition clearly starts live play after early warmup kills.
  const hasAnyWarmupMarker = sawWarmupTrue || warmupSignals.warmupAnnounceTicks.length > 0;
  if (!hasAnyWarmupMarker) return null;

  const firstLiveScoreSnap = snapshots.find((s) => s.ctScore > 0 || s.tScore > 0);
  const firstRoundInc = [...engineSignals.totalRoundsPlayedTransitions]
    .sort((a, b) => a.tick - b.tick)
    .find((t) => t.value >= 1);

  const firstSignalTick = firstRoundInc?.tick ?? firstLiveScoreSnap?.tick ?? null;
  if (firstSignalTick !== null) {
    const kills = combatEvents.filter((e) => e.kind === 'kill').sort((a, b) => a.tick - b.tick);
    const earlyKills = kills.filter((k) => k.tick < firstSignalTick);
    if (earlyKills.length >= 2) {
      const spawnsBefore = engineSignals.playerSpawns
        .filter((s) => s.tick < firstSignalTick)
        .sort((a, b) => a.tick - b.tick);
      const waves = detectSpawnWaves(spawnsBefore, tickRate, 0, 8);
      if (waves.length >= 2) {
        const liveStartWave = waves[waves.length - 1];
        const preKills = earlyKills.filter((k) => k.tick < liveStartWave);
        if (preKills.length > 0 && liveStartWave - preKills[preKills.length - 1].tick >= tickRate * 5) {
          return liveStartWave;
        }
      }
    }
  }

  return null;
}

function buildWarmupSegment(options: {
  warmupEndTick: number;
  combatEvents: ReadonlyArray<DemoCombatEventRecord>;
  utilityAndBombEvents: ReadonlyArray<DemoUtilityAndBombEvent>;
  tickRate: number;
}): DemoRoundSummary | null {
  const { warmupEndTick, combatEvents, utilityAndBombEvents, tickRate } = options;
  const ticks: number[] = [];
  for (const c of combatEvents) {
    if (c.tick < warmupEndTick) ticks.push(c.tick);
  }
  for (const u of utilityAndBombEvents) {
    if (u.tick < warmupEndTick) ticks.push(u.tick);
  }
  if (ticks.length === 0) return null;

  const startTick = Math.max(0, Math.min(...ticks));
  const endTick = Math.max(startTick, warmupEndTick);
  return {
    roundNumber: 0,
    winner: null,
    winReason: 'Warmup',
    startTick,
    freezeEndTick: startTick,
    endTick,
    durationSec: Number(((endTick - startTick) / tickRate).toFixed(2)),
    ctScoreBefore: 0,
    tScoreBefore: 0,
    ctScoreAfter: 0,
    tScoreAfter: 0,
    teamEconomy: emptyEconomy(),
    isWarmup: true,
    reconstructionSource: 'warmup_split',
  };
}

function assignEventsToRounds(
  liveRounds: ReadonlyArray<DemoRoundSummary>,
  combatEvents: DemoCombatEventRecord[],
  utilityAndBombEvents: DemoUtilityAndBombEvent[],
  warmupEndTick: number | null,
): {
  combatEvents: DemoCombatEventRecord[];
  utilityAndBombEvents: DemoUtilityAndBombEvent[];
} {
  const resolveRoundNumber = (tick: number): number => {
    if (warmupEndTick !== null && tick < warmupEndTick) return 0;
    if (liveRounds.length === 0) return 1;
    for (let i = 0; i < liveRounds.length; i++) {
      const r = liveRounds[i];
      const nextStart = i + 1 < liveRounds.length ? liveRounds[i + 1].startTick : Number.MAX_SAFE_INTEGER;
      if (tick >= r.startTick && tick < nextStart) {
        return r.roundNumber;
      }
    }
    if (tick < liveRounds[0].startTick) return liveRounds[0].roundNumber;
    return liveRounds[liveRounds.length - 1].roundNumber;
  };

  return {
    combatEvents: combatEvents.map((ev) => ({
      ...ev,
      roundNumber: resolveRoundNumber(ev.tick),
    })),
    utilityAndBombEvents: utilityAndBombEvents.map((ev) => ({
      ...ev,
      roundNumber: resolveRoundNumber(ev.tick),
    })),
  };
}

function inferWinnersAndScores(options: {
  liveRounds: DemoRoundSummary[];
  combatEvents: ReadonlyArray<DemoCombatEventRecord>;
  utilityAndBombEvents: ReadonlyArray<DemoUtilityAndBombEvent>;
  teamScoreSnapshots: ReadonlyArray<{ tick: number; ctScore: number; tScore: number }>;
  playerSpawns: ReadonlyArray<{ tick: number; steamId64: string | null; team: TeamSide | 'SPEC' }>;
  playerTeamMap: ReadonlyMap<string, TeamSide | 'SPEC'>;
  tickRate: number;
}): { ctScore: number; tScore: number } {
  const {
    liveRounds,
    combatEvents,
    utilityAndBombEvents,
    teamScoreSnapshots,
    playerSpawns,
    playerTeamMap,
    tickRate,
  } = options;
  const snapshots = [...teamScoreSnapshots].sort((a, b) => a.tick - b.tick);
  const sortedSpawns = [...playerSpawns].sort((a, b) => a.tick - b.tick);

  const getRoundPlayerTeamMap = (roundStartTick: number, windowEnd: number): Map<string, TeamSide | 'SPEC'> => {
    const map = new Map<string, TeamSide | 'SPEC'>(playerTeamMap);
    for (const s of sortedSpawns) {
      if (s.tick > windowEnd) break;
      if (s.tick >= roundStartTick - Math.round(5 * tickRate) && s.steamId64 && s.team !== 'SPEC') {
        map.set(s.steamId64, s.team);
      }
    }
    return map;
  };

  let ctScore = 0;
  let tScore = 0;

  for (let idx = 0; idx < liveRounds.length; idx++) {
    const r = liveRounds[idx];
    const windowEnd =
      idx + 1 < liveRounds.length
        ? Math.max(r.endTick, liveRounds[idx + 1].startTick - 1)
        : r.endTick + Math.round(12 * tickRate);

    const roundTeamMap = getRoundPlayerTeamMap(r.startTick, windowEnd);
    let ctActiveCount = 0;
    let tActiveCount = 0;
    for (const team of roundTeamMap.values()) {
      if (team === 'CT') ctActiveCount += 1;
      else if (team === 'T') tActiveCount += 1;
    }
    const expectedCt = Math.min(5, Math.max(1, ctActiveCount || 5));
    const expectedT = Math.min(5, Math.max(1, tActiveCount || 5));

    // Detect halftime side swap in entity snapshots (`ctBefore, tBefore` flipped across halftime)
    const beforeLookupTick = Math.max(r.startTick + Math.round(2 * tickRate), r.freezeEndTick);
    const snapBefore =
      getLatestTeamScoreAtOrBefore(snapshots, beforeLookupTick) ??
      (snapshots.length > 0 && idx === 0 ? { ctScore: 0, tScore: 0 } : null);
    const lastSnapshotTick = snapshots.length > 0 ? snapshots[snapshots.length - 1].tick : 0;
    const afterBoundaryTick =
      idx + 1 < liveRounds.length
        ? Math.max(r.endTick, liveRounds[idx + 1].startTick - 1)
        : Math.max(windowEnd + Math.round(2 * tickRate), lastSnapshotTick);
    let snapAfter = getLatestTeamScoreAtOrBefore(snapshots, afterBoundaryTick);
    if (
      idx + 1 < liveRounds.length &&
      snapBefore &&
      snapAfter &&
      snapAfter.ctScore === snapBefore.ctScore &&
      snapAfter.tScore === snapBefore.tScore
    ) {
      // Allow brief +1.5s grace only if it does not cross into a halftime swap drop
      const graceSnap = getLatestTeamScoreAtOrBefore(
        snapshots,
        liveRounds[idx + 1].startTick + Math.round(1.5 * tickRate),
      );
      if (
        graceSnap &&
        graceSnap.ctScore >= snapBefore.ctScore &&
        graceSnap.tScore >= snapBefore.tScore
      ) {
        snapAfter = graceSnap;
      }
    }

    if (
      idx > 0 &&
      snapBefore &&
      snapBefore.ctScore === tScore &&
      snapBefore.tScore === ctScore &&
      ctScore !== tScore
    ) {
      const prevCt = ctScore;
      ctScore = tScore;
      tScore = prevCt;
    }

    r.ctScoreBefore = ctScore;
    r.tScoreBefore = tScore;

    if (!r.winner && snapBefore && snapAfter) {
      const scoreDroppedDueToSwap =
        (snapAfter.ctScore < snapBefore.ctScore || snapAfter.tScore < snapBefore.tScore) &&
        snapBefore.ctScore !== snapBefore.tScore;

      if (!scoreDroppedDueToSwap) {
        const ctDelta = snapAfter.ctScore - snapBefore.ctScore;
        const tDelta = snapAfter.tScore - snapBefore.tScore;
        if (ctDelta > 0 && tDelta === 0) {
          r.winner = 'CT';
          r.winReason = r.winReason ?? 'CT Score Increment';
        } else if (tDelta > 0 && ctDelta === 0) {
          r.winner = 'T';
          r.winReason = r.winReason ?? 'T Score Increment';
        }
      } else if (
        snapAfter.ctScore + snapAfter.tScore === snapBefore.ctScore + snapBefore.tScore + 1 &&
        snapAfter.ctScore === snapBefore.tScore + 1 &&
        snapAfter.tScore === snapBefore.ctScore
      ) {
        // Halftime swap occurred between snapBefore and snapAfter; new CT won
        const prevCt = ctScore;
        ctScore = tScore;
        tScore = prevCt;
        r.ctScoreBefore = ctScore;
        r.tScoreBefore = tScore;
        r.winner = 'CT';
        r.winReason = r.winReason ?? 'CT Score Increment';
      } else if (
        snapAfter.ctScore + snapAfter.tScore === snapBefore.ctScore + snapBefore.tScore + 1 &&
        snapAfter.tScore === snapBefore.ctScore + 1 &&
        snapAfter.ctScore === snapBefore.tScore
      ) {
        // Halftime swap occurred between snapBefore and snapAfter; new T won
        const prevCt = ctScore;
        ctScore = tScore;
        tScore = prevCt;
        r.ctScoreBefore = ctScore;
        r.tScoreBefore = tScore;
        r.winner = 'T';
        r.winReason = r.winReason ?? 'T Score Increment';
      }
    }

    if (!r.winner) {
      const roundUtils = utilityAndBombEvents.filter(
        (u) => u.tick >= r.startTick && u.tick <= windowEnd,
      );
      if (roundUtils.some((u) => u.kind === 'bomb_defuse')) {
        r.winner = 'CT';
        r.winReason = r.winReason ?? 'Bomb Defused';
      } else if (roundUtils.some((u) => u.kind === 'bomb_explode')) {
        r.winner = 'T';
        r.winReason = r.winReason ?? 'Target Bombed';
      }
    }

    if (!r.winner) {
      const ctDead = new Set<string>();
      const tDead = new Set<string>();
      for (const ev of combatEvents) {
        if (ev.kind !== 'kill') continue;
        if (ev.tick < r.startTick || ev.tick > windowEnd) continue;
        if (!ev.victimSteamId64) continue;
        const side = roundTeamMap.get(ev.victimSteamId64);
        if (side === 'CT') ctDead.add(ev.victimSteamId64);
        else if (side === 'T') tDead.add(ev.victimSteamId64);
      }

      if (tDead.size >= expectedT && ctDead.size < expectedCt) {
        r.winner = 'CT';
        r.winReason = r.winReason ?? 'T Eliminated';
      } else if (ctDead.size >= expectedCt && tDead.size < expectedT) {
        r.winner = 'T';
        r.winReason = r.winReason ?? 'CT Eliminated';
      } else if (tDead.size >= 4 && ctDead.size < tDead.size) {
        r.winner = 'CT';
        r.winReason = r.winReason ?? 'T Eliminated';
      } else if (ctDead.size >= 4 && tDead.size < ctDead.size) {
        r.winner = 'T';
        r.winReason = r.winReason ?? 'CT Eliminated';
      } else if (ctDead.size === 0 && tDead.size >= 2) {
        r.winner = 'CT';
        r.winReason = r.winReason ?? 'T Eliminated';
      } else if (tDead.size === 0 && ctDead.size >= 2) {
        r.winner = 'T';
        r.winReason = r.winReason ?? 'CT Eliminated';
      }
    }

    if (r.winner === 'CT') ctScore += 1;
    else if (r.winner === 'T') tScore += 1;

    const endSnap = getLatestTeamScoreAtOrBefore(snapshots, afterBoundaryTick);
    if (
      endSnap &&
      endSnap.ctScore >= ctScore &&
      endSnap.tScore >= tScore &&
      endSnap.ctScore + endSnap.tScore <= idx + 3 &&
      (endSnap.ctScore > ctScore || endSnap.tScore > tScore)
    ) {
      if (endSnap.ctScore > ctScore && endSnap.tScore === tScore && !r.winner) {
        r.winner = 'CT';
        r.winReason = r.winReason ?? 'CT Score Increment';
      } else if (endSnap.tScore > tScore && endSnap.ctScore === ctScore && !r.winner) {
        r.winner = 'T';
        r.winReason = r.winReason ?? 'T Score Increment';
      }
      ctScore = endSnap.ctScore;
      tScore = endSnap.tScore;
    }

    r.ctScoreAfter = ctScore;
    r.tScoreAfter = tScore;
  }

  return { ctScore, tScore };
}

function reconstructFromEngineResets(options: {
  minLiveTick: number;
  maxTick: number;
  tickRate: number;
  combatEvents: ReadonlyArray<DemoCombatEventRecord>;
  utilityAndBombEvents: ReadonlyArray<DemoUtilityAndBombEvent>;
  engineSignals: EngineResetSignals;
  playerTeamMap: ReadonlyMap<string, TeamSide | 'SPEC'>;
}): DemoRoundSummary[] {
  const {
    minLiveTick,
    maxTick,
    tickRate,
    combatEvents,
    utilityAndBombEvents,
    engineSignals,
    playerTeamMap,
  } = options;

  const primaryMergeGap = Math.max(1, Math.round(14 * tickRate));
  const freezeDurationDefault = Math.round(15 * tickRate);

  interface BoundaryMarker {
    tick: number;
    freezeEndTick?: number;
    kind: 'spawn_wave' | 'freeze_start' | 'round_counter' | 'score_change' | 'bomb_end';
  }

  const markers: BoundaryMarker[] = [];

  // 1. CCSGameRulesProxy m_bFreezePeriod transitions (up to 120s window to preserve tactical timeouts)
  const sortedFreeze = [...engineSignals.freezePeriodTransitions]
    .filter((f) => f.tick >= minLiveTick)
    .sort((a, b) => a.tick - b.tick);
  for (let i = 0; i < sortedFreeze.length; i++) {
    const f = sortedFreeze[i];
    if (f.isFreeze) {
      const nextUnfreeze = sortedFreeze.find(
        (u, idx) => idx > i && !u.isFreeze && u.tick - f.tick <= Math.round(120 * tickRate),
      );
      markers.push({
        tick: f.tick,
        freezeEndTick: nextUnfreeze?.tick,
        kind: 'freeze_start',
      });
    }
  }

  // 2. Synchronized player_spawn waves (exact tick of round_start in Source 1 & Source 2)
  const spawnWaves = detectSpawnWaves(
    engineSignals.playerSpawns,
    tickRate,
    minLiveTick,
    playerTeamMap.size,
  );
  for (const t of spawnWaves) {
    markers.push({ tick: t, kind: 'spawn_wave' });
  }

  // 3. total_rounds_played & teamScoreSnapshots transitions
  const sortedTr = [...engineSignals.totalRoundsPlayedTransitions]
    .filter((t) => t.tick >= minLiveTick)
    .sort((a, b) => a.tick - b.tick);
  let prevTrVal = sortedTr[0]?.value ?? 0;
  for (let i = 0; i < sortedTr.length; i++) {
    const item = sortedTr[i];
    if (item.value > prevTrVal) {
      // Do not add +4s blindly because total_rounds_played on events is often observed AFTER next round already started
      markers.push({ tick: item.tick, kind: 'round_counter' });
      prevTrVal = item.value;
    }
  }

  const sortedScores = [...engineSignals.teamScoreSnapshots]
    .filter((s) => s.tick >= minLiveTick)
    .sort((a, b) => a.tick - b.tick);
  let prevScoreSum = sortedScores[0] ? sortedScores[0].ctScore + sortedScores[0].tScore : 0;
  for (const s of sortedScores) {
    const sum = s.ctScore + s.tScore;
    if (sum > prevScoreSum) {
      markers.push({ tick: s.tick + Math.round(4 * tickRate), kind: 'score_change' });
      prevScoreSum = sum;
    }
  }

  // 4. Hard objective round enders (bomb_defuse / bomb_explode) when followed by later activity
  for (const u of utilityAndBombEvents) {
    if (u.tick < minLiveTick) continue;
    if (u.kind === 'bomb_defuse' || u.kind === 'bomb_explode') {
      markers.push({ tick: u.tick + Math.round(5 * tickRate), kind: 'bomb_end' });
    }
  }

  if (markers.length === 0) return [];

  const priority: Record<BoundaryMarker['kind'], number> = {
    spawn_wave: 5,
    freeze_start: 4,
    round_counter: 3,
    score_change: 2,
    bomb_end: 1,
  };
  const primaryKinds = new Set<BoundaryMarker['kind']>(['freeze_start', 'spawn_wave']);
  const primaryMarkers = markers.filter((m) => primaryKinds.has(m.kind)).sort((a, b) => a.tick - b.tick);

  const dedupeMarkers = (list: BoundaryMarker[]): BoundaryMarker[] => {
    const out: BoundaryMarker[] = [];
    for (const m of list) {
      const prev = out[out.length - 1];
      if (!prev || m.tick - prev.tick >= primaryMergeGap) {
        out.push({ ...m });
      } else if (priority[m.kind] > priority[prev.kind]) {
        // When merging spawn_wave and freeze_start, prefer earliest exact boundary while keeping freezeEndTick
        prev.tick = primaryKinds.has(prev.kind) && primaryKinds.has(m.kind) ? Math.min(prev.tick, m.tick) : m.tick;
        prev.kind = m.kind;
        if (m.freezeEndTick !== undefined) prev.freezeEndTick = m.freezeEndTick;
      } else {
        if (primaryKinds.has(prev.kind) && primaryKinds.has(m.kind)) {
          prev.tick = Math.min(prev.tick, m.tick);
        }
        if (prev.freezeEndTick === undefined && m.freezeEndTick !== undefined) {
          prev.freezeEndTick = m.freezeEndTick;
        }
      }
    }
    return out;
  };

  let mergedStarts = dedupeMarkers(primaryMarkers);
  if (mergedStarts.length < 2) {
    markers.sort((a, b) => a.tick - b.tick);
    mergedStarts = dedupeMarkers(markers);
  }

  const actionTicks = [
    ...combatEvents.filter((c) => c.tick >= minLiveTick && c.kind !== 'weapon_fire').map((c) => c.tick),
    ...utilityAndBombEvents.filter((u) => u.tick >= minLiveTick).map((u) => u.tick),
  ].sort((a, b) => a - b);

  if (actionTicks.length > 0 && mergedStarts.length > 0 && actionTicks[0] < mergedStarts[0].tick) {
    const earliestRound1Tick =
      minLiveTick > 0 && actionTicks[0] - minLiveTick <= Math.round(45 * tickRate)
        ? minLiveTick
        : Math.max(minLiveTick, actionTicks[0] - Math.round(18 * tickRate));
    mergedStarts.unshift({
      tick: earliestRound1Tick,
      kind: 'spawn_wave',
    });
  }

  if (mergedStarts.length < 2) return [];

  const rounds: DemoRoundSummary[] = [];
  for (let i = 0; i < mergedStarts.length; i++) {
    const startTick = Math.max(minLiveTick, mergedStarts[i].tick);
    const nextStartTick = i + 1 < mergedStarts.length ? mergedStarts[i + 1].tick : maxTick + 1;
    const roundActions = actionTicks.filter((t) => t >= startTick && t < nextStartTick);

    const scoreBefore = getLatestTeamScoreAtOrBefore(sortedScores, startTick + Math.round(2 * tickRate));
    const scoreAfter = getLatestTeamScoreAtOrBefore(
      sortedScores,
      i + 1 < mergedStarts.length ? nextStartTick : maxTick,
    );
    const hadScoreIncrement = Boolean(
      scoreBefore &&
        scoreAfter &&
        scoreAfter.ctScore + scoreAfter.tScore > scoreBefore.ctScore + scoreBefore.tScore,
    );

    if (roundActions.length === 0 && !hadScoreIncrement) {
      continue;
    }

    const lastRoundAction =
      roundActions.length > 0 ? roundActions[roundActions.length - 1] : startTick;
    const postActionEnd = lastRoundAction + Math.round(3 * tickRate);
    const saveRoundFloor =
      hadScoreIncrement && i + 1 < mergedStarts.length
        ? Math.min(nextStartTick - Math.round(5 * tickRate), startTick + Math.round(145 * tickRate))
        : postActionEnd;
    const candidateEnd = Math.max(postActionEnd, saveRoundFloor);
    const endTick =
      i + 1 < mergedStarts.length
        ? Math.max(startTick, Math.min(nextStartTick - 1, candidateEnd))
        : Math.max(startTick, Math.min(maxTick, candidateEnd));

    const firstAction = roundActions[0] ?? endTick;
    const defaultFreezeEnd = Math.min(firstAction, startTick + freezeDurationDefault);
    const freezeEndTick = mergedStarts[i].freezeEndTick
      ? Math.max(startTick, Math.min(endTick, mergedStarts[i].freezeEndTick!))
      : Math.max(startTick, defaultFreezeEnd);

    rounds.push({
      roundNumber: rounds.length + 1,
      winner: null,
      winReason: null,
      startTick,
      freezeEndTick,
      endTick,
      durationSec: Number(Math.max(0, (endTick - startTick) / tickRate).toFixed(2)),
      ctScoreBefore: 0,
      tScoreBefore: 0,
      ctScoreAfter: 0,
      tScoreAfter: 0,
      teamEconomy: emptyEconomy(),
      reconstructionSource: 'engine_reset',
    });
  }

  return rounds;
}

function reconstructFromActionGaps(options: {
  minLiveTick: number;
  maxTick: number;
  tickRate: number;
  combatEvents: ReadonlyArray<DemoCombatEventRecord>;
  utilityAndBombEvents: ReadonlyArray<DemoUtilityAndBombEvent>;
}): DemoRoundSummary[] {
  const { minLiveTick, maxTick, tickRate, combatEvents, utilityAndBombEvents } = options;

  interface Anchor {
    tick: number;
    isBombEnd: boolean;
  }

  const anchors: Anchor[] = [];
  for (const c of combatEvents) {
    if (c.tick < minLiveTick) continue;
    if (c.kind === 'kill' || c.kind === 'damage') {
      anchors.push({ tick: c.tick, isBombEnd: false });
    }
  }
  for (const u of utilityAndBombEvents) {
    if (u.tick < minLiveTick) continue;
    if (
      u.kind === 'bomb_plant' ||
      u.kind === 'bomb_begin_defuse' ||
      u.kind === 'bomb_defuse' ||
      u.kind === 'bomb_explode'
    ) {
      anchors.push({
        tick: u.tick,
        isBombEnd: u.kind === 'bomb_defuse' || u.kind === 'bomb_explode',
      });
    }
  }

  if (anchors.length === 0) {
    for (const c of combatEvents) {
      if (c.tick >= minLiveTick) anchors.push({ tick: c.tick, isBombEnd: false });
    }
    for (const u of utilityAndBombEvents) {
      if (u.tick >= minLiveTick) anchors.push({ tick: u.tick, isBombEnd: false });
    }
  }

  if (anchors.length === 0) return [];
  anchors.sort((a, b) => a.tick - b.tick);

  const normalGapTicks = Math.round(DEFAULT_ACTION_GAP_SEC * tickRate);
  const postBombGapTicks = Math.round(POST_BOMB_ACTION_GAP_SEC * tickRate);

  const clusters: Anchor[][] = [[anchors[0]]];
  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    const threshold = prev.isBombEnd ? postBombGapTicks : normalGapTicks;
    if (curr.tick - prev.tick > threshold) {
      clusters.push([curr]);
    } else {
      clusters[clusters.length - 1].push(curr);
    }
  }

  const allActionTicks = [
    ...combatEvents.filter((c) => c.tick >= minLiveTick).map((c) => c.tick),
    ...utilityAndBombEvents.filter((u) => u.tick >= minLiveTick).map((u) => u.tick),
  ].sort((a, b) => a - b);

  const rounds: DemoRoundSummary[] = [];
  let prevEndTick = minLiveTick;

  for (let i = 0; i < clusters.length; i++) {
    const cluster = clusters[i];
    const firstTick = cluster[0].tick;
    const lastTick = cluster[cluster.length - 1].tick;

    const prevLast = i > 0 ? clusters[i - 1][clusters[i - 1].length - 1].tick : minLiveTick;
    const nextFirst = i + 1 < clusters.length ? clusters[i + 1][0].tick : maxTick + 1;

    const windowStart = i === 0 ? minLiveTick : Math.floor((prevLast + firstTick) / 2);
    const windowEnd =
      i === clusters.length - 1 ? maxTick + 1 : Math.floor((lastTick + nextFirst) / 2);

    const windowEvents = allActionTicks.filter((t) => t >= windowStart && t < windowEnd);
    const earliest = windowEvents[0] ?? firstTick;
    const latest = windowEvents.length > 0 ? windowEvents[windowEvents.length - 1] : lastTick;

    const freezeEndTick = Math.max(
      prevEndTick,
      Math.min(earliest, earliest - Math.round(3 * tickRate)),
    );
    const startTick = Math.max(prevEndTick, freezeEndTick - Math.round(12 * tickRate));
    const endTick = Math.max(
      freezeEndTick + Math.round(2 * tickRate),
      Math.min(maxTick, latest + Math.round(3 * tickRate)),
    );
    prevEndTick = endTick;

    rounds.push({
      roundNumber: rounds.length + 1,
      winner: null,
      winReason: null,
      startTick,
      freezeEndTick,
      endTick,
      durationSec: Number(Math.max(0, (endTick - startTick) / tickRate).toFixed(2)),
      ctScoreBefore: 0,
      tScoreBefore: 0,
      ctScoreAfter: 0,
      tScoreAfter: 0,
      teamEconomy: emptyEconomy(),
      reconstructionSource: 'action_gap',
    });
  }

  return rounds;
}

export function reconstructRoundsAndWarmup(
  input: ReconstructRoundsInput,
): ReconstructRoundsOutput {
  const tickRate = Math.max(1, Math.round(input.tickRate || 64));
  const maxTick = Math.max(0, Math.round(input.maxTick || 0));

  const sortedCombat = [...input.combatEvents].sort((a, b) => a.tick - b.tick);
  const sortedUtility = [...input.utilityAndBombEvents].sort((a, b) => a.tick - b.tick);

  const playerTeamMap = new Map<string, TeamSide | 'SPEC'>();
  for (const p of input.roster) {
    if (p.steamId64) playerTeamMap.set(p.steamId64, p.team ?? 'SPEC');
  }

  const warmupEndTick = detectWarmupEndTick({
    warmupSignals: input.warmupSignals,
    engineSignals: input.engineSignals,
    combatEvents: sortedCombat,
    nativeRounds: input.nativeRounds,
    tickRate,
  });

  const minLiveTick = warmupEndTick ?? 0;

  const warmupSegment =
    warmupEndTick !== null
      ? buildWarmupSegment({
          warmupEndTick,
          combatEvents: sortedCombat,
          utilityAndBombEvents: sortedUtility,
          tickRate,
        })
      : null;

  const sortedNative = [...input.nativeRounds]
    .filter((r) => !r.isWarmup && r.durationSec >= 0)
    .sort((a, b) => a.startTick - b.startTick);

  const nativeLiveRounds = sortedNative
    .filter((r, idx) => {
      // Exclude rounds that started and ended inside warmup
      if (warmupEndTick !== null) {
        if (r.endTick < warmupEndTick) return false;
        if (r.startTick < warmupEndTick - Math.round(5 * tickRate) && r.ctScoreAfter === 0 && r.tScoreAfter === 0) {
          return false;
        }
      }
      // Exclude empty 0-action phantom/stub rounds without a winner
      if (r.winner === null) {
        const nextStart = idx + 1 < sortedNative.length ? sortedNative[idx + 1].startTick : maxTick + 1;
        const hasMajorEvent =
          sortedCombat.some(
            (c) => c.kind !== 'weapon_fire' && c.tick >= r.startTick && c.tick < nextStart,
          ) || sortedUtility.some((u) => u.tick >= r.startTick && u.tick < nextStart);
        if (!hasMajorEvent && r.endTick - r.freezeEndTick <= Math.round(0.5 * tickRate)) {
          return false;
        }
      }
      return true;
    })
    .map((r, idx) => ({
      ...r,
      roundNumber: idx + 1,
      reconstructionSource: 'native_events' as DemoRoundReconstructionSource,
    }));

  const liveCombat = sortedCombat.filter((c) => c.tick >= minLiveTick);
  const liveUtility = sortedUtility.filter((u) => u.tick >= minLiveTick);
  const liveSpanTicks =
    liveCombat.length >= 2
      ? liveCombat[liveCombat.length - 1].tick - liveCombat[0].tick
      : 0;
  const maxEntityScoreSum = input.engineSignals.teamScoreSnapshots.reduce(
    (m, s) => Math.max(m, s.ctScore + s.tScore),
    0,
  );
  const maxRoundCounter = input.engineSignals.totalRoundsPlayedTransitions.reduce(
    (m, t) => Math.max(m, t.value),
    0,
  );

  // Check native rounds against engine counters so incomplete native captures fall back to reconstruction
  const missingSignificantRounds =
    (maxEntityScoreSum > nativeLiveRounds.length + 2 || maxRoundCounter > nativeLiveRounds.length + 2) &&
    (maxEntityScoreSum >= 2 || maxRoundCounter >= 2);

  const nativeRoundsAreAuthentic =
    !missingSignificantRounds &&
    (nativeLiveRounds.length >= 2 ||
      (nativeLiveRounds.length === 1 &&
        nativeLiveRounds[0].winner !== null &&
        maxEntityScoreSum <= 1 &&
        maxRoundCounter <= 1 &&
        liveSpanTicks <= Math.round(175 * tickRate)));

  let liveRounds: DemoRoundSummary[];
  let reconstructionMode: ReconstructRoundsOutput['reconstructionMode'] = 'native_events';
  let reconstructionNotice: string | null = null;

  if (nativeRoundsAreAuthentic) {
    liveRounds = nativeLiveRounds;
    const needsWinner = liveRounds.some((r) => r.winner === null);
    if (needsWinner) {
      inferWinnersAndScores({
        liveRounds,
        combatEvents: liveCombat,
        utilityAndBombEvents: liveUtility,
        teamScoreSnapshots: input.engineSignals.teamScoreSnapshots,
        playerSpawns: input.engineSignals.playerSpawns,
        playerTeamMap,
        tickRate,
      });
    }
  } else {
    // Priority 1: Engine Resets First
    const engineRounds = reconstructFromEngineResets({
      minLiveTick,
      maxTick,
      tickRate,
      combatEvents: liveCombat,
      utilityAndBombEvents: liveUtility,
      engineSignals: input.engineSignals,
      playerTeamMap,
    });

    if (engineRounds.length >= 2) {
      liveRounds = engineRounds;
      reconstructionMode = 'engine_reset';
      reconstructionNotice = `Round events absent; reconstructed ${liveRounds.length} rounds from engine resets.`;
    } else {
      // Priority 2: Action-Gap Segments
      const gapRounds = reconstructFromActionGaps({
        minLiveTick,
        maxTick,
        tickRate,
        combatEvents: liveCombat,
        utilityAndBombEvents: liveUtility,
      });
      liveRounds = gapRounds.length > 0 ? gapRounds : nativeLiveRounds;
      if (gapRounds.length > 0) {
        reconstructionMode = 'action_gap';
        reconstructionNotice = `Round events absent; reconstructed ${liveRounds.length} rounds from action-gap segments.`;
      }
    }

    inferWinnersAndScores({
      liveRounds,
      combatEvents: liveCombat,
      utilityAndBombEvents: liveUtility,
      teamScoreSnapshots: input.engineSignals.teamScoreSnapshots,
      playerSpawns: input.engineSignals.playerSpawns,
      playerTeamMap,
      tickRate,
    });
  }

  const finalRounds: DemoRoundSummary[] = warmupSegment
    ? [warmupSegment, ...liveRounds]
    : liveRounds;

  const assigned = assignEventsToRounds(
    liveRounds,
    sortedCombat,
    sortedUtility,
    warmupSegment ? warmupEndTick : null,
  );

  const lastLive = liveRounds[liveRounds.length - 1];
  const ctScore = lastLive ? lastLive.ctScoreAfter : 0;
  const tScore = lastLive ? lastLive.tScoreAfter : 0;

  return {
    rounds: finalRounds,
    combatEvents: assigned.combatEvents,
    utilityAndBombEvents: assigned.utilityAndBombEvents,
    ctScore,
    tScore,
    warmupEndTick,
    reconstructionMode,
    reconstructionNotice,
  };
}
