import { describe, expect, it } from "vitest";
import bs58 from "bs58";
import {
  CUSTODY_DISCRIMINATOR,
  POOL_DISCRIMINATOR,
  decodeCustody,
  decodePool,
  type Custody,
  type OracleType,
  type Pool,
} from "../../src/lib/jupiter/layout";
import {
  JLP_MINT_PUBKEY,
  JLP_POOL_PUBKEY,
  JUPITER_PERPETUALS_PROGRAM_ID,
  KNOWN_CUSTODY_LABELS,
} from "../../src/lib/jupiter/constants";

class BorshWriter {
  private readonly chunks: Uint8Array[] = [];

  bytes(data: Uint8Array): this {
    this.chunks.push(data);
    return this;
  }

  u8(val: number): this {
    this.chunks.push(new Uint8Array([val & 0xff]));
    return this;
  }

  bool(val: boolean): this {
    return this.u8(val ? 1 : 0);
  }

  u32(val: number): this {
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setUint32(0, val, true);
    this.chunks.push(buf);
    return this;
  }

  u64(val: bigint): this {
    const buf = new Uint8Array(8);
    new DataView(buf.buffer).setBigUint64(0, val, true);
    this.chunks.push(buf);
    return this;
  }

  i64(val: bigint): this {
    const buf = new Uint8Array(8);
    new DataView(buf.buffer).setBigInt64(0, val, true);
    this.chunks.push(buf);
    return this;
  }

  u128(val: bigint): this {
    const buf = new Uint8Array(16);
    const view = new DataView(buf.buffer);
    view.setBigUint64(0, val & 0xffff_ffff_ffff_ffffn, true);
    view.setBigUint64(8, val >> 64n, true);
    this.chunks.push(buf);
    return this;
  }

  f32(val: number): this {
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setFloat32(0, val, true);
    this.chunks.push(buf);
    return this;
  }

  pubkey(base58: string): this {
    const raw = bs58.decode(base58);
    if (raw.byteLength !== 32) {
      throw new Error(`Expected 32-byte pubkey, got ${raw.byteLength}`);
    }
    return this.bytes(raw);
  }

  string(val: string): this {
    const encoded = new TextEncoder().encode(val);
    return this.u32(encoded.byteLength).bytes(encoded);
  }

