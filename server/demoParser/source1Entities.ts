/**
 * Source 1 (CS:GO HL2DEMO) SendTables / DataTables Flattening &
 * svc_PacketEntities Delta Entity Decoder.
 *
 * Tracks active entities:
 * - CCSPlayer (CCSPlayerPawn / CCSPlayerController equivalent in Source 1)
 * - CCSTeam
 * - CCSGameRulesProxy
 * - CBaseCSGrenadeProjectile (+ smoke/molotov/he/flash subclasses)
 * - CPlantedC4
 */

import { BitReader } from './bitReader';
import { decodeCSVCMsgSendTable, type DecodedCSVCMsgSendTable } from './protobufDecoder';

export const enum SendPropType {
  DPT_Int = 0,
  DPT_Float = 1,
  DPT_Vector = 2,
  DPT_VectorXY = 3,
  DPT_String = 4,
  DPT_Array = 5,
  DPT_DataTable = 6,
  DPT_Int64 = 7,
}

export const SPROP_UNSIGNED = 1 << 0;
export const SPROP_COORD = 1 << 1;
export const SPROP_NOSCALE = 1 << 2;
export const SPROP_NORMAL = 1 << 5;
export const SPROP_EXCLUDE = 1 << 6;
export const SPROP_INSIDEARRAY = 1 << 8;
export const SPROP_PROXY_ALWAYS_YES = 1 << 9;
export const SPROP_CHANGES_OFTEN = 1 << 18;
export const SPROP_VARINT = 1 << 19;

export interface FlattenedSendProp {
  tableName: string;
  varName: string;
  fullName: string;
  type: SendPropType;
  flags: number;
  priority: number;
  numBits: number;
  lowValue: number;
  highValue: number;
  numElements: number;
  arrayElementProp?: FlattenedSendProp;
}

export interface Source1ServerClass {
  classId: number;
  className: string;
  dtName: string;
  flattenedProps: FlattenedSendProp[];
}

export type Source1PropValue =
  | number
  | bigint
  | string
  | { x: number; y: number; z: number }
  | Source1PropValue[];

export interface TrackedEntityState {
  entityId: number;
  classId: number;
  className: string;
  props: Map<string, Source1PropValue>;
}

const TRACKED_CLASS_NAMES = new Set([
  'CCSPlayer',
  'CCSPlayerPawn',
  'CCSPlayerController',
  'CCSTeam',
  'CCSGameRulesProxy',
  'CBaseCSGrenadeProjectile',
  'CSmokeGrenadeProjectile',
  'CMolotovProjectile',
  'CHEGrenadeProjectile',
  'CFlashbangProjectile',
  'CInferno',
  'CPlantedC4',
]);

export function isTrackedEntityClass(name: string): boolean {
  if (TRACKED_CLASS_NAMES.has(name)) return true;
  return (
    name.includes('PlayerPawn') ||
    name.includes('PlayerController') ||
    name.includes('GrenadeProjectile') ||
    name.includes('PlantedC4') ||
    name.includes('GameRules') ||
    name === 'CCSTeam'
  );
}

export class Source1EntityTracker {
  readonly sendTables = new Map<string, DecodedCSVCMsgSendTable>();
  readonly serverClasses = new Map<number, Source1ServerClass>();
  readonly activeEntities = new Map<number, TrackedEntityState>();
  readonly trackedClassCounts = new Map<string, number>();

  classBits = 1;
  entityUpdatesCount = 0;

  /**
   * Parses `dem_datatables` payload containing framed `CSVCMsg_SendTable`
   * followed by `serverClasses` table count and descriptors.
   */
  ingestDataTables(payload: Uint8Array): void {
    const reader = new BitReader(payload);
    while (reader.bitsRemaining >= 8) {
      const msgType = reader.readVarInt32();
      const size = reader.readVarInt32();
      if (size > reader.bytesRemaining) break;
      const bytes = reader.readBytesView(size);
      // svc_SendTable = 9 (also allow protobuf wire fallback)
      if (msgType === 9 || msgType === 41) {
        const table = decodeCSVCMsgSendTable(bytes);
        if (table.netTableName) {
          this.sendTables.set(table.netTableName, table);
        }
        if (table.isEnd) break;
      }
    }

    if (reader.bytesRemaining < 2) return;
    const serverClassCount = reader.readUint16LE();
    this.classBits = Math.max(1, Math.ceil(Math.log2(Math.max(2, serverClassCount))));

    for (let i = 0; i < serverClassCount && reader.bytesRemaining >= 4; i += 1) {
      const classId = reader.readUint16LE();
      const className = reader.readString(256);
      const dtName = reader.readString(256);
      const flattenedProps = this.flattenSendTable(dtName);
      this.serverClasses.set(classId, {
        classId,
        className,
        dtName,
        flattenedProps,
      });
    }
  }

