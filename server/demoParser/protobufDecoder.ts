/**
 * Zero-dependency Valve Protobuf Wire Decoder & Schema Decoders for:
 * - demo.proto (EDemoCommands, CDemoFileHeader, CDemoFileInfo, CDemoPacket, CDemoSendTables, CDemoClassInfo, CDemoStringTables, CDemoFullPacket)
 * - netmessages.proto (NET_Messages, SVC_Messages, CSVCMsg_ServerInfo, CSVCMsg_CreateStringTable, CSVCMsg_UpdateStringTable, CSVCMsg_FlattenedSerializer, CSVCMsg_PacketEntities)
 * - gameevents.proto (CSVCMsg_GameEventList, CSVCMsg_GameEvent)
 * - cstrike15_usermessages.proto (CCSUsrMsg_SayText2, CCSUsrMsg_TextMsg, CCSUsrMsg_RoundEndReportData)
 */

import { BitReader } from './bitReader';

const TEXT_DECODER = new TextDecoder('utf-8', { fatal: false });
const TEXT_ENCODER = new TextEncoder();

export enum DemoProtoCommand {
  DEM_Error = -1,
  DEM_Stop = 0,
  DEM_FileHeader = 1,
  DEM_FileInfo = 2,
  DEM_SyncTick = 3,
  DEM_SendTables = 4,
  DEM_ClassInfo = 5,
  DEM_StringTables = 6,
  DEM_Packet = 7,
  DEM_SignonPacket = 8,
  DEM_ConsoleCmd = 9,
  DEM_CustomData = 10,
  DEM_CustomDataCallbacks = 11,
  DEM_UserCmd = 12,
  DEM_FullPacket = 13,
  DEM_SaveGame = 14,
  DEM_SpawnGroups = 15,
  DEM_AnimationData = 16,
  DEM_AnimationHeader = 17,
  DEM_IsCompressed = 64,
}

export enum Source1DemoCommand {
  dem_signon = 1,
  dem_packet = 2,
  dem_synctick = 3,
  dem_consolecmd = 4,
  dem_usercmd = 5,
  dem_datatables = 6,
  dem_stop = 7,
  dem_customdata = 8,
  dem_stringtables = 9,
}

export enum SvcMessageId {
  net_NOP = 0,
  net_Tick = 4,
  svc_ServerInfo = 8, // Source 1 = 8, Source 2 = 40
  svc_ClassInfo = 10,
  svc_SendTable = 9,
  svc_CreateStringTable = 12, // Source 1 = 12, Source 2 = 44
  svc_UpdateStringTable = 13, // Source 1 = 13, Source 2 = 45
  svc_UserMessage = 23,
  svc_GameEvent = 25,
  svc_PacketEntities = 26, // Source 1 = 26, Source 2 = 55
  svc_GameEventList = 30,
  // Source 2 IDs:
  s2_svc_ServerInfo = 40,
  s2_svc_FlattenedSerializer = 41,
  s2_svc_CreateStringTable = 44,
  s2_svc_UpdateStringTable = 45,
  s2_svc_PacketEntities = 55,
  s2_GE_Source1LegacyGameEventList = 205,
  s2_GE_Source1LegacyGameEvent = 207,
  s2_UM_SayText2 = 118,
  s2_UM_TextMsg = 124,
  s2_CS_UM_RoundEndReportData = 335,
}

export interface ProtoFieldValue {
  wireType: number;
  varint?: bigint;
  fixed32?: number;
  fixed64?: bigint;
  bytes?: Uint8Array;
}

/**
 * Low-level Protobuf binary wire scanner returning field number -> occurrences.
 */
