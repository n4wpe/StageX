import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { DemoFile as DemoFileClass } from 'demofile';
import type {
  DemoClutchSegment,
  DemoCombatEncounter,
  DemoParsedCombatEvent,
  DemoPlayerPositionSample,
  DemoPlayerSlotInfo,
  DemoTimelineCut,
  DemoTimelineRound,
  DirectorTimeline,
} from '../src/types/directorTimeline';
import type { TeamSide, WorldVec3 } from '../src/types/stagex';
import {
  getFreezetimePresetsForMap,
  pickCreativeFreezetimeCamPreset,
  type SpatialPlayerPoint,
} from '../src/utils/smartObserverEngine';
import { normalizeMapKey, playerHasSteamId } from '../src/utils/stagexLogic';
import {
  resolveDemoRoundWinner,
  sortDemoEventsChronologically,
} from './demoParser/roundReconstructor';

interface DemoFileHeader {
  magic: string;
  protocol: number;
  networkProtocol: number;
  serverName: string;
  clientName: string;
  mapName: string;
  gameDirectory: string;
  playbackTime: number;
  playbackTicks: number;
  playbackFrames: number;
  signonLength: number;
}

type DemofilePackageModule = {
  DemoFile: typeof DemoFileClass;
  parseHeader: (buffer: ArrayBuffer) => DemoFileHeader;
};

type DemoParser2Module = {
  parseHeader: (pathOrBuf: string | Buffer) => Record<string, unknown>;
  parsePlayerInfo: (pathOrBuf: string | Buffer) => Array<Record<string, unknown>>;
  listGameEvents?: (pathOrBuf: string | Buffer) => string[];
  parseEvents: (
    pathOrBuf: string | Buffer,
    eventNames?: string[],
    playerExtra?: string[],
    otherExtra?: string[],
  ) => Array<Record<string, unknown>>;
  parseTicks: (
    pathOrBuf: string | Buffer,
    wantedProps: string[],
    wantedTicks?: number[],
  ) => Array<Record<string, unknown>>;
};

const require = createRequire(import.meta.url);
let cachedDemofilePkg: DemofilePackageModule | null = null;
function getDemofilePkg(): DemofilePackageModule {
  if (!cachedDemofilePkg) {
    cachedDemofilePkg = require('demofile') as DemofilePackageModule;
  }
  return cachedDemofilePkg;
}

let cachedDemoParser2Pkg: DemoParser2Module | null = null;
function getDemoParser2Pkg(): DemoParser2Module {
  if (!cachedDemoParser2Pkg) {
    cachedDemoParser2Pkg = require('@laihoe/demoparser2') as DemoParser2Module;
  }
  return cachedDemoParser2Pkg;
}

const TEAM_TERRORIST = 2;
const TEAM_CT = 3;
const SOURCE1_HEADER_BYTES = 1072;
const DEFAULT_ROUND_TIME_LIMIT_SEC = 115;
const DEFAULT_C4_TIMER_SEC = 40;
const ENCOUNTER_GROUPING_GAP_SEC = 3.0;
const PRE_CUT_LEAD_SEC = 3.25;
const MIN_HOLD_SEC = 3.5;
const DEATH_CUT_DELAY_SEC = 0.5;
const IDLE_MAX_GAP_SEC = 12.0;
const IDLE_ROTATION_STEP_SEC = 10.0;

export interface ParsedUtilityDetonation {
  kind: 'flashbang_detonate' | 'hegrenade_detonate';
  tick: number;
  liveElapsedSec: number;
  throwerSteamId64: string | null;
  throwerName: string | null;
  throwerSlot: number | null;
  throwerTeamSide: TeamSide | null;
}

export interface ParsedDemoRoundInput {
  roundNumber: number;
  ctScoreBefore: number;
  tScoreBefore: number;
  ctScoreAfter: number;
  tScoreAfter: number;
  winnerSide: TeamSide | null;
  winReason?: string;
  startTick: number;
  freezeEndTick: number;
  endTick: number;
  officiallyEndedTick?: number;
  freezetimeDurationSec: number;
  liveDurationSec: number;
  players: DemoPlayerSlotInfo[];
  events: DemoParsedCombatEvent[];
  utilityDetonations?: ParsedUtilityDetonation[];
  positionSamples?: DemoPlayerPositionSample[];
}

export interface ParsedDemoDataInput {
  fileName: string;
  mapName: string;
  tickRate: number;
  totalTicks: number;
  rounds: ParsedDemoRoundInput[];
  rawEventsCount?: number;
  killsCount?: number;
  parserWarning?: string | null;
}

export interface ValidatedDemoHeader {
  magic: string;
  mapName: string;
  playbackTime: number;
  playbackTicks: number;
  playbackFrames: number;
}

function teamNumberToSide(teamNumber: number): TeamSide | null {
  if (teamNumber === TEAM_CT) return 'CT';
  if (teamNumber === TEAM_TERRORIST) return 'T';
  return null;
}