  flattenSendTable(dtName: string): FlattenedSendProp[] {
    const excludes = new Set<string>();
    const collectExcludes = (name: string, visited: Set<string>) => {
      if (visited.has(name)) return;
      visited.add(name);
      const table = this.sendTables.get(name);
      if (!table) return;
      for (const prop of table.props) {
        if ((prop.flags & SPROP_EXCLUDE) !== 0) {
          excludes.add(`${prop.dtName}:${prop.varName}`);
        } else if (prop.type === SendPropType.DPT_DataTable && prop.dtName) {
          collectExcludes(prop.dtName, visited);
        }
      }
    };
    collectExcludes(dtName, new Set());

    const flattened: FlattenedSendProp[] = [];
    const buildProps = (name: string, prefix: string, visited: Set<string>) => {
      if (visited.has(name)) return;
      visited.add(name);
      const table = this.sendTables.get(name);
      if (!table) return;

      for (let i = 0; i < table.props.length; i += 1) {
        const prop = table.props[i];
        if (
          (prop.flags & SPROP_EXCLUDE) !== 0 ||
          (prop.flags & SPROP_INSIDEARRAY) !== 0 ||
          excludes.has(`${table.netTableName}:${prop.varName}`)
        ) {
          continue;
        }
        if (prop.type === SendPropType.DPT_DataTable) {
          if (prop.dtName) {
            buildProps(prop.dtName, prefix ? `${prefix}.${prop.varName}` : prop.varName, visited);
          }
          continue;
        }

        const fullName = prefix ? `${prefix}.${prop.varName}` : prop.varName;
        const flat: FlattenedSendProp = {
          tableName: table.netTableName,
          varName: prop.varName,
          fullName,
          type: prop.type as SendPropType,
          flags: prop.flags,
          priority: prop.priority,
          numBits: prop.numBits,
          lowValue: prop.lowValue,
          highValue: prop.highValue,
          numElements: prop.numElements,
        };
        if (prop.type === SendPropType.DPT_Array && i > 0) {
          const elem = table.props[i - 1];
          flat.arrayElementProp = {
            tableName: table.netTableName,
            varName: elem.varName,
            fullName,
            type: elem.type as SendPropType,
            flags: elem.flags,
            priority: elem.priority,
            numBits: elem.numBits,
            lowValue: elem.lowValue,
            highValue: elem.highValue,
            numElements: elem.numElements,
          };
        }
        flattened.push(flat);
      }
    };
    buildProps(dtName, '', new Set());

    // Priority sort matching CS:GO SendTable flattening (priority 64 comes first with SPROP_CHANGES_OFTEN)
    flattened.sort((a, b) => a.priority - b.priority);
    return flattened;
  }

  /**
   * Decodes delta-compressed `svc_PacketEntities` frames and updates active tracked entities.
   */
  ingestPacketEntities(
    updatedEntries: number,
    entityData: Uint8Array,
    baselines?: Map<number, Uint8Array>,
  ): void {
    if (updatedEntries <= 0 || entityData.length === 0) return;
    const reader = new BitReader(entityData);
    let entityId = -1;

    for (let u = 0; u < updatedEntries && reader.bitsRemaining >= 6; u += 1) {
      const deltaIdx = reader.readUBitVar();
      entityId += 1 + deltaIdx;

      if (reader.bitsRemaining < 2) break;
      const headerFlags = reader.readBits(2);
      // 0b00 = Update existing entity, 0b10 = Enter PVS (create), 0b01 = Leave PVS, 0b11 = Delete
      if (headerFlags === 1 || headerFlags === 3) {
        this.activeEntities.delete(entityId);
        continue;
      }

      let entity = this.activeEntities.get(entityId);
      if (headerFlags === 2) {
        if (reader.bitsRemaining < this.classBits + 10) break;
        const classId = reader.readBits(this.classBits);
        reader.readBits(10); // serial
        const cls = this.serverClasses.get(classId);
        const className = cls?.className || `Class_${classId}`;
        entity = {
          entityId,
          classId,
          className,
          props: new Map(),
        };
        const baselineBytes = baselines?.get(classId);
        if (baselineBytes && baselineBytes.length > 0 && cls) {
          this.applyPropUpdates(new BitReader(baselineBytes), cls, entity);
        }
        this.activeEntities.set(entityId, entity);
        if (isTrackedEntityClass(className)) {
          this.trackedClassCounts.set(className, (this.trackedClassCounts.get(className) ?? 0) + 1);
        }
      }

      if (!entity) continue;
      const cls = this.serverClasses.get(entity.classId);
      if (!cls) break;
      this.applyPropUpdates(reader, cls, entity);
      this.entityUpdatesCount += 1;
    }
  }