export function decodeProtobufFields(data: Uint8Array): Map<number, ProtoFieldValue[]> {
  const fields = new Map<number, ProtoFieldValue[]>();
  let pos = 0;

  const readVarint = (): bigint => {
    let val = 0n;
    let shift = 0n;
    while (pos < data.length) {
      const b = BigInt(data[pos++]);
      val |= (b & 0x7fn) << shift;
      if ((b & 0x80n) === 0n) return val;
      shift += 7n;
      if (shift > 63n) break;
    }
    return val;
  };

  while (pos < data.length) {
    const tag = Number(readVarint());
    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x07;
    if (fieldNumber === 0) break;

    let entry: ProtoFieldValue;
    if (wireType === 0) {
      entry = { wireType, varint: readVarint() };
    } else if (wireType === 1) {
      const lo =
        data[pos] | (data[pos + 1] << 8) | (data[pos + 2] << 16) | (data[pos + 3] << 24);
      const hi =
        data[pos + 4] |
        (data[pos + 5] << 8) |
        (data[pos + 6] << 16) |
        (data[pos + 7] << 24);
      pos += 8;
      entry = {
        wireType,
        fixed64: (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0),
      };
    } else if (wireType === 2) {
      const len = Number(readVarint());
      const end = Math.min(data.length, pos + Math.max(0, len));
      entry = { wireType, bytes: data.subarray(pos, end) };
      pos = end;
    } else if (wireType === 5) {
      const fixed32 =
        (data[pos] | (data[pos + 1] << 8) | (data[pos + 2] << 16) | (data[pos + 3] << 24)) >>>
        0;
      pos += 4;
      entry = { wireType, fixed32 };
    } else {
      break;
    }

    const list = fields.get(fieldNumber);
    if (list) list.push(entry);
    else fields.set(fieldNumber, [entry]);
  }

  return fields;
}

function getStr(fields: Map<number, ProtoFieldValue[]>, field: number, fallback = ''): string {
  const arr = fields.get(field);
  if (!arr || arr.length === 0 || !arr[arr.length - 1].bytes) return fallback;
  return TEXT_DECODER.decode(arr[arr.length - 1].bytes);
}

function getInt(fields: Map<number, ProtoFieldValue[]>, field: number, fallback = 0): number {
  const arr = fields.get(field);
  if (!arr || arr.length === 0) return fallback;
  const last = arr[arr.length - 1];
  if (last.varint !== undefined) return Number(last.varint);
  if (last.fixed32 !== undefined) return last.fixed32;
  return fallback;
}

function getBool(fields: Map<number, ProtoFieldValue[]>, field: number, fallback = false): boolean {
  return getInt(fields, field, fallback ? 1 : 0) !== 0;
}

function getFloat(fields: Map<number, ProtoFieldValue[]>, field: number, fallback = 0): number {
  const arr = fields.get(field);
  if (!arr || arr.length === 0) return fallback;
  const last = arr[arr.length - 1];
  if (last.fixed32 === undefined) return fallback;
  const dv = new DataView(new ArrayBuffer(4));
  dv.setUint32(0, last.fixed32, true);
  return dv.getFloat32(0, true);
}

function getBytes(fields: Map<number, ProtoFieldValue[]>, field: number): Uint8Array | null {
  const arr = fields.get(field);
  if (!arr || arr.length === 0 || !arr[arr.length - 1].bytes) return null;
  return arr[arr.length - 1].bytes ?? null;
}

// ---- demo.proto decoders ----

export interface DecodedCDemoFileHeader {
  demoFileStamp: string;
  networkProtocol: number;
  serverName: string;
  clientName: string;
  mapName: string;
  gameDirectory: string;
  fullpacketsVersion: number;
  allowClientsideEntities: boolean;
}

export function decodeCDemoFileHeader(data: Uint8Array): DecodedCDemoFileHeader {
  const f = decodeProtobufFields(data);
  return {
    demoFileStamp: getStr(f, 1),
    networkProtocol: getInt(f, 2),
    serverName: getStr(f, 3),
    clientName: getStr(f, 4),
    mapName: getStr(f, 5),
    gameDirectory: getStr(f, 6),
    fullpacketsVersion: getInt(f, 7),
    allowClientsideEntities: getBool(f, 8),
  };
}

