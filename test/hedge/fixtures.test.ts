import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  bestVenuePerAsset,
  venueComparison,
} from "../../src/lib/hedge/apy";
import { runBandBacktest } from "../../src/lib/hedge/bands";
import {
  alignDaily,
  decomposeReturns,
  feeYieldSummary,
  realizedVsOnchain,
  type TimestampValuePair,
} from "../../src/lib/hedge/decomposition";
import {
  consensusFundingAprPct,
  venueMatrix,
  type CoinGeckoDerivativeTicker,
} from "../../src/lib/hedge/funding";
import { sizeHedge } from "../../src/lib/hedge/hedge";
import { shockScenarios } from "../../src/lib/hedge/scenarios";
import { buildPoolSnapshot } from "../../src/lib/hedge/snapshot";
import { decodeCustody, decodePool } from "../../src/lib/jupiter/layout";

interface MainnetSnapshotFixture {
  slot: number;
  capturedAt?: string;
  pool: { dataBase64: string };
  custodies: {
    pubkey: string;
    dataBase64: string;
    mint: string;
    decimals: number;
    isStable: boolean;
  }[];
  jlpSupply: { amount: string; decimals: number };
}

interface MarketChartFixture {
  prices: TimestampValuePair[];
  market_caps: TimestampValuePair[];
}

interface DefiLlamaRevenueFixture {
  totalDataChart: TimestampValuePair[];
}

const fixturesDir = path.resolve(process.cwd(), "fixtures");
const snapshotPath = path.join(fixturesDir, "mainnet/snapshot.json");
const derivPath = path.join(fixturesDir, "coingecko/derivatives.json");
const jlpChartPath = path.join(
  fixturesDir,
  "coingecko/jlp-market-chart-range.json",
);
const solChartPath = path.join(
  fixturesDir,
  "coingecko/sol-market-chart-range.json",
);
const ethChartPath = path.join(
  fixturesDir,
  "coingecko/eth-market-chart-range.json",
);
const btcChartPath = path.join(
  fixturesDir,
  "coingecko/btc-market-chart-range.json",
);
const dlRevenuePath = path.join(
  fixturesDir,
  "external/defillama-jupiter-perps-supply-side-revenue.json",
);

const allFixturesExist = [
  snapshotPath,
  derivPath,
  jlpChartPath,
  solChartPath,
  ethChartPath,
  btcChartPath,
  dlRevenuePath,
].every((p) => existsSync(p));

const REFERENCE_PRICES_BY_MINT: Record<string, number> = {
  So11111111111111111111111111111111111111112: 60.71,
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs": 1483.3,
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh": 48501,
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 1,
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 1,
  JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD: 1,
};

function decodeBase64(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, "base64"));
}

function loadRealSnapshot() {
  const raw = JSON.parse(
    readFileSync(snapshotPath, "utf-8"),
  ) as MainnetSnapshotFixture;
  const pool = decodePool(decodeBase64(raw.pool.dataBase64));
  const custodies = raw.custodies.map((c) =>
    decodeCustody(decodeBase64(c.dataBase64)),
  );
  const jlpSupplyRaw = BigInt(raw.jlpSupply.amount);
  const nowSec = raw.capturedAt
    ? Math.floor(Date.parse(raw.capturedAt) / 1000)
    : Number(pool.aumUsdUpdatedAt);
  const snapshot = buildPoolSnapshot(
    pool,
    custodies,
    jlpSupplyRaw,
    raw.jlpSupply.decimals,
    REFERENCE_PRICES_BY_MINT,
    raw.slot,
    nowSec,
  );
  return { pool, custodies, jlpSupplyRaw, jlpDecimals: raw.jlpSupply.decimals, snapshot };
}

