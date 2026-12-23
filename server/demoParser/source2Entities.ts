/**
 * Source 2 (CS2 PBDEMS2) FlattenedSerializer Decoder, Canonical Huffman
 * CFieldPath Tree Traversal Engine, and CSVCMsg_PacketEntities Tracker.
 *
 * Implements Valve's exact 40 FieldPath operations (`FieldPathOp`) with canonical
 * Huffman tree generation for decoding delta-compressed Source 2 entity trees.
 */

import { BitReader } from './bitReader';
import {
  decodeCSVCMsgFlattenedSerializer,
  type DecodedCSVCMsgFlattenedSerializer,
} from './protobufDecoder';
import { isTrackedEntityClass } from './source1Entities';

export enum FieldPathOpName {
  PlusOne = 'PlusOne',
  PlusTwo = 'PlusTwo',
  PlusThree = 'PlusThree',
  PlusFour = 'PlusFour',
  PlusN = 'PlusN',
  PushOneLeftDeltaZeroRightZero = 'PushOneLeftDeltaZeroRightZero',
  PushOneLeftDeltaZeroRightNonZero = 'PushOneLeftDeltaZeroRightNonZero',
  PushOneLeftDeltaOneRightZero = 'PushOneLeftDeltaOneRightZero',
  PushOneLeftDeltaOneRightNonZero = 'PushOneLeftDeltaOneRightNonZero',
  PushOneLeftDeltaNRightZero = 'PushOneLeftDeltaNRightZero',
  PushOneLeftDeltaNRightNonZero = 'PushOneLeftDeltaNRightNonZero',
  PushOneLeftDeltaNRightNonZeroPack6Bits = 'PushOneLeftDeltaNRightNonZeroPack6Bits',
  PushOneLeftDeltaNRightNonZeroPack8Bits = 'PushOneLeftDeltaNRightNonZeroPack8Bits',
  PushTwoLeftDeltaZero = 'PushTwoLeftDeltaZero',
  PushTwoPack5LeftDeltaZero = 'PushTwoPack5LeftDeltaZero',
  PushThreeLeftDeltaZero = 'PushThreeLeftDeltaZero',
  PushThreePack5LeftDeltaZero = 'PushThreePack5LeftDeltaZero',
  PushTwoLeftDeltaOne = 'PushTwoLeftDeltaOne',
  PushTwoPack5LeftDeltaOne = 'PushTwoPack5LeftDeltaOne',
  PushThreeLeftDeltaOne = 'PushThreeLeftDeltaOne',
  PushThreePack5LeftDeltaOne = 'PushThreePack5LeftDeltaOne',
  PushTwoLeftDeltaN = 'PushTwoLeftDeltaN',
  PushTwoPack5LeftDeltaN = 'PushTwoPack5LeftDeltaN',
  PushThreeLeftDeltaN = 'PushThreeLeftDeltaN',
  PushThreePack5LeftDeltaN = 'PushThreePack5LeftDeltaN',
  PushN = 'PushN',
  PushNAndNonTopological = 'PushNAndNonTopological',
  PopOnePlusOne = 'PopOnePlusOne',
  PopOnePlusN = 'PopOnePlusN',
  PopAllButOnePlusOne = 'PopAllButOnePlusOne',
  PopAllButOnePlusN = 'PopAllButOnePlusN',
  PopAllButOnePlusNPack3Bits = 'PopAllButOnePlusNPack3Bits',
  PopAllButOnePlusNPack6Bits = 'PopAllButOnePlusNPack6Bits',
  PopNPlusOne = 'PopNPlusOne',
  PopNPlusN = 'PopNPlusN',
  PopNAndNonTopographical = 'PopNAndNonTopographical',
  NonTopoComplex = 'NonTopoComplex',
  NonTopoPenultimatePlusOne = 'NonTopoPenultimatePlusOne',
  NonTopoComplexPack4Bits = 'NonTopoComplexPack4Bits',
  FieldPathEncodeFinish = 'FieldPathEncodeFinish',
}

