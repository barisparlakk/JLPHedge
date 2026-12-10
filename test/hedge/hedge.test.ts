import { describe, expect, it } from "vitest";
import { numberToRaw, pct, rawToNumber, usd } from "../../src/lib/hedge/format";
import { sizeHedge } from "../../src/lib/hedge/hedge";
import type { PoolSnapshot } from "../../src/lib/hedge/snapshot";

describe("format helpers", () => {
  it("converts between bigint fixed-point and JS number cleanly", () => {
    expect(rawToNumber(591_540_674_393_196n, 6)).toBeCloseTo(
      591_540_674.393196,
      6,
    );
    expect(rawToNumber(3_541_347_598_389_465n, 9)).toBeCloseTo(
      3_541_347.598389465,
      6,
    );
    expect(rawToNumber(42n, 0)).toBe(42);
    expect(numberToRaw(60.71, 6)).toBe(60_710_000n);
    expect(numberToRaw(1483.3, 6)).toBe(1_483_300_000n);
  });

  it("formats USD and percentage strings with Intl", () => {
    expect(usd(12345.678)).toBe("$12,345.68");
    expect(usd(591_540_674.39, { compact: true })).toBe("$591.54M");
    expect(usd(-50, { signed: true })).toBe("-$50.00");
    expect(usd(50, { signed: true })).toBe("+$50.00");

    expect(pct(32.1)).toBe("32.10%");
    expect(pct(0.4827, { isFraction: true })).toBe("48.27%");
    expect(pct(-1.25, { signed: true })).toBe("-1.25%");
    expect(pct(1.25, { signed: true })).toBe("+1.25%");
  });
});

