/**
 * StageX Dual-Engine CS:GO (Source 1 HL2DEMO) & CS2 (Source 2 PBDEMS2) Demo Parser.
 *
 * Implements:
 * - Header & format detection (`HL2DEMO` vs `PBDEMS2`)
 * - Zero-allocation BitReader frame loop + Snappy decompression
 * - Protobuf message decoding (`demo.proto`, `netmessages.proto`, `gameevents.proto`, `cstrike15_usermessages.proto`)
 * - StringTables (`userinfo`, `instancebaseline`)
 * - Source 1 `SendTables` / `DataTables` + `svc_PacketEntities`
 * - Source 2 `CSVCMsg_FlattenedSerializer` + canonical Huffman `CFieldPath` + `CSVCMsg_PacketEntities`
 * - Game events + CS2 sub-tick offsets
 * - Hybrid full-match telemetry & economy enrichment via `@laihoe/demoparser2` / `demofile` when parsing real Valve GOTV demos
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { DemoFile as DemoFileClass } from 'demofile';
import type {
  DemoCombatEventRecord,
  DemoEngineKind,
  DemoMatchMetadata,
  DemoParserDiagnostics,
  DemoPlayerTelemetryFrame,
  DemoRoundEconomySummary,
  DemoRoundSummary,
  DemoUtilityAndBombEvent,
  DemoUtilityBombEventKind,
  ParsedDemoMatchReport,
} from '../../src/types/demoParser';
import type { TeamSide, WorldVec3 } from '../../src/types/stagex';
import { BitReader, uncompressSnappy } from './bitReader';
import { GameEventDecoder, extractSubtickOffset, hitgroupToLabel } from './gameEvents';
import {
  DemoProtoCommand,
  Source1DemoCommand,
  SvcMessageId,
  decodeCDemoClassInfo,
  decodeCDemoFileHeader,
  decodeCDemoFileInfo,
  decodeCDemoPacket,
  decodeCSVCMsgPacketEntities,
  decodeCSVCMsgServerInfo,
  decodeCsUserMessage,
  decodePacketMessages,
  decodeProtobufFields,
} from './protobufDecoder';
import { Source1EntityTracker, isTrackedEntityClass } from './source1Entities';
import { Source2EntityTracker } from './source2Entities';
import { StringTableManager } from './stringTables';
import {
  calculateHalfTimeScore,
  computePlayerMatchStats,
  type RosterSeedPlayer,
} from './statsCalculator';
import {
  NativeRoundAccumulator,
  normalizeDemoTeamSide,
  reconstructRoundsAndWarmup,
  resolveDemoRoundWinReasonLabel,
  resolveDemoRoundWinner,
  sortDemoEventsChronologically,
  type EngineResetSignals,
  type WarmupBoundarySignals,
} from './roundReconstructor';

const TEXT_DECODER = new TextDecoder('utf-8', { fatal: false });
const SOURCE1_HEADER_SIZE = 1072;
const SOURCE2_HEADER_SIZE = 16;

const require = createRequire(import.meta.url);

type DemofileModule = { DemoFile: typeof DemoFileClass };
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

export interface DetectedDemoHeader {
  engine: DemoEngineKind;
  magic: 'HL2DEMO' | 'PBDEMS2';
  demoProtocol: number;
  networkProtocol: number;
  serverName: string;
  clientName: string;
  mapName: string;
  gameDirectory: string;
  playbackTimeSec: number;
  totalTicks: number;
  playbackFrames: number;
  serverTickrate: number;
  fileinfoOffset?: number;
}

export interface DemoParseOptions {
  fileName?: string;
  telemetryStep?: number;
  includeTelemetry?: boolean;
  maxTelemetryFrames?: number;
  onProgress?: (progressPct: number, stageLabel: string) => void;
}

function readFixedAscii(buf: Uint8Array, offset: number, length: number): string {
  const end = Math.min(buf.length, offset + length);
  let zero = offset;
  while (zero < end && buf[zero] !== 0) zero += 1;
  return TEXT_DECODER.decode(buf.subarray(offset, zero)).trim();
}

function teamNumberToSide(raw: unknown): TeamSide | 'SPEC' {
  return normalizeDemoTeamSide(raw);
}

function cleanWeaponName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^weapon_/i, '').toLowerCase();
}

function roundWinReasonLabel(raw: unknown): string {
  return resolveDemoRoundWinReasonLabel(raw);
}

function roundWinReasonWinner(raw: unknown, winnerField: unknown): TeamSide | null {
  return resolveDemoRoundWinner(raw, winnerField);
}

/**
 * Inspects demo header bytes to route `HL2DEMO` (Source 1) or `PBDEMS2` (Source 2).
 */
export function detectDemoHeader(buf: Uint8Array): DetectedDemoHeader {
  if (buf.length < 16) {
    throw new Error('Demo file too small (< 16 bytes) to identify HL2DEMO or PBDEMS2 header.');
  }
  const magic = readFixedAscii(buf, 0, 8);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  if (magic === 'HL2DEMO') {
    if (buf.length < SOURCE1_HEADER_SIZE) {
      throw new Error('Source 1 HL2DEMO header truncated (< 1072 bytes).');
    }
    const demoProtocol = dv.getInt32(8, true);
    const networkProtocol = dv.getInt32(12, true);
    const serverName = readFixedAscii(buf, 16, 260);
    const clientName = readFixedAscii(buf, 276, 260);
    const mapName = readFixedAscii(buf, 536, 260) || 'unknown_map';
    const gameDirectory = readFixedAscii(buf, 796, 260);
    const playbackTimeSec = Math.max(0, dv.getFloat32(1056, true) || 0);
    const totalTicks = Math.max(0, dv.getInt32(1060, true) || 0);
    const playbackFrames = Math.max(0, dv.getInt32(1064, true) || 0);
    let serverTickrate = 64;
    if (playbackTimeSec > 0 && totalTicks > 0) {
      const approx = Math.round(totalTicks / playbackTimeSec);
      serverTickrate = approx >= 96 ? 128 : approx >= 48 ? 64 : Math.max(1, approx);
    }
    return {
      engine: 'SOURCE1',
      magic: 'HL2DEMO',
      demoProtocol,
      networkProtocol,
      serverName,
      clientName,
      mapName,
      gameDirectory,
      playbackTimeSec: Number(playbackTimeSec.toFixed(2)),
      totalTicks,
      playbackFrames,
      serverTickrate,
    };
  }

  if (magic === 'PBDEMS2') {
    const fileinfoOffset = dv.getUint32(8, true);
    let mapName = 'unknown_map';
    let serverName = '';
    let clientName = '';
    let gameDirectory = 'csgo';
    let networkProtocol = 0;
    let playbackTimeSec = 0;
    let totalTicks = 0;
    let playbackFrames = 0;

    // Scan early VarInt frames for DEM_FileHeader (1) and optional DEM_FileInfo (2) at fileinfoOffset
    let pos = SOURCE2_HEADER_SIZE;
    const readVarIntAt = (): number | null => {
      let res = 0;
      let shift = 0;
      for (let i = 0; i < 5 && pos < buf.length; i += 1) {
        const b = buf[pos++];
        res |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) return res >>> 0;
        shift += 7;
      }
      return null;
    };

    for (let i = 0; i < 16 && pos < buf.length; i += 1) {
      const rawCmd = readVarIntAt();
      const tick = readVarIntAt();
      const size = readVarIntAt();
      if (rawCmd === null || tick === null || size === null) break;
      const isCompressed = (rawCmd & DemoProtoCommand.DEM_IsCompressed) !== 0;
      const cmd = rawCmd & ~DemoProtoCommand.DEM_IsCompressed;
      const end = Math.min(buf.length, pos + size);
      let frameBytes = buf.subarray(pos, end);
      pos = end;
      if (isCompressed && frameBytes.length > 0) {
        try {
          frameBytes = uncompressSnappy(frameBytes);
        } catch {
          // ignore
        }
      }
      if (cmd === DemoProtoCommand.DEM_FileHeader) {
        const hdr = decodeCDemoFileHeader(frameBytes);
        if (hdr.mapName) mapName = hdr.mapName;
        if (hdr.serverName) serverName = hdr.serverName;
        if (hdr.clientName) clientName = hdr.clientName;
        if (hdr.gameDirectory) gameDirectory = hdr.gameDirectory;
        networkProtocol = hdr.networkProtocol;
        break;
      }
    }

    if (fileinfoOffset > SOURCE2_HEADER_SIZE && fileinfoOffset < buf.length) {
      pos = fileinfoOffset;
      const rawCmd = readVarIntAt();
      readVarIntAt(); // tick
      const size = readVarIntAt();
      if (rawCmd !== null && size !== null && (rawCmd & ~DemoProtoCommand.DEM_IsCompressed) === DemoProtoCommand.DEM_FileInfo) {
        let infoBytes = buf.subarray(pos, Math.min(buf.length, pos + size));
        if ((rawCmd & DemoProtoCommand.DEM_IsCompressed) !== 0) {
          try {
            infoBytes = uncompressSnappy(infoBytes);
          } catch {
            // ignore
          }
        }
        const info = decodeCDemoFileInfo(infoBytes);
        playbackTimeSec = Number(Math.max(0, info.playbackTime).toFixed(2));
        totalTicks = Math.max(0, info.playbackTicks);
        playbackFrames = Math.max(0, info.playbackFrames);
      }
    }

    return {
      engine: 'SOURCE2',
      magic: 'PBDEMS2',
      demoProtocol: 2,
      networkProtocol,
      serverName,
      clientName,
      mapName,
      gameDirectory,
      playbackTimeSec,
      totalTicks,
      playbackFrames,
      serverTickrate: 64,
      fileinfoOffset,
    };
  }

  throw new Error(`Unsupported .dem magic header "${magic || 'UNKNOWN'}". Expected HL2DEMO or PBDEMS2.`);
}

