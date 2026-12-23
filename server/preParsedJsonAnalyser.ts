import type {
  DemoParsedCombatEvent,
  DemoPlayerSlotInfo,
  DemoTimelineRound,
  DemoUtilityKind,
  DemoUtilityTimelineItem,
  DirectorTimeline,
} from '../src/types/directorTimeline';
import type { ParsedDemoMatchReport } from '../src/types/demoParser';
import type { TeamSide } from '../src/types/stagex';
import {
  classifyUtilityKind,
  computeRoundFightHeat,
  detectUtilityExecuteWaves,
  ensureRoundBroadcastAnalytics,
  formatBroadcastRoundClock,
} from '../src/utils/jsonTimelineAnalytics';
import {
  buildDirectorTimelineFromParsedRounds,
  type ParsedDemoDataInput,
  type ParsedDemoRoundInput,
  type ParsedUtilityDetonation,
} from './csgoDemoAnalyser';

export interface PreParsedJsonAnalysisResult {
  timeline: DirectorTimeline;
  detectedFormat: 'parsed_demo_report' | 'director_timeline' | 'generic_events_json';
  rawEventsCount: number;
  killsCount: number;
  utilityCount: number;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function sanitizeJsonText(rawText: string): unknown {
  const parsed = JSON.parse(rawText, (key, value) => {
    if (FORBIDDEN_KEYS.has(key)) return undefined;
    return value;
  });
  return parsed;
}

function toFiniteNumber(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toCleanString(val: unknown, maxLen = 120): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function toSteamIdString(val: unknown): string | null {
  if (typeof val === 'string') {
    const clean = val.trim();
    return clean && clean !== '0' ? clean.slice(0, 64) : null;
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return String(Math.trunc(val));
  }
  return null;
}

function normalizeTeamSide(raw: unknown): TeamSide | null {
  if (typeof raw === 'number') {
    if (raw === 3) return 'CT';
    if (raw === 2) return 'T';
    return null;
  }
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'CT' || s === 'COUNTER-TERRORIST' || s === 'COUNTERTERRORIST' || s === '3') return 'CT';
  if (s === 'T' || s === 'TERRORIST' || s === '2') return 'T';
  return null;
}

function toBoolFlag(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw !== 0;
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    return s === '1' || s === 'true' || s === 'yes';
  }
  return false;
}

function normalizeWeaponName(raw: unknown): string {
  const s = toCleanString(raw, 48).toLowerCase().replace(/^weapon_/, '');
  return s || 'unknown';
}

function assignObserverSlots(rawPlayers: Array<{
  steamId64: string;
  name: string;
  teamSide: TeamSide;
  observerSlot?: number;
}>): DemoPlayerSlotInfo[] {
  const ctPlayers: DemoPlayerSlotInfo[] = [];
  const tPlayers: DemoPlayerSlotInfo[] = [];
  const seen = new Set<string>();

  for (const p of rawPlayers) {
    if (!p.steamId64 || seen.has(p.steamId64)) continue;
    seen.add(p.steamId64);
    const entry: DemoPlayerSlotInfo = {
      steamId64: p.steamId64,
      name: p.name || p.steamId64,
      userId: seen.size,
      entityIndex: seen.size,
      teamSide: p.teamSide,
      observerSlot: p.observerSlot ?? 0,
    };
    if (p.teamSide === 'CT') ctPlayers.push(entry);
    else tPlayers.push(entry);
  }

  ctPlayers.forEach((p, idx) => {
    if (!p.observerSlot || p.observerSlot < 1 || p.observerSlot > 10) {
      p.observerSlot = Math.min(5, idx + 1);
    }
  });
  tPlayers.forEach((p, idx) => {
    if (!p.observerSlot || p.observerSlot < 1 || p.observerSlot > 10) {
      p.observerSlot = Math.min(10, 6 + idx);
    }
  });

  return [...ctPlayers, ...tPlayers];
}

function describeUtilityDetail(
  utilityType: DemoUtilityKind,
  rawKind: string,
  opts: { victimName?: string | null; blindDurationSec?: number; site?: string; hasKit?: boolean },
): string {
  const k = rawKind.toLowerCase();
  if (utilityType === 'smoke') {
    return k.includes('throw') ? 'Smoke Thrown' : 'Smoke Bloomed';
  }
  if (utilityType === 'flash') {
    return k.includes('throw') ? 'Flashbang Thrown' : 'Flashbang Popped';
  }
  if (utilityType === 'blind') {
    const dur = opts.blindDurationSec ? ` (${opts.blindDurationSec.toFixed(1)}s)` : '';
    return `Blinded ${opts.victimName || 'Player'}${dur}`;
  }
  if (utilityType === 'he') {
    return k.includes('throw') ? 'HE Grenade Thrown' : 'HE Grenade Detonated';
  }
  if (utilityType === 'molotov') {
    return k.includes('throw') ? 'Molotov / Incendiary Thrown' : 'Fire Ignited';
  }
  if (k.includes('plant')) return `Bomb Planted${opts.site ? ` (${opts.site} Site)` : ''}`;
  if (k.includes('begin_defuse') || k.includes('begindefuse')) {
    return `Defuse Started${opts.hasKit ? ' (Kit)' : ''}`;
  }
  if (k.includes('defuse')) return 'Bomb Defused';
  if (k.includes('explode')) return 'Bomb Exploded';
  return 'Objective Event';
}