export interface CFieldPath {
  path: number[];
  last: number;
  done: boolean;
}

export interface FieldPathOperationSpec {
  name: FieldPathOpName;
  weight: number;
  execute: (reader: BitReader, fp: CFieldPath) => void;
}

export const FIELD_PATH_OPERATIONS: ReadonlyArray<FieldPathOperationSpec> = [
  {
    name: FieldPathOpName.PlusOne,
    weight: 36271,
    execute: (_r, fp) => {
      fp.path[fp.last] += 1;
    },
  },
  {
    name: FieldPathOpName.PlusTwo,
    weight: 10334,
    execute: (_r, fp) => {
      fp.path[fp.last] += 2;
    },
  },
  {
    name: FieldPathOpName.PlusThree,
    weight: 1375,
    execute: (_r, fp) => {
      fp.path[fp.last] += 3;
    },
  },
  {
    name: FieldPathOpName.PlusFour,
    weight: 646,
    execute: (_r, fp) => {
      fp.path[fp.last] += 4;
    },
  },
  {
    name: FieldPathOpName.PlusN,
    weight: 4128,
    execute: (r, fp) => {
      fp.path[fp.last] += r.readUBitVarFP() + 5;
    },
  },
  {
    name: FieldPathOpName.PushOneLeftDeltaZeroRightZero,
    weight: 35,
    execute: (_r, fp) => {
      fp.last += 1;
      fp.path[fp.last] = 0;
    },
  },
  {
    name: FieldPathOpName.PushOneLeftDeltaZeroRightNonZero,
    weight: 3,
    execute: (r, fp) => {
      fp.last += 1;
      fp.path[fp.last] = r.readUBitVarFP();
    },
  },
  {
    name: FieldPathOpName.PushOneLeftDeltaOneRightZero,
    weight: 521,
    execute: (_r, fp) => {
      fp.path[fp.last] += 1;
      fp.last += 1;
      fp.path[fp.last] = 0;
    },
  },
  {
    name: FieldPathOpName.PushOneLeftDeltaOneRightNonZero,
    weight: 2942,
    execute: (r, fp) => {
      fp.path[fp.last] += 1;
      fp.last += 1;
      fp.path[fp.last] = r.readUBitVarFP();
    },
  },
  {
    name: FieldPathOpName.PushOneLeftDeltaNRightZero,
    weight: 560,
    execute: (r, fp) => {
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] = 0;
    },
  },
  {
    name: FieldPathOpName.PushOneLeftDeltaNRightNonZero,
    weight: 471,
    execute: (r, fp) => {
      fp.path[fp.last] += r.readUBitVarFP() + 2;
      fp.last += 1;
      fp.path[fp.last] = r.readUBitVarFP() + 1;
    },
  },
  {
    name: FieldPathOpName.PushOneLeftDeltaNRightNonZeroPack6Bits,
    weight: 10530,
    execute: (r, fp) => {
      fp.path[fp.last] += r.readBits(3) + 2;
      fp.last += 1;
      fp.path[fp.last] = r.readBits(3) + 1;
    },
  },
  {
    name: FieldPathOpName.PushOneLeftDeltaNRightNonZeroPack8Bits,
    weight: 251,
    execute: (r, fp) => {
      fp.path[fp.last] += r.readBits(4) + 2;
      fp.last += 1;
      fp.path[fp.last] = r.readBits(4) + 1;
    },
  },
  {
    name: FieldPathOpName.PushTwoLeftDeltaZero,
    weight: 1,
    execute: (r, fp) => {
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
    },
  },
  {
    name: FieldPathOpName.PushTwoPack5LeftDeltaZero,
    weight: 1,
    execute: (r, fp) => {
      fp.last += 1;
      fp.path[fp.last] = r.readBits(5);
      fp.last += 1;
      fp.path[fp.last] = r.readBits(5);
    },
  },
  {
    name: FieldPathOpName.PushThreeLeftDeltaZero,
    weight: 1,
    execute: (r, fp) => {
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
    },
  },
  {
    name: FieldPathOpName.PushThreePack5LeftDeltaZero,
    weight: 1,
    execute: (r, fp) => {
      fp.last += 1;
      fp.path[fp.last] = r.readBits(5);
      fp.last += 1;
      fp.path[fp.last] = r.readBits(5);
      fp.last += 1;
      fp.path[fp.last] = r.readBits(5);
    },
  },
  {
    name: FieldPathOpName.PushTwoLeftDeltaOne,
    weight: 1,
    execute: (r, fp) => {
      fp.path[fp.last] += 1;
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
    },
  },
  {
    name: FieldPathOpName.PushTwoPack5LeftDeltaOne,
    weight: 1,
    execute: (r, fp) => {
      fp.path[fp.last] += 1;
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
    },
  },
  {
    name: FieldPathOpName.PushThreeLeftDeltaOne,
    weight: 1,
    execute: (r, fp) => {
      fp.path[fp.last] += 1;
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
    },
  },
  {
    name: FieldPathOpName.PushThreePack5LeftDeltaOne,
    weight: 1,
    execute: (r, fp) => {
      fp.path[fp.last] += 1;
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
    },
  },
  {
    name: FieldPathOpName.PushTwoLeftDeltaN,
    weight: 1,
    execute: (r, fp) => {
      fp.path[fp.last] += r.readUBitVar() + 2;
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
    },
  },
  {
    name: FieldPathOpName.PushTwoPack5LeftDeltaN,
    weight: 1,
    execute: (r, fp) => {
      fp.path[fp.last] += r.readUBitVar() + 2;
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
    },
  },
  {
    name: FieldPathOpName.PushThreeLeftDeltaN,
    weight: 1,
    execute: (r, fp) => {
      fp.path[fp.last] += r.readUBitVar() + 2;
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
      fp.last += 1;
      fp.path[fp.last] += r.readUBitVarFP();
    },
  },
  {
    name: FieldPathOpName.PushThreePack5LeftDeltaN,
    weight: 1,
    execute: (r, fp) => {
      fp.path[fp.last] += r.readUBitVar() + 2;
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
      fp.last += 1;
      fp.path[fp.last] += r.readBits(5);
    },
  },
  {
    name: FieldPathOpName.PushN,
    weight: 1,
    execute: (r, fp) => {
      const n = r.readUBitVar();
      fp.path[fp.last] += r.readUBitVar();
      for (let i = 0; i < n; i += 1) {
        fp.last += 1;
        fp.path[fp.last] += r.readUBitVar();
      }
    },
  },
  {
    name: FieldPathOpName.PushNAndNonTopological,
    weight: 310,
    execute: (r, fp) => {
      for (let i = 0; i <= fp.last; i += 1) {
        if (r.readBoolean()) {
          fp.path[i] += r.readSignedVarInt() + 1;
        }
      }
      const count = r.readUBitVar();
      for (let i = 0; i < count; i += 1) {
        fp.last += 1;
        fp.path[fp.last] = r.readUBitVarFP();
      }
    },
  },
  {
    name: FieldPathOpName.PopOnePlusOne,
    weight: 2,
    execute: (_r, fp) => {
      fp.path[fp.last] = 0;
      fp.last = Math.max(0, fp.last - 1);
      fp.path[fp.last] += 1;
    },
  },
  {
    name: FieldPathOpName.PopOnePlusN,
    weight: 1,
    execute: (r, fp) => {
      fp.path[fp.last] = 0;
      fp.last = Math.max(0, fp.last - 1);
      fp.path[fp.last] += r.readUBitVarFP() + 1;
    },
  },
  {
    name: FieldPathOpName.PopAllButOnePlusOne,
    weight: 1837,
    execute: (_r, fp) => {
      const first = fp.path[0] + 1;
      fp.path.fill(0);
      fp.path[0] = first;
      fp.last = 0;
    },
  },
  {
    name: FieldPathOpName.PopAllButOnePlusN,
    weight: 149,
    execute: (r, fp) => {
      const first = fp.path[0] + r.readUBitVarFP() + 1;
      fp.path.fill(0);
      fp.path[0] = first;
      fp.last = 0;
    },
  },
  {
    name: FieldPathOpName.PopAllButOnePlusNPack3Bits,
    weight: 300,
    execute: (r, fp) => {
      const first = fp.path[0] + r.readBits(3) + 1;
      fp.path.fill(0);
      fp.path[0] = first;
      fp.last = 0;
    },
  },
  {
    name: FieldPathOpName.PopAllButOnePlusNPack6Bits,
    weight: 634,
    execute: (r, fp) => {
      const first = fp.path[0] + r.readBits(6) + 1;
      fp.path.fill(0);
      fp.path[0] = first;
      fp.last = 0;
    },
  },
  {
    name: FieldPathOpName.PopNPlusOne,
    weight: 1,
    execute: (r, fp) => {
      const n = r.readUBitVarFP();
      for (let i = 0; i < n; i += 1) {
        fp.path[fp.last] = 0;
        fp.last = Math.max(0, fp.last - 1);
      }
      fp.path[fp.last] += 1;
    },
  },
  {
    name: FieldPathOpName.PopNPlusN,
    weight: 1,
    execute: (r, fp) => {
      const n = r.readUBitVarFP();
      for (let i = 0; i < n; i += 1) {
        fp.path[fp.last] = 0;
        fp.last = Math.max(0, fp.last - 1);
      }
      fp.path[fp.last] += r.readSignedVarInt();
    },
  },
  {
    name: FieldPathOpName.PopNAndNonTopographical,
    weight: 1,
    execute: (r, fp) => {
      const n = r.readUBitVarFP();
      for (let i = 0; i < n; i += 1) {
        fp.path[fp.last] = 0;
        fp.last = Math.max(0, fp.last - 1);
      }
      for (let i = 0; i <= fp.last; i += 1) {
        if (r.readBoolean()) {
          fp.path[i] += r.readSignedVarInt();
        }
      }
    },
  },
  {
    name: FieldPathOpName.NonTopoComplex,
    weight: 76,
    execute: (r, fp) => {
      for (let i = 0; i <= fp.last; i += 1) {
        if (r.readBoolean()) {
          fp.path[i] += r.readSignedVarInt();
        }
      }
    },
  },
  {
    name: FieldPathOpName.NonTopoPenultimatePlusOne,
    weight: 271,
    execute: (_r, fp) => {
      if (fp.last >= 1) {
        fp.path[fp.last - 1] += 1;
      }
    },
  },
  {
    name: FieldPathOpName.NonTopoComplexPack4Bits,
    weight: 99,
    execute: (r, fp) => {
      for (let i = 0; i <= fp.last; i += 1) {
        if (r.readBoolean()) {
          fp.path[i] += r.readBits(4) - 7;
        }
      }
    },
  },
  {
    name: FieldPathOpName.FieldPathEncodeFinish,
    weight: 25474,
    execute: (_r, fp) => {
      fp.done = true;
    },
  },
];