function buildReportFromDecodedLayers(params: {
  header: DetectedDemoHeader;
  fileName: string;
  stringTables: StringTableManager;
  gameEvents: GameEventDecoder;
  telemetryFrames: DemoPlayerTelemetryFrame[];
  entityTrackerStats: {
    sendTablesCount: number;
    flattenedSerializersCount: number;
    fieldPathOpsDecoded: number;
    entityUpdatesCount: number;
    trackedEntityClasses: Record<string, number>;
  };
  frameDiagnostics: {
    framesDecoded: number;
    packetsDecoded: number;
    compressedPackets: number;
    bitsRead: number;
  };
  nativeBackendUsed: DemoParserDiagnostics['nativeBackendUsed'];
  lastTickSeen: number;
}): ParsedDemoMatchReport {
  const {
    header,
    fileName,
    stringTables,
    gameEvents,
    telemetryFrames,
    entityTrackerStats,
    frameDiagnostics,
    nativeBackendUsed,
    lastTickSeen,
  } = params;

  const tickRate = header.serverTickrate > 0 ? header.serverTickrate : 64;
  const userByUserId = new Map<number, { steamId64: string; name: string; isBot: boolean }>();
  const rosterSeeds: RosterSeedPlayer[] = [];

  for (const u of stringTables.userInfoBySlot.values()) {
    userByUserId.set(u.userId, { steamId64: u.steamId64, name: u.name, isBot: u.isBot });
    if (!u.isHltv) {
      rosterSeeds.push({
        steamId64: u.steamId64,
        name: u.name,
        isBot: u.isBot,
        team: 'SPEC',
      });
    }
  }

  const resolvePlayerRef = (
    keys: Record<string, unknown>,
    prefix: 'userid' | 'attacker' | 'assister' | 'victim',
  ): { steamId64: string | null; name: string | null } => {
    const steamCandidates = [
      keys[`${prefix}_steamid`],
      keys[`${prefix}SteamId64`],
      prefix === 'userid' ? keys.steamid : undefined,
    ];
    for (const sc of steamCandidates) {
      if (typeof sc === 'string' && sc.trim() && sc.trim() !== '0') {
        const clean = sc.trim();
        const known = stringTables.userInfoBySteamId.get(clean);
        return {
          steamId64: clean,
          name:
            (typeof keys[`${prefix}_name`] === 'string' ? (keys[`${prefix}_name`] as string) : null) ??
            known?.name ??
            null,
        };
      }
      if (typeof sc === 'bigint' && sc > 0n) {
        const s = String(sc);
        return { steamId64: s, name: stringTables.userInfoBySteamId.get(s)?.name ?? null };
      }
    }

    const uidRaw = keys[prefix];
    if (typeof uidRaw === 'number' && Number.isFinite(uidRaw) && uidRaw > 0) {
      const info = userByUserId.get(uidRaw);
      if (info) {
        return { steamId64: info.steamId64, name: info.name };
      }
      return { steamId64: `UID_${uidRaw}`, name: `Player_${uidRaw}` };
    }

    return { steamId64: null, name: null };
  };

  // Reconstruct rounds & events chronologically
  const sortedEvents = sortDemoEventsChronologically(
    gameEvents.events,
    (item) => item.tick,
    (item) => item.event.eventName,
  );
  const combatEvents: DemoCombatEventRecord[] = [];
  const utilityAndBombEvents: DemoUtilityAndBombEvent[] = [];

  const warmupSignals: WarmupBoundarySignals = {
    warmupAnnounceTicks: [],
    matchStartTicks: [],
    eventWarmupFlags: [],
  };
  const engineSignals: EngineResetSignals = {
    totalRoundsPlayedTransitions: [],
    freezePeriodTransitions: [],
    teamScoreSnapshots: [],
    playerSpawns: [],
  };
  const observedPlayerTeams = new Map<string, TeamSide | 'SPEC'>();

  let sawMatchStart = false;
  let sawWarmupTrue = false;
  let sawWarmupFalse = false;
  for (const item of sortedEvents) {
    if (item.event.eventName === 'round_announce_match_start') sawMatchStart = true;
    if (item.event.keys.is_warmup_period === true) sawWarmupTrue = true;
    if (item.event.keys.is_warmup_period === false) sawWarmupFalse = true;
  }

  const accumulator = new NativeRoundAccumulator({
    tickRate,
    hasAuthenticWarmupTransition: sawMatchStart || (sawWarmupTrue && sawWarmupFalse),
  });

  for (const item of sortedEvents) {
    const { tick, subtickOffset, event } = item;
    const name = event.eventName;
    const keys = event.keys;

    const eventWarmupFlag =
      typeof keys.is_warmup_period === 'boolean' ? keys.is_warmup_period : undefined;
    const totalRoundsPlayed =
      keys.total_rounds_played !== undefined && Number.isFinite(Number(keys.total_rounds_played))
        ? Number(keys.total_rounds_played)
        : null;

    if (eventWarmupFlag !== undefined) {
      warmupSignals.eventWarmupFlags.push({
        tick,
        isWarmup: eventWarmupFlag,
        totalRoundsPlayed,
      });
    }
    if (totalRoundsPlayed !== null) {
      engineSignals.totalRoundsPlayedTransitions.push({
        tick,
        value: totalRoundsPlayed,
      });
    }

    if (name === 'round_announce_warmup') {
      warmupSignals.warmupAnnounceTicks.push(tick);
      continue;
    }
    if (name === 'round_announce_match_start') {
      warmupSignals.matchStartTicks.push(tick);
      accumulator.handleMatchStart(tick, totalRoundsPlayed);
      continue;
    }

    if (name === 'player_spawn') {
      const spawner = resolvePlayerRef(keys, 'userid');
      const side = teamNumberToSide(keys.teamnum ?? keys.team_num ?? keys.team);
      if (spawner.steamId64 && side !== 'SPEC') observedPlayerTeams.set(spawner.steamId64, side);
      engineSignals.playerSpawns.push({
        tick,
        steamId64: spawner.steamId64,
        team: side,
      });
      continue;
    }

    if (name === 'round_start') {
      accumulator.handleRoundStart(
        tick,
        {
          ctEquipmentValue: Number(keys.ct_equip_value ?? 0) || 0,
          tEquipmentValue: Number(keys.t_equip_value ?? 0) || 0,
          ctCashSpent: Number(keys.ct_cash_spent ?? 0) || 0,
          tCashSpent: Number(keys.t_cash_spent ?? 0) || 0,
        },
        eventWarmupFlag,
        totalRoundsPlayed,
      );
      continue;
    }

    if (name === 'round_freeze_end') {
      accumulator.handleRoundFreezeEnd(
        tick,
        {
          ctEquipmentValue: Number(keys.ct_equip_value ?? 0) || 0,
          tEquipmentValue: Number(keys.t_equip_value ?? 0) || 0,
          ctCashSpent: Number(keys.ct_cash_spent ?? 0) || 0,
          tCashSpent: Number(keys.t_cash_spent ?? 0) || 0,
        },
        eventWarmupFlag,
        totalRoundsPlayed,
      );
      continue;
    }

    if (name === 'round_end') {
      accumulator.handleRoundEnd(tick, keys.reason, keys.winner, eventWarmupFlag, totalRoundsPlayed);
      continue;
    }

    if (name === 'round_officially_ended') {
      accumulator.handleRoundOfficiallyEnded(tick, eventWarmupFlag, totalRoundsPlayed);
      continue;
    }

    const isMajorAction = name !== 'weapon_fire' && name !== 'player_blind';
    const roundNumber = accumulator.resolveRoundNumberForAction(
      tick,
      isMajorAction,
      eventWarmupFlag,
      totalRoundsPlayed,
    );

    if (name === 'player_death') {
      const attacker = resolvePlayerRef(keys, 'attacker');
      const victim = resolvePlayerRef(keys, 'userid');
      const assister = resolvePlayerRef(keys, 'assister');
      combatEvents.push({
        tick,
        subtickOffset,
        roundNumber,
        kind: 'kill',
        attackerSteamId64: attacker.steamId64,
        attackerName: attacker.name,
        victimSteamId64: victim.steamId64,
        victimName: victim.name,
        assisterSteamId64: assister.steamId64,
        assisterName: assister.name,
        weapon: cleanWeaponName(keys.weapon),
        damage: Number(keys.dmg_health ?? 100) || 100,
        headshot: Boolean(keys.headshot),
        wallbangCount: Number(keys.penetrated ?? 0) || 0,
        throughSmoke: Boolean(keys.thrusmoke),
        blind: Boolean(keys.attackerblind),
        noScope: Boolean(keys.noscope),
        flashAssist: Boolean(keys.assistedflash),
        attackerInAir: Boolean(keys.attackerinair),
        hitgroup: hitgroupToLabel(keys.hitgroup),
      });
    } else if (name === 'player_hurt') {
      const attacker = resolvePlayerRef(keys, 'attacker');
      const victim = resolvePlayerRef(keys, 'userid');
      combatEvents.push({
        tick,
        subtickOffset,
        roundNumber,
        kind: 'damage',
        attackerSteamId64: attacker.steamId64,
        attackerName: attacker.name,
        victimSteamId64: victim.steamId64,
        victimName: victim.name,
        assisterSteamId64: null,
        assisterName: null,
        weapon: cleanWeaponName(keys.weapon),
        damage: Math.max(0, Number(keys.dmg_health ?? 0) || 0),
        headshot: Number(keys.hitgroup) === 1 || String(keys.hitgroup).toLowerCase() === 'head',
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: hitgroupToLabel(keys.hitgroup),
      });
    } else if (name === 'weapon_fire') {
      const actor = resolvePlayerRef(keys, 'userid');
      combatEvents.push({
        tick,
        subtickOffset,
        roundNumber,
        kind: 'weapon_fire',
        attackerSteamId64: actor.steamId64,
        attackerName: actor.name,
        victimSteamId64: null,
        victimName: null,
        assisterSteamId64: null,
        assisterName: null,
        weapon: cleanWeaponName(keys.weapon),
        damage: 0,
        headshot: false,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'generic',
      });
    } else if (
      name === 'grenade_thrown' ||
      name === 'smokegrenade_detonate' ||
      name === 'flashbang_detonate' ||
      name === 'hegrenade_detonate' ||
      name === 'molotov_detonate' ||
      name === 'inferno_startburn' ||
      name === 'player_blind' ||
      name === 'bomb_planted' ||
      name === 'bomb_begindefuse' ||
      name === 'bomb_defused' ||
      name === 'bomb_exploded'
    ) {
      const actor = resolvePlayerRef(keys, name === 'player_blind' ? 'attacker' : 'userid');
      const victim = name === 'player_blind' ? resolvePlayerRef(keys, 'userid') : null;
      let kind: DemoUtilityBombEventKind = 'he_detonate';

      if (name === 'grenade_thrown') {
        const w = cleanWeaponName(keys.weapon);
        if (w.includes('smoke')) kind = 'smoke_throw';
        else if (w.includes('flash')) kind = 'flash_throw';
        else if (w.includes('molotov') || w.includes('inc')) kind = 'molotov_throw';
        else kind = 'he_throw';
      } else if (name === 'smokegrenade_detonate') kind = 'smoke_detonate';
      else if (name === 'flashbang_detonate') kind = 'flash_detonate';
      else if (name === 'hegrenade_detonate') kind = 'he_detonate';
      else if (name === 'molotov_detonate' || name === 'inferno_startburn') kind = 'molotov_detonate';
      else if (name === 'player_blind') kind = 'player_blind';
      else if (name === 'bomb_planted') kind = 'bomb_plant';
      else if (name === 'bomb_begindefuse') kind = 'bomb_begin_defuse';
      else if (name === 'bomb_defused') kind = 'bomb_defuse';
      else if (name === 'bomb_exploded') kind = 'bomb_explode';

      const pos: WorldVec3 | null =
        typeof keys.x === 'number' && typeof keys.y === 'number'
          ? {
              x: Number((keys.x as number).toFixed(2)),
              y: Number((keys.y as number).toFixed(2)),
              z: Number((typeof keys.z === 'number' ? keys.z : 0).toFixed(2)),
            }
          : null;

      utilityAndBombEvents.push({
        tick,
        subtickOffset,
        roundNumber,
        kind,
        actorSteamId64: actor.steamId64,
        actorName: actor.name,
        ...(victim ? { victimSteamId64: victim.steamId64, victimName: victim.name } : {}),
        ...(pos ? { position: pos } : {}),
        ...(name === 'player_blind'
          ? { blindDurationSec: Number(Number(keys.blind_duration ?? 0).toFixed(2)) }
          : {}),
        ...(keys.site !== undefined ? { site: String(keys.site) } : {}),
        ...(keys.haskit !== undefined ? { hasKit: Boolean(keys.haskit) } : {}),
      });
    }
  }

  const nativeRounds = accumulator.finish(lastTickSeen);

  // Enrich roster teams from telemetry or player_spawn events if available
  const teamBySteamId = new Map<string, TeamSide | 'SPEC'>();
  for (const [sid, team] of observedPlayerTeams.entries()) {
    if (team !== 'SPEC') teamBySteamId.set(sid, team);
  }
  for (const frame of telemetryFrames) {
    if (frame.team !== 'SPEC') {
      teamBySteamId.set(frame.steamId64, frame.team);
    }
  }
  const enrichedRoster = rosterSeeds.map((r) => ({
    ...r,
    team: teamBySteamId.get(r.steamId64) ?? r.team,
  }));

  const totalTicks = Math.max(header.totalTicks, lastTickSeen);
  const reconstructed = reconstructRoundsAndWarmup({
    tickRate,
    maxTick: totalTicks,
    roster: enrichedRoster,
    nativeRounds,
    combatEvents,
    utilityAndBombEvents,
    warmupSignals,
    engineSignals,
  });

  const rounds = reconstructed.rounds;
  const finalCombatEvents = reconstructed.combatEvents;
  const finalUtilityEvents = reconstructed.utilityAndBombEvents;
  const ctScore = reconstructed.ctScore;
  const tScore = reconstructed.tScore;

  const players = computePlayerMatchStats({
    roster: enrichedRoster,
    rounds,
    combatEvents: finalCombatEvents,
    utilityAndBombEvents: finalUtilityEvents,
    tickRate,
  });

  const durationSec =
    header.playbackTimeSec > 0
      ? header.playbackTimeSec
      : Number((totalTicks / tickRate).toFixed(2));

  return {
    version: 1,
    matchMetadata: {
      engine: header.engine,
      magic: header.magic,
      fileName,
      mapName: header.mapName,
      serverName: header.serverName || undefined,
      clientName: header.clientName || undefined,
      gameDirectory: header.gameDirectory || undefined,
      serverTickrate: tickRate,
      playbackTimeSec: header.playbackTimeSec || durationSec,
      durationSec,
      totalTicks,
      ctScore,
      tScore,
      halfTimeScore: calculateHalfTimeScore(rounds),
      ...(reconstructed.reconstructionNotice
        ? { reconstructionNotice: reconstructed.reconstructionNotice }
        : {}),
      parsedAt: new Date().toISOString(),
    },
    players,
    rounds,
    playerTelemetry: telemetryFrames,
    combatEvents: finalCombatEvents,
    utilityAndBombEvents: finalUtilityEvents,
    diagnostics: {
      framesDecoded: frameDiagnostics.framesDecoded,
      packetsDecoded: frameDiagnostics.packetsDecoded,
      compressedPackets: frameDiagnostics.compressedPackets,
      bitsRead: frameDiagnostics.bitsRead,
      stringTablesFound: stringTables.tableNames,
      userInfoCount: stringTables.userInfoBySlot.size,
      instanceBaselineCount: stringTables.instanceBaselines.size,
      sendTablesCount: entityTrackerStats.sendTablesCount,
      flattenedSerializersCount: entityTrackerStats.flattenedSerializersCount,
      fieldPathOpsDecoded: entityTrackerStats.fieldPathOpsDecoded,
      entityUpdatesCount: entityTrackerStats.entityUpdatesCount,
      gameEventDescriptorsCount: gameEvents.descriptorsById.size,
      gameEventsDecoded: gameEvents.events.length,
      subtickSamplesExtracted: gameEvents.subtickSamplesExtracted,
      trackedEntityClasses: entityTrackerStats.trackedEntityClasses,
      nativeBackendUsed,
    },
  };
}

