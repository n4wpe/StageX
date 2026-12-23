import type {
  DemoFightHeatBucket,
  DemoParsedCombatEvent,
  DemoPlayerSlotInfo,
  DemoRoundFightHeatSummary,
  DemoTimelineRound,
  DemoUtilityExecuteWave,
  DemoUtilityKind,
  DemoUtilityTimelineItem,
} from '../types/directorTimeline';
import type { TeamSide } from '../types/stagex';

const DEFAULT_ROUND_TIME_LIMIT_SEC = 115;
const DEFAULT_C4_TIMER_SEC = 40;
const HEAT_BUCKET_SIZE_SEC = 3;
const EXECUTE_WAVE_GAP_SEC = 4.2;

export function formatBroadcastRoundClock(
  liveElapsedSec: number,
  plantedAtLiveSec: number | null,
): string {
  if (!Number.isFinite(liveElapsedSec)) return '1:55';
  if (liveElapsedSec < 0) {
    return `FREEZE ${liveElapsedSec.toFixed(1)}s`;
  }
  if (plantedAtLiveSec !== null && liveElapsedSec >= plantedAtLiveSec) {
    const bombRemaining = Math.max(0, DEFAULT_C4_TIMER_SEC - (liveElapsedSec - plantedAtLiveSec));
    const secs = Math.floor(bombRemaining);
    return `C4 0:${String(secs).padStart(2, '0')}`;
  }
  const remaining = Math.max(0, DEFAULT_ROUND_TIME_LIMIT_SEC - liveElapsedSec);
  const mins = Math.floor(remaining / 60);
  const secs = Math.floor(remaining % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function classifyUtilityKind(rawKind: string): DemoUtilityKind | null {
  const k = rawKind.trim().toLowerCase();
  if (!k) return null;
  if (k.includes('smoke')) return 'smoke';
  if (k.includes('blind')) return 'blind';
  if (k.includes('flash')) return 'flash';
  if (k.includes('hegrenade') || k === 'he_throw' || k === 'he_detonate' || k === 'he') return 'he';
  if (k.includes('molotov') || k.includes('inferno') || k.includes('incgrenade') || k.includes('incendiary')) {
    return 'molotov';
  }
  if (k.includes('bomb')) return 'bomb';
  return null;
}

function buildFallbackUtilityItemsFromCombatEvents(
  round: DemoTimelineRound,
  plantedAtLiveSec: number | null,
): DemoUtilityTimelineItem[] {
  const items: DemoUtilityTimelineItem[] = [];
  for (const ev of round.events) {
    let utilityType: DemoUtilityKind | null = null;
    let detail = '';

    if (ev.kind === 'flashbang_detonate') {
      utilityType = 'flash';
      detail = ev.effectiveUtility ? 'Effective Flashbang Pop' : 'Flashbang Detonate';
    } else if (ev.kind === 'hegrenade_detonate') {
      utilityType = 'he';
      detail = ev.effectiveUtility ? 'Effective HE Grenade' : 'HE Grenade Detonate';
    } else if (ev.kind === 'bomb_planted') {
      utilityType = 'bomb';
      detail = `Bomb Planted${ev.site ? ` (${ev.site} Site)` : ''}`;
    } else if (ev.kind === 'bomb_begindefuse') {
      utilityType = 'bomb';
      detail = `Defuse Started${ev.hasKit ? ' (Kit)' : ''}`;
    } else if (ev.kind === 'bomb_defused') {
      utilityType = 'bomb';
      detail = 'Bomb Defused';
    } else if (ev.kind === 'bomb_exploded') {
      utilityType = 'bomb';
      detail = 'Bomb Exploded';
    } else if (ev.kind === 'player_hurt' || ev.kind === 'player_death') {
      const w = (ev.weapon || '').toLowerCase();
      if (w.includes('hegrenade')) {
        utilityType = 'he';
        detail =
          ev.kind === 'player_death'
            ? `HE Kill on ${ev.victimName || 'Enemy'}`
            : `HE ${ev.damage ?? 0} dmg to ${ev.victimName || 'Enemy'}`;
      } else if (w.includes('inferno') || w.includes('molotov') || w.includes('incgrenade')) {
        utilityType = 'molotov';
        detail =
          ev.kind === 'player_death'
            ? `Fire Kill on ${ev.victimName || 'Enemy'}`
            : `Fire ${ev.damage ?? 0} dmg to ${ev.victimName || 'Enemy'}`;
      }
    }

    if (!utilityType) continue;
    items.push({
      id: `ut-${round.roundNumber}-${ev.id}`,
      tick: ev.tick,
      liveElapsedSec: Number(ev.liveElapsedSec.toFixed(2)),
      displayClock: formatBroadcastRoundClock(ev.liveElapsedSec, plantedAtLiveSec),
      utilityType,
      rawKind: ev.kind,
      actorSteamId64: ev.actorSteamId64,
      actorName: ev.actorName || 'Unknown',
      actorSlot: ev.actorSlot,
      actorTeamSide: ev.actorTeamSide,
      victimName: ev.victimName ?? null,
      site: ev.site,
      effective: Boolean(ev.effectiveUtility || ev.kind === 'player_death' || (ev.damage ?? 0) >= 25),
      detail,
    });
  }
  return items.sort((a, b) => a.liveElapsedSec - b.liveElapsedSec || a.tick - b.tick);
}

export function detectUtilityExecuteWaves(
  items: ReadonlyArray<DemoUtilityTimelineItem>,
  roundNumber: number,
  plantedAtLiveSec: number | null,
): DemoUtilityExecuteWave[] {
  const tactical = items
    .filter((item) => item.utilityType !== 'bomb' && item.utilityType !== 'blind' && item.liveElapsedSec >= 0)
    .sort((a, b) => a.liveElapsedSec - b.liveElapsedSec);

  if (tactical.length < 2) return [];

  const waves: DemoUtilityExecuteWave[] = [];
  let current: DemoUtilityTimelineItem[] = [tactical[0]];

  const flushWave = () => {
    if (current.length < 2) return;
    const startSec = current[0].liveElapsedSec;
    const endSec = current[current.length - 1].liveElapsedSec;
    const ctCount = current.filter((i) => i.actorTeamSide === 'CT').length;
    const tCount = current.filter((i) => i.actorTeamSide === 'T').length;
    const teamSide: TeamSide | null = ctCount > tCount ? 'CT' : tCount > ctCount ? 'T' : null;
    const uniqueTypes = Array.from(new Set(current.map((i) => i.utilityType)));

    const countsByType = new Map<DemoUtilityKind, number>();
    for (const item of current) {
      countsByType.set(item.utilityType, (countsByType.get(item.utilityType) ?? 0) + 1);
    }
    const summaryParts: string[] = [];
    const smokes = countsByType.get('smoke') ?? 0;
    const flashes = countsByType.get('flash') ?? 0;
    const hes = countsByType.get('he') ?? 0;
    const mollys = countsByType.get('molotov') ?? 0;
    if (smokes > 0) summaryParts.push(`${smokes} Smoke${smokes > 1 ? 's' : ''}`);
    if (flashes > 0) summaryParts.push(`${flashes} Flash${flashes > 1 ? 'es' : ''}`);
    if (hes > 0) summaryParts.push(`${hes} HE`);
    if (mollys > 0) summaryParts.push(`${mollys} Molotov${mollys > 1 ? 's' : ''}`);

    const prefix = teamSide ? `${teamSide} Utility Wave` : 'Utility Execute';
    waves.push({
      id: `wave-r${roundNumber}-${waves.length + 1}`,
      startLiveSec: Number(startSec.toFixed(2)),
      endLiveSec: Number(endSec.toFixed(2)),
      displayClock: formatBroadcastRoundClock(startSec, plantedAtLiveSec),
      teamSide,
      utilityCount: current.length,
      types: uniqueTypes,
      label: `${prefix}: ${summaryParts.join(' + ')}`,
    });
  };

  for (let i = 1; i < tactical.length; i += 1) {
    const item = tactical[i];
    const prev = current[current.length - 1];
    const sameSideOrUnknown =
      !item.actorTeamSide || !prev.actorTeamSide || item.actorTeamSide === prev.actorTeamSide;
    if (item.liveElapsedSec - prev.liveElapsedSec <= EXECUTE_WAVE_GAP_SEC && sameSideOrUnknown) {
      current.push(item);
    } else {
      flushWave();
      current = [item];
    }
  }
  flushWave();
  return waves;
}

export function computeRoundFightHeat(params: {
  events: ReadonlyArray<DemoParsedCombatEvent>;
  utilityItems: ReadonlyArray<DemoUtilityTimelineItem>;
  players: ReadonlyArray<DemoPlayerSlotInfo>;
  liveDurationSec: number;
}): DemoRoundFightHeatSummary {
  const { events, utilityItems, players, liveDurationSec } = params;
  const plantedEv = events.find((ev) => ev.kind === 'bomb_planted') ?? null;
  const plantedAtLiveSec = plantedEv ? plantedEv.liveElapsedSec : null;

  const maxEventSec = events.reduce((max, ev) => Math.max(max, ev.liveElapsedSec), 0);
  const maxUtilSec = utilityItems.reduce((max, u) => Math.max(max, u.liveElapsedSec), 0);
  const effectiveDuration = Math.max(
    HEAT_BUCKET_SIZE_SEC * 4,
    Math.min(210, Math.ceil(Math.max(liveDurationSec || 0, maxEventSec, maxUtilSec) + 2)),
  );
  const bucketCount = Math.max(4, Math.ceil(effectiveDuration / HEAT_BUCKET_SIZE_SEC));

  const playerLookup = new Map<string, DemoPlayerSlotInfo>();
  for (const p of players) {
    playerLookup.set(p.steamId64, p);
  }

  interface MutableBucket {
    startLiveSec: number;
    endLiveSec: number;
    rawScore: number;
    kills: number;
    headshots: number;
    damage: number;
    utilityCount: number;
    hasBombObjective: boolean;
    actorScores: Map<
      string,
      {
        score: number;
        name: string;
        steamId64: string | null;
        slot: number | null;
        side: TeamSide | null;
      }
    >;
    highlights: string[];
  }

  const mutableBuckets: MutableBucket[] = Array.from({ length: bucketCount }, (_, idx) => ({
    startLiveSec: idx * HEAT_BUCKET_SIZE_SEC,
    endLiveSec: (idx + 1) * HEAT_BUCKET_SIZE_SEC,
    rawScore: 0,
    kills: 0,
    headshots: 0,
    damage: 0,
    utilityCount: 0,
    hasBombObjective: false,
    actorScores: new Map(),
    highlights: [],
  }));

  const addActorScore = (
    b: MutableBucket,
    steamId64: string | null | undefined,
    name: string | null | undefined,
    slot: number | null | undefined,
    side: TeamSide | null | undefined,
    pts: number,
  ) => {
    const cleanName = (name || '').trim();
    const key = steamId64 || cleanName.toLowerCase();
    if (!key) return;
    const dirPlayer = steamId64 ? playerLookup.get(steamId64) : undefined;
    const prev = b.actorScores.get(key) ?? {
      score: 0,
      name: dirPlayer?.name || cleanName || 'Player',
      steamId64: steamId64 ?? null,
      slot: slot ?? dirPlayer?.observerSlot ?? null,
      side: side ?? dirPlayer?.teamSide ?? null,
    };
    prev.score += pts;
    b.actorScores.set(key, prev);
  };

  let totalKills = 0;
  let totalDamage = 0;
  let headshotKills = 0;
  let specialKillsCount = 0;

  for (const ev of events) {
    if (ev.liveElapsedSec < 0) continue;
    const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor(ev.liveElapsedSec / HEAT_BUCKET_SIZE_SEC)));
    const b = mutableBuckets[idx];

    if (ev.kind === 'player_death') {
      totalKills += 1;
      b.kills += 1;
      let pts = 34;
      const tags: string[] = [];
      if (ev.headshot) {
        headshotKills += 1;
        b.headshots += 1;
        pts += 8;
        tags.push('HS');
      }
      if (ev.attackerBlind || ev.throughSmoke || ev.wallbang || ev.noScope || ev.attackerInAir) {
        specialKillsCount += 1;
        pts += 12;
        if (ev.attackerBlind) tags.push('Blind');
        if (ev.throughSmoke) tags.push('Smoke');
        if (ev.wallbang) tags.push('WB');
        if (ev.noScope) tags.push('No-Scope');
        if (ev.attackerInAir) tags.push('Air');
      }
      b.rawScore += pts;
      addActorScore(b, ev.actorSteamId64, ev.actorName, ev.actorSlot, ev.actorTeamSide, pts);
      const killerLabel = ev.actorName || 'Kill';
      const victimLabel = ev.victimName || 'Enemy';
      const modSuffix = tags.length > 0 ? ` [${tags.join('/')}]` : '';
      if (b.highlights.length < 4) {
        b.highlights.push(`${killerLabel} → ${victimLabel}${modSuffix}`);
      }
    } else if (ev.kind === 'player_hurt') {
      const dmg = Math.max(0, Math.round(ev.damage ?? 0));
      totalDamage += dmg;
      b.damage += dmg;
      const pts = Math.min(24, dmg * 0.28);
      b.rawScore += pts;
      addActorScore(b, ev.actorSteamId64, ev.actorName, ev.actorSlot, ev.actorTeamSide, pts);
    } else if (
      ev.kind === 'bomb_planted' ||
      ev.kind === 'bomb_begindefuse' ||
      ev.kind === 'bomb_defused' ||
      ev.kind === 'bomb_exploded'
    ) {
      b.hasBombObjective = true;
      const pts = ev.kind === 'bomb_planted' || ev.kind === 'bomb_begindefuse' ? 22 : 16;
      b.rawScore += pts;
      addActorScore(b, ev.actorSteamId64, ev.actorName, ev.actorSlot, ev.actorTeamSide, pts);
      if (b.highlights.length < 4) {
        b.highlights.push(
          ev.kind === 'bomb_planted'
            ? `Bomb Plant${ev.site ? ` (${ev.site})` : ''}`
            : ev.kind === 'bomb_begindefuse'
            ? 'Defuse Attempt'
            : ev.kind === 'bomb_defused'
            ? 'Bomb Defused'
            : 'Bomb Exploded',
        );
      }
    }
  }

  for (const u of utilityItems) {
    if (u.liveElapsedSec < 0) continue;
    const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor(u.liveElapsedSec / HEAT_BUCKET_SIZE_SEC)));
    const b = mutableBuckets[idx];
    if (u.utilityType !== 'bomb') {
      b.utilityCount += 1;
      const pts = u.effective ? 9 : 4.5;
      b.rawScore += pts;
      addActorScore(b, u.actorSteamId64, u.actorName, u.actorSlot, u.actorTeamSide, pts * 0.5);
    }
  }

  // Multi-kill bonus inside the same bucket for true broadcast hype spikes
  const buckets: DemoFightHeatBucket[] = mutableBuckets.map((b, idx) => {
    const multiKillBonus = b.kills >= 2 ? (b.kills - 1) * 18 : 0;
    const heatScore = Math.max(0, Math.min(100, Math.round(b.rawScore + multiKillBonus)));

    let lead: {
      score: number;
      name: string;
      steamId64: string | null;
      slot: number | null;
      side: TeamSide | null;
    } | null = null;
    for (const candidate of b.actorScores.values()) {
      if (!lead || candidate.score > lead.score) {
        lead = candidate;
      }
    }

    return {
      bucketIndex: idx,
      startLiveSec: b.startLiveSec,
      endLiveSec: b.endLiveSec,
      displayClock: formatBroadcastRoundClock(b.startLiveSec, plantedAtLiveSec),
      heatScore,
      kills: b.kills,
      headshots: b.headshots,
      damage: b.damage,
      utilityCount: b.utilityCount,
      hasBombObjective: b.hasBombObjective,
      leadPlayerName: lead?.name ?? null,
      leadPlayerSteamId64: lead?.steamId64 ?? null,
      leadPlayerSlot: lead?.slot ?? null,
      leadPlayerTeamSide: lead?.side ?? null,
      highlights: b.highlights,
    };
  });

  let peakBucket = buckets[0];
  let sumHeat = 0;
  let hotWindowsCount = 0;
  for (const b of buckets) {
    sumHeat += b.heatScore;
    if (b.heatScore >= 45) hotWindowsCount += 1;
    if (!peakBucket || b.heatScore > peakBucket.heatScore) {
      peakBucket = b;
    }
  }

  return {
    peakHeat: peakBucket?.heatScore ?? 0,
    averageHeat: buckets.length > 0 ? Math.round(sumHeat / buckets.length) : 0,
    peakClock: peakBucket?.displayClock ?? '1:55',
    peakLiveSec: peakBucket?.startLiveSec ?? 0,
    totalKills,
    totalDamage,
    headshotKills,
    specialKillsCount,
    hotWindowsCount,
    buckets,
  };
}

