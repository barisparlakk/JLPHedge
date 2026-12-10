import { describe, expect, it } from "vitest";
import bs58 from "bs58";
import { BorshReader } from "../../src/lib/jupiter/borsh";
import {
  JLP_POOL_PUBKEY,
  JUPITER_PERPETUALS_PROGRAM_ID,
} from "../../src/lib/jupiter/constants";

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function encodeU32(val: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, val, true);
  return buf;
}

function encodeI32(val: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setInt32(0, val, true);
  return buf;
}

function encodeU64(val: bigint): Uint8Array {
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setBigUint64(0, val, true);
  return buf;
}

function encodeI64(val: bigint): Uint8Array {
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setBigInt64(0, val, true);
  return buf;
}

function encodeU128(val: bigint): Uint8Array {
  const buf = new Uint8Array(16);
  const view = new DataView(buf.buffer);
  view.setBigUint64(0, val & 0xffff_ffff_ffff_ffffn, true);
  view.setBigUint64(8, val >> 64n, true);
  return buf;
}

function encodeI128(val: bigint): Uint8Array {
  const unsigned = val < 0n ? (1n << 128n) + val : val;
  return encodeU128(unsigned);
}

function encodeF32(val: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setFloat32(0, val, true);
  return buf;
}

function encodeString(val: string): Uint8Array {
  const bytes = new TextEncoder().encode(val);
  return concatBytes(encodeU32(bytes.byteLength), bytes);
}

describe("BorshReader", () => {
  it("reads primitive integers, floats, booleans, strings, pubkeys, vecs, arrays, and options", () => {
    const maxU64 = (1n << 64n) - 1n;
    const minI64 = -(1n << 63n);
    const largeU128 = (1n << 100n) + 123456789n;
    const maxU128 = (1n << 128n) - 1n;
    const negI128 = -1n;
    const minI128 = -(1n << 127n);
    const negMixedI128 = -((1n << 70n) + 987654321n);

    const payload = concatBytes(
      new Uint8Array([42, 0, 1]),
      encodeU32(3_000_000_000),
      encodeI32(-123456),
      encodeU64(maxU64),
      encodeI64(minI64),
      encodeU128(largeU128),
      encodeU128(maxU128),
      encodeI128(negI128),
      encodeI128(minI128),
      encodeI128(negMixedI128),
      encodeF32(-2.25),
      bs58.decode(JUPITER_PERPETUALS_PROGRAM_ID),
      encodeString("JLP Pool €"),
      encodeU32(2),
      bs58.decode(JLP_POOL_PUBKEY),
      bs58.decode(JUPITER_PERPETUALS_PROGRAM_ID),
      new Uint8Array([10, 20, 30]),
      new Uint8Array([0]),
      new Uint8Array([1]),
      encodeU32(777),
    );

    const r = new BorshReader(payload);
    expect(r.u8("a")).toBe(42);
    expect(r.bool("b")).toBe(false);
    expect(r.bool("c")).toBe(true);
    expect(r.u32("d")).toBe(3_000_000_000);
    expect(r.i32("e")).toBe(-123456);
    expect(r.u64("f")).toBe(maxU64);
    expect(r.i64("g")).toBe(minI64);
    expect(r.u128("h")).toBe(largeU128);
    expect(r.u128("i")).toBe(maxU128);
    expect(r.i128("j")).toBe(negI128);
    expect(r.i128("k")).toBe(minI128);
    expect(r.i128("l")).toBe(negMixedI128);
    expect(r.f32("m")).toBeCloseTo(-2.25, 6);
    expect(r.pubkey("pk")).toBe(JUPITER_PERPETUALS_PROGRAM_ID);
    expect(r.string("str")).toBe("JLP Pool €");
    expect(r.vec((reader) => reader.pubkey("item"), "vec")).toEqual([
      JLP_POOL_PUBKEY,
      JUPITER_PERPETUALS_PROGRAM_ID,
    ]);
    expect(r.fixedArray(3, (reader) => reader.u8("arr"))).toEqual([10, 20, 30]);
    expect(r.option((reader) => reader.u32(), "optNone")).toBeNull();
    expect(r.option((reader) => reader.u32(), "optSome")).toBe(777);
    expect(r.offset).toBe(payload.byteLength);
    expect(r.remaining).toBe(0);
  });

  it("handles Uint8Array slices with a non-zero byteOffset", () => {
    const backing = new Uint8Array(32);
    backing.fill(0xaa);
    const value = encodeU64(0x0102030405060708n);
    backing.set(value, 10);

    const view = backing.subarray(10, 18);
    const r = new BorshReader(view);
    expect(r.u64("sliced")).toBe(0x0102030405060708n);
    expect(r.offset).toBe(8);
  });

  it("throws with field name when reading past end of buffer", () => {
    const r = new BorshReader(new Uint8Array([1, 2, 3]));
    expect(() => r.u32("pool.count")).toThrow(/pool\.count/);
    expect(() => r.u64("custody.owned")).toThrow(/custody\.owned/);
    expect(() => r.u128("pool.aumUsd")).toThrow(/pool\.aumUsd/);
    expect(() => r.pubkey("custody.mint")).toThrow(/custody\.mint/);
    expect(() => r.fixedBytes(4, "pool.disc")).toThrow(/pool\.disc/);

    const badStr = new BorshReader(encodeU32(10));
    expect(() => badStr.string("pool.name")).toThrow(/pool\.name/);
  });

  it("rejects invalid bool and option tags", () => {
    expect(() => new BorshReader(new Uint8Array([2])).bool("flag")).toThrow(
      /flag/,
    );
    expect(() =>
      new BorshReader(new Uint8Array([5])).option((r) => r.u8(), "maybe"),
    ).toThrow(/maybe/);
  });
});