function finalizeTimelineWithAnalytics(
  baseTimeline: DirectorTimeline,
  detectedFormat: PreParsedJsonAnalysisResult['detectedFormat'],
  utilityByRoundMap?: Map<number, DemoUtilityTimelineItem[]>,
): PreParsedJsonAnalysisResult {
  let totalUtilityEvents = 0;
  let killsCount = 0;
  let hottestRoundNumber: number | null = null;
  let hottestPeak = -1;

  const enrichedRounds: DemoTimelineRound[] = baseTimeline.rounds.map((round) => {
    const plantedEv = round.events.find((ev) => ev.kind === 'bomb_planted') ?? null;
    const plantedAtLiveSec = plantedEv ? plantedEv.liveElapsedSec : null;

    const explicitUtilities = utilityByRoundMap?.get(round.roundNumber);
    const nextRoundBase: DemoTimelineRound =
      explicitUtilities && explicitUtilities.length > 0
        ? {
            ...round,
            utilityTimeline: [...explicitUtilities].sort(
              (a, b) => a.liveElapsedSec - b.liveElapsedSec || a.tick - b.tick,
            ),
            utilityWaves: detectUtilityExecuteWaves(
              explicitUtilities,
              round.roundNumber,
              plantedAtLiveSec,
            ),
          }
        : round;

    const { fightHeat, utilityTimeline, utilityWaves } = ensureRoundBroadcastAnalytics({
      ...nextRoundBase,
      fightHeat: undefined,
    });

    const roundKills = round.events.filter((ev) => ev.kind === 'player_death').length;
    killsCount += roundKills;
    totalUtilityEvents += utilityTimeline.length;
    if (fightHeat.peakHeat > hottestPeak || (fightHeat.peakHeat === hottestPeak && hottestRoundNumber === null)) {
      hottestPeak = fightHeat.peakHeat;
      hottestRoundNumber = round.roundNumber;
    }

    return {
      ...nextRoundBase,
      fightHeat,
      utilityTimeline,
      utilityWaves,
    };
  });

  const rawEventsCount =
    baseTimeline.rawEventsCount ??
    enrichedRounds.reduce((sum, r) => sum + r.events.length + (r.utilityTimeline?.length ?? 0), 0);

  const timeline: DirectorTimeline = {
    ...baseTimeline,
    sourceFormat: detectedFormat,
    killsCount,
    rawEventsCount,
    totalUtilityEvents,
    hottestRoundNumber,
    totalRounds: enrichedRounds.length,
    totalCuts: enrichedRounds.reduce((sum, r) => sum + r.cuts.length, 0),
    rounds: enrichedRounds,
  };

  return {
    timeline,
    detectedFormat,
    rawEventsCount,
    killsCount,
    utilityCount: totalUtilityEvents,
  };
}

function isDirectorTimelinePayload(obj: Record<string, unknown>): obj is Record<string, unknown> {
  if (!Array.isArray(obj.rounds) || obj.rounds.length === 0) return false;
  const first = obj.rounds[0];
  return (
    isPlainRecord(first) &&
    typeof first.roundNumber === 'number' &&
    Array.isArray(first.cuts) &&
    Array.isArray(first.events)
  );
}

function isParsedDemoMatchReportPayload(obj: Record<string, unknown>): boolean {
  return (
    isPlainRecord(obj.matchMetadata) &&
    Array.isArray(obj.rounds) &&
    Array.isArray(obj.combatEvents)
  );
}