export function ensureRoundBroadcastAnalytics(round: DemoTimelineRound): {
  fightHeat: DemoRoundFightHeatSummary;
  utilityTimeline: DemoUtilityTimelineItem[];
  utilityWaves: DemoUtilityExecuteWave[];
} {
  const plantedEv = round.events.find((ev) => ev.kind === 'bomb_planted') ?? null;
  const plantedAtLiveSec = plantedEv ? plantedEv.liveElapsedSec : null;

  const utilityTimeline =
    Array.isArray(round.utilityTimeline) && round.utilityTimeline.length > 0
      ? round.utilityTimeline
      : buildFallbackUtilityItemsFromCombatEvents(round, plantedAtLiveSec);

  const utilityWaves =
    Array.isArray(round.utilityWaves) && round.utilityWaves.length > 0
      ? round.utilityWaves
      : detectUtilityExecuteWaves(utilityTimeline, round.roundNumber, plantedAtLiveSec);

  const fightHeat =
    round.fightHeat && Array.isArray(round.fightHeat.buckets) && round.fightHeat.buckets.length > 0
      ? round.fightHeat
      : computeRoundFightHeat({
          events: round.events,
          utilityItems: utilityTimeline,
          players: round.players,
          liveDurationSec: round.liveDurationSec,
        });

  return { fightHeat, utilityTimeline, utilityWaves };
}
