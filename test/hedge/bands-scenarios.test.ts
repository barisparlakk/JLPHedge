import { describe, expect, it } from "vitest";
import { runBandBacktest } from "../../src/lib/hedge/bands";
import { shockScenarios } from "../../src/lib/hedge/scenarios";
import type { Custody, Pool } from "../../src/lib/jupiter/layout";

describe("runBandBacktest (hand-computed 2-day toy path)", () => {
  it("matches exact hand-computed PnL, drift trigger, rebalance cost, and equity over 2 days", () => {
    // Hand computation:
    //   Initial positionUsd = $10,000, constantTargetBetas = { SOL: 0.5, ETH: 0, BTC: 0 }
    //   fundingAprPct = { SOL: 36.5, ETH: 0, BTC: 0 } => daily funding rate = 36.5% / 365 = 0.1% = 0.001
    //   takerFeeBps = 5, slippageBps = 5 => costRate = 10 bps = 0.001
    //
    //   Day 0 setup:
    //     jlpValue = $10,000, equity = $10,000, short_SOL = 0.5 * $10,000 = $5,000
    //
    //   Day 1: rJlp = +0.05 (+5%), rSol = +0.20 (+20%)
    //     jlpPnl     = 10,000 * 0.05 = +$500.00
    //     jlpValue   = 10,000 * 1.05 = $10,500.00
    //     shortPnl   = -5,000 * 0.20 = -$1,000.00
    //     funding_1  = 5,000 * 0.001 = +$5.00
    //     short_SOL  = 5,000 * 1.20 = $6,000.00 (marked before rebalance)
    //     target_SOL = 0.5 * 10,500 = $5,250.00
    //     drift_SOL  = |6,000 - 5,250| / 10,500 = 750 / 10,500 = 0.0714285714... (7.1429%)
    //
    //     Case A (band = 0.05): 7.1429% > 5% => REBALANCE!
    //       tradedNotional = $750.00 => cost_1 = 750 * 0.001 = $0.75
    //       short_SOL resets to $5,250.00
    //       day1Pnl = 500 - 1,000 + 5 - 0.75 = -$495.75
    //       equity_1 = 10,000 - 495.75 = $9,504.25 (dailyReturn = -4.9575%)
    //
    //     Case B (band = Infinity): NO rebalance
    //       cost_1 = $0, short_SOL stays $6,000.00
    //       day1Pnl = 500 - 1,000 + 5 = -$495.00
    //       equity_1 = $9,505.00 (dailyReturn = -4.95%)
    //
    //   Day 2: rJlp = -0.02 (-2%), rSol = -0.10 (-10%)
    //     jlpPnl   = 10,500 * (-0.02) = -$210.00
    //     jlpValue = 10,500 * 0.98 = $10,290.00
    //     target_SOL = 0.5 * 10,290 = $5,145.00
    //
    //     Case A (band = 0.05): starts day 2 with short_SOL = $5,250
    //       shortPnl  = -5,250 * (-0.10) = +$525.00
    //       funding_2 = 5,250 * 0.001 = +$5.25
    //       short_SOL = 5,250 * 0.90 = $4,725.00
    //       drift_SOL = |4,725 - 5,145| / 10,290 = 420 / 10,290 = 0.0408163... (4.08% <= 5% => NO rebalance)
    //       day2Pnl   = -210 + 525 + 5.25 = +$320.25
    //       equity_2  = 9,504.25 + 320.25 = $9,824.50
    //       totalFunding = 5.00 + 5.25 = $10.25, totalCost = $0.75, rebalances = 1
    //       maxDrawdownPct = (10,000 - 9,504.25) / 10,000 * 100 = 4.9575%
    //       worstDayPct = -4.9575%
    //
    //     Case B (band = Infinity): starts day 2 with short_SOL = $6,000
    //       shortPnl  = -6,000 * (-0.10) = +$600.00
    //       funding_2 = 6,000 * 0.001 = +$6.00
    //       day2Pnl   = -210 + 600 + 6.00 = +$396.00
    //       equity_2  = 9,505.00 + 396.00 = $9,901.00
    //       totalFunding = $11.00, totalCost = $0, rebalances = 0
    const results = runBandBacktest(
      [
        { date: "2026-01-01", rJlp: 0.05, rSol: 0.2, rEth: 0, rBtc: 0 },
        { date: "2026-01-02", rJlp: -0.02, rSol: -0.1, rEth: 0, rBtc: 0 },
      ],
      {
        positionUsd: 10_000,
        constantTargetBetas: { SOL: 0.5, ETH: 0, BTC: 0 },
        fundingAprPct: { SOL: 36.5, ETH: 0, BTC: 0 },
        takerFeeBps: 5,
        slippageBps: 5,
        bands: [0.05, Infinity],
      },
    );

    expect(results).toHaveLength(2);
    const band5 = results[0]!;
    expect(band5.fundingAssumption).toBe("assumed constant");
    expect(band5.rebalances).toBe(1);
    expect(band5.totalCostUsd).toBeCloseTo(0.75, 9);
    expect(band5.fundingUsd).toBeCloseTo(10.25, 9);
    expect(band5.finalEquity).toBeCloseTo(9_824.5, 9);
    expect(band5.maxDrawdownPct).toBeCloseTo(4.9575, 9);
    expect(band5.worstDayPct).toBeCloseTo(-4.9575, 9);
    expect(band5.equityCurve).toHaveLength(2);
    expect(band5.equityCurve[0]!.rebalanced).toBe(true);
    expect(band5.equityCurve[1]!.rebalanced).toBe(false);

    const bandInf = results[1]!;
    expect(bandInf.rebalances).toBe(0);
    expect(bandInf.totalCostUsd).toBe(0);
    expect(bandInf.fundingUsd).toBeCloseTo(11.0, 9);
    expect(bandInf.finalEquity).toBeCloseTo(9_901.0, 9);
    expect(bandInf.maxDrawdownPct).toBeCloseTo(4.95, 9);

    // Ex-funding: remove the $10.25 / $11.00 funding cashflow and annualize over 2 days
    expect(band5.annualizedReturnExFundingPct).toBeCloseTo(
      (Math.pow(9_814.25 / 10_000, 365 / 2) - 1) * 100,
      6,
    );
    expect(band5.fundingContributionPct).toBeCloseTo(
      band5.annualizedReturnPct - band5.annualizedReturnExFundingPct,
      9,
    );
    expect(bandInf.annualizedReturnExFundingPct).toBeCloseTo(
      (Math.pow(9_890.0 / 10_000, 365 / 2) - 1) * 100,
      6,
    );
    // Traded notional: one rebalance of $750, cost = 750 * 0.001
    expect(band5.tradedNotionalUsd).toBeCloseTo(750, 9);
    expect(bandInf.tradedNotionalUsd).toBe(0);
  });

  it("defaults constant funding to the verified-venue consensus and refuses to run without a source", () => {
    const days = [
      { date: "2026-01-01", rJlp: 0, rSol: 0, rEth: 0, rBtc: 0 },
      { date: "2026-01-02", rJlp: 0, rSol: 0, rEth: 0, rBtc: 0 },
    ];
    const quote = (
      market: string,
      fundingAprPct: number,
      openInterestUsd: number,
      intervalVerified: boolean,
    ) => ({
      market,
      symbol: "X",
      fundingRatePct: 0,
      intervalHours: 1,
      intervalAssumed: false,
      intervalVerified,
      fundingAprPct,
      basisPct: null,
      spreadPct: null,
      openInterestUsd,
      volume24hUsd: null,
      lastTradedAt: 0,
    });
    const matrix = {
      SOL: [
        quote("A", 100, 10_000_000, false), // best single venue, but unverified
        quote("B", 10, 30_000_000, true),
        quote("C", 20, 10_000_000, true),
      ],
      ETH: [],
      BTC: [],
    };
    // Consensus = (30M * 10 + 10M * 20) / 40M = 12.5% APR
    const [row] = runBandBacktest(days, {
      positionUsd: 10_000,
      matrix,
      constantTargetBetas: { SOL: 1, ETH: 0, BTC: 0 },
      bands: [Infinity],
    });
    expect(row!.fundingUsd).toBeCloseTo(2 * 10_000 * (12.5 / 100 / 365), 9);
    expect(() =>
      runBandBacktest(days, {
        constantTargetBetas: { SOL: 1, ETH: 0, BTC: 0 },
      }),
    ).toThrow(RangeError);
  });

  it("matches a hand-computed 3-day case with per-day actual funding and rolling betas", () => {
    // Hand computation (positionUsd = $10,000, costRate = 10 bps = 0.001, band = 0.05):
    //   Day 0 setup from day 1 targetBetas { SOL: 0.5, ETH: 0.2, BTC: 0 }:
    //     jlpValue = $10,000, equity = $10,000
    //     short = { SOL: $5,000, ETH: $2,000, BTC: $0 }
    //
    //   Day 1 (2026-01-01): rJlp = +0.04, rSol = +0.10, rEth = 0, fundingDaily = { SOL: +0.001, ETH: -0.0005, BTC: 0 }
    //     nextDay (Day 2) targetBetas = { SOL: 0.5, ETH: 0.2, BTC: 0 }
    //     jlpPnl     = 10,000 * 0.04 = +$400.00 -> jlpValue = $10,400.00
    //     shortPnl   = -5,000 * 0.10 - 2,000 * 0 = -$500.00
    //     funding_1  = 5,000 * 0.001 + 2,000 * (-0.0005) = +$5.00 - $1.00 = +$4.00
    //     marked     = { SOL: 5,500, ETH: 2,000 }
    //     targets    = { SOL: 0.5 * 10,400 = 5,200, ETH: 0.2 * 10,400 = 2,080 }
    //     drifts     = { SOL: 300/10,400 = 2.8846%, ETH: 80/10,400 = 0.7692% } -> max <= 5% -> NO rebalance
    //     day1Pnl    = 400 - 500 + 4 = -$96.00 -> equity_1 = $9,904.00
    //
    //   Day 2 (2026-01-02): rJlp = 0, rSol = +0.10, rEth = -0.05, fundingDaily = { SOL: -0.002, ETH: +0.001, BTC: 0 }
    //     nextDay (Day 3) targetBetas = { SOL: 0.45, ETH: 0.25, BTC: 0 }
    //     jlpPnl     = $0 -> jlpValue = $10,400.00
    //     shortPnl   = -5,500 * 0.10 - 2,000 * (-0.05) = -$550.00 + $100.00 = -$450.00
    //     funding_2  = 5,500 * (-0.002) + 2,000 * 0.001 = -$11.00 + $2.00 = -$9.00
    //     marked     = { SOL: 6,050, ETH: 1,900 }
    //     targets    = { SOL: 0.45 * 10,400 = 4,680, ETH: 0.25 * 10,400 = 2,600 }
    //     drifts     = { SOL: 1,370/10,400 = 13.173%, ETH: 700/10,400 = 6.731% } -> max > 5% -> REBALANCE!
    //     traded     = 1,370 + 700 = $2,070.00 -> cost_2 = 2,070 * 0.001 = $2.07
    //     short resets to { SOL: 4,680, ETH: 2,600 }
    //     day2Pnl    = 0 - 450 - 9 - 2.07 = -$461.07 -> equity_2 = 9,904 - 461.07 = $9,442.93
    //
    //   Day 3 (2026-01-03): rJlp = +0.02, rSol = -0.05, rEth = +0.04, fundingDaily = { SOL: +0.003, ETH: +0.002, BTC: 0 }
    //     nextDay (Day 3 fallback) targetBetas = { SOL: 0.45, ETH: 0.25, BTC: 0 }
    //     jlpPnl     = 10,400 * 0.02 = +$208.00 -> jlpValue = $10,608.00
    //     shortPnl   = -4,680 * (-0.05) - 2,600 * 0.04 = +$234.00 - $104.00 = +$130.00
    //     funding_3  = 4,680 * 0.003 + 2,600 * 0.002 = +$14.04 + $5.20 = +$19.24
    //     marked     = { SOL: 4,446, ETH: 2,704 }
    //     targets    = { SOL: 0.45 * 10,608 = 4,773.6, ETH: 0.25 * 10,608 = 2,652 }
    //     drifts     = { SOL: 327.6/10,608 = 3.088%, ETH: 52/10,608 = 0.490% } -> NO rebalance
    //     day3Pnl    = 208 + 130 + 19.24 = +$357.24 -> equity_3 = 9,442.93 + 357.24 = $9,800.17
    //
    //   Totals: funding = 4 - 9 + 19.24 = +$14.24, cost = $2.07, rebalances = 1, traded = $2,070
    const days = [
      {
        date: "2026-01-01",
        rJlp: 0.04,
        rSol: 0.1,
        rEth: 0,
        rBtc: 0,
        targetBetas: { SOL: 0.5, ETH: 0.2, BTC: 0 },
        fundingDaily: { SOL: 0.001, ETH: -0.0005, BTC: 0 },
      },
      {
        date: "2026-01-02",
        rJlp: 0,
        rSol: 0.1,
        rEth: -0.05,
        rBtc: 0,
        targetBetas: { SOL: 0.5, ETH: 0.2, BTC: 0 },
        fundingDaily: { SOL: -0.002, ETH: 0.001, BTC: 0 },
      },
      {
        date: "2026-01-03",
        rJlp: 0.02,
        rSol: -0.05,
        rEth: 0.04,
        rBtc: 0,
        targetBetas: { SOL: 0.45, ETH: 0.25, BTC: 0 },
        fundingDaily: { SOL: 0.003, ETH: 0.002, BTC: 0 },
      },
    ];

    const [res] = runBandBacktest(days, {
      positionUsd: 10_000,
      takerFeeBps: 5,
      slippageBps: 5,
      bands: [0.05],
    });
    expect(res!.fundingAssumption).toBe("actual");
    expect(res!.targetMode).toBe("rolling");
    expect(res!.rebalances).toBe(1);
    expect(res!.tradedNotionalUsd).toBeCloseTo(2_070, 9);
    expect(res!.totalCostUsd).toBeCloseTo(2.07, 9);
    expect(res!.fundingUsd).toBeCloseTo(14.24, 9);
    expect(res!.finalEquity).toBeCloseTo(9_800.17, 9);
    expect(res!.equityCurve[0]!.fundingUsd).toBeCloseTo(4, 9);
    expect(res!.equityCurve[1]!.fundingUsd).toBeCloseTo(-9, 9);
    expect(res!.equityCurve[2]!.fundingUsd).toBeCloseTo(19.24, 9);
    expect(res!.equityCurve.map((p) => p.rebalanced)).toEqual([false, true, false]);

    // Mixing funded and unfunded days must throw rather than silently filling
    expect(() =>
      runBandBacktest(
        [days[0]!, { ...days[1]!, fundingDaily: undefined }],
        { fundingAprPct: { SOL: 0, ETH: 0, BTC: 0 }, bands: [0.05] },
      ),
    ).toThrow(RangeError);
  });
});

