/**
 * StringTable registry & binary parser for Source 1 (`dem_stringtables` /
 * `svc_CreateStringTable` / `svc_UpdateStringTable`) and Source 2 (`CDemoStringTables` /
 * `CSVCMsg_CreateStringTable` / `CSVCMsg_UpdateStringTable`).
 *
 * Extracts `userinfo` (player names, SteamID64, userID, bot/HLTV flags) and
 * `instancebaseline` (default entity baseline byte payloads keyed by class ID).
 */

import { BitReader, uncompressSnappy } from './bitReader';
import {
  decodeCDemoStringTables,
  decodeCSVCMsgCreateStringTable,
  decodeCSVCMsgUpdateStringTable,
  decodeProtobufFields,
} from './protobufDecoder';

const TEXT_DECODER = new TextDecoder('utf-8', { fatal: false });

export interface ParsedUserInfoEntry {
  entitySlot: number;
  name: string;
  steamId64: string;
  userId: number;
  guid: string;
  isBot: boolean;
  isHltv: boolean;
}

export interface StringTableEntry {
  index: number;
  key: string;
  userData: Uint8Array;
}

export interface StringTableState {
  tableId: number;
  name: string;
  maxEntries: number;
  userDataFixedSize: boolean;
  userDataSizeBits: number;
  entries: Map<number, StringTableEntry>;
  entriesByKey: Map<string, StringTableEntry>;
}

const STEAM_ID64_INDIVIDUAL_OFFSET = 76561197960265728n;

function guidToSteamId64(guid: string, isBot: boolean): string {
  const trimmed = guid.trim();
  if (trimmed === 'BOT' || isBot) return 'BOT';
  const match = /^STEAM_[01]:([01]):(\d+)$/i.exec(trimmed);
  if (!match) return '';
  const authServer = BigInt(match[1]);
  const accountNumber = BigInt(match[2]);
  return String(STEAM_ID64_INDIVIDUAL_OFFSET + accountNumber * 2n + authServer);
}

/**
 * Decodes Source 1 `player_info_t` (struct size 340+ bytes) from `userinfo` string table userData.
 */