export interface HuffmanNode {
  weight: number;
  opIndex: number | null;
  op: FieldPathOperationSpec | null;
  left: HuffmanNode | null;
  right: HuffmanNode | null;
}

let cachedHuffmanRoot: HuffmanNode | null = null;
let cachedHuffmanCodes: Map<FieldPathOpName, { bits: number; bitLength: number }> | null = null;

/**
 * Builds Valve's canonical FieldPath Huffman binary tree ordered by weight + node index.
 */
export function getFieldPathHuffmanTree(): {
  root: HuffmanNode;
  codes: Map<FieldPathOpName, { bits: number; bitLength: number }>;
} {
  if (cachedHuffmanRoot && cachedHuffmanCodes) {
    return { root: cachedHuffmanRoot, codes: cachedHuffmanCodes };
  }

  let seq = 0;
  const nodes: Array<HuffmanNode & { seq: number }> = FIELD_PATH_OPERATIONS.map((op, idx) => ({
    weight: Math.max(1, op.weight),
    opIndex: idx,
    op,
    left: null,
    right: null,
    seq: seq++,
  }));

  while (nodes.length > 1) {
    nodes.sort((a, b) => (a.weight !== b.weight ? a.weight - b.weight : b.seq - a.seq));
    const a = nodes.shift()!;
    const b = nodes.shift()!;
    nodes.push({
      weight: a.weight + b.weight,
      opIndex: null,
      op: null,
      left: a,
      right: b,
      seq: seq++,
    });
  }

  const root = nodes[0];
  const codes = new Map<FieldPathOpName, { bits: number; bitLength: number }>();
  const walk = (node: HuffmanNode, bits: number, depth: number) => {
    if (node.op) {
      codes.set(node.op.name, { bits, bitLength: depth });
      return;
    }
    if (node.left) walk(node.left, bits, depth + 1);
    if (node.right) walk(node.right, bits | (1 << depth), depth + 1);
  };
  walk(root, 0, 0);

  cachedHuffmanRoot = root;
  cachedHuffmanCodes = codes;
  return { root, codes };
}

