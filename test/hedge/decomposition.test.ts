import { describe, expect, it } from "vitest";
import {
  RESIDUAL_LABEL,
  alignDaily,
  decomposeReturns,
  feeYieldSummary,
  fitOls,
  realizedVsOnchain,
  type AlignedDailyPoint,
  type OlsObservation,
} from "../../src/lib/hedge/decomposition";
import type { PoolSnapshot } from "../../src/lib/hedge/snapshot";

describe("fitOls (4×4 normal equations)", () => {
  it("recovers exact intercept and betas to < 1e-9 on noise-free data", () => {
    // True parameters: alpha = 0.0005, beta_SOL = 0.45, beta_ETH = 0.12, beta_BTC = 0.18 (sum = 0.75)
    const trueAlpha = 0.0005;
    const trueSol = 0.45;
    const trueEth = 0.12;
    const trueBtc = 0.18;

    const obs: OlsObservation[] = [];
    for (let i = 0; i < 80; i++) {
      // Linearly independent deterministic returns
      const rSol = 0.03 * Math.sin(i * 0.7 + 0.1) + 0.01 * Math.cos(i * 1.9);
      const rEth = 0.02 * Math.cos(i * 1.1 + 0.4) - 0.005 * Math.sin(i * 2.3);
      const rBtc = 0.015 * Math.sin(i * 1.7 + 0.9) + 0.008 * Math.cos(i * 0.5);
      const y = trueAlpha + trueSol * rSol + trueEth * rEth + trueBtc * rBtc;
      obs.push({ y, rSol, rEth, rBtc });
    }

    const res = fitOls(obs);
    expect(res.alpha).toBeCloseTo(trueAlpha, 9);
    expect(res.betas.SOL.beta).toBeCloseTo(trueSol, 9);
    expect(res.betas.ETH.beta).toBeCloseTo(trueEth, 9);
    expect(res.betas.BTC.beta).toBeCloseTo(trueBtc, 9);
    expect(res.betaSum).toBeCloseTo(trueSol + trueEth + trueBtc, 9);
    expect(res.rSquared).toBeCloseTo(1, 9);
    expect(res.residualStd).toBeLessThan(1e-12);
  });

  it("accounts for negative off-diagonal covariances so betaSumSe is much tighter under collinearity", () => {
    // Highly collinear regressors with noise: individual beta SEs inflate, while betaSumSe stays small.
    const obs: OlsObservation[] = [];
    for (let i = 0; i < 90; i++) {
      const common = 0.025 * Math.sin(i * 0.6);
      const rSol = common + 0.0015 * Math.cos(i * 1.7);
      const rEth = common + 0.0015 * Math.sin(i * 2.1);
      const rBtc = common + 0.0015 * Math.cos(i * 2.9);
      const noise = 0.001 * Math.sin(i * 3.7);
      const y = 0.45 * rSol + 0.1 * rEth + 0.15 * rBtc + noise;
      obs.push({ y, rSol, rEth, rBtc });
    }

    const res = fitOls(obs);
    const naiveSumSe = Math.sqrt(
      res.betas.SOL.se ** 2 + res.betas.ETH.se ** 2 + res.betas.BTC.se ** 2,
    );
    expect(res.betaSum).toBeCloseTo(0.7, 2);
    expect(res.betaSumSe).toBeLessThan(naiveSumSe * 0.25);
  });
});