function analyseParsedDemoReportJson(
  report: ParsedDemoMatchReport,
  fileName: string,
): PreParsedJsonAnalysisResult {
  const tickRate = Math.max(16, Math.round(toFiniteNumber(report.matchMetadata?.serverTickrate, 64)));
  const mapName = toCleanString(report.matchMetadata?.mapName, 80) || 'de_mirage';
  const totalTicks = Math.max(1, Math.round(toFiniteNumber(report.matchMetadata?.totalTicks, 0)));

  const basePlayers = assignObserverSlots(
    (report.players ?? [])
      .filter((p) => p && (p.team === 'CT' || p.team === 'T'))
      .map((p) => ({
        steamId64: toSteamIdString(p.steamId64) || p.name,
        name: toCleanString(p.name, 64) || 'Player',
        teamSide: p.team as TeamSide,
      })),
  );
  const playerById = new Map<string, DemoPlayerSlotInfo>();
  const playerByName = new Map<string, DemoPlayerSlotInfo>();
  for (const p of basePlayers) {
    playerById.set(p.steamId64, p);
    playerByName.set(p.name.toLowerCase(), p);
  }

  const resolvePlayer = (steamId: string | null | undefined, name: string | null | undefined) => {
    if (steamId && playerById.has(steamId)) return playerById.get(steamId)!;
    if (name && playerByName.has(name.toLowerCase())) return playerByName.get(name.toLowerCase())!;
    return null;
  };

  const rawRounds = (report.rounds ?? []).filter((r) => !r.isWarmup);
  const effectiveRounds = rawRounds.length > 0 ? rawRounds : report.rounds ?? [];
  const utilityByRoundMap = new Map<number, DemoUtilityTimelineItem[]>();

  const parsedRounds: ParsedDemoRoundInput[] = effectiveRounds.map((r, idx) => {
    const roundNumber = Math.max(1, Math.round(toFiniteNumber(r.roundNumber, idx + 1)));
    const startTick = Math.max(0, Math.round(toFiniteNumber(r.startTick, idx * tickRate * 60)));
    const freezeEndTick = Math.max(
      startTick,
      Math.round(toFiniteNumber(r.freezeEndTick, startTick + tickRate * 15)),
    );
    const endTick = Math.max(
      freezeEndTick + tickRate,
      Math.round(toFiniteNumber(r.endTick, freezeEndTick + Math.max(20, toFiniteNumber(r.durationSec, 45)) * tickRate)),
    );

    const roundCombat = (report.combatEvents ?? []).filter((ev) => ev.roundNumber === roundNumber);
    const roundUtilBomb = (report.utilityAndBombEvents ?? []).filter((ev) => ev.roundNumber === roundNumber);

    const events: DemoParsedCombatEvent[] = [];
    const utilityDetonations: ParsedUtilityDetonation[] = [];
    const roundUtilItems: DemoUtilityTimelineItem[] = [];

    let evSeq = 0;
    for (const ev of roundCombat) {
      if (ev.kind !== 'kill' && ev.kind !== 'damage') continue;
      const actor = resolvePlayer(ev.attackerSteamId64, ev.attackerName);
      const victim = resolvePlayer(ev.victimSteamId64, ev.victimName);
      const assister = resolvePlayer(ev.assisterSteamId64, ev.assisterName);
      const liveElapsedSec = Number(((ev.tick - freezeEndTick) / tickRate).toFixed(2));
      evSeq += 1;
      events.push({
        id: `json-r${roundNumber}-c${evSeq}`,
        kind: ev.kind === 'kill' ? 'player_death' : 'player_hurt',
        tick: ev.tick,
        liveElapsedSec,
        actorSteamId64: ev.attackerSteamId64 ?? actor?.steamId64 ?? null,
        actorName: ev.attackerName ?? actor?.name ?? null,
        actorSlot: actor?.observerSlot ?? null,
        actorTeamSide: actor?.teamSide ?? null,
        victimSteamId64: ev.victimSteamId64 ?? victim?.steamId64 ?? null,
        victimName: ev.victimName ?? victim?.name ?? null,
        victimSlot: victim?.observerSlot ?? null,
        victimTeamSide: victim?.teamSide ?? null,
        weapon: normalizeWeaponName(ev.weapon),
        damage: toFiniteNumber(ev.damage, ev.kind === 'kill' ? 100 : 0),
        headshot: Boolean(ev.headshot),
        wallbang: toFiniteNumber(ev.wallbangCount, 0) > 0,
        throughSmoke: Boolean(ev.throughSmoke),
        noScope: Boolean(ev.noScope),
        attackerBlind: Boolean(ev.blind),
        attackerInAir: Boolean(ev.attackerInAir),
        flashAssist: Boolean(ev.flashAssist),
        assisterSteamId64: ev.assisterSteamId64 ?? assister?.steamId64 ?? null,
        assisterName: ev.assisterName ?? assister?.name ?? null,
        assisterTeamSide: assister?.teamSide ?? actor?.teamSide ?? null,
      });
    }

    let plantedAtLiveSec: number | null = null;
    for (const ub of roundUtilBomb) {
      if (ub.kind === 'bomb_plant') {
        const sec = (ub.tick - freezeEndTick) / tickRate;
        if (plantedAtLiveSec === null || sec < plantedAtLiveSec) plantedAtLiveSec = sec;
      }
    }

    let utilSeq = 0;
    for (const ub of roundUtilBomb) {
      const actor = resolvePlayer(ub.actorSteamId64, ub.actorName);
      const liveElapsedSec = Number(((ub.tick - freezeEndTick) / tickRate).toFixed(2));

      if (
        ub.kind === 'bomb_plant' ||
        ub.kind === 'bomb_begin_defuse' ||
        ub.kind === 'bomb_defuse' ||
        ub.kind === 'bomb_explode'
      ) {
        evSeq += 1;
        const mappedKind =
          ub.kind === 'bomb_plant'
            ? 'bomb_planted'
            : ub.kind === 'bomb_begin_defuse'
            ? 'bomb_begindefuse'
            : ub.kind === 'bomb_defuse'
            ? 'bomb_defused'
            : 'bomb_exploded';
        events.push({
          id: `json-r${roundNumber}-b${evSeq}`,
          kind: mappedKind,
          tick: ub.tick,
          liveElapsedSec,
          actorSteamId64: ub.actorSteamId64 ?? actor?.steamId64 ?? null,
          actorName: ub.actorName ?? actor?.name ?? null,
          actorSlot: actor?.observerSlot ?? null,
          actorTeamSide: actor?.teamSide ?? (mappedKind === 'bomb_planted' ? 'T' : 'CT'),
          site: ub.site,
          hasKit: ub.hasKit,
        });
      }

      if (ub.kind === 'flash_detonate' || ub.kind === 'he_detonate') {
        utilityDetonations.push({
          kind: ub.kind === 'flash_detonate' ? 'flashbang_detonate' : 'hegrenade_detonate',
          tick: ub.tick,
          liveElapsedSec,
          throwerSteamId64: ub.actorSteamId64 ?? actor?.steamId64 ?? null,
          throwerName: ub.actorName ?? actor?.name ?? null,
          throwerSlot: actor?.observerSlot ?? null,
          throwerTeamSide: actor?.teamSide ?? null,
        });
      }

      const utilityType = classifyUtilityKind(ub.kind);
      if (utilityType) {
        utilSeq += 1;
        roundUtilItems.push({
          id: `json-r${roundNumber}-u${utilSeq}`,
          tick: ub.tick,
          liveElapsedSec,
          displayClock: formatBroadcastRoundClock(liveElapsedSec, plantedAtLiveSec),
          utilityType,
          rawKind: ub.kind,
          actorSteamId64: ub.actorSteamId64 ?? actor?.steamId64 ?? null,
          actorName: ub.actorName || actor?.name || 'Player',
          actorSlot: actor?.observerSlot ?? null,
          actorTeamSide: actor?.teamSide ?? null,
          victimName: ub.victimName ?? null,
          blindDurationSec:
            typeof ub.blindDurationSec === 'number' && Number.isFinite(ub.blindDurationSec)
              ? Number(ub.blindDurationSec.toFixed(2))
              : undefined,
          site: ub.site,
          effective:
            utilityType === 'blind'
              ? (ub.blindDurationSec ?? 0) >= 1.0
              : utilityType === 'bomb',
          detail: describeUtilityDetail(utilityType, ub.kind, {
            victimName: ub.victimName,
            blindDurationSec: ub.blindDurationSec,
            site: ub.site,
            hasKit: ub.hasKit,
          }),
        });
      }
    }

    utilityByRoundMap.set(roundNumber, roundUtilItems);

    const freezetimeDurationSec = Math.max(0, Number(((freezeEndTick - startTick) / tickRate).toFixed(2)));
    const liveDurationSec = Math.max(1, Number(((endTick - freezeEndTick) / tickRate).toFixed(2)));

    return {
      roundNumber,
      ctScoreBefore: Math.max(0, Math.round(toFiniteNumber(r.ctScoreBefore, 0))),
      tScoreBefore: Math.max(0, Math.round(toFiniteNumber(r.tScoreBefore, 0))),
      ctScoreAfter: Math.max(0, Math.round(toFiniteNumber(r.ctScoreAfter, 0))),
      tScoreAfter: Math.max(0, Math.round(toFiniteNumber(r.tScoreAfter, 0))),
      winnerSide: r.winner === 'CT' || r.winner === 'T' ? r.winner : null,
      winReason: r.winReason ?? undefined,
      startTick,
      freezeEndTick,
      endTick,
      freezetimeDurationSec,
      liveDurationSec,
      players: basePlayers,
      events,
      utilityDetonations,
    };
  });

  if (parsedRounds.length === 0) {
    throw new Error('The uploaded ParsedDemoMatchReport JSON contains 0 rounds.');
  }

  const input: ParsedDemoDataInput = {
    fileName,
    mapName,
    tickRate,
    totalTicks,
    rounds: parsedRounds,
    rawEventsCount: (report.combatEvents?.length ?? 0) + (report.utilityAndBombEvents?.length ?? 0),
    parserWarning: report.matchMetadata?.reconstructionNotice ?? null,
  };

  const timeline = buildDirectorTimelineFromParsedRounds(input);
  return finalizeTimelineWithAnalytics(timeline, 'parsed_demo_report', utilityByRoundMap);
}

