import type http from 'node:http';
import type net from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import type { KillfeedPlayerRef } from '../src/types/stagex';
import {
  normalizeKillfeedWeapon,
  parseSourceSteamIdToSteamId64,
  type MirvPlayerDeathInput,
} from './killfeedEngine';

const RELEVANT_MIRV_EVENTS = new Set<string>([
  'player_death',
  'player_info',
  'player_connect',
  'player_connect_full',
]);

export interface MirvCachedUser {
  userId: number;
  steamId64?: string | null;
  name?: string;
  isBot?: boolean;
}

export interface MirvGameEventSchemaKey {
  name: string;
  type: number;
}

export interface MirvGameEventSchema {
  name: string;
  keys: MirvGameEventSchemaKey[];
}

export interface MirvConnectionParserState {
  schemas: Map<number, MirvGameEventSchema>;
  usersByUserId: Map<number, MirvCachedUser>;
  currentMap: string;
  isCs2: boolean;
}

export type ParsedMirvFrameResult =
  | { kind: 'control'; command: 'hello' | 'dataStart' | 'dataStop' | 'levelInit' | 'levelShutdown' | 'cam' | 'other'; mapName?: string }
  | { kind: 'player_death'; death: MirvPlayerDeathInput; eventName: 'player_death' }
  | { kind: 'game_event'; eventName: string }
  | { kind: 'ignored' };

export function createMirvConnectionParserState(): MirvConnectionParserState {
  return {
    schemas: new Map(),
    usersByUserId: new Map(),
    currentMap: '',
    isCs2: false,
  };
}

function parseBoolFlag(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw !== 0;
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    return clean === '1' || clean === 'true' || clean === 'yes' || clean === 'on';
  }
  return false;
}

function parseFiniteInt(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.trunc(raw);
  }
  if (typeof raw === 'bigint') {
    const num = Number(raw);
    return Number.isSafeInteger(num) ? num : null;
  }
  if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
    const n = Number.parseInt(raw.trim(), 10);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function normalizeXuidCandidate(raw: unknown): { steamId64: string | null; isBot: boolean } {
  if (typeof raw === 'bigint') {
    const asStr = raw.toString();
    return parseSourceSteamIdToSteamId64(asStr);
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) {
      return { steamId64: null, isBot: false };
    }
    return parseSourceSteamIdToSteamId64(String(Math.trunc(raw)));
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/^x(?=\d{17}$)/i, '');
    if (!trimmed || trimmed === '0') {
      return { steamId64: null, isBot: false };
    }
    return parseSourceSteamIdToSteamId64(trimmed);
  }
  return { steamId64: null, isBot: false };
}