  toUint8Array(): Uint8Array {
    const total = this.chunks.reduce((sum, c) => sum + c.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }
}

type PoolInput = Omit<Pool, "__bytesRead" | "__bytesTotal">;
type CustodyInput = Omit<Custody, "__bytesRead" | "__bytesTotal">;

function encodePool(pool: PoolInput, trailingPadding = 0): Uint8Array {
  const w = new BorshWriter();
  w.bytes(POOL_DISCRIMINATOR)
    .string(pool.name)
    .u32(pool.custodies.length);
  for (const pk of pool.custodies) {
    w.pubkey(pk);
  }
  w.u128(pool.aumUsd)
    .u128(pool.limit.maxAumUsd)
    .u128(pool.limit.tokenWeightageBufferBps)
    .u64(pool.limit.buffer)
    .u64(pool.fees.swapMultiplier)
    .u64(pool.fees.stableSwapMultiplier)
    .u64(pool.fees.addRemoveLiquidityBps)
    .u64(pool.fees.swapBps)
    .u64(pool.fees.taxBps)
    .u64(pool.fees.stableSwapBps)
    .u64(pool.fees.stableSwapTaxBps)
    .u64(pool.fees.liquidationRewardBps)
    .u64(pool.fees.protocolShareBps)
    .i64(pool.poolApr.lastUpdated)
    .u64(pool.poolApr.feeAprBps)
    .u64(pool.poolApr.realizedFeeUsd)
    .i64(pool.maxRequestExecutionSec)
    .u8(pool.bump)
    .u8(pool.lpTokenBump)
    .i64(pool.inceptionTime)
    .u8(pool.parameterUpdateOracle.prefix)
    .bytes(pool.parameterUpdateOracle.key)
    .i64(pool.aumUsdUpdatedAt);

  if (trailingPadding > 0) {
    w.bytes(new Uint8Array(trailingPadding));
  }
  return w.toUint8Array();
}

function oracleTypeTag(t: OracleType): number {
  switch (t) {
    case "None":
      return 0;
    case "Test":
      return 1;
    case "Pyth":
      return 2;
  }
}

function encodeCustody(
  custody: CustodyInput,
  trailingPadding = 0,
  includeStakedAmount = true,
): Uint8Array {
  const w = new BorshWriter();
  w.bytes(CUSTODY_DISCRIMINATOR)
    .pubkey(custody.pool)
    .pubkey(custody.mint)
    .pubkey(custody.tokenAccount)
    .u8(custody.decimals)
    .bool(custody.isStable)
    .pubkey(custody.oracle.oracleAccount)
    .u8(oracleTypeTag(custody.oracle.oracleType))
    .u64(custody.oracle.buffer)
    .u32(custody.oracle.maxPriceAgeSec)
    .u64(custody.pricing.tradeImpactFeeScalar)
    .u64(custody.pricing.buffer)
    .u64(custody.pricing.swapSpread)
    .u64(custody.pricing.maxLeverage)
    .u64(custody.pricing.maxGlobalLongSizes)
    .u64(custody.pricing.maxGlobalShortSizes)
    .bool(custody.permissions.allowSwap)
    .bool(custody.permissions.allowAddLiquidity)
    .bool(custody.permissions.allowRemoveLiquidity)
    .bool(custody.permissions.allowIncreasePosition)
    .bool(custody.permissions.allowDecreasePosition)
    .bool(custody.permissions.allowCollateralWithdrawal)
    .bool(custody.permissions.allowLiquidatePosition)
    .u64(custody.targetRatioBps)
    .u64(custody.assets.feesReserves)
    .u64(custody.assets.owned)
    .u64(custody.assets.locked)
    .u64(custody.assets.guaranteedUsd)
    .u64(custody.assets.globalShortSizes)
    .u64(custody.assets.globalShortAveragePrices)
    .u128(custody.fundingRateState.cumulativeInterestRate)
    .i64(custody.fundingRateState.lastUpdate)
    .u64(custody.fundingRateState.hourlyFundingDbps)
    .u8(custody.bump)
    .u8(custody.tokenAccountBump)
    .u64(custody.increasePositionBps)
    .u64(custody.decreasePositionBps)
    .u64(custody.maxPositionSizeUsd)
    .pubkey(custody.dovesOracle)
    .u64(custody.jumpRateState.minRateBps)
    .u64(custody.jumpRateState.maxRateBps)
    .u64(custody.jumpRateState.targetRateBps)
    .u64(custody.jumpRateState.targetUtilizationRate)
    .pubkey(custody.dovesAgOracle);

  for (const oi of custody.priceImpactBuffer.openInterest) {
    w.i64(oi);
  }
  w.i64(custody.priceImpactBuffer.lastUpdated)
    .u64(custody.priceImpactBuffer.feeFactor)
    .f32(custody.priceImpactBuffer.exponent)
    .u64(custody.priceImpactBuffer.deltaImbalanceThresholdDecimal)
    .u64(custody.priceImpactBuffer.maxFeeBps)
    .u64(custody.borrowLendParameters.borrowsLimitInBps)
    .u64(custody.borrowLendParameters.maintainanceMarginBps)
    .u64(custody.borrowLendParameters.protocolFeeBps)
    .u64(custody.borrowLendParameters.liquidationMargin)
    .u64(custody.borrowLendParameters.liquidationFeeBps)
    .u128(custody.borrowsFundingRateState.cumulativeInterestRate)
    .i64(custody.borrowsFundingRateState.lastUpdate)
    .u64(custody.borrowsFundingRateState.hourlyFundingDbps)
    .u128(custody.debt)
    .u128(custody.borrowLendInterestsAccured)
    .u64(custody.borrowLimitInTokenAmount)
    .u64(custody.minInterestFeeBps)
    .u64(custody.minInterestFeeGracePeriodSeconds);

  if (includeStakedAmount) {
    w.u64(custody.stakedAmount);
  }

  if (trailingPadding > 0) {
    w.bytes(new Uint8Array(trailingPadding));
  }
  return w.toUint8Array();
}

describe("layout decoders", () => {
  it("round-trips every Pool field including string, custodies vec, u128s, nested structs, and trailing padding", () => {
    const keyBytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) keyBytes[i] = (i * 7 + 3) & 0xff;

    const expected: PoolInput = {
      name: "JLP",
      custodies: Object.keys(KNOWN_CUSTODY_LABELS),
      aumUsd: (1n << 70n) + 1_500_000_000_000_000n,
      limit: {
        maxAumUsd: 10_000_000_000_000_000n,
        tokenWeightageBufferBps: 2_000_000_000_000_000_000_000n,
        buffer: 500n,
      },
      fees: {
        swapMultiplier: 1n,
        stableSwapMultiplier: 2n,
        addRemoveLiquidityBps: 30n,
        swapBps: 25n,
        taxBps: 15n,
        stableSwapBps: 5n,
        stableSwapTaxBps: 2n,
        liquidationRewardBps: 50n,
        protocolShareBps: 2500n,
      },
      poolApr: {
        lastUpdated: 1_730_000_000n,
        feeAprBps: 4_250n,
        realizedFeeUsd: 9_876_543_210n,
      },
      maxRequestExecutionSec: 45n,
      bump: 254,
      lpTokenBump: 253,
      inceptionTime: 1_690_000_000n,
      parameterUpdateOracle: {
        prefix: 2,
        key: keyBytes,
      },
      aumUsdUpdatedAt: 1_730_000_123n,
    };

    const buf = encodePool(expected, 16);
    const decoded = decodePool(buf);

    expect(decoded.name).toBe(expected.name);
    expect(decoded.custodies).toEqual(expected.custodies);
    expect(decoded.aumUsd).toBe(expected.aumUsd);
    expect(decoded.limit).toEqual(expected.limit);
    expect(decoded.fees).toEqual(expected.fees);
    expect(decoded.poolApr).toEqual(expected.poolApr);
    expect(decoded.maxRequestExecutionSec).toBe(
      expected.maxRequestExecutionSec,
    );
    expect(decoded.bump).toBe(expected.bump);
    expect(decoded.lpTokenBump).toBe(expected.lpTokenBump);
    expect(decoded.inceptionTime).toBe(expected.inceptionTime);
    expect(decoded.parameterUpdateOracle.prefix).toBe(
      expected.parameterUpdateOracle.prefix,
    );
    expect(Array.from(decoded.parameterUpdateOracle.key)).toEqual(
      Array.from(expected.parameterUpdateOracle.key),
    );
    expect(decoded.aumUsdUpdatedAt).toBe(expected.aumUsdUpdatedAt);
    expect(decoded.__bytesTotal).toBe(buf.byteLength);
    expect(decoded.__bytesRead).toBe(buf.byteLength - 16);
  });

  it("round-trips every Custody field including 60-element openInterest, f32, u128s, and nested structs", () => {
    const custodyKeys = Object.keys(KNOWN_CUSTODY_LABELS);
    const openInterest = Array.from({ length: 60 }, (_, i) =>
      BigInt((i - 30) * 1_000_000),
    );

    const expected: CustodyInput = {
      pool: JLP_POOL_PUBKEY,
      mint: JLP_MINT_PUBKEY,
      tokenAccount: custodyKeys[0]!,
      decimals: 9,
      isStable: false,
      oracle: {
        oracleAccount: custodyKeys[1]!,
        oracleType: "Pyth",
        buffer: 100n,
        maxPriceAgeSec: 60,
      },
      pricing: {
        tradeImpactFeeScalar: 1_000_000_000n,
        buffer: 10n,
        swapSpread: 20n,
        maxLeverage: 1_000_000n,
        maxGlobalLongSizes: 500_000_000_000_000n,
        maxGlobalShortSizes: 300_000_000_000_000n,
      },
      permissions: {
        allowSwap: true,
        allowAddLiquidity: true,
        allowRemoveLiquidity: false,
        allowIncreasePosition: true,
        allowDecreasePosition: true,
        allowCollateralWithdrawal: false,
        allowLiquidatePosition: true,
      },
      targetRatioBps: 4700n,
      assets: {
        feesReserves: 12_345_678_900n,
        owned: 1_000_000_000_000n,
        locked: 300_000_000_000n,
        guaranteedUsd: 20_000_000_000n,
        globalShortSizes: 50_000_000_000n,
        globalShortAveragePrices: 200_000_000n,
      },
      fundingRateState: {
        cumulativeInterestRate: (1n << 80n) + 42_000_000n,
        lastUpdate: 1_730_000_500n,
        hourlyFundingDbps: 0n,
      },
      bump: 251,
      tokenAccountBump: 250,
      increasePositionBps: 6n,
      decreasePositionBps: 6n,
      maxPositionSizeUsd: 5_000_000_000_000n,
      dovesOracle: custodyKeys[2]!,
      jumpRateState: {
        minRateBps: 0n,
        maxRateBps: 10_000n,
        targetRateBps: 800n,
        targetUtilizationRate: 800_000_000n,
      },
      dovesAgOracle: custodyKeys[3]!,
      priceImpactBuffer: {
        openInterest,
        lastUpdated: 1_730_000_600n,
        feeFactor: 50_000_000_000n,
        exponent: 1.5,
        deltaImbalanceThresholdDecimal: 250_000_000_000n,
        maxFeeBps: 100n,
      },
      borrowLendParameters: {
        borrowsLimitInBps: 8000n,
        maintainanceMarginBps: 500n,
        protocolFeeBps: 1000n,
        liquidationMargin: 300n,
        liquidationFeeBps: 200n,
      },
      borrowsFundingRateState: {
        cumulativeInterestRate: (1n << 72n) + 777n,
        lastUpdate: 1_730_000_700n,
        hourlyFundingDbps: 12n,
      },
      debt: 50_000_000_000_000_000_000n,
      borrowLendInterestsAccured: 1_000_000_000_000_000_000n,
      borrowLimitInTokenAmount: 500_000_000_000n,
      minInterestFeeBps: 5n,
      minInterestFeeGracePeriodSeconds: 3600n,
      stakedAmount: 3_541_347_598_389_465n,
    };

    const buf = encodeCustody(expected, 32);
    const decoded = decodeCustody(buf);

    expect(decoded.pool).toBe(expected.pool);
    expect(decoded.mint).toBe(expected.mint);
    expect(decoded.tokenAccount).toBe(expected.tokenAccount);
    expect(decoded.decimals).toBe(expected.decimals);
    expect(decoded.isStable).toBe(expected.isStable);
    expect(decoded.oracle).toEqual(expected.oracle);
    expect(decoded.pricing).toEqual(expected.pricing);
    expect(decoded.permissions).toEqual(expected.permissions);
    expect(decoded.targetRatioBps).toBe(expected.targetRatioBps);
    expect(decoded.assets).toEqual(expected.assets);
    expect(decoded.fundingRateState).toEqual(expected.fundingRateState);
    expect(decoded.bump).toBe(expected.bump);
    expect(decoded.tokenAccountBump).toBe(expected.tokenAccountBump);
    expect(decoded.increasePositionBps).toBe(expected.increasePositionBps);
    expect(decoded.decreasePositionBps).toBe(expected.decreasePositionBps);
    expect(decoded.maxPositionSizeUsd).toBe(expected.maxPositionSizeUsd);
    expect(decoded.dovesOracle).toBe(expected.dovesOracle);
    expect(decoded.jumpRateState).toEqual(expected.jumpRateState);
    expect(decoded.dovesAgOracle).toBe(expected.dovesAgOracle);
    expect(decoded.priceImpactBuffer.openInterest).toEqual(
      expected.priceImpactBuffer.openInterest,
    );
    expect(decoded.priceImpactBuffer.lastUpdated).toBe(
      expected.priceImpactBuffer.lastUpdated,
    );
    expect(decoded.priceImpactBuffer.feeFactor).toBe(
      expected.priceImpactBuffer.feeFactor,
    );
    expect(decoded.priceImpactBuffer.exponent).toBeCloseTo(1.5, 6);
    expect(decoded.priceImpactBuffer.deltaImbalanceThresholdDecimal).toBe(
      expected.priceImpactBuffer.deltaImbalanceThresholdDecimal,
    );
    expect(decoded.priceImpactBuffer.maxFeeBps).toBe(
      expected.priceImpactBuffer.maxFeeBps,
    );
    expect(decoded.borrowLendParameters).toEqual(expected.borrowLendParameters);
    expect(decoded.borrowsFundingRateState).toEqual(
      expected.borrowsFundingRateState,
    );
    expect(decoded.debt).toBe(expected.debt);
    expect(decoded.borrowLendInterestsAccured).toBe(
      expected.borrowLendInterestsAccured,
    );
    expect(decoded.borrowLimitInTokenAmount).toBe(
      expected.borrowLimitInTokenAmount,
    );
    expect(decoded.minInterestFeeBps).toBe(expected.minInterestFeeBps);
    expect(decoded.minInterestFeeGracePeriodSeconds).toBe(
      expected.minInterestFeeGracePeriodSeconds,
    );
    expect(decoded.stakedAmount).toBe(expected.stakedAmount);

    // 1060 IDL bytes + 8-byte stakedAmount tail = 1068 bytes, plus 32 trailing padding bytes
    expect(decoded.__bytesRead).toBe(1068);
    expect(decoded.__bytesTotal).toBe(1100);

    // Shorter 1060-byte account without trailing stakedAmount defaults stakedAmount to 0n
    const shortBuf = encodeCustody(expected, 0, false);
    const shortDecoded = decodeCustody(shortBuf);
    expect(shortDecoded.stakedAmount).toBe(0n);
    expect(shortDecoded.__bytesRead).toBe(1060);
    expect(shortDecoded.__bytesTotal).toBe(1060);
  });

  it("rejects mismatched discriminators and truncated buffers", () => {
    const fakePool = new Uint8Array(200);
    fakePool.set(CUSTODY_DISCRIMINATOR, 0);
    expect(() => decodePool(fakePool)).toThrow(/Invalid Pool discriminator/);

    const fakeCustody = new Uint8Array(1060);
    fakeCustody.set(POOL_DISCRIMINATOR, 0);
    expect(() => decodeCustody(fakeCustody)).toThrow(
      /Invalid Custody discriminator/,
    );

    const truncatedCustody = new Uint8Array(50);
    truncatedCustody.set(CUSTODY_DISCRIMINATOR, 0);
    expect(() => decodeCustody(truncatedCustody)).toThrow(/custody\.mint/);

    const truncatedPool = new Uint8Array(10);
    truncatedPool.set(POOL_DISCRIMINATOR, 0);
    expect(() => decodePool(truncatedPool)).toThrow(/pool\.name/);

    // Verify pubkey constant sanity
    expect(JUPITER_PERPETUALS_PROGRAM_ID.length).toBeGreaterThan(32);
  });
});