/**
 * Pure TypeScript Source 1 (`HL2DEMO`) binary parser.
 */
export function parseSource1DemoBuffer(
  buf: Uint8Array,
  options: DemoParseOptions = {},
): ParsedDemoMatchReport {
  const header = detectDemoHeader(buf);
  if (header.engine !== 'SOURCE1') {
    throw new Error(`Expected HL2DEMO Source 1 header, got ${header.magic}`);
  }

  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = SOURCE1_HEADER_SIZE;

  const stringTables = new StringTableManager();
  const entities = new Source1EntityTracker();
  const gameEvents = new GameEventDecoder();
  const telemetryFrames: DemoPlayerTelemetryFrame[] = [];
  const telemetryStep = Math.max(1, options.telemetryStep ?? 1);
  const includeTelemetry = options.includeTelemetry ?? true;
  const maxTelemetryFrames = options.maxTelemetryFrames ?? 100000;

  let framesDecoded = 0;
  let packetsDecoded = 0;
  let bitsRead = SOURCE1_HEADER_SIZE * 8;
  let lastTickSeen = 0;

  while (pos + 6 <= buf.length) {
    const cmd = buf[pos++];
    const tick = dv.getInt32(pos, true);
    pos += 4;
    if (tick >= 0 && tick > lastTickSeen) lastTickSeen = tick;
    const _playerSlot = buf[pos++];
    framesDecoded += 1;

    if (cmd === Source1DemoCommand.dem_stop) {
      break;
    }
    if (cmd === Source1DemoCommand.dem_synctick) {
      continue;
    }

    if (cmd === Source1DemoCommand.dem_signon || cmd === Source1DemoCommand.dem_packet) {
      // 160-byte cmdinfo + 8-byte seqIn/seqOut
      if (pos + 168 + 4 > buf.length) break;
      pos += 168;
      const chunkSize = dv.getUint32(pos, true);
      pos += 4;
      if (chunkSize > buf.length - pos) break;
      const chunk = buf.subarray(pos, pos + chunkSize);
      pos += chunkSize;
      packetsDecoded += 1;
      bitsRead += chunkSize * 8;

      const subMessages = decodePacketMessages(chunk, 'SOURCE1');
      for (const sub of subMessages) {
        if (sub.msgType === SvcMessageId.svc_ServerInfo) {
          const info = decodeCSVCMsgServerInfo(sub.payload);
          if (info.tickInterval > 0) {
            header.serverTickrate = Math.round(1 / info.tickInterval);
          }
          if (info.mapName) header.mapName = info.mapName;
        } else if (sub.msgType === SvcMessageId.svc_CreateStringTable) {
          stringTables.ingestCreateStringTable(sub.payload);
        } else if (sub.msgType === SvcMessageId.svc_UpdateStringTable) {
          stringTables.ingestUpdateStringTable(sub.payload);
        } else if (sub.msgType === SvcMessageId.svc_GameEventList) {
          gameEvents.ingestGameEventList(sub.payload);
        } else if (sub.msgType === SvcMessageId.svc_GameEvent) {
          gameEvents.ingestGameEvent(tick, sub.payload);
        } else if (sub.msgType === SvcMessageId.svc_UserMessage) {
          const reader = new BitReader(sub.payload);
          if (reader.bitsRemaining >= 8) {
            const umType = reader.readVarInt32();
            const umLen = reader.bitsRemaining >= 8 ? reader.readVarInt32() : 0;
            if (umLen > 0 && umLen <= reader.bytesRemaining) {
              decodeCsUserMessage(umType, reader.readBytesView(umLen));
            }
          }
        } else if (sub.msgType === SvcMessageId.svc_PacketEntities) {
          const pe = decodeCSVCMsgPacketEntities(sub.payload);
          entities.ingestPacketEntities(
            pe.updatedEntries,
            pe.entityData,
            stringTables.instanceBaselines,
          );
          if (
            includeTelemetry &&
            tick % telemetryStep === 0 &&
            telemetryFrames.length < maxTelemetryFrames
          ) {
            for (const ent of entities.activeEntities.values()) {
              if (!ent.className.includes('CSPlayer')) continue;
              const steamId = stringTables.userInfoBySlot.get(ent.entityId - 1)?.steamId64;
              if (!steamId) continue;
              const origin = ent.props.get('m_vecOrigin') as WorldVec3 | undefined;
              const hp = Number(ent.props.get('m_iHealth') ?? 100);
              const armor = Number(ent.props.get('m_ArmorValue') ?? 0);
              telemetryFrames.push({
                tick,
                subtickOffset: 0,
                steamId64: steamId,
                name: stringTables.userInfoBySteamId.get(steamId)?.name || steamId,
                team: teamNumberToSide(ent.props.get('m_iTeamNum')),
                position: origin ?? { x: 0, y: 0, z: 0 },
                angles: {
                  pitch: Number(ent.props.get('m_angEyeAngles[0]') ?? 0),
                  yaw: Number(ent.props.get('m_angEyeAngles[1]') ?? 0),
                },
                velocity: (ent.props.get('m_vecVelocity') as WorldVec3 | undefined) ?? {
                  x: 0,
                  y: 0,
                  z: 0,
                },
                health: Number.isFinite(hp) ? hp : 100,
                armor: Number.isFinite(armor) ? armor : 0,
                hasHelmet: Boolean(ent.props.get('m_bHasHelmet')),
                activeWeapon: String(ent.props.get('m_hActiveWeapon') ?? ''),
                ammoClip: Number(ent.props.get('m_iClip1') ?? 0),
                ammoReserve: Number(ent.props.get('m_iPrimaryReserveAmmoCount') ?? 0),
                flashDuration: Number(ent.props.get('m_flFlashDuration') ?? 0),
                isScoped: Boolean(ent.props.get('m_bIsScoped')),
                isCrouching: Boolean(ent.props.get('m_bDucking')),
                isAirborne: (Number(ent.props.get('m_fFlags') ?? 1) & 1) === 0,
                isAlive: hp > 0,
              });
            }
          }
        }
      }
      continue;
    }

    if (cmd === Source1DemoCommand.dem_usercmd) {
      if (pos + 8 > buf.length) break;
      pos += 4; // outgoingSequence
      const size = dv.getUint32(pos, true);
      pos += 4 + Math.min(size, buf.length - pos - 4);
      continue;
    }

    if (cmd === Source1DemoCommand.dem_customdata) {
      if (pos + 8 > buf.length) break;
      pos += 4;
      const size = dv.getUint32(pos, true);
      pos += 4 + Math.min(size, buf.length - pos - 4);
      continue;
    }

    // dem_consolecmd (4), dem_datatables (6), dem_stringtables (9)
    if (pos + 4 > buf.length) break;
    const chunkSize = dv.getUint32(pos, true);
    pos += 4;
    if (chunkSize > buf.length - pos) break;
    const chunk = buf.subarray(pos, pos + chunkSize);
    pos += chunkSize;
    bitsRead += chunkSize * 8;

    if (cmd === Source1DemoCommand.dem_datatables) {
      entities.ingestDataTables(chunk);
    } else if (cmd === Source1DemoCommand.dem_stringtables) {
      stringTables.ingestSource1Snapshot(chunk);
    }
  }

  return buildReportFromDecodedLayers({
    header,
    fileName: options.fileName || 'source1.dem',
    stringTables,
    gameEvents,
    telemetryFrames,
    entityTrackerStats: {
      sendTablesCount: entities.sendTables.size,
      flattenedSerializersCount: 0,
      fieldPathOpsDecoded: 0,
      entityUpdatesCount: entities.entityUpdatesCount,
      trackedEntityClasses: Object.fromEntries(entities.trackedClassCounts.entries()),
    },
    frameDiagnostics: {
      framesDecoded,
      packetsDecoded,
      compressedPackets: 0,
      bitsRead,
    },
    nativeBackendUsed: 'pure_ts',
    lastTickSeen,
  });
}