export interface DecodedCDemoFileInfo {
  playbackTime: number;
  playbackTicks: number;
  playbackFrames: number;
}

export function decodeCDemoFileInfo(data: Uint8Array): DecodedCDemoFileInfo {
  const f = decodeProtobufFields(data);
  return {
    playbackTime: getFloat(f, 1),
    playbackTicks: getInt(f, 2),
    playbackFrames: getInt(f, 3),
  };
}

export interface DecodedCDemoPacket {
  sequenceIn: number;
  sequenceOutAck: number;
  data: Uint8Array;
}

export function decodeCDemoPacket(data: Uint8Array): DecodedCDemoPacket {
  const f = decodeProtobufFields(data);
  return {
    sequenceIn: getInt(f, 1),
    sequenceOutAck: getInt(f, 2),
    data: getBytes(f, 3) ?? new Uint8Array(0),
  };
}

export interface DecodedCDemoClassInfo {
  classes: Array<{ classId: number; networkName: string; tableName: string }>;
}

export function decodeCDemoClassInfo(data: Uint8Array): DecodedCDemoClassInfo {
  const f = decodeProtobufFields(data);
  const items = f.get(1) ?? [];
  const classes = items
    .filter((it) => it.bytes)
    .map((it) => {
      const cf = decodeProtobufFields(it.bytes!);
      return {
        classId: getInt(cf, 1),
        networkName: getStr(cf, 2),
        tableName: getStr(cf, 3),
      };
    });
  return { classes };
}

export interface DecodedCDemoStringTables {
  tables: Array<{
    tableName: string;
    items: Array<{ str: string; data: Uint8Array }>;
  }>;
}

export function decodeCDemoStringTables(data: Uint8Array): DecodedCDemoStringTables {
  const f = decodeProtobufFields(data);
  const tableMsgs = f.get(1) ?? [];
  const tables: DecodedCDemoStringTables['tables'] = [];
  for (const t of tableMsgs) {
    if (!t.bytes) continue;
    const tf = decodeProtobufFields(t.bytes);
    const tableName = getStr(tf, 1);
    const items: Array<{ str: string; data: Uint8Array }> = [];
    for (const itemEntry of tf.get(2) ?? []) {
      if (!itemEntry.bytes) continue;
      const itemFields = decodeProtobufFields(itemEntry.bytes);
      items.push({
        str: getStr(itemFields, 1),
        data: getBytes(itemFields, 2) ?? new Uint8Array(0),
      });
    }
    tables.push({ tableName, items });
  }
  return { tables };
}

// ---- netmessages.proto decoders ----

export interface DecodedCSVCMsgServerInfo {
  protocol: number;
  serverCount: number;
  isDedicated: boolean;
  isHltv: boolean;
  maxClients: number;
  tickInterval: number;
  mapName: string;
  gameDir: string;
}

export function decodeCSVCMsgServerInfo(data: Uint8Array): DecodedCSVCMsgServerInfo {
  const f = decodeProtobufFields(data);
  return {
    protocol: getInt(f, 1),
    serverCount: getInt(f, 2),
    isDedicated: getBool(f, 3),
    isHltv: getBool(f, 4),
    maxClients: getInt(f, 10),
    tickInterval: getFloat(f, 12) || getFloat(f, 11) || 1 / 64,
    mapName: getStr(f, 15) || getStr(f, 14),
    gameDir: getStr(f, 13),
  };
}

export interface DecodedCSVCMsgSendTable {
  isEnd: boolean;
  netTableName: string;
  needsDecoder: boolean;
  props: Array<{
    type: number;
    varName: string;
    flags: number;
    priority: number;
    dtName: string;
    numElements: number;
    lowValue: number;
    highValue: number;
    numBits: number;
  }>;
}