function analyseGenericPreParsedJson(
  root: Record<string, unknown>,
  fileName: string,
): PreParsedJsonAnalysisResult {
  const header = isPlainRecord(root.header)
    ? root.header
    : isPlainRecord(root.matchMetadata)
    ? root.matchMetadata
    : isPlainRecord(root.metadata)
    ? root.metadata
    : {};

  const mapName =
    toCleanString(root.mapName ?? root.map ?? header.mapName ?? header.map_name ?? header.map, 80) ||
    'de_mirage';
  const tickRate = Math.max(
    16,
    Math.min(
      256,
      Math.round(
        toFiniteNumber(
          root.tickRate ??
            root.tickrate ??
            header.tickRate ??
            header.tickrate ??
            header.serverTickrate,
          64,
        ),
      ),
    ),
  );

  const playerCollector = new Map<string, { steamId64: string; name: string; teamSide: TeamSide }>();
  const registerPlayer = (
    rawSteamId: unknown,
    rawName: unknown,
    rawSide: unknown,
  ): { steamId64: string | null; name: string | null; side: TeamSide | null } => {
    const name = toCleanString(rawName, 64) || null;
    const steamId64 = toSteamIdString(rawSteamId) || (name ? `name:${name.toLowerCase()}` : null);
    const side = normalizeTeamSide(rawSide);
    if (steamId64 && name) {
      const existing = playerCollector.get(steamId64);
      if (!existing) {
        playerCollector.set(steamId64, {
          steamId64,
          name,
          teamSide: side ?? 'CT',
        });
      } else if (side && existing.teamSide !== side) {
        existing.teamSide = side;
      }
    }
    return { steamId64, name, side };
  };

  if (Array.isArray(root.players)) {
    for (const p of root.players) {
      if (!isPlainRecord(p)) continue;
      registerPlayer(
        p.steamId64 ?? p.steamid ?? p.steamId ?? p.xuid,
        p.name ?? p.alias ?? p.playerName,
        p.teamSide ?? p.team ?? p.side,
      );
    }
  }

  interface RawGenericRoundBucket {
    roundNumber: number;
    ctScoreBefore: number;
    tScoreBefore: number;
    ctScoreAfter: number;
    tScoreAfter: number;
    winnerSide: TeamSide | null;
    startTick: number;
    freezeEndTick: number;
    endTick: number;
    events: DemoParsedCombatEvent[];
    utilityDetonations: ParsedUtilityDetonation[];
    utilities: DemoUtilityTimelineItem[];
  }

  const roundsByNum = new Map<number, RawGenericRoundBucket>();
  const ensureRound = (roundNum: number, rawMeta?: Record<string, unknown>): RawGenericRoundBucket => {
    const safeNum = Math.max(1, Math.min(200, Math.round(roundNum || 1)));
    let bucket = roundsByNum.get(safeNum);
    if (!bucket) {
      const startTick = Math.max(
        0,
        Math.round(toFiniteNumber(rawMeta?.startTick ?? rawMeta?.start_tick ?? rawMeta?.tick, 0)),
      );
      const freezeEndTick = Math.max(
        startTick,
        Math.round(
          toFiniteNumber(
            rawMeta?.freezeEndTick ?? rawMeta?.freeze_end_tick ?? rawMeta?.freezeTimeEndTick,
            startTick,
          ),
        ),
      );
      const endTick = Math.max(
        freezeEndTick,
        Math.round(toFiniteNumber(rawMeta?.endTick ?? rawMeta?.end_tick ?? rawMeta?.officialEndTick, freezeEndTick)),
      );
      bucket = {
        roundNumber: safeNum,
        ctScoreBefore: Math.max(0, Math.round(toFiniteNumber(rawMeta?.ctScoreBefore ?? rawMeta?.ct_score_before, 0))),
        tScoreBefore: Math.max(0, Math.round(toFiniteNumber(rawMeta?.tScoreBefore ?? rawMeta?.t_score_before, 0))),
        ctScoreAfter: Math.max(0, Math.round(toFiniteNumber(rawMeta?.ctScoreAfter ?? rawMeta?.ctScore ?? rawMeta?.ct_score, 0))),
        tScoreAfter: Math.max(0, Math.round(toFiniteNumber(rawMeta?.tScoreAfter ?? rawMeta?.tScore ?? rawMeta?.t_score, 0))),
        winnerSide: normalizeTeamSide(rawMeta?.winnerSide ?? rawMeta?.winner ?? rawMeta?.winningSide),
        startTick,
        freezeEndTick,
        endTick,
        events: [],
        utilityDetonations: [],
        utilities: [],
      };
      roundsByNum.set(safeNum, bucket);
    }
    return bucket;
  };

  let eventCounter = 0;
  const ingestEventArray = (
    items: unknown[],
    defaultRoundNumber: number | null,
    forcedCategory?: 'kill' | 'damage' | 'utility' | 'bomb',
    defaultUtilityKind?: DemoUtilityKind,
  ) => {
    for (const raw of items) {
      if (!isPlainRecord(raw)) continue;
      const roundNumber = Math.max(
        1,
        Math.round(
          toFiniteNumber(
            raw.roundNumber ?? raw.round ?? raw.round_number ?? defaultRoundNumber,
            defaultRoundNumber ?? 1,
          ),
        ),
      );
      const bucket = ensureRound(roundNumber);
      const rawKind = toCleanString(
        raw.kind ?? raw.event_name ?? raw.event ?? raw.type ?? (defaultUtilityKind ?? forcedCategory ?? ''),
        48,
      ).toLowerCase();

      const tick = Math.max(0, Math.round(toFiniteNumber(raw.tick, 0)));
      const explicitSec =
        typeof raw.liveElapsedSec === 'number' && Number.isFinite(raw.liveElapsedSec)
          ? raw.liveElapsedSec
          : typeof raw.roundElapsedSec === 'number' && Number.isFinite(raw.roundElapsedSec)
          ? raw.roundElapsedSec
          : typeof raw.seconds === 'number' && Number.isFinite(raw.seconds)
          ? raw.seconds
          : typeof raw.timeSec === 'number' && Number.isFinite(raw.timeSec)
          ? raw.timeSec
          : typeof raw.time === 'number' && Number.isFinite(raw.time)
          ? raw.time
          : null;
      const liveElapsedSec =
        explicitSec !== null
          ? Number(explicitSec.toFixed(2))
          : bucket.freezeEndTick > 0 && tick > 0
          ? Number(((tick - bucket.freezeEndTick) / tickRate).toFixed(2))
          : Number((tick / tickRate).toFixed(2));

      if (tick > bucket.endTick) bucket.endTick = tick;

      const isKill =
        forcedCategory === 'kill' ||
        rawKind === 'kill' ||
        rawKind === 'player_death' ||
        (forcedCategory !== 'utility' &&
          forcedCategory !== 'bomb' &&
          Boolean(raw.victimName || raw.victim_name || raw.user_name));
      const isDamage =
        forcedCategory === 'damage' ||
        rawKind === 'damage' ||
        rawKind === 'player_hurt';

      const utilKind =
        forcedCategory === 'utility' || forcedCategory === 'bomb'
          ? classifyUtilityKind(
              rawKind || toCleanString(raw.grenadeType ?? raw.grenade ?? raw.weapon, 32),
            ) ?? defaultUtilityKind ?? (forcedCategory === 'bomb' ? 'bomb' : null)
          : !isKill && !isDamage
          ? classifyUtilityKind(rawKind)
          : null;

      if (isKill && !isDamage && !utilKind) {
        const actor = registerPlayer(
          raw.attackerSteamId64 ?? raw.attacker_steamid ?? raw.killerSteamId64 ?? raw.actorSteamId64,
          raw.attackerName ?? raw.attacker_name ?? raw.killerName ?? raw.actorName,
          raw.attackerSide ?? raw.attackerTeam ?? raw.actorTeamSide ?? raw.killerTeamSide,
        );
        const victim = registerPlayer(
          raw.victimSteamId64 ?? raw.victim_steamid ?? raw.user_steamid,
          raw.victimName ?? raw.victim_name ?? raw.user_name,
          raw.victimSide ?? raw.victimTeam ?? raw.victimTeamSide,
        );
        const assister = registerPlayer(
          raw.assisterSteamId64 ?? raw.assister_steamid,
          raw.assisterName ?? raw.assister_name,
          raw.assisterSide ?? raw.assisterTeamSide ?? actor.side,
        );
        eventCounter += 1;
        bucket.events.push({
          id: `gen-r${roundNumber}-k${eventCounter}`,
          kind: 'player_death',
          tick: tick || Math.round(Math.max(0, liveElapsedSec) * tickRate),
          liveElapsedSec,
          actorSteamId64: actor.steamId64,
          actorName: actor.name,
          actorSlot: null,
          actorTeamSide: actor.side,
          victimSteamId64: victim.steamId64,
          victimName: victim.name,
          victimSlot: null,
          victimTeamSide: victim.side,
          weapon: normalizeWeaponName(raw.weapon),
          damage: toFiniteNumber(raw.damage ?? raw.dmg_health, 100),
          headshot: toBoolFlag(raw.headshot ?? raw.isHeadshot),
          wallbang: toBoolFlag(raw.wallbang ?? raw.penetrated ?? raw.wallbangCount),
          throughSmoke: toBoolFlag(raw.throughSmoke ?? raw.thrusmoke ?? raw.thruSmoke),
          noScope: toBoolFlag(raw.noScope ?? raw.noscope),
          attackerBlind: toBoolFlag(raw.attackerBlind ?? raw.attackerblind ?? raw.blind),
          attackerInAir: toBoolFlag(raw.attackerInAir ?? raw.attackerinair),
          flashAssist: toBoolFlag(raw.flashAssist ?? raw.assistedflash),
          assisterSteamId64: assister.steamId64,
          assisterName: assister.name,
          assisterTeamSide: assister.side,
        });
        continue;
      }

      if (isDamage && !utilKind) {
        const actor = registerPlayer(
          raw.attackerSteamId64 ?? raw.attacker_steamid ?? raw.actorSteamId64,
          raw.attackerName ?? raw.attacker_name ?? raw.actorName,
          raw.attackerSide ?? raw.attackerTeam ?? raw.actorTeamSide,
        );
        const victim = registerPlayer(
          raw.victimSteamId64 ?? raw.victim_steamid ?? raw.user_steamid,
          raw.victimName ?? raw.victim_name ?? raw.user_name,
          raw.victimSide ?? raw.victimTeam ?? raw.victimTeamSide,
        );
        eventCounter += 1;
        bucket.events.push({
          id: `gen-r${roundNumber}-d${eventCounter}`,
          kind: 'player_hurt',
          tick: tick || Math.round(Math.max(0, liveElapsedSec) * tickRate),
          liveElapsedSec,
          actorSteamId64: actor.steamId64,
          actorName: actor.name,
          actorSlot: null,
          actorTeamSide: actor.side,
          victimSteamId64: victim.steamId64,
          victimName: victim.name,
          victimSlot: null,
          victimTeamSide: victim.side,
          weapon: normalizeWeaponName(raw.weapon),
          damage: Math.max(0, Math.round(toFiniteNumber(raw.damage ?? raw.dmg_health ?? raw.hpDamage, 0))),
          headshot: toBoolFlag(raw.headshot),
        });
        continue;
      }

      if (utilKind) {
        const actor = registerPlayer(
          raw.actorSteamId64 ?? raw.throwerSteamId64 ?? raw.attackerSteamId64 ?? raw.user_steamid ?? raw.steamid,
          raw.actorName ?? raw.throwerName ?? raw.attackerName ?? raw.user_name ?? raw.playerName ?? raw.name,
          raw.actorTeamSide ?? raw.throwerSide ?? raw.teamSide ?? raw.side ?? raw.team,
        );
        const victimName = toCleanString(raw.victimName ?? raw.victim_name, 64) || null;
        const blindDurationSec =
          typeof raw.blindDurationSec === 'number'
            ? raw.blindDurationSec
            : typeof raw.blind_duration === 'number'
            ? raw.blind_duration
            : undefined;
        const site = toCleanString(raw.site ?? raw.bombsite, 16) || undefined;
        const hasKit = toBoolFlag(raw.hasKit ?? raw.haskit);

        eventCounter += 1;
        if (utilKind === 'bomb') {
          const bombKind = rawKind.includes('plant')
            ? 'bomb_planted'
            : rawKind.includes('begin')
            ? 'bomb_begindefuse'
            : rawKind.includes('defuse')
            ? 'bomb_defused'
            : 'bomb_exploded';
          bucket.events.push({
            id: `gen-r${roundNumber}-b${eventCounter}`,
            kind: bombKind,
            tick: tick || Math.round(Math.max(0, liveElapsedSec) * tickRate),
            liveElapsedSec,
            actorSteamId64: actor.steamId64,
            actorName: actor.name,
            actorSlot: null,
            actorTeamSide: actor.side ?? (bombKind === 'bomb_planted' ? 'T' : 'CT'),
            site,
            hasKit,
          });
        } else if (utilKind === 'flash' || utilKind === 'he') {
          bucket.utilityDetonations.push({
            kind: utilKind === 'flash' ? 'flashbang_detonate' : 'hegrenade_detonate',
            tick: tick || Math.round(Math.max(0, liveElapsedSec) * tickRate),
            liveElapsedSec,
            throwerSteamId64: actor.steamId64,
            throwerName: actor.name,
            throwerSlot: null,
            throwerTeamSide: actor.side,
          });
        }

        bucket.utilities.push({
          id: `gen-r${roundNumber}-u${eventCounter}`,
          tick: tick || Math.round(Math.max(0, liveElapsedSec) * tickRate),
          liveElapsedSec,
          displayClock: formatBroadcastRoundClock(liveElapsedSec, null),
          utilityType: utilKind,
          rawKind: rawKind || utilKind,
          actorSteamId64: actor.steamId64,
          actorName: actor.name || 'Player',
          actorSlot: null,
          actorTeamSide: actor.side,
          victimName,
          blindDurationSec:
            typeof blindDurationSec === 'number' && Number.isFinite(blindDurationSec)
              ? Number(blindDurationSec.toFixed(2))
              : undefined,
          site,
          effective: utilKind === 'blind' ? (blindDurationSec ?? 0) >= 1.0 : utilKind === 'bomb',
          detail: describeUtilityDetail(utilKind, rawKind || utilKind, {
            victimName,
            blindDurationSec,
            site,
            hasKit,
          }),
        });
      }
    }
  };

  // Ingest round-nested arrays (e.g. awpy `gameRounds` or custom `rounds`)
  const nestedRounds = Array.isArray(root.rounds)
    ? root.rounds
    : Array.isArray(root.gameRounds)
    ? root.gameRounds
    : [];
  nestedRounds.forEach((rawRound, idx) => {
    if (!isPlainRecord(rawRound)) return;
    const rNum = Math.max(
      1,
      Math.round(toFiniteNumber(rawRound.roundNumber ?? rawRound.roundNum ?? rawRound.round, idx + 1)),
    );
    ensureRound(rNum, rawRound);
    if (Array.isArray(rawRound.kills)) ingestEventArray(rawRound.kills, rNum, 'kill');
    if (Array.isArray(rawRound.damages)) ingestEventArray(rawRound.damages, rNum, 'damage');
    if (Array.isArray(rawRound.grenades)) ingestEventArray(rawRound.grenades, rNum, 'utility');
    if (Array.isArray(rawRound.smokes)) ingestEventArray(rawRound.smokes, rNum, 'utility', 'smoke');
    if (Array.isArray(rawRound.flashes)) ingestEventArray(rawRound.flashes, rNum, 'utility', 'flash');
    if (Array.isArray(rawRound.molotovs)) ingestEventArray(rawRound.molotovs, rNum, 'utility', 'molotov');
    if (Array.isArray(rawRound.hegrenades)) ingestEventArray(rawRound.hegrenades, rNum, 'utility', 'he');
    if (Array.isArray(rawRound.blinds)) ingestEventArray(rawRound.blinds, rNum, 'utility', 'blind');
    if (Array.isArray(rawRound.utility)) ingestEventArray(rawRound.utility, rNum, 'utility');
    if (Array.isArray(rawRound.bombEvents)) ingestEventArray(rawRound.bombEvents, rNum, 'bomb', 'bomb');
    if (Array.isArray(rawRound.bombs)) ingestEventArray(rawRound.bombs, rNum, 'bomb', 'bomb');
    if (Array.isArray(rawRound.events)) ingestEventArray(rawRound.events, rNum);
  });

  // Ingest flat top-level event arrays (e.g. demoparser2 / custom flat exports)
  if (Array.isArray(root.kills)) ingestEventArray(root.kills, null, 'kill');
  if (Array.isArray(root.deaths)) ingestEventArray(root.deaths, null, 'kill');
  if (Array.isArray(root.damages)) ingestEventArray(root.damages, null, 'damage');
  if (Array.isArray(root.combatEvents)) ingestEventArray(root.combatEvents, null);
  if (Array.isArray(root.utilityAndBombEvents)) ingestEventArray(root.utilityAndBombEvents, null, 'utility');
  if (Array.isArray(root.grenades)) ingestEventArray(root.grenades, null, 'utility');
  if (Array.isArray(root.utility)) ingestEventArray(root.utility, null, 'utility');
  if (Array.isArray(root.bombs)) ingestEventArray(root.bombs, null, 'bomb');
  if (Array.isArray(root.events)) ingestEventArray(root.events, null);

  if (roundsByNum.size === 0) {
    throw new Error(
      'No recognizable rounds, kills, combatEvents, or utility arrays found in this JSON file.',
    );
  }

  const slottedPlayers = assignObserverSlots(Array.from(playerCollector.values()));
  const slotById = new Map<string, DemoPlayerSlotInfo>();
  for (const p of slottedPlayers) {
    slotById.set(p.steamId64, p);
  }

  const sortedRoundNums = Array.from(roundsByNum.keys()).sort((a, b) => a - b);
  const utilityByRoundMap = new Map<number, DemoUtilityTimelineItem[]>();

  const parsedRounds: ParsedDemoRoundInput[] = sortedRoundNums.map((rNum) => {
    const b = roundsByNum.get(rNum)!;
    const plantedEv = b.events.find((ev) => ev.kind === 'bomb_planted') ?? null;
    const plantedAtLiveSec = plantedEv ? plantedEv.liveElapsedSec : null;

    const events = b.events.map((ev) => {
      const actor = ev.actorSteamId64 ? slotById.get(ev.actorSteamId64) : undefined;
      const victim = ev.victimSteamId64 ? slotById.get(ev.victimSteamId64) : undefined;
      return {
        ...ev,
        actorSlot: ev.actorSlot ?? actor?.observerSlot ?? null,
        actorTeamSide: ev.actorTeamSide ?? actor?.teamSide ?? null,
        victimSlot: ev.victimSlot ?? victim?.observerSlot ?? null,
        victimTeamSide: ev.victimTeamSide ?? victim?.teamSide ?? null,
      };
    });

    const utilities = b.utilities.map((u) => {
      const actor = u.actorSteamId64 ? slotById.get(u.actorSteamId64) : undefined;
      return {
        ...u,
        displayClock: formatBroadcastRoundClock(u.liveElapsedSec, plantedAtLiveSec),
        actorSlot: u.actorSlot ?? actor?.observerSlot ?? null,
        actorTeamSide: u.actorTeamSide ?? actor?.teamSide ?? null,
      };
    });
    utilityByRoundMap.set(rNum, utilities);

    const maxSec = Math.max(
      10,
      ...events.map((e) => e.liveElapsedSec),
      ...utilities.map((u) => u.liveElapsedSec),
    );
    const liveDurationSec =
      b.endTick > b.freezeEndTick
        ? Number(((b.endTick - b.freezeEndTick) / tickRate).toFixed(2))
        : Number((maxSec + 2).toFixed(2));
    const freezetimeDurationSec =
      b.freezeEndTick > b.startTick
        ? Number(((b.freezeEndTick - b.startTick) / tickRate).toFixed(2))
        : 15;

    return {
      roundNumber: b.roundNumber,
      ctScoreBefore: b.ctScoreBefore,
      tScoreBefore: b.tScoreBefore,
      ctScoreAfter: b.ctScoreAfter,
      tScoreAfter: b.tScoreAfter,
      winnerSide: b.winnerSide,
      startTick: b.startTick,
      freezeEndTick: b.freezeEndTick,
      endTick: Math.max(b.endTick, b.freezeEndTick + Math.round(liveDurationSec * tickRate)),
      freezetimeDurationSec,
      liveDurationSec,
      players: slottedPlayers,
      events,
      utilityDetonations: b.utilityDetonations,
    };
  });

  const maxTick = parsedRounds.reduce((m, r) => Math.max(m, r.endTick), 0);
  const timeline = buildDirectorTimelineFromParsedRounds({
    fileName,
    mapName,
    tickRate,
    totalTicks: maxTick,
    rounds: parsedRounds,
  });

  return finalizeTimelineWithAnalytics(timeline, 'generic_events_json', utilityByRoundMap);
}