function resolveParticipantRef(params: {
  directValue: unknown;
  explicitXuid?: unknown;
  explicitName?: unknown;
  explicitUserId?: unknown;
  usersByUserId?: ReadonlyMap<number, MirvCachedUser>;
  allowZeroUserId?: boolean;
  fallbackName: string;
}): { ref: KillfeedPlayerRef | null; userId: number | null; isZeroId: boolean } {
  const {
    directValue,
    explicitXuid,
    explicitName,
    explicitUserId,
    usersByUserId,
    allowZeroUserId = false,
    fallbackName,
  } = params;

  let userId: number | null = parseFiniteInt(explicitUserId);
  let steamId64: string | null = null;
  let isBot = false;
  let name = typeof explicitName === 'string' && explicitName.trim() ? explicitName.trim() : '';

  const explicitParsedXuid = normalizeXuidCandidate(explicitXuid);
  if (explicitParsedXuid.steamId64) steamId64 = explicitParsedXuid.steamId64;
  if (explicitParsedXuid.isBot) isBot = true;

  if (directValue !== null && directValue !== undefined) {
    if (typeof directValue === 'object' && !Array.isArray(directValue)) {
      const obj = directValue as Record<string, unknown>;
      const nestedUid = parseFiniteInt(obj.userId ?? obj.userid ?? obj.uid ?? obj.id);
      if (userId === null && nestedUid !== null) {
        userId = nestedUid;
      }
      if (!name) {
        const rawNestedName = obj.name ?? obj.playerName ?? obj.alias;
        if (typeof rawNestedName === 'string' && rawNestedName.trim()) {
          name = rawNestedName.trim();
        }
      }
      const xuidCandidate =
        obj.xuid ?? obj.steamId64 ?? obj.steamid64 ?? obj.steamid ?? obj.steamId;
      const parsedObjXuid = normalizeXuidCandidate(xuidCandidate);
      if (!steamId64 && parsedObjXuid.steamId64) {
        steamId64 = parsedObjXuid.steamId64;
      }
      if (parsedObjXuid.isBot || parseBoolFlag(obj.isBot)) {
        isBot = true;
      }
    } else if (typeof directValue === 'number' || typeof directValue === 'bigint') {
      const xuidCheck = normalizeXuidCandidate(directValue);
      if (xuidCheck.steamId64) {
        steamId64 = steamId64 ?? xuidCheck.steamId64;
      } else if (userId === null) {
        userId = parseFiniteInt(directValue);
      }
    } else if (typeof directValue === 'string') {
      const trimmed = directValue.trim();
      const parsedStrXuid = normalizeXuidCandidate(trimmed);
      if (parsedStrXuid.steamId64) {
        steamId64 = steamId64 ?? parsedStrXuid.steamId64;
      } else if (parsedStrXuid.isBot) {
        isBot = true;
      } else if (/^-?\d+$/.test(trimmed)) {
        if (userId === null) {
          userId = Number.parseInt(trimmed, 10);
        }
      } else if (trimmed && !name) {
        name = trimmed;
      }
    }
  }

  // In CS2 (Source 2), slot 0 has userid = 0 and invalid/missing IDs use 65535 or -1.
  // In CS:GO (Source 1), userid = 0 means world/none unless explicit identity or cached CS2 slot-0 exists.
  const canUseZeroId =
    allowZeroUserId ||
    Boolean(name || steamId64 || isBot) ||
    Boolean(usersByUserId?.has(0));
  const isInvalidUserId =
    userId !== null &&
    (userId < 0 || userId >= 65535 || (userId === 0 && !canUseZeroId));
  const isZeroId = isInvalidUserId && !steamId64 && !name && !isBot;
  if (isZeroId || (directValue == null && explicitXuid == null && !name && userId === null)) {
    return { ref: null, userId: isInvalidUserId ? null : userId, isZeroId: true };
  }

  const effectiveUserId = isInvalidUserId ? null : userId;
  if (effectiveUserId !== null && effectiveUserId >= 0 && effectiveUserId < 65535 && usersByUserId) {
    const cached = usersByUserId.get(effectiveUserId);
    if (cached) {
      if (!steamId64 && cached.steamId64) steamId64 = cached.steamId64;
      if (!name && cached.name) name = cached.name;
      if (!isBot && cached.isBot) isBot = true;
    }
  }

  if (!name && !steamId64 && !isBot) {
    if (effectiveUserId !== null && (effectiveUserId > 0 || (effectiveUserId === 0 && canUseZeroId))) {
      return {
        ref: {
          name: `${fallbackName} #${effectiveUserId}`,
          steamId64: null,
          isBot: false,
        },
        userId: effectiveUserId,
        isZeroId: false,
      };
    }
    return { ref: null, userId: effectiveUserId, isZeroId: true };
  }

  return {
    ref: {
      name: name || (steamId64 ? steamId64 : isBot ? 'BOT' : fallbackName),
      steamId64,
      isBot,
    },
    userId: effectiveUserId,
    isZeroId: false,
  };
}

function cacheUserHintsFromEvent(
  eventData: Record<string, unknown>,
  usersByUserId: Map<number, MirvCachedUser>,
  allowZeroUserId = false,
  eventName = '',
): void {
  const rawGenericName =
    typeof eventData.name === 'string' &&
    eventName !== 'player_death' &&
    eventData.name.trim() !== eventName
      ? eventData.name
      : undefined;

  const candidates: Array<{
    idVal: unknown;
    xuidVal?: unknown;
    nameVal?: unknown;
  }> = [
    {
      idVal: eventData.userid,
      xuidVal: eventData.xuid ?? eventData.userid_xuid ?? eventData.useridXuid ?? eventData.steamid,
      nameVal:
        eventData.userid_name ??
        eventData.useridName ??
        eventData.playerName ??
        rawGenericName,
    },
    {
      idVal: eventData.attacker,
      xuidVal: eventData.attacker_xuid ?? eventData.attackerXuid,
      nameVal: eventData.attacker_name ?? eventData.attackerName,
    },
    {
      idVal: eventData.assister,
      xuidVal: eventData.assister_xuid ?? eventData.assisterXuid,
      nameVal: eventData.assister_name ?? eventData.assisterName,
    },
    {
      idVal: eventData.victim,
      xuidVal: eventData.victim_xuid ?? eventData.victimXuid,
      nameVal: eventData.victim_name ?? eventData.victimName,
    },
  ];

  for (const item of candidates) {
    const resolved = resolveParticipantRef({
      directValue: item.idVal,
      explicitXuid: item.xuidVal,
      explicitName: item.nameVal,
      allowZeroUserId,
      fallbackName: 'Player',
    });
    if (resolved.userId !== null && resolved.userId >= 0 && resolved.ref) {
      const existing = usersByUserId.get(resolved.userId);
      const nextName =
        resolved.ref.name && !resolved.ref.name.startsWith('Player #') && resolved.ref.name !== resolved.ref.steamId64
          ? resolved.ref.name
          : existing?.name;
      usersByUserId.set(resolved.userId, {
        userId: resolved.userId,
        steamId64: resolved.ref.steamId64 ?? existing?.steamId64 ?? null,
        name: nextName,
        isBot: resolved.ref.isBot ?? existing?.isBot ?? false,
      });
    }
  }
}

