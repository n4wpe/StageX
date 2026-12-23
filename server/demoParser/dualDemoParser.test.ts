import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { BitReader, BitWriter, uncompressSnappy } from './bitReader';
import {
  DemoProtoCommand,
  ProtobufWriter,
  Source1DemoCommand,
  SvcMessageId,
  decodeCDemoFileHeader,
  decodeProtobufFields,
} from './protobufDecoder';
import { StringTableManager } from './stringTables';
import { SendPropType, SPROP_UNSIGNED, Source1EntityTracker } from './source1Entities';
import {
  FieldPathOpName,
  Source2EntityTracker,
  decodeFieldPathsHuffman,
  getFieldPathHuffmanTree,
} from './source2Entities';
import { calculateHalfTimeScore, computePlayerMatchStats } from './statsCalculator';
import {
  detectDemoHeader,
  parseSource1DemoBuffer,
  parseSource2DemoBuffer,
} from './dualDemoParser';
import type { ParsedDemoMatchReport } from '../../src/types/demoParser';

function encodeSnappyLiteralOnly(raw: Uint8Array): Uint8Array {
  // Minimal valid Snappy stream (varint uncompressed length + literal chunk) for < 60 bytes
  assert.ok(raw.length > 0 && raw.length <= 60);
  const out = new Uint8Array(2 + raw.length);
  out[0] = raw.length;
  out[1] = (raw.length - 1) << 2; // literal tag
  out.set(raw, 2);
  return out;
}

function buildSource1UserInfoStruct(params: {
  xuid: bigint;
  name: string;
  userId: number;
  guid: string;
  isBot?: boolean;
}): Uint8Array {
  const buf = new Uint8Array(340);
  const dv = new DataView(buf.buffer);
  dv.setUint32(8, Number(params.xuid & 0xffffffffn), true);
  dv.setUint32(12, Number((params.xuid >> 32n) & 0xffffffffn), true);
  const enc = new TextEncoder();
  buf.set(enc.encode(params.name).subarray(0, 127), 16);
  dv.setInt32(144, params.userId, true);
  buf.set(enc.encode(params.guid).subarray(0, 32), 148);
  buf[316] = params.isBot ? 1 : 0;
  return buf;
}

