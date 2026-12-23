/**
 * Zero-allocation BitReader & BitWriter for Valve Source 1 (HL2DEMO) and
 * Source 2 (PBDEMS2) bitstreams, plus pure TypeScript Snappy block decompressor.
 *
 * All reads operate in-place on a Uint8Array cursor without allocating slices,
 * copies, or intermediate bit arrays per operation.
 */

const TEXT_DECODER = new TextDecoder('utf-8', { fatal: false });
const TEXT_ENCODER = new TextEncoder();

export const COORD_INTEGER_BITS = 14;
export const COORD_FRACTIONAL_BITS = 5;
export const COORD_RESOLUTION = 1.0 / (1 << COORD_FRACTIONAL_BITS); // 0.03125

export const NORMAL_FRACTIONAL_BITS = 11;
export const NORMAL_RESOLUTION = 1.0 / ((1 << NORMAL_FRACTIONAL_BITS) - 1); // 1 / 2047

export class BitReader {
  private readonly buf: Uint8Array;
  private readonly startByte: number;
  private readonly endByte: number;
  private bytePos: number;
  private bitPos: number; // 0..7 within buf[bytePos], LSB-first
  private totalBitsConsumed = 0;

  // Single reusable scratch buffer for string decoding (zero per-call allocation)
  private readonly scratchStr = new Uint8Array(4096);

  constructor(buf: Uint8Array, startByte = 0, byteLength = buf.length - startByte) {
    this.buf = buf;
    this.startByte = Math.max(0, startByte);
    this.endByte = Math.min(buf.length, this.startByte + Math.max(0, byteLength));
    this.bytePos = this.startByte;
    this.bitPos = 0;
  }

  get bitsRemaining(): number {
    return Math.max(0, (this.endByte - this.bytePos) * 8 - this.bitPos);
  }

  get bytesRemaining(): number {
    return Math.max(0, this.endByte - this.bytePos - (this.bitPos > 0 ? 1 : 0));
  }

  get bitOffset(): number {
    return (this.bytePos - this.startByte) * 8 + this.bitPos;
  }

  get bytesOffset(): number {
    return this.bytePos - this.startByte;
  }

  get bitsReadTotal(): number {
    return this.totalBitsConsumed;
  }

  hasBits(count: number): boolean {
    return this.bitsRemaining >= count;
  }

  seekBit(bitOffset: number): void {
    const clamped = Math.max(0, Math.min((this.endByte - this.startByte) * 8, bitOffset));
    this.bytePos = this.startByte + (clamped >>> 3);
    this.bitPos = clamped & 7;
  }

  alignToByte(): void {
    if (this.bitPos !== 0) {
      this.totalBitsConsumed += 8 - this.bitPos;
      this.bitPos = 0;
      this.bytePos = Math.min(this.endByte, this.bytePos + 1);
    }
  }

  skipBits(count: number): void {
    if (count <= 0) return;
    const clamped = Math.min(count, this.bitsRemaining);
    const absBit = (this.bytePos - this.startByte) * 8 + this.bitPos + clamped;
    this.bytePos = this.startByte + (absBit >>> 3);
    this.bitPos = absBit & 7;
    this.totalBitsConsumed += clamped;
  }

  readBit(): number {
    if (this.bytePos >= this.endByte) {
      throw new RangeError('BitReader: unexpected end of bitstream');
    }
    const bit = (this.buf[this.bytePos] >>> this.bitPos) & 1;
    this.bitPos += 1;
    if (this.bitPos === 8) {
      this.bitPos = 0;
      this.bytePos += 1;
    }
    this.totalBitsConsumed += 1;
    return bit;
  }

  readBoolean(): boolean {
    return this.readBit() === 1;
  }