export function decodeCSVCMsgSendTable(data: Uint8Array): DecodedCSVCMsgSendTable {
  const f = decodeProtobufFields(data);
  const props = (f.get(4) ?? [])
    .filter((it) => it.bytes)
    .map((it) => {
      const pf = decodeProtobufFields(it.bytes!);
      return {
        type: getInt(pf, 1),
        varName: getStr(pf, 2),
        flags: getInt(pf, 3),
        priority: getInt(pf, 4),
        dtName: getStr(pf, 5),
        numElements: getInt(pf, 6),
        lowValue: getFloat(pf, 7),
        highValue: getFloat(pf, 8),
        numBits: getInt(pf, 9),
      };
    });
  return {
    isEnd: getBool(f, 1),
    netTableName: getStr(f, 2),
    needsDecoder: getBool(f, 3),
    props,
  };
}

export interface DecodedFlattenedField {
  varTypeSym: number;
  varNameSym: number;
  bitCount: number;
  lowValue: number;
  highValue: number;
  encodeFlags: number;
  fieldSerializerNameSym: number;
  fieldSerializerVersion: number;
  sendNodeSym: number;
  varEncoderSym: number;
}

export interface DecodedFlattenedSerializer {
  serializerNameSym: number;
  serializerVersion: number;
  fieldsIndex: number[];
}

export interface DecodedCSVCMsgFlattenedSerializer {
  serializers: DecodedFlattenedSerializer[];
  symbols: string[];
  fields: DecodedFlattenedField[];
}

export function decodeCSVCMsgFlattenedSerializer(
  data: Uint8Array,
): DecodedCSVCMsgFlattenedSerializer {
  const f = decodeProtobufFields(data);
  const symbols = (f.get(2) ?? []).map((it) =>
    it.bytes ? TEXT_DECODER.decode(it.bytes) : '',
  );

  const serializers: DecodedFlattenedSerializer[] = (f.get(1) ?? [])
    .filter((it) => it.bytes)
    .map((it) => {
      const sf = decodeProtobufFields(it.bytes!);
      const fieldsIndex = (sf.get(3) ?? []).map((idx) =>
        idx.varint !== undefined ? Number(idx.varint) : 0,
      );
      return {
        serializerNameSym: getInt(sf, 1),
        serializerVersion: getInt(sf, 2),
        fieldsIndex,
      };
    });

  const fields: DecodedFlattenedField[] = (f.get(3) ?? [])
    .filter((it) => it.bytes)
    .map((it) => {
      const ff = decodeProtobufFields(it.bytes!);
      return {
        varTypeSym: getInt(ff, 1),
        varNameSym: getInt(ff, 2),
        bitCount: getInt(ff, 3),
        lowValue: getFloat(ff, 4),
        highValue: getFloat(ff, 5),
        encodeFlags: getInt(ff, 6),
        fieldSerializerNameSym: getInt(ff, 7),
        fieldSerializerVersion: getInt(ff, 8),
        sendNodeSym: getInt(ff, 9),
        varEncoderSym: getInt(ff, 10),
      };
    });

  return { serializers, symbols, fields };
}

export interface DecodedCSVCMsgCreateStringTable {
  name: string;
  maxEntries: number;
  numEntries: number;
  userDataFixedSize: boolean;
  userDataSize: number;
  userDataSizeBits: number;
  flags: number;
  stringData: Uint8Array;
}

export function decodeCSVCMsgCreateStringTable(
  data: Uint8Array,
): DecodedCSVCMsgCreateStringTable {
  const f = decodeProtobufFields(data);
  return {
    name: getStr(f, 1),
    maxEntries: getInt(f, 2),
    numEntries: getInt(f, 3),
    userDataFixedSize: getBool(f, 4),
    userDataSize: getInt(f, 5),
    userDataSizeBits: getInt(f, 6),
    flags: getInt(f, 7),
    stringData: getBytes(f, 8) ?? new Uint8Array(0),
  };
}

export interface DecodedCSVCMsgUpdateStringTable {
  tableId: number;
  numChangedEntries: number;
  stringData: Uint8Array;
}