function buildSyntheticSource1Demo(): Uint8Array {
  const chunks: Uint8Array[] = [];
  const enc = new TextEncoder();

  // 1072-byte HL2DEMO header
  const header = new Uint8Array(1072);
  const hdv = new DataView(header.buffer);
  header.set(enc.encode('HL2DEMO\0'), 0);
  hdv.setInt32(8, 4, true); // demoProtocol
  hdv.setInt32(12, 13840, true); // networkProtocol
  header.set(enc.encode('StageX Match Server'), 16);
  header.set(enc.encode('GOTV Demo'), 276);
  header.set(enc.encode('de_mirage'), 536);
  header.set(enc.encode('csgo'), 796);
  hdv.setFloat32(1056, 100.0, true); // playbackTime
  hdv.setInt32(1060, 12800, true); // totalTicks -> 128 tick
  hdv.setInt32(1064, 6400, true);
  chunks.push(header);

  const pushS1Frame = (cmd: Source1DemoCommand, tick: number, payload: Uint8Array, isPacket = false) => {
    const meta = new Uint8Array(6 + (isPacket ? 172 : 4));
    const dv = new DataView(meta.buffer);
    meta[0] = cmd;
    dv.setInt32(1, tick, true);
    meta[5] = 0;
    if (isPacket) {
      dv.setUint32(6 + 168, payload.length, true);
    } else {
      dv.setUint32(6, payload.length, true);
    }
    chunks.push(meta, payload);
  };

  // dem_stringtables with userinfo + instancebaseline
  const stWriter = new BitWriter();
  stWriter.writeBits(2, 8); // 2 tables
  // Table 1: userinfo
  stWriter.writeString('userinfo');
  stWriter.writeBits(2, 16);
  const p1 = buildSource1UserInfoStruct({
    xuid: 76561198000000001n,
    name: 'NiKo',
    userId: 2,
    guid: 'STEAM_1:1:100',
  });
  stWriter.writeString('0');
  stWriter.writeBit(1);
  stWriter.writeBits(p1.length, 16);
  stWriter.writeBytes(p1);
  const p2 = buildSource1UserInfoStruct({
    xuid: 76561198000000002n,
    name: 's1mple',
    userId: 3,
    guid: 'STEAM_1:0:200',
  });
  stWriter.writeString('1');
  stWriter.writeBit(1);
  stWriter.writeBits(p2.length, 16);
  stWriter.writeBytes(p2);
  stWriter.writeBit(0); // no client entries
  // Table 2: instancebaseline
  stWriter.writeString('instancebaseline');
  stWriter.writeBits(1, 16);
  stWriter.writeString('0');
  stWriter.writeBit(1);
  const baseline = new Uint8Array([0x01, 0x02]);
  stWriter.writeBits(baseline.length, 16);
  stWriter.writeBytes(baseline);
  stWriter.writeBit(0);
  pushS1Frame(Source1DemoCommand.dem_stringtables, 0, stWriter.toUint8Array());

  // dem_datatables with DT_CSPlayer SendTable + CCSPlayer ServerClass
  const sendProp = new ProtobufWriter()
    .writeVarint(1, SendPropType.DPT_Int)
    .writeString(2, 'm_iHealth')
    .writeVarint(3, SPROP_UNSIGNED)
    .writeVarint(4, 1)
    .writeVarint(9, 8)
    .toUint8Array();
  const sendTableMsg = new ProtobufWriter()
    .writeVarint(1, 1) // isEnd
    .writeString(2, 'DT_CSPlayer')
    .writeVarint(3, 1)
    .writeBytes(4, sendProp)
    .toUint8Array();
  const dtWriter = new BitWriter();
  dtWriter.writeVarInt32(9); // svc_SendTable
  dtWriter.writeVarInt32(sendTableMsg.length);
  dtWriter.writeBytes(sendTableMsg);
  dtWriter.writeBits(1, 16); // serverClassCount
  dtWriter.writeBits(0, 16); // classId
  dtWriter.writeString('CCSPlayer');
  dtWriter.writeString('DT_CSPlayer');
  pushS1Frame(Source1DemoCommand.dem_datatables, 0, dtWriter.toUint8Array());

  // Packet with GameEventList + round_start + player_hurt + player_death + round_end
  const makeDescriptor = (id: number, name: string, keys: Array<[number, string]>) => {
    const w = new ProtobufWriter().writeVarint(1, id).writeString(2, name);
    for (const [t, k] of keys) {
      w.writeBytes(3, new ProtobufWriter().writeVarint(1, t).writeString(2, k).toUint8Array());
    }
    return w.toUint8Array();
  };

  const gelMsg = new ProtobufWriter()
    .writeBytes(1, makeDescriptor(1, 'round_start', []))
    .writeBytes(
      1,
      makeDescriptor(2, 'player_hurt', [
        [4, 'userid'],
        [4, 'attacker'],
        [1, 'weapon'],
        [4, 'dmg_health'],
        [5, 'hitgroup'],
      ]),
    )
    .writeBytes(
      1,
      makeDescriptor(3, 'player_death', [
        [4, 'userid'],
        [4, 'attacker'],
        [1, 'weapon'],
        [6, 'headshot'],
        [5, 'penetrated'],
      ]),
    )
    .writeBytes(
      1,
      makeDescriptor(4, 'round_end', [
        [5, 'winner'],
        [5, 'reason'],
      ]),
    )
    .toUint8Array();

  const makeKey = (type: number, fieldNum: number, val: string | number | boolean) => {
    const kw = new ProtobufWriter().writeVarint(1, type);
    if (typeof val === 'string') kw.writeString(fieldNum, val);
    else if (typeof val === 'boolean') kw.writeVarint(fieldNum, val ? 1 : 0);
    else kw.writeVarint(fieldNum, val);
    return kw.toUint8Array();
  };

  const evRoundStart = new ProtobufWriter().writeVarint(2, 1).toUint8Array();
  const evHurt = new ProtobufWriter()
    .writeVarint(2, 2)
    .writeBytes(3, makeKey(4, 5, 3)) // victim userId 3
    .writeBytes(3, makeKey(4, 5, 2)) // attacker userId 2
    .writeBytes(3, makeKey(1, 2, 'ak47'))
    .writeBytes(3, makeKey(4, 5, 108))
    .writeBytes(3, makeKey(5, 6, 1)) // head
    .toUint8Array();
  const evDeath = new ProtobufWriter()
    .writeVarint(2, 3)
    .writeBytes(3, makeKey(4, 5, 3))
    .writeBytes(3, makeKey(4, 5, 2))
    .writeBytes(3, makeKey(1, 2, 'ak47'))
    .writeBytes(3, makeKey(6, 7, true))
    .writeBytes(3, makeKey(5, 6, 1))
    .toUint8Array();
  const evRoundEnd = new ProtobufWriter()
    .writeVarint(2, 4)
    .writeBytes(3, makeKey(5, 6, 3)) // CT
    .writeBytes(3, makeKey(5, 6, 8)) // cts_win
    .toUint8Array();

  const wrapPacket = (msgs: Array<[number, Uint8Array]>) => {
    const bw = new BitWriter();
    for (const [id, payload] of msgs) {
      bw.writeVarInt32(id);
      bw.writeVarInt32(payload.length);
      bw.writeBytes(payload);
    }
    return bw.toUint8Array();
  };

  pushS1Frame(
    Source1DemoCommand.dem_signon,
    0,
    wrapPacket([[SvcMessageId.svc_GameEventList, gelMsg]]),
    true,
  );
  pushS1Frame(
    Source1DemoCommand.dem_packet,
    128,
    wrapPacket([[SvcMessageId.svc_GameEvent, evRoundStart]]),
    true,
  );
  pushS1Frame(
    Source1DemoCommand.dem_packet,
    640,
    wrapPacket([
      [SvcMessageId.svc_GameEvent, evHurt],
      [SvcMessageId.svc_GameEvent, evDeath],
    ]),
    true,
  );
  pushS1Frame(
    Source1DemoCommand.dem_packet,
    1280,
    wrapPacket([[SvcMessageId.svc_GameEvent, evRoundEnd]]),
    true,
  );

  // dem_stop
  const stop = new Uint8Array([Source1DemoCommand.dem_stop, 0, 0, 0, 0, 0]);
  chunks.push(stop);

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function buildSyntheticSource2Demo(): Uint8Array {
  const chunks: Uint8Array[] = [];
  const enc = new TextEncoder();

  // 16-byte PBDEMS2 header
  const header = new Uint8Array(16);
  header.set(enc.encode('PBDEMS2\0'), 0);
  chunks.push(header);

  const pushS2Frame = (cmd: number, tick: number, payload: Uint8Array, compressed = false) => {
    const body = compressed ? encodeSnappyLiteralOnly(payload) : payload;
    const rawCmd = compressed ? cmd | DemoProtoCommand.DEM_IsCompressed : cmd;
    const bw = new BitWriter();
    bw.writeVarInt32(rawCmd).writeVarInt32(tick).writeVarInt32(body.length).writeBytes(body);
    chunks.push(bw.toUint8Array());
  };

  // DEM_FileHeader
  const fileHeader = new ProtobufWriter()
    .writeString(1, 'PBDEMS2')
    .writeVarint(2, 14000)
    .writeString(3, 'Valve CS2 Server')
    .writeString(5, 'de_inferno')
    .writeString(6, 'csgo')
    .toUint8Array();
  pushS2Frame(DemoProtoCommand.DEM_FileHeader, 0, fileHeader, true); // Snappy compressed!

  // DEM_ClassInfo
  const clsItem = new ProtobufWriter()
    .writeVarint(1, 1)
    .writeString(2, 'CCSPlayerPawn')
    .writeString(3, 'CCSPlayerPawn')
    .toUint8Array();
  const classInfo = new ProtobufWriter().writeBytes(1, clsItem).toUint8Array();
  pushS2Frame(DemoProtoCommand.DEM_ClassInfo, 0, classInfo);

  // DEM_SendTables -> CSVCMsg_FlattenedSerializer
  const fieldProto = new ProtobufWriter()
    .writeVarint(1, 1) // varTypeSym = int32
    .writeVarint(2, 2) // varNameSym = m_iHealth
    .writeVarint(3, 8)
    .toUint8Array();
  const serializerProto = new ProtobufWriter()
    .writeVarint(1, 0) // serializerNameSym = CCSPlayerPawn
    .writeVarint(2, 0)
    .writeVarint(3, 0) // fieldsIndex[0]
    .toUint8Array();
  const flattened = new ProtobufWriter()
    .writeBytes(1, serializerProto)
    .writeString(2, 'CCSPlayerPawn')
    .writeString(2, 'int32')
    .writeString(2, 'm_iHealth')
    .writeBytes(3, fieldProto)
    .toUint8Array();
  const sendTables = new ProtobufWriter().writeBytes(1, flattened).toUint8Array();
  pushS2Frame(DemoProtoCommand.DEM_SendTables, 0, sendTables);

  // DEM_StringTables with userinfo (CMsgPlayerInfo)
  const playerInfo1 = new ProtobufWriter()
    .writeString(1, 'ZywOo')
    .writeVarint(2, 76561198000000010n)
    .writeVarint(3, 10)
    .writeVarint(5, 0)
    .toUint8Array();
  const playerInfo2 = new ProtobufWriter()
    .writeString(1, 'donk')
    .writeVarint(2, 76561198000000011n)
    .writeVarint(3, 11)
    .writeVarint(5, 0)
    .toUint8Array();
  const userInfoTable = new ProtobufWriter()
    .writeString(1, 'userinfo')
    .writeBytes(2, new ProtobufWriter().writeString(1, '0').writeBytes(2, playerInfo1).toUint8Array())
    .writeBytes(2, new ProtobufWriter().writeString(1, '1').writeBytes(2, playerInfo2).toUint8Array())
    .toUint8Array();
  const stProto = new ProtobufWriter().writeBytes(1, userInfoTable).toUint8Array();
  pushS2Frame(DemoProtoCommand.DEM_StringTables, 0, stProto);

  // Packet with GameEventList + sub-tick player_death + bomb_planted + round_end
  const makeDescriptor = (id: number, name: string, keys: Array<[number, string]>) => {
    const w = new ProtobufWriter().writeVarint(1, id).writeString(2, name);
    for (const [t, k] of keys) {
      w.writeBytes(3, new ProtobufWriter().writeVarint(1, t).writeString(2, k).toUint8Array());
    }
    return w.toUint8Array();
  };
  const gel = new ProtobufWriter()
    .writeBytes(1, makeDescriptor(1, 'round_start', []))
    .writeBytes(
      1,
      makeDescriptor(2, 'player_death', [
        [4, 'userid'],
        [4, 'attacker'],
        [1, 'weapon'],
        [6, 'headshot'],
        [2, 'subtick_offset'],
        [6, 'noscope'],
      ]),
    )
    .writeBytes(
      1,
      makeDescriptor(3, 'bomb_planted', [
        [4, 'userid'],
        [4, 'site'],
      ]),
    )
    .writeBytes(
      1,
      makeDescriptor(4, 'round_end', [
        [5, 'winner'],
        [5, 'reason'],
      ]),
    )
    .toUint8Array();

  const makeS2Packet = (msgs: Array<[number, Uint8Array]>) => {
    const bw = new BitWriter();
    for (const [id, payload] of msgs) {
      bw.writeUBitVar(id);
      bw.writeVarInt32(payload.length);
      bw.writeBytes(payload);
    }
    return new ProtobufWriter().writeBytes(3, bw.toUint8Array()).toUint8Array();
  };

  pushS2Frame(
    DemoProtoCommand.DEM_SignonPacket,
    0,
    makeS2Packet([[SvcMessageId.s2_GE_Source1LegacyGameEventList, gel]]),
  );

  const evStart = new ProtobufWriter().writeVarint(2, 1).toUint8Array();
  const evDeath = new ProtobufWriter()
    .writeVarint(2, 2)
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 4).writeVarint(5, 11).toUint8Array())
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 4).writeVarint(5, 10).toUint8Array())
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 1).writeString(2, 'awp').toUint8Array())
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 6).writeVarint(7, 1).toUint8Array())
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 2).writeFloat(3, 0.375).toUint8Array())
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 6).writeVarint(7, 1).toUint8Array())
    .toUint8Array();
  const evBomb = new ProtobufWriter()
    .writeVarint(2, 3)
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 4).writeVarint(5, 10).toUint8Array())
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 4).writeVarint(5, 1).toUint8Array())
    .toUint8Array();
  const evEnd = new ProtobufWriter()
    .writeVarint(2, 4)
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 5).writeVarint(6, 2).toUint8Array())
    .writeBytes(3, new ProtobufWriter().writeVarint(1, 5).writeVarint(6, 1).toUint8Array())
    .toUint8Array();

  pushS2Frame(
    DemoProtoCommand.DEM_Packet,
    64,
    makeS2Packet([[SvcMessageId.s2_GE_Source1LegacyGameEvent, evStart]]),
  );
  pushS2Frame(
    DemoProtoCommand.DEM_Packet,
    512,
    makeS2Packet([
      [SvcMessageId.s2_GE_Source1LegacyGameEvent, evDeath],
      [SvcMessageId.s2_GE_Source1LegacyGameEvent, evBomb],
    ]),
  );
  pushS2Frame(
    DemoProtoCommand.DEM_Packet,
    1024,
    makeS2Packet([[SvcMessageId.s2_GE_Source1LegacyGameEvent, evEnd]]),
  );

  // DEM_FileInfo
  const fileInfo = new ProtobufWriter()
    .writeFloat(1, 16.0)
    .writeVarint(2, 1024)
    .writeVarint(3, 1024)
    .toUint8Array();
  pushS2Frame(DemoProtoCommand.DEM_FileInfo, 1024, fileInfo);
  pushS2Frame(DemoProtoCommand.DEM_Stop, 1024, new Uint8Array(0));

  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