function makeToyCustody(overrides: {
  mint: string;
  decimals: number;
  isStable: boolean;
  owned: bigint;
  locked?: bigint;
  guaranteedUsd?: bigint;
  globalShortSizes?: bigint;
  globalShortAveragePrices?: bigint;
}): Custody {
  return {
    pool: "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq",
    mint: overrides.mint,
    tokenAccount: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz",
    decimals: overrides.decimals,
    isStable: overrides.isStable,
    oracle: {
      oracleAccount: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz",
      oracleType: "Pyth",
      buffer: 0n,
      maxPriceAgeSec: 60,
    },
    pricing: {
      tradeImpactFeeScalar: 0n,
      buffer: 0n,
      swapSpread: 0n,
      maxLeverage: 0n,
      maxGlobalLongSizes: 0n,
      maxGlobalShortSizes: 0n,
    },
    permissions: {
      allowSwap: true,
      allowAddLiquidity: true,
      allowRemoveLiquidity: true,
      allowIncreasePosition: true,
      allowDecreasePosition: true,
      allowCollateralWithdrawal: true,
      allowLiquidatePosition: true,
    },
    targetRatioBps: 0n,
    assets: {
      feesReserves: 0n,
      owned: overrides.owned,
      locked: overrides.locked ?? 0n,
      guaranteedUsd: overrides.guaranteedUsd ?? 0n,
      globalShortSizes: overrides.globalShortSizes ?? 0n,
      globalShortAveragePrices: overrides.globalShortAveragePrices ?? 0n,
    },
    fundingRateState: {
      cumulativeInterestRate: 0n,
      lastUpdate: 1_700_000_000n,
      hourlyFundingDbps: 0n,
    },
    bump: 255,
    tokenAccountBump: 255,
    increasePositionBps: 0n,
    decreasePositionBps: 0n,
    maxPositionSizeUsd: 0n,
    dovesOracle: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz",
    jumpRateState: {
      minRateBps: 0n,
      maxRateBps: 10_000n,
      targetRateBps: 800n,
      targetUtilizationRate: 800_000_000n,
    },
    dovesAgOracle: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz",
    priceImpactBuffer: {
      openInterest: new Array<bigint>(60).fill(0n),
      lastUpdated: 0n,
      feeFactor: 0n,
      exponent: 1,
      deltaImbalanceThresholdDecimal: 0n,
      maxFeeBps: 0n,
    },
    borrowLendParameters: {
      borrowsLimitInBps: 0n,
      maintainanceMarginBps: 0n,
      protocolFeeBps: 0n,
      liquidationMargin: 0n,
      liquidationFeeBps: 0n,
    },
    borrowsFundingRateState: {
      cumulativeInterestRate: 0n,
      lastUpdate: 1_700_000_000n,
      hourlyFundingDbps: 0n,
    },
    debt: 0n,
    borrowLendInterestsAccured: 0n,
    borrowLimitInTokenAmount: 0n,
    minInterestFeeBps: 0n,
    minInterestFeeGracePeriodSeconds: 0n,
    stakedAmount: 0n,
    __bytesRead: 1068,
    __bytesTotal: 1068,
  };
}