/**
 * Traverses the Source 2 FieldPath Huffman tree and decodes a sequence of `CFieldPath`
 * coordinates until `FieldPathEncodeFinish` or bitstream exhaustion.
 */
export function decodeFieldPathsHuffman(
  reader: BitReader,
  maxOps = 4096,
): Array<{ path: number[]; opName: FieldPathOpName }> {
  const { root } = getFieldPathHuffmanTree();
  const fp: CFieldPath = {
    path: [-1, 0, 0, 0, 0, 0, 0, 0],
    last: 0,
    done: false,
  };
  const decoded: Array<{ path: number[]; opName: FieldPathOpName }> = [];

  while (!fp.done && reader.bitsRemaining >= 1 && decoded.length < maxOps) {
    let node: HuffmanNode | null = root;
    while (node && !node.op) {
      if (reader.bitsRemaining < 1) {
        node = null;
        break;
      }
      node = reader.readBit() === 0 ? node.left : node.right;
    }
    if (!node || !node.op) break;
    node.op.execute(reader, fp);
    if (fp.done) break;
    decoded.push({
      opName: node.op.name,
      path: fp.path.slice(0, fp.last + 1),
    });
  }

  return decoded;
}

export interface FlattenedClassFieldSchema {
  name: string;
  varType: string;
  bitCount: number;
  lowValue: number;
  highValue: number;
  encodeFlags: number;
  serializerName: string;
}