export function decodeSource1UserInfo(
  slot: number,
  data: Uint8Array,
  fallbackKey = '',
): ParsedUserInfoEntry | null {
  if (data.length < 150) {
    // Fallback if stored as protobuf CMsgPlayerInfo
    return decodeSource2UserInfo(slot, data, fallbackKey);
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // xuid at offset 8 (int64, big-endian in GOTV demos when little-endian looks unaligned or vice versa)
  const xuidLo = dv.getUint32(8, true);
  const xuidHi = dv.getUint32(12, true);
  const xuidLe = (BigInt(xuidHi) << 32n) | BigInt(xuidLo);
  const xuidBe =
    (BigInt(dv.getUint32(8, false)) << 32n) | BigInt(dv.getUint32(12, false));

  const readFixedCString = (offset: number, maxLen: number): string => {
    const end = Math.min(data.length, offset + maxLen);
    let zero = offset;
    while (zero < end && data[zero] !== 0) zero += 1;
    return TEXT_DECODER.decode(data.subarray(offset, zero)).trim();
  };

  const name = readFixedCString(16, 128) || fallbackKey || `Player ${slot + 1}`;
  const userId = dv.getInt32(144, true);
  const guid = readFixedCString(148, 33);
  const fakeplayerOffset = 148 + 33 + 3 + 4 + 128; // aligned to 4-byte boundary -> 316
  const isBot =
    (data.length > fakeplayerOffset ? data[fakeplayerOffset] !== 0 : false) ||
    guid.toUpperCase() === 'BOT';
  const isHltv = data.length > fakeplayerOffset + 1 ? data[fakeplayerOffset + 1] !== 0 : false;

  let steamId64 = '';
  if (xuidLe >= STEAM_ID64_INDIVIDUAL_OFFSET && xuidLe < 76561202255233024n) {
    steamId64 = String(xuidLe);
  } else if (xuidBe >= STEAM_ID64_INDIVIDUAL_OFFSET && xuidBe < 76561202255233024n) {
    steamId64 = String(xuidBe);
  } else {
    steamId64 = guidToSteamId64(guid, isBot);
  }
  if (!steamId64) {
    steamId64 = isBot ? `BOT_${userId || slot}` : `UID_${userId || slot}`;
  }

  return {
    entitySlot: slot,
    name,
    steamId64,
    userId,
    guid,
    isBot,
    isHltv,
  };
}

/**
 * Decodes Source 2 `CMsgPlayerInfo` protobuf userData inside `userinfo` string table.
 */
export function decodeSource2UserInfo(
  slot: number,
  data: Uint8Array,
  fallbackKey = '',
): ParsedUserInfoEntry | null {
  if (data.length === 0) return null;
  const fields = decodeProtobufFields(data);
  const nameBytes = fields.get(1)?.[0]?.bytes;
  const name = (nameBytes ? TEXT_DECODER.decode(nameBytes) : fallbackKey).trim();
  const xuidField = fields.get(2)?.[0];
  const steamidField = fields.get(4)?.[0];
  const userId = Number(fields.get(3)?.[0]?.varint ?? slot);
  const isBot = Number(fields.get(5)?.[0]?.varint ?? 0) !== 0;
  const isHltv = Number(fields.get(6)?.[0]?.varint ?? 0) !== 0;

  const rawXuid =
    steamidField?.fixed64 ??
    steamidField?.varint ??
    xuidField?.fixed64 ??
    xuidField?.varint ??
    0n;
  const steamId64 =
    rawXuid > 0n ? String(rawXuid) : isBot ? `BOT_${userId}` : `UID_${userId}`;

  if (!name && rawXuid === 0n) return null;
  return {
    entitySlot: slot,
    name: name || `Player ${slot + 1}`,
    steamId64,
    userId,
    guid: isBot ? 'BOT' : steamId64,
    isBot,
    isHltv,
  };
}

export class StringTableManager {
  readonly tablesById = new Map<number, StringTableState>();
  readonly tablesByName = new Map<string, StringTableState>();
  readonly userInfoBySlot = new Map<number, ParsedUserInfoEntry>();
  readonly userInfoBySteamId = new Map<string, ParsedUserInfoEntry>();
  readonly instanceBaselines = new Map<number, Uint8Array>();

  private nextTableId = 0;

  get tableNames(): string[] {
    return Array.from(this.tablesByName.keys());
  }

  private getOrCreateTable(
    name: string,
    opts?: Partial<Pick<StringTableState, 'maxEntries' | 'userDataFixedSize' | 'userDataSizeBits'>>,
  ): StringTableState {
    const existing = this.tablesByName.get(name);
    if (existing) return existing;
    const state: StringTableState = {
      tableId: this.nextTableId++,
      name,
      maxEntries: opts?.maxEntries ?? 2048,
      userDataFixedSize: opts?.userDataFixedSize ?? false,
      userDataSizeBits: opts?.userDataSizeBits ?? 0,
      entries: new Map(),
      entriesByKey: new Map(),
    };
    this.tablesById.set(state.tableId, state);
    this.tablesByName.set(name, state);
    return state;
  }

  private recordTableEntry(table: StringTableState, index: number, key: string, userData: Uint8Array): void {
    const entry: StringTableEntry = { index, key, userData };
    table.entries.set(index, entry);
    if (key) {
      table.entriesByKey.set(key, entry);
    }

    if (table.name === 'userinfo') {
      const parsed =
        userData.length >= 150
          ? decodeSource1UserInfo(index, userData, key)
          : decodeSource2UserInfo(index, userData, key);
      if (parsed) {
        this.userInfoBySlot.set(index, parsed);
        this.userInfoBySteamId.set(parsed.steamId64, parsed);
      }
    } else if (table.name === 'instancebaseline') {
      const classId = Number.parseInt(key, 10);
      if (Number.isInteger(classId) && classId >= 0 && userData.length > 0) {
        this.instanceBaselines.set(classId, userData);
      }
    }
  }

  /**
   * Parses Source 1 `dem_stringtables` binary snapshot dump.
   */
  ingestSource1Snapshot(payload: Uint8Array): void {
    const reader = new BitReader(payload);
    if (reader.bytesRemaining < 1) return;
    const numTables = reader.readByte();
    for (let t = 0; t < numTables && reader.bitsRemaining >= 8; t += 1) {
      const name = reader.readString(256);
      if (!name) break;
      const table = this.getOrCreateTable(name);
      if (reader.bitsRemaining < 16) break;
      const numEntries = reader.readUint16LE();
      for (let i = 0; i < numEntries && reader.bitsRemaining >= 8; i += 1) {
        const key = reader.readString(1024);
        let userData: Uint8Array = new Uint8Array(0);
        if (reader.bitsRemaining >= 1 && reader.readBoolean()) {
          if (reader.bitsRemaining >= 16) {
            const dataLen = reader.readUint16LE();
            if (dataLen <= reader.bytesRemaining) {
              userData = reader.readBytesView(dataLen);
            }
          }
        }
        this.recordTableEntry(table, i, key, userData);
      }
      // Client-side entries flag
      if (reader.bitsRemaining >= 1 && reader.readBoolean()) {
        if (reader.bitsRemaining >= 16) {
          const numClientEntries = reader.readUint16LE();
          for (let c = 0; c < numClientEntries && reader.bitsRemaining >= 8; c += 1) {
            reader.readString(1024);
            if (reader.bitsRemaining >= 1 && reader.readBoolean() && reader.bitsRemaining >= 16) {
              const dataLen = reader.readUint16LE();
              reader.skipBits(Math.min(reader.bitsRemaining, dataLen * 8));
            }
          }
        }
      }
    }
  }

  /**
   * Parses Source 2 `CDemoStringTables` protobuf snapshot.
   */
  ingestSource2ProtoSnapshot(payload: Uint8Array): void {
    const decoded = decodeCDemoStringTables(payload);
    for (const t of decoded.tables) {
      const table = this.getOrCreateTable(t.tableName);
      for (let idx = 0; idx < t.items.length; idx += 1) {
        this.recordTableEntry(table, idx, t.items[idx].str, t.items[idx].data);
      }
    }
  }

  ingestCreateStringTable(payload: Uint8Array, isCompressed = false): void {
    const msg = decodeCSVCMsgCreateStringTable(payload);
    if (!msg.name) return;
    const table = this.getOrCreateTable(msg.name, {
      maxEntries: msg.maxEntries,
      userDataFixedSize: msg.userDataFixedSize,
      userDataSizeBits: msg.userDataSizeBits,
    });
    let stringBytes = msg.stringData;
    if ((isCompressed || (msg.flags & 0x01) !== 0) && stringBytes.length > 0) {
      try {
        stringBytes = uncompressSnappy(stringBytes);
      } catch {
        // Fallback to raw bytes if uncompressed
      }
    }
    this.applyStringTableBitstream(table, msg.numEntries, stringBytes);
  }

  ingestUpdateStringTable(payload: Uint8Array): void {
    const msg = decodeCSVCMsgUpdateStringTable(payload);
    const table = this.tablesById.get(msg.tableId);
    if (!table || msg.stringData.length === 0) return;
    this.applyStringTableBitstream(table, msg.numChangedEntries, msg.stringData);
  }

  private applyStringTableBitstream(
    table: StringTableState,
    numEntries: number,
    data: Uint8Array,
  ): void {
    if (numEntries <= 0 || data.length === 0) return;
    const reader = new BitReader(data);
    const history: string[] = [];
    let index = -1;

    for (let i = 0; i < numEntries && reader.bitsRemaining >= 2; i += 1) {
      const increment = reader.readBoolean();
      if (increment) {
        index += 1;
      } else {
        index = reader.readVarInt32() + 1;
      }

      let key = '';
      if (reader.readBoolean()) {
        const substringCheck = reader.readBoolean();
        if (substringCheck && history.length > 0) {
          const histIdx = reader.readBits(5);
          const copyLen = reader.readBits(5);
          const base = history[histIdx] ?? '';
          key = base.slice(0, copyLen) + reader.readString(512);
        } else {
          key = reader.readString(512);
        }
        history.push(key);
        if (history.length > 32) history.shift();
      } else {
        key = table.entries.get(index)?.key ?? '';
      }

      let userData: Uint8Array = table.entries.get(index)?.userData ?? new Uint8Array(0);
      if (reader.bitsRemaining >= 1 && reader.readBoolean()) {
        if (table.userDataFixedSize && table.userDataSizeBits > 0) {
          const byteCount = Math.ceil(table.userDataSizeBits / 8);
          userData = reader.readBytesView(byteCount);
        } else if (reader.bitsRemaining >= 17) {
          const bitCompressed = reader.readBoolean();
          const byteLen = reader.readBits(17);
          const rawBytes = reader.readBytesView(Math.min(byteLen, reader.bytesRemaining));
          if (bitCompressed) {
            try {
              userData = uncompressSnappy(rawBytes);
            } catch {
              userData = rawBytes;
            }
          } else {
            userData = rawBytes;
          }
        }
      }

      this.recordTableEntry(table, index, key, userData);
    }
  }
}