describe.skipIf(!allFixturesExist)("real fixtures end-to-end", () => {
  it("buildPoolSnapshot matches real mainnet AUM, unit weight sum, and SOL deltaShare", () => {
    const { snapshot } = loadRealSnapshot();

    // poolAum ≈ 591.54M
    expect(snapshot.poolAumUsd).toBeGreaterThan(591_000_000);
    expect(snapshot.poolAumUsd).toBeLessThan(592_000_000);
    expect(snapshot.poolAumUsd / 1e6).toBeCloseTo(591.54, 1);

    // weights sum to 1 ± 1e-9
    const weightSum = snapshot.assets.reduce((s, a) => s + a.weight, 0);
    expect(Math.abs(weightSum - 1)).toBeLessThanOrEqual(1e-9);

    // SOL deltaShare between 0.40 and 0.50
    const sol = snapshot.assets.find((a) => a.symbol === "SOL");
    expect(sol).toBeDefined();
    expect(sol!.deltaShare).toBeGreaterThanOrEqual(0.4);
    expect(sol!.deltaShare).toBeLessThanOrEqual(0.5);

    // Hedge sizing for $10,000 worth of JLP
    const jlpAmount = 10_000 / snapshot.navUsd;
    const sizing = sizeHedge(snapshot, jlpAmount);
    expect(sizing.positionUsd).toBeCloseTo(10_000, 6);
    expect(sizing.legs.map((l) => l.symbol)).toEqual(["SOL", "ETH", "BTC"]);
    expect(sizing.netDeltaUsdAfterHedge).toBeCloseTo(0, 6);
  });

  it("venueMatrix returns >= 3 venues for SOL, ETH, BTC and ranks venueComparison", () => {
    const tickers = JSON.parse(
      readFileSync(derivPath, "utf-8"),
    ) as CoinGeckoDerivativeTicker[];
    const matrix = venueMatrix(tickers);

    expect(matrix.SOL.length).toBeGreaterThanOrEqual(3);
    expect(matrix.ETH.length).toBeGreaterThanOrEqual(3);
    expect(matrix.BTC.length).toBeGreaterThanOrEqual(3);

    const best = bestVenuePerAsset(matrix);
    expect(best.SOL).not.toBeNull();
    expect(best.ETH).not.toBeNull();
    expect(best.BTC).not.toBeNull();
    expect(best.SOL!.intervalAssumed).toBe(false);
    expect(best.ETH!.intervalAssumed).toBe(false);
    expect(best.BTC!.intervalAssumed).toBe(false);

    const { snapshot } = loadRealSnapshot();
    const jlpAmount = 10_000 / snapshot.navUsd;
    const table = venueComparison(snapshot, jlpAmount, matrix);
    expect(table.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < table.length; i++) {
      expect(table[i - 1]!.apy.netApyOnCapitalPct).toBeGreaterThanOrEqual(
        table[i]!.apy.netApyOnCapitalPct,
      );
    }
  });

  it("runs decomposition, realizedVsOnchain comparison, and band backtest on real fixtures", () => {
    const jlpChart = JSON.parse(
      readFileSync(jlpChartPath, "utf-8"),
    ) as MarketChartFixture;
    const solChart = JSON.parse(
      readFileSync(solChartPath, "utf-8"),
    ) as MarketChartFixture;
    const ethChart = JSON.parse(
      readFileSync(ethChartPath, "utf-8"),
    ) as MarketChartFixture;
    const btcChart = JSON.parse(
      readFileSync(btcChartPath, "utf-8"),
    ) as MarketChartFixture;
    const dlRev = JSON.parse(
      readFileSync(dlRevenuePath, "utf-8"),
    ) as DefiLlamaRevenueFixture;

    const aligned = alignDaily({
      jlpPrices: jlpChart.prices,
      jlpMarketCaps: jlpChart.market_caps,
      solPrices: solChart.prices,
      ethPrices: ethChart.prices,
      btcPrices: btcChart.prices,
      lpRevenueDaily: dlRev.totalDataChart,
    });

    expect(aligned.days.length).toBeGreaterThanOrEqual(300);

    const decomp = decomposeReturns(aligned.days);
    expect(decomp.days.length).toBeGreaterThanOrEqual(300);
    expect(decomp.latestOls).not.toBeNull();

    const latest = decomp.latestOls!;
    expect(Number.isFinite(latest.betaSum)).toBe(true);
    expect(Number.isFinite(latest.betaSumSe)).toBe(true);
    expect(Number.isFinite(latest.rSquared)).toBe(true);

    for (const day of decomp.days) {
      expect(Number.isFinite(day.basket)).toBe(true);
      expect(Number.isFinite(day.fees)).toBe(true);
      expect(Number.isFinite(day.residual)).toBe(true);
      expect(day.basket + day.fees + day.residual).toBeCloseTo(day.rJlp, 12);
    }

    const { snapshot, pool, custodies, jlpSupplyRaw, jlpDecimals } =
      loadRealSnapshot();
    const cmp = realizedVsOnchain(latest, snapshot);
    const feeSummary = feeYieldSummary(aligned.days);

    // Trailing 365d fee APR uses the same daily `lpRevenue_t / jlpMarketCap_{t-1}` helper
    // as decomposeReturns, so over 365 days it matches `windows[365].sumFees * 100` exactly.
    expect(feeSummary.trailing365d.days).toBe(365);
    expect(
      Math.abs(feeSummary.trailing365d.aprPct - decomp.windows[365].sumFees * 100),
    ).toBeLessThan(1e-6);

    console.log("\n=== Decomposition & Realized-vs-Onchain (Real Fixtures) ===");
    console.log(
      `Aligned days: ${aligned.days.length} (dropped ${aligned.droppedCount} of ${aligned.totalCandidateDays}), decomposed days: ${decomp.days.length} (${decomp.days[0]!.date} -> ${decomp.days[decomp.days.length - 1]!.date})`,
    );
    console.log(
      `Latest 90d OLS: alpha=${(latest.alpha * 100).toFixed(4)}%/d, R2=${latest.rSquared.toFixed(4)}, betaSum=${latest.betaSum.toFixed(4)} (SE=${latest.betaSumSe.toFixed(4)})`,
    );
    console.log(
      `Primary check (betaSum vs onchain deltaSum): realized=${cmp.primary.realizedBetaSum.toFixed(4)} ± ${cmp.primary.realizedBetaSumSe.toFixed(4)} vs onchain=${cmp.primary.onchainDeltaSum.toFixed(4)} (diff=${cmp.primary.diff >= 0 ? "+" : ""}${cmp.primary.diff.toFixed(4)}, z=${cmp.primary.zScore.toFixed(2)})`,
    );
    for (const a of cmp.perAsset) {
      console.log(
        `  ${a.symbol}: realizedBeta=${a.realizedBeta.toFixed(4)} (SE=${a.se.toFixed(4)}, t=${a.tStat.toFixed(2)}${a.noisy ? " NOISY" : ""}) vs onchainDeltaShare=${a.onchainDeltaShare.toFixed(4)} (diff=${a.diff >= 0 ? "+" : ""}${a.diff.toFixed(4)})`,
      );
    }
    console.log(
      `Trailing LP fee yield (daily market-cap denominator): 7d=${feeSummary.trailing7d.aprPct.toFixed(2)}% (vs Jupiter 7d published APR=${snapshot.feeAprPct.toFixed(2)}%), 30d=${feeSummary.trailing30d.aprPct.toFixed(2)}%, 365d=${feeSummary.trailing365d.aprPct.toFixed(2)}% (decomp 365d fees=${(decomp.windows[365].sumFees * 100).toFixed(2)}%)`,
    );

    // Band backtest using the verified-venue consensus funding (assumed constant)
    const tickers = JSON.parse(
      readFileSync(derivPath, "utf-8"),
    ) as CoinGeckoDerivativeTicker[];
    const matrix = venueMatrix(tickers);
    const consensus = {
      SOL: consensusFundingAprPct(matrix, "SOL"),
      ETH: consensusFundingAprPct(matrix, "ETH"),
      BTC: consensusFundingAprPct(matrix, "BTC"),
    };
    expect(consensus.SOL).not.toBeNull();
    expect(consensus.ETH).not.toBeNull();
    expect(consensus.BTC).not.toBeNull();
    const fundingAprPct = {
      SOL: consensus.SOL!,
      ETH: consensus.ETH!,
      BTC: consensus.BTC!,
    };
    const bestFunding = bestVenuePerAsset(matrix);

    const backtestDays = decomp.days.map((d) => ({
      date: d.date,
      rJlp: d.rJlp,
      rSol: d.rSol,
      rEth: d.rEth,
      rBtc: d.rBtc,
      targetBetas: {
        SOL: d.prevOls.betas.SOL.beta,
        ETH: d.prevOls.betas.ETH.beta,
        BTC: d.prevOls.betas.BTC.beta,
      },
    }));

    const onchainTargetBetas = {
      SOL: snapshot.assets.find((a) => a.symbol === "SOL")!.deltaShare,
      ETH: snapshot.assets.find((a) => a.symbol === "ETH")!.deltaShare,
      BTC: snapshot.assets.find((a) => a.symbol === "BTC")!.deltaShare,
    };

    const rollingBands = runBandBacktest(backtestDays, {
      positionUsd: 10_000,
      matrix,
    });
    const constantBands = runBandBacktest(backtestDays, {
      positionUsd: 10_000,
      matrix,
      constantTargetBetas: onchainTargetBetas,
    });
    // Defaulting through the matrix must equal passing the consensus explicitly.
    const explicitBands = runBandBacktest(backtestDays, {
      positionUsd: 10_000,
      fundingAprPct,
      constantTargetBetas: onchainTargetBetas,
    });
    expect(explicitBands.map((b) => b.finalEquity)).toEqual(
      constantBands.map((b) => b.finalEquity),
    );

    const bestStr = (s: "SOL" | "ETH" | "BTC") =>
      `${bestFunding[s]!.fundingAprPct.toFixed(2)}% (${bestFunding[s]!.market})`;
    console.log(
      `\n=== Rebalance-Band Backtest ($10,000 JLP, ${backtestDays.length} days; funding assumed constant at the verified-venue OI-weighted consensus: SOL=${fundingAprPct.SOL.toFixed(2)}%, ETH=${fundingAprPct.ETH.toFixed(2)}%, BTC=${fundingAprPct.BTC.toFixed(2)}%; best single venue today would be SOL=${bestStr("SOL")}, ETH=${bestStr("ETH")}, BTC=${bestStr("BTC")}) ===`,
    );
    const printBands = (title: string, rows: typeof rollingBands): void => {
      console.log(title);
      for (const b of rows) {
        expect(Number.isFinite(b.finalEquity)).toBe(true);
        expect(Number.isFinite(b.annualizedReturnPct)).toBe(true);
        expect(
          b.annualizedReturnExFundingPct + b.fundingContributionPct,
        ).toBeCloseTo(b.annualizedReturnPct, 9);
        const label = Number.isFinite(b.band)
          ? `${(b.band * 100).toFixed(0)}%`
          : "Inf";
        console.log(
          `  band=${label.padEnd(4)} rebal=${String(b.rebalances).padStart(3)} cost=$${b.totalCostUsd.toFixed(2).padStart(6)} funding=$${b.fundingUsd.toFixed(2).padStart(7)} final=$${b.finalEquity.toFixed(2)} ann=${b.annualizedReturnPct.toFixed(2)}% exFunding=${b.annualizedReturnExFundingPct.toFixed(2)}% fundingContrib=${b.fundingContributionPct.toFixed(2)}pp stdev=${b.dailyHedgedPnlStdevPct.toFixed(3)}%/d maxDD=${b.maxDrawdownPct.toFixed(2)}% worstDay=${b.worstDayPct.toFixed(2)}%`,
        );
      }
    };
    printBands("Mode: Rolling 90d OLS betas (no look-ahead):", rollingBands);
    printBands("Mode: Constant onchain deltaShare:", constantBands);

    // Smoke-check shockScenarios on the real mainnet snapshot
    const scenariosAll = shockScenarios(
      pool,
      custodies,
      jlpSupplyRaw,
      REFERENCE_PRICES_BY_MINT,
      undefined,
      { corr: "all", jlpDecimals, jlpAmount: 10_000 / snapshot.navUsd },
    );
    expect(scenariosAll).toHaveLength(8);
    for (const row of scenariosAll) {
      expect(Math.abs(row.netHedgedPnlPct)).toBeLessThan(0.05);
    }
  });
});