export interface FlattenedClassSchema {
  className: string;
  fields: FlattenedClassFieldSchema[];
}

export interface TrackedSource2Entity {
  entityId: number;
  classId: number;
  className: string;
  fields: Map<string, unknown>;
}

export class Source2EntityTracker {
  readonly classSchemas = new Map<string, FlattenedClassSchema>();
  readonly classIdToName = new Map<number, string>();
  readonly activeEntities = new Map<number, TrackedSource2Entity>();
  readonly trackedClassCounts = new Map<string, number>();

  classBits = 1;
  flattenedSerializersCount = 0;
  fieldPathOpsDecoded = 0;
  entityUpdatesCount = 0;

  ingestClassInfo(classes: Array<{ classId: number; networkName: string; tableName: string }>): void {
    let maxClassId = 1;
    for (const c of classes) {
      this.classIdToName.set(c.classId, c.networkName || c.tableName);
      if (c.classId > maxClassId) maxClassId = c.classId;
    }
    this.classBits = Math.max(1, Math.ceil(Math.log2(maxClassId + 1)));
  }

  ingestFlattenedSerializer(payload: Uint8Array): DecodedCSVCMsgFlattenedSerializer {
    const decoded = decodeCSVCMsgFlattenedSerializer(payload);
    const { serializers, symbols, fields } = decoded;
    this.flattenedSerializersCount = serializers.length;

    for (const s of serializers) {
      const className = symbols[s.serializerNameSym] || '';
      if (!className) continue;
      const schemaFields: FlattenedClassFieldSchema[] = s.fieldsIndex.map((idx) => {
        const f = fields[idx];
        return {
          name: symbols[f?.varNameSym ?? -1] || `field_${idx}`,
          varType: symbols[f?.varTypeSym ?? -1] || 'unknown',
          bitCount: f?.bitCount ?? 0,
          lowValue: f?.lowValue ?? 0,
          highValue: f?.highValue ?? 0,
          encodeFlags: f?.encodeFlags ?? 0,
          serializerName: symbols[f?.fieldSerializerNameSym ?? -1] || '',
        };
      });
      this.classSchemas.set(className, { className, fields: schemaFields });
    }
    return decoded;
  }