function makeToyPool(): Pool {
  return {
    name: "JLP",
    custodies: [],
    aumUsd: 141_000_000_000n,
    limit: { maxAumUsd: 0n, tokenWeightageBufferBps: 0n, buffer: 0n },
    fees: {
      swapMultiplier: 0n,
      stableSwapMultiplier: 0n,
      addRemoveLiquidityBps: 0n,
      swapBps: 0n,
      taxBps: 0n,
      stableSwapBps: 0n,
      stableSwapTaxBps: 0n,
      liquidationRewardBps: 0n,
      protocolShareBps: 0n,
    },
    poolApr: { lastUpdated: 0n, feeAprBps: 3000n, realizedFeeUsd: 0n },
    maxRequestExecutionSec: 0n,
    bump: 255,
    lpTokenBump: 255,
    inceptionTime: 0n,
    parameterUpdateOracle: { prefix: 0, key: new Uint8Array(32) },
    aumUsdUpdatedAt: 0n,
    __bytesRead: 0,
    __bytesTotal: 0,
  };
}

describe("shockScenarios (single SOL custody toy from aum.test.ts)", () => {
  it("matches exact onchain AUM shocks, static-hedge cancellation, and zero-floor convexity", () => {
    // Same SOL custody values as test/jupiter/aum.test.ts:
    //   owned = 1,000 SOL, locked = 300 SOL, guaranteedUsd = $20,000,
    //   globalShortSizes = $50,000 at avgPrice = $200, base spot = $180.
    //   Base AUM = $20,000 + 700 * $180 - $5,000 = $141,000
    //   Base netDeltaTokens = 700 + ($50,000 / $200) = 950 SOL ($171,000 delta)
    //   JLP supply = 100,000 JLP => Base NAV = $1.41
    //
    //   Shock = -20%: spot = $180 * 0.8 = $144
    //     unencumbered = 700 * $144 = $100,800
    //     short trader profit = $50,000 * ($200 - $144) / $200 = $14,000
    //     shocked AUM = $20,000 + $100,800 - $14,000 = $106,800 (change = -$34,200 = -24.255319%)
    //     static hedge PnL = -950 * ($144 - $180) = +$34,200 (+24.255319%)
    //     net hedged PnL = 0.00% (exact cancellation when OI is fixed and custody AUM > 0!)
    //     newNetDeltaUsd = 950 * $144 = $136,800; notionalChangeUsd = -$34,200
    //
    //   Shock = +20%: spot = $180 * 1.2 = $216
    //     unencumbered = 700 * $216 = $151,200
    //     short trader loss (pool gains) = $50,000 * ($216 - $200) / $200 = +$4,000
    //     shocked AUM = $20,000 + $151,200 + $4,000 = $175,200 (change = +$34,200 = +24.255319%)
    //     static hedge PnL = -950 * ($216 - $180) = -$34,200 (-24.255319%)
    //     net hedged PnL = 0.00%
    const solMint = "So11111111111111111111111111111111111111112";
    const sol = makeToyCustody({
      mint: solMint,
      decimals: 9,
      isStable: false,
      owned: 1_000_000_000_000n,
      locked: 300_000_000_000n,
      guaranteedUsd: 20_000_000_000n,
      globalShortSizes: 50_000_000_000n,
      globalShortAveragePrices: 200_000_000n,
    });
    const pool = makeToyPool();
    const supplyRaw = 100_000_000_000n; // 100,000 JLP (6 decimals)

    const rows = shockScenarios(
      pool,
      [sol],
      supplyRaw,
      { [solMint]: 180 },
      [-0.2, 0.2],
      { corr: "all" },
    );

    const down20 = rows[0]!;
    expect(down20.baseAumUsd).toBeCloseTo(141_000, 6);
    expect(down20.shockedAumUsd).toBeCloseTo(106_800, 6);
    expect(down20.navChangePct).toBeCloseTo((-34_200 / 141_000) * 100, 4);
    expect(down20.staticHedgePnlPct).toBeCloseTo((34_200 / 141_000) * 100, 4);
    expect(down20.netHedgedPnlPct).toBeCloseTo(0, 4);
    expect(down20.assets[0]!.newNetDeltaUsd).toBeCloseTo(136_800, 6);
    expect(down20.assets[0]!.notionalChangeUsd).toBeCloseTo(-34_200, 6);
    expect(down20.assets[0]!.rehedgeUsd).toBeCloseTo(0, 6);
    expect(down20.assumptions.length).toBeGreaterThanOrEqual(3);

    const up20 = rows[1]!;
    expect(up20.shockedAumUsd).toBeCloseTo(175_200, 6);
    expect(up20.navChangePct).toBeCloseTo((34_200 / 141_000) * 100, 4);
    expect(up20.staticHedgePnlPct).toBeCloseTo((-34_200 / 141_000) * 100, 4);
    expect(up20.netHedgedPnlPct).toBeCloseTo(0, 4);
  });

  it("handles corr='solOnly' by leaving ETH price unchanged", () => {
    const solMint = "So11111111111111111111111111111111111111112";
    const ethMint = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";
    const sol = makeToyCustody({
      mint: solMint,
      decimals: 9,
      isStable: false,
      owned: 1_000_000_000_000n,
    });
    const eth = makeToyCustody({
      mint: ethMint,
      decimals: 8,
      isStable: false,
      owned: 10_000_000_000n, // 100 ETH
    });
    const rows = shockScenarios(
      makeToyPool(),
      [sol, eth],
      100_000_000_000n,
      { [solMint]: 100, [ethMint]: 2_000 },
      [-0.2],
      { corr: "solOnly" },
    );
    const r = rows[0]!;
    expect(r.assets.find((a) => a.symbol === "SOL")!.shockedPriceUsd).toBeCloseTo(80, 9);
    expect(r.assets.find((a) => a.symbol === "ETH")!.shockedPriceUsd).toBeCloseTo(2_000, 9);
  });
});