describe("sizeHedge (hand-computed 2-asset toy pool)", () => {
  // Hand computation for a 2-asset toy pool (SOL + USDC):
  //   Pool AUM = $200,000, JLP supply = 100,000 JLP => NAV = $2.00 / JLP.
  //   USDC custody (stable):
  //     owned = 100,000 USDC @ $1.00 => custodyAumUsd = $100,000, weight = 0.50, netDelta = 0.
  //   SOL custody (non-stable):
  //     price = $100
  //     owned = 1,000 SOL, locked = 300 SOL, guaranteedUsd = $20,000,
  //     globalShortSizes = $10,000 at avgPrice = $100 => shortCounterparty = 100 SOL.
  //     custodyAumUsd = $20,000 + (1,000 - 300) * $100 + $0 = $90,000?
  //     Let's set guaranteedUsd = $30,000 so custodyAumUsd = $30,000 + 700 * $100 = $100,000!
  //     Then:
  //       weight = $100,000 / $200,000 = 0.50
  //       netDeltaTokens = (1,000 - 300) + ($10,000 / $100) = 700 + 100 = 800 SOL
  //       netDeltaUsd = 800 * $100 = $80,000
  //       deltaShare = $80,000 / $200,000 = 0.40
  //
  //   Holder holds 5,000 JLP:
  //     shareOfPool = 5,000 / 100,000 = 0.05
  //     positionUsd = 5,000 * $2.00 = $10,000
  //   At hedgeRatio = 1.0:
  //     SOL shortTokens = 800 * 0.05 * 1.0 = 40 SOL
  //     SOL shortUsd = 40 * $100 = $4,000
  //     SOL naiveShortUsd = 0.50 * $10,000 = $5,000
  //     SOL diffUsd = $4,000 - $5,000 = -$1,000 (naive weight overshoots by $1,000!)
  //     totalShortUsd = $4,000
  //     netDeltaUsdAfterHedge = $4,000 - $4,000 = $0
  //     residualStableUsd = $10,000 - $4,000 = $6,000 ($5,000 USDC + $1,000 net fixed guaranteedUsd)
  const toyPool: PoolSnapshot = {
    slot: 1,
    poolAumUsd: 200_000,
    recomputedAumUsd: 200_000,
    jlpSupply: 100_000,
    navUsd: 2,
    feeAprPct: 30,
    realizedFeeUsd: 10_000,
    assets: [
      {
        mint: "So11111111111111111111111111111111111111112",
        symbol: "SOL",
        isStable: false,
        decimals: 9,
        priceUsd: 100,
        ownedTokens: 1_000,
        lockedTokens: 300,
        debtTokens: 0,
        stakedTokens: 0,
        guaranteedUsd: 30_000,
        shortSizeUsd: 10_000,
        shortAvgPrice: 100,
        custodyAumUsd: 100_000,
        weight: 0.5,
        netDeltaTokens: 800,
        netDeltaUsd: 80_000,
        deltaShare: 0.4,
        utilization: 0.3,
        borrowApr: 10,
      },
      {
        mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        symbol: "USDC",
        isStable: true,
        decimals: 6,
        priceUsd: 1,
        ownedTokens: 100_000,
        lockedTokens: 0,
        debtTokens: 0,
        stakedTokens: 0,
        guaranteedUsd: 0,
        shortSizeUsd: 0,
        shortAvgPrice: 0,
        custodyAumUsd: 100_000,
        weight: 0.5,
        netDeltaTokens: 0,
        netDeltaUsd: 0,
        deltaShare: 0,
        utilization: 0,
        borrowApr: 0,
      },
    ],
  };

  it("matches hand-computed delta hedge vs naive weight hedge at hedgeRatio = 1", () => {
    const res = sizeHedge(toyPool, 5_000);
    expect(res.positionUsd).toBeCloseTo(10_000, 9);
    expect(res.shareOfPool).toBeCloseTo(0.05, 9);
    expect(res.legs).toHaveLength(1);

    const sol = res.legs[0]!;
    expect(sol.symbol).toBe("SOL");
    expect(sol.shortTokens).toBeCloseTo(40, 9);
    expect(sol.shortUsd).toBeCloseTo(4_000, 9);
    expect(sol.naiveShortUsd).toBeCloseTo(5_000, 9);
    expect(sol.diffUsd).toBeCloseTo(-1_000, 9);

    expect(res.totalShortUsd).toBeCloseTo(4_000, 9);
    expect(res.residualStableUsd).toBeCloseTo(6_000, 9);
    expect(res.netDeltaUsdAfterHedge).toBeCloseTo(0, 9);
  });

  it("supports partial hedgeRatio and asset filtering while preserving position accounting identity", () => {
    // At hedgeRatio = 0.5:
    //   shortTokens = 20 SOL, shortUsd = $2,000, naiveShortUsd = $2,500, diffUsd = -$500
    //   netDeltaUsdAfterHedge = $4,000 - $2,000 = $2,000
    //   residualStableUsd = $6,000
    //   Check: totalShortUsd ($2,000) + netDeltaUsdAfterHedge ($2,000) + residualStableUsd ($6,000) = $10,000
    const half = sizeHedge(toyPool, 5_000, { hedgeRatio: 0.5 });
    expect(half.legs[0]!.shortTokens).toBeCloseTo(20, 9);
    expect(half.legs[0]!.shortUsd).toBeCloseTo(2_000, 9);
    expect(half.legs[0]!.naiveShortUsd).toBeCloseTo(2_500, 9);
    expect(half.legs[0]!.diffUsd).toBeCloseTo(-500, 9);
    expect(half.totalShortUsd).toBeCloseTo(2_000, 9);
    expect(half.netDeltaUsdAfterHedge).toBeCloseTo(2_000, 9);
    expect(half.residualStableUsd).toBeCloseTo(6_000, 9);

    // Filtering to an asset not present leaves all SOL delta unhedged
    const none = sizeHedge(toyPool, 5_000, { assets: ["ETH"] });
    expect(none.legs).toHaveLength(0);
    expect(none.totalShortUsd).toBe(0);
    expect(none.netDeltaUsdAfterHedge).toBeCloseTo(4_000, 9);
  });
});