/**
 * Pure TypeScript Source 2 (`PBDEMS2`) binary parser.
 */
export function parseSource2DemoBuffer(
  buf: Uint8Array,
  options: DemoParseOptions = {},
): ParsedDemoMatchReport {
  const header = detectDemoHeader(buf);
  if (header.engine !== 'SOURCE2') {
    throw new Error(`Expected PBDEMS2 Source 2 header, got ${header.magic}`);
  }

  const reader = new BitReader(buf, SOURCE2_HEADER_SIZE);
  const stringTables = new StringTableManager();
  const entities = new Source2EntityTracker();
  const gameEvents = new GameEventDecoder();
  const telemetryFrames: DemoPlayerTelemetryFrame[] = [];
  const telemetryStep = Math.max(1, options.telemetryStep ?? 1);
  const includeTelemetry = options.includeTelemetry ?? true;
  const maxTelemetryFrames = options.maxTelemetryFrames ?? 100000;

  let framesDecoded = 0;
  let packetsDecoded = 0;
  let compressedPackets = 0;
  let lastTickSeen = 0;

  const processPacketPayload = (tick: number, packetBytes: Uint8Array) => {
    packetsDecoded += 1;
    const subMessages = decodePacketMessages(packetBytes, 'SOURCE2');
    for (const sub of subMessages) {
      if (sub.msgType === SvcMessageId.s2_svc_ServerInfo) {
        const info = decodeCSVCMsgServerInfo(sub.payload);
        if (info.tickInterval > 0) {
          header.serverTickrate = Math.round(1 / info.tickInterval);
        }
        if (info.mapName) header.mapName = info.mapName;
      } else if (sub.msgType === SvcMessageId.s2_svc_FlattenedSerializer) {
        entities.ingestFlattenedSerializer(sub.payload);
      } else if (sub.msgType === SvcMessageId.s2_svc_CreateStringTable) {
        stringTables.ingestCreateStringTable(sub.payload);
      } else if (sub.msgType === SvcMessageId.s2_svc_UpdateStringTable) {
        stringTables.ingestUpdateStringTable(sub.payload);
      } else if (sub.msgType === SvcMessageId.s2_GE_Source1LegacyGameEventList) {
        gameEvents.ingestGameEventList(sub.payload);
      } else if (sub.msgType === SvcMessageId.s2_GE_Source1LegacyGameEvent) {
        gameEvents.ingestGameEvent(tick, sub.payload);
      } else if (sub.msgType === SvcMessageId.s2_svc_PacketEntities) {
        const pe = decodeCSVCMsgPacketEntities(sub.payload);
        entities.ingestPacketEntities(
          pe.updatedEntries,
          pe.entityData,
          stringTables.instanceBaselines,
        );
        if (
          includeTelemetry &&
          tick >= 0 &&
          tick % telemetryStep === 0 &&
          telemetryFrames.length < maxTelemetryFrames
        ) {
          for (const ent of entities.activeEntities.values()) {
            if (!isTrackedEntityClass(ent.className) || !ent.className.includes('PlayerPawn')) {
              continue;
            }
            const hp = Number(ent.fields.get('m_iHealth') ?? 100);
            const steamId = stringTables.userInfoBySlot.get(ent.entityId - 1)?.steamId64;
            if (!steamId) continue;
            const origin = ent.fields.get('CBodyComponent.m_vecOrigin') as WorldVec3 | undefined;
            telemetryFrames.push({
              tick,
              subtickOffset: extractSubtickOffset(Object.fromEntries(ent.fields)),
              steamId64: steamId,
              name: stringTables.userInfoBySteamId.get(steamId)?.name || steamId,
              team: teamNumberToSide(ent.fields.get('m_iTeamNum')),
              position: origin ?? { x: 0, y: 0, z: 0 },
              angles: {
                pitch: Number(ent.fields.get('m_angEyeAngles.pitch') ?? 0),
                yaw: Number(ent.fields.get('m_angEyeAngles.yaw') ?? 0),
              },
              velocity: { x: 0, y: 0, z: 0 },
              health: Number.isFinite(hp) ? hp : 100,
              armor: Number(ent.fields.get('m_ArmorValue') ?? 0),
              hasHelmet: Boolean(ent.fields.get('m_bHasHelmet')),
              activeWeapon: String(ent.fields.get('m_pWeaponServices.m_hActiveWeapon') ?? ''),
              ammoClip: 0,
              ammoReserve: 0,
              flashDuration: Number(ent.fields.get('m_flFlashDuration') ?? 0),
              isScoped: Boolean(ent.fields.get('m_bIsScoped')),
              isCrouching: Boolean(ent.fields.get('m_bDucking')),
              isAirborne: false,
              isAlive: hp > 0,
            });
          }
        }
      }
    }
  };

  while (reader.bitsRemaining >= 24) {
    let rawCmd = 0;
    let rawTick = 0;
    let size = 0;
    try {
      rawCmd = reader.readVarInt32();
      rawTick = reader.readVarInt32() | 0;
      size = reader.readVarInt32();
    } catch {
      break;
    }

    const isCompressed = (rawCmd & DemoProtoCommand.DEM_IsCompressed) !== 0;
    const cmd = rawCmd & ~DemoProtoCommand.DEM_IsCompressed;
    if (rawTick >= 0 && rawTick > lastTickSeen && rawTick < 50_000_000) {
      lastTickSeen = rawTick;
    }
    if (size > reader.bytesRemaining) break;
    let payload = reader.readBytesView(size);
    framesDecoded += 1;

    if (isCompressed && payload.length > 0) {
      compressedPackets += 1;
      try {
        payload = uncompressSnappy(payload);
      } catch {
        continue;
      }
    }

    if (cmd === DemoProtoCommand.DEM_Stop) break;
    if (cmd === DemoProtoCommand.DEM_FileHeader) {
      const hdr = decodeCDemoFileHeader(payload);
      if (hdr.mapName) header.mapName = hdr.mapName;
      if (hdr.serverName) header.serverName = hdr.serverName;
      if (hdr.clientName) header.clientName = hdr.clientName;
      if (hdr.gameDirectory) header.gameDirectory = hdr.gameDirectory;
    } else if (cmd === DemoProtoCommand.DEM_FileInfo) {
      const info = decodeCDemoFileInfo(payload);
      header.playbackTimeSec = Number(Math.max(0, info.playbackTime).toFixed(2));
      header.totalTicks = Math.max(header.totalTicks, info.playbackTicks);
      header.playbackFrames = info.playbackFrames;
    } else if (cmd === DemoProtoCommand.DEM_SendTables) {
      const f = decodeProtobufFields(payload);
      const nested = f.get(1)?.[0]?.bytes;
      if (nested) {
        entities.ingestFlattenedSerializer(nested);
      } else {
        // Handle direct varint size-prefixed CDemoSendTables.data or raw CSVCMsg_FlattenedSerializer
        entities.ingestFlattenedSerializer(payload);
      }
    } else if (cmd === DemoProtoCommand.DEM_ClassInfo) {
      const ci = decodeCDemoClassInfo(payload);
      entities.ingestClassInfo(ci.classes);
    } else if (cmd === DemoProtoCommand.DEM_StringTables) {
      stringTables.ingestSource2ProtoSnapshot(payload);
    } else if (
      cmd === DemoProtoCommand.DEM_Packet ||
      cmd === DemoProtoCommand.DEM_SignonPacket
    ) {
      const pkt = decodeCDemoPacket(payload);
      processPacketPayload(Math.max(0, rawTick), pkt.data);
    } else if (cmd === DemoProtoCommand.DEM_FullPacket) {
      const f = decodeProtobufFields(payload);
      const stBytes = f.get(1)?.[0]?.bytes;
      const pktBytes = f.get(2)?.[0]?.bytes;
      if (stBytes) stringTables.ingestSource2ProtoSnapshot(stBytes);
      if (pktBytes) {
        const pkt = decodeCDemoPacket(pktBytes);
        processPacketPayload(Math.max(0, rawTick), pkt.data);
      }
    }
  }

  return buildReportFromDecodedLayers({
    header,
    fileName: options.fileName || 'source2.dem',
    stringTables,
    gameEvents,
    telemetryFrames,
    entityTrackerStats: {
      sendTablesCount: 0,
      flattenedSerializersCount: entities.flattenedSerializersCount,
      fieldPathOpsDecoded: entities.fieldPathOpsDecoded,
      entityUpdatesCount: entities.entityUpdatesCount,
      trackedEntityClasses: Object.fromEntries(entities.trackedClassCounts.entries()),
    },
    frameDiagnostics: {
      framesDecoded,
      packetsDecoded,
      compressedPackets,
      bitsRead: reader.bitsReadTotal,
    },
    nativeBackendUsed: 'pure_ts',
    lastTickSeen,
  });
}

const HYBRID_EVENTS = [
  'round_announce_warmup',
  'round_announce_match_start',
  'round_start',
  'round_freeze_end',
  'round_end',
  'round_officially_ended',
  'player_spawn',
  'weapon_fire',
  'player_hurt',
  'player_death',
  'player_blind',
  'grenade_thrown',
  'smokegrenade_detonate',
  'flashbang_detonate',
  'hegrenade_detonate',
  'molotov_detonate',
  'inferno_startburn',
  'bomb_planted',
  'bomb_begindefuse',
  'bomb_defused',
  'bomb_exploded',
];