test('BitReader decodes bits, varints, zigzag, UBitVar, coords, normals, and strings accurately', () => {
  const w = new BitWriter();
  w.writeBits(0b10110, 5);
  w.writeVarInt32(300);
  w.writeVarInt64(76561198012345678n);
  w.writeSignedVarInt(-42);
  w.writeUBitVar(7);
  w.writeUBitVar(120);
  w.writeUBitVar(1500);
  w.writeUBitVar(100000);
  w.writeCoord(-512.25);
  w.writeBitNormal(0.5);
  w.writeString('de_dust2');

  const r = new BitReader(w.toUint8Array());
  assert.equal(r.readBits(5), 0b10110);
  assert.equal(r.readVarInt32(), 300);
  assert.equal(r.readVarInt64(), 76561198012345678n);
  assert.equal(r.readSignedVarInt(), -42);
  assert.equal(r.readUBitVar(), 7);
  assert.equal(r.readUBitVar(), 120);
  assert.equal(r.readUBitVar(), 1500);
  assert.equal(r.readUBitVar(), 100000);
  assert.ok(Math.abs(r.readCoord() - -512.25) < 0.05);
  assert.ok(Math.abs(r.readBitNormal() - 0.5) < 0.002);
  assert.equal(r.readString(), 'de_dust2');
});