export function decodeCSVCMsgUpdateStringTable(
  data: Uint8Array,
): DecodedCSVCMsgUpdateStringTable {
  const f = decodeProtobufFields(data);
  return {
    tableId: getInt(f, 1),
    numChangedEntries: getInt(f, 2),
    stringData: getBytes(f, 3) ?? new Uint8Array(0),
  };
}

export interface DecodedCSVCMsgPacketEntities {
  maxEntries: number;
  updatedEntries: number;
  isDelta: boolean;
  updateBaseline: boolean;
  baseline: number;
  deltaFrom: number;
  entityData: Uint8Array;
}

export function decodeCSVCMsgPacketEntities(data: Uint8Array): DecodedCSVCMsgPacketEntities {
  const f = decodeProtobufFields(data);
  return {
    maxEntries: getInt(f, 1),
    updatedEntries: getInt(f, 2),
    isDelta: getBool(f, 3),
    updateBaseline: getBool(f, 4),
    baseline: getInt(f, 5),
    deltaFrom: getInt(f, 6),
    entityData: getBytes(f, 7) ?? new Uint8Array(0),
  };
}

// ---- gameevents.proto decoders ----

export interface GameEventDescriptor {
  eventId: number;
  name: string;
  keys: Array<{
    type: number; // 1=string, 2=float, 3=long, 4=short, 5=byte, 6=bool, 7=uint64
    name: string;
  }>;
}

export function decodeCSVCMsgGameEventList(data: Uint8Array): GameEventDescriptor[] {
  const f = decodeProtobufFields(data);
  const descriptors: GameEventDescriptor[] = [];
  for (const descEntry of f.get(1) ?? []) {
    if (!descEntry.bytes) continue;
    const df = decodeProtobufFields(descEntry.bytes);
    const keys = (df.get(3) ?? [])
      .filter((k) => k.bytes)
      .map((k) => {
        const kf = decodeProtobufFields(k.bytes!);
        return {
          type: getInt(kf, 1),
          name: getStr(kf, 2),
        };
      });
    descriptors.push({
      eventId: getInt(df, 1),
      name: getStr(df, 2),
      keys,
    });
  }
  return descriptors;
}

export interface DecodedCSVCMsgGameEvent {
  eventName: string;
  eventId: number;
  keys: Record<string, string | number | boolean | bigint>;
}

export function decodeCSVCMsgGameEvent(
  data: Uint8Array,
  descriptorsById?: Map<number, GameEventDescriptor>,
): DecodedCSVCMsgGameEvent {
  const f = decodeProtobufFields(data);
  const eventNameFromMsg = getStr(f, 1);
  const eventId = getInt(f, 2);
  const desc = descriptorsById?.get(eventId);
  const eventName = eventNameFromMsg || desc?.name || `event_${eventId}`;
  const keys: Record<string, string | number | boolean | bigint> = {};
  const rawKeys = f.get(3) ?? [];

  for (let i = 0; i < rawKeys.length; i += 1) {
    const kBytes = rawKeys[i].bytes;
    if (!kBytes) continue;
    const kf = decodeProtobufFields(kBytes);
    const keyType = getInt(kf, 1) || desc?.keys[i]?.type || 1;
    const keyName = desc?.keys[i]?.name || `key_${i}`;
    switch (keyType) {
      case 1:
        keys[keyName] = getStr(kf, 2);
        break;
      case 2:
        keys[keyName] = getFloat(kf, 3);
        break;
      case 3:
        keys[keyName] = getInt(kf, 4);
        break;
      case 4:
        keys[keyName] = getInt(kf, 5);
        break;
      case 5:
        keys[keyName] = getInt(kf, 6);
        break;
      case 6:
        keys[keyName] = getBool(kf, 7);
        break;
      case 7: {
        const v = kf.get(8)?.[0]?.varint;
        keys[keyName] = v !== undefined ? v : 0n;
        break;
      }
      default:
        keys[keyName] = getStr(kf, 2) || getInt(kf, 4);
        break;
    }
  }

  return { eventName, eventId, keys };
}