async function enrichSource2WithDemoParser2(
  demoPath: string,
  baseReport: ParsedDemoMatchReport,
  options: DemoParseOptions,
): Promise<ParsedDemoMatchReport> {
  const dp = require('@laihoe/demoparser2') as DemoParser2Module;
  const tickRate = baseReport.matchMetadata.serverTickrate || 64;
  const telemetryStep = Math.max(1, options.telemetryStep ?? 16);
  const includeTelemetry = options.includeTelemetry ?? true;
  const maxTelemetryFrames = options.maxTelemetryFrames ?? 20000;

  options.onProgress?.(45, 'Source 2 hybrid pass · Extracting CS2 game events & subtick offsets...');

  let eventNamesToParse = HYBRID_EVENTS;
  try {
    if (typeof dp.listGameEvents === 'function') {
      const avail = new Set(dp.listGameEvents(demoPath));
      const matched = HYBRID_EVENTS.filter((e) => avail.has(e));
      if (matched.length > 0) eventNamesToParse = matched;
    }
  } catch {
    // fallback
  }

  let rawEvents: Array<Record<string, unknown>> = [];
  try {
    rawEvents = dp.parseEvents(
      demoPath,
      eventNamesToParse,
      ['team_num', 'X', 'Y', 'Z'],
      ['is_warmup_period', 'total_rounds_played'],
    );
  } catch {
    try {
      rawEvents = dp.parseEvents(
        demoPath,
        eventNamesToParse,
        ['team_num'],
        ['is_warmup_period', 'total_rounds_played'],
      );
    } catch {
      try {
        rawEvents = dp.parseEvents(demoPath, eventNamesToParse, ['team_num']);
      } catch {
        rawEvents = dp.parseEvents(demoPath, eventNamesToParse);
      }
    }
  }

  let playerInfo: Array<Record<string, unknown>> = [];
  try {
    playerInfo = dp.parsePlayerInfo(demoPath) ?? [];
  } catch (err) {
    console.warn('[StageX DemoParser2] parsePlayerInfo failed; falling back to event/tick discovery:', err);
  }
  const rosterSeedMap = new Map<string, RosterSeedPlayer>();
  const nameBySteam = new Map<string, string>();
  const teamBySteamFromEvents = new Map<string, TeamSide | 'SPEC'>();

  const normalizeSteamIdField = (raw: unknown): string => {
    if (typeof raw === 'bigint') return raw > 0n ? String(raw) : '';
    if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? String(Math.trunc(raw)) : '';
    const s = String(raw ?? '').trim();
    return s && s !== '0' && s !== 'null' && s !== 'undefined' ? s : '';
  };

  const upsertRosterSeed = (
    rawSteam: unknown,
    rawName: unknown,
    team: TeamSide | 'SPEC',
    isBot = false,
  ) => {
    const steam = normalizeSteamIdField(rawSteam);
    if (!steam) return;
    const cleanName = typeof rawName === 'string' ? rawName.trim() : '';
    if (cleanName) nameBySteam.set(steam, cleanName);
    const existing = rosterSeedMap.get(steam);
    if (!existing) {
      rosterSeedMap.set(steam, {
        steamId64: steam,
        name: cleanName || nameBySteam.get(steam) || steam,
        isBot: Boolean(isBot),
        team,
      });
    } else {
      if (cleanName && (!existing.name || existing.name === steam)) {
        existing.name = cleanName;
      }
      if (team !== 'SPEC' && existing.team === 'SPEC') {
        existing.team = team;
      }
      if (isBot) existing.isBot = true;
    }
  };

  for (const pi of playerInfo) {
    const steam = normalizeSteamIdField(pi.steamid ?? pi.steamid64 ?? pi.xuid);
    if (!steam) continue;
    upsertRosterSeed(
      steam,
      pi.name,
      teamNumberToSide(pi.team_number ?? pi.team_num),
      Boolean(pi.is_bot),
    );
  }

  const sortedEvents = sortDemoEventsChronologically(
    rawEvents,
    (e) => Math.max(0, Math.round(Number(e.tick) || 0)),
    (e) => String(e.event_name ?? ''),
  );
  const combatEvents: DemoCombatEventRecord[] = [];
  const utilityAndBombEvents: DemoUtilityAndBombEvent[] = [];

  const warmupSignals: WarmupBoundarySignals = {
    warmupAnnounceTicks: [],
    matchStartTicks: [],
    eventWarmupFlags: [],
    entityWarmupTransitions: [],
  };
  const engineSignals: EngineResetSignals = {
    totalRoundsPlayedTransitions: [],
    freezePeriodTransitions: [],
    teamScoreSnapshots: [],
    playerSpawns: [],
  };

  let maxTick = baseReport.matchMetadata.totalTicks;
  let sawMatchStart = false;
  let sawWarmupTrue = false;
  let sawWarmupFalse = false;
  for (const ev of sortedEvents) {
    if (ev.event_name === 'round_announce_match_start') sawMatchStart = true;
    if (ev.is_warmup_period === true) sawWarmupTrue = true;
    if (ev.is_warmup_period === false) sawWarmupFalse = true;
  }

  const accumulator = new NativeRoundAccumulator({
    tickRate,
    hasAuthenticWarmupTransition: sawMatchStart || (sawWarmupTrue && sawWarmupFalse),
  });

  for (const ev of sortedEvents) {
    const name = String(ev.event_name ?? '');
    const tick = Math.max(0, Math.round(Number(ev.tick) || 0));
    if (tick > maxTick) maxTick = tick;

    const eventWarmupFlag =
      ev.is_warmup_period !== undefined ? Boolean(ev.is_warmup_period) : undefined;
    const totalRoundsPlayed =
      ev.total_rounds_played !== undefined && Number.isFinite(Number(ev.total_rounds_played))
        ? Number(ev.total_rounds_played)
        : null;

    if (eventWarmupFlag !== undefined) {
      warmupSignals.eventWarmupFlags.push({
        tick,
        isWarmup: eventWarmupFlag,
        totalRoundsPlayed,
      });
    }
    if (totalRoundsPlayed !== null) {
      engineSignals.totalRoundsPlayedTransitions.push({
        tick,
        value: totalRoundsPlayed,
      });
    }

    const userSteam = normalizeSteamIdField(ev.user_steamid);
    const userTeam = teamNumberToSide(ev.user_team_num ?? ev.team_num);
    if (userSteam) {
      if (userTeam !== 'SPEC') teamBySteamFromEvents.set(userSteam, userTeam);
      upsertRosterSeed(userSteam, ev.user_name, userTeam);
    }
    const attSteam = normalizeSteamIdField(ev.attacker_steamid);
    const attTeam = teamNumberToSide(ev.attacker_team_num);
    if (attSteam) {
      if (attTeam !== 'SPEC') teamBySteamFromEvents.set(attSteam, attTeam);
      upsertRosterSeed(attSteam, ev.attacker_name, attTeam);
    }
    const assSteam = normalizeSteamIdField(ev.assister_steamid);
    if (assSteam) {
      upsertRosterSeed(assSteam, ev.assister_name, 'SPEC');
    }

    if (name === 'round_announce_warmup') {
      warmupSignals.warmupAnnounceTicks.push(tick);
      continue;
    }

    if (name === 'round_announce_match_start') {
      warmupSignals.matchStartTicks.push(tick);
      accumulator.handleMatchStart(tick, totalRoundsPlayed);
      continue;
    }

    if (name === 'player_spawn') {
      engineSignals.playerSpawns.push({
        tick,
        steamId64: userSteam || null,
        team: userTeam,
      });
      continue;
    }

    if (name === 'round_start') {
      accumulator.handleRoundStart(tick, undefined, eventWarmupFlag, totalRoundsPlayed);
      continue;
    }

    if (name === 'round_freeze_end') {
      accumulator.handleRoundFreezeEnd(tick, undefined, eventWarmupFlag, totalRoundsPlayed);
      continue;
    }

    if (name === 'round_end') {
      accumulator.handleRoundEnd(tick, ev.reason, ev.winner, eventWarmupFlag, totalRoundsPlayed);
      continue;
    }

    if (name === 'round_officially_ended') {
      accumulator.handleRoundOfficiallyEnded(tick, eventWarmupFlag, totalRoundsPlayed);
      continue;
    }

    const isMajorAction = name !== 'weapon_fire' && name !== 'player_blind';
    const roundNumber = accumulator.resolveRoundNumberForAction(
      tick,
      isMajorAction,
      eventWarmupFlag,
      totalRoundsPlayed,
    );
    const subtickOffset = extractSubtickOffset(ev);

    if (name === 'player_death') {
      const attId = ev.attacker_steamid ? String(ev.attacker_steamid) : null;
      const vicId = ev.user_steamid ? String(ev.user_steamid) : null;
      const assId = ev.assister_steamid ? String(ev.assister_steamid) : null;
      combatEvents.push({
        tick,
        subtickOffset,
        roundNumber,
        kind: 'kill',
        attackerSteamId64: attId,
        attackerName: (ev.attacker_name as string) || (attId ? nameBySteam.get(attId) ?? null : null),
        victimSteamId64: vicId,
        victimName: (ev.user_name as string) || (vicId ? nameBySteam.get(vicId) ?? null : null),
        assisterSteamId64: assId,
        assisterName: (ev.assister_name as string) || (assId ? nameBySteam.get(assId) ?? null : null),
        weapon: cleanWeaponName(ev.weapon),
        damage: 100,
        headshot: Boolean(ev.headshot),
        wallbangCount: Number(ev.penetrated ?? 0) || 0,
        throughSmoke: Boolean(ev.thrusmoke),
        blind: Boolean(ev.attackerblind),
        noScope: Boolean(ev.noscope),
        flashAssist: Boolean(ev.assistedflash),
        attackerInAir: Boolean(ev.attackerinair),
        hitgroup: hitgroupToLabel(ev.hitgroup),
      });
    } else if (name === 'player_hurt') {
      const attId = ev.attacker_steamid ? String(ev.attacker_steamid) : null;
      const vicId = ev.user_steamid ? String(ev.user_steamid) : null;
      combatEvents.push({
        tick,
        subtickOffset,
        roundNumber,
        kind: 'damage',
        attackerSteamId64: attId,
        attackerName: (ev.attacker_name as string) || (attId ? nameBySteam.get(attId) ?? null : null),
        victimSteamId64: vicId,
        victimName: (ev.user_name as string) || (vicId ? nameBySteam.get(vicId) ?? null : null),
        assisterSteamId64: null,
        assisterName: null,
        weapon: cleanWeaponName(ev.weapon),
        damage: Math.max(0, Number(ev.dmg_health ?? 0) || 0),
        headshot: String(ev.hitgroup) === '1' || String(ev.hitgroup).toLowerCase() === 'head',
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: hitgroupToLabel(ev.hitgroup),
      });
    } else if (name === 'weapon_fire') {
      const actorId = ev.user_steamid ? String(ev.user_steamid) : null;
      combatEvents.push({
        tick,
        subtickOffset,
        roundNumber,
        kind: 'weapon_fire',
        attackerSteamId64: actorId,
        attackerName: (ev.user_name as string) || (actorId ? nameBySteam.get(actorId) ?? null : null),
        victimSteamId64: null,
        victimName: null,
        assisterSteamId64: null,
        assisterName: null,
        weapon: cleanWeaponName(ev.weapon),
        damage: 0,
        headshot: false,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'generic',
      });
    } else {
      const actorId = ev.user_steamid ? String(ev.user_steamid) : null;
      const attId = ev.attacker_steamid ? String(ev.attacker_steamid) : null;
      let kind: DemoUtilityBombEventKind | null = null;
      if (name === 'grenade_thrown') {
        const w = cleanWeaponName(ev.weapon);
        kind = w.includes('smoke')
          ? 'smoke_throw'
          : w.includes('flash')
          ? 'flash_throw'
          : w.includes('molotov') || w.includes('inc')
          ? 'molotov_throw'
          : 'he_throw';
      } else if (name === 'smokegrenade_detonate') kind = 'smoke_detonate';
      else if (name === 'flashbang_detonate') kind = 'flash_detonate';
      else if (name === 'hegrenade_detonate') kind = 'he_detonate';
      else if (name === 'molotov_detonate' || name === 'inferno_startburn') kind = 'molotov_detonate';
      else if (name === 'player_blind') kind = 'player_blind';
      else if (name === 'bomb_planted') kind = 'bomb_plant';
      else if (name === 'bomb_begindefuse') kind = 'bomb_begin_defuse';
      else if (name === 'bomb_defused') kind = 'bomb_defuse';
      else if (name === 'bomb_exploded') kind = 'bomb_explode';

      if (kind) {
        const x = Number(ev.x ?? ev.user_X);
        const y = Number(ev.y ?? ev.user_Y);
        const z = Number(ev.z ?? ev.user_Z ?? 0);
        utilityAndBombEvents.push({
          tick,
          subtickOffset,
          roundNumber,
          kind,
          actorSteamId64: kind === 'player_blind' ? attId : actorId,
          actorName:
            kind === 'player_blind'
              ? (ev.attacker_name as string) || null
              : (ev.user_name as string) || null,
          ...(kind === 'player_blind'
            ? {
                victimSteamId64: actorId,
                victimName: (ev.user_name as string) || null,
                blindDurationSec: Number(Number(ev.blind_duration ?? 0).toFixed(2)),
              }
            : {}),
          ...(Number.isFinite(x) && Number.isFinite(y)
            ? { position: { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), z: Number(z.toFixed(2)) } }
            : {}),
          ...(ev.site !== undefined ? { site: String(ev.site) } : {}),
          ...(ev.haskit !== undefined ? { hasKit: Boolean(ev.haskit) } : {}),
        });
      }
    }
  }

  const nativeRounds = accumulator.finish(maxTick);

  // If native round events are absent/collapsed or missing warmup/match_start boundaries,
  // probe engine entity properties (team_rounds_total, is_freeze_period, is_warmup_period)
  // and run a batched 0.25s transition-refinement pass around every detected state change.
  const maxObservedRoundCounter = engineSignals.totalRoundsPlayedTransitions.reduce(
    (m, t) => Math.max(m, t.value),
    0,
  );
  const needsEntityProbe =
    maxTick > tickRate * 10 &&
    (nativeRounds.length <= 1 ||
      maxObservedRoundCounter > nativeRounds.length + 1 ||
      (warmupSignals.warmupAnnounceTicks.length > 0 && warmupSignals.matchStartTicks.length === 0));

  if (needsEntityProbe) {
    try {
      const sampleStep = Math.max(tickRate * 2, Math.floor(maxTick / 1200));
      const probeTicks: number[] = [];
      for (let t = 0; t <= maxTick; t += sampleStep) {
        probeTicks.push(t);
      }
      if (probeTicks.length > 0) {
        const parseProbeProps = (ticks: number[]): Array<Record<string, unknown>> => {
          try {
            return dp.parseTicks(
              demoPath,
              ['team_num', 'team_rounds_total', 'is_freeze_period', 'is_warmup_period'],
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

        const byTickScore = new Map<
          number,
          { ctScore: number; tScore: number; isFreeze?: boolean; isWarmup?: boolean }
        >();
        const ingestProbeRows = (rows: Array<Record<string, unknown>>) => {
          for (const row of rows) {
            const t = Math.round(Number(row.tick) || 0);
            const side = teamNumberToSide(row.team_num);
            const scoreVal = Math.max(0, Math.round(Number(row.team_rounds_total ?? 0) || 0));
            const entry = byTickScore.get(t) ?? { ctScore: 0, tScore: 0 };
            if (side === 'CT') entry.ctScore = Math.max(entry.ctScore, scoreVal);
            else if (side === 'T') entry.tScore = Math.max(entry.tScore, scoreVal);
            if (row.is_freeze_period !== undefined) {
              entry.isFreeze = Boolean(row.is_freeze_period);
            }
            if (row.is_warmup_period !== undefined) {
              entry.isWarmup = Boolean(row.is_warmup_period);
            }
            byTickScore.set(t, entry);
          }
        };

        ingestProbeRows(parseProbeProps(probeTicks));

        const coarseSorted = Array.from(byTickScore.keys()).sort((a, b) => a - b);
        const fineStep = Math.max(1, Math.round(tickRate * 0.25));
        const refineSet = new Set<number>();
        for (let i = 1; i < coarseSorted.length && refineSet.size < 2500; i++) {
          const prevT = coarseSorted[i - 1];
          const currT = coarseSorted[i];
          const prev = byTickScore.get(prevT)!;
          const curr = byTickScore.get(currT)!;
          const changed =
            prev.ctScore !== curr.ctScore ||
            prev.tScore !== curr.tScore ||
            prev.isFreeze !== curr.isFreeze ||
            prev.isWarmup !== curr.isWarmup;
          if (changed && currT - prevT > fineStep) {
            for (let rt = prevT + fineStep; rt < currT && refineSet.size < 2500; rt += fineStep) {
              refineSet.add(rt);
            }
          }
        }
        if (refineSet.size > 0) {
          ingestProbeRows(parseProbeProps(Array.from(refineSet).sort((a, b) => a - b)));
        }

        const sortedProbeTicks = Array.from(byTickScore.keys()).sort((a, b) => a - b);
        let prevFreeze: boolean | null = null;
        let prevWarmup: boolean | null = null;
        for (const t of sortedProbeTicks) {
          const item = byTickScore.get(t)!;
          engineSignals.teamScoreSnapshots.push({ tick: t, ctScore: item.ctScore, tScore: item.tScore });
          if (item.isFreeze !== undefined && item.isFreeze !== prevFreeze) {
            engineSignals.freezePeriodTransitions.push({ tick: t, isFreeze: item.isFreeze });
            prevFreeze = item.isFreeze;
          }
          if (item.isWarmup !== undefined && prevWarmup !== null && item.isWarmup !== prevWarmup) {
            warmupSignals.entityWarmupTransitions?.push({
              tick: t,
              fromWarmup: prevWarmup,
              toWarmup: item.isWarmup,
            });
          }
          if (item.isWarmup !== undefined) {
            prevWarmup = item.isWarmup;
          }
        }
      }
    } catch {
      // non-fatal
    }
  }

  const rosterSeeds = Array.from(rosterSeedMap.values());
  const preRoster = rosterSeeds.map((r) => ({
    ...r,
    team: r.team !== 'SPEC' ? r.team : teamBySteamFromEvents.get(r.steamId64) ?? 'SPEC',
  }));

  const reconstructed = reconstructRoundsAndWarmup({
    tickRate,
    maxTick,
    roster: preRoster,
    nativeRounds,
    combatEvents,
    utilityAndBombEvents,
    warmupSignals,
    engineSignals,
  });

  const rounds = reconstructed.rounds;
  const finalCombatEvents = reconstructed.combatEvents;
  const finalUtilityEvents = reconstructed.utilityAndBombEvents;
  const ctScore = reconstructed.ctScore;
  const tScore = reconstructed.tScore;

  // Extract economy on live round freeze-end ticks + telemetry frames
  const liveRounds = rounds.filter((r) => !r.isWarmup && r.roundNumber > 0);
  const economyTicks = liveRounds.map((r) => r.freezeEndTick);
  if (economyTicks.length > 0) {
    try {
      const econRows = dp.parseTicks(
        demoPath,
        ['team_num', 'current_equip_value', 'cash_spent_this_round'],
        economyTicks,
      );
      const byTick = new Map<number, DemoRoundEconomySummary>();
      for (const row of econRows) {
        const t = Number(row.tick);
        const side = teamNumberToSide(row.team_num);
        const entry = byTick.get(t) ?? {
          ctEquipmentValue: 0,
          tEquipmentValue: 0,
          ctCashSpent: 0,
          tCashSpent: 0,
        };
        if (side === 'CT') {
          entry.ctEquipmentValue += Number(row.current_equip_value ?? 0) || 0;
          entry.ctCashSpent += Number(row.cash_spent_this_round ?? 0) || 0;
        } else if (side === 'T') {
          entry.tEquipmentValue += Number(row.current_equip_value ?? 0) || 0;
          entry.tCashSpent += Number(row.cash_spent_this_round ?? 0) || 0;
        }
        byTick.set(t, entry);
      }
      for (const r of liveRounds) {
        const econ = byTick.get(r.freezeEndTick);
        if (econ) r.teamEconomy = econ;
      }
    } catch {
      // non-fatal
    }
  }

  const telemetryFrames: DemoPlayerTelemetryFrame[] = [];
  if (includeTelemetry && rounds.length > 0) {
    options.onProgress?.(74, 'Source 2 hybrid pass · Sampling player tick telemetry...');
    const wantedTicks: number[] = [];
    for (const r of rounds) {
      for (let t = r.freezeEndTick; t <= r.endTick; t += telemetryStep) {
        wantedTicks.push(t);
        if (wantedTicks.length * Math.max(1, rosterSeeds.length) >= maxTelemetryFrames) break;
      }
      if (wantedTicks.length * Math.max(1, rosterSeeds.length) >= maxTelemetryFrames) break;
    }

    if (wantedTicks.length > 0) {
      let tickRows: Array<Record<string, unknown>> = [];
      try {
        tickRows = dp.parseTicks(
          demoPath,
          [
            'X',
            'Y',
            'Z',
            'pitch',
            'yaw',
            'velocity_X',
            'velocity_Y',
            'velocity_Z',
            'health',
            'armor_value',
            'has_helmet',
            'active_weapon_name',
            'flash_duration',
            'is_scoped',
            'duck_amount',
            'is_airborne',
            'is_alive',
            'team_num',
          ],
          wantedTicks,
        );
      } catch {
        try {
          tickRows = dp.parseTicks(
            demoPath,
            ['X', 'Y', 'Z', 'pitch', 'yaw', 'health', 'armor_value', 'is_alive', 'team_num', 'active_weapon_name'],
            wantedTicks,
          );
        } catch {
          tickRows = [];
        }
      }

      for (const row of tickRows) {
        const steam = String(row.steamid ?? '').trim();
        if (!steam || steam === '0') continue;
        telemetryFrames.push({
          tick: Math.round(Number(row.tick) || 0),
          subtickOffset: extractSubtickOffset(row),
          steamId64: steam,
          name: String(row.name || nameBySteam.get(steam) || steam),
          team: teamNumberToSide(row.team_num),
          position: {
            x: Number(Number(row.X ?? 0).toFixed(2)),
            y: Number(Number(row.Y ?? 0).toFixed(2)),
            z: Number(Number(row.Z ?? 0).toFixed(2)),
          },
          angles: {
            pitch: Number(Number(row.pitch ?? 0).toFixed(2)),
            yaw: Number(Number(row.yaw ?? 0).toFixed(2)),
          },
          velocity: {
            x: Number(Number(row.velocity_X ?? 0).toFixed(2)),
            y: Number(Number(row.velocity_Y ?? 0).toFixed(2)),
            z: Number(Number(row.velocity_Z ?? 0).toFixed(2)),
          },
          health: Math.max(0, Math.round(Number(row.health ?? 0) || 0)),
          armor: Math.max(0, Math.round(Number(row.armor_value ?? 0) || 0)),
          hasHelmet: Boolean(row.has_helmet),
          activeWeapon: cleanWeaponName(row.active_weapon_name),
          ammoClip: Math.max(0, Math.round(Number(row.active_weapon_ammo ?? 0) || 0)),
          ammoReserve: 0,
          flashDuration: Number(Number(row.flash_duration ?? 0).toFixed(2)),
          isScoped: Boolean(row.is_scoped),
          isCrouching: Number(row.duck_amount ?? 0) > 0.5,
          isAirborne: Boolean(row.is_airborne),
          isAlive: Boolean(row.is_alive),
        });
      }
    }
  }

  const teamFromTelemetry = new Map<string, TeamSide | 'SPEC'>();
  for (const tf of telemetryFrames) {
    if (tf.team !== 'SPEC') teamFromTelemetry.set(tf.steamId64, tf.team);
  }

  // When telemetry sampling is disabled (e.g. fast roster extraction) or parsePlayerInfo returned
  // incomplete teams/players, probe a few representative ticks so every connected player and side is recovered.
  const needsLightweightRosterProbe =
    preRoster.length === 0 ||
    (!includeTelemetry && preRoster.some((r) => r.team === 'SPEC'));
  if (needsLightweightRosterProbe) {
    try {
      const probeTicksSet = new Set<number>();
      for (const r of liveRounds.slice(0, 4)) {
        if (r.freezeEndTick > 0) probeTicksSet.add(r.freezeEndTick);
      }
      if (liveRounds.length > 0) {
        const lastRound = liveRounds[liveRounds.length - 1];
        if (lastRound.freezeEndTick > 0) probeTicksSet.add(lastRound.freezeEndTick);
      }
      if (probeTicksSet.size === 0 && maxTick > 0) {
        for (const frac of [0.15, 0.35, 0.6, 0.85]) {
          probeTicksSet.add(Math.max(1, Math.round(maxTick * frac)));
        }
      }
      const probeTicks = Array.from(probeTicksSet).sort((a, b) => a - b);
      if (probeTicks.length > 0) {
        const tickRosterRows = dp.parseTicks(demoPath, ['team_num'], probeTicks);
        for (const row of tickRosterRows) {
          const steam = normalizeSteamIdField(row.steamid ?? row.steamid64 ?? row.xuid);
          if (!steam) continue;
          const side = teamNumberToSide(row.team_num);
          if (side !== 'SPEC') teamFromTelemetry.set(steam, side);
          upsertRosterSeed(steam, row.name, side);
        }
      }
    } catch {
      // non-fatal
    }
  }

  const finalRosterSeeds = Array.from(rosterSeedMap.values());
  const mergedRoster = finalRosterSeeds.map((r) => ({
    ...r,
    team:
      r.team !== 'SPEC'
        ? r.team
        : teamBySteamFromEvents.get(r.steamId64) ??
          teamFromTelemetry.get(r.steamId64) ??
          'SPEC',
  }));

  const players = computePlayerMatchStats({
    roster: mergedRoster,
    rounds,
    combatEvents: finalCombatEvents,
    utilityAndBombEvents: finalUtilityEvents,
    tickRate,
  });

  const finalTicks = Math.max(baseReport.matchMetadata.totalTicks, maxTick);
  const durationSec =
    baseReport.matchMetadata.durationSec > 0
      ? baseReport.matchMetadata.durationSec
      : Number((finalTicks / tickRate).toFixed(2));

  return {
    ...baseReport,
    matchMetadata: {
      ...baseReport.matchMetadata,
      ctScore,
      tScore,
      totalTicks: finalTicks,
      durationSec,
      halfTimeScore: calculateHalfTimeScore(rounds),
      ...(reconstructed.reconstructionNotice
        ? { reconstructionNotice: reconstructed.reconstructionNotice }
        : {}),
    },
    players,
    rounds,
    playerTelemetry: telemetryFrames.slice(0, maxTelemetryFrames),
    combatEvents: finalCombatEvents,
    utilityAndBombEvents: finalUtilityEvents,
    diagnostics: {
      ...baseReport.diagnostics,
      nativeBackendUsed: 'demoparser2_hybrid',
      gameEventsDecoded: Math.max(baseReport.diagnostics.gameEventsDecoded, rawEvents.length),
      userInfoCount: Math.max(baseReport.diagnostics.userInfoCount, finalRosterSeeds.length),
    },
  };
}

async function enrichSource1WithDemofile(
  demoBuffer: Buffer,
  baseReport: ParsedDemoMatchReport,
  options: DemoParseOptions,
): Promise<ParsedDemoMatchReport> {
  const { DemoFile } = require('demofile') as DemofileModule;
  const demo = new DemoFile();
  const telemetryStep = Math.max(1, options.telemetryStep ?? 16);
  const includeTelemetry = options.includeTelemetry ?? true;
  const maxTelemetryFrames = options.maxTelemetryFrames ?? 20000;

  const rosterMap = new Map<string, RosterSeedPlayer>();
  const combatEvents: DemoCombatEventRecord[] = [];
  const utilityAndBombEvents: DemoUtilityAndBombEvent[] = [];
  const telemetryFrames: DemoPlayerTelemetryFrame[] = [];

  const warmupSignals: WarmupBoundarySignals = {
    warmupAnnounceTicks: [],
    matchStartTicks: [],
    eventWarmupFlags: [],
    entityWarmupTransitions: [],
  };
  const engineSignals: EngineResetSignals = {
    totalRoundsPlayedTransitions: [],
    freezePeriodTransitions: [],
    teamScoreSnapshots: [],
    playerSpawns: [],
  };

  let lastTick = baseReport.matchMetadata.totalTicks;
  const tickRate = baseReport.matchMetadata.serverTickrate || 64;
  const accumulator = new NativeRoundAccumulator({
    tickRate,
    // Events are passed unconditionally into `combatEvents` and `reconstructRoundsAndWarmup` handles warmup filtering.
    hasAuthenticWarmupTransition: false,
  });

  const syncPlayers = () => {
    for (const p of demo.players) {
      if (!p.steam64Id || (p.isFakePlayer && !p.name)) continue;
      rosterMap.set(p.steam64Id, {
        steamId64: p.steam64Id,
        name: p.name,
        isBot: p.isFakePlayer,
        team: teamNumberToSide(p.teamNumber),
      });
    }
  };

  const getObservedTotalRoundsPlayed = (): number | null => {
    const latest =
      engineSignals.totalRoundsPlayedTransitions[
        engineSignals.totalRoundsPlayedTransitions.length - 1
      ];
    return latest ? latest.value : null;
  };

  demo.gameEvents.on('round_announce_warmup', () => {
    warmupSignals.warmupAnnounceTicks.push(demo.currentTick);
  });

  demo.gameEvents.on('round_announce_match_start', () => {
    warmupSignals.matchStartTicks.push(demo.currentTick);
    accumulator.handleMatchStart(demo.currentTick, getObservedTotalRoundsPlayed());
  });

  demo.gameEvents.on('player_spawn', (e) => {
    const spawner = demo.entities.getByUserId(e.userid);
    if (spawner?.steam64Id) {
      rosterMap.set(spawner.steam64Id, {
        steamId64: spawner.steam64Id,
        name: spawner.name,
        isBot: spawner.isFakePlayer,
        team: teamNumberToSide(spawner.teamNumber),
      });
    }
    engineSignals.playerSpawns.push({
      tick: demo.currentTick,
      steamId64: spawner?.steam64Id ?? null,
      team: teamNumberToSide(spawner?.teamNumber ?? e.teamnum),
    });
  });

  demo.gameEvents.on('round_start', () => {
    syncPlayers();
    accumulator.handleRoundStart(demo.currentTick, undefined, undefined, getObservedTotalRoundsPlayed());
  });

  demo.gameEvents.on('round_freeze_end', () => {
    syncPlayers();
    let ctEq = 0;
    let tEq = 0;
    let ctSpent = 0;
    let tSpent = 0;
    for (const p of demo.players) {
      if (p.teamNumber === 3) {
        ctEq += p.currentEquipmentValue || 0;
        ctSpent += p.cashSpendThisRound || 0;
      } else if (p.teamNumber === 2) {
        tEq += p.currentEquipmentValue || 0;
        tSpent += p.cashSpendThisRound || 0;
      }
    }
    accumulator.handleRoundFreezeEnd(
      demo.currentTick,
      {
        ctEquipmentValue: ctEq,
        tEquipmentValue: tEq,
        ctCashSpent: ctSpent,
        tCashSpent: tSpent,
      },
      undefined,
      getObservedTotalRoundsPlayed(),
    );
  });

  demo.gameEvents.on('round_end', (e) => {
    accumulator.handleRoundEnd(
      demo.currentTick,
      e.reason,
      e.winner,
      undefined,
      getObservedTotalRoundsPlayed(),
    );
  });

  demo.gameEvents.on('round_officially_ended', () => {
    accumulator.handleRoundOfficiallyEnded(demo.currentTick, undefined, getObservedTotalRoundsPlayed());
  });

  demo.gameEvents.on('player_death', (e) => {
    const attacker = demo.entities.getByUserId(e.attacker);
    const victim = demo.entities.getByUserId(e.userid);
    const assister = demo.entities.getByUserId(e.assister);
    const roundNumber = accumulator.resolveRoundNumberForAction(demo.currentTick, true);
    combatEvents.push({
      tick: demo.currentTick,
      subtickOffset: 0,
      roundNumber,
      kind: 'kill',
      attackerSteamId64: attacker?.steam64Id ?? null,
      attackerName: attacker?.name ?? null,
      victimSteamId64: victim?.steam64Id ?? null,
      victimName: victim?.name ?? null,
      assisterSteamId64: assister?.steam64Id ?? null,
      assisterName: assister?.name ?? null,
      weapon: cleanWeaponName(e.weapon),
      damage: 100,
      headshot: Boolean(e.headshot),
      wallbangCount: Number(e.penetrated ?? 0) || 0,
      throughSmoke: Boolean(e.thrusmoke),
      blind: Boolean(e.attackerblind),
      noScope: Boolean(e.noscope),
      flashAssist: Boolean(e.assistedflash),
      attackerInAir: Boolean((e as { attackerinair?: unknown }).attackerinair),
      hitgroup: 'generic',
    });
  });

  demo.gameEvents.on('player_hurt', (e) => {
    const attacker = demo.entities.getByUserId(e.attacker);
    const victim = demo.entities.getByUserId(e.userid);
    const roundNumber = accumulator.resolveRoundNumberForAction(demo.currentTick, true);
    combatEvents.push({
      tick: demo.currentTick,
      subtickOffset: 0,
      roundNumber,
      kind: 'damage',
      attackerSteamId64: attacker?.steam64Id ?? null,
      attackerName: attacker?.name ?? null,
      victimSteamId64: victim?.steam64Id ?? null,
      victimName: victim?.name ?? null,
      assisterSteamId64: null,
      assisterName: null,
      weapon: cleanWeaponName(e.weapon),
      damage: Math.max(0, Number(e.dmg_health ?? 0) || 0),
      headshot: Number(e.hitgroup) === 1,
      wallbangCount: 0,
      throughSmoke: false,
      blind: false,
      noScope: false,
      hitgroup: hitgroupToLabel(e.hitgroup),
    });
  });

  demo.gameEvents.on('bomb_planted', (e) => {
    const actor = demo.entities.getByUserId(e.userid);
    const roundNumber = accumulator.resolveRoundNumberForAction(demo.currentTick, true);
    utilityAndBombEvents.push({
      tick: demo.currentTick,
      subtickOffset: 0,
      roundNumber,
      kind: 'bomb_plant',
      actorSteamId64: actor?.steam64Id ?? null,
      actorName: actor?.name ?? null,
      site: e.site !== undefined ? String(e.site) : undefined,
    });
  });

  demo.gameEvents.on('bomb_defused', (e) => {
    const actor = demo.entities.getByUserId(e.userid);
    const roundNumber = accumulator.resolveRoundNumberForAction(demo.currentTick, true);
    utilityAndBombEvents.push({
      tick: demo.currentTick,
      subtickOffset: 0,
      roundNumber,
      kind: 'bomb_defuse',
      actorSteamId64: actor?.steam64Id ?? null,
      actorName: actor?.name ?? null,
      site: e.site !== undefined ? String(e.site) : undefined,
    });
  });

  demo.gameEvents.on('bomb_exploded', (e) => {
    const actor = demo.entities.getByUserId(e.userid);
    const roundNumber = accumulator.resolveRoundNumberForAction(demo.currentTick, true);
    utilityAndBombEvents.push({
      tick: demo.currentTick,
      subtickOffset: 0,
      roundNumber,
      kind: 'bomb_explode',
      actorSteamId64: actor?.steam64Id ?? null,
      actorName: actor?.name ?? null,
      site: e.site !== undefined ? String(e.site) : undefined,
    });
  });

  demo.entities.on('change', ({ entity, changes }) => {
    const cls = entity.serverClass?.name || '';
    if (cls === 'CCSGameRulesProxy') {
      for (const ch of changes) {
        if (ch.varName === 'm_bWarmupPeriod') {
          const fromWarmup = Boolean(ch.oldValue);
          const toWarmup = Boolean(ch.newValue);
          warmupSignals.entityWarmupTransitions?.push({
            tick: demo.currentTick,
            fromWarmup,
            toWarmup,
          });
          if (fromWarmup && !toWarmup) {
            accumulator.handleMatchStart(demo.currentTick, getObservedTotalRoundsPlayed());
          }
        } else if (ch.varName === 'm_bFreezePeriod') {
          engineSignals.freezePeriodTransitions.push({
            tick: demo.currentTick,
            isFreeze: Boolean(ch.newValue),
          });
        } else if (ch.varName === 'm_totalRoundsPlayed' && typeof ch.newValue === 'number') {
          engineSignals.totalRoundsPlayedTransitions.push({
            tick: demo.currentTick,
            value: ch.newValue,
          });
        }
      }
    } else if (cls === 'CCSTeam') {
      if (changes.some((c) => c.varName === 'm_scoreTotal')) {
        let ct = 0;
        let t = 0;
        for (const tm of demo.teams) {
          if (tm.teamNumber === 3) ct = tm.score;
          else if (tm.teamNumber === 2) t = tm.score;
        }
        engineSignals.teamScoreSnapshots.push({
          tick: demo.currentTick,
          ctScore: ct,
          tScore: t,
        });
      }
    }
  });

  demo.on('tickend', () => {
    lastTick = Math.max(lastTick, demo.currentTick);
    if (!includeTelemetry || demo.currentTick % telemetryStep !== 0) return;
    if (telemetryFrames.length >= maxTelemetryFrames) return;
    for (const p of demo.players) {
      if (!p.steam64Id || p.isHltv) continue;
      if (telemetryFrames.length >= maxTelemetryFrames) break;
      const w = p.weapon;
      telemetryFrames.push({
        tick: demo.currentTick,
        subtickOffset: 0,
        steamId64: p.steam64Id,
        name: p.name,
        team: teamNumberToSide(p.teamNumber),
        position: {
          x: Number(p.position.x.toFixed(2)),
          y: Number(p.position.y.toFixed(2)),
          z: Number(p.position.z.toFixed(2)),
        },
        angles: {
          pitch: Number(p.eyeAngles.pitch.toFixed(2)),
          yaw: Number(p.eyeAngles.yaw.toFixed(2)),
        },
        velocity: {
          x: Number(p.velocity.x.toFixed(2)),
          y: Number(p.velocity.y.toFixed(2)),
          z: Number(p.velocity.z.toFixed(2)),
        },
        health: p.health,
        armor: p.armor,
        hasHelmet: p.hasHelmet,
        activeWeapon: cleanWeaponName(w?.itemName ?? w?.className ?? ''),
        ammoClip: Number(w?.clipAmmo ?? 0) || 0,
        ammoReserve: Number(w?.reserveAmmo ?? 0) || 0,
        flashDuration: Number((p.flashDuration || 0).toFixed(2)),
        isScoped: Boolean(p.isScoped),
        isCrouching: Boolean(p.isDucking),
        isAirborne: ((Number(p.getProp('DT_BasePlayer', 'm_fFlags') ?? 1) || 0) & 1) === 0,
        isAlive: p.isAlive,
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    demo.on('end', (err) => {
      if (err) reject(err);
      else resolve();
    });
    demo.parse(demoBuffer);
  });

  const nativeRounds = accumulator.finish(lastTick);

  const totalTicks = Math.max(baseReport.matchMetadata.totalTicks, lastTick);
  const rosterArr = Array.from(rosterMap.values());
  const reconstructed = reconstructRoundsAndWarmup({
    tickRate,
    maxTick: totalTicks,
    roster: rosterArr,
    nativeRounds,
    combatEvents,
    utilityAndBombEvents,
    warmupSignals,
    engineSignals,
  });

  const rounds = reconstructed.rounds;
  const finalCombatEvents = reconstructed.combatEvents;
  const finalUtilityEvents = reconstructed.utilityAndBombEvents;
  const ctScore = reconstructed.ctScore;
  const tScore = reconstructed.tScore;

  const players = computePlayerMatchStats({
    roster: rosterArr,
    rounds,
    combatEvents: finalCombatEvents,
    utilityAndBombEvents: finalUtilityEvents,
    tickRate,
  });

  return {
    ...baseReport,
    matchMetadata: {
      ...baseReport.matchMetadata,
      ctScore,
      tScore,
      totalTicks,
      halfTimeScore: calculateHalfTimeScore(rounds),
      ...(reconstructed.reconstructionNotice
        ? { reconstructionNotice: reconstructed.reconstructionNotice }
        : {}),
    },
    players,
    rounds,
    playerTelemetry: telemetryFrames,
    combatEvents: finalCombatEvents,
    utilityAndBombEvents: finalUtilityEvents,
    diagnostics: {
      ...baseReport.diagnostics,
      nativeBackendUsed: 'demofile_hybrid',
      userInfoCount: Math.max(baseReport.diagnostics.userInfoCount, rosterMap.size),
    },
  };
}

/**
 * Top-level entry point for parsing any CS:GO (`HL2DEMO`) or CS2 (`PBDEMS2`) `.dem` file
 * into a structured `ParsedDemoMatchReport`.
 */
export async function parseDemoFileToReport(options: {
  demoPath: string;
  originalFileName?: string;
  telemetryStep?: number;
  includeTelemetry?: boolean;
  maxTelemetryFrames?: number;
  onProgress?: (progressPct: number, stageLabel: string) => void;
}): Promise<ParsedDemoMatchReport> {
  const { demoPath, originalFileName, onProgress } = options;
  const fileName = originalFileName || path.basename(demoPath);
  onProgress?.(4, `Reading ${fileName}...`);

  const fileBuf = await fs.promises.readFile(demoPath);
  const header = detectDemoHeader(fileBuf);
  onProgress?.(
    18,
    `${header.engine === 'SOURCE2' ? 'CS2 PBDEMS2' : 'CS:GO HL2DEMO'} detected (${header.mapName}) · Decoding bitstream...`,
  );

  const parseOpts: DemoParseOptions = {
    fileName,
    telemetryStep: options.telemetryStep,
    includeTelemetry: options.includeTelemetry,
    maxTelemetryFrames: options.maxTelemetryFrames,
    onProgress,
  };

  let report =
    header.engine === 'SOURCE2'
      ? parseSource2DemoBuffer(fileBuf, parseOpts)
      : parseSource1DemoBuffer(fileBuf, parseOpts);

  // If this is a real Valve GOTV demo where full entity tables, economy, or round timelines benefit from native enrichment:
  const allMissingEconomy =
    report.rounds.length > 0 &&
    report.rounds.every(
      (r) =>
        r.teamEconomy.ctEquipmentValue === 0 &&
        r.teamEconomy.tEquipmentValue === 0 &&
        r.teamEconomy.ctCashSpent === 0 &&
        r.teamEconomy.tCashSpent === 0,
    );
  if (
    report.rounds.length === 0 ||
    report.players.length === 0 ||
    (fileBuf.length > 64 * 1024 &&
      (report.combatEvents.length === 0 || report.playerTelemetry.length === 0 || allMissingEconomy))
  ) {
    try {
      if (header.engine === 'SOURCE2') {
        report = await enrichSource2WithDemoParser2(demoPath, report, parseOpts);
      } else {
        report = await enrichSource1WithDemofile(fileBuf, report, parseOpts);
      }
    } catch (err) {
      // Keep pure TypeScript report if native package cannot decode a synthetic or partial file
      console.warn('[StageX DemoParser] Native hybrid enrichment failed; using pure TS report:', err);
    }
  }

  onProgress?.(
    100,
    `Parsed ${report.matchMetadata.mapName} · ${report.rounds.length} rounds · ${report.players.length} players`,
  );
  return report;
}