export function extractMirvPlayerDeathInput(
  rawEventData: Record<string, unknown>,
  usersByUserId?: ReadonlyMap<number, MirvCachedUser>,
  options?: { isCs2?: boolean },
): MirvPlayerDeathInput | null {
  const assisterNum = parseFiniteInt(rawEventData.assister);
  const attackerNum = parseFiniteInt(rawEventData.attacker);
  const inferredCs2 =
    Boolean(options?.isCs2) ||
    assisterNum === 65535 ||
    attackerNum === 65535 ||
    Boolean(usersByUserId?.has(0));

  const victimResolved = resolveParticipantRef({
    directValue: rawEventData.victim ?? rawEventData.userid,
    explicitXuid:
      rawEventData.victim_xuid ??
      rawEventData.victimXuid ??
      rawEventData.userid_xuid ??
      rawEventData.useridXuid ??
      rawEventData.victimSteamId64,
    explicitName:
      rawEventData.victim_name ??
      rawEventData.victimName ??
      rawEventData.userid_name ??
      rawEventData.useridName,
    explicitUserId: rawEventData.userid,
    usersByUserId,
    allowZeroUserId: inferredCs2,
    fallbackName: 'Victim',
  });

  if (!victimResolved.ref) {
    return null;
  }

  const attackerResolved = resolveParticipantRef({
    directValue: rawEventData.attacker,
    explicitXuid:
      rawEventData.attacker_xuid ??
      rawEventData.attackerXuid ??
      rawEventData.attackerSteamId64,
    explicitName: rawEventData.attacker_name ?? rawEventData.attackerName,
    explicitUserId: rawEventData.attacker,
    usersByUserId,
    allowZeroUserId: inferredCs2,
    fallbackName: 'Attacker',
  });

  const assisterResolved = resolveParticipantRef({
    directValue: rawEventData.assister,
    explicitXuid:
      rawEventData.assister_xuid ??
      rawEventData.assisterXuid ??
      rawEventData.assisterSteamId64,
    explicitName: rawEventData.assister_name ?? rawEventData.assisterName,
    explicitUserId: rawEventData.assister,
    usersByUserId,
    allowZeroUserId: inferredCs2,
    fallbackName: 'Assister',
  });

  const weaponRaw =
    typeof rawEventData.weapon === 'string'
      ? rawEventData.weapon
      : typeof rawEventData.weapon_fauxitemid === 'string'
      ? rawEventData.weapon_fauxitemid
      : 'world';
  const weapon = normalizeKillfeedWeapon(weaponRaw);

  const penetratedNum = parseFiniteInt(
    rawEventData.penetrated ?? rawEventData.penetrated_objects ?? rawEventData.wallbangCount,
  );
  const wallbang =
    (penetratedNum !== null ? penetratedNum > 0 : false) ||
    parseBoolFlag(rawEventData.wallbang);

  const sameSteam =
    Boolean(attackerResolved.ref?.steamId64 && victimResolved.ref.steamId64) &&
    attackerResolved.ref?.steamId64 === victimResolved.ref.steamId64;
  const sameUserId =
    attackerResolved.userId !== null &&
    victimResolved.userId !== null &&
    attackerResolved.userId >= 0 &&
    attackerResolved.userId === victimResolved.userId;

  const isSuicide =
    attackerResolved.isZeroId ||
    !attackerResolved.ref ||
    sameSteam ||
    sameUserId;

  return {
    killer: isSuicide ? null : attackerResolved.ref,
    victim: victimResolved.ref,
    assister: isSuicide ? null : assisterResolved.ref,
    flashAssist: parseBoolFlag(
      rawEventData.assistedflash ??
        rawEventData.assisted_flash ??
        rawEventData.flashAssist ??
        rawEventData.flash_assist,
    ),
    weapon,
    headshot: parseBoolFlag(rawEventData.headshot),
    wallbang,
    throughSmoke: parseBoolFlag(
      rawEventData.thrusmoke ??
        rawEventData.throughSmoke ??
        rawEventData.through_smoke ??
        rawEventData.smoke,
    ),
    noScope: parseBoolFlag(
      rawEventData.noscope ?? rawEventData.noScope ?? rawEventData.no_scope,
    ),
    attackerBlind: parseBoolFlag(
      rawEventData.attackerblind ??
        rawEventData.attackerBlind ??
        rawEventData.attacker_blind ??
        rawEventData.blinded ??
        rawEventData.blind,
    ),
    attackerInAir: parseBoolFlag(
      rawEventData.attackerinair ??
        rawEventData.attackerInAir ??
        rawEventData.attacker_in_air ??
        rawEventData.inair ??
        rawEventData.in_air,
    ),
    dominated: parseBoolFlag(rawEventData.dominated),
    revenge: parseBoolFlag(rawEventData.revenge),
    isSuicide,
  };
}

class BinaryBufferReader {
  public offset = 0;

  constructor(private readonly buf: Buffer) {}

  public remaining(): number {
    return this.buf.length - this.offset;
  }