  /**
   * Reads `count` (0..32) LSB-first bits as an unsigned 32-bit integer.
   */
  readBits(count: number): number {
    if (count === 0) return 0;
    if (count < 0 || count > 32) {
      throw new RangeError(`BitReader.readBits: invalid bit count ${count}`);
    }
    if (this.bitsRemaining < count) {
      throw new RangeError(`BitReader.readBits: need ${count} bits, ${this.bitsRemaining} remaining`);
    }

    // Fast path: byte-aligned 8/16/24/32-bit reads
    if (this.bitPos === 0 && (count & 7) === 0) {
      const b = this.buf;
      let val = 0;
      if (count === 8) {
        val = b[this.bytePos];
        this.bytePos += 1;
      } else if (count === 16) {
        val = b[this.bytePos] | (b[this.bytePos + 1] << 8);
        this.bytePos += 2;
      } else if (count === 24) {
        val = b[this.bytePos] | (b[this.bytePos + 1] << 8) | (b[this.bytePos + 2] << 16);
        this.bytePos += 3;
      } else {
        val =
          (b[this.bytePos] |
            (b[this.bytePos + 1] << 8) |
            (b[this.bytePos + 2] << 16) |
            (b[this.bytePos + 3] << 24)) >>>
          0;
        this.bytePos += 4;
      }
      this.totalBitsConsumed += count;
      return val >>> 0;
    }

    let result = 0;
    let remaining = count;
    let shift = 0;

    while (remaining > 0) {
      const availInByte = 8 - this.bitPos;
      const take = remaining < availInByte ? remaining : availInByte;
      const mask = (1 << take) - 1;
      const chunk = (this.buf[this.bytePos] >>> this.bitPos) & mask;
      result |= chunk << shift;
      shift += take;
      remaining -= take;
      this.bitPos += take;
      if (this.bitPos === 8) {
        this.bitPos = 0;
        this.bytePos += 1;
      }
    }

    this.totalBitsConsumed += count;
    return result >>> 0;
  }

  readBitsSigned(count: number): number {
    if (count === 0) return 0;
    const raw = this.readBits(count);
    if (count === 32) return raw | 0;
    const signBit = 1 << (count - 1);
    return (raw & signBit) !== 0 ? (raw | (~0 << count)) : raw;
  }

  readByte(): number {
    return this.readBits(8);
  }

  readUint16LE(): number {
    return this.readBits(16);
  }

  readInt32LE(): number {
    return this.readBits(32) | 0;
  }

  readUint32LE(): number {
    return this.readBits(32);
  }

  readFloat32LE(): number {
    const bits = this.readBits(32);
    const dv = BitReader.scratchFloatView;
    dv.setUint32(0, bits, true);
    return dv.getFloat32(0, true);
  }

  private static readonly scratchFloatView = new DataView(new ArrayBuffer(4));