  resolveFieldPathName(className: string, path: number[]): string {
    const schema = this.classSchemas.get(className);
    if (!schema) return path.join('.');
    const first = schema.fields[path[0]];
    if (!first) return path.join('.');
    if (path.length === 1) return first.name;
    let curName = first.name;
    let curSerializer = first.serializerName;
    for (let i = 1; i < path.length; i += 1) {
      const nestedSchema = curSerializer ? this.classSchemas.get(curSerializer) : undefined;
      const nestedField = nestedSchema?.fields[path[i]];
      if (nestedField) {
        curName = `${curName}.${nestedField.name}`;
        curSerializer = nestedField.serializerName;
      } else {
        curName = `${curName}.${path[i]}`;
      }
    }
    return curName;
  }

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
      const cmd = reader.readBits(2);
      // 0 = update, 2 = create/enter PVS, 1 = leave PVS, 3 = delete
      if (cmd === 1 || cmd === 3) {
        this.activeEntities.delete(entityId);
        continue;
      }

      let entity = this.activeEntities.get(entityId);
      if (cmd === 2) {
        if (reader.bitsRemaining < this.classBits + 17) break;
        const classId = reader.readBits(this.classBits);
        reader.readBits(17); // serial
        reader.readVarInt32(); // unknown / spawngroup handle in CS2
        const className = this.classIdToName.get(classId) || `S2Class_${classId}`;
        entity = {
          entityId,
          classId,
          className,
          fields: new Map(),
        };
        const base = baselines?.get(classId);
        if (base && base.length > 0) {
          this.decodeFieldUpdates(new BitReader(base), entity);
        }
        this.activeEntities.set(entityId, entity);
        if (isTrackedEntityClass(className)) {
          this.trackedClassCounts.set(className, (this.trackedClassCounts.get(className) ?? 0) + 1);
        }
      }

      if (!entity) continue;
      this.decodeFieldUpdates(reader, entity);
      this.entityUpdatesCount += 1;
    }
  }

  private decodeFieldUpdates(reader: BitReader, entity: TrackedSource2Entity): void {
    const paths = decodeFieldPathsHuffman(reader, 256);
    this.fieldPathOpsDecoded += paths.length;
    for (const p of paths) {
      const fieldName = this.resolveFieldPathName(entity.className, p.path);
      if (!entity.fields.has(fieldName)) {
        entity.fields.set(fieldName, null);
      }
      // Best-effort typed field read if schema exists and bits remain
      const schema = this.classSchemas.get(entity.className);
      const fieldMeta = schema?.fields[p.path[0]];
      if (!fieldMeta || reader.bitsRemaining < 1) continue;
      try {
        if (fieldMeta.varType === 'bool') {
          entity.fields.set(fieldName, reader.readBoolean());
        } else if (fieldMeta.varType === 'float32' || fieldMeta.varType === 'CGameTime') {
          entity.fields.set(
            fieldName,
            fieldMeta.bitCount === 0 || fieldMeta.bitCount === 32
              ? reader.readFloat32LE()
              : reader.readCoord(),
          );
        } else if (fieldMeta.varType === 'int32' || fieldMeta.varType === 'uint32') {
          entity.fields.set(fieldName, reader.readVarInt32());
        } else if (fieldMeta.varType === 'CUtlString') {
          entity.fields.set(fieldName, reader.readString(256));
        }
      } catch {
        break;
      }
    }
  }
}