  public readCString(): string {
    if (this.offset >= this.buf.length) return '';
    const zeroIdx = this.buf.indexOf(0, this.offset);
    if (zeroIdx === -1) {
      const tail = this.buf.subarray(this.offset).toString('utf8');
      this.offset = this.buf.length;
      return tail;
    }
    const str = this.buf.subarray(this.offset, zeroIdx).toString('utf8');
    this.offset = zeroIdx + 1;
    return str;
  }

  public readUInt8(): number | null {
    if (this.remaining() < 1) return null;
    const val = this.buf.readUInt8(this.offset);
    this.offset += 1;
    return val;
  }

  public readInt16LE(): number | null {
    if (this.remaining() < 2) return null;
    const val = this.buf.readInt16LE(this.offset);
    this.offset += 2;
    return val;
  }

  public readInt32LE(): number | null {
    if (this.remaining() < 4) return null;
    const val = this.buf.readInt32LE(this.offset);
    this.offset += 4;
    return val;
  }

  public readUInt32LE(): number | null {
    if (this.remaining() < 4) return null;
    const val = this.buf.readUInt32LE(this.offset);
    this.offset += 4;
    return val;
  }

  public readFloatLE(): number | null {
    if (this.remaining() < 4) return null;
    const val = this.buf.readFloatLE(this.offset);
    this.offset += 4;
    return val;
  }

  public readBigUInt64LE(): bigint | null {
    if (this.remaining() < 8) return null;
    const val = this.buf.readBigUInt64LE(this.offset);
    this.offset += 8;
    return val;
  }
}

function readGameEventKeyValue(
  reader: BinaryBufferReader,
  keyType: number,
): unknown {
  // Source Engine IGameEvent key types:
  // 1: string, 2: float, 3: long (int32), 4: short (int16), 5: byte (uint8), 6: bool (uint8), 7: uint64
  switch (keyType) {
    case 1:
      return reader.readCString();
    case 2:
      return reader.readFloatLE();
    case 3:
      return reader.readInt32LE();
    case 4:
      return reader.readInt16LE();
    case 5:
      return reader.readUInt8();
    case 6: {
      const b = reader.readUInt8();
      return b === null ? null : b !== 0;
    }
    case 7:
      return reader.readBigUInt64LE();
    default:
      return undefined;
  }
}

function parseMirvJsonObject(
  parsed: unknown,
  state: MirvConnectionParserState,
): ParsedMirvFrameResult {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { kind: 'ignored' };
  }

  const root = parsed as Record<string, unknown>;
  const msgType = String(root.messageType ?? root.type ?? '').trim();

  if (
    msgType === 'hello' ||
    msgType === 'dataStart' ||
    msgType === 'dataStop' ||
    msgType === 'levelInit' ||
    msgType === 'levelShutdown' ||
    msgType === 'cam'
  ) {
    if (msgType === 'hello' && String(root.game ?? '').trim().toLowerCase() === 'cs2') {
      state.isCs2 = true;
    }
    if (msgType === 'dataStart' || msgType === 'levelInit') {
      state.schemas.clear();
      if (msgType === 'levelInit' && typeof root.map === 'string') {
        state.currentMap = root.map;
      }
    }
    return {
      kind: 'control',
      command: msgType,
      mapName: typeof root.map === 'string' ? root.map : undefined,
    };
  }

  const parseJsonObjectIfString = (val: unknown): Record<string, unknown> | null => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return val as Record<string, unknown>;
    }
    if (typeof val === 'string') {
      const t = val.trim();
      if (t.startsWith('{')) {
        try {
          const decoded = JSON.parse(t) as unknown;
          if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
            return decoded as Record<string, unknown>;
          }
        } catch {
          return null;
        }
      }
    }
    return null;
  };

  const parsedDataObj = parseJsonObjectIfString(root.data);
  const parsedPayloadObj = parseJsonObjectIfString(root.payload);
  const candidatePayload = parsedDataObj ?? parsedPayloadObj ?? root;

  const eventName = String(
    root.event ??
      candidatePayload.event ??
      (msgType === 'player_death' ? 'player_death' : undefined) ??
      candidatePayload.name ??
      root.name ??
      '',
  ).trim();

  if (!eventName) {
    return { kind: 'ignored' };
  }

  if (!RELEVANT_MIRV_EVENTS.has(eventName)) {
    return { kind: 'game_event', eventName };
  }

  const nestedDataKeys =
    parseJsonObjectIfString(candidatePayload.keys) ??
    parseJsonObjectIfString(candidatePayload.data);
  const eventKeys: Record<string, unknown> = nestedDataKeys
    ? { ...candidatePayload, ...nestedDataKeys }
    : candidatePayload;

  if (parseFiniteInt(eventKeys.assister) === 65535 || parseFiniteInt(eventKeys.attacker) === 65535) {
    state.isCs2 = true;
  }

  cacheUserHintsFromEvent(eventKeys, state.usersByUserId, state.isCs2, eventName);

  if (eventName === 'player_death') {
    const death = extractMirvPlayerDeathInput(eventKeys, state.usersByUserId, {
      isCs2: state.isCs2,
    });
    if (!death) return { kind: 'ignored' };
    return { kind: 'player_death', eventName: 'player_death', death };
  }

  return { kind: 'game_event', eventName };
}