// ---- cstrike15_usermessages.proto decoders ----

export interface DecodedCsUserMessage {
  msgType: number;
  sayText2?: {
    entIdx: number;
    chat: boolean;
    msgName: string;
    params: string[];
  };
  textMsg?: {
    msgDst: number;
    params: string[];
  };
  rawBytesLength: number;
}

export function decodeCsUserMessage(msgType: number, data: Uint8Array): DecodedCsUserMessage {
  const f = decodeProtobufFields(data);
  const result: DecodedCsUserMessage = {
    msgType,
    rawBytesLength: data.length,
  };
  if (msgType === 6 || msgType === SvcMessageId.s2_UM_SayText2) {
    result.sayText2 = {
      entIdx: getInt(f, 1),
      chat: getBool(f, 2),
      msgName: getStr(f, 3),
      params: (f.get(4) ?? []).map((p) => (p.bytes ? TEXT_DECODER.decode(p.bytes) : '')),
    };
  } else if (msgType === 7 || msgType === SvcMessageId.s2_UM_TextMsg) {
    result.textMsg = {
      msgDst: getInt(f, 1),
      params: (f.get(3) ?? []).map((p) => (p.bytes ? TEXT_DECODER.decode(p.bytes) : '')),
    };
  }
  return result;
}

/**
 * Decodes framed sub-messages inside a Source 1 / Source 2 CDemoPacket payload:
 * `[VarInt32/UBitVar msgType][VarInt32 size][payloadBytes]`
 */
export interface PacketSubMessage {
  msgType: number;
  payload: Uint8Array;
}

export function decodePacketMessages(
  packetBytes: Uint8Array,
  mode: 'SOURCE1' | 'SOURCE2',
): PacketSubMessage[] {
  const reader = new BitReader(packetBytes);
  const messages: PacketSubMessage[] = [];
  let safety = 0;

  while (reader.bitsRemaining >= 8 && safety < 50000) {
    safety += 1;
    try {
      const msgType = mode === 'SOURCE2' ? reader.readUBitVar() : reader.readVarInt32();
      const size = reader.readVarInt32();
      if (size > reader.bytesRemaining) break;
      const payload = reader.readBytesView(size);
      messages.push({ msgType, payload });
    } catch {
      break;
    }
  }
  return messages;
}

/**
 * Minimal Protobuf encoder helper for unit testing wire decoders.
 */
export class ProtobufWriter {
  private readonly chunks: Uint8Array[] = [];

  private pushVarint(v: bigint): void {
    const out: number[] = [];
    let n = v;
    while (n >= 0x80n) {
      out.push(Number((n & 0x7fn) | 0x80n));
      n >>= 7n;
    }
    out.push(Number(n));
    this.chunks.push(new Uint8Array(out));
  }

  writeVarint(fieldNumber: number, value: number | bigint): this {
    this.pushVarint(BigInt((fieldNumber << 3) | 0));
    this.pushVarint(BigInt(value));
    return this;
  }

  writeFloat(fieldNumber: number, value: number): this {
    this.pushVarint(BigInt((fieldNumber << 3) | 5));
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setFloat32(0, value, true);
    this.chunks.push(buf);
    return this;
  }

  writeString(fieldNumber: number, str: string): this {
    return this.writeBytes(fieldNumber, TEXT_ENCODER.encode(str));
  }

  writeBytes(fieldNumber: number, bytes: Uint8Array): this {
    this.pushVarint(BigInt((fieldNumber << 3) | 2));
    this.pushVarint(BigInt(bytes.length));
    this.chunks.push(bytes);
    return this;
  }

  toUint8Array(): Uint8Array {
    const total = this.chunks.reduce((s, c) => s + c.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of this.chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }
}