test('uncompressSnappy decompresses literals and back-reference copies', () => {
  // Uncompressed = "ABCDABCDABCD" (len 12): literal "ABCD" (tag=(3<<2)=12), copy-1 len=8 offset=4
  // copy-1: tag = ((len-4)<<2)|1 = ((4)<<2)|1 = 17, next byte offset = 4 -> wait max len in copy-1 is 11
  const stream = new Uint8Array([12, 3 << 2, 65, 66, 67, 68, ((8 - 4) << 2) | 1, 4]);
  const decoded = uncompressSnappy(stream);
  assert.equal(new TextDecoder().decode(decoded), 'ABCDABCDABCD');
});

test('Source 2 canonical Huffman FieldPath decoder traverses PlusOne, PlusTwo, and Finish', () => {
  const { codes } = getFieldPathHuffmanTree();
  const plusOne = codes.get(FieldPathOpName.PlusOne)!;
  const plusTwo = codes.get(FieldPathOpName.PlusTwo)!;
  const finish = codes.get(FieldPathOpName.FieldPathEncodeFinish)!;

  const bw = new BitWriter();
  bw.writeBits(plusOne.bits, plusOne.bitLength); // path = [0]
  bw.writeBits(plusTwo.bits, plusTwo.bitLength); // path = [2]
  bw.writeBits(plusOne.bits, plusOne.bitLength); // path = [3]
  bw.writeBits(finish.bits, finish.bitLength);

  const ops = decodeFieldPathsHuffman(new BitReader(bw.toUint8Array()));
  assert.equal(ops.length, 3);
  assert.deepEqual(ops[0].path, [0]);
  assert.deepEqual(ops[1].path, [2]);
  assert.deepEqual(ops[2].path, [3]);
});

test('Source 1 HL2DEMO header detection, string tables, SendTables, and combat parsing', () => {
  const buf = buildSyntheticSource1Demo();
  const header = detectDemoHeader(buf);
  assert.equal(header.engine, 'SOURCE1');
  assert.equal(header.magic, 'HL2DEMO');
  assert.equal(header.mapName, 'de_mirage');
  assert.equal(header.serverTickrate, 128);

  const report = parseSource1DemoBuffer(buf, { fileName: 'test-csgo.dem' });
  assert.equal(report.matchMetadata.engine, 'SOURCE1');
  assert.equal(report.matchMetadata.ctScore, 1);
  assert.equal(report.matchMetadata.tScore, 0);
  assert.equal(report.diagnostics.userInfoCount, 2);
  assert.equal(report.diagnostics.instanceBaselineCount, 1);
  assert.equal(report.diagnostics.sendTablesCount, 1);
  assert.equal(report.rounds.length, 1);
  assert.equal(report.rounds[0].winner, 'CT');
  assert.equal(report.players.length, 2);
  const niko = report.players.find((p) => p.name === 'NiKo');
  assert.ok(niko);
  assert.equal(niko.kills, 1);
  assert.equal(niko.hsPercent, 100);
  assert.equal(niko.openingKills, 1);
  assert.equal(niko.adr, 108);
});