export function parseMirvBinaryPacket(
  buf: Buffer,
  state: MirvConnectionParserState,
): ParsedMirvFrameResult {
  if (!buf || buf.length === 0) return { kind: 'ignored' };
  const reader = new BinaryBufferReader(buf);
  const cmd = reader.readCString();
  if (!cmd) return { kind: 'ignored' };

  if (cmd === 'hello') {
    return { kind: 'control', command: 'hello' };
  }
  if (cmd === 'dataStart') {
    state.schemas.clear();
    return { kind: 'control', command: 'dataStart' };
  }
  if (cmd === 'dataStop') {
    return { kind: 'control', command: 'dataStop' };
  }
  if (cmd === 'levelInit') {
    state.schemas.clear();
    const mapName = reader.readCString();
    state.currentMap = mapName;
    return { kind: 'control', command: 'levelInit', mapName };
  }
  if (cmd === 'levelShutdown') {
    state.schemas.clear();
    state.usersByUserId.clear();
    return { kind: 'control', command: 'levelShutdown' };
  }
  if (cmd === 'cam') {
    return { kind: 'control', command: 'cam' };
  }
  if (cmd !== 'gameEvent') {
    return { kind: 'control', command: 'other' };
  }

  const eventId = reader.readInt32LE();
  if (eventId === null) return { kind: 'ignored' };

  const eventKeys: Record<string, unknown> = {};
  let eventName = '';

  const cachedSchema = eventId !== 0 ? state.schemas.get(eventId) : undefined;
  if (cachedSchema) {
    eventName = cachedSchema.name;
    // Fast-skip irrelevant high-frequency events (weapon_fire, bullet_impact, player_footstep, player_hurt, etc.)
    // without allocating keys or running participant resolution so the WS read loop drains with zero backpressure.
    if (!RELEVANT_MIRV_EVENTS.has(eventName)) {
      return { kind: 'game_event', eventName };
    }
    for (const key of cachedSchema.keys) {
      const val = readGameEventKeyValue(reader, key.type);
      if (val === undefined) break;
      eventKeys[key.name] = val;
    }
  } else {
    eventName = reader.readCString();
    if (!eventName) return { kind: 'ignored' };
    const isRelevant = RELEVANT_MIRV_EVENTS.has(eventName);
    const schemaKeys: MirvGameEventSchemaKey[] = [];
    while (reader.remaining() > 0) {
      const keyName = reader.readCString();
      if (!keyName) break;
      const keyType = reader.readUInt8();
      if (keyType === null || keyType === 0) break;
      schemaKeys.push({ name: keyName, type: keyType });
      const val = readGameEventKeyValue(reader, keyType);
      if (val === undefined) break;
      if (isRelevant) {
        eventKeys[keyName] = val;
      }
    }
    if (eventId !== 0 && schemaKeys.length > 0) {
      state.schemas.set(eventId, { name: eventName, keys: schemaKeys });
    }
    if (!isRelevant) {
      return { kind: 'game_event', eventName };
    }
  }

  if (parseFiniteInt(eventKeys.assister) === 65535 || parseFiniteInt(eventKeys.attacker) === 65535) {
    state.isCs2 = true;
  }

  cacheUserHintsFromEvent(eventKeys, state.usersByUserId, state.isCs2, eventName);

  if (eventName === 'player_death') {
    const death = extractMirvPlayerDeathInput(eventKeys, state.usersByUserId, {
      isCs2: state.isCs2,
    });
    if (!death) return { kind: 'ignored' };
    return { kind: 'player_death', eventName: 'player_death', death };
  }

  return { kind: 'game_event', eventName };
}

export function parseMirvRawFrame(
  data: RawData,
  isBinary: boolean,
  state: MirvConnectionParserState,
): ParsedMirvFrameResult[] {
  const buf = Buffer.isBuffer(data)
    ? data
    : Array.isArray(data)
    ? Buffer.concat(data)
    : Buffer.from(data);

  if (buf.length === 0) return [];

  const looksLikeJsonText = (() => {
    if (!isBinary) {
      const firstByte = buf.find((b) => b > 32);
      return firstByte === 123 /* { */ || firstByte === 91 /* [ */;
    }
    const firstByte = buf.find((b) => b > 32);
    return (firstByte === 123 || firstByte === 91) && !buf.subarray(0, 16).includes(0);
  })();

  if (looksLikeJsonText) {
    const text = buf.toString('utf8').trim();
    if (!text) return [];
    const results: ParsedMirvFrameResult[] = [];
    const tryParseChunk = (chunk: string): boolean => {
      try {
        const parsed = JSON.parse(chunk) as unknown;
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const res = parseMirvJsonObject(item, state);
            if (res.kind !== 'ignored') results.push(res);
          }
        } else {
          const res = parseMirvJsonObject(parsed, state);
          if (res.kind !== 'ignored') results.push(res);
        }
        return true;
      } catch {
        return false;
      }
    };

    if (!tryParseChunk(text)) {
      for (const line of text.split(/\r?\n/)) {
        const clean = line.trim();
        if (clean) tryParseChunk(clean);
      }
    }
    return results;
  }

  const binRes = parseMirvBinaryPacket(buf, state);
  return binRes.kind === 'ignored' ? [] : [binRes];
}