/**
 * Parses and analyses an uploaded pre-parsed JSON payload (StageX ParsedDemoMatchReport,
 * StageX DirectorTimeline, or external CS2/CS:GO demo-parser JSON) into a unified
 * DirectorTimeline enriched with Camera Cuts, Fight Heats, and Utility Timelines.
 */
export function analysePreParsedDemoJsonText(
  rawJsonText: string,
  fileName: string,
): PreParsedJsonAnalysisResult {
  const cleanFileName = toCleanString(fileName, 120) || 'parsed-match.json';
  let parsed: unknown;
  try {
    parsed = sanitizeJsonText(rawJsonText);
  } catch (err) {
    throw new Error(
      `Invalid JSON file: ${err instanceof Error ? err.message : 'failed to parse JSON syntax.'}`,
    );
  }

  if (!isPlainRecord(parsed)) {
    throw new Error('Expected a JSON object at the root of the pre-parsed file.');
  }

  // Case 1: Already a StageX DirectorTimeline JSON
  if (isDirectorTimelinePayload(parsed)) {
    const existing = parsed as unknown as DirectorTimeline;
    const normalizedTimeline: DirectorTimeline = {
      ...existing,
      fileName: cleanFileName || existing.fileName || 'director_timeline.json',
      generatedAt: existing.generatedAt || new Date().toISOString(),
      mapName: toCleanString(existing.mapName, 80) || 'de_mirage',
      tickRate: Math.max(16, Math.round(toFiniteNumber(existing.tickRate, 64))),
      totalTicks: Math.max(0, Math.round(toFiniteNumber(existing.totalTicks, 0))),
      players: Array.isArray(existing.players) ? existing.players : [],
      rounds: existing.rounds,
    };
    return finalizeTimelineWithAnalytics(normalizedTimeline, 'director_timeline');
  }

  // Case 2: StageX ParsedDemoMatchReport JSON (e.g. from `npm run parse-demo`)
  if (isParsedDemoMatchReportPayload(parsed)) {
    return analyseParsedDemoReportJson(parsed as unknown as ParsedDemoMatchReport, cleanFileName);
  }

  // Case 3: Generic / External CS2/CS:GO pre-parsed JSON (demoparser2, awpy, cs-demo-manager, custom)
  return analyseGenericPreParsedJson(parsed, cleanFileName);
}

export { computeRoundFightHeat };