  private applyPropUpdates(
    reader: BitReader,
    cls: Source1ServerClass,
    entity: TrackedEntityState,
  ): void {
    const newWay = reader.bitsRemaining >= 1 ? reader.readBoolean() : true;
    let propIdx = -1;
    let safety = 0;

    while (reader.bitsRemaining >= 1 && safety < 2048) {
      safety += 1;
      let nextIdx: number;
      if (newWay && reader.readBoolean()) {
        nextIdx = propIdx + 1;
      } else {
        if (reader.bitsRemaining < 6) break;
        const offset = reader.readUBitVar();
        if (offset === 0xfff || propIdx + 1 + offset >= cls.flattenedProps.length) break;
        nextIdx = propIdx + 1 + offset;
      }
      propIdx = nextIdx;
      const prop = cls.flattenedProps[propIdx];
      if (!prop) break;
      const value = this.readSendPropValue(reader, prop);
      entity.props.set(prop.fullName, value);
    }
  }

  private readSendPropValue(reader: BitReader, prop: FlattenedSendProp): Source1PropValue {
    switch (prop.type) {
      case SendPropType.DPT_Int: {
        if ((prop.flags & SPROP_VARINT) !== 0) {
          return (prop.flags & SPROP_UNSIGNED) !== 0
            ? reader.readVarInt32()
            : reader.readSignedVarInt();
        }
        const bits = Math.max(1, Math.min(32, prop.numBits || 32));
        return (prop.flags & SPROP_UNSIGNED) !== 0
          ? reader.readBits(bits)
          : reader.readBitsSigned(bits);
      }
      case SendPropType.DPT_Float: {
        if ((prop.flags & SPROP_COORD) !== 0) return reader.readCoord();
        if ((prop.flags & SPROP_NOSCALE) !== 0) return reader.readFloat32LE();
        if ((prop.flags & SPROP_NORMAL) !== 0) return reader.readBitNormal();
        const bits = Math.max(1, Math.min(32, prop.numBits || 8));
        const raw = reader.readBits(bits);
        const maxVal = (1 << bits) - 1;
        return prop.lowValue + (raw / maxVal) * (prop.highValue - prop.lowValue);
      }
      case SendPropType.DPT_Vector: {
        const readComp = () =>
          this.readSendPropValue(reader, { ...prop, type: SendPropType.DPT_Float }) as number;
        return { x: readComp(), y: readComp(), z: readComp() };
      }
      case SendPropType.DPT_VectorXY: {
        const readComp = () =>
          this.readSendPropValue(reader, { ...prop, type: SendPropType.DPT_Float }) as number;
        return { x: readComp(), y: readComp(), z: 0 };
      }
      case SendPropType.DPT_String: {
        const len = reader.bitsRemaining >= 9 ? reader.readBits(9) : 0;
        const safeLen = Math.min(len, reader.bytesRemaining);
        return safeLen > 0
          ? new TextDecoder().decode(reader.readBytesView(safeLen)).replace(/\0+$/, '')
          : '';
      }
      case SendPropType.DPT_Int64: {
        if ((prop.flags & SPROP_VARINT) !== 0) {
          return (prop.flags & SPROP_UNSIGNED) !== 0
            ? reader.readVarInt64()
            : reader.readSignedVarInt64();
        }
        const lo = BigInt(reader.readBits(32));
        const hi = BigInt(reader.readBits(Math.max(1, Math.min(32, (prop.numBits || 64) - 32))));
        return (hi << 32n) | lo;
      }
      case SendPropType.DPT_Array: {
        const maxBits = Math.max(1, Math.floor(Math.log2(Math.max(2, prop.numElements))) + 1);
        const count = Math.min(prop.numElements, reader.bitsRemaining >= maxBits ? reader.readBits(maxBits) : 0);
        const items: Source1PropValue[] = [];
        for (let i = 0; i < count && prop.arrayElementProp; i += 1) {
          items.push(this.readSendPropValue(reader, prop.arrayElementProp));
        }
        return items;
      }
      default:
        return 0;
    }
  }
}