export function buildCsgoMirvPglCommands(wsUrl: string): string[] {
  return [
    'mirv_pgl stop',
    'mirv_pgl dataStop',
    `mirv_pgl url "${wsUrl}"`,
    'mirv_pgl events useCache 1',
    'mirv_pgl events enable 1',
    'mirv_pgl start',
  ];
}

export function buildCs2MirvScriptTemplate(wsUrl: string): string {
  return `// StageX CS2 HLAE mirv-script bridge (saved to <HLAE>/resources/AfxHookSource2/snippets/stagex_killfeed.js)
// Auto-loaded on HLAE launch or manually via CS2 console: mirv_script_load "stagex_killfeed.js"
// Hide native CS2 deathnotices with: cl_drawhud_force_deathnotices -1 (or cl_drawhud 0)
const STAGEX_MIRV_WS_URL = ${JSON.stringify(wsUrl)};
const state =
  globalThis.__stageXKillfeedState ||
  (globalThis.__stageXKillfeedState = {
    wsUrl: STAGEX_MIRV_WS_URL,
    ws: null,
    listenerRegistered: false,
    pendingQueue: [],
    flushTimer: null,
    reconnectTimer: null,
    reconnectDelayMs: 2500,
    entityHintCache: Object.create(null),
    lastPlayerInfoSig: Object.create(null),
    dispatch: null,
  });

if (!state.entityHintCache) state.entityHintCache = Object.create(null);
if (!state.lastPlayerInfoSig) state.lastPlayerInfoSig = Object.create(null);
if (typeof state.reconnectDelayMs !== 'number' || state.reconnectDelayMs < 2500) {
  state.reconnectDelayMs = 2500;
}

if (state.wsUrl !== STAGEX_MIRV_WS_URL && state.ws) {
  try {
    state.ws.close();
  } catch (_) {}
  state.ws = null;
}
state.wsUrl = STAGEX_MIRV_WS_URL;

function clearReconnectTimer() {
  if (state.reconnectTimer && typeof clearTimeout === 'function') {
    try {
      clearTimeout(state.reconnectTimer);
    } catch (_) {}
  }
  state.reconnectTimer = null;
}

function scheduleReconnect() {
  if (state.reconnectTimer || typeof setTimeout !== 'function') return;
  const delay = state.reconnectDelayMs;
  state.reconnectDelayMs = Math.min(delay * 2, 30000);
  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    connectStageX();
  }, delay);
}

function flushQueue() {
  state.flushTimer = null;
  const ws = state.ws;
  if (!ws || ws.readyState !== 1) return;
  let sent = 0;
  while (state.pendingQueue.length > 0 && sent < 8) {
    const msg = state.pendingQueue.shift();
    try {
      ws.send(msg);
      sent += 1;
    } catch (_) {
      state.pendingQueue.unshift(msg);
      break;
    }
  }
  if (state.pendingQueue.length > 0 && typeof setTimeout === 'function' && !state.flushTimer) {
    state.flushTimer = setTimeout(flushQueue, 0);
  }
}

function scheduleFlush() {
  if (state.flushTimer) return;
  if (typeof setTimeout === 'function') {
    state.flushTimer = setTimeout(flushQueue, 0);
  } else {
    flushQueue();
  }
}

function sendMirvPayload(payload) {
  const serialized = JSON.stringify(payload);
  state.pendingQueue.push(serialized);
  if (state.pendingQueue.length > 32) {
    state.pendingQueue.shift();
  }
  if (state.ws && state.ws.readyState === 1) {
    scheduleFlush();
  } else if (!state.ws && !state.reconnectTimer) {
    // Never open a WebSocket synchronously inside mirv.onGameEvent (blocks CS2's main tick thread).
    scheduleReconnect();
  }
}

function connectStageX() {
  if (typeof WebSocket === 'undefined') return;
  if (state.ws && (state.ws.readyState === 0 || state.ws.readyState === 1)) return;
  clearReconnectTimer();
  try {
    const ws = new WebSocket(state.wsUrl);
    state.ws = ws;
    ws.onopen = () => {
      state.reconnectDelayMs = 2500;
      try {
        ws.send(JSON.stringify({ messageType: 'hello', game: 'cs2' }));
      } catch (_) {}
      scheduleFlush();
    };
    ws.onclose = () => {
      if (state.ws === ws) state.ws = null;
      scheduleReconnect();
    };
    ws.onerror = () => {
      if (state.ws === ws) state.ws = null;
      scheduleReconnect();
    };
  } catch (_) {
    scheduleReconnect();
  }
}

function resolveControllerHints(rawId) {
  if (rawId === null || rawId === undefined || rawId === '' || typeof rawId === 'boolean') {
    return null;
  }
  const idx = Number(rawId);
  if (!Number.isInteger(idx) || idx < 0 || idx >= 65535) return null;
  const cached = state.entityHintCache[idx];
  if (cached && cached.xuid) {
    return cached;
  }
  try {
    if (typeof mirv !== 'undefined' && typeof mirv.getEntityFromIndex === 'function') {
      // CS2 userid in game events is 0-based controller index (slot 0 -> entity index 1)
      const ent = mirv.getEntityFromIndex(idx + 1) || (idx > 0 ? mirv.getEntityFromIndex(idx) : null);
      if (ent) {
        const name =
          typeof ent.getPlayerName === 'function'
            ? ent.getPlayerName()
            : typeof ent.getName === 'function'
            ? ent.getName()
            : undefined;
        const xuid =
          typeof ent.getSteamId64 === 'function'
            ? String(ent.getSteamId64())
            : typeof ent.getXuid === 'function'
            ? String(ent.getXuid())
            : undefined;
        if (name || xuid) {
          const hint = { name, xuid };
          state.entityHintCache[idx] = hint;
          return hint;
        }
      }
    }
  } catch (_) {}
  return cached || null;
}

function dispatchGameEvent(eventName, rawData) {
  let keys = null;
  if (typeof rawData === 'string') {
    try {
      keys = JSON.parse(rawData);
    } catch (_) {
      return;
    }
  } else if (rawData && typeof rawData === 'object') {
    const inner =
      rawData.data !== undefined
        ? rawData.data
        : rawData.keys !== undefined
        ? rawData.keys
        : rawData;
    if (typeof inner === 'string') {
      try {
        keys = JSON.parse(inner);
      } catch (_) {
        return;
      }
    } else if (inner && typeof inner === 'object') {
      keys = { ...inner };
    }
  }
  if (!keys || typeof keys !== 'object') return;

  if (eventName === 'player_info' || eventName === 'player_connect') {
    const uid = keys.userid;
    const xuid = keys.xuid || keys.userid_xuid || keys.steamid || '';
    const pname = keys.name || keys.userid_name || '';
    if (uid !== undefined && uid !== null) {
      const sig = String(pname) + '|' + String(xuid);
      if (state.lastPlayerInfoSig[uid] === sig) {
        return;
      }
      state.lastPlayerInfoSig[uid] = sig;
      const idx = Number(uid);
      if (Number.isInteger(idx) && idx >= 0 && idx < 65535 && (pname || xuid)) {
        state.entityHintCache[idx] = {
          name: pname || undefined,
          xuid: xuid ? String(xuid) : undefined,
        };
      }
    }
  } else if (eventName === 'player_death') {
    const victimHint = resolveControllerHints(keys.userid);
    if (victimHint) {
      if (!keys.userid_name && victimHint.name) keys.userid_name = victimHint.name;
      if (!keys.userid_xuid && victimHint.xuid) keys.userid_xuid = victimHint.xuid;
    }
    const attackerHint = resolveControllerHints(keys.attacker);
    if (attackerHint) {
      if (!keys.attacker_name && attackerHint.name) keys.attacker_name = attackerHint.name;
      if (!keys.attacker_xuid && attackerHint.xuid) keys.attacker_xuid = attackerHint.xuid;
    }
    const assisterHint = resolveControllerHints(keys.assister);
    if (assisterHint) {
      if (!keys.assister_name && assisterHint.name) keys.assister_name = assisterHint.name;
      if (!keys.assister_xuid && assisterHint.xuid) keys.assister_xuid = assisterHint.xuid;
    }
  }

  sendMirvPayload({
    messageType: 'gameEvent',
    event: eventName,
    data: keys,
  });
}

// Hot-swappable dispatcher so repeated mirv_script_load calls never stack wrappers or churn QuickJS GC.
state.dispatch = dispatchGameEvent;

connectStageX();

if (!state.listenerRegistered && typeof mirv !== 'undefined') {
  state.listenerRegistered = true;
  // Zero-allocation fast path: ignore 99.5% of CS2 game events (footsteps, weapon_fire, bullet_impact, etc.)
  // before entering any object/string allocation or try/catch frame on the CS2 main thread.
  const fastOnGameEvent = (arg1, arg2) => {
    const eventName =
      typeof arg1 === 'string'
        ? arg1
        : arg1 && typeof arg1 === 'object'
        ? arg1.name || arg1.eventName || arg1.event
        : '';
    if (
      eventName !== 'player_death' &&
      eventName !== 'player_info' &&
      eventName !== 'player_connect'
    ) {
      return;
    }
    if (state.dispatch) {
      try {
        state.dispatch(eventName, typeof arg1 === 'string' ? arg2 : arg1);
      } catch (_) {}
    }
  };

  if (mirv.onPlayerDeath && typeof mirv.onPlayerDeath.connect === 'function') {
    mirv.onPlayerDeath.connect((ev) => {
      if (state.dispatch) {
        try {
          state.dispatch('player_death', ev);
        } catch (_) {}
      }
    });
  } else if (mirv.onGameEvent && typeof mirv.onGameEvent.connect === 'function') {
    mirv.onGameEvent.connect(fastOnGameEvent);
  } else {
    // Official HLAE AfxHookSource2 API: mirv.onGameEvent is an assignable callback property
    const prevHandler = typeof mirv.onGameEvent === 'function' ? mirv.onGameEvent : null;
    try {
      mirv.onGameEvent = prevHandler
        ? (arg1, arg2) => {
            fastOnGameEvent(arg1, arg2);
            try {
              prevHandler(arg1, arg2);
            } catch (_) {}
          }
        : fastOnGameEvent;
    } catch (_) {
      if (prevHandler) {
        try {
          prevHandler(fastOnGameEvent);
        } catch (_) {}
      }
    }
  }
}
`;
}

