import bs58 from "bs58";

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

export class BorshReader {
  private readonly data: Uint8Array;
  private readonly view: DataView;
  private cursor: number;

  constructor(data: Uint8Array, initialOffset = 0) {
    if (initialOffset < 0 || initialOffset > data.byteLength) {
      throw new RangeError(
        `Initial offset ${initialOffset} out of bounds for buffer of length ${data.byteLength}`,
      );
    }
    this.data = data;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.cursor = initialOffset;
  }

  get offset(): number {
    return this.cursor;
  }

  get byteLength(): number {
    return this.data.byteLength;
  }

  get remaining(): number {
    return this.data.byteLength - this.cursor;
  }

  private ensure(bytes: number, field: string): void {
    if (bytes < 0 || this.cursor + bytes > this.data.byteLength) {
      throw new RangeError(
        `Borsh read past end while reading "${field}": need ${bytes} bytes at offset ${this.cursor}, buffer length is ${this.data.byteLength}`,
      );
    }
  }

  u8(field = "u8"): number {
    this.ensure(1, field);
    const val = this.view.getUint8(this.cursor);
    this.cursor += 1;
    return val;
  }

  bool(field = "bool"): boolean {
    const byte = this.u8(field);
    if (byte === 0) return false;
    if (byte === 1) return true;
    throw new Error(
      `Invalid Borsh bool value ${byte} while reading "${field}" at offset ${this.cursor - 1}`,
    );
  }

  u32(field = "u32"): number {
    this.ensure(4, field);
    const val = this.view.getUint32(this.cursor, true);
    this.cursor += 4;
    return val;
  }

  i32(field = "i32"): number {
    this.ensure(4, field);
    const val = this.view.getInt32(this.cursor, true);
    this.cursor += 4;
    return val;
  }

  u64(field = "u64"): bigint {
    this.ensure(8, field);
    const val = this.view.getBigUint64(this.cursor, true);
    this.cursor += 8;
    return val;
  }

  i64(field = "i64"): bigint {
    this.ensure(8, field);
    const val = this.view.getBigInt64(this.cursor, true);
    this.cursor += 8;
    return val;
  }

  u128(field = "u128"): bigint {
    this.ensure(16, field);
    const lo = this.view.getBigUint64(this.cursor, true);
    const hi = this.view.getBigUint64(this.cursor + 8, true);
    this.cursor += 16;
    return (hi << 64n) | lo;
  }

  i128(field = "i128"): bigint {
    this.ensure(16, field);
    const lo = this.view.getBigUint64(this.cursor, true);
    const hi = this.view.getBigInt64(this.cursor + 8, true);
    this.cursor += 16;
    return (hi << 64n) + lo;
  }

  f32(field = "f32"): number {
    this.ensure(4, field);
    const val = this.view.getFloat32(this.cursor, true);
    this.cursor += 4;
    return val;
  }

  fixedBytes(length: number, field = "fixedBytes"): Uint8Array {
    this.ensure(length, field);
    const slice = this.data.slice(this.cursor, this.cursor + length);
    this.cursor += length;
    return slice;
  }

  pubkey(field = "pubkey"): string {
    const bytes = this.fixedBytes(32, field);
    return bs58.encode(bytes);
  }

  string(field = "string"): string {
    const byteLen = this.u32(`${field}.length`);
    this.ensure(byteLen, field);
    const slice = this.data.subarray(this.cursor, this.cursor + byteLen);
    this.cursor += byteLen;
    return utf8Decoder.decode(slice);
  }

  vec<T>(
    readItem: (reader: BorshReader, index: number) => T,
    field = "vec",
  ): T[] {
    const count = this.u32(`${field}.length`);
    const result: T[] = [];
    for (let i = 0; i < count; i++) {
      result.push(readItem(this, i));
    }
    return result;
  }

  fixedArray<T>(
    length: number,
    readItem: (reader: BorshReader, index: number) => T,
  ): T[] {
    const result: T[] = [];
    for (let i = 0; i < length; i++) {
      result.push(readItem(this, i));
    }
    return result;
  }

  option<T>(readItem: (reader: BorshReader) => T, field = "option"): T | null {
    const tag = this.u8(`${field}.tag`);
    if (tag === 0) return null;
    if (tag === 1) return readItem(this);
    throw new Error(
      `Invalid Borsh Option tag ${tag} while reading "${field}" at offset ${this.cursor - 1}`,
    );
  }
}