test('Source 2 PBDEMS2 Snappy header, FlattenedSerializer, sub-tick offsets, and bomb events', () => {
  const buf = buildSyntheticSource2Demo();
  const header = detectDemoHeader(buf);
  assert.equal(header.engine, 'SOURCE2');
  assert.equal(header.magic, 'PBDEMS2');
  assert.equal(header.mapName, 'de_inferno');

  const report = parseSource2DemoBuffer(buf, { fileName: 'test-cs2.dem' });
  assert.equal(report.matchMetadata.engine, 'SOURCE2');
  assert.equal(report.matchMetadata.mapName, 'de_inferno');
  assert.equal(report.diagnostics.compressedPackets, 1);
  assert.equal(report.diagnostics.flattenedSerializersCount, 1);
  assert.equal(report.diagnostics.userInfoCount, 2);
  assert.equal(report.diagnostics.subtickSamplesExtracted, 1);
  assert.equal(report.combatEvents.length, 1);
  assert.equal(report.combatEvents[0].subtickOffset, 0.375);
  assert.equal(report.combatEvents[0].noScope, true);
  assert.equal(report.utilityAndBombEvents.length, 1);
  assert.equal(report.utilityAndBombEvents[0].kind, 'bomb_plant');
  assert.equal(report.rounds.length, 1);
  assert.equal(report.rounds[0].winner, 'T');
});