export interface MirvConnectionContext {
  roomId: string | null;
  token: string | null;
}

export interface MirvWebSocketBridgeHandlers {
  validateConnection?: (ctx: MirvConnectionContext) => boolean;
  onFrameReceived?: (nowMs: number, ctx: MirvConnectionContext) => void;
  onPlayerDeath: (death: MirvPlayerDeathInput, nowMs: number, ctx: MirvConnectionContext) => void;
  onConnectionChange?: (clientCount: number, ctx: MirvConnectionContext, roomClientCount: number) => void;
}

function parseMirvConnectionContext(rawUrl: string): MirvConnectionContext {
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    const room = parsed.searchParams.get('room')?.trim() || null;
    const token = parsed.searchParams.get('token')?.trim() || null;
    return { roomId: room, token };
  } catch {
    return { roomId: null, token: null };
  }
}

export class MirvWebSocketBridge {
  private readonly wss: WebSocketServer;
  private readonly clients = new Map<WebSocket, MirvConnectionContext>();
  private readonly handlers: MirvWebSocketBridgeHandlers;

  constructor(handlers: MirvWebSocketBridgeHandlers) {
    this.handlers = handlers;
    this.wss = new WebSocketServer({
      noServer: true,
      perMessageDeflate: false,
    });

    this.wss.on('connection', (socket, request: http.IncomingMessage) => {
      const parserState = createMirvConnectionParserState();
      const ctx = parseMirvConnectionContext(request?.url ?? '/');
      this.clients.set(socket, ctx);
      this.handlers.onConnectionChange?.(
        this.getGlobalClientCount(),
        ctx,
        this.getRoomClientCount(ctx.roomId),
      );

      socket.on('message', (data, isBinary) => {
        const nowMs = Date.now();
        this.handlers.onFrameReceived?.(nowMs, ctx);
        try {
          const parsedFrames = parseMirvRawFrame(data, isBinary, parserState);
          for (const frame of parsedFrames) {
            if (frame.kind === 'player_death') {
              this.handlers.onPlayerDeath(frame.death, nowMs, ctx);
            }
          }
        } catch {
          // Ignore malformed external frames gracefully
        }
      });

      const cleanup = () => {
        if (!this.clients.has(socket)) return;
        this.clients.delete(socket);
        this.handlers.onConnectionChange?.(
          this.getGlobalClientCount(),
          ctx,
          this.getRoomClientCount(ctx.roomId),
        );
      };

      socket.on('close', cleanup);
      socket.on('error', cleanup);
    });
  }