  /**
   * Unsigned 32-bit VarInt (LEB128, up to 5 bytes).
   */
  readVarInt32(): number {
    let result = 0;
    let shift = 0;
    for (let i = 0; i < 5; i += 1) {
      const byte = this.readBits(8);
      result |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) {
        return result >>> 0;
      }
      shift += 7;
    }
    throw new Error('BitReader.readVarInt32: malformed varint (>5 bytes)');
  }

  /**
   * Unsigned 64-bit VarInt (LEB128, up to 10 bytes), returned as bigint.
   */
  readVarInt64(): bigint {
    let result = 0n;
    let shift = 0n;
    for (let i = 0; i < 10; i += 1) {
      const byte = BigInt(this.readBits(8));
      result |= (byte & 0x7fn) << shift;
      if ((byte & 0x80n) === 0n) {
        return result;
      }
      shift += 7n;
    }
    throw new Error('BitReader.readVarInt64: malformed varint (>10 bytes)');
  }

  /**
   * ZigZag-encoded signed 32-bit VarInt.
   */
  readSignedVarInt(): number {
    const raw = this.readVarInt32();
    return ((raw >>> 1) ^ -(raw & 1)) | 0;
  }

  /**
   * ZigZag-encoded signed 64-bit VarInt.
   */
  readSignedVarInt64(): bigint {
    const raw = this.readVarInt64();
    return (raw >> 1n) ^ -(raw & 1n);
  }

  /**
   * Valve Source 1 / Source 2 UBitVar:
   * 6-bit base value where top 2 bits (16, 32) choose 0, 4, 8, or 28 extra bits.
   */
  readUBitVar(): number {
    let ret = this.readBits(6);
    switch (ret & (16 | 32)) {
      case 16:
        ret = (ret & 15) | (this.readBits(4) << 4);
        break;
      case 32:
        ret = (ret & 15) | (this.readBits(8) << 4);
        break;
      case 48:
        ret = (ret & 15) | (this.readBits(28) << 4);
        break;
      default:
        break;
    }
    return ret >>> 0;
  }

  /**
   * Source 2 FieldPath compressed unsigned variable integer (`ReadUBitVarFP`).
   */
  readUBitVarFP(): number {
    if (this.readBoolean()) return this.readBits(2);
    if (this.readBoolean()) return this.readBits(4);
    if (this.readBoolean()) return this.readBits(10);
    if (this.readBoolean()) return this.readBits(17);
    return this.readBits(31);
  }

  /**
   * Source 1 & Source 2 bit-packed fixed-point world coordinate (`ReadBitCoord`).
   */
  readCoord(): number {
    let intval = this.readBit();
    let fractval = this.readBit();
    if (intval === 0 && fractval === 0) {
      return 0;
    }
    const signbit = this.readBit();
    if (intval !== 0) {
      intval = this.readBits(COORD_INTEGER_BITS) + 1;
    }
    if (fractval !== 0) {
      fractval = this.readBits(COORD_FRACTIONAL_BITS);
    }
    const value = intval + fractval * COORD_RESOLUTION;
    return signbit !== 0 ? -value : value;
  }

  readVec3Coord(): { x: number; y: number; z: number } {
    const hasX = this.readBoolean();
    const hasY = this.readBoolean();
    const hasZ = this.readBoolean();
    return {
      x: hasX ? this.readCoord() : 0,
      y: hasY ? this.readCoord() : 0,
      z: hasZ ? this.readCoord() : 0,
    };
  }

  /**
   * Source 1 & Source 2 normalized scalar (`ReadBitNormal`, sign + 11 bits -> [-1, 1]).
   */
  readBitNormal(): number {
    const signbit = this.readBit();
    const fractval = this.readBits(NORMAL_FRACTIONAL_BITS);
    const val = fractval * NORMAL_RESOLUTION;
    return signbit !== 0 ? -val : val;
  }

  readBitAngle(numBits: number): number {
    if (numBits <= 0) return 0;
    const shift = 1 << numBits;
    return (this.readBits(numBits) / shift) * 360.0;
  }

  /**
   * Reads a null-terminated UTF-8 string up to `maxBytes` bytes without intermediate slices.
   */
  readString(maxBytes = 4096): string {
    const cap = Math.min(maxBytes, this.scratchStr.length);
    let len = 0;

    if (this.bitPos === 0) {
      while (len < cap && this.bytePos < this.endByte) {
        const ch = this.buf[this.bytePos];
        this.bytePos += 1;
        this.totalBitsConsumed += 8;
        if (ch === 0) break;
        this.scratchStr[len] = ch;
        len += 1;
      }
      return len === 0 ? '' : TEXT_DECODER.decode(this.scratchStr.subarray(0, len));
    }

    while (len < cap && this.bitsRemaining >= 8) {
      const ch = this.readBits(8);
      if (ch === 0) break;
      this.scratchStr[len] = ch;
      len += 1;
    }
    return len === 0 ? '' : TEXT_DECODER.decode(this.scratchStr.subarray(0, len));
  }

  /**
   * Reads `byteLen` bytes into `dest` (zero-allocation when caller reuses `dest`).
   */
  readBytesInto(dest: Uint8Array, byteLen: number): number {
    const n = Math.min(byteLen, dest.length, this.bytesRemaining);
    if (this.bitPos === 0) {
      dest.set(this.buf.subarray(this.bytePos, this.bytePos + n), 0);
      this.bytePos += n;
      this.totalBitsConsumed += n * 8;
      return n;
    }
    for (let i = 0; i < n; i += 1) {
      dest[i] = this.readBits(8);
    }
    return n;
  }

  /**
   * Returns a zero-copy view when byte-aligned, or packed copy if unaligned.
   */
  readBytesView(byteLen: number): Uint8Array {
    if (byteLen <= 0) return new Uint8Array(0);
    if (this.bitPos === 0 && this.bytePos + byteLen <= this.endByte) {
      const view = this.buf.subarray(this.bytePos, this.bytePos + byteLen);
      this.bytePos += byteLen;
      this.totalBitsConsumed += byteLen * 8;
      return view;
    }
    const out = new Uint8Array(byteLen);
    const read = this.readBytesInto(out, byteLen);
    return read === byteLen ? out : out.subarray(0, read);
  }
}