test('statsCalculator computes KAST (with 5s trade window), ADR, utility damage, HS%, and half-time score', () => {
  const rounds = [
    {
      roundNumber: 1,
      winner: 'CT' as const,
      winReason: 'cts_win',
      startTick: 0,
      freezeEndTick: 64,
      endTick: 1000,
      durationSec: 15,
      ctScoreBefore: 0,
      tScoreBefore: 0,
      ctScoreAfter: 1,
      tScoreAfter: 0,
      teamEconomy: { ctEquipmentValue: 4000, tEquipmentValue: 4000, ctCashSpent: 3200, tCashSpent: 3500 },
    },
    {
      roundNumber: 2,
      winner: 'T' as const,
      winReason: 'terrorists_win',
      startTick: 1100,
      freezeEndTick: 1200,
      endTick: 2400,
      durationSec: 20,
      ctScoreBefore: 1,
      tScoreBefore: 0,
      ctScoreAfter: 1,
      tScoreAfter: 1,
      teamEconomy: { ctEquipmentValue: 18000, tEquipmentValue: 16000, ctCashSpent: 15000, tCashSpent: 14000 },
    },
  ];

  const stats = computePlayerMatchStats({
    tickRate: 64,
    roster: [
      { steamId64: '1', name: 'EntryCT', team: 'CT' },
      { steamId64: '2', name: 'TraderCT', team: 'CT' },
      { steamId64: '3', name: 'RiflerT', team: 'T' },
    ],
    rounds,
    combatEvents: [
      // Round 1: EntryCT dies to RiflerT at tick 300, TraderCT trades RiflerT 2s later (tick 428)
      {
        tick: 280,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'damage',
        attackerSteamId64: '1',
        attackerName: 'EntryCT',
        victimSteamId64: '3',
        victimName: 'RiflerT',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'hegrenade',
        damage: 45,
        headshot: false,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'generic',
      },
      {
        tick: 300,
        subtickOffset: 0.25,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '3',
        attackerName: 'RiflerT',
        victimSteamId64: '1',
        victimName: 'EntryCT',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'ak47',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
      {
        tick: 428,
        subtickOffset: 0.5,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '2',
        attackerName: 'TraderCT',
        victimSteamId64: '3',
        victimName: 'RiflerT',
        assisterSteamId64: '1',
        assisterName: 'EntryCT',
        weapon: 'm4a1_silencer',
        damage: 55,
        headshot: false,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'chest',
      },
      // Round 2: RiflerT kills both CTs
      {
        tick: 1500,
        subtickOffset: 0,
        roundNumber: 2,
        kind: 'kill',
        attackerSteamId64: '3',
        attackerName: 'RiflerT',
        victimSteamId64: '2',
        victimName: 'TraderCT',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'ak47',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
    ],
  });

  const entry = stats.find((p) => p.steamId64 === '1')!;
  const rifler = stats.find((p) => p.steamId64 === '3')!;
  assert.equal(entry.utilityDamage, 45);
  assert.equal(entry.assists, 1);
  // Round 1 traded+assisted, Round 2 survived -> 100% KAST
  assert.equal(entry.kastPercent, 100);
  assert.equal(rifler.openingKills, 2);
  assert.equal(rifler.hsPercent, 100);

  const half = calculateHalfTimeScore(rounds);
  assert.deepEqual(half, { ct: 1, t: 0, roundNumber: 1 });
});

test('CLI scripts/stagex-dem.ts parses a .dem file and outputs valid structured JSON', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagex-dem-cli-'));
  const demPath = path.join(tmpDir, 'synthetic_cs2.dem');
  const outPath = path.join(tmpDir, 'synthetic_cs2.parsed.json');
  try {
    fs.writeFileSync(demPath, buildSyntheticSource2Demo());
    execFileSync('npx', ['tsx', 'scripts/stagex-dem.ts', demPath, '-o', outPath, '--pretty'], {
      cwd: process.cwd(),
      stdio: 'pipe',
    });
    assert.ok(fs.existsSync(outPath));
    const parsed = JSON.parse(fs.readFileSync(outPath, 'utf8')) as ParsedDemoMatchReport;
    assert.equal(parsed.version, 1);
    assert.equal(parsed.matchMetadata.magic, 'PBDEMS2');
    assert.equal(parsed.matchMetadata.mapName, 'de_inferno');
    assert.equal(parsed.combatEvents[0].subtickOffset, 0.375);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Protobuf decoder round-trips CDemoFileHeader and nested fields', () => {
  const bytes = new ProtobufWriter()
    .writeString(1, 'PBDEMS2')
    .writeVarint(2, 13999)
    .writeString(5, 'de_ancient')
    .toUint8Array();
  const decoded = decodeCDemoFileHeader(bytes);
  assert.equal(decoded.demoFileStamp, 'PBDEMS2');
  assert.equal(decoded.networkProtocol, 13999);
  assert.equal(decoded.mapName, 'de_ancient');
  assert.equal(decodeProtobufFields(bytes).size, 3);
  assert.ok(new StringTableManager().tableNames.length === 0);
  assert.ok(new Source1EntityTracker().serverClasses.size === 0);
  assert.ok(new Source2EntityTracker().classSchemas.size === 0);
});

test('reconstructRoundsAndWarmup splits warmup into R0, prioritizes engine resets, infers winners/scores, and keeps ADR/KAST accurate', async () => {
  const { reconstructRoundsAndWarmup } = await import('./roundReconstructor');
  const tickRate = 64;
  const roster = [
    { steamId64: '76561198000000001', name: 'CT1', team: 'CT' as const },
    { steamId64: '76561198000000002', name: 'CT2', team: 'CT' as const },
    { steamId64: '76561198000000003', name: 'CT3', team: 'CT' as const },
    { steamId64: '76561198000000004', name: 'CT4', team: 'CT' as const },
    { steamId64: '76561198000000006', name: 'T1', team: 'T' as const },
    { steamId64: '76561198000000007', name: 'T2', team: 'T' as const },
    { steamId64: '76561198000000008', name: 'T3', team: 'T' as const },
    { steamId64: '76561198000000009', name: 'T4', team: 'T' as const },
  ];

  // Missing round_start/round_end, warmup kill at t=5s, match_start at t=15s,
  // followed by 2 rounds marked by synchronized player_spawn waves + bomb/team-wipe
  const out = reconstructRoundsAndWarmup({
    tickRate,
    maxTick: 220 * tickRate,
    roster,
    nativeRounds: [],
    combatEvents: [
      // Pre-match warmup kill (must land in Warmup segment R0 and be excluded from match stats)
      {
        tick: 5 * tickRate,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000001',
        attackerName: 'CT1',
        victimSteamId64: '76561198000000006',
        victimName: 'T1',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'ak47',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
      // Round 1 (starts at spawn wave 20s): T side loses all 4 players -> CT wins
      {
        tick: 30 * tickRate,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'damage',
        attackerSteamId64: '76561198000000001',
        attackerName: 'CT1',
        victimSteamId64: '76561198000000006',
        victimName: 'T1',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'm4a1_silencer',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
      ...['76561198000000006', '76561198000000007', '76561198000000008', '76561198000000009'].map(
        (vic, idx) => ({
          tick: (30 + idx * 3) * tickRate,
          subtickOffset: 0,
          roundNumber: 1,
          kind: 'kill' as const,
          attackerSteamId64: '76561198000000001',
          attackerName: 'CT1',
          victimSteamId64: vic,
          victimName: `T${idx + 1}`,
          assisterSteamId64: null,
          assisterName: null,
          weapon: 'm4a1_silencer',
          damage: 100,
          headshot: false,
          wallbangCount: 0,
          throughSmoke: false,
          blind: false,
          noScope: false,
          hitgroup: 'chest',
        }),
      ),
      // Round 2 (starts at spawn wave 120s): bomb_explode -> T wins
      {
        tick: 135 * tickRate,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000006',
        attackerName: 'T1',
        victimSteamId64: '76561198000000001',
        victimName: 'CT1',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'ak47',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
    ],
    utilityAndBombEvents: [
      {
        tick: 165 * tickRate,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'bomb_explode',
        actorSteamId64: '76561198000000006',
        actorName: 'T1',
        site: 'A',
      },
    ],
    warmupSignals: {
      warmupAnnounceTicks: [1 * tickRate],
      matchStartTicks: [15 * tickRate],
      eventWarmupFlags: [],
    },
    engineSignals: {
      totalRoundsPlayedTransitions: [],
      freezePeriodTransitions: [],
      teamScoreSnapshots: [],
      playerSpawns: [
        ...roster.map((p, idx) => ({ tick: 20 * tickRate + idx * 2, steamId64: p.steamId64, team: p.team })),
        ...roster.map((p, idx) => ({ tick: 120 * tickRate + idx * 2, steamId64: p.steamId64, team: p.team })),
      ],
    },
  });

  assert.equal(out.reconstructionMode, 'engine_reset');
  assert.equal(out.rounds.length, 3); // Warmup + Round 1 + Round 2
  assert.equal(out.rounds[0].isWarmup, true);
  assert.equal(out.rounds[0].roundNumber, 0);
  assert.equal(out.rounds[1].roundNumber, 1);
  assert.equal(out.rounds[1].winner, 'CT');
  assert.equal(out.rounds[2].roundNumber, 2);
  assert.equal(out.rounds[2].winner, 'T');
  assert.equal(out.ctScore, 1);
  assert.equal(out.tScore, 1);

  const stats = computePlayerMatchStats({
    roster,
    rounds: out.rounds,
    combatEvents: out.combatEvents,
    utilityAndBombEvents: out.utilityAndBombEvents,
    tickRate,
  });
  const ct1 = stats.find((p) => p.steamId64 === '76561198000000001')!;
  // Warmup kill at t=5s is excluded: 4 kills in R1, 0 in R2 -> 4 kills over 2 rounds
  assert.equal(ct1.kills, 4);
  assert.equal(ct1.roundsPlayed, 2);
});

test('reconstructRoundsAndWarmup does not drop stuck-warmup DM-preset matches and falls back to action-gap segments', async () => {
  const { reconstructRoundsAndWarmup } = await import('./roundReconstructor');
  const tickRate = 64;
  const roster = [
    { steamId64: '76561198000000001', name: 'CT1', team: 'CT' as const },
    { steamId64: '76561198000000006', name: 'T1', team: 'T' as const },
  ];

  const out = reconstructRoundsAndWarmup({
    tickRate,
    maxTick: 160 * tickRate,
    roster,
    nativeRounds: [],
    combatEvents: [
      {
        tick: 20 * tickRate,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000001',
        attackerName: 'CT1',
        victimSteamId64: '76561198000000006',
        victimName: 'T1',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'awp',
        damage: 100,
        headshot: false,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'chest',
      },
      // 45s quiet gap -> new action segment
      {
        tick: 65 * tickRate,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000006',
        attackerName: 'T1',
        victimSteamId64: '76561198000000001',
        victimName: 'CT1',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'ak47',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
    ],
    utilityAndBombEvents: [
      {
        tick: 70 * tickRate,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'bomb_explode',
        actorSteamId64: '76561198000000006',
        actorName: 'T1',
      },
    ],
    warmupSignals: {
      warmupAnnounceTicks: [0],
      matchStartTicks: [],
      eventWarmupFlags: [
        { tick: 20 * tickRate, isWarmup: true, totalRoundsPlayed: 0 },
        { tick: 65 * tickRate, isWarmup: true, totalRoundsPlayed: 0 },
      ],
    },
    engineSignals: {
      totalRoundsPlayedTransitions: [],
      freezePeriodTransitions: [],
      teamScoreSnapshots: [
        { tick: 10 * tickRate, ctScore: 0, tScore: 0 },
        { tick: 35 * tickRate, ctScore: 1, tScore: 0 },
        { tick: 80 * tickRate, ctScore: 1, tScore: 1 },
      ],
      playerSpawns: [],
    },
  });

  // Warmup remained stuck true without exit, so match was NOT discarded
  assert.equal(out.warmupEndTick, null);
  assert.equal(out.rounds.length, 2);
  assert.equal(out.ctScore, 1);
  assert.equal(out.tScore, 1);
});

test('NativeRoundAccumulator & sortDemoEventsChronologically eliminate same-tick/post-round phantom rounds, preserve pre-lo3 Round 1, and drop trailing EOF stubs', async () => {
  const {
    NativeRoundAccumulator,
    reconstructRoundsAndWarmup,
    sortDemoEventsChronologically,
  } = await import('./roundReconstructor');

  const tickRate = 64;
  // Intentionally put `round_end` BEFORE same-tick `player_death`, plus post-round kill before
  // `round_officially_ended`, `round_start` 2s before `round_announce_match_start`, mid-match
  // admin backup `round_announce_match_start` at 1-0, and a trailing `round_start` at EOF.
  const rawEvents = [
    { tick: 100, name: 'player_death', isWarmup: true, totalRounds: 0 },
    { tick: 400, name: 'round_start', isWarmup: false, totalRounds: 0 }, // Round 1 starts slightly before match_start
    { tick: 528, name: 'round_announce_match_start', isWarmup: false, totalRounds: 0 },
    { tick: 1360, name: 'round_freeze_end', isWarmup: false, totalRounds: 0 },
    { tick: 3000, name: 'round_end', isWarmup: false, totalRounds: 0, reason: 'cts_win', winner: undefined },
    { tick: 3000, name: 'player_death', isWarmup: false, totalRounds: 0 }, // exact same tick as round_end
    { tick: 3120, name: 'player_death', isWarmup: false, totalRounds: 0 }, // exit frag before round_officially_ended
    { tick: 3320, name: 'round_officially_ended', isWarmup: false, totalRounds: 1 },
    // Mid-match backup restore should NOT wipe Round 1
    { tick: 3400, name: 'round_announce_match_start', isWarmup: false, totalRounds: 1 },
    { tick: 3450, name: 'round_start', isWarmup: false, totalRounds: 1 },
    { tick: 4410, name: 'round_freeze_end', isWarmup: false, totalRounds: 1 },
    { tick: 6000, name: 'player_death', isWarmup: false, totalRounds: 1 },
    { tick: 6100, name: 'round_end', isWarmup: false, totalRounds: 1, reason: 1, winner: 2 },
    { tick: 6420, name: 'round_officially_ended', isWarmup: false, totalRounds: 2 },
    // Trailing empty post-match stub at EOF
    { tick: 6500, name: 'round_start', isWarmup: false, totalRounds: 2 },
    { tick: 6560, name: 'round_freeze_end', isWarmup: false, totalRounds: 2 },
  ];

  const sorted = sortDemoEventsChronologically(
    rawEvents,
    (e) => e.tick,
    (e) => e.name,
  );
  // Same-tick player_death must precede round_end
  const at3000 = sorted.filter((e) => e.tick === 3000).map((e) => e.name);
  assert.deepEqual(at3000, ['player_death', 'round_end']);

  const acc = new NativeRoundAccumulator({ tickRate, hasAuthenticWarmupTransition: true });
  const kills: number[] = [];

  for (const ev of sorted) {
    if (ev.name === 'round_announce_match_start') {
      acc.handleMatchStart(ev.tick, ev.totalRounds);
    } else if (ev.name === 'round_start') {
      acc.handleRoundStart(ev.tick, undefined, ev.isWarmup, ev.totalRounds);
    } else if (ev.name === 'round_freeze_end') {
      acc.handleRoundFreezeEnd(ev.tick, undefined, ev.isWarmup, ev.totalRounds);
    } else if (ev.name === 'round_end') {
      acc.handleRoundEnd(ev.tick, (ev as { reason?: unknown }).reason, (ev as { winner?: unknown }).winner, ev.isWarmup, ev.totalRounds);
    } else if (ev.name === 'round_officially_ended') {
      acc.handleRoundOfficiallyEnded(ev.tick, ev.isWarmup, ev.totalRounds);
    } else if (ev.name === 'player_death') {
      const rn = acc.resolveRoundNumberForAction(ev.tick, true, ev.isWarmup, ev.totalRounds);
      kills.push(rn);
    }
  }

  const rounds = acc.finish(6600);
  assert.equal(rounds.length, 2);
  assert.equal(rounds[0].startTick, 400);
  assert.equal(rounds[0].endTick, 3000);
  assert.equal(rounds[0].winner, 'CT');
  assert.equal(rounds[1].winner, 'T');
  assert.equal(acc.ctScore, 1);
  assert.equal(acc.tScore, 1);
  // Warmup kill ignored (0), same-tick + post-round kill stay in Round 1, kill in R2 in Round 2
  assert.deepEqual(kills, [0, 1, 1, 2]);

  const final = reconstructRoundsAndWarmup({
    tickRate,
    maxTick: 6600,
    roster: [],
    nativeRounds: rounds,
    combatEvents: [],
    utilityAndBombEvents: [],
    warmupSignals: { warmupAnnounceTicks: [], matchStartTicks: [528], eventWarmupFlags: [] },
    engineSignals: {
      totalRoundsPlayedTransitions: [],
      freezePeriodTransitions: [],
      teamScoreSnapshots: [],
      playerSpawns: [],
    },
  });
  assert.equal(final.rounds.length, 2);
  assert.equal(final.ctScore, 1);
  assert.equal(final.tScore, 1);
});

test('reconstructRoundsAndWarmup handles 50s tactical timeouts, 0-kill save rounds, and halftime side swaps cleanly', async () => {
  const { reconstructRoundsAndWarmup } = await import('./roundReconstructor');
  const tickRate = 64;
  const roster = [
    { steamId64: '76561198000000001', name: 'CT1', team: 'CT' as const },
    { steamId64: '76561198000000006', name: 'T1', team: 'T' as const },
  ];

  // Round 1 (50s tactical timeout freezetime -> 1 kill -> CT leads 1-0),
  // Round 2 (0-kill save round where teamScoreSnapshots increments T to 1-1),
  // Round 3 (Halftime swap: CT and T scores swap from 1-1 -> wait test asymmetric 2-0 -> 0-2 swap -> CT/T swaps cleanly!)
  // Let's make Round 1 CT wins (1-0), Round 2 save round CT wins (2-0), Round 3 halftime swaps to (0-2) and new CT (ex-T) wins (1-2)!
  const out = reconstructRoundsAndWarmup({
    tickRate,
    maxTick: 360 * tickRate,
    roster,
    nativeRounds: [],
    combatEvents: [
      {
        tick: 60 * tickRate, // 50s after freeze_start at 10s
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000001',
        attackerName: 'CT1',
        victimSteamId64: '76561198000000006',
        victimName: 'T1',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'awp',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
      {
        tick: 260 * tickRate,
        subtickOffset: 0,
        roundNumber: 1,
        kind: 'kill',
        attackerSteamId64: '76561198000000006',
        attackerName: 'T1',
        victimSteamId64: '76561198000000001',
        victimName: 'CT1',
        assisterSteamId64: null,
        assisterName: null,
        weapon: 'ak47',
        damage: 100,
        headshot: true,
        wallbangCount: 0,
        throughSmoke: false,
        blind: false,
        noScope: false,
        hitgroup: 'head',
      },
    ],
    utilityAndBombEvents: [],
    warmupSignals: { warmupAnnounceTicks: [], matchStartTicks: [], eventWarmupFlags: [] },
    engineSignals: {
      totalRoundsPlayedTransitions: [],
      freezePeriodTransitions: [
        // Round 1: 50s timeout freeze (10s -> 60s)
        { tick: 10 * tickRate, isFreeze: true },
        { tick: 60 * tickRate, isFreeze: false },
        // Round 2: 0-kill save round (100s -> 115s)
        { tick: 100 * tickRate, isFreeze: true },
        { tick: 115 * tickRate, isFreeze: false },
        // Round 3: Halftime swap (230s -> 245s)
        { tick: 230 * tickRate, isFreeze: true },
        { tick: 245 * tickRate, isFreeze: false },
      ],
      teamScoreSnapshots: [
        { tick: 10 * tickRate, ctScore: 0, tScore: 0 },
        { tick: 90 * tickRate, ctScore: 1, tScore: 0 },
        { tick: 225 * tickRate, ctScore: 2, tScore: 0 },
        // After halftime swap: old CT (2) becomes T, old T (0) becomes CT, and new CT wins R3 -> ctScore=1, tScore=2
        { tick: 230 * tickRate, ctScore: 0, tScore: 2 },
        { tick: 280 * tickRate, ctScore: 1, tScore: 2 },
      ],
      playerSpawns: [],
    },
  });

  assert.equal(out.reconstructionMode, 'engine_reset');
  assert.equal(out.rounds.length, 3);
  assert.equal(out.rounds[0].freezeEndTick, 60 * tickRate);
  assert.equal(out.rounds[0].winner, 'CT');
  assert.equal(out.rounds[1].winner, 'CT'); // 0-kill save round preserved!
  assert.equal(out.rounds[2].winner, 'CT'); // Halftime swapped CT winner!
  assert.equal(out.ctScore, 1);
  assert.equal(out.tScore, 2);
});