describe("alignDaily, decomposeReturns, realizedVsOnchain, feeYieldSummary", () => {
  it("alignDaily joins on UTC days and drops days with missing or zero market cap", () => {
    const day0 = Date.UTC(2026, 0, 1);
    const day1 = Date.UTC(2026, 0, 2);
    const day2 = Date.UTC(2026, 0, 3);
    const day3 = Date.UTC(2026, 0, 4);

    const aligned = alignDaily({
      jlpPrices: [
        [day0, 3.0],
        [day1, 3.1],
        [day2, 3.2],
        [day3, 3.3],
      ],
      jlpMarketCaps: [
        [day0, 0], // dropped: zero mcap
        [day1, 500_000_000],
        [day2, 510_000_000],
        [day3, 520_000_000],
      ],
      solPrices: [
        [day0, 60],
        [day1, 61],
        [day2, 62],
        [day3, 63],
      ],
      ethPrices: [
        [day0, 1500],
        [day1, 1510],
        // day2 missing -> dropped
        [day3, 1530],
      ],
      btcPrices: [
        [day0, 50000],
        [day1, 50500],
        [day2, 51000],
        [day3, 51500],
      ],
      lpRevenueDaily: [
        [day0 / 1000, 100_000],
        [day1 / 1000, 200_000],
        [day2 / 1000, 300_000],
        [day3 / 1000, 400_000],
      ],
    });

    expect(aligned.totalCandidateDays).toBe(4);
    expect(aligned.droppedCount).toBe(2);
    expect(aligned.days.map((d) => d.date)).toEqual([
      "2026-01-02",
      "2026-01-04",
    ]);
  });

  it("enforces exact daily decomposition identity basket + fees + residual === r_jlp with zero look-ahead", () => {
    const startMs = Date.UTC(2025, 0, 1);
    const alignedDays: AlignedDailyPoint[] = [];
    let jlp = 3.0;
    let sol = 100;
    let eth = 2_000;
    let btc = 50_000;
    const mcap = 500_000_000;

    for (let i = 0; i < 110; i++) {
      const date = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
      if (i > 0) {
        const rSol = 0.03 * Math.sin(i * 0.7) + 0.01 * Math.cos(i * 1.9);
        const rEth = 0.02 * Math.cos(i * 1.1) - 0.005 * Math.sin(i * 2.3);
        const rBtc = 0.015 * Math.sin(i * 1.7) + 0.008 * Math.cos(i * 0.5);
        const feeYield = 0.0008;
        const traderPnlResid = 0.0003 * Math.sin(i * 3.1);
        const rJlp =
          0.45 * rSol + 0.1 * rEth + 0.12 * rBtc + feeYield + traderPnlResid;
        sol *= 1 + rSol;
        eth *= 1 + rEth;
        btc *= 1 + rBtc;
        jlp *= 1 + rJlp;
      }
      alignedDays.push({
        date,
        jlpPrice: jlp,
        jlpMarketCap: mcap,
        solPrice: sol,
        ethPrice: eth,
        btcPrice: btc,
        lpRevenueUsd: mcap * 0.0008,
      });
    }

    const res = decomposeReturns(alignedDays, {
      windowDays: 90,
      minWindowDays: 60,
    });
    expect(res.residualLabel).toBe(RESIDUAL_LABEL);
    // 110 aligned days -> 109 return days -> first OLS at index 59 -> first decomposed day at index 60 -> 49 decomposed days
    expect(res.dailyReturns).toHaveLength(109);
    expect(res.days).toHaveLength(49);

    for (const day of res.days) {
      expect(day.basket + day.fees + day.residual).toBeCloseTo(day.rJlp, 12);
    }

    const allWin = res.windows.all;
    expect(allWin.sumBasket + allWin.sumFees + allWin.sumResidual).toBeCloseTo(
      allWin.sumTotal,
      12,
    );

    // Exact compounded total check vs price ratio over the decomposed span
    const firstDecomposedIdx = 60; // corresponds to alignedDays[61] with base alignedDays[60]
    const expectedCompounded =
      alignedDays[alignedDays.length - 1]!.jlpPrice /
        alignedDays[firstDecomposedIdx]!.jlpPrice -
      1;
    expect(allWin.compoundedTotal).toBeCloseTo(expectedCompounded, 12);
  });

  it("flags noisy per-asset betas (|t| < 2) in realizedVsOnchain and computes exact trailing feeYieldSummary", () => {
    const fakeOls = {
      n: 90,
      alpha: 0,
      alphaSe: 0.001,
      alphaTStat: 0,
      betas: {
        SOL: { beta: 0.48, se: 0.04, tStat: 12 },
        ETH: { beta: 0.05, se: 0.06, tStat: 0.833 }, // |t| < 2 -> noisy
        BTC: { beta: 0.14, se: 0.05, tStat: 2.8 },
      },
      betaSum: 0.67,
      betaSumSe: 0.02,
      rSquared: 0.95,
      residualStd: 0.003,
    };

    const snap: PoolSnapshot = {
      slot: 1,
      poolAumUsd: 500_000_000,
      recomputedAumUsd: 500_000_000,
      jlpSupply: 150_000_000,
      navUsd: 3.33,
      feeAprPct: 30,
      realizedFeeUsd: 1_000_000,
      assets: [
        {
          mint: "s",
          symbol: "SOL",
          isStable: false,
          decimals: 9,
          priceUsd: 60,
          ownedTokens: 0,
          lockedTokens: 0,
          debtTokens: 0,
          stakedTokens: 0,
          guaranteedUsd: 0,
          shortSizeUsd: 0,
          shortAvgPrice: 0,
          custodyAumUsd: 0,
          weight: 0.48,
          netDeltaTokens: 0,
          netDeltaUsd: 0,
          deltaShare: 0.46,
          utilization: 0,
          borrowApr: 0,
        },
        {
          mint: "e",
          symbol: "ETH",
          isStable: false,
          decimals: 8,
          priceUsd: 1500,
          ownedTokens: 0,
          lockedTokens: 0,
          debtTokens: 0,
          stakedTokens: 0,
          guaranteedUsd: 0,
          shortSizeUsd: 0,
          shortAvgPrice: 0,
          custodyAumUsd: 0,
          weight: 0.08,
          netDeltaTokens: 0,
          netDeltaUsd: 0,
          deltaShare: 0.08,
          utilization: 0,
          borrowApr: 0,
        },
        {
          mint: "b",
          symbol: "BTC",
          isStable: false,
          decimals: 8,
          priceUsd: 50000,
          ownedTokens: 0,
          lockedTokens: 0,
          debtTokens: 0,
          stakedTokens: 0,
          guaranteedUsd: 0,
          shortSizeUsd: 0,
          shortAvgPrice: 0,
          custodyAumUsd: 0,
          weight: 0.11,
          netDeltaTokens: 0,
          netDeltaUsd: 0,
          deltaShare: 0.11,
          utilization: 0,
          borrowApr: 0,
        },
      ],
    };

    const cmp = realizedVsOnchain(fakeOls, snap);
    // Primary: realizedBetaSum = 0.67, onchainDeltaSum = 0.46 + 0.08 + 0.11 = 0.65, diff = +0.02, z = +1.0
    expect(cmp.primary.onchainDeltaSum).toBeCloseTo(0.65, 9);
    expect(cmp.primary.diff).toBeCloseTo(0.02, 9);
    expect(cmp.primary.zScore).toBeCloseTo(1.0, 9);
    expect(cmp.perAsset.find((a) => a.symbol === "SOL")!.noisy).toBe(false);
    expect(cmp.perAsset.find((a) => a.symbol === "ETH")!.noisy).toBe(true);
    expect(cmp.perAsset.find((a) => a.symbol === "BTC")!.noisy).toBe(false);

    // feeYieldSummary hand computation on a 3-day return series (4 aligned points: day 0 opening mcap + 3 days)
    // where the pool halves mid-series ($200M -> $100M):
    //   Day 0 (opening): mcap = $200M (its revenue is not counted; it supplies day 1's opening mcap)
    //   Day 1: rev = $200k, prev mcap = $200M -> feeYield = 200k / 200M = 0.0010 (0.10%/d)
    //   Day 2: rev = $400k, prev mcap = $200M -> feeYield = 400k / 200M = 0.0020 (0.20%/d); pool halves to $100M at close
    //   Day 3: rev = $300k, prev mcap = $100M -> feeYield = 300k / 100M = 0.0030 (0.30%/d)
    //   3-day revenue = $200k + $400k + $300k = $900k; annualized = ($900k / 3) * 365 = $109,500,000
    //   Mean daily fee yield = (0.0010 + 0.0020 + 0.0030) / 3 = 0.0020
    //   APR = 0.0020 * 365 * 100 = 73.0%
    //   (Dividing $109.5M by today's shrunken $100M pool would have overstated this as 109.5%.)
    const halvingSeries = [
      { lpRevenueUsd: 999_999, jlpMarketCap: 200_000_000 },
      { lpRevenueUsd: 200_000, jlpMarketCap: 200_000_000 },
      { lpRevenueUsd: 400_000, jlpMarketCap: 100_000_000 },
      { lpRevenueUsd: 300_000, jlpMarketCap: 100_000_000 },
    ];
    const summary = feeYieldSummary(halvingSeries);
    expect(summary.trailing7d.days).toBe(3);
    expect(summary.trailing7d.revenueUsd).toBeCloseTo(900_000, 9);
    expect(summary.trailing7d.annualizedRevenueUsd).toBeCloseTo(109_500_000, 9);
    expect(summary.trailing7d.aprPct).toBeCloseTo(73.0, 9);
    expect(summary.trailing30d.days).toBe(3);
    expect(summary.trailing30d.aprPct).toBeCloseTo(73.0, 9);
    expect(summary.trailing365d.days).toBe(3);
    expect(summary.trailing365d.aprPct).toBeCloseTo(73.0, 9);

    // Constant-pool 10-day series (11 points -> 10 return days): 7d window takes last 7, 30d takes all 10.
    const constantPool = Array.from({ length: 11 }, () => ({
      lpRevenueUsd: 100_000,
      jlpMarketCap: 100_000_000,
    }));
    const constSummary = feeYieldSummary(constantPool);
    expect(constSummary.trailing7d.days).toBe(7);
    expect(constSummary.trailing7d.revenueUsd).toBeCloseTo(700_000, 9);
    expect(constSummary.trailing7d.aprPct).toBeCloseTo(36.5, 9);
    expect(constSummary.trailing30d.days).toBe(10);
    expect(constSummary.trailing30d.aprPct).toBeCloseTo(36.5, 9);
  });
});