/**
 * Companion BitWriter used in unit tests and synthetic bitstream verification.
 */
export class BitWriter {
  private buf: Uint8Array;
  private bytePos = 0;
  private bitPos = 0;

  constructor(initialCapacity = 1024) {
    this.buf = new Uint8Array(initialCapacity);
  }

  private ensureCapacity(extraBytes: number): void {
    const needed = this.bytePos + extraBytes + 2;
    if (needed <= this.buf.length) return;
    let nextLen = this.buf.length * 2;
    while (nextLen < needed) nextLen *= 2;
    const grown = new Uint8Array(nextLen);
    grown.set(this.buf);
    this.buf = grown;
  }

  writeBit(bit: number): this {
    this.ensureCapacity(1);
    if ((bit & 1) !== 0) {
      this.buf[this.bytePos] |= 1 << this.bitPos;
    }
    this.bitPos += 1;
    if (this.bitPos === 8) {
      this.bitPos = 0;
      this.bytePos += 1;
    }
    return this;
  }

  writeBits(value: number, count: number): this {
    this.ensureCapacity(Math.ceil(count / 8));
    let v = value >>> 0;
    for (let i = 0; i < count; i += 1) {
      this.writeBit(v & 1);
      v >>>= 1;
    }
    return this;
  }

  writeVarInt32(value: number): this {
    let v = value >>> 0;
    while (v >= 0x80) {
      this.writeBits((v & 0x7f) | 0x80, 8);
      v >>>= 7;
    }
    this.writeBits(v, 8);
    return this;
  }

  writeVarInt64(value: bigint): this {
    let v = value & 0xffffffffffffffffn;
    while (v >= 0x80n) {
      this.writeBits(Number((v & 0x7fn) | 0x80n), 8);
      v >>= 7n;
    }
    this.writeBits(Number(v), 8);
    return this;
  }

  writeSignedVarInt(value: number): this {
    const zz = ((value << 1) ^ (value >> 31)) >>> 0;
    return this.writeVarInt32(zz);
  }

  writeUBitVar(value: number): this {
    const v = value >>> 0;
    if (v < 16) {
      return this.writeBits(v, 6);
    }
    if (v < 256) {
      this.writeBits((v & 15) | 16, 6);
      return this.writeBits(v >>> 4, 4);
    }
    if (v < 4096) {
      this.writeBits((v & 15) | 32, 6);
      return this.writeBits(v >>> 4, 8);
    }
    this.writeBits((v & 15) | 48, 6);
    return this.writeBits(v >>> 4, 28);
  }

  writeCoord(value: number): this {
    if (Math.abs(value) < COORD_RESOLUTION * 0.5) {
      return this.writeBit(0).writeBit(0);
    }
    const signbit = value < 0 ? 1 : 0;
    const abs = Math.abs(value);
    const intval = Math.floor(abs);
    const fractval = Math.round((abs - intval) / COORD_RESOLUTION) & 0x1f;
    this.writeBit(intval > 0 ? 1 : 0);
    this.writeBit(fractval > 0 ? 1 : 0);
    this.writeBit(signbit);
    if (intval > 0) {
      this.writeBits(intval - 1, COORD_INTEGER_BITS);
    }
    if (fractval > 0) {
      this.writeBits(fractval, COORD_FRACTIONAL_BITS);
    }
    return this;
  }