function distance3d(a?: WorldVec3 | null, b?: WorldVec3 | null): number {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function formatDemoClock(
  liveElapsedSec: number,
  plantedAtLiveSec: number | null = null,
): string {
  if (liveElapsedSec < 0) {
    const absSec = Math.max(0.1, Math.abs(liveElapsedSec));
    return `FREEZE -${absSec.toFixed(1)}s`;
  }
  if (plantedAtLiveSec !== null && liveElapsedSec >= plantedAtLiveSec) {
    const c4Remaining = Math.max(0, Math.round(DEFAULT_C4_TIMER_SEC - (liveElapsedSec - plantedAtLiveSec)));
    const mins = Math.floor(c4Remaining / 60);
    const secs = String(c4Remaining % 60).padStart(2, '0');
    return `C4 ${mins}:${secs}`;
  }
  const remaining = Math.max(0, Math.round(DEFAULT_ROUND_TIME_LIMIT_SEC - liveElapsedSec));
  const mins = Math.floor(remaining / 60);
  const secs = String(remaining % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export interface InspectedDemoHeader extends ValidatedDemoHeader {
  engine: 'SOURCE1' | 'SOURCE2';
}

/**
 * Inspects a .dem file header to route Source 1 CS:GO Legacy (HL2DEMO) and
 * Source 2 CS2 (PBDEMS2) demos to their respective native parsers.
 */
export function inspectDemoHeader(demoPath: string): InspectedDemoHeader {
  const fd = fs.openSync(demoPath, 'r');
  try {
    const probeBuf = Buffer.alloc(SOURCE1_HEADER_BYTES);
    const bytesRead = fs.readSync(fd, probeBuf, 0, SOURCE1_HEADER_BYTES, 0);
    if (bytesRead < 8) {
      throw new Error('Demo file is truncated or too small to contain a valid .dem header.');
    }
    const rawMagic = probeBuf.toString('ascii', 0, 8).replace(/\0.*$/, '').trim();
    if (rawMagic === 'PBDEMS2') {
      return {
        engine: 'SOURCE2',
        magic: 'PBDEMS2',
        mapName: 'de_mirage',
        playbackTime: 0,
        playbackTicks: 0,
        playbackFrames: 0,
      };
    }
    if (rawMagic !== 'HL2DEMO') {
      throw new Error(
        `Invalid .dem header magic "${rawMagic || 'UNKNOWN'}" (expected HL2DEMO or PBDEMS2).`,
      );
    }
    if (bytesRead < SOURCE1_HEADER_BYTES) {
      throw new Error('Demo file is truncated or too small to contain a valid Source 1 header.');
    }
    const header = getDemofilePkg().parseHeader(
      probeBuf.buffer.slice(probeBuf.byteOffset, probeBuf.byteOffset + probeBuf.byteLength),
    );
    return {
      engine: 'SOURCE1',
      magic: 'HL2DEMO',
      mapName: header.mapName || 'de_mirage',
      playbackTime: Number.isFinite(header.playbackTime) ? header.playbackTime : 0,
      playbackTicks: Number.isFinite(header.playbackTicks) ? header.playbackTicks : 0,
      playbackFrames: Number.isFinite(header.playbackFrames) ? header.playbackFrames : 0,
    };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Validates the first 1072 bytes of a .dem file synchronously before streaming
 * to verify it is a Source 1 CS:GO Legacy HL2DEMO file.
 */
export function validateSource1DemoHeader(demoPath: string): ValidatedDemoHeader {
  const fd = fs.openSync(demoPath, 'r');
  try {
    const buf = Buffer.alloc(SOURCE1_HEADER_BYTES);
    const bytesRead = fs.readSync(fd, buf, 0, SOURCE1_HEADER_BYTES, 0);
    if (bytesRead < SOURCE1_HEADER_BYTES) {
      throw new Error('Demo file is truncated or too small to contain a valid Source 1 header.');
    }
    const header = getDemofilePkg().parseHeader(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    );
    const magic = (header.magic || '').trim();
    if (magic === 'PBDEMS2') {
      throw new Error(
        'This file is a CS2 (Source 2) .dem file (PBDEMS2). StageX Pre-Analyser uses demofile for CS:GO Legacy (Source 1 HL2DEMO) demos.',
      );
    }
    if (magic !== 'HL2DEMO') {
      throw new Error(`Invalid .dem header magic "${magic || 'UNKNOWN'}" (expected HL2DEMO).`);
    }
    return {
      magic,
      mapName: header.mapName || 'de_mirage',
      playbackTime: Number.isFinite(header.playbackTime) ? header.playbackTime : 0,
      playbackTicks: Number.isFinite(header.playbackTicks) ? header.playbackTicks : 0,
      playbackFrames: Number.isFinite(header.playbackFrames) ? header.playbackFrames : 0,
    };
  } finally {
    fs.closeSync(fd);
  }
}

function safePlayerSteamId64(p: DemoFileClass['players'][number]): string {
  try {
    return String(p.steam64Id || p.userId || p.index);
  } catch {
    return String(p.index);
  }
}

function safePlayerName(p: DemoFileClass['players'][number], fallback: string): string {
  try {
    return p.name || fallback;
  } catch {
    return fallback;
  }
}

function safePlayerUserId(p: DemoFileClass['players'][number]): number {
  try {
    return typeof p.userId === 'number' ? p.userId : p.index;
  } catch {
    return p.index;
  }
}

function safePlayerIsHltv(p: DemoFileClass['players'][number]): boolean {
  try {
    return Boolean(p.isHltv);
  } catch {
    return false;
  }
}

function safePlayerWeapons(p: DemoFileClass['players'][number]): Array<{ itemName?: string | null }> {
  try {
    return Array.isArray(p.weapons) ? p.weapons : [];
  } catch {
    return [];
  }
}

function safePlayerHasC4(p: DemoFileClass['players'][number]): boolean {
  try {
    return Boolean(p.hasC4);
  } catch {
    return false;
  }
}

function buildRoundSlotRoster(demo: DemoFileClass): {
  players: DemoPlayerSlotInfo[];
  bySteamId: Map<string, DemoPlayerSlotInfo>;
  byUserId: Map<number, DemoPlayerSlotInfo>;
} {
  const active = demo.players.filter(
    (p) => !safePlayerIsHltv(p) && (p.teamNumber === TEAM_CT || p.teamNumber === TEAM_TERRORIST),
  );
  const cts = active
    .filter((p) => p.teamNumber === TEAM_CT)
    .sort((a, b) => a.index - b.index);
  const ts = active
    .filter((p) => p.teamNumber === TEAM_TERRORIST)
    .sort((a, b) => a.index - b.index);

  const players: DemoPlayerSlotInfo[] = [];
  const bySteamId = new Map<string, DemoPlayerSlotInfo>();
  const byUserId = new Map<number, DemoPlayerSlotInfo>();

  const pushPlayer = (
    p: (typeof active)[number],
    teamSide: TeamSide,
    slotNumber: number,
  ) => {
    const steamId64 = safePlayerSteamId64(p);
    const userId = safePlayerUserId(p);
    const weapons = safePlayerWeapons(p);
    const hasAwp = weapons.some((w) => (w?.itemName || '').toLowerCase().includes('awp'));
    const info: DemoPlayerSlotInfo = {
      steamId64,
      name: safePlayerName(p, `Player ${slotNumber}`),
      userId,
      entityIndex: p.index,
      teamSide,
      observerSlot: slotNumber,
      hasAwp,
      hasBomb: safePlayerHasC4(p),
    };
    players.push(info);
    bySteamId.set(steamId64, info);
    byUserId.set(userId, info);
  };

  cts.forEach((p, idx) => pushPlayer(p, 'CT', (idx % 5) + 1));
  ts.forEach((p, idx) => pushPlayer(p, 'T', (idx % 5) + 6));

  players.sort((a, b) => a.observerSlot - b.observerSlot);
  return { players, bySteamId, byUserId };
}

function isPlayerCurrentlySavingOutOfAction(
  clutcherSteamId64: string,
  segmentStartSec: number,
  segmentEndSec: number,
  events: ReadonlyArray<DemoParsedCombatEvent>,
): boolean {
  const clutchEventsForActor = events.filter(
    (ev) =>
      ev.liveElapsedSec >= segmentStartSec - 2.0 &&
      ev.liveElapsedSec <= segmentEndSec &&
      (ev.actorSteamId64 === clutcherSteamId64 || ev.victimSteamId64 === clutcherSteamId64),
  );
  const bombPlanted = events.find((ev) => ev.kind === 'bomb_planted');
  if (
    bombPlanted &&
    segmentStartSec >= bombPlanted.liveElapsedSec &&
    clutchEventsForActor.length === 0 &&
    segmentEndSec - segmentStartSec >= 6.0
  ) {
    // No damage/kills/defuse involving the lone survivor for the remainder post-plant -> likely saving
    return true;
  }
  return false;
}

function detectClutchSegments(
  players: ReadonlyArray<DemoPlayerSlotInfo>,
  events: ReadonlyArray<DemoParsedCombatEvent>,
  liveDurationSec: number,
  tickRate: number,
  freezeEndTick: number,
): DemoClutchSegment[] {
  const ctRoster = players.filter((p) => p.teamSide === 'CT');
  const tRoster = players.filter((p) => p.teamSide === 'T');
  if (ctRoster.length === 0 || tRoster.length === 0) return [];

  const aliveCt = new Set(ctRoster.map((p) => p.steamId64));
  const aliveT = new Set(tRoster.map((p) => p.steamId64));
  const segments: DemoClutchSegment[] = [];

  const deaths = events
    .filter((ev) => ev.kind === 'player_death' && ev.victimSteamId64 && ev.liveElapsedSec >= 0)
    .sort((a, b) => a.liveElapsedSec - b.liveElapsedSec);

  const checkClutch = (atSec: number) => {
    const checkSide = (aliveSide: Set<string>, enemySide: Set<string>, side: TeamSide) => {
      if (aliveSide.size !== 1 || enemySide.size < 1) return;
      const clutcherId = Array.from(aliveSide)[0];
      const existing = segments.find(
        (s) => s.clutcherSteamId64 === clutcherId && s.endLiveSec >= atSec - 0.1,
      );
      if (existing) {
        existing.opponentsCount = Math.min(existing.opponentsCount, enemySide.size);
        return;
      }
      const info = players.find((p) => p.steamId64 === clutcherId);
      if (!info) return;
      const deathAfter = deaths.find(
        (d) => d.victimSteamId64 === clutcherId && d.liveElapsedSec >= atSec,
      );
      const endLiveSec = deathAfter ? deathAfter.liveElapsedSec : liveDurationSec;
      segments.push({
        startLiveSec: atSec,
        endLiveSec,
        startTick: Math.round(freezeEndTick + atSec * tickRate),
        clutcherSteamId64: info.steamId64,
        clutcherName: info.name,
        clutcherSlot: info.observerSlot,
        clutcherTeamSide: side,
        opponentsCount: enemySide.size,
        isSavingOutOfAction: isPlayerCurrentlySavingOutOfAction(
          clutcherId,
          atSec,
          endLiveSec,
          events,
        ),
      });
    };

    checkSide(aliveCt, aliveT, 'CT');
    checkSide(aliveT, aliveCt, 'T');
  };

  for (const death of deaths) {
    if (!death.victimSteamId64) continue;
    aliveCt.delete(death.victimSteamId64);
    aliveT.delete(death.victimSteamId64);
    checkClutch(death.liveElapsedSec);
  }

  return segments;
}

function buildCombatEncounters(
  events: ReadonlyArray<DemoParsedCombatEvent>,
  players: ReadonlyArray<DemoPlayerSlotInfo>,
): DemoCombatEncounter[] {
  const combatEvents = events
    .filter(
      (ev) =>
        (ev.kind === 'player_hurt' || ev.kind === 'player_death') &&
        ev.liveElapsedSec >= 0 &&
        ev.actorSteamId64,
    )
    .sort((a, b) => a.tick - b.tick);

  if (combatEvents.length === 0) return [];

  const groups: DemoParsedCombatEvent[][] = [];
  let currentGroup: DemoParsedCombatEvent[] = [combatEvents[0]];

  for (let i = 1; i < combatEvents.length; i++) {
    const ev = combatEvents[i];
    const lastEv = currentGroup[currentGroup.length - 1];
    if (ev.liveElapsedSec - lastEv.liveElapsedSec <= ENCOUNTER_GROUPING_GAP_SEC) {
      currentGroup.push(ev);
    } else {
      groups.push(currentGroup);
      currentGroup = [ev];
    }
  }
  groups.push(currentGroup);

  const playerTotalRoundKills = new Map<string, number>();
  for (const ev of combatEvents) {
    if (ev.kind === 'player_death' && ev.actorSteamId64) {
      playerTotalRoundKills.set(
        ev.actorSteamId64,
        (playerTotalRoundKills.get(ev.actorSteamId64) ?? 0) + 1,
      );
    }
  }

  const firstDeathTick =
    combatEvents.find((ev) => ev.kind === 'player_death')?.tick ?? Number.MAX_SAFE_INTEGER;

  return groups.map((group, idx) => {
    const startEv = group[0];
    const endEv = group[group.length - 1];
    const statsByPlayer = new Map<
      string,
      {
        kills: number;
        damage: number;
        firstActionSec: number;
        headshots: number;
        wallbang: boolean;
        throughSmoke: boolean;
        flashAssist: boolean;
        teamSide: TeamSide | null;
      }
    >();

    const involvedSet = new Set<string>();
    let totalDamage = 0;
    let killCount = 0;

    for (const ev of group) {
      if (ev.actorSteamId64) involvedSet.add(ev.actorSteamId64);
      if (ev.victimSteamId64) involvedSet.add(ev.victimSteamId64);
      if (!ev.actorSteamId64) continue;

      const cur = statsByPlayer.get(ev.actorSteamId64) ?? {
        kills: 0,
        damage: 0,
        firstActionSec: ev.liveElapsedSec,
        headshots: 0,
        wallbang: false,
        throughSmoke: false,
        flashAssist: false,
        teamSide: ev.actorTeamSide,
      };
      if (ev.kind === 'player_death') {
        cur.kills += 1;
        killCount += 1;
        if (ev.headshot) cur.headshots += 1;
        if (ev.wallbang) cur.wallbang = true;
        if (ev.throughSmoke) cur.throughSmoke = true;
        if (ev.flashAssist) cur.flashAssist = true;
      } else if (ev.kind === 'player_hurt') {
        const dmg = ev.damage ?? 0;
        cur.damage += dmg;
        totalDamage += dmg;
      }
      statsByPlayer.set(ev.actorSteamId64, cur);
    }

    // Score each actor to select attacker/killer POV (or multi-kill defender anchor)
    const rankedActors = Array.from(statsByPlayer.entries()).sort(([idA, a], [idB, b]) => {
      const roundKillsA = playerTotalRoundKills.get(idA) ?? 0;
      const roundKillsB = playerTotalRoundKills.get(idB) ?? 0;
      const anchorScoreA =
        a.kills * 40 +
        a.damage * 0.25 +
        (roundKillsA >= 2 && a.teamSide === 'CT' ? 28 : 0) +
        (a.kills >= 2 ? 35 : 0);
      const anchorScoreB =
        b.kills * 40 +
        b.damage * 0.25 +
        (roundKillsB >= 2 && b.teamSide === 'CT' ? 28 : 0) +
        (b.kills >= 2 ? 35 : 0);
      if (anchorScoreB !== anchorScoreA) return anchorScoreB - anchorScoreA;
      return a.firstActionSec - b.firstActionSec;
    });

    const leadId = rankedActors[0]?.[0] ?? startEv.actorSteamId64 ?? '';
    const leadStats = rankedActors[0]?.[1];
    const leadInfo = players.find((p) => playerHasSteamId(p, leadId));
    const hasRoundFirstKill = group.some(
      (ev) => ev.kind === 'player_death' && ev.tick === firstDeathTick,
    );

    let reason = 'Skirmish';
    if (leadStats && leadStats.kills >= 3) {
      reason = `${leadStats.kills}K Multi-Kill Hold`;
    } else if (leadStats && leadStats.kills === 2) {
      reason = '2K Double Frag';
    } else if (hasRoundFirstKill) {
      reason = 'Entry Kill';
    } else if (leadStats?.throughSmoke) {
      reason = 'Through-Smoke Kill';
    } else if (leadStats?.wallbang) {
      reason = 'Wallbang Frag';
    } else if (leadStats?.flashAssist) {
      reason = 'Flash-Assisted Duel';
    } else if (killCount > 0) {
      reason = leadStats && leadStats.headshots > 0 ? 'Headshot Frag' : 'Duel Frag';
    } else {
      reason = 'Damage Exchange';
    }

    return {
      id: `enc-${idx + 1}`,
      startLiveSec: Number(startEv.liveElapsedSec.toFixed(2)),
      endLiveSec: Number(endEv.liveElapsedSec.toFixed(2)),
      startTick: startEv.tick,
      endTick: endEv.tick,
      leadPlayerSteamId64: leadInfo?.steamId64 ?? leadId,
      leadPlayerName: leadInfo?.name ?? startEv.actorName ?? 'Player',
      leadPlayerSlot: leadInfo?.observerSlot ?? startEv.actorSlot ?? 1,
      leadPlayerTeamSide: leadInfo?.teamSide ?? startEv.actorTeamSide ?? null,
      reason,
      killCount,
      totalDamage,
      involvedSteamIds: Array.from(involvedSet),
    };
  });
}

function pickBestIdleRotationPlayer(
  atSec: number,
  currentPovSteamId64: string | null,
  deadBySec: Map<string, number>,
  players: ReadonlyArray<DemoPlayerSlotInfo>,
  events: ReadonlyArray<DemoParsedCombatEvent>,
  positionSamples: ReadonlyArray<DemoPlayerPositionSample>,
): { player: DemoPlayerSlotInfo; reason: string } | null {
  const alivePlayers = players.filter((p) => {
    const deathSec = deadBySec.get(p.steamId64);
    return (deathSec === undefined || deathSec > atSec) && p.steamId64 !== currentPovSteamId64;
  });
  if (alivePlayers.length === 0) return null;

  // Find closest position sample around atSec
  let sample: DemoPlayerPositionSample | null = null;
  if (positionSamples.length > 0) {
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const s of positionSamples) {
      const diff = Math.abs(s.liveElapsedSec - atSec);
      if (diff < bestDiff) {
        bestDiff = diff;
        sample = s;
      }
    }
  }

  // Upcoming effective utility or combat within next 14s gives gentle tie-break signal
  const upcomingUtil = events.find(
    (ev) =>
      (ev.kind === 'flashbang_detonate' || ev.kind === 'hegrenade_detonate') &&
      ev.effectiveUtility &&
      ev.liveElapsedSec >= atSec - 1 &&
      ev.liveElapsedSec <= atSec + 6 &&
      ev.actorSteamId64 &&
      ev.actorSteamId64 !== currentPovSteamId64,
  );
  if (upcomingUtil?.actorSteamId64) {
    const match = alivePlayers.find((p) => p.steamId64 === upcomingUtil.actorSteamId64);
    if (match) {
      return {
        player: match,
        reason:
          upcomingUtil.kind === 'flashbang_detonate'
            ? 'Utility Flash Lineup'
            : 'HE Damage Execute',
      };
    }
  }

  let best: { player: DemoPlayerSlotInfo; score: number; reason: string } | null = null;
  for (const player of alivePlayers) {
    let score = 0;
    let reason = 'Map Control Watch';

    if (player.hasAwp) {
      score += 22;
      reason = 'AWP Angle Watch';
    }
    if (player.hasBomb) {
      score += 12;
      if (reason === 'Map Control Watch') reason = 'Bomb Carrier Watch';
    }

    if (sample) {
      const me = sample.positionsBySteamId[player.steamId64];
      if (me?.hasAwp) {
        score += 24;
        reason = 'AWP Angle Watch';
      }
      if (me?.hasUtility) {
        score += 6;
      }
      if (me?.pos) {
        let nearestEnemyDist = Number.POSITIVE_INFINITY;
        for (const [, other] of Object.entries(sample.positionsBySteamId)) {
          if (!other.isAlive || other.teamSide === player.teamSide) continue;
          const dist = distance3d(me.pos, other.pos);
          if (dist < nearestEnemyDist) nearestEnemyDist = dist;
        }
        if (Number.isFinite(nearestEnemyDist)) {
          const proximityPts = Math.max(0, 32 - nearestEnemyDist / 65);
          score += proximityPts;
          if (nearestEnemyDist < 1200 && !me.hasAwp) {
            reason = `Close Proximity (${Math.round(nearestEnemyDist)}u)`;
          }
        }
      }
    }

    if (!best || score > best.score) {
      best = { player, score, reason };
    }
  }

  return best ? { player: best.player, reason: best.reason } : null;
}

/**
 * Pure timeline generator converting parsed CS:GO rounds & events into a conflict-free
 * broadcast camera timeline stored in `data/director_timeline.json`.
 */
export function buildDirectorTimelineFromParsedRounds(
  input: ParsedDemoDataInput,
): DirectorTimeline {
  const tickRate = Math.max(1, Math.round(input.tickRate || 128));
  const mapKey = normalizeMapKey(input.mapName || 'de_mirage');
  const freezetimePresets = getFreezetimePresetsForMap(mapKey);

  const allPlayersMap = new Map<string, DemoPlayerSlotInfo>();
  const rounds: DemoTimelineRound[] = [];
  let recentFreezetimePresetIds: string[] = [];
  let totalCuts = 0;

  for (const rawRound of input.rounds) {
    for (const p of rawRound.players) {
      if (!allPlayersMap.has(p.steamId64)) {
        allPlayersMap.set(p.steamId64, p);
      }
    }

    const roundPlayers = rawRound.players;
    const roundEvents = [...rawRound.events];

    // Tag effective utility grenades (followed by player_hurt / player_death within 2.0s)
    if (rawRound.utilityDetonations && rawRound.utilityDetonations.length > 0) {
      for (const util of rawRound.utilityDetonations) {
        const causedFollowupDamage = roundEvents.some(
          (ev) =>
            (ev.kind === 'player_hurt' || ev.kind === 'player_death') &&
            ev.liveElapsedSec >= util.liveElapsedSec &&
            ev.liveElapsedSec <= util.liveElapsedSec + 2.0 &&
            (util.kind === 'hegrenade_detonate'
              ? ev.actorSteamId64 === util.throwerSteamId64 ||
                (ev.weapon || '').toLowerCase().includes('hegrenade')
              : ev.actorTeamSide === util.throwerTeamSide),
        );
        if (causedFollowupDamage) {
          roundEvents.push({
            id: `util-${rawRound.roundNumber}-${util.tick}`,
            kind: util.kind,
            tick: util.tick,
            liveElapsedSec: Number(util.liveElapsedSec.toFixed(2)),
            actorSteamId64: util.throwerSteamId64,
            actorName: util.throwerName,
            actorSlot: util.throwerSlot,
            actorTeamSide: util.throwerTeamSide,
            effectiveUtility: true,
          });
        }
      }
    }

    roundEvents.sort((a, b) => a.tick - b.tick);

    const plantedEvent = roundEvents.find((ev) => ev.kind === 'bomb_planted') ?? null;
    const plantedAtLiveSec = plantedEvent ? plantedEvent.liveElapsedSec : null;

    const deadBySec = new Map<string, number>();
    const deathEvents = roundEvents.filter((ev) => ev.kind === 'player_death');
    for (const d of deathEvents) {
      if (d.victimSteamId64 && !deadBySec.has(d.victimSteamId64)) {
        deadBySec.set(d.victimSteamId64, d.liveElapsedSec);
      }
    }

    const encounters = buildCombatEncounters(roundEvents, roundPlayers);
    const clutchSegments = detectClutchSegments(
      roundPlayers,
      roundEvents,
      rawRound.liveDurationSec,
      tickRate,
      rawRound.freezeEndTick,
    );

    const cuts: DemoTimelineCut[] = [];
    let cutSeq = 0;

    const makeTick = (liveSec: number): number =>
      Math.max(rawRound.startTick, Math.round(rawRound.freezeEndTick + liveSec * tickRate));

    // 1. Creative Freezetime Cinematic Camera cycling (start of round + mid-freezetime cut when >= 10s)
    const freezetimeDur = Math.max(3, rawRound.freezetimeDurationSec || 15);
    const earlySample = rawRound.positionSamples?.[0] ?? null;
    const earlySpatialPlayers: SpatialPlayerPoint[] = earlySample
      ? Object.entries(earlySample.positionsBySteamId)
          .filter(([, entry]) => entry.isAlive)
          .map(([steamId64, entry]) => ({
            steamId64,
            teamSide: entry.teamSide,
            position: entry.pos,
            isAwp: entry.hasAwp,
          }))
      : [];
    const usedFreezeIds = new Set<string>();
    const shot1 = pickCreativeFreezetimeCamPreset({
      presets: freezetimePresets,
      players: earlySpatialPlayers,
      roundNumber: rawRound.roundNumber,
      stepIndex: 0,
      usedIdsInRound: usedFreezeIds,
      recentIds: recentFreezetimePresetIds,
    });
    const freezeCamTriggerSec = Number((-Math.max(3.5, freezetimeDur - 0.5)).toFixed(2));
    if (shot1) {
      usedFreezeIds.add(shot1.preset.id);
      recentFreezetimePresetIds = [
        ...recentFreezetimePresetIds.filter((id) => id !== shot1.preset.id),
        shot1.preset.id,
      ].slice(-8);
      cutSeq += 1;
      cuts.push({
        id: `r${rawRound.roundNumber}-cut-${cutSeq}`,
        kind: 'FREEZETIME_CAM',
        triggerAtLiveSec: freezeCamTriggerSec,
        triggerTick: makeTick(freezeCamTriggerSec),
        displayClock: formatDemoClock(freezeCamTriggerSec, plantedAtLiveSec),
        targetSlot: 0,
        targetSteamId64: null,
        targetName: shot1.preset.label,
        targetTeamSide: null,
        command: `spec_mode 6; spec_goto ${shot1.preset.specGotoArgs}`,
        reason: `Freezetime Cam · ${shot1.reason}`,
      });

      const shot2TriggerSec = Number((-Math.max(4.8, freezetimeDur * 0.52)).toFixed(2));
      if (freezetimeDur >= 10 && shot2TriggerSec - freezeCamTriggerSec >= 3.8 && freezetimePresets.length > 1) {
        const shot2 = pickCreativeFreezetimeCamPreset({
          presets: freezetimePresets,
          players: earlySpatialPlayers,
          roundNumber: rawRound.roundNumber,
          stepIndex: 1,
          usedIdsInRound: usedFreezeIds,
          recentIds: recentFreezetimePresetIds,
        });
        if (shot2) {
          usedFreezeIds.add(shot2.preset.id);
          recentFreezetimePresetIds = [
            ...recentFreezetimePresetIds.filter((id) => id !== shot2.preset.id),
            shot2.preset.id,
          ].slice(-8);
          cutSeq += 1;
          cuts.push({
            id: `r${rawRound.roundNumber}-cut-${cutSeq}`,
            kind: 'FREEZETIME_CAM',
            triggerAtLiveSec: shot2TriggerSec,
            triggerTick: makeTick(shot2TriggerSec),
            displayClock: formatDemoClock(shot2TriggerSec, plantedAtLiveSec),
            targetSlot: 0,
            targetSteamId64: null,
            targetName: shot2.preset.label,
            targetTeamSide: null,
            command: `spec_mode 6; spec_goto ${shot2.preset.specGotoArgs}`,
            reason: `Freezetime Cycle · ${shot2.reason}`,
          });
        }
      }
    }

    // 2. Opening Duelist / AWPer cut 2.0s before round_freeze_end
    const firstEarlyEncounter =
      encounters.find((enc) => enc.startLiveSec <= 32) ?? encounters[0] ?? null;
    let openingTarget: DemoPlayerSlotInfo | null = null;
    let openingReason = 'Opening Duelist';

    if (firstEarlyEncounter) {
      openingTarget =
        roundPlayers.find((p) => p.steamId64 === firstEarlyEncounter.leadPlayerSteamId64) ??
        null;
      openingReason = openingTarget?.hasAwp
        ? `Opening AWP · ${firstEarlyEncounter.reason}`
        : `Opening Duelist · ${firstEarlyEncounter.reason}`;
    }
    if (!openingTarget) {
      const awper = roundPlayers.find((p) => p.hasAwp);
      if (awper) {
        openingTarget = awper;
        openingReason = 'Opening AWPer Angle';
      }
    }
    if (!openingTarget) {
      const carrier = roundPlayers.find((p) => p.hasBomb);
      if (carrier) {
        openingTarget = carrier;
        openingReason = 'Bomb Carrier Opener';
      }
    }
    if (!openingTarget && roundPlayers.length > 0) {
      openingTarget = roundPlayers[0];
      openingReason = 'Round Start Lead';
    }

    let currentPovSteamId64: string | null = openingTarget?.steamId64 ?? null;
    let lastLiveCutSec = -2.0;

    if (openingTarget) {
      cutSeq += 1;
      cuts.push({
        id: `r${rawRound.roundNumber}-cut-${cutSeq}`,
        kind: 'OPENING_DUELIST',
        triggerAtLiveSec: -2.0,
        triggerTick: makeTick(-2.0),
        displayClock: formatDemoClock(-2.0, plantedAtLiveSec),
        targetSlot: openingTarget.observerSlot,
        targetSteamId64: openingTarget.steamId64,
        targetName: openingTarget.name,
        targetTeamSide: openingTarget.teamSide,
        command: `spec_player ${openingTarget.observerSlot}`,
        reason: openingReason,
        encounterId: firstEarlyEncounter?.id,
      });
    }

    // 3. Collect candidate live cuts: Combat Encounters + Bomb Plant/Defuse + Clutch Starts
    interface CandidateCut {
      triggerSec: number;
      kind: DemoTimelineCut['kind'];
      target: DemoPlayerSlotInfo;
      reason: string;
      encounterId?: string;
      priority: number;
    }

    const candidateCuts: CandidateCut[] = [];

    for (const enc of encounters) {
      const target = roundPlayers.find((p) => p.steamId64 === enc.leadPlayerSteamId64);
      if (!target) continue;
      // Schedule 3.0 to 3.5 seconds BEFORE first damage/kill
      const triggerSec = Math.max(0.2, Number((enc.startLiveSec - PRE_CUT_LEAD_SEC).toFixed(2)));
      candidateCuts.push({
        triggerSec,
        kind: 'COMBAT_ENCOUNTER',
        target,
        reason: enc.reason,
        encounterId: enc.id,
        priority: enc.killCount >= 2 ? 3 : 2,
      });
    }

    for (const ev of roundEvents) {
      if (ev.kind === 'bomb_planted' && ev.actorSteamId64) {
        const planter = roundPlayers.find((p) => p.steamId64 === ev.actorSteamId64);
        if (planter) {
          candidateCuts.push({
            triggerSec: Math.max(0.2, Number((ev.liveElapsedSec - 1.5).toFixed(2))),
            kind: 'OBJECTIVE_PLANT',
            target: planter,
            reason: ev.site ? `Bomb Plant (${ev.site})` : 'Bomb Plant',
            priority: 4,
          });
        }
      } else if (ev.kind === 'bomb_begindefuse' && ev.actorSteamId64) {
        const defuser = roundPlayers.find((p) => p.steamId64 === ev.actorSteamId64);
        if (defuser) {
          candidateCuts.push({
            triggerSec: Math.max(0.2, Number(ev.liveElapsedSec.toFixed(2))),
            kind: 'OBJECTIVE_DEFUSE',
            target: defuser,
            reason: ev.hasKit ? 'Bomb Defuse (Kit)' : 'Bomb Defuse (No Kit)',
            priority: 5,
          });
        }
      }
    }

    for (const seg of clutchSegments) {
      if (seg.isSavingOutOfAction) continue;
      const clutcher = roundPlayers.find((p) => p.steamId64 === seg.clutcherSteamId64);
      if (clutcher) {
        candidateCuts.push({
          triggerSec: Math.max(0.2, Number((seg.startLiveSec + 0.4).toFixed(2))),
          kind: 'CLUTCH_LOCK',
          target: clutcher,
          reason: `1v${seg.opponentsCount} Clutch Lock`,
          priority: 5,
        });
      }
    }

    candidateCuts.sort((a, b) => {
      if (a.triggerSec !== b.triggerSec) return a.triggerSec - b.triggerSec;
      return b.priority - a.priority;
    });

    const isInActiveClutchLock = (sec: number): DemoClutchSegment | null =>
      clutchSegments.find(
        (s) => !s.isSavingOutOfAction && sec >= s.startLiveSec + 0.3 && sec <= s.endLiveSec,
      ) ?? null;

    // Step chronologically through candidate cuts + death overrides
    let candidateIdx = 0;

    const pushCut = (
      triggerSec: number,
      kind: DemoTimelineCut['kind'],
      target: DemoPlayerSlotInfo,
      reason: string,
      encounterId?: string,
    ) => {
      const cleanSec = Number(triggerSec.toFixed(2));
      cutSeq += 1;
      cuts.push({
        id: `r${rawRound.roundNumber}-cut-${cutSeq}`,
        kind,
        triggerAtLiveSec: cleanSec,
        triggerTick: makeTick(cleanSec),
        displayClock: formatDemoClock(cleanSec, plantedAtLiveSec),
        targetSlot: target.observerSlot,
        targetSteamId64: target.steamId64,
        targetName: target.name,
        targetTeamSide: target.teamSide,
        command: `spec_player ${target.observerSlot}`,
        reason,
        ...(encounterId ? { encounterId } : {}),
      });
      currentPovSteamId64 = target.steamId64;
      lastLiveCutSec = cleanSec;
    };

    const resolveFollowupAfterDeath = (deathSec: number, killerId?: string | null): {
      target: DemoPlayerSlotInfo;
      reason: string;
    } | null => {
      // Check active clutch first
      const activeClutch = isInActiveClutchLock(deathSec + DEATH_CUT_DELAY_SEC);
      if (activeClutch && activeClutch.clutcherSteamId64 !== currentPovSteamId64) {
        const cPlayer = roundPlayers.find((p) => p.steamId64 === activeClutch.clutcherSteamId64);
        if (cPlayer) {
          return {
            target: cPlayer,
            reason: `1v${activeClutch.opponentsCount} Clutch`,
          };
        }
      }

      // Check upcoming encounter within 5s
      const nextEnc = encounters.find(
        (e) =>
          e.startLiveSec >= deathSec - 0.5 &&
          e.startLiveSec <= deathSec + 5.5 &&
          e.leadPlayerSteamId64 !== currentPovSteamId64,
      );
      if (nextEnc) {
        const encTarget = roundPlayers.find((p) => p.steamId64 === nextEnc.leadPlayerSteamId64);
        const encDeath = encTarget ? deadBySec.get(encTarget.steamId64) : undefined;
        if (encTarget && (encDeath === undefined || encDeath > deathSec + DEATH_CUT_DELAY_SEC)) {
          return {
            target: encTarget,
            reason: `Trade Duel · ${nextEnc.reason}`,
          };
        }
      }

      // Otherwise cut to killer if alive
      if (killerId && killerId !== currentPovSteamId64) {
        const killer = roundPlayers.find((p) => p.steamId64 === killerId);
        const killerDeath = killer ? deadBySec.get(killer.steamId64) : undefined;
        if (killer && (killerDeath === undefined || killerDeath > deathSec + DEATH_CUT_DELAY_SEC)) {
          return {
            target: killer,
            reason: 'Killer Follow-up',
          };
        }
      }

      // Fallback to best alive player via proximity/AWP
      const bestAlive = pickBestIdleRotationPlayer(
        deathSec + DEATH_CUT_DELAY_SEC,
        currentPovSteamId64,
        deadBySec,
        roundPlayers,
        roundEvents,
        rawRound.positionSamples ?? [],
      );
      return bestAlive
        ? { target: bestAlive.player, reason: `POV Died -> ${bestAlive.reason}` }
        : null;
    };

    const advanceDeathsBefore = (limitSec: number) => {
      while (currentPovSteamId64) {
        const deathSec = deadBySec.get(currentPovSteamId64);
        if (deathSec === undefined || deathSec >= limitSec) break;
        // Cut within 1.0s of watched POV's death (bypassing 3.5s hold rule!)
        const cutSec = Math.max(0.1, Number((deathSec + DEATH_CUT_DELAY_SEC).toFixed(2)));
        const deathEv = deathEvents.find((d) => d.victimSteamId64 === currentPovSteamId64);
        const followup = resolveFollowupAfterDeath(deathSec, deathEv?.actorSteamId64);
        if (!followup) {
          currentPovSteamId64 = null;
          break;
        }
        pushCut(cutSec, 'DEATH_FOLLOWUP', followup.target, followup.reason);
      }
    };

    while (candidateIdx < candidateCuts.length) {
      const cand = candidateCuts[candidateIdx];
      candidateIdx += 1;

      advanceDeathsBefore(cand.triggerSec);

      // Skip if target already dead before cut time
      const targetDeath = deadBySec.get(cand.target.steamId64);
      if (targetDeath !== undefined && targetDeath <= cand.triggerSec + 0.25) {
        continue;
      }

      // Skip if already watching this player
      if (cand.target.steamId64 === currentPovSteamId64) {
        continue;
      }

      // Lock onto solo clutcher unless objective defuse interrupt or emergency
      const activeClutch = isInActiveClutchLock(cand.triggerSec);
      if (
        activeClutch &&
        cand.target.steamId64 !== activeClutch.clutcherSteamId64 &&
        cand.kind !== 'OBJECTIVE_DEFUSE'
      ) {
        continue;
      }

      // Enforce 3.5s Anti-Whip Minimum Hold Time
      if (cand.triggerSec - lastLiveCutSec < MIN_HOLD_SEC) {
        continue;
      }

      pushCut(cand.triggerSec, cand.kind, cand.target, cand.reason, cand.encounterId);
    }

    // Handle any remaining POV deaths until round end
    advanceDeathsBefore(rawRound.liveDurationSec);

    // 4. Idle Prevention (> 12 seconds with zero combat/cuts -> insert smooth rotations)
    const liveCutsOnly = cuts
      .filter((c) => c.triggerAtLiveSec >= 0)
      .sort((a, b) => a.triggerAtLiveSec - b.triggerAtLiveSec);
    const roundLiveEndForRotation = Math.max(0, rawRound.liveDurationSec - 2.0);
    const idleInsertions: DemoTimelineCut[] = [];

    const checkGapAndFill = (
      gapStartSec: number,
      gapEndSec: number,
      startingPovId: string | null,
    ) => {
      let cursorSec = gapStartSec;
      let cursorPovId = startingPovId;
      while (gapEndSec - cursorSec > IDLE_MAX_GAP_SEC) {
        const targetSec = Number((cursorSec + IDLE_ROTATION_STEP_SEC).toFixed(2));
        // Maintain 3.5s anti-whip margin before next scheduled cut
        if (gapEndSec - targetSec < MIN_HOLD_SEC && gapEndSec < roundLiveEndForRotation) {
          break;
        }
        if (isInActiveClutchLock(targetSec)) {
          cursorSec = targetSec;
          continue;
        }
        const picked = pickBestIdleRotationPlayer(
          targetSec,
          cursorPovId,
          deadBySec,
          roundPlayers,
          roundEvents,
          rawRound.positionSamples ?? [],
        );
        if (!picked) {
          cursorSec = targetSec;
          continue;
        }
        cutSeq += 1;
        idleInsertions.push({
          id: `r${rawRound.roundNumber}-cut-${cutSeq}`,
          kind: 'IDLE_ROTATION',
          triggerAtLiveSec: targetSec,
          triggerTick: makeTick(targetSec),
          displayClock: formatDemoClock(targetSec, plantedAtLiveSec),
          targetSlot: picked.player.observerSlot,
          targetSteamId64: picked.player.steamId64,
          targetName: picked.player.name,
          targetTeamSide: picked.player.teamSide,
          command: `spec_player ${picked.player.observerSlot}`,
          reason: picked.reason,
        });
        cursorPovId = picked.player.steamId64;
        cursorSec = targetSec;
      }
    };

    if (liveCutsOnly.length === 0) {
      checkGapAndFill(0, roundLiveEndForRotation, openingTarget?.steamId64 ?? null);
    } else {
      checkGapAndFill(0, liveCutsOnly[0].triggerAtLiveSec, openingTarget?.steamId64 ?? null);
      for (let i = 0; i < liveCutsOnly.length - 1; i++) {
        checkGapAndFill(
          liveCutsOnly[i].triggerAtLiveSec,
          liveCutsOnly[i + 1].triggerAtLiveSec,
          liveCutsOnly[i].targetSteamId64,
        );
      }
      const lastCut = liveCutsOnly[liveCutsOnly.length - 1];
      checkGapAndFill(lastCut.triggerAtLiveSec, roundLiveEndForRotation, lastCut.targetSteamId64);
    }

    cuts.push(...idleInsertions);
    cuts.sort((a, b) => a.triggerAtLiveSec - b.triggerAtLiveSec);
    totalCuts += cuts.length;

    rounds.push({
      roundNumber: rawRound.roundNumber,
      ctScoreBefore: rawRound.ctScoreBefore,
      tScoreBefore: rawRound.tScoreBefore,
      ctScoreAfter: rawRound.ctScoreAfter,
      tScoreAfter: rawRound.tScoreAfter,
      winnerSide: rawRound.winnerSide,
      winReason: rawRound.winReason,
      startTick: rawRound.startTick,
      freezeEndTick: rawRound.freezeEndTick,
      endTick: rawRound.endTick,
      ...(rawRound.officiallyEndedTick !== undefined
        ? { officiallyEndedTick: rawRound.officiallyEndedTick }
        : {}),
      freezetimeDurationSec: Number(rawRound.freezetimeDurationSec.toFixed(2)),
      liveDurationSec: Number(rawRound.liveDurationSec.toFixed(2)),
      players: roundPlayers,
      events: roundEvents,
      encounters,
      cuts,
      manualOverride: null,
    });
  }

  const computedKillsCount = rounds.reduce(
    (sum, r) => sum + r.events.filter((ev) => ev.kind === 'player_death').length,
    0,
  );
  const computedEventsCount = rounds.reduce((sum, r) => sum + r.events.length, 0);
  const killsCount =
    typeof input.killsCount === 'number'
      ? Math.max(input.killsCount, computedKillsCount)
      : computedKillsCount;
  const rawEventsCount =
    typeof input.rawEventsCount === 'number'
      ? Math.max(input.rawEventsCount, computedEventsCount)
      : computedEventsCount;

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    fileName: input.fileName,
    mapName: mapKey,
    tickRate,
    totalTicks: input.totalTicks,
    totalRounds: rounds.length,
    totalCuts,
    rawEventsCount,
    killsCount,
    parserWarning: input.parserWarning ?? null,
    players: Array.from(allPlayersMap.values()).sort((a, b) => a.observerSlot - b.observerSlot),
    rounds,
  };
}

const FALLBACK_KILL_GAP_THRESHOLD_SEC = 25;

/**
 * Fallback safety rule: when `player_death` or `player_hurt` combat events were recorded
 * in a CS:GO `.dem` file (`kills.length > 0` or hurt events exist) but round boundary events
 * yielded `0 rounds`, cluster combat events into rounds whenever the gap between consecutive
 * kills exceeds 25 seconds.
 */
export function groupCombatEventsIntoFallbackRounds(options: {
  combatEvents: ReadonlyArray<DemoParsedCombatEvent>;
  utilityDetonations?: ReadonlyArray<ParsedUtilityDetonation>;
  knownPlayers?: ReadonlyArray<DemoPlayerSlotInfo>;
  tickRate: number;
  maxTick?: number;
}): ParsedDemoRoundInput[] {
  const tickRate = Math.max(1, Math.round(options.tickRate || 64));
  const sortedEvents = [...options.combatEvents].sort((a, b) => a.tick - b.tick);
  const sortedUtils = [...(options.utilityDetonations ?? [])].sort((a, b) => a.tick - b.tick);
  if (sortedEvents.length === 0) return [];

  const kills = sortedEvents.filter((ev) => ev.kind === 'player_death');
  const hurts = sortedEvents.filter((ev) => ev.kind === 'player_hurt');
  const anchors = kills.length > 0 ? kills : hurts;
  if (anchors.length === 0) return [];

  const gapTicks = FALLBACK_KILL_GAP_THRESHOLD_SEC * tickRate;
  const clusters: DemoParsedCombatEvent[][] = [[anchors[0]]];

  for (let i = 1; i < anchors.length; i++) {
    const prevAnchor = anchors[i - 1];
    const currAnchor = anchors[i];
    if (currAnchor.tick - prevAnchor.tick > gapTicks) {
      clusters.push([currAnchor]);
    } else {
      clusters[clusters.length - 1].push(currAnchor);
    }
  }

  const baseKnown = new Map<string, DemoPlayerSlotInfo>();
  for (const p of options.knownPlayers ?? []) {
    baseKnown.set(p.steamId64, p);
  }

  const rounds: ParsedDemoRoundInput[] = [];
  let ctScore = 0;
  let tScore = 0;
  let prevRoundEndTick = 0;

  for (let idx = 0; idx < clusters.length; idx++) {
    const cluster = clusters[idx];
    const clusterFirstTick = cluster[0].tick;
    const clusterLastTick = cluster[cluster.length - 1].tick;

    const prevClusterLastTick =
      idx > 0 ? clusters[idx - 1][clusters[idx - 1].length - 1].tick : 0;
    const nextClusterFirstTick =
      idx < clusters.length - 1 ? clusters[idx + 1][0].tick : Number.MAX_SAFE_INTEGER;

    const windowStartTick =
      idx === 0 ? 0 : Math.floor((prevClusterLastTick + clusterFirstTick) / 2);
    const windowEndTick =
      idx === clusters.length - 1
        ? Number.MAX_SAFE_INTEGER
        : Math.floor((clusterLastTick + nextClusterFirstTick) / 2);

    const windowEvents = sortedEvents.filter(
      (ev) => ev.tick >= windowStartTick && ev.tick < windowEndTick,
    );
    const windowUtils = sortedUtils.filter(
      (u) => u.tick >= windowStartTick && u.tick < windowEndTick,
    );

    const earliestTick = windowEvents[0]?.tick ?? clusterFirstTick;
    const latestTick = Math.max(
      clusterLastTick,
      windowEvents[windowEvents.length - 1]?.tick ?? clusterLastTick,
    );

    const freezeEndTick = Math.max(
      prevRoundEndTick,
      Math.min(earliestTick, earliestTick - Math.round(8 * tickRate)),
    );
    const startTick = Math.max(
      prevRoundEndTick,
      freezeEndTick - Math.round(15 * tickRate),
    );
    const endTick = Math.max(
      freezeEndTick + Math.round(2 * tickRate),
      Math.min(options.maxTick ?? Number.MAX_SAFE_INTEGER, latestTick + Math.round(3 * tickRate)),
    );
    prevRoundEndTick = endTick;

    // Collect round players from knownPlayers + combat actors/victims
    const roundPlayersMap = new Map<string, DemoPlayerSlotInfo>();
    for (const [id, info] of baseKnown.entries()) {
      roundPlayersMap.set(id, { ...info });
    }
    const ensureParticipant = (
      steamId64: string | null | undefined,
      name: string | null | undefined,
      slot: number | null | undefined,
      teamSide: TeamSide | null | undefined,
    ) => {
      if (!steamId64 || roundPlayersMap.has(steamId64)) return;
      const side: TeamSide = teamSide === 'CT' || teamSide === 'T' ? teamSide : 'CT';
      const usedSlots = new Set(
        Array.from(roundPlayersMap.values())
          .filter((p) => p.teamSide === side)
          .map((p) => p.observerSlot),
      );
      const slotMin = side === 'CT' ? 1 : 6;
      const slotMax = side === 'CT' ? 5 : 10;
      let chosenSlot =
        typeof slot === 'number' && slot >= slotMin && slot <= slotMax && !usedSlots.has(slot)
          ? slot
          : slotMin;
      if (usedSlots.has(chosenSlot)) {
        for (let s = slotMin; s <= slotMax; s++) {
          if (!usedSlots.has(s)) {
            chosenSlot = s;
            break;
          }
        }
      }
      roundPlayersMap.set(steamId64, {
        steamId64,
        name: name || `Player ${chosenSlot}`,
        userId: chosenSlot,
        entityIndex: chosenSlot,
        teamSide: side,
        observerSlot: chosenSlot,
      });
    };

    for (const ev of windowEvents) {
      ensureParticipant(ev.actorSteamId64, ev.actorName, ev.actorSlot, ev.actorTeamSide);
      ensureParticipant(ev.victimSteamId64, ev.victimName, ev.victimSlot, ev.victimTeamSide);
    }

    const normalizedEvents = windowEvents.map((ev) => ({
      ...ev,
      liveElapsedSec: Number(((ev.tick - freezeEndTick) / tickRate).toFixed(2)),
    }));
    const normalizedUtils = windowUtils.map((u) => ({
      ...u,
      liveElapsedSec: Number(((u.tick - freezeEndTick) / tickRate).toFixed(2)),
    }));

    const defused = normalizedEvents.find((ev) => ev.kind === 'bomb_defused');
    const exploded = normalizedEvents.find((ev) => ev.kind === 'bomb_exploded');

    let winnerSide: TeamSide | null = defused ? 'CT' : exploded ? 'T' : null;
    if (!winnerSide) {
      const ctDead = new Set<string>();
      const tDead = new Set<string>();
      for (const ev of normalizedEvents) {
        if (ev.kind === 'player_death' && ev.victimSteamId64) {
          if (ev.victimTeamSide === 'CT') ctDead.add(ev.victimSteamId64);
          else if (ev.victimTeamSide === 'T') tDead.add(ev.victimSteamId64);
        }
      }
      if (tDead.size >= 4 && ctDead.size < tDead.size) winnerSide = 'CT';
      else if (ctDead.size >= 4 && tDead.size < ctDead.size) winnerSide = 'T';
      else if (ctDead.size === 0 && tDead.size >= 2) winnerSide = 'CT';
      else if (tDead.size === 0 && ctDead.size >= 2) winnerSide = 'T';
      else {
        const lastKill = [...normalizedEvents]
          .reverse()
          .find((ev) => ev.kind === 'player_death' && ev.actorTeamSide);
        winnerSide = lastKill?.actorTeamSide ?? null;
      }
    }

    const ctBefore = ctScore;
    const tBefore = tScore;
    if (winnerSide === 'CT') ctScore += 1;
    else if (winnerSide === 'T') tScore += 1;

    rounds.push({
      roundNumber: idx + 1,
      ctScoreBefore: ctBefore,
      tScoreBefore: tBefore,
      ctScoreAfter: ctScore,
      tScoreAfter: tScore,
      winnerSide,
      winReason: 'Reconstructed from action-gap segment',
      startTick,
      freezeEndTick,
      endTick,
      freezetimeDurationSec: Math.max(0, (freezeEndTick - startTick) / tickRate),
      liveDurationSec: Math.max(1, (endTick - freezeEndTick) / tickRate),
      players: Array.from(roundPlayersMap.values()).sort(
        (a, b) => a.observerSlot - b.observerSlot,
      ),
      events: normalizedEvents,
      utilityDetonations: normalizedUtils,
    });
  }

  return rounds;
}

function reconstructRoundsFromEngineBoundaries(options: {
  boundaryTicks: ReadonlyArray<{ tick: number; freezeEndTick?: number }>;
  combatEvents: ReadonlyArray<DemoParsedCombatEvent>;
  utilityDetonations?: ReadonlyArray<ParsedUtilityDetonation>;
  knownPlayers?: ReadonlyArray<DemoPlayerSlotInfo>;
  teamScoreSnapshots?: ReadonlyArray<{ tick: number; ctScore: number; tScore: number }>;
  tickRate: number;
  maxTick: number;
}): ParsedDemoRoundInput[] {
  const tickRate = Math.max(1, Math.round(options.tickRate || 64));
  const sortedEvents = [...options.combatEvents].sort((a, b) => a.tick - b.tick);
  const sortedUtils = [...(options.utilityDetonations ?? [])].sort((a, b) => a.tick - b.tick);
  const sortedBounds = [...options.boundaryTicks].sort((a, b) => a.tick - b.tick);
  const sortedScores = [...(options.teamScoreSnapshots ?? [])].sort((a, b) => a.tick - b.tick);

  if (sortedBounds.length < 2 || sortedEvents.length === 0) return [];

  const baseKnown = new Map<string, DemoPlayerSlotInfo>();
  for (const p of options.knownPlayers ?? []) {
    baseKnown.set(p.steamId64, p);
  }

  const getScoreAt = (tick: number): { ctScore: number; tScore: number } | null => {
    let found: { ctScore: number; tScore: number } | null = null;
    for (const s of sortedScores) {
      if (s.tick <= tick) found = { ctScore: s.ctScore, tScore: s.tScore };
      else break;
    }
    return found;
  };

  const rounds: ParsedDemoRoundInput[] = [];
  let ctScore = 0;
  let tScore = 0;

  for (let i = 0; i < sortedBounds.length; i++) {
    const startTick = Math.max(0, sortedBounds[i].tick);
    const nextStart =
      i + 1 < sortedBounds.length ? sortedBounds[i + 1].tick : options.maxTick + 1;
    const windowEvents = sortedEvents.filter((e) => e.tick >= startTick && e.tick < nextStart);
    const windowUtils = sortedUtils.filter((u) => u.tick >= startTick && u.tick < nextStart);

    const beforeLookupTick = Math.max(
      startTick + Math.round(2 * tickRate),
      sortedBounds[i].freezeEndTick ?? startTick,
    );
    const beforeScore =
      getScoreAt(beforeLookupTick) ??
      (sortedScores.length > 0 && rounds.length === 0 ? { ctScore: 0, tScore: 0 } : null);
    const lastScoreTick = sortedScores.length > 0 ? sortedScores[sortedScores.length - 1].tick : 0;
    const afterBoundTick =
      i + 1 < sortedBounds.length
        ? Math.max(startTick, nextStart - 1)
        : Math.max(Math.min(options.maxTick, nextStart), lastScoreTick);
    let afterScore = getScoreAt(afterBoundTick);
    if (
      i + 1 < sortedBounds.length &&
      beforeScore &&
      afterScore &&
      afterScore.ctScore === beforeScore.ctScore &&
      afterScore.tScore === beforeScore.tScore
    ) {
      const graceScore = getScoreAt(nextStart + Math.round(1.5 * tickRate));
      if (
        graceScore &&
        graceScore.ctScore >= beforeScore.ctScore &&
        graceScore.tScore >= beforeScore.tScore
      ) {
        afterScore = graceScore;
      }
    }
    const hadScoreIncrement = Boolean(
      beforeScore &&
        afterScore &&
        afterScore.ctScore + afterScore.tScore > beforeScore.ctScore + beforeScore.tScore,
    );

    if (windowEvents.length === 0 && windowUtils.length === 0 && !hadScoreIncrement) continue;

    const firstAction = windowEvents[0]?.tick ?? windowUtils[0]?.tick ?? startTick;
    const lastAction =
      windowEvents[windowEvents.length - 1]?.tick ??
      windowUtils[windowUtils.length - 1]?.tick ??
      startTick;
    const saveFloor =
      hadScoreIncrement && i + 1 < sortedBounds.length
        ? Math.min(nextStart - Math.round(5 * tickRate), startTick + Math.round(145 * tickRate))
        : lastAction + Math.round(3 * tickRate);
    const candidateEnd = Math.max(lastAction + Math.round(3 * tickRate), saveFloor);
    const endTick = Math.max(
      startTick + tickRate,
      Math.min(nextStart - 1, Math.min(options.maxTick, candidateEnd)),
    );
    const freezeEndTick = sortedBounds[i].freezeEndTick
      ? Math.max(startTick, Math.min(endTick, sortedBounds[i].freezeEndTick!))
      : Math.max(startTick, Math.min(firstAction, startTick + Math.round(15 * tickRate)));

    const roundPlayersMap = new Map<string, DemoPlayerSlotInfo>();
    for (const [id, info] of baseKnown.entries()) {
      roundPlayersMap.set(id, { ...info });
    }
    const normalizedEvents = windowEvents.map((ev) => ({
      ...ev,
      liveElapsedSec: Number(((ev.tick - freezeEndTick) / tickRate).toFixed(2)),
    }));
    const normalizedUtils = windowUtils.map((u) => ({
      ...u,
      liveElapsedSec: Number(((u.tick - freezeEndTick) / tickRate).toFixed(2)),
    }));

    // Handle halftime side swap in snapshots
    if (
      beforeScore &&
      rounds.length > 0 &&
      beforeScore.ctScore === tScore &&
      beforeScore.tScore === ctScore &&
      ctScore !== tScore
    ) {
      const prevCt = ctScore;
      ctScore = tScore;
      tScore = prevCt;
    }

    let winnerSide: TeamSide | null = null;
    let winReason = 'Reconstructed from engine reset';

    if (beforeScore && afterScore) {
      const scoreDroppedDueToSwap =
        (afterScore.ctScore < beforeScore.ctScore || afterScore.tScore < beforeScore.tScore) &&
        beforeScore.ctScore !== beforeScore.tScore;

      if (!scoreDroppedDueToSwap) {
        const ctDelta = afterScore.ctScore - beforeScore.ctScore;
        const tDelta = afterScore.tScore - beforeScore.tScore;
        if (ctDelta > 0 && tDelta === 0) {
          winnerSide = 'CT';
          winReason = 'CT Score Increment';
        } else if (tDelta > 0 && ctDelta === 0) {
          winnerSide = 'T';
          winReason = 'T Score Increment';
        }
      } else if (
        afterScore.ctScore + afterScore.tScore === beforeScore.ctScore + beforeScore.tScore + 1 &&
        afterScore.ctScore === beforeScore.tScore + 1 &&
        afterScore.tScore === beforeScore.ctScore
      ) {
        const prevCt = ctScore;
        ctScore = tScore;
        tScore = prevCt;
        winnerSide = 'CT';
        winReason = 'CT Score Increment';
      } else if (
        afterScore.ctScore + afterScore.tScore === beforeScore.ctScore + beforeScore.tScore + 1 &&
        afterScore.tScore === beforeScore.ctScore + 1 &&
        afterScore.ctScore === beforeScore.tScore
      ) {
        const prevCt = ctScore;
        ctScore = tScore;
        tScore = prevCt;
        winnerSide = 'T';
        winReason = 'T Score Increment';
      }
    }

    if (!winnerSide) {
      if (normalizedEvents.some((ev) => ev.kind === 'bomb_defused')) {
        winnerSide = 'CT';
        winReason = 'Bomb Defused';
      } else if (normalizedEvents.some((ev) => ev.kind === 'bomb_exploded')) {
        winnerSide = 'T';
        winReason = 'Target Bombed';
      }
    }

    if (!winnerSide) {
      const ctDead = new Set<string>();
      const tDead = new Set<string>();
      for (const ev of normalizedEvents) {
        if (ev.kind === 'player_death' && ev.victimSteamId64) {
          if (ev.victimTeamSide === 'CT') ctDead.add(ev.victimSteamId64);
          else if (ev.victimTeamSide === 'T') tDead.add(ev.victimSteamId64);
        }
      }
      if (tDead.size >= 4 && ctDead.size < tDead.size) winnerSide = 'CT';
      else if (ctDead.size >= 4 && tDead.size < ctDead.size) winnerSide = 'T';
      else if (ctDead.size === 0 && tDead.size >= 2) winnerSide = 'CT';
      else if (tDead.size === 0 && ctDead.size >= 2) winnerSide = 'T';
    }

    const ctBefore = ctScore;
    const tBefore = tScore;
    if (winnerSide === 'CT') ctScore += 1;
    else if (winnerSide === 'T') tScore += 1;

    rounds.push({
      roundNumber: rounds.length + 1,
      ctScoreBefore: ctBefore,
      tScoreBefore: tBefore,
      ctScoreAfter: ctScore,
      tScoreAfter: tScore,
      winnerSide,
      winReason,
      startTick,
      freezeEndTick,
      endTick,
      freezetimeDurationSec: Math.max(0, (freezeEndTick - startTick) / tickRate),
      liveDurationSec: Math.max(0.5, (endTick - freezeEndTick) / tickRate),
      players: Array.from(roundPlayersMap.values()).sort(
        (a, b) => a.observerSlot - b.observerSlot,
      ),
      events: normalizedEvents,
      utilityDetonations: normalizedUtils,
    });
  }

  return rounds;
}

const CS2_DIRECTOR_EVENTS = [
  'round_announce_warmup',
  'round_announce_match_start',
  'round_start',
  'round_freeze_end',
  'round_end',
  'round_officially_ended',
  'player_spawn',
  'player_hurt',
  'player_death',
  'bomb_planted',
  'bomb_begindefuse',
  'bomb_defused',
  'bomb_exploded',
  'flashbang_detonate',
  'hegrenade_detonate',
];

function parseCs2TeamSide(raw: unknown): TeamSide | null {
  if (raw === TEAM_CT || raw === 'CT' || raw === '3') return 'CT';
  if (raw === TEAM_TERRORIST || raw === 'T' || raw === 'TERRORIST' || raw === '2') return 'T';
  if (typeof raw === 'string') {
    const upper = raw.trim().toUpperCase();
    if (upper === 'CT' || upper === 'COUNTERTERRORIST') return 'CT';
    if (upper === 'T' || upper === 'TERRORIST') return 'T';
  }
  return null;
}

function normalizeCs2SteamId(raw: unknown): string | null {
  if (typeof raw === 'string' && raw.trim() && raw.trim() !== '0') return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return String(Math.trunc(raw));
  return null;
}

function normalizeCs2Weapon(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^weapon_/i, '').toLowerCase();
}

export interface Cs2ParsedEventsResult {
  rounds: ParsedDemoRoundInput[];
  rawEventsCount: number;
  killsCount: number;
  totalTicks: number;
  parserWarning: string | null;
}

/**
 * Pure, testable Source 2 (CS2 `@laihoe/demoparser2`) round & combat event reconstructor.
 * Filters warmup, tracks CT/T scores & observer slots, and falls back to >25s combat clusters if needed.
 */
export function buildParsedRoundsFromCs2Events(options: {
  events: ReadonlyArray<Record<string, unknown>>;
  playerInfo?: ReadonlyArray<Record<string, unknown>>;
  tickRate?: number;
  totalTicksHint?: number;
  tickSamples?: ReadonlyArray<Record<string, unknown>>;
  teamScoreSnapshots?: ReadonlyArray<{ tick: number; ctScore: number; tScore: number }>;
  freezePeriodTransitions?: ReadonlyArray<{ tick: number; isFreeze: boolean }>;
}): Cs2ParsedEventsResult {
  const tickRate =
    typeof options.tickRate === 'number' && Number.isFinite(options.tickRate) && options.tickRate > 0
      ? Math.round(options.tickRate)
      : 64;

  const sortedEvents = sortDemoEventsChronologically(
    options.events,
    (e) => Math.max(0, Math.round(Number(e.tick) || 0)),
    (e) => (typeof e.event_name === 'string' ? e.event_name : ''),
  );

  const globalPlayers = new Map<string, DemoPlayerSlotInfo>();
  let nextEntityIdx = 1;

  const upsertPlayer = (
    steamIdRaw: unknown,
    nameRaw: unknown,
    teamRaw: unknown,
  ): DemoPlayerSlotInfo | null => {
    const steamId64 = normalizeCs2SteamId(steamIdRaw);
    if (!steamId64) return null;
    const existing = globalPlayers.get(steamId64);
    const parsedSide = parseCs2TeamSide(teamRaw);
    const cleanName =
      typeof nameRaw === 'string' && nameRaw.trim().length > 0 ? nameRaw.trim() : null;

    if (existing) {
      if (cleanName) existing.name = cleanName;
      if (parsedSide && parsedSide !== existing.teamSide) {
        // Halftime side swap: reassign slot in new side range
        existing.teamSide = parsedSide;
      }
      return existing;
    }

    const side: TeamSide = parsedSide ?? 'CT';
    const usedSlots = new Set(
      Array.from(globalPlayers.values())
        .filter((p) => p.teamSide === side)
        .map((p) => p.observerSlot),
    );
    const minSlot = side === 'CT' ? 1 : 6;
    const maxSlot = side === 'CT' ? 5 : 10;
    let slot = minSlot;
    for (let s = minSlot; s <= maxSlot; s += 1) {
      if (!usedSlots.has(s)) {
        slot = s;
        break;
      }
    }
    const entityIndex = nextEntityIdx++;
    const info: DemoPlayerSlotInfo = {
      steamId64,
      name: cleanName || `Player ${slot}`,
      userId: entityIndex,
      entityIndex,
      teamSide: side,
      observerSlot: slot,
      hasAwp: false,
      hasBomb: false,
    };
    globalPlayers.set(steamId64, info);
    return info;
  };

  for (const pi of options.playerInfo ?? []) {
    upsertPlayer(pi.steamid, pi.name, pi.team_number ?? pi.team_num);
  }

  interface Cs2RoundAcc {
    roundNumber: number;
    ctScoreBefore: number;
    tScoreBefore: number;
    ctScoreAfter: number;
    tScoreAfter: number;
    winnerSide: TeamSide | null;
    winReason?: string;
    startTick: number;
    freezeEndTick: number | null;
    endTick: number | null;
    officiallyEndedTick: number | null;
    playersBySteamId: Map<string, DemoPlayerSlotInfo>;
    events: DemoParsedCombatEvent[];
    utilityDetonations: ParsedUtilityDetonation[];
    hasEnded: boolean;
  }

  let completedRounds: ParsedDemoRoundInput[] = [];
  const roundState: { current: Cs2RoundAcc | null } = { current: null };
  let ctScore = 0;
  let tScore = 0;
  let eventSeq = 0;
  let killsCount = 0;
  let maxTick = Math.max(0, Math.round(options.totalTicksHint ?? 0));
  let parserWarning: string | null = null;
  let lastOfficialEndTick = -1;

  const globalCombatEvents: DemoParsedCombatEvent[] = [];
  const globalUtilityDetonations: ParsedUtilityDetonation[] = [];

  const snapshotRoster = (): Map<string, DemoPlayerSlotInfo> => {
    const ctPlayers: DemoPlayerSlotInfo[] = [];
    const tPlayers: DemoPlayerSlotInfo[] = [];
    for (const p of globalPlayers.values()) {
      if (p.teamSide === 'CT') ctPlayers.push({ ...p });
      else tPlayers.push({ ...p });
    }
    ctPlayers.sort((a, b) => a.entityIndex - b.entityIndex);
    tPlayers.sort((a, b) => a.entityIndex - b.entityIndex);
    const map = new Map<string, DemoPlayerSlotInfo>();
    ctPlayers.forEach((p, i) => {
      p.observerSlot = Math.min(5, i + 1);
      map.set(p.steamId64, p);
    });
    tPlayers.forEach((p, i) => {
      p.observerSlot = Math.min(10, 6 + i);
      map.set(p.steamId64, p);
    });
    return map;
  };

  const finalizeRound = (fallbackTick: number, isEof = false) => {
    const active = roundState.current;
    if (!active) return;
    roundState.current = null;

    const hasFreezeEnd = active.freezeEndTick !== null;
    const lastEventTick = Math.max(
      active.events[active.events.length - 1]?.tick ?? 0,
      active.utilityDetonations[active.utilityDetonations.length - 1]?.tick ?? 0,
    );
    const endTick = active.hasEnded
      ? Math.max(active.startTick, active.endTick ?? fallbackTick)
      : lastEventTick > active.startTick
        ? Math.max(active.startTick, lastEventTick)
        : Math.max(active.startTick, fallbackTick);
    const freezeEndTick = hasFreezeEnd
      ? Math.min(endTick, Math.max(active.startTick, active.freezeEndTick!))
      : Math.min(endTick, active.startTick + Math.round(15 * tickRate));
    const freezetimeDurationSec = Math.max(0, (freezeEndTick - active.startTick) / tickRate);
    const liveDurationSec = Math.max(0, (endTick - freezeEndTick) / tickRate);

    const normalizedEvents = active.events.map((ev) => ({
      ...ev,
      liveElapsedSec: Number(((ev.tick - freezeEndTick) / tickRate).toFixed(2)),
    }));
    const normalizedUtils = active.utilityDetonations.map((u) => ({
      ...u,
      liveElapsedSec: Number(((u.tick - freezeEndTick) / tickRate).toFixed(2)),
    }));

    const hasActions = normalizedEvents.length > 0 || normalizedUtils.length > 0;
    const shouldPersist = isEof
      ? active.hasEnded || hasActions
      : active.hasEnded || hasActions || (hasFreezeEnd && liveDurationSec > 0.5);

    if (shouldPersist) {
      completedRounds.push({
        roundNumber: completedRounds.length + 1,
        ctScoreBefore: active.ctScoreBefore,
        tScoreBefore: active.tScoreBefore,
        ctScoreAfter: active.ctScoreAfter,
        tScoreAfter: active.tScoreAfter,
        winnerSide: active.winnerSide,
        winReason: active.winReason,
        startTick: active.startTick,
        freezeEndTick,
        endTick,
        ...(active.officiallyEndedTick !== null
          ? { officiallyEndedTick: active.officiallyEndedTick }
          : {}),
        freezetimeDurationSec,
        liveDurationSec,
        players: Array.from(active.playersBySteamId.values()).sort(
          (a, b) => a.observerSlot - b.observerSlot,
        ),
        events: normalizedEvents,
        utilityDetonations: normalizedUtils,
        positionSamples: [],
      });
    }
  };

  const openRound = (startTick: number, freezeEndTick: number | null = null) => {
    const active = roundState.current;
    if (
      active &&
      !active.hasEnded &&
      active.events.length === 0 &&
      active.utilityDetonations.length === 0 &&
      (active.freezeEndTick === null || Math.abs(startTick - active.startTick) <= tickRate * 3)
    ) {
      active.startTick = Math.max(0, startTick);
      active.freezeEndTick =
        freezeEndTick !== null ? Math.max(active.startTick, freezeEndTick) : null;
      return;
    }
    finalizeRound(startTick, false);
    const roundNumber = Math.max(completedRounds.length + 1, ctScore + tScore + 1);
    roundState.current = {
      roundNumber,
      ctScoreBefore: ctScore,
      tScoreBefore: tScore,
      ctScoreAfter: ctScore,
      tScoreAfter: tScore,
      winnerSide: null,
      startTick: Math.max(0, startTick),
      freezeEndTick,
      endTick: null,
      officiallyEndedTick: null,
      playersBySteamId: snapshotRoster(),
      events: [],
      utilityDetonations: [],
      hasEnded: false,
    };
  };

  const pushCombat = (ev: DemoParsedCombatEvent) => {
    globalCombatEvents.push(ev);
    if (
      !roundState.current &&
      lastOfficialEndTick >= 0 &&
      ev.tick - lastOfficialEndTick <= tickRate * 6 &&
      completedRounds.length > 0
    ) {
      const last = completedRounds[completedRounds.length - 1];
      last.events.push({
        ...ev,
        liveElapsedSec: Number(((ev.tick - last.freezeEndTick) / tickRate).toFixed(2)),
      });
      last.endTick = Math.max(last.endTick, ev.tick);
      return;
    }
    if (!roundState.current) {
      openRound(
        Math.max(0, ev.tick - Math.round(20 * tickRate)),
        Math.max(0, ev.tick - Math.round(5 * tickRate)),
      );
    }
    const active = roundState.current;
    if (active) {
      const baseTick = active.freezeEndTick ?? active.startTick;
      active.events.push({
        ...ev,
        liveElapsedSec: Number(((ev.tick - baseTick) / tickRate).toFixed(2)),
      });
    }
  };

  const resolveInRound = (
    steamIdRaw: unknown,
    nameRaw: unknown,
    teamRaw: unknown,
  ): DemoPlayerSlotInfo | null => {
    const p = upsertPlayer(steamIdRaw, nameRaw, teamRaw);
    if (!p) return null;
    const active = roundState.current;
    if (active && !active.playersBySteamId.has(p.steamId64)) {
      active.playersBySteamId.set(p.steamId64, { ...p });
    }
    return active?.playersBySteamId.get(p.steamId64) ?? p;
  };

  const cs2SpawnEvents: Array<{ tick: number; steamId64: string | null }> = [];
  const cs2RoundCounterTicks: number[] = [];
  let prevCs2TotalRounds = 0;

  // Stuck-warmup guard: only skip warmup-flagged ticks if the demo actually exits warmup or fires match_start
  let sawMatchStart = false;
  let sawWarmupTrue = false;
  let sawWarmupFalse = false;
  let sawNativeRoundEvent = false;
  for (const ev of sortedEvents) {
    if (ev.event_name === 'round_announce_match_start') sawMatchStart = true;
    if (ev.event_name === 'round_start' || ev.event_name === 'round_end') sawNativeRoundEvent = true;
    if (ev.is_warmup_period === true) sawWarmupTrue = true;
    if (ev.is_warmup_period === false) sawWarmupFalse = true;
  }
  const hasAuthenticWarmupTransition = sawMatchStart || (sawWarmupTrue && sawWarmupFalse);

  for (const ev of sortedEvents) {
    const kind = typeof ev.event_name === 'string' ? ev.event_name : '';
    const tick = Math.max(0, Math.round(Number(ev.tick) || 0));
    if (tick > maxTick) maxTick = tick;

    const totalRoundsVal = Number(ev.total_rounds_played) || 0;
    if (totalRoundsVal > prevCs2TotalRounds) {
      cs2RoundCounterTicks.push(tick);
      prevCs2TotalRounds = totalRoundsVal;
    }

    const isWarmup =
      hasAuthenticWarmupTransition &&
      Boolean(ev.is_warmup_period) &&
      completedRounds.length === 0 &&
      ctScore === 0 &&
      tScore === 0 &&
      totalRoundsVal === 0;

    if (kind === 'round_announce_match_start') {
      const isFreshOrKnifeReset =
        ev.total_rounds_played !== undefined && ev.total_rounds_played !== null
          ? totalRoundsVal === 0
          : ctScore + tScore <= 1 && completedRounds.length <= 1;
      if (isFreshOrKnifeReset) {
        if (
          roundState.current &&
          !roundState.current.hasEnded &&
          roundState.current.events.length === 0 &&
          roundState.current.utilityDetonations.length === 0 &&
          completedRounds.length === 0 &&
          ctScore === 0 &&
          tScore === 0 &&
          tick - roundState.current.startTick <= tickRate * 5
        ) {
          roundState.current.roundNumber = 1;
          roundState.current.ctScoreBefore = 0;
          roundState.current.tScoreBefore = 0;
          roundState.current.ctScoreAfter = 0;
          roundState.current.tScoreAfter = 0;
        } else {
          completedRounds = [];
          ctScore = 0;
          tScore = 0;
          globalCombatEvents.length = 0;
          globalUtilityDetonations.length = 0;
          killsCount = 0;
          roundState.current = null;
          lastOfficialEndTick = -1;
        }
      }
      continue;
    }

    if (kind === 'round_announce_warmup') continue;

    if (kind === 'player_spawn') {
      if (!isWarmup) {
        const spawner = upsertPlayer(ev.user_steamid, ev.user_name, ev.user_team_num ?? ev.team_num);
        cs2SpawnEvents.push({ tick, steamId64: spawner?.steamId64 ?? null });
      }
      continue;
    }

    if (isWarmup) continue;

    if (kind === 'round_start') {
      openRound(tick, null);
    } else if (kind === 'round_freeze_end') {
      const active = roundState.current;
      if (!active) {
        openRound(Math.max(0, tick - Math.round(15 * tickRate)), tick);
      } else {
        active.freezeEndTick = Math.max(active.startTick, tick);
        const fresh = snapshotRoster();
        if (fresh.size > 0) active.playersBySteamId = fresh;
      }
    } else if (kind === 'player_hurt') {
      const attacker = resolveInRound(ev.attacker_steamid, ev.attacker_name, ev.attacker_team_num);
      const victim = resolveInRound(ev.user_steamid, ev.user_name, ev.user_team_num);
      if (!attacker || !victim || attacker.steamId64 === victim.steamId64) continue;
      eventSeq += 1;
      pushCombat({
        id: `cs2-ev-${eventSeq}`,
        kind: 'player_hurt',
        tick,
        liveElapsedSec: 0,
        actorSteamId64: attacker.steamId64,
        actorName: attacker.name,
        actorSlot: attacker.observerSlot,
        actorTeamSide: attacker.teamSide,
        victimSteamId64: victim.steamId64,
        victimName: victim.name,
        victimSlot: victim.observerSlot,
        victimTeamSide: victim.teamSide,
        weapon: normalizeCs2Weapon(ev.weapon),
        damage: typeof ev.dmg_health === 'number' ? ev.dmg_health : Number(ev.dmg_health) || 0,
      });
    } else if (kind === 'player_death') {
      killsCount += 1;
      const attacker = resolveInRound(ev.attacker_steamid, ev.attacker_name, ev.attacker_team_num);
      const victim = resolveInRound(ev.user_steamid, ev.user_name, ev.user_team_num);
      const assister =
        ev.assister_steamid || ev.assister_name
          ? resolveInRound(ev.assister_steamid, ev.assister_name, null)
          : null;
      const isFlashAssist = Boolean(ev.assistedflash);
      eventSeq += 1;
      pushCombat({
        id: `cs2-ev-${eventSeq}`,
        kind: 'player_death',
        tick,
        liveElapsedSec: 0,
        actorSteamId64: attacker?.steamId64 ?? null,
        actorName: attacker?.name ?? null,
        actorSlot: attacker?.observerSlot ?? null,
        actorTeamSide: attacker?.teamSide ?? null,
        victimSteamId64: victim?.steamId64 ?? null,
        victimName: victim?.name ?? null,
        victimSlot: victim?.observerSlot ?? null,
        victimTeamSide: victim?.teamSide ?? null,
        weapon: normalizeCs2Weapon(ev.weapon),
        headshot: Boolean(ev.headshot),
        wallbang: (Number(ev.penetrated) || 0) > 0,
        throughSmoke: Boolean(ev.thrusmoke),
        noScope: Boolean(ev.noscope),
        attackerBlind: Boolean(ev.attackerblind),
        attackerInAir: Boolean(ev.attackerinair),
        flashAssist: isFlashAssist,
        flashAssistSteamId64: isFlashAssist ? assister?.steamId64 ?? null : null,
        flashAssistName: isFlashAssist ? assister?.name ?? null : null,
        assisterSteamId64: assister?.steamId64 ?? null,
        assisterName: assister?.name ?? null,
        assisterTeamSide: assister?.teamSide ?? null,
      });
    } else if (kind === 'bomb_planted') {
      const planter = resolveInRound(ev.user_steamid, ev.user_name, ev.user_team_num ?? TEAM_TERRORIST);
      eventSeq += 1;
      pushCombat({
        id: `cs2-ev-${eventSeq}`,
        kind: 'bomb_planted',
        tick,
        liveElapsedSec: 0,
        actorSteamId64: planter?.steamId64 ?? null,
        actorName: planter?.name ?? null,
        actorSlot: planter?.observerSlot ?? null,
        actorTeamSide: planter?.teamSide ?? 'T',
        site: ev.site !== undefined && ev.site !== null ? String(ev.site) : undefined,
      });
    } else if (kind === 'bomb_begindefuse') {
      const defuser = resolveInRound(ev.user_steamid, ev.user_name, ev.user_team_num ?? TEAM_CT);
      eventSeq += 1;
      pushCombat({
        id: `cs2-ev-${eventSeq}`,
        kind: 'bomb_begindefuse',
        tick,
        liveElapsedSec: 0,
        actorSteamId64: defuser?.steamId64 ?? null,
        actorName: defuser?.name ?? null,
        actorSlot: defuser?.observerSlot ?? null,
        actorTeamSide: defuser?.teamSide ?? 'CT',
        hasKit: Boolean(ev.haskit),
      });
    } else if (kind === 'bomb_defused') {
      const defuser = resolveInRound(ev.user_steamid, ev.user_name, ev.user_team_num ?? TEAM_CT);
      eventSeq += 1;
      pushCombat({
        id: `cs2-ev-${eventSeq}`,
        kind: 'bomb_defused',
        tick,
        liveElapsedSec: 0,
        actorSteamId64: defuser?.steamId64 ?? null,
        actorName: defuser?.name ?? null,
        actorSlot: defuser?.observerSlot ?? null,
        actorTeamSide: defuser?.teamSide ?? 'CT',
      });
    } else if (kind === 'bomb_exploded') {
      const planter = resolveInRound(ev.user_steamid, ev.user_name, ev.user_team_num ?? TEAM_TERRORIST);
      eventSeq += 1;
      pushCombat({
        id: `cs2-ev-${eventSeq}`,
        kind: 'bomb_exploded',
        tick,
        liveElapsedSec: 0,
        actorSteamId64: planter?.steamId64 ?? null,
        actorName: planter?.name ?? null,
        actorSlot: planter?.observerSlot ?? null,
        actorTeamSide: planter?.teamSide ?? 'T',
      });
    } else if (kind === 'flashbang_detonate' || kind === 'hegrenade_detonate') {
      const thrower = resolveInRound(ev.user_steamid, ev.user_name, ev.user_team_num);
      const utilItem: ParsedUtilityDetonation = {
        kind,
        tick,
        liveElapsedSec: 0,
        throwerSteamId64: thrower?.steamId64 ?? null,
        throwerName: thrower?.name ?? null,
        throwerSlot: thrower?.observerSlot ?? null,
        throwerTeamSide: thrower?.teamSide ?? null,
      };
      globalUtilityDetonations.push(utilItem);
      const active = roundState.current;
      if (active) {
        const baseTick = active.freezeEndTick ?? active.startTick;
        active.utilityDetonations.push({
          ...utilItem,
          liveElapsedSec: Number(((tick - baseTick) / tickRate).toFixed(2)),
        });
      }
    } else if (kind === 'round_end') {
      if (!roundState.current) {
        openRound(
          Math.max(0, tick - Math.round(45 * tickRate)),
          Math.max(0, tick - Math.round(30 * tickRate)),
        );
      }
      const active = roundState.current;
      if (!active || active.hasEnded) continue;
      const winnerSide =
        resolveDemoRoundWinner(ev.reason, ev.winner) ?? parseCs2TeamSide(ev.winner);
      active.winnerSide = winnerSide;
      active.winReason =
        typeof ev.reason === 'string'
          ? ev.reason
          : typeof ev.message === 'string'
          ? ev.message
          : undefined;
      active.endTick = tick;
      active.hasEnded = true;
      if (winnerSide === 'CT') ctScore += 1;
      else if (winnerSide === 'T') tScore += 1;
      active.ctScoreAfter = ctScore;
      active.tScoreAfter = tScore;
    } else if (kind === 'round_officially_ended') {
      const active = roundState.current;
      if (active) {
        if (!active.hasEnded) {
          active.endTick = active.endTick ?? tick;
          active.hasEnded = true;
        }
        active.officiallyEndedTick = tick;
        finalizeRound(tick, false);
      }
      lastOfficialEndTick = tick;
    }
  }

  finalizeRound(maxTick, true);

  const maxObservedTotalRounds = prevCs2TotalRounds;
  const maxEntityScoreSum = (options.teamScoreSnapshots ?? []).reduce(
    (m, s) => Math.max(m, s.ctScore + s.tScore),
    0,
  );
  const missingSignificantRounds =
    (maxEntityScoreSum > completedRounds.length + 2 ||
      maxObservedTotalRounds > completedRounds.length + 2) &&
    (maxEntityScoreSum >= 2 || maxObservedTotalRounds >= 2);

  const combatSpanTicks =
    globalCombatEvents.length >= 2
      ? globalCombatEvents[globalCombatEvents.length - 1].tick - globalCombatEvents[0].tick
      : 0;
  const needsReconstruction =
    (!sawNativeRoundEvent ||
      missingSignificantRounds ||
      completedRounds.length === 0 ||
      (completedRounds.length === 1 &&
        completedRounds[0].winnerSide === null &&
        combatSpanTicks > tickRate * 175)) &&
    (killsCount > 0 || globalCombatEvents.length > 0);

  // Priority 1: Engine resets first (freeze period, player_spawn waves, total_rounds_played, team score snapshots)
  if (needsReconstruction) {
    const primaryMarkers: Array<{ tick: number; freezeEndTick?: number }> = [];
    const secondaryMarkers: Array<{ tick: number; freezeEndTick?: number }> = [];

    for (let i = 0; i < (options.freezePeriodTransitions ?? []).length; i++) {
      const ft = options.freezePeriodTransitions![i];
      if (ft.isFreeze) {
        const unfreeze = options.freezePeriodTransitions!.find(
          (u, idx) => idx > i && !u.isFreeze && u.tick - ft.tick <= tickRate * 120,
        );
        primaryMarkers.push({ tick: ft.tick, freezeEndTick: unfreeze?.tick });
      }
    }

    // Spawn waves (>=4 distinct players spawning within 1.8s, separated by >=12s)
    const sortedSpawns = [...cs2SpawnEvents].sort((a, b) => a.tick - b.tick);
    const waveWin = Math.max(1, Math.round(1.8 * tickRate));
    const minWaveGap = Math.max(1, Math.round(12 * tickRate));
    const waveThreshold = Math.max(4, Math.min(6, Math.round(Math.max(globalPlayers.size, 6) * 0.6)));
    let lastWaveTick = -minWaveGap;
    for (let i = 0; i < sortedSpawns.length; i++) {
      const sTick = sortedSpawns[i].tick;
      if (sTick - lastWaveTick < minWaveGap) continue;
      const seen = new Set<string>();
      let count = 0;
      let j = i;
      while (j < sortedSpawns.length && sortedSpawns[j].tick - sTick <= waveWin) {
        count += 1;
        if (sortedSpawns[j].steamId64) seen.add(sortedSpawns[j].steamId64!);
        j += 1;
      }
      if ((seen.size > 0 ? seen.size : count) >= waveThreshold) {
        primaryMarkers.push({ tick: sTick });
        lastWaveTick = sTick;
        i = j - 1;
      }
    }

    for (const ct of cs2RoundCounterTicks) {
      secondaryMarkers.push({ tick: ct });
    }

    const sortedSnaps = [...(options.teamScoreSnapshots ?? [])].sort((a, b) => a.tick - b.tick);
    let prevScoreSum = sortedSnaps[0] ? sortedSnaps[0].ctScore + sortedSnaps[0].tScore : 0;
    for (const snap of sortedSnaps) {
      const sum = snap.ctScore + snap.tScore;
      if (sum > prevScoreSum) {
        secondaryMarkers.push({ tick: snap.tick + Math.round(4 * tickRate) });
        prevScoreSum = sum;
      }
    }

    const dedupeList = (list: Array<{ tick: number; freezeEndTick?: number }>) => {
      const sorted = [...list].sort((a, b) => a.tick - b.tick);
      const out: Array<{ tick: number; freezeEndTick?: number }> = [];
      for (const m of sorted) {
        const prev = out[out.length - 1];
        if (!prev || m.tick - prev.tick >= tickRate * 14) {
          out.push({ ...m });
        } else {
          prev.tick = Math.min(prev.tick, m.tick);
          if (prev.freezeEndTick === undefined && m.freezeEndTick !== undefined) {
            prev.freezeEndTick = m.freezeEndTick;
          }
        }
      }
      return out;
    };

    let deduped = dedupeList(primaryMarkers);
    if (deduped.length < 2) {
      deduped = dedupeList([...primaryMarkers, ...secondaryMarkers]);
    }
    if (deduped.length >= 1 && globalCombatEvents[0].tick < deduped[0].tick) {
      deduped.unshift({ tick: Math.max(0, globalCombatEvents[0].tick - Math.round(18 * tickRate)) });
    }

    const engineRounds = reconstructRoundsFromEngineBoundaries({
      boundaryTicks: deduped,
      combatEvents: globalCombatEvents,
      utilityDetonations: globalUtilityDetonations,
      knownPlayers: Array.from(globalPlayers.values()),
      teamScoreSnapshots: options.teamScoreSnapshots,
      tickRate,
      maxTick,
    });

    if (engineRounds.length >= 2) {
      completedRounds = engineRounds;
      parserWarning = `CS2 round events were absent; reconstructed ${engineRounds.length} rounds from engine reset signals.`;
    } else {
      // Priority 2: Action-gap fallback (>25s gap rule)
      const reconstructed = groupCombatEventsIntoFallbackRounds({
        combatEvents: globalCombatEvents,
        utilityDetonations: globalUtilityDetonations,
        knownPlayers: Array.from(globalPlayers.values()),
        tickRate,
        maxTick,
      });
      if (reconstructed.length > 0) {
        completedRounds = reconstructed;
        parserWarning = `CS2 round boundary events were absent; reconstructed ${reconstructed.length} rounds from action-gap segments.`;
      }
    }
  }

  // Backfill missing winners/scores on native rounds when round_start/freeze_end existed without round_end
  if (
    completedRounds.length > 0 &&
    completedRounds.some((r) => r.winnerSide === null) &&
    ((options.teamScoreSnapshots?.length ?? 0) > 0 ||
      completedRounds.some((r) => r.events.length > 0))
  ) {
    const sortedSnaps = [...(options.teamScoreSnapshots ?? [])].sort((a, b) => a.tick - b.tick);
    const getSnapAt = (tick: number): { ctScore: number; tScore: number } | null => {
      let found: { ctScore: number; tScore: number } | null = null;
      for (const s of sortedSnaps) {
        if (s.tick <= tick) found = { ctScore: s.ctScore, tScore: s.tScore };
        else break;
      }
      return found;
    };

    let runCt = 0;
    let runT = 0;
    for (let idx = 0; idx < completedRounds.length; idx += 1) {
      const r = completedRounds[idx];
      const nextStart =
        idx + 1 < completedRounds.length ? completedRounds[idx + 1].startTick : maxTick + 1;
      const beforeLookupTick = Math.max(r.startTick + Math.round(2 * tickRate), r.freezeEndTick);
      const beforeSnap =
        getSnapAt(beforeLookupTick) ??
        (sortedSnaps.length > 0 && idx === 0 ? { ctScore: 0, tScore: 0 } : null);
      const lastSnapTick = sortedSnaps.length > 0 ? sortedSnaps[sortedSnaps.length - 1].tick : 0;
      const afterBoundTick =
        idx + 1 < completedRounds.length
          ? Math.max(r.endTick, nextStart - 1)
          : Math.max(Math.min(maxTick, nextStart), lastSnapTick);
      let afterSnap = getSnapAt(afterBoundTick);
      if (
        idx + 1 < completedRounds.length &&
        beforeSnap &&
        afterSnap &&
        afterSnap.ctScore === beforeSnap.ctScore &&
        afterSnap.tScore === beforeSnap.tScore
      ) {
        const graceSnap = getSnapAt(nextStart + Math.round(1.5 * tickRate));
        if (
          graceSnap &&
          graceSnap.ctScore >= beforeSnap.ctScore &&
          graceSnap.tScore >= beforeSnap.tScore
        ) {
          afterSnap = graceSnap;
        }
      }

      if (
        beforeSnap &&
        idx > 0 &&
        beforeSnap.ctScore === runT &&
        beforeSnap.tScore === runCt &&
        runCt !== runT
      ) {
        const prevCt = runCt;
        runCt = runT;
        runT = prevCt;
      }

      r.ctScoreBefore = runCt;
      r.tScoreBefore = runT;

      if (!r.winnerSide && beforeSnap && afterSnap) {
        const scoreDroppedDueToSwap =
          (afterSnap.ctScore < beforeSnap.ctScore || afterSnap.tScore < beforeSnap.tScore) &&
          beforeSnap.ctScore !== beforeSnap.tScore;

        if (!scoreDroppedDueToSwap) {
          const ctDelta = afterSnap.ctScore - beforeSnap.ctScore;
          const tDelta = afterSnap.tScore - beforeSnap.tScore;
          if (ctDelta > 0 && tDelta === 0) {
            r.winnerSide = 'CT';
            r.winReason = r.winReason ?? 'CT Score Increment';
          } else if (tDelta > 0 && ctDelta === 0) {
            r.winnerSide = 'T';
            r.winReason = r.winReason ?? 'T Score Increment';
          }
        } else if (
          afterSnap.ctScore + afterSnap.tScore === beforeSnap.ctScore + beforeSnap.tScore + 1 &&
          afterSnap.ctScore === beforeSnap.tScore + 1 &&
          afterSnap.tScore === beforeSnap.ctScore
        ) {
          const prevCt = runCt;
          runCt = runT;
          runT = prevCt;
          r.ctScoreBefore = runCt;
          r.tScoreBefore = runT;
          r.winnerSide = 'CT';
          r.winReason = r.winReason ?? 'CT Score Increment';
        } else if (
          afterSnap.ctScore + afterSnap.tScore === beforeSnap.ctScore + beforeSnap.tScore + 1 &&
          afterSnap.tScore === beforeSnap.ctScore + 1 &&
          afterSnap.ctScore === beforeSnap.tScore
        ) {
          const prevCt = runCt;
          runCt = runT;
          runT = prevCt;
          r.ctScoreBefore = runCt;
          r.tScoreBefore = runT;
          r.winnerSide = 'T';
          r.winReason = r.winReason ?? 'T Score Increment';
        }
      }

      if (!r.winnerSide) {
        if (r.events.some((ev) => ev.kind === 'bomb_defused')) {
          r.winnerSide = 'CT';
          r.winReason = r.winReason ?? 'Bomb Defused';
        } else if (r.events.some((ev) => ev.kind === 'bomb_exploded')) {
          r.winnerSide = 'T';
          r.winReason = r.winReason ?? 'Target Bombed';
        }
      }

      if (!r.winnerSide) {
        const ctDead = new Set<string>();
        const tDead = new Set<string>();
        for (const ev of r.events) {
          if (ev.kind === 'player_death' && ev.victimSteamId64) {
            if (ev.victimTeamSide === 'CT') ctDead.add(ev.victimSteamId64);
            else if (ev.victimTeamSide === 'T') tDead.add(ev.victimSteamId64);
          }
        }
        if (tDead.size >= 4 && ctDead.size < tDead.size) r.winnerSide = 'CT';
        else if (ctDead.size >= 4 && tDead.size < ctDead.size) r.winnerSide = 'T';
        else if (ctDead.size === 0 && tDead.size >= 2) r.winnerSide = 'CT';
        else if (tDead.size === 0 && ctDead.size >= 2) r.winnerSide = 'T';
      }

      if (r.winnerSide === 'CT') runCt += 1;
      else if (r.winnerSide === 'T') runT += 1;

      r.ctScoreAfter = runCt;
      r.tScoreAfter = runT;
      if (r.events.length === 0 && r.endTick <= r.freezeEndTick + Math.round(tickRate * 0.5)) {
        const extendedEnd =
          idx + 1 < completedRounds.length
            ? Math.min(nextStart - 1, r.startTick + Math.round(145 * tickRate))
            : Math.min(maxTick, r.startTick + Math.round(145 * tickRate));
        if (extendedEnd > r.endTick) {
          r.endTick = extendedEnd;
          r.liveDurationSec = Math.max(0.5, (r.endTick - r.freezeEndTick) / tickRate);
        }
      }
    }
  }

  // Attach optional 1Hz tick position samples to matching rounds
  if (options.tickSamples && options.tickSamples.length > 0 && completedRounds.length > 0) {
    const samplesByTick = new Map<number, DemoPlayerPositionSample['positionsBySteamId']>();
    for (const row of options.tickSamples) {
      const t = Math.round(Number(row.tick) || 0);
      const sid = normalizeCs2SteamId(row.steamid);
      const side = parseCs2TeamSide(row.team_num);
      if (!sid || !side) continue;
      const x = Number(row.X);
      const y = Number(row.Y);
      const z = Number(row.Z);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      let bucket = samplesByTick.get(t);
      if (!bucket) {
        bucket = {};
        samplesByTick.set(t, bucket);
      }
      const wep = normalizeCs2Weapon(row.active_weapon_name);
      bucket[sid] = {
        teamSide: side,
        pos: { x, y, z },
        hasAwp: wep.includes('awp'),
        hasUtility:
          wep.includes('flash') ||
          wep.includes('smoke') ||
          wep.includes('hegrenade') ||
          wep.includes('molotov') ||
          wep.includes('incgrenade'),
        isAlive: row.is_alive !== undefined ? Boolean(row.is_alive) : true,
      };
    }

    for (const round of completedRounds) {
      const roundSamples: DemoPlayerPositionSample[] = [];
      for (const [sampleTick, positionsBySteamId] of samplesByTick.entries()) {
        if (sampleTick >= round.freezeEndTick && sampleTick <= round.endTick) {
          roundSamples.push({
            tick: sampleTick,
            liveElapsedSec: Number(((sampleTick - round.freezeEndTick) / tickRate).toFixed(2)),
            positionsBySteamId,
          });
        }
      }
      roundSamples.sort((a, b) => a.tick - b.tick);
      if (roundSamples.length > 0) {
        round.positionSamples = roundSamples;
      }
    }
  }

  return {
    rounds: completedRounds,
    rawEventsCount: sortedEvents.length,
    killsCount,
    totalTicks: maxTick,
    parserWarning,
  };
}

/**
 * Parses a Source 2 CS2 (`PBDEMS2`) `.dem` file via `@laihoe/demoparser2`
 * and builds the unified StageX `DirectorTimeline`.
 */
export async function parseCs2DemoAndBuildTimeline(options: {
  demoPath: string;
  originalFileName?: string;
  onProgress?: (progressPct: number, stageLabel: string) => void;
}): Promise<DirectorTimeline> {
  const { demoPath, originalFileName, onProgress } = options;
  const dp = getDemoParser2Pkg();

  onProgress?.(6, 'CS2 Source 2 header detected · Reading match header...');
  const rawHeader = (dp.parseHeader(demoPath) ?? {}) as Record<string, unknown>;
  const mapName =
    typeof rawHeader.map_name === 'string' && rawHeader.map_name.trim()
      ? rawHeader.map_name.trim()
      : 'de_mirage';
  const playbackTicks = Math.max(0, Math.round(Number(rawHeader.playback_ticks) || 0));
  const tickRate = 64; // CS2 subtick demos run at 64 tick

  onProgress?.(18, `CS2 (${mapName}) · Reading player roster...`);
  let playerInfo: Array<Record<string, unknown>> = [];
  try {
    const rawInfo = dp.parsePlayerInfo(demoPath);
    if (Array.isArray(rawInfo)) playerInfo = rawInfo;
  } catch {
    playerInfo = [];
  }

  onProgress?.(34, `CS2 (${mapName}) · Extracting round, combat & utility events...`);
  let eventNamesToParse = CS2_DIRECTOR_EVENTS;
  try {
    if (typeof dp.listGameEvents === 'function') {
      const available = new Set(dp.listGameEvents(demoPath));
      const intersected = CS2_DIRECTOR_EVENTS.filter((name) => available.has(name));
      if (intersected.length > 0) {
        eventNamesToParse = intersected;
      }
    }
  } catch {
    // Fallback to full CS2_DIRECTOR_EVENTS list
  }

  let rawEvents: Array<Record<string, unknown>> = [];
  try {
    const parsed = dp.parseEvents(
      demoPath,
      eventNamesToParse,
      ['team_num'],
      ['is_warmup_period', 'total_rounds_played'],
    );
    if (Array.isArray(parsed)) rawEvents = parsed;
  } catch {
    try {
      const parsed = dp.parseEvents(
        demoPath,
        eventNamesToParse,
        undefined,
        ['is_warmup_period', 'total_rounds_played'],
      );
      if (Array.isArray(parsed)) rawEvents = parsed;
    } catch {
      const parsed = dp.parseEvents(demoPath, eventNamesToParse);
      if (Array.isArray(parsed)) rawEvents = parsed;
    }
  }

  // Probe team scores & freeze-period entity props when round events are absent/collapsed/partial
  const cs2ScoreSnapshots: Array<{ tick: number; ctScore: number; tScore: number }> = [];
  const cs2FreezeTransitions: Array<{ tick: number; isFreeze: boolean }> = [];
  const nativeRoundStarts = rawEvents.filter((e) => e.event_name === 'round_start').length;
  const nativeRoundEnds = rawEvents.filter((e) => e.event_name === 'round_end').length;
  const maxObservedTotalRounds = rawEvents.reduce(
    (m, e) => Math.max(m, Number(e.total_rounds_played) || 0),
    0,
  );
  const needsEntityProbe =
    playbackTicks > tickRate * 10 &&
    ((nativeRoundStarts <= 1 && nativeRoundEnds <= 1) ||
      nativeRoundEnds === 0 ||
      maxObservedTotalRounds > Math.max(nativeRoundStarts, nativeRoundEnds) + 1);

  if (needsEntityProbe) {
    try {
      const sampleStep = Math.max(tickRate * 2, Math.floor(playbackTicks / 1200));
      const probeTicks: number[] = [];
      for (let t = 0; t <= playbackTicks; t += sampleStep) probeTicks.push(t);
      const parseProbe = (ticks: number[]): Array<Record<string, unknown>> => {
        try {
          return dp.parseTicks(
            demoPath,
            ['team_num', 'team_rounds_total', 'is_freeze_period'],
            ticks,
          );
        } catch {
          try {
            return dp.parseTicks(demoPath, ['team_num', 'team_rounds_total'], ticks);
          } catch {
            return [];
          }
        }
      };

      const byTick = new Map<number, { ctScore: number; tScore: number; isFreeze?: boolean }>();
      const ingestProbe = (rows: Array<Record<string, unknown>>) => {
        for (const row of rows) {
          const t = Math.round(Number(row.tick) || 0);
          const side = parseCs2TeamSide(row.team_num);
          const scoreVal = Math.max(0, Math.round(Number(row.team_rounds_total ?? 0) || 0));
          const entry = byTick.get(t) ?? { ctScore: 0, tScore: 0 };
          if (side === 'CT') entry.ctScore = Math.max(entry.ctScore, scoreVal);
          else if (side === 'T') entry.tScore = Math.max(entry.tScore, scoreVal);
          if (row.is_freeze_period !== undefined) entry.isFreeze = Boolean(row.is_freeze_period);
          byTick.set(t, entry);
        }
      };

      ingestProbe(parseProbe(probeTicks));

      const coarseSorted = Array.from(byTick.keys()).sort((a, b) => a - b);
      const fineStep = Math.max(1, Math.round(tickRate * 0.25));
      const refineSet = new Set<number>();
      for (let i = 1; i < coarseSorted.length && refineSet.size < 2500; i++) {
        const prevT = coarseSorted[i - 1];
        const currT = coarseSorted[i];
        const prev = byTick.get(prevT)!;
        const curr = byTick.get(currT)!;
        if (
          (prev.ctScore !== curr.ctScore ||
            prev.tScore !== curr.tScore ||
            prev.isFreeze !== curr.isFreeze) &&
          currT - prevT > fineStep
        ) {
          for (let rt = prevT + fineStep; rt < currT && refineSet.size < 2500; rt += fineStep) {
            refineSet.add(rt);
          }
        }
      }
      if (refineSet.size > 0) {
        ingestProbe(parseProbe(Array.from(refineSet).sort((a, b) => a - b)));
      }

      let prevFreeze: boolean | null = null;
      for (const t of Array.from(byTick.keys()).sort((a, b) => a - b)) {
        const entry = byTick.get(t)!;
        cs2ScoreSnapshots.push({ tick: t, ctScore: entry.ctScore, tScore: entry.tScore });
        if (entry.isFreeze !== undefined && entry.isFreeze !== prevFreeze) {
          cs2FreezeTransitions.push({ tick: t, isFreeze: entry.isFreeze });
          prevFreeze = entry.isFreeze;
        }
      }
    } catch {
      cs2ScoreSnapshots.length = 0;
      cs2FreezeTransitions.length = 0;
    }
  }

  onProgress?.(64, `CS2 (${mapName}) · Reconstructing rounds (${rawEvents.length} events)...`);
  const initialParsed = buildParsedRoundsFromCs2Events({
    events: rawEvents,
    playerInfo,
    tickRate,
    totalTicksHint: playbackTicks,
    teamScoreSnapshots: cs2ScoreSnapshots,
    freezePeriodTransitions: cs2FreezeTransitions,
  });

  // Sample 1Hz player positions during live rounds for idle rotation & AWP/contact scoring
  let tickSamples: Array<Record<string, unknown>> = [];
  const wantedTicks: number[] = [];
  for (const r of initialParsed.rounds) {
    for (let t = r.freezeEndTick; t <= r.endTick; t += tickRate) {
      wantedTicks.push(t);
    }
  }

  if (wantedTicks.length > 0 && wantedTicks.length <= 20000) {
    onProgress?.(80, `CS2 (${mapName}) · Sampling 1Hz player positions (${wantedTicks.length} ticks)...`);
    try {
      const rows = dp.parseTicks(
        demoPath,
        ['X', 'Y', 'Z', 'is_alive', 'team_num', 'active_weapon_name'],
        wantedTicks,
      );
      if (Array.isArray(rows)) tickSamples = rows;
    } catch {
      // Non-fatal: timeline still works cleanly using combat & objective events
      tickSamples = [];
    }
  }

  const finalParsed =
    tickSamples.length > 0
      ? buildParsedRoundsFromCs2Events({
          events: rawEvents,
          playerInfo,
          tickRate,
          totalTicksHint: playbackTicks,
          tickSamples,
          teamScoreSnapshots: cs2ScoreSnapshots,
          freezePeriodTransitions: cs2FreezeTransitions,
        })
      : initialParsed;

  onProgress?.(94, 'Building CS2 Smart Director camera timeline...');
  const timeline = buildDirectorTimelineFromParsedRounds({
    fileName: originalFileName || path.basename(demoPath),
    mapName,
    tickRate,
    totalTicks: Math.max(playbackTicks, finalParsed.totalTicks),
    rounds: finalParsed.rounds,
    rawEventsCount: finalParsed.rawEventsCount,
    killsCount: finalParsed.killsCount,
    parserWarning: finalParsed.parserWarning,
  });

  onProgress?.(
    100,
    `CS2 timeline ready (${timeline.totalRounds} rounds · ${timeline.killsCount ?? 0} kills · ${timeline.totalCuts} cuts)`,
  );
  return timeline;
}

/**
 * Parses a CS2 (Source 2 `PBDEMS2`) OR CS:GO Legacy (Source 1 `HL2DEMO`) `.dem` file
 * and builds the unified `DirectorTimeline` for Pre-Scripted Smart Observer playback.
 */
export async function parseCsgoDemoAndBuildTimeline(options: {
  demoPath: string;
  originalFileName?: string;
  onProgress?: (progressPct: number, stageLabel: string) => void;
}): Promise<DirectorTimeline> {
  const { demoPath, originalFileName, onProgress } = options;
  const inspected = inspectDemoHeader(demoPath);

  if (inspected.engine === 'SOURCE2') {
    return parseCs2DemoAndBuildTimeline(options);
  }

  const header: ValidatedDemoHeader = inspected;

  onProgress?.(2, 'Header validated · Loading Source 1 demo buffer...');
  const demoBuffer = await fs.promises.readFile(demoPath);
  onProgress?.(4, 'Buffer loaded · Attaching GOTV event & entity listeners...');

  return new Promise<DirectorTimeline>((resolve, reject) => {
    const demo = new (getDemofilePkg().DemoFile)();

    interface ActiveRoundAccumulator {
      roundNumber: number;
      ctScoreBefore: number;
      tScoreBefore: number;
      ctScoreAfter: number;
      tScoreAfter: number;
      winnerSide: TeamSide | null;
      winReason?: string;
      startTick: number;
      freezeEndTick: number | null;
      endTick: number | null;
      officiallyEndedTick: number | null;
      players: DemoPlayerSlotInfo[];
      bySteamId: Map<string, DemoPlayerSlotInfo>;
      byUserId: Map<number, DemoPlayerSlotInfo>;
      events: DemoParsedCombatEvent[];
      utilityDetonations: ParsedUtilityDetonation[];
      positionSamples: DemoPlayerPositionSample[];
      lastSampleTick: number;
      hasEnded: boolean;
    }

    let completedRounds: ParsedDemoRoundInput[] = [];
    let currentRound: ActiveRoundAccumulator | null = null;
    let eventSeq = 0;
    let rawEventsCount = 0;
    let killsCount = 0;
    let lastReportedPct = 4;
    let settled = false;
    let emittedError: Error | null = null;
    let parserWarning: string | null = null;

    let warmupEntityFlag = false;
    let lastObservedTotalRoundsPlayed = 0;
    let lastOfficialEndTick = -1;
    let pendingWarmupStartTick: number | null = null;

    const globalPlayersBySteamId = new Map<string, DemoPlayerSlotInfo>();
    const globalPlayersByUserId = new Map<number, DemoPlayerSlotInfo>();
    const globalCombatEvents: DemoParsedCombatEvent[] = [];
    const globalUtilityDetonations: ParsedUtilityDetonation[] = [];
    const warmupBackupCombatEvents: DemoParsedCombatEvent[] = [];
    const warmupBackupUtilityDetonations: ParsedUtilityDetonation[] = [];
    const source1SpawnEvents: Array<{ tick: number; steamId64: string | null }> = [];
    let sawSource1MatchStart = false;

    const appendWarning = (msg: string) => {
      const clean = msg.trim();
      if (!clean) return;
      if (!parserWarning) {
        parserWarning = clean;
      } else if (!parserWarning.includes(clean)) {
        parserWarning = `${parserWarning} | ${clean}`;
      }
    };

    const getTickRate = (): number => {
      if (Number.isFinite(demo.tickRate) && demo.tickRate > 0) {
        return Math.round(demo.tickRate);
      }
      if (header.playbackTicks > 0 && header.playbackTime > 0) {
        const approx = Math.round(header.playbackTicks / header.playbackTime);
        return approx >= 96 ? 128 : 64;
      }
      return 64;
    };

    const getTeamScores = (): { ct: number; t: number } => {
      let ct = 0;
      let t = 0;
      try {
        const ctTeam = demo.teams.find((tm) => tm.teamNumber === TEAM_CT);
        const tTeam = demo.teams.find((tm) => tm.teamNumber === TEAM_TERRORIST);
        ct = typeof ctTeam?.score === 'number' && Number.isFinite(ctTeam.score) ? ctTeam.score : 0;
        t = typeof tTeam?.score === 'number' && Number.isFinite(tTeam.score) ? tTeam.score : 0;
      } catch {
        // Teams singleton/entities may not exist yet in early signon ticks
      }
      return { ct, t };
    };

    const getSafeGameRulesState = () => {
      try {
        const gr = demo.gameRules;
        const propWarmup = Boolean(gr.getProp('DT_CSGameRules', 'm_bWarmupPeriod'));
        const isWarmupPeriod = Boolean(gr.isWarmup || propWarmup || warmupEntityFlag);
        const roundsPlayedRaw = gr.getProp('DT_CSGameRules', 'm_totalRoundsPlayed');
        const roundTimeRaw = gr.getProp('DT_CSGameRules', 'm_iRoundTime');
        const winReasonRaw = gr.getProp('DT_CSGameRules', 'm_eRoundWinReason');
        const freezePeriodRaw = gr.getProp('DT_CSGameRules', 'm_bFreezePeriod');
        return {
          available: true,
          isWarmupPeriod,
          roundsPlayed: typeof roundsPlayedRaw === 'number' ? roundsPlayedRaw : 0,
          roundTime: typeof roundTimeRaw === 'number' ? roundTimeRaw : 0,
          roundWinReason: typeof winReasonRaw === 'number' ? winReasonRaw : 0,
          freezePeriod: Boolean(freezePeriodRaw),
        };
      } catch {
        return {
          available: false,
          isWarmupPeriod: warmupEntityFlag,
          roundsPlayed: lastObservedTotalRoundsPlayed,
          roundTime: 0,
          roundWinReason: 0,
          freezePeriod: false,
        };
      }
    };

    const isWarmupActive = (): boolean => {
      const gr = getSafeGameRulesState();
      const scores = getTeamScores();
      // Once rounds or team scores have started incrementing, never discard live play as warmup
      if (
        completedRounds.length > 0 ||
        scores.ct > 0 ||
        scores.t > 0 ||
        gr.roundsPlayed > 0 ||
        lastObservedTotalRoundsPlayed > 0
      ) {
        return false;
      }
      return gr.isWarmupPeriod;
    };

    const syncGlobalRoster = () => {
      try {
        const roster = buildRoundSlotRoster(demo);
        for (const p of roster.players) {
          globalPlayersBySteamId.set(p.steamId64, p);
          globalPlayersByUserId.set(p.userId, p);
        }
        return roster;
      } catch {
        return {
          players: Array.from(globalPlayersBySteamId.values()),
          bySteamId: new Map(globalPlayersBySteamId),
          byUserId: new Map(globalPlayersByUserId),
        };
      }
    };

    const resolvePlayerSlot = (
      userId: number | undefined,
      playerEntity: ReturnType<typeof demo.entities.getByUserId>,
    ): DemoPlayerSlotInfo | null => {
      if (currentRound && typeof userId === 'number' && currentRound.byUserId.has(userId)) {
        return currentRound.byUserId.get(userId) ?? null;
      }
      if (typeof userId === 'number' && globalPlayersByUserId.has(userId)) {
        const cached = globalPlayersByUserId.get(userId) ?? null;
        if (cached && currentRound && !currentRound.bySteamId.has(cached.steamId64)) {
          currentRound.players.push(cached);
          currentRound.bySteamId.set(cached.steamId64, cached);
          currentRound.byUserId.set(cached.userId, cached);
        }
        return cached;
      }

      let ent: ReturnType<typeof demo.entities.getByUserId> = playerEntity;
      if (!ent && typeof userId === 'number') {
        try {
          ent = demo.entities.getByUserId(userId);
        } catch {
          ent = null;
        }
      }
      if (!ent) return null;

      const steamId64 = safePlayerSteamId64(ent);
      if (currentRound?.bySteamId.has(steamId64)) {
        return currentRound.bySteamId.get(steamId64) ?? null;
      }
      const existingGlobal = globalPlayersBySteamId.get(steamId64);
      if (existingGlobal) {
        if (currentRound && !currentRound.bySteamId.has(steamId64)) {
          currentRound.players.push(existingGlobal);
          currentRound.bySteamId.set(steamId64, existingGlobal);
          currentRound.byUserId.set(existingGlobal.userId, existingGlobal);
        }
        return existingGlobal;
      }

      const side = teamNumberToSide(ent.teamNumber);
      if (!side) return null;

      const existingRoster = currentRound ? currentRound.players : Array.from(globalPlayersBySteamId.values());
      const sideUsedSlots = new Set(
        existingRoster.filter((p) => p.teamSide === side).map((p) => p.observerSlot),
      );
      const slotMin = side === 'CT' ? 1 : 6;
      const slotMax = side === 'CT' ? 5 : 10;
      let assignedSlot = slotMin;
      for (let s = slotMin; s <= slotMax; s++) {
        if (!sideUsedSlots.has(s)) {
          assignedSlot = s;
          break;
        }
      }

      const resolvedUserId = safePlayerUserId(ent);
      const added: DemoPlayerSlotInfo = {
        steamId64,
        name: safePlayerName(ent, `Player ${assignedSlot}`),
        userId: resolvedUserId,
        entityIndex: ent.index,
        teamSide: side,
        observerSlot: assignedSlot,
        hasAwp: safePlayerWeapons(ent).some((w) => (w?.itemName || '').toLowerCase().includes('awp')),
        hasBomb: safePlayerHasC4(ent),
      };

      globalPlayersBySteamId.set(steamId64, added);
      globalPlayersByUserId.set(resolvedUserId, added);
      if (currentRound) {
        currentRound.players.push(added);
        currentRound.bySteamId.set(steamId64, added);
        currentRound.byUserId.set(resolvedUserId, added);
      }
      return added;
    };

    const finalizeCurrentRound = (isEof = false) => {
      if (!currentRound) return;
      const active = currentRound;
      currentRound = null;
      const tickRate = getTickRate();
      const hasFreezeEnd = active.freezeEndTick !== null;
      const lastEventTick = Math.max(
        active.events[active.events.length - 1]?.tick ?? 0,
        active.utilityDetonations[active.utilityDetonations.length - 1]?.tick ?? 0,
      );
      const endTick = active.hasEnded
        ? Math.max(active.startTick, active.endTick ?? demo.currentTick)
        : lastEventTick > active.startTick
          ? Math.max(active.startTick, lastEventTick)
          : Math.max(active.startTick, demo.currentTick);
      const freezeEndTick = hasFreezeEnd
        ? Math.min(endTick, Math.max(active.startTick, active.freezeEndTick!))
        : Math.min(endTick, active.startTick + Math.round(15 * tickRate));
      const freezetimeDurationSec = Math.max(
        0,
        (freezeEndTick - active.startTick) / tickRate,
      );
      const liveDurationSec = Math.max(0, (endTick - freezeEndTick) / tickRate);

      // Fill missing winnerSide / scoreAfter from team score deltas if round_end was skipped
      const scoresNow = getTeamScores();
      if (active.winnerSide === null) {
        if (scoresNow.ct > active.ctScoreBefore) {
          active.winnerSide = 'CT';
          active.ctScoreAfter = scoresNow.ct;
          active.tScoreAfter = Math.max(active.tScoreAfter, scoresNow.t);
        } else if (scoresNow.t > active.tScoreBefore) {
          active.winnerSide = 'T';
          active.tScoreAfter = scoresNow.t;
          active.ctScoreAfter = Math.max(active.ctScoreAfter, scoresNow.ct);
        }
      }

      const normalizedEvents = active.events.map((ev) => ({
        ...ev,
        liveElapsedSec: Number(((ev.tick - freezeEndTick) / tickRate).toFixed(2)),
      }));
      const normalizedUtils = active.utilityDetonations.map((u) => ({
        ...u,
        liveElapsedSec: Number(((u.tick - freezeEndTick) / tickRate).toFixed(2)),
      }));
      const normalizedSamples = active.positionSamples.map((s) => ({
        ...s,
        liveElapsedSec: Number(((s.tick - freezeEndTick) / tickRate).toFixed(2)),
      }));

      const hasActions = normalizedEvents.length > 0 || normalizedUtils.length > 0;
      const shouldPersist = isEof
        ? active.hasEnded || hasActions
        : active.hasEnded || hasActions || (hasFreezeEnd && liveDurationSec > 0.5);

      // Persist rounds that reached freeze_end, had combat/objective events, or ended
      if (shouldPersist) {
        completedRounds.push({
          roundNumber: completedRounds.length + 1,
          ctScoreBefore: active.ctScoreBefore,
          tScoreBefore: active.tScoreBefore,
          ctScoreAfter: active.ctScoreAfter,
          tScoreAfter: active.tScoreAfter,
          winnerSide: active.winnerSide,
          winReason: active.winReason,
          startTick: active.startTick,
          freezeEndTick,
          endTick,
          ...(active.officiallyEndedTick !== null
            ? { officiallyEndedTick: active.officiallyEndedTick }
            : {}),
          freezetimeDurationSec,
          liveDurationSec,
          players:
            active.players.length > 0
              ? active.players
              : Array.from(globalPlayersBySteamId.values()),
          events: normalizedEvents,
          utilityDetonations: normalizedUtils,
          positionSamples: normalizedSamples,
        });
      }
    };

    const openNewRound = (opts?: { startTick?: number; freezeEndTick?: number | null }) => {
      const tick = Math.max(0, opts?.startTick ?? demo.currentTick);
      const tickRate = getTickRate();

      // Debounce duplicate / empty aborted round signals fired before action starts
      if (
        currentRound &&
        !currentRound.hasEnded &&
        currentRound.events.length === 0 &&
        currentRound.utilityDetonations.length === 0 &&
        (currentRound.freezeEndTick === null || Math.abs(tick - currentRound.startTick) <= tickRate * 3)
      ) {
        currentRound.startTick = tick;
        if (opts?.freezeEndTick !== undefined && opts.freezeEndTick !== null && currentRound.freezeEndTick === null) {
          currentRound.freezeEndTick = Math.max(currentRound.startTick, opts.freezeEndTick);
        }
        return;
      }

      finalizeCurrentRound(false);

      const scores = getTeamScores();
      const gr = getSafeGameRulesState();
      const roster = syncGlobalRoster();
      const nextNumber = Math.max(
        completedRounds.length + 1,
        scores.ct + scores.t + 1,
        gr.roundsPlayed + 1,
      );

      currentRound = {
        roundNumber: nextNumber,
        ctScoreBefore: scores.ct,
        tScoreBefore: scores.t,
        ctScoreAfter: scores.ct,
        tScoreAfter: scores.t,
        winnerSide: null,
        startTick: tick,
        freezeEndTick: opts?.freezeEndTick ?? null,
        endTick: null,
        officiallyEndedTick: null,
        players: roster.players,
        bySteamId: roster.bySteamId,
        byUserId: roster.byUserId,
        events: [],
        utilityDetonations: [],
        positionSamples: [],
        lastSampleTick: -1,
        hasEnded: false,
      };
    };

    const ensureRoundOpenForCombatEvent = (tick: number): 'current' | 'recent_ended' => {
      const tickRate = getTickRate();
      // Post-round kills right after round_officially_ended belong to the round that just closed
      if (
        !currentRound &&
        lastOfficialEndTick >= 0 &&
        tick - lastOfficialEndTick <= tickRate * 6 &&
        completedRounds.length > 0
      ) {
        return 'recent_ended';
      }
      if (!currentRound) {
        openNewRound({
          startTick: Math.max(0, tick - Math.round(20 * tickRate)),
          freezeEndTick: Math.max(0, tick - Math.round(5 * tickRate)),
        });
      }
      return 'current';
    };

    const pushCombatEvent = (ev: DemoParsedCombatEvent) => {
      globalCombatEvents.push(ev);
      const targetBucket = ensureRoundOpenForCombatEvent(ev.tick);
      if (targetBucket === 'recent_ended') {
        const lastCompleted = completedRounds[completedRounds.length - 1];
        if (lastCompleted) {
          const tickRate = getTickRate();
          lastCompleted.events.push({
            ...ev,
            liveElapsedSec: Number(((ev.tick - lastCompleted.freezeEndTick) / tickRate).toFixed(2)),
          });
          lastCompleted.endTick = Math.max(lastCompleted.endTick, ev.tick);
          return;
        }
      }
      if (currentRound) {
        const tickRate = getTickRate();
        const baseFreezeTick = currentRound.freezeEndTick ?? currentRound.startTick;
        currentRound.events.push({
          ...ev,
          liveElapsedSec: Number(((ev.tick - baseFreezeTick) / tickRate).toFixed(2)),
        });
      }
    };

    // 1. Attach ALL demofile gameEvents, entity change, progress, error, and end listeners BEFORE demo.parse(buffer)
    demo.gameEvents.on('event', () => {
      rawEventsCount += 1;
    });

    demo.gameEvents.on('round_announce_match_start', () => {
      sawSource1MatchStart = true;
      warmupBackupCombatEvents.length = 0;
      warmupBackupUtilityDetonations.length = 0;
      const scores = getTeamScores();
      const tickRate = getTickRate();
      // Preserve Round 1 if round_start fired right before round_announce_match_start
      if (
        currentRound &&
        completedRounds.length === 0 &&
        scores.ct === 0 &&
        scores.t === 0 &&
        demo.currentTick - currentRound.startTick <= tickRate * 4
      ) {
        currentRound.ctScoreBefore = 0;
        currentRound.tScoreBefore = 0;
        currentRound.ctScoreAfter = 0;
        currentRound.tScoreAfter = 0;
        warmupEntityFlag = false;
        return;
      }
      // Only discard pre-match warmup / knife round data when scores are still 0-0
      if (scores.ct === 0 && scores.t === 0 && completedRounds.length <= 1) {
        completedRounds = [];
        currentRound = null;
        warmupEntityFlag = false;
      }
    });

    demo.gameEvents.on('player_spawn', (ev) => {
      const spawner = resolvePlayerSlot(ev.userid, ev.player);
      source1SpawnEvents.push({
        tick: demo.currentTick,
        steamId64: spawner?.steamId64 ?? null,
      });
    });

    demo.gameEvents.on('round_start', () => {
      if (isWarmupActive()) {
        pendingWarmupStartTick = Math.max(0, demo.currentTick);
        return;
      }
      pendingWarmupStartTick = null;
      openNewRound({ startTick: Math.max(0, demo.currentTick) });
    });

    demo.gameEvents.on('round_freeze_end', () => {
      if (isWarmupActive()) return;
      const tickRate = getTickRate();
      if (!currentRound) {
        openNewRound({
          startTick: Math.max(0, demo.currentTick - Math.round(15 * tickRate)),
          freezeEndTick: Math.max(0, demo.currentTick),
        });
        return;
      }

      const freshRoster = syncGlobalRoster();
      currentRound.freezeEndTick = Math.max(currentRound.startTick, demo.currentTick);
      if (freshRoster.players.length > 0) {
        currentRound.players = freshRoster.players;
        currentRound.bySteamId = freshRoster.bySteamId;
        currentRound.byUserId = freshRoster.byUserId;
      }
    });

    demo.gameEvents.on('player_hurt', (ev) => {
      const attacker = resolvePlayerSlot(ev.attacker, ev.attackerEntity);
      const victim = resolvePlayerSlot(ev.userid, ev.player);
      if (!victim || !attacker || attacker.steamId64 === victim.steamId64) return;
      eventSeq += 1;
      const item: DemoParsedCombatEvent = {
        id: `ev-${eventSeq}`,
        kind: 'player_hurt',
        tick: demo.currentTick,
        liveElapsedSec: 0,
        actorSteamId64: attacker.steamId64,
        actorName: attacker.name,
        actorSlot: attacker.observerSlot,
        actorTeamSide: attacker.teamSide,
        victimSteamId64: victim.steamId64,
        victimName: victim.name,
        victimSlot: victim.observerSlot,
        victimTeamSide: victim.teamSide,
        weapon: ev.weapon || '',
        damage: typeof ev.dmg_health === 'number' ? ev.dmg_health : 0,
      };
      if (isWarmupActive()) {
        warmupBackupCombatEvents.push(item);
        return;
      }
      pushCombatEvent(item);
    });

    demo.gameEvents.on('player_death', (ev) => {
      const victim = resolvePlayerSlot(ev.userid, ev.player);
      const attacker = resolvePlayerSlot(ev.attacker, ev.attackerEntity);
      const assister =
        ev.assister || ev.assisterEntity
          ? resolvePlayerSlot(ev.assister, ev.assisterEntity)
          : null;
      const isFlashAssist = Boolean(ev.assistedflash);
      eventSeq += 1;
      const item: DemoParsedCombatEvent = {
        id: `ev-${eventSeq}`,
        kind: 'player_death',
        tick: demo.currentTick,
        liveElapsedSec: 0,
        actorSteamId64: attacker?.steamId64 ?? null,
        actorName: attacker?.name ?? null,
        actorSlot: attacker?.observerSlot ?? null,
        actorTeamSide: attacker?.teamSide ?? null,
        victimSteamId64: victim?.steamId64 ?? null,
        victimName: victim?.name ?? null,
        victimSlot: victim?.observerSlot ?? null,
        victimTeamSide: victim?.teamSide ?? null,
        weapon: ev.weapon || '',
        headshot: Boolean(ev.headshot),
        wallbang: (ev.penetrated ?? 0) > 0,
        throughSmoke: Boolean(ev.thrusmoke),
        noScope: Boolean(ev.noscope),
        attackerBlind: Boolean(ev.attackerblind),
        attackerInAir: Boolean((ev as { attackerinair?: unknown }).attackerinair),
        flashAssist: isFlashAssist,
        flashAssistSteamId64: isFlashAssist ? assister?.steamId64 ?? null : null,
        flashAssistName: isFlashAssist ? assister?.name ?? null : null,
        assisterSteamId64: assister?.steamId64 ?? null,
        assisterName: assister?.name ?? null,
        assisterTeamSide: assister?.teamSide ?? null,
      };
      if (isWarmupActive()) {
        warmupBackupCombatEvents.push(item);
        return;
      }
      killsCount += 1;
      pushCombatEvent(item);
    });

    demo.gameEvents.on('bomb_planted', (ev) => {
      const planter = resolvePlayerSlot(ev.userid, ev.player);
      eventSeq += 1;
      const item: DemoParsedCombatEvent = {
        id: `ev-${eventSeq}`,
        kind: 'bomb_planted',
        tick: demo.currentTick,
        liveElapsedSec: 0,
        actorSteamId64: planter?.steamId64 ?? null,
        actorName: planter?.name ?? null,
        actorSlot: planter?.observerSlot ?? null,
        actorTeamSide: planter?.teamSide ?? 'T',
        site: typeof ev.site === 'number' ? String(ev.site) : undefined,
      };
      if (isWarmupActive()) {
        warmupBackupCombatEvents.push(item);
        return;
      }
      pushCombatEvent(item);
    });

    demo.gameEvents.on('bomb_begindefuse', (ev) => {
      const defuser = resolvePlayerSlot(ev.userid, ev.player);
      eventSeq += 1;
      const item: DemoParsedCombatEvent = {
        id: `ev-${eventSeq}`,
        kind: 'bomb_begindefuse',
        tick: demo.currentTick,
        liveElapsedSec: 0,
        actorSteamId64: defuser?.steamId64 ?? null,
        actorName: defuser?.name ?? null,
        actorSlot: defuser?.observerSlot ?? null,
        actorTeamSide: defuser?.teamSide ?? 'CT',
        hasKit: Boolean(ev.haskit),
      };
      if (isWarmupActive()) {
        warmupBackupCombatEvents.push(item);
        return;
      }
      pushCombatEvent(item);
    });

    demo.gameEvents.on('bomb_defused', (ev) => {
      const defuser = resolvePlayerSlot(ev.userid, ev.player);
      eventSeq += 1;
      const item: DemoParsedCombatEvent = {
        id: `ev-${eventSeq}`,
        kind: 'bomb_defused',
        tick: demo.currentTick,
        liveElapsedSec: 0,
        actorSteamId64: defuser?.steamId64 ?? null,
        actorName: defuser?.name ?? null,
        actorSlot: defuser?.observerSlot ?? null,
        actorTeamSide: defuser?.teamSide ?? 'CT',
      };
      if (isWarmupActive()) {
        warmupBackupCombatEvents.push(item);
        return;
      }
      pushCombatEvent(item);
    });

    demo.gameEvents.on('bomb_exploded', (ev) => {
      const planter = resolvePlayerSlot(ev.userid, ev.player);
      eventSeq += 1;
      const item: DemoParsedCombatEvent = {
        id: `ev-${eventSeq}`,
        kind: 'bomb_exploded',
        tick: demo.currentTick,
        liveElapsedSec: 0,
        actorSteamId64: planter?.steamId64 ?? null,
        actorName: planter?.name ?? null,
        actorSlot: planter?.observerSlot ?? null,
        actorTeamSide: planter?.teamSide ?? 'T',
      };
      if (isWarmupActive()) {
        warmupBackupCombatEvents.push(item);
        return;
      }
      pushCombatEvent(item);
    });

    const recordUtilityDetonate = (
      kind: 'flashbang_detonate' | 'hegrenade_detonate',
      userid: number,
      playerEnt: ReturnType<typeof demo.entities.getByUserId>,
    ) => {
      const thrower = resolvePlayerSlot(userid, playerEnt);
      const utilItem: ParsedUtilityDetonation = {
        kind,
        tick: demo.currentTick,
        liveElapsedSec: 0,
        throwerSteamId64: thrower?.steamId64 ?? null,
        throwerName: thrower?.name ?? null,
        throwerSlot: thrower?.observerSlot ?? null,
        throwerTeamSide: thrower?.teamSide ?? null,
      };
      if (isWarmupActive()) {
        warmupBackupUtilityDetonations.push(utilItem);
        return;
      }
      globalUtilityDetonations.push(utilItem);
      if (currentRound) {
        const tickRate = getTickRate();
        const baseFreezeTick = currentRound.freezeEndTick ?? currentRound.startTick;
        currentRound.utilityDetonations.push({
          ...utilItem,
          liveElapsedSec: Number(((demo.currentTick - baseFreezeTick) / tickRate).toFixed(2)),
        });
      }
    };

    demo.gameEvents.on('flashbang_detonate', (ev) => {
      recordUtilityDetonate('flashbang_detonate', ev.userid, ev.player);
    });

    demo.gameEvents.on('hegrenade_detonate', (ev) => {
      recordUtilityDetonate('hegrenade_detonate', ev.userid, ev.player);
    });

    demo.gameEvents.on('round_end', (ev) => {
      if (isWarmupActive()) return;
      if (!currentRound) {
        const tickRate = getTickRate();
        openNewRound({
          startTick: Math.max(0, demo.currentTick - Math.round(45 * tickRate)),
          freezeEndTick: Math.max(0, demo.currentTick - Math.round(30 * tickRate)),
        });
      }
      if (!currentRound || currentRound.hasEnded) return;
      const winnerSide =
        resolveDemoRoundWinner(
          ev.reason ?? getSafeGameRulesState().roundWinReason,
          ev.winner,
        ) ?? teamNumberToSide(ev.winner);
      currentRound.winnerSide = winnerSide;
      currentRound.winReason = ev.message || undefined;
      currentRound.endTick = demo.currentTick;
      currentRound.hasEnded = true;
      currentRound.ctScoreAfter =
        currentRound.ctScoreBefore + (winnerSide === 'CT' ? 1 : 0);
      currentRound.tScoreAfter =
        currentRound.tScoreBefore + (winnerSide === 'T' ? 1 : 0);
    });

    demo.gameEvents.on('round_officially_ended', () => {
      if (isWarmupActive()) return;
      if (currentRound) {
        if (!currentRound.hasEnded) {
          currentRound.endTick = currentRound.endTick ?? demo.currentTick;
          currentRound.hasEnded = true;
        }
        const scores = getTeamScores();
        if (
          scores.ct + scores.t === currentRound.ctScoreBefore + currentRound.tScoreBefore + 1 ||
          currentRound.winnerSide === null
        ) {
          if (scores.ct >= currentRound.ctScoreBefore && scores.t >= currentRound.tScoreBefore) {
            currentRound.ctScoreAfter = scores.ct;
            currentRound.tScoreAfter = scores.t;
          }
        }
        currentRound.officiallyEndedTick = demo.currentTick;
        finalizeCurrentRound(false);
      }
      lastOfficialEndTick = demo.currentTick;
    });

    // 2. Multi-signal entity property change detection for GOTV demos with missed game events
    demo.entities.on('change', ({ entity, changes }) => {
      const serverClassName = entity.serverClass?.name || '';
      const tickRate = getTickRate();

      if (serverClassName === 'CCSGameRulesProxy') {
        for (const ch of changes) {
          if (ch.varName === 'm_bWarmupPeriod') {
            const nextWarmup = Boolean(ch.newValue);
            const prevWarmup = Boolean(ch.oldValue);
            warmupEntityFlag = nextWarmup;
            if (prevWarmup && !nextWarmup && !currentRound) {
              const scores = getTeamScores();
              if (scores.ct === 0 && scores.t === 0 && completedRounds.length <= 1) {
                completedRounds = [];
              }
              const startTick =
                pendingWarmupStartTick !== null &&
                demo.currentTick - pendingWarmupStartTick <= tickRate * 5
                  ? pendingWarmupStartTick
                  : demo.currentTick;
              pendingWarmupStartTick = null;
              openNewRound({ startTick });
            }
          } else if (ch.varName === 'm_bFreezePeriod' && !isWarmupActive()) {
            const isFreeze = Boolean(ch.newValue);
            const wasFreeze = Boolean(ch.oldValue);
            if (!wasFreeze && isFreeze) {
              // Entering freezetime: open round if none, or roll over if previous round already ran live
              if (!currentRound) {
                openNewRound({ startTick: demo.currentTick });
              } else if (
                currentRound.freezeEndTick !== null &&
                demo.currentTick - currentRound.freezeEndTick > tickRate * 5
              ) {
                openNewRound({ startTick: demo.currentTick });
              }
            } else if (wasFreeze && !isFreeze) {
              // Leaving freezetime (round_freeze_end backup)
              if (!currentRound) {
                openNewRound({
                  startTick: Math.max(0, demo.currentTick - Math.round(15 * tickRate)),
                  freezeEndTick: demo.currentTick,
                });
              } else if (currentRound.freezeEndTick === null) {
                currentRound.freezeEndTick = Math.max(currentRound.startTick, demo.currentTick);
                const freshRoster = syncGlobalRoster();
                if (freshRoster.players.length > 0) {
                  currentRound.players = freshRoster.players;
                  currentRound.bySteamId = freshRoster.bySteamId;
                  currentRound.byUserId = freshRoster.byUserId;
                }
              }
            }
          } else if (ch.varName === 'm_iRoundTime' && !isWarmupActive()) {
            const nextTime = typeof ch.newValue === 'number' ? ch.newValue : 0;
            if (!currentRound && nextTime >= 100 && nextTime <= 125) {
              openNewRound({
                startTick: Math.max(0, demo.currentTick - Math.round(15 * tickRate)),
                freezeEndTick: demo.currentTick,
              });
            } else if (currentRound && currentRound.freezeEndTick === null && nextTime === 115) {
              currentRound.freezeEndTick = Math.max(currentRound.startTick, demo.currentTick);
            }
          } else if (ch.varName === 'm_eRoundWinReason' && !isWarmupActive()) {
            const nextReason = typeof ch.newValue === 'number' ? ch.newValue : 0;
            if (nextReason > 0 && ch.oldValue !== ch.newValue && currentRound && !currentRound.hasEnded) {
              currentRound.endTick = currentRound.endTick ?? demo.currentTick;
              currentRound.hasEnded = true;
            }
          } else if (ch.varName === 'm_totalRoundsPlayed') {
            const nextTotal = typeof ch.newValue === 'number' ? ch.newValue : 0;
            const prevTotal =
              typeof ch.oldValue === 'number' ? ch.oldValue : lastObservedTotalRoundsPlayed;
            if (nextTotal > prevTotal) {
              lastObservedTotalRoundsPlayed = nextTotal;
              if (!isWarmupActive() && currentRound) {
                const scores = getTeamScores();
                if (scores.ct >= currentRound.ctScoreBefore && scores.t >= currentRound.tScoreBefore) {
                  currentRound.ctScoreAfter = scores.ct;
                  currentRound.tScoreAfter = scores.t;
                }
                if (
                  currentRound.hasEnded ||
                  (currentRound.freezeEndTick !== null &&
                    demo.currentTick - currentRound.freezeEndTick > tickRate * 3)
                ) {
                  currentRound.endTick = currentRound.endTick ?? demo.currentTick;
                  finalizeCurrentRound();
                  lastOfficialEndTick = demo.currentTick;
                }
              }
            }
          }
        }
      } else if (serverClassName === 'CCSTeam') {
        for (const ch of changes) {
          if (ch.varName !== 'm_scoreTotal') continue;
          const nextScore = typeof ch.newValue === 'number' ? ch.newValue : 0;
          const prevScore = typeof ch.oldValue === 'number' ? ch.oldValue : 0;
          if (nextScore <= prevScore) continue;

          let teamNum = 0;
          try {
            const matchedTeam = demo.teams.find((tm) => tm.index === entity.index);
            teamNum = matchedTeam
              ? matchedTeam.teamNumber
              : Number(entity.props?.DT_Team?.m_iTeamNum ?? 0);
          } catch {
            teamNum = 0;
          }
          const side = teamNumberToSide(teamNum);
          if (!side) continue;

          if (!currentRound && !isWarmupActive() && completedRounds.length > 0) {
            const last = completedRounds[completedRounds.length - 1];
            if (demo.currentTick - last.endTick <= tickRate * 8) {
              if (side === 'CT') {
                last.ctScoreAfter = Math.max(last.ctScoreAfter, nextScore);
                if (!last.winnerSide) last.winnerSide = 'CT';
              } else {
                last.tScoreAfter = Math.max(last.tScoreAfter, nextScore);
                if (!last.winnerSide) last.winnerSide = 'T';
              }
            }
          } else if (currentRound) {
            if (side === 'CT') {
              currentRound.ctScoreAfter = Math.max(currentRound.ctScoreAfter, nextScore);
            } else {
              currentRound.tScoreAfter = Math.max(currentRound.tScoreAfter, nextScore);
            }
            if (!currentRound.winnerSide) {
              currentRound.winnerSide = side;
            }
            currentRound.endTick = currentRound.endTick ?? demo.currentTick;
            currentRound.hasEnded = true;
          }
        }
      }
    });

    demo.on('tickend', (tick) => {
      if (!currentRound || currentRound.freezeEndTick === null || currentRound.hasEnded) return;
      const tickRate = getTickRate();
      if (currentRound.lastSampleTick >= 0 && tick - currentRound.lastSampleTick < tickRate) {
        return;
      }
      currentRound.lastSampleTick = tick;

      const positionsBySteamId: DemoPlayerPositionSample['positionsBySteamId'] = {};
      for (const p of demo.players) {
        if (safePlayerIsHltv(p)) continue;
        const side = teamNumberToSide(p.teamNumber);
        if (!side) continue;
        try {
          const steamId64 = safePlayerSteamId64(p);
          const pos = p.position;
          const weapons = safePlayerWeapons(p);
          positionsBySteamId[steamId64] = {
            teamSide: side,
            pos: { x: pos.x, y: pos.y, z: pos.z },
            hasAwp: weapons.some((w) => (w?.itemName || '').toLowerCase().includes('awp')),
            hasUtility: weapons.some((w) => {
              const n = (w?.itemName || '').toLowerCase();
              return (
                n.includes('flash') ||
                n.includes('smoke') ||
                n.includes('hegrenade') ||
                n.includes('molotov') ||
                n.includes('incgrenade')
              );
            }),
            isAlive: Boolean(p.isAlive && p.health > 0),
          };
        } catch {
          // Ignore transient entity baseline errors during tick sampling
        }
      }
      currentRound.positionSamples.push({
        liveElapsedSec: Number(((tick - currentRound.freezeEndTick) / tickRate).toFixed(2)),
        tick,
        positionsBySteamId,
      });
    });

    demo.on('progress', (fraction) => {
      const pct = Math.min(94, Math.max(5, Math.round(5 + fraction * 89)));
      if (pct >= lastReportedPct + 4) {
        lastReportedPct = pct;
        onProgress?.(pct, `Parsing ticks (${pct}%)...`);
      }
    });

    demo.on('warning', (warningEvent) => {
      if (warningEvent?.message) {
        appendWarning(warningEvent.message);
      }
    });

    demo.on('error', (err) => {
      // Captured so EventEmitter does not throw an uncaught 'error'; finalized in demo.on('end')
      emittedError = err instanceof Error ? err : new Error(String(err));
    });

    demo.on('end', (ev) => {
      if (settled) return;
      settled = true;

      finalizeCurrentRound(true);

      const tickRate = getTickRate();
      const totalTicks = Math.max(demo.currentTick, header.playbackTicks || 0);

      // Stuck-warmup recovery for DM-preset Source 1 demos where m_bWarmupPeriod never flipped false
      if (
        completedRounds.length === 0 &&
        globalCombatEvents.length === 0 &&
        !sawSource1MatchStart &&
        warmupBackupCombatEvents.length > 0
      ) {
        globalCombatEvents.push(...warmupBackupCombatEvents);
        globalUtilityDetonations.push(...warmupBackupUtilityDetonations);
        killsCount = globalCombatEvents.filter((e) => e.kind === 'player_death').length;
      }

      // 3. Engine resets first (spawn waves), then action-gap fallback if round boundaries were missing
      if (completedRounds.length === 0 && (killsCount > 0 || globalCombatEvents.length > 0)) {
        const sortedSpawns = [...source1SpawnEvents].sort((a, b) => a.tick - b.tick);
        const waveWin = Math.max(1, Math.round(1.8 * tickRate));
        const minWaveGap = Math.max(1, Math.round(12 * tickRate));
        const waveThreshold = Math.max(4, Math.min(6, Math.round(Math.max(globalPlayersBySteamId.size, 6) * 0.6)));
        const waveBounds: Array<{ tick: number }> = [];
        let lastWave = -minWaveGap;
        for (let i = 0; i < sortedSpawns.length; i++) {
          const sTick = sortedSpawns[i].tick;
          if (sTick - lastWave < minWaveGap) continue;
          const seen = new Set<string>();
          let cnt = 0;
          let j = i;
          while (j < sortedSpawns.length && sortedSpawns[j].tick - sTick <= waveWin) {
            cnt += 1;
            if (sortedSpawns[j].steamId64) seen.add(sortedSpawns[j].steamId64!);
            j += 1;
          }
          if ((seen.size > 0 ? seen.size : cnt) >= waveThreshold) {
            waveBounds.push({ tick: sTick });
            lastWave = sTick;
            i = j - 1;
          }
        }

        const engineRounds = reconstructRoundsFromEngineBoundaries({
          boundaryTicks: waveBounds,
          combatEvents: globalCombatEvents,
          utilityDetonations: globalUtilityDetonations,
          knownPlayers: Array.from(globalPlayersBySteamId.values()),
          tickRate,
          maxTick: totalTicks,
        });

        if (engineRounds.length >= 2) {
          completedRounds = engineRounds;
          appendWarning(
            `Round boundary events were absent; reconstructed ${engineRounds.length} rounds from engine reset signals.`,
          );
        } else {
          const reconstructed = groupCombatEventsIntoFallbackRounds({
            combatEvents: globalCombatEvents,
            utilityDetonations: globalUtilityDetonations,
            knownPlayers: Array.from(globalPlayersBySteamId.values()),
            tickRate,
            maxTick: totalTicks,
          });
          if (reconstructed.length > 0) {
            completedRounds = reconstructed;
            appendWarning(
              `Round boundary events were absent; reconstructed ${reconstructed.length} rounds from combat clusters (>25s gap rule).`,
            );
          }
        }
      }

      const endErr = ev.error ?? emittedError;
      if (endErr) {
        const hasCapturedData =
          completedRounds.length > 0 || killsCount > 0 || globalCombatEvents.length > 0;
        if (!hasCapturedData) {
          reject(endErr);
          return;
        }
        console.warn('[StageX Demo Analyser] Non-fatal demo parse warning:', endErr.message);
        appendWarning(`Partial parse warning: ${endErr.message}`);
      } else if (ev.incomplete && completedRounds.length > 0) {
        appendWarning('Demo recording ended early before Stop packet; recovered available rounds.');
      }

      onProgress?.(96, 'Building Smart Director camera timeline...');
      try {
        const timeline = buildDirectorTimelineFromParsedRounds({
          fileName: originalFileName || path.basename(demoPath),
          mapName: header.mapName || demo.header?.mapName || 'de_mirage',
          tickRate,
          totalTicks,
          rounds: completedRounds,
          rawEventsCount,
          killsCount,
          parserWarning,
        });
        onProgress?.(
          100,
          `Timeline ready (${timeline.totalRounds} rounds · ${timeline.killsCount ?? 0} kills · ${timeline.totalCuts} cuts)`,
        );
        resolve(timeline);
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });

    try {
      demo.parse(demoBuffer);
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}