  public attachToHttpServer(server: http.Server, endpointPath = '/mirv'): void {
    server.on('upgrade', (request: http.IncomingMessage, socket: Duplex, head: Buffer) => {
      const rawUrl = request.url ?? '/';
      const pathname = rawUrl.split('?')[0];
      if (pathname !== endpointPath) {
        return;
      }
      const ctx = parseMirvConnectionContext(rawUrl);
      if (this.handlers.validateConnection && !this.handlers.validateConnection(ctx)) {
        try {
          socket.write(
            'HTTP/1.1 401 Unauthorized\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nUnauthorized MIRV room token',
          );
          socket.destroy();
        } catch {
          // ignore socket write error
        }
        return;
      }
      const tcpSocket = socket as net.Socket;
      if (typeof tcpSocket.setNoDelay === 'function') {
        tcpSocket.setNoDelay(true);
      }
      this.wss.handleUpgrade(request, socket, head, (ws) => {
        this.wss.emit('connection', ws, request);
      });
    });
  }

  public getGlobalClientCount(): number {
    let count = 0;
    for (const ctx of this.clients.values()) {
      if (!ctx.roomId) count += 1;
    }
    return count;
  }

  public getRoomClientCount(roomId: string | null): number {
    if (!roomId) return this.getGlobalClientCount();
    let count = 0;
    for (const ctx of this.clients.values()) {
      if (ctx.roomId === roomId) count += 1;
    }
    return count;
  }

  public getClientCount(): number {
    return this.clients.size;
  }

  public isConnected(): boolean {
    return this.clients.size > 0;
  }

  public close(): void {
    for (const client of this.clients.keys()) {
      try {
        client.close();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    try {
      this.wss.close();
    } catch {
      // ignore
    }
  }
}