  writeBitNormal(value: number): this {
    const clamped = Math.max(-1, Math.min(1, value));
    const signbit = clamped < 0 ? 1 : 0;
    const fract = Math.min(2047, Math.round(Math.abs(clamped) / NORMAL_RESOLUTION));
    return this.writeBit(signbit).writeBits(fract, NORMAL_FRACTIONAL_BITS);
  }

  writeString(str: string, includeNull = true): this {
    const encoded = TEXT_ENCODER.encode(str);
    for (let i = 0; i < encoded.length; i += 1) {
      this.writeBits(encoded[i], 8);
    }
    if (includeNull) this.writeBits(0, 8);
    return this;
  }

  writeBytes(bytes: Uint8Array): this {
    this.ensureCapacity(bytes.length);
    for (let i = 0; i < bytes.length; i += 1) {
      this.writeBits(bytes[i], 8);
    }
    return this;
  }

  writeInt32LE(value: number): this {
    return this.writeBits(value | 0, 32);
  }

  writeFloat32LE(value: number): this {
    const dv = new DataView(new ArrayBuffer(4));
    dv.setFloat32(0, value, true);
    return this.writeBits(dv.getUint32(0, true), 32);
  }

  toUint8Array(): Uint8Array {
    const totalBytes = this.bytePos + (this.bitPos > 0 ? 1 : 0);
    return this.buf.slice(0, totalBytes);
  }
}

/**
 * Pure TypeScript Snappy block decompressor for CS2 Source 2 `DEM_IsCompressed` frames.
 */
export function uncompressSnappy(compressed: Uint8Array): Uint8Array {
  let pos = 0;
  let uncompressedLength = 0;
  let shift = 0;

  while (pos < compressed.length) {
    const b = compressed[pos++];
    uncompressedLength |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }

  if (uncompressedLength < 0 || uncompressedLength > 64 * 1024 * 1024) {
    throw new Error(`Snappy: invalid uncompressed length ${uncompressedLength}`);
  }

  const out = new Uint8Array(uncompressedLength);
  let outPos = 0;

  while (pos < compressed.length) {
    const tag = compressed[pos++];
    const tagType = tag & 0x03;

    if (tagType === 0) {
      // Literal
      let len = (tag >>> 2) + 1;
      if (len > 60) {
        const extraBytes = len - 60;
        let actualLen = 0;
        for (let i = 0; i < extraBytes; i += 1) {
          actualLen |= compressed[pos++] << (i * 8);
        }
        len = actualLen + 1;
      }
      out.set(compressed.subarray(pos, pos + len), outPos);
      pos += len;
      outPos += len;
    } else if (tagType === 1) {
      // Copy with 1-byte offset
      const len = ((tag >>> 2) & 0x07) + 4;
      const offset = ((tag & 0xe0) << 3) | compressed[pos++];
      for (let i = 0; i < len; i += 1) {
        out[outPos] = out[outPos - offset];
        outPos += 1;
      }
    } else if (tagType === 2) {
      // Copy with 2-byte offset
      const len = (tag >>> 2) + 1;
      const offset = compressed[pos] | (compressed[pos + 1] << 8);
      pos += 2;
      for (let i = 0; i < len; i += 1) {
        out[outPos] = out[outPos - offset];
        outPos += 1;
      }
    } else {
      // Copy with 4-byte offset
      const len = (tag >>> 2) + 1;
      const offset =
        (compressed[pos] |
          (compressed[pos + 1] << 8) |
          (compressed[pos + 2] << 16) |
          (compressed[pos + 3] << 24)) >>>
        0;
      pos += 4;
      for (let i = 0; i < len; i += 1) {
        out[outPos] = out[outPos - offset];
        outPos += 1;
      }
    }
  }

  return outPos === uncompressedLength ? out : out.subarray(0, outPos);
}
