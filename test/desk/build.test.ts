import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildDeskModel,
  DEFAULT_INPUTS,
  type DeskInputs,
  type DeskModel,
  type DeskPayloads,
  type Figure,
} from "../../src/lib/desk";
import { FIXTURE_NOW, loadFixturePayloads } from "./payloads";

let payloads: DeskPayloads;
let model: DeskModel;

beforeAll(async () => {
  payloads = await loadFixturePayloads();
  model = buildDeskModel(payloads, DEFAULT_INPUTS, FIXTURE_NOW);
});

function withInputs(patch: Partial<DeskInputs>): DeskInputs {
  return { ...DEFAULT_INPUTS, ...patch };
}

function isFigure(value: unknown): value is Figure {
  return (
    typeof value === "object" &&
    value !== null &&
    "sourceIds" in value &&
    "computedByUs" in value &&
    "unit" in value &&
    typeof (value as Figure).value === "number"
  );
}

/** Visits every object in the model, handing each Figure and each number to the callbacks. */
function walk(
  value: unknown,
  onFigure: (figure: Figure, where: string) => void,
  onNumber: (n: number, where: string) => void,
  where = "model",
): void {
  if (typeof value === "number") {
    onNumber(value, where);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, onFigure, onNumber, `${where}[${i}]`));
    return;
  }
  if (typeof value === "object" && value !== null) {
    if (isFigure(value)) onFigure(value, where);
    for (const [key, child] of Object.entries(value)) {
      walk(child, onFigure, onNumber, `${where}.${key}`);
    }
  }
}

describe("buildDeskModel from real fixtures", () => {
  it("decodes the pool: AUM ≈ 591.54M and agrees with Jupiter's own figure", () => {
    expect(model.pool.aumUsd.value / 1e6).toBeCloseTo(591.54, 1);
    expect(model.pool.aumUsd.computedByUs).toBe(false);
    expect(model.pool.recomputedAumUsd.computedByUs).toBe(true);
    expect(Math.abs(model.pool.aumCheckPct.value)).toBeLessThan(0.1);
    expect(model.pool.aumVsJupiterPct).not.toBeNull();
    expect(Math.abs(model.pool.aumVsJupiterPct!.value)).toBeLessThan(0.1);
    expect(model.pool.jupiterNavUsd!.value).toBeCloseTo(model.pool.navUsd.value, 2);
    expect(model.pool.dexPriceUsd!.value).toBeGreaterThan(3);
    expect(model.pool.dexPriceUsd!.computedByUs).toBe(false);
    expect(model.pool.dexPremiumPct!.computedByUs).toBe(true);
    expect(model.pool.apr.jupiter_weekly!.value).toBeCloseTo(32.1, 6);
    expect(model.pool.apr.jupiter_weekly!.computedByUs).toBe(false);
    expect(model.pool.onchainFeeAprPct.value).toBeCloseTo(32.1, 6);
    // Daily-denominator fee APRs (`lpRevenue_t / jlpMarketCap_{t-1}` averaged over N days × 365):
    // JLP's pool shrank over the year, so dividing each day by its own opening market cap lands below
    // the old today's-AUM figure: ~30.22% (7d, next to Jupiter's 32.10%), ~20.83% (30d), and ~10.75% (365d),
    // where trailing_365d matches the 365-day decomposition fee sum to floating-point precision.
    expect(model.pool.apr.trailing_7d!.value).toBeGreaterThan(29.5);
    expect(model.pool.apr.trailing_7d!.value).toBeLessThan(31.0);
    expect(model.pool.apr.trailing_30d!.value).toBeGreaterThan(20.5);
    expect(model.pool.apr.trailing_30d!.value).toBeLessThan(21.2);
    expect(model.pool.apr.trailing_365d!.value).toBeGreaterThan(10.5);
    expect(model.pool.apr.trailing_365d!.value).toBeLessThan(11.0);
    expect(
      Math.abs(model.pool.apr.trailing_365d!.value - model.decomposition.totals.feesPct.value),
    ).toBeLessThan(1e-6);
    expect(model.pool.apr.trailing_30d!.sourceIds).toEqual(["defillama-lp-revenue", "cg-market-chart"]);
    expect(model.pool.apr.trailing_365d!.sourceIds).toEqual(["defillama-lp-revenue", "cg-market-chart"]);
    expect(model.meta.mode).toBe("fixture");
    expect(model.meta.slot).toBe(479722574);
    expect(model.meta.capturedAt).toBe("2026-12-10T07:53:22Z");
  });

  it("exposure plus stable equals the position, and the hedge nets the delta to zero", () => {
    const position = model.position.positionUsd.value;
    // DEFAULT_INPUTS holds 10,000 JLP tokens, valued at the recomputed NAV
    expect(position).toBeCloseTo(10_000 * model.pool.navUsd.value, 6);
    const exposure = model.balance.exposure.reduce((s, e) => s + e.usd, 0);
    expect(Math.abs(exposure + model.balance.stableUsd - position) / position).toBeLessThan(1e-6);
    expect(model.balance.exposure.map((e) => e.symbol)).toEqual(["SOL", "ETH", "BTC"]);
    expect(model.balance.netDeltaAfterHedgeUsd).toBeCloseTo(0, 6);
    expect(model.balance.netDeltaAfterHedgePct).toBeCloseTo(0, 9);
    for (const h of model.balance.hedge) {
      const e = model.balance.exposure.find((x) => x.symbol === h.symbol)!;
      expect(h.usd).toBeCloseTo(e.usd, 6);
      expect(h.naiveUsd).not.toBeCloseTo(h.usd, 0);
    }
  });

  it("lists every custody with consistent vault checks", () => {
    expect(model.assets.map((a) => a.symbol)).toEqual(["SOL", "ETH", "BTC", "USDC", "USDT", "JupUSD"]);
    const weightSum = model.assets.reduce((s, a) => s + a.weightPct.value, 0);
    expect(weightSum).toBeCloseTo(100, 6);
    for (const a of model.assets) {
      expect(Number.isFinite(a.vaultCheck.diffPct)).toBe(true);
      expect(a.vaultCheck.explained.length).toBeGreaterThan(0);
    }
    const sol = model.assets.find((a) => a.symbol === "SOL")!;
    expect(Math.abs(sol.vaultCheck.diffPct)).toBeLessThan(0.01);
    const jupUsd = model.assets.find((a) => a.symbol === "JupUSD")!;
    expect(jupUsd.priceUsd.formulaId).toBe("stable_peg");
    expect(jupUsd.priceUsd.sourceIds).toEqual([]);
  });

  it("produces a three-line ticket on non-assumed venues, with the best venue selected", () => {
    expect(model.ticket).toHaveLength(3);
    for (const line of model.ticket) {
      expect(line.side).toBe("short");
      expect(line.intervalAssumed).toBe(false);
      expect(line.venue).not.toBe("dYdX Chain");
      expect(line.text.startsWith(`Short `)).toBe(true);
      expect(line.text).toContain(` ${line.symbol} on `);
      expect(line.marginUsd.value).toBeCloseTo(line.notionalUsd.value / 3, 9);
      expect(line.tokens.computedByUs).toBe(true);
    }
    for (const asset of ["SOL", "ETH", "BTC"] as const) {
      const rows = model.venues[asset];
      expect(rows.length).toBeGreaterThanOrEqual(3);
      const best = rows.filter((r) => r.isBest);
      const selected = rows.filter((r) => r.isSelected);
      expect(best).toHaveLength(1);
      expect(selected).toHaveLength(1);
      expect(selected[0]).toBe(best[0]);
      expect(best[0]!.intervalAssumed).toBe(false);
      const line = model.ticket.find((t) => t.symbol === asset)!;
      expect(line.venue).toBe(best[0]!.market);
    }
    const dydx = Object.values(model.venues)
      .flat()
      .filter((r) => r.market === "dYdX Chain");
    expect(dydx.length).toBeGreaterThan(0);
    for (const row of dydx) {
      expect(row.intervalAssumed).toBe(true);
      expect(row.isBest).toBe(false);
    }
    const nativeNames = new Set(["Phoenix", "Pacifica", "GMX Perpetuals V2 (Solana)"]);
    for (const row of Object.values(model.venues).flat()) {
      expect(row.isSolanaNative, row.market).toBe(nativeNames.has(row.market) || row.market.startsWith("Jupiter"));
    }
    expect(Object.values(model.venues).flat().find((r) => r.market === "Binance (Futures)")?.isSolanaNative).toBe(false);
  });

  it("shows consensus funding from verified venues only", () => {
    for (const asset of ["SOL", "ETH", "BTC"] as const) {
      const f = model.consensusFundingAprPct[asset];
      expect(f.computedByUs).toBe(true);
      expect(f.formulaId).toBe("consensus_funding");
      const verified = model.venues[asset].filter((r) => r.intervalVerified && r.openInterestUsd >= 5_000_000);
      const oi = verified.reduce((s, r) => s + r.openInterestUsd, 0);
      const expected = verified.reduce((s, r) => s + r.openInterestUsd * r.fundingAprPct, 0) / oi;
      expect(f.value).toBeCloseTo(expected, 9);
    }
    expect(model.bands.params.fundingAssumption).toBe("actual");
    expect(model.bands.params.fundingAprByAsset.SOL).toBeCloseTo(model.fundingPastYearPct.SOL!.value, 9);
  });

  it("nets the APY correctly and ties turnover to the selected band", () => {
    const apy = model.apy;
    expect(apy.aprSourceUsed).toBe("trailing_30d");
    expect(apy.unhedgedApyPct.value).toBeCloseTo(model.pool.apr.trailing_30d!.value, 12);
    const position = model.position.positionUsd.value;
    expect(apy.jlpYieldUsd.value).toBeCloseTo((position * apy.unhedgedApyPct.value) / 100, 6);
    expect(apy.netUsd.value).toBeCloseTo(
      apy.jlpYieldUsd.value + apy.fundingUsd.value - apy.tradingCostUsd.value,
      6,
    );
    expect(apy.capitalUsd.value).toBeCloseTo(position + apy.marginUsd.value, 6);
    expect(apy.marginUsd.value).toBeCloseTo(
      model.ticket.reduce((s, t) => s + t.marginUsd.value, 0),
      6,
    );
    expect(apy.netApyOnCapitalPct.value).toBeCloseTo((apy.netUsd.value / apy.capitalUsd.value) * 100, 9);
    expect(apy.turnoverBasis).toBe("selected_band_backtest");
    expect(apy.turnoverPerYear).toBeGreaterThan(0);
    expect(apy.turnoverPerYear).toBeLessThan(5);
    // The selected band is reported once in the table and its turnover is reproducible from it
    const row = model.bands.rows.find((r) => r.isSelected)!;
    const shortStart = position * Object.values(model.bands.params.targetBetas).reduce((s, b) => s + b, 0);
    expect(apy.turnoverPerYear).toBeCloseTo((row.tradedNotionalUsd / shortStart) * (365 / model.bands.params.days), 9);

    // One-year hedged replay on capital (position + margin0)
    const replay = apy.replay!;
    expect(replay).not.toBeNull();
    expect(replay.days).toBe(365);
    expect(replay.startDate).toBe(model.decomposition.startDate);
    expect(replay.endDate).toBe(model.decomposition.endDate);
    // Exact check against the 365d selected band row and the spec's capital formula:
    //   margin0   = Σ first-day targetBetas * P / leverage
    //   capital   = P + margin0
    //   onCapital = ((1 + (finalEquity - P) / capital)^(365 / 365) - 1) * 100
    //   exFunding = ((1 + (finalEquity - funding - P) / capital)^(365 / 365) - 1) * 100
    const betaSum = Object.values(model.bands.params.targetBetas).reduce((s, b) => s + b, 0);
    const replayCapital = position + (betaSum * position) / DEFAULT_INPUTS.leverage;
    const expectedOnCapital = ((row.finalEquityUsd - position) / replayCapital) * 100;
    const expectedExFunding = ((row.finalEquityUsd - row.fundingUsd - position) / replayCapital) * 100;
    expect(replay.fundingBasis).toBe("actual");
    expect(replay.onCapitalPct.value).toBeCloseTo(expectedOnCapital, 9);
    expect(replay.exFundingOnCapitalPct.value).toBeCloseTo(expectedExFunding, 9);
    expect(replay.fundingOnCapitalPct.value).toBeCloseTo(expectedOnCapital - expectedExFunding, 9);
    expect(replay.jlpOnlyPct.value).toBeCloseTo(model.decomposition.compoundedTotalPct.value, 9);
    expect(replay.residualPct.value).toBeCloseTo(model.decomposition.totals.residualPct.value, 9);
    expect(replay.onCapitalPct.computedByUs).toBe(true);
    expect(replay.onCapitalPct.formulaId).toBe("apy_replay");
    expect(replay.exFundingOnCapitalPct.computedByUs).toBe(true);
    expect(replay.exFundingOnCapitalPct.formulaId).toBe("apy_replay");
    expect(replay.fundingOnCapitalPct.computedByUs).toBe(true);
    expect(replay.fundingOnCapitalPct.formulaId).toBe("apy_replay");
    expect(replay.jlpOnlyPct.computedByUs).toBe(true);
    expect(replay.jlpOnlyPct.formulaId).toBe("decomp_compounded");
    expect(replay.residualPct.computedByUs).toBe(true);
    expect(replay.residualPct.formulaId).toBe("decomp_residual");
  });

  it("reproduces realized-vs-onchain betas and the window decomposition identity", () => {
    const d = model.decomposition;
    expect(d.betaSum.agrees).toBe(true);
    expect(Math.abs(d.betaSum.z)).toBeLessThan(3);
    expect(d.betas.map((b) => b.symbol)).toEqual(["SOL", "ETH", "BTC"]);
    expect(d.r2).toBeGreaterThan(0.9);
    expect(d.window).toBe(365);
    expect(d.days).toBe(365);
    expect(d.series).toHaveLength(365);
    expect(d.startDate).toBe(d.series[0]!.date);
    expect(d.endDate).toBe(d.series[d.series.length - 1]!.date);
    expect(d.startReason).toContain("9 Apr 2025");
    const last = d.series[d.series.length - 1]!;
    expect(last.basket + last.fees + last.residual).toBeCloseTo(last.total, 9);
    expect(last.total).toBeCloseTo(d.totals.totalPct.value, 9);
    expect(d.totals.basketPct.value + d.totals.feesPct.value + d.totals.residualPct.value).toBeCloseTo(
      d.totals.totalPct.value,
      9,
    );
    expect(d.compoundedTotalPct.value).not.toBeCloseTo(d.totals.totalPct.value, 3);
  });

  it("reports ex-funding band results with funding separated out", () => {
    const rows = model.bands.rows;
    expect(rows.map((r) => r.bandPct)).toEqual([0.02, 0.05, 0.1, null]);
    expect(rows.filter((r) => r.isSelected)).toHaveLength(1);
    expect(rows.find((r) => r.isSelected)!.bandPct).toBe(0.05);
    for (const r of rows) {
      expect(r.annualizedReturnExFundingPct + r.fundingContributionPct).toBeCloseTo(r.annualizedReturnPct, 9);
    }
    expect(rows[3]!.rebalances).toBe(0);
    expect(rows[3]!.costUsd).toBe(0);
    expect(rows[0]!.rebalances).toBeGreaterThan(rows[1]!.rebalances);
    expect(model.bands.curves).toHaveLength(4);
    expect(model.bands.curves[0]!.points).toHaveLength(model.bands.params.days);
    expect(model.bands.curves[0]!.points[0]!.equity).toBeGreaterThan(0.9 * model.position.positionUsd.value);
    expect(model.bands.params.positionUsd).toBeCloseTo(model.position.positionUsd.value, 9);
  });

  it("scales band dollars linearly with the position while percentages stay put", () => {
    const big = buildDeskModel(payloads, withInputs({ jlpAmount: 50_000 }), FIXTURE_NOW);
    const k = big.position.positionUsd.value / model.position.positionUsd.value;
    expect(k).toBeCloseTo(5, 9);
    for (let i = 0; i < model.bands.rows.length; i++) {
      expect(big.bands.rows[i]!.costUsd).toBeCloseTo(model.bands.rows[i]!.costUsd * k, 6);
      expect(big.bands.rows[i]!.annualizedReturnPct).toBeCloseTo(model.bands.rows[i]!.annualizedReturnPct, 9);
    }
  });

  it("runs the eight price shocks and a hedged book stays near flat", () => {
    expect(model.scenarios).toHaveLength(8);
    for (const s of model.scenarios) {
      expect(Math.abs(s.netPct)).toBeLessThan(0.05);
      expect(s.navChangePct * s.hedgePnlPct).toBeLessThan(0);
    }
    expect(model.scenarios[0]!.shockPct).toBeCloseTo(-30, 9);
  });

  it("references only formulas and sources that exist, and credits CoinGecko", () => {
    const formulaIds = new Set(Object.keys(model.formulas));
    const sourceIds = new Set(model.sources.map((s) => s.id));
    expect([...sourceIds].sort()).toEqual(
      [
        "cg-derivatives",
        "cg-market-chart",
        "cg-onchain-jlp",
        "cg-simple-price",
        "defillama-lp-revenue",
        "hyperliquid-funding",
        "jupiter-jlp-info",
        "pool-rpc",
      ].sort(),
    );
    let figures = 0;
    walk(
      model,
      (f, where) => {
        figures += 1;
        if (f.formulaId !== undefined) {
          expect(formulaIds.has(f.formulaId), `${where} formulaId ${f.formulaId}`).toBe(true);
        }
        for (const id of f.sourceIds) {
          expect(sourceIds.has(id), `${where} sourceId ${id}`).toBe(true);
        }
      },
      () => undefined,
    );
    expect(figures).toBeGreaterThan(100);
    for (const entry of Object.values(model.formulas)) {
      expect(entry.title.length).toBeGreaterThan(0);
      expect(entry.expression.length).toBeGreaterThan(0);
      expect(entry.explanation.split(/(?<=[.!?])\s+/).length).toBeLessThanOrEqual(2);
    }
    for (const source of model.sources) {
      if (source.provider === "CoinGecko") {
        expect(source.attribution).toEqual({
          text: "Data provided by CoinGecko",
          href: "https://www.coingecko.com/en/api?utm_source=jlphedge&utm_medium=referral",
        });
      } else {
        expect(source.attribution).toBeUndefined();
      }
      expect(Number.isNaN(Date.parse(source.fetchedAt))).toBe(false);
    }
    expect(model.formulas.net_delta!.expression).toBe(
      "netDelta_i = (owned_i + debt_i − locked_i) + shortOI_i / shortAvgPrice_i",
    );
    expect(model.formulas.hedge_size!.expression).toBe(
      "short_i = netDelta_i × (yourJLP / JLPsupply) × hedgeRatio",
    );
  });

  it("contains only finite numbers", () => {
    walk(
      model,
      () => undefined,
      (n, where) => {
        expect(Number.isFinite(n), where).toBe(true);
      },
    );
    expect(JSON.parse(JSON.stringify(model))).toEqual(model);
  });

  it("marks our own calculations and leaves raw provider fields alone", () => {
    expect(model.pool.navUsd.computedByUs).toBe(true);
    expect(model.pool.jupiterAumUsd!.computedByUs).toBe(false);
    expect(model.pool.jupiterNavUsd!.computedByUs).toBe(false);
    expect(model.pool.jlpSupply.computedByUs).toBe(false);
    expect(model.assets[0]!.priceUsd.computedByUs).toBe(false);
    expect(model.assets[0]!.netDeltaTokens.computedByUs).toBe(true);
    expect(model.apy.netUsd.computedByUs).toBe(true);
    expect(model.decomposition.totals.basketPct.computedByUs).toBe(true);
  });
});

describe("inputs drive the output", () => {
  it("hedge ratio 0 leaves no hedge and an APY equal to the unhedged APY", () => {
    const m = buildDeskModel(payloads, withInputs({ hedgeRatio: 0 }), FIXTURE_NOW);
    expect(m.ticket).toHaveLength(0);
    expect(m.balance.hedge.every((h) => h.usd === 0 && h.tokens === 0)).toBe(true);
    expect(m.apy.fundingUsd.value).toBe(0);
    expect(m.apy.tradingCostUsd.value).toBe(0);
    expect(m.apy.marginUsd.value).toBe(0);
    expect(m.apy.netApyOnPositionPct.value).toBeCloseTo(m.apy.unhedgedApyPct.value, 9);
    expect(m.apy.netApyOnCapitalPct.value).toBeCloseTo(m.apy.unhedgedApyPct.value, 9);
    expect(m.balance.netDeltaAfterHedgeUsd).toBeCloseTo(
      m.balance.exposure.reduce((s, e) => s + e.usd, 0),
      9,
    );
    for (const s of m.scenarios) expect(s.hedgePnlPct).toBeCloseTo(0, 12);
    expect(m.bands.rows.every((r) => r.rebalances === 0)).toBe(true);
    // With hedgeRatio 0, margin0 = 0 so capital = position, funding = 0, and the 365d replay
    // equals JLP's own compounded 365-day return.
    expect(m.apy.replay).not.toBeNull();
    expect(m.apy.replay!.days).toBe(365);
    expect(m.apy.replay!.onCapitalPct.value).toBeCloseTo(m.decomposition.compoundedTotalPct.value, 9);
    expect(m.apy.replay!.exFundingOnCapitalPct.value).toBeCloseTo(m.decomposition.compoundedTotalPct.value, 9);
  });

  it("hedging only SOL leaves ETH and BTC unhedged and keeps the balance identity", () => {
    const m = buildDeskModel(payloads, withInputs({ hedgedAssets: ["SOL"] }), FIXTURE_NOW);
    expect(m.ticket.map((t) => t.symbol)).toEqual(["SOL"]);
    expect(m.balance.hedge.map((h) => h.symbol)).toEqual(["SOL"]);
    const exposure = m.balance.exposure.reduce((s, e) => s + e.usd, 0);
    expect(Math.abs(exposure + m.balance.stableUsd - m.position.positionUsd.value)).toBeLessThan(1e-6);
    const unhedged = m.balance.exposure.filter((e) => e.symbol !== "SOL").reduce((s, e) => s + e.usd, 0);
    expect(m.balance.netDeltaAfterHedgeUsd).toBeCloseTo(unhedged, 6);
    // The shock table must not credit hedge PnL for assets that are not hedged
    const full = model.scenarios[0]!;
    const sol = m.scenarios[0]!;
    expect(Math.abs(sol.hedgePnlPct)).toBeLessThan(Math.abs(full.hedgePnlPct));
    expect(sol.rehedgeUsd.ETH).toBe(0);
    expect(sol.rehedgeUsd.BTC).toBe(0);
    expect(m.bands.params.targetBetas.ETH).toBe(0);
  });

  it("changing fees, band or window changes the output (no stale memo)", () => {
    const cheap = buildDeskModel(payloads, withInputs({ takerFeeBps: 0, slippageBps: 0 }), FIXTURE_NOW);
    const pricey = buildDeskModel(payloads, withInputs({ takerFeeBps: 20, slippageBps: 20 }), FIXTURE_NOW);
    expect(cheap.apy.tradingCostUsd.value).toBe(0);
    expect(pricey.apy.tradingCostUsd.value).toBeGreaterThan(model.apy.tradingCostUsd.value);
    expect(cheap.bands.rows[0]!.costUsd).toBe(0);
    expect(pricey.bands.rows[0]!.costUsd).toBeGreaterThan(model.bands.rows[0]!.costUsd);

    const tight = buildDeskModel(payloads, withInputs({ bandPct: 0.02 }), FIXTURE_NOW);
    expect(tight.bands.rows.find((r) => r.isSelected)!.bandPct).toBe(0.02);
    expect(tight.apy.turnoverPerYear).toBeGreaterThan(model.apy.turnoverPerYear);

    const short = buildDeskModel(payloads, withInputs({ decompositionWindow: 90 }), FIXTURE_NOW);
    expect(short.decomposition.series).toHaveLength(90);
    expect(short.decomposition.days).toBe(90);
    expect(short.bands.params.days).toBe(90);
    expect(short.decomposition.startDate).not.toBe(model.decomposition.startDate);
    const all = buildDeskModel(payloads, withInputs({ decompositionWindow: "all" }), FIXTURE_NOW);
    expect(all.decomposition.series.length).toBeGreaterThan(model.decomposition.series.length);
    // betas come from the latest rolling fit and do not depend on the window
    expect(all.decomposition.betaSum.realized).toBe(model.decomposition.betaSum.realized);

    // apy.replay always spans the last 365 days regardless of decompositionWindow (30 -> 365 -> all)
    const w30 = buildDeskModel(payloads, withInputs({ decompositionWindow: 30 }), FIXTURE_NOW);
    expect(w30.decomposition.days).toBe(30);
    expect(w30.apy.replay).toEqual(model.apy.replay);
    expect(short.apy.replay).toEqual(model.apy.replay);
    expect(all.apy.replay).toEqual(model.apy.replay);

    // Higher leverage posts less margin (smaller capital), so positive replay return on capital rises
    const lev1 = buildDeskModel(payloads, withInputs({ leverage: 1 }), FIXTURE_NOW);
    const lev5 = buildDeskModel(payloads, withInputs({ leverage: 5 }), FIXTURE_NOW);
    expect(model.apy.replay!.onCapitalPct.value).toBeGreaterThan(0);
    expect(lev1.apy.replay!.onCapitalPct.value).toBeLessThan(model.apy.replay!.onCapitalPct.value);
    expect(lev5.apy.replay!.onCapitalPct.value).toBeGreaterThan(model.apy.replay!.onCapitalPct.value);
    expect(lev1.apy.replay!.exFundingOnCapitalPct.value).toBeLessThan(model.apy.replay!.exFundingOnCapitalPct.value);
    expect(lev5.apy.replay!.exFundingOnCapitalPct.value).toBeGreaterThan(model.apy.replay!.exFundingOnCapitalPct.value);
    // Residual is a % of JLP, so it does not depend on leverage
    expect(lev1.apy.replay!.residualPct.value).toBeCloseTo(model.apy.replay!.residualPct.value, 12);
    expect(lev5.apy.replay!.residualPct.value).toBeCloseTo(model.apy.replay!.residualPct.value, 12);

    const back = buildDeskModel(payloads, DEFAULT_INPUTS, FIXTURE_NOW);
    expect(back).toEqual(model);
  });

  it("honours an explicit venue and falls back with a warning for an unknown one", () => {
    const pick = model.venues.SOL.find((r) => !r.isBest && !r.intervalAssumed)!;
    const m = buildDeskModel(
      payloads,
      withInputs({ venueByAsset: { SOL: pick.market } }),
      FIXTURE_NOW,
    );
    expect(m.ticket.find((t) => t.symbol === "SOL")!.venue).toBe(pick.market);
    expect(m.venues.SOL.filter((r) => r.isSelected)).toHaveLength(1);
    expect(m.venues.SOL.find((r) => r.isSelected)!.market).toBe(pick.market);
    expect(m.venues.SOL.find((r) => r.isBest)!.market).toBe(model.venues.SOL.find((r) => r.isBest)!.market);

    const unknown = buildDeskModel(
      payloads,
      withInputs({ venueByAsset: { SOL: "Nowhere Exchange" } }),
      FIXTURE_NOW,
    );
    expect(unknown.meta.warnings.some((w) => w.includes("Nowhere Exchange"))).toBe(true);
    expect(unknown.ticket.find((t) => t.symbol === "SOL")!.venue).toBe(
      model.ticket.find((t) => t.symbol === "SOL")!.venue,
    );

    const dydx = buildDeskModel(payloads, withInputs({ venueByAsset: { SOL: "dYdX Chain" } }), FIXTURE_NOW);
    const line = dydx.ticket.find((t) => t.symbol === "SOL")!;
    expect(line.venue).toBe("dYdX Chain");
    expect(line.intervalAssumed).toBe(true);
    expect(line.intervalVerified).toBe(false);
  });

  it("falls back from an unavailable APR source", () => {
    const m = buildDeskModel(payloads, withInputs({ aprSource: "jupiter_weekly" }), FIXTURE_NOW);
    expect(m.apy.aprSourceUsed).toBe("jupiter_weekly");
    expect(m.apy.unhedgedApyPct.value).toBeCloseTo(32.1, 6);
    expect(m.apy.unhedgedApyPct.computedByUs).toBe(false);
  });

  it("sanitises out-of-range inputs instead of throwing", () => {
    const m = buildDeskModel(
      payloads,
      withInputs({ jlpAmount: Number.NaN, hedgeRatio: 9, leverage: 0, takerFeeBps: -3 }),
      FIXTURE_NOW,
    );
    expect(m.position.positionUsd.value).toBe(0);
    expect(m.meta.warnings.length).toBeGreaterThanOrEqual(2);
    walk(m, () => undefined, (n, where) => expect(Number.isFinite(n), where).toBe(true));
  });
});

describe("robustness", () => {
  it("builds without the jlp payload: DEX price is null and a warning is raised", () => {
    const m = buildDeskModel({ ...payloads, jlp: null }, DEFAULT_INPUTS, FIXTURE_NOW);
    expect(m.pool.dexPriceUsd).toBeNull();
    expect(m.pool.dexPremiumPct).toBeNull();
    expect(m.meta.available.jlp).toBe(false);
    expect(m.meta.warnings.length).toBeGreaterThan(0);
    expect(m.meta.warnings.some((w) => w.includes("JLP market"))).toBe(true);
    expect(m.ticket).toHaveLength(3);
  });

  it("treats a route error body like a missing payload", () => {
    const errorBody = { mode: "fixture", error: "CoinGecko returned 429", upstream: "coingecko" };
    const m = buildDeskModel(
      { ...payloads, jlp: errorBody, history: errorBody, derivatives: errorBody, funding: errorBody },
      DEFAULT_INPUTS,
      FIXTURE_NOW,
    );
    expect(m.meta.available).toEqual({ jlp: false, history: false, derivatives: false, funding: false });
    expect(m.meta.warnings.some((w) => w.includes("429"))).toBe(true);
    expect(m.decomposition.series).toEqual([]);
    expect(m.decomposition.betas).toEqual([]);
    expect(m.decomposition.betaSum.agrees).toBe(false);
    expect(m.bands.rows).toEqual([]);
    expect(m.bands.curves).toEqual([]);
    expect(m.venues).toEqual({ SOL: [], ETH: [], BTC: [] });
    // Default trailing_30d APR is gone: the model falls back and says so
    expect(m.pool.apr.trailing_30d).toBeNull();
    expect(m.apy.aprSourceUsed).toBe("jupiter_weekly");
    expect(m.meta.warnings.some((w) => w.includes("APR is unavailable"))).toBe(true);
    expect(m.apy.turnoverBasis).toBe("default_assumption");
    expect(m.apy.replay).toBeNull();
    // Without derivatives the ticket still sizes tokens and notional from the pool, with no venue
    expect(m.ticket).toHaveLength(3);
    for (const line of m.ticket) {
      expect(line.venue).toBe("");
      expect(line.tokens.value).toBeGreaterThan(0);
      expect(line.notionalUsd.value).toBeGreaterThan(0);
      expect(line.text).toMatch(/^Short [\d,.]+ (SOL|ETH|BTC)$/);
    }
    expect(m.scenarios).toHaveLength(8);
    walk(m, () => undefined, (n, where) => expect(Number.isFinite(n), where).toBe(true));
  });

  it("survives malformed optional payloads", () => {
    const m = buildDeskModel(
      { ...payloads, jlp: "nope", history: { jlp: {} }, derivatives: { tickers: "x" }, funding: { days: "bad" } },
      DEFAULT_INPUTS,
      FIXTURE_NOW,
    );
    expect(m.meta.available).toEqual({ jlp: false, history: false, derivatives: false, funding: false });
    expect(m.meta.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it("throws when the pool payload is missing or malformed", () => {
    expect(() => buildDeskModel({ ...payloads, pool: null }, DEFAULT_INPUTS, FIXTURE_NOW)).toThrow();
    expect(() =>
      buildDeskModel({ ...payloads, pool: { mode: "live", error: "RPC down", upstream: "solana-rpc" } }, DEFAULT_INPUTS, FIXTURE_NOW),
    ).toThrow(/RPC down/);
    expect(() =>
      buildDeskModel({ ...payloads, pool: { snapshot: { slot: 1 } } }, DEFAULT_INPUTS, FIXTURE_NOW),
    ).toThrow();
  });

  it("uses the LP revenue series from the history route, and falls back to 0.75 × fees without it", () => {
    // The history route returns DeFiLlama supply-side revenue as `lpRevenue`.
    expect(model.meta.warnings.some((w) => w.includes("total Jupiter fees"))).toBe(false);
    expect(model.sources.find((s) => s.id === "defillama-lp-revenue")!.endpoint).toContain("dailySupplySideRevenue");

    // Without it, the builder falls back to 0.75 × total fees and says so.
    const { lpRevenue: _omit, ...withoutLp } = payloads.history as Record<string, unknown>;
    void _omit;
    const m = buildDeskModel({ ...payloads, history: withoutLp }, DEFAULT_INPUTS, FIXTURE_NOW);
    expect(m.meta.warnings.some((w) => w.includes("total Jupiter fees"))).toBe(true);
    expect(m.sources.find((s) => s.id === "defillama-lp-revenue")!.endpoint).toContain("dailyFees");
    // Supply-side revenue is 0.7496–0.7500 of total fees, so both give nearly the same trailing APR.
    expect(m.pool.apr.trailing_30d!.value).toBeCloseTo(model.pool.apr.trailing_30d!.value, 1);
  });

  it("ignores the partial current UTC day in the revenue series", () => {
    const history = payloads.history as Record<string, unknown>;
    const lpRevenue = history.lpRevenue as [number, number][];
    const last = lpRevenue[lpRevenue.length - 1]!;
    const today = Math.floor(Date.parse(FIXTURE_NOW) / 86_400_000) * 86_400;
    const withPartial = { ...history, lpRevenue: [...lpRevenue, [today, last[1] / 1000]] };
    const m = buildDeskModel({ ...payloads, history: withPartial }, DEFAULT_INPUTS, FIXTURE_NOW);
    expect(m.pool.apr.trailing_7d!.value).toBeCloseTo(model.pool.apr.trailing_7d!.value, 9);
  });
});

describe("performance and memoization", () => {
  it("builds in under 150 ms cold and warm, excluding file IO", () => {
    const cold = structuredClone(payloads);
    const t0 = performance.now();
    buildDeskModel(cold, DEFAULT_INPUTS, FIXTURE_NOW);
    const coldMs = performance.now() - t0;

    const runs = 20;
    const t1 = performance.now();
    for (let i = 0; i < runs; i += 1) {
      buildDeskModel(cold, withInputs({ jlpAmount: 10_000 + i * 137 }), FIXTURE_NOW);
    }
    const warmMs = (performance.now() - t1) / runs;
    console.log(`\nbuildDeskModel timing: cold ${coldMs.toFixed(1)} ms, warm ${warmMs.toFixed(1)} ms avg over ${runs} keystrokes`);
    expect(coldMs).toBeLessThan(150);
    expect(warmMs).toBeLessThan(150);
  });

  it("reuses the decoded pool and decomposition for the same payload objects", () => {
    const a = buildDeskModel(payloads, DEFAULT_INPUTS, FIXTURE_NOW);
    const b = buildDeskModel(payloads, withInputs({ jlpAmount: 777 }), FIXTURE_NOW);
    expect(b.decomposition.betaSum).toEqual(a.decomposition.betaSum);
    expect(b.decomposition.series).toEqual(a.decomposition.series);
    expect(b.pool.navUsd.value).toBe(a.pool.navUsd.value);
  });
});

describe("summary for review", () => {
  it("prints one compact summary of the model built from fixtures", () => {
    const f = (n: number, d = 2): string => n.toFixed(d);
    const lines: string[] = [];
    lines.push("=== Desk model summary (fixtures, DEFAULT_INPUTS) ===");
    lines.push(
      `Pool: AUM onchain $${f(model.pool.aumUsd.value / 1e6)}M, recomputed $${f(model.pool.recomputedAumUsd.value / 1e6)}M (${f(model.pool.aumCheckPct.value, 3)}% vs onchain, ${f(model.pool.aumVsJupiterPct!.value, 3)}% vs Jupiter), NAV $${f(model.pool.navUsd.value, 4)}, DEX $${f(model.pool.dexPriceUsd!.value, 4)} (${f(model.pool.dexPremiumPct!.value)}% premium)`,
    );
    lines.push(
      `APR: Jupiter ${f(model.pool.apr.jupiter_weekly!.value)}% | 7d ${f(model.pool.apr.trailing_7d!.value)}% | 30d ${f(model.pool.apr.trailing_30d!.value)}% | 365d ${f(model.pool.apr.trailing_365d!.value)}% (using ${model.apy.aprSourceUsed})`,
    );
    lines.push(`Position: $${f(model.position.positionUsd.value)} = ${f(model.position.shareOfPoolPct.value, 6)}% of pool`);
    lines.push("Ticket:");
    for (const t of model.ticket) {
      lines.push(
        `  ${t.text.padEnd(34)} notional $${f(t.notionalUsd.value).padStart(9)} (naive $${f(t.naiveNotionalUsd.value).padStart(9)}) funding ${f(t.fundingAprPct.value)}% ${t.intervalHours}h${t.intervalVerified ? " verified" : " unverified"} margin $${f(t.marginUsd.value)}`,
      );
    }
    lines.push(
      `Consensus funding: SOL ${f(model.consensusFundingAprPct.SOL.value)}% ETH ${f(model.consensusFundingAprPct.ETH.value)}% BTC ${f(model.consensusFundingAprPct.BTC.value)}%`,
    );
    lines.push(
      `Past-year Hyperliquid funding: SOL ${f(model.fundingPastYearPct.SOL!.value)}% ETH ${f(model.fundingPastYearPct.ETH!.value)}% BTC ${f(model.fundingPastYearPct.BTC!.value)}%`,
    );
    const a = model.apy;
    lines.push(
      `APY: yield $${f(a.jlpYieldUsd.value)} + funding $${f(a.fundingUsd.value)} - cost $${f(a.tradingCostUsd.value)} = net $${f(a.netUsd.value)}; on capital $${f(a.capitalUsd.value)} (margin $${f(a.marginUsd.value)}) ${f(a.netApyOnCapitalPct.value)}%, on position ${f(a.netApyOnPositionPct.value)}%, unhedged ${f(a.unhedgedApyPct.value)}%; turnover ${f(a.turnoverPerYear)}x/yr`,
    );
    if (a.replay) {
      lines.push(
        `Replay (${a.replay.days}d ${a.replay.startDate} -> ${a.replay.endDate}, ${a.replay.fundingBasis}): onCapital ${f(a.replay.onCapitalPct.value)}%, exFunding ${f(a.replay.exFundingOnCapitalPct.value)}%, funding ${f(a.replay.fundingOnCapitalPct.value)}%, jlpOnly ${f(a.replay.jlpOnlyPct.value)}%, residual ${f(a.replay.residualPct.value)}%`,
      );
    }
    const d = model.decomposition;
    lines.push(
      `Decomposition ${d.window}d ${d.startDate} -> ${d.endDate}: total ${f(d.totals.totalPct.value)}% = basket ${f(d.totals.basketPct.value)}% + fees ${f(d.totals.feesPct.value)}% + residual ${f(d.totals.residualPct.value)}% (compounded ${f(d.compoundedTotalPct.value)}%)`,
    );
    lines.push(
      `betaSum realized ${f(d.betaSum.realized, 4)} ± ${f(d.betaSum.se, 4)} vs onchain ${f(d.betaSum.onchain, 4)} (z=${f(d.betaSum.z)}, agrees=${d.betaSum.agrees}), R2 ${f(d.r2, 4)}`,
    );
    for (const b of d.betas) {
      lines.push(`  ${b.symbol}: beta ${f(b.beta, 4)} (se ${f(b.se, 4)}, t ${f(b.t)}${b.noisy ? " NOISY" : ""}) vs onchain ${f(b.onchainDeltaShare, 4)}`);
    }
    lines.push(
      `Bands ($${f(model.bands.params.positionUsd, 0)}, ${model.bands.params.days}d ${model.bands.params.startDate} -> ${model.bands.params.endDate}, fee ${model.bands.params.feeBps}bps + slip ${model.bands.params.slipBps}bps, ${model.bands.params.fundingAssumption} funding SOL ${f(model.bands.params.fundingAprByAsset.SOL)}% ETH ${f(model.bands.params.fundingAprByAsset.ETH)}% BTC ${f(model.bands.params.fundingAprByAsset.BTC)}%):`,
    );
    lines.push("  band   rebal   cost$  fund$   annRet%  exFund%  fundPP  teDaily%  maxDD%  worstDay%");
    for (const r of model.bands.rows) {
      lines.push(
        `  ${(r.bandPct === null ? "never" : `${f(r.bandPct * 100, 0)}%`).padEnd(6)} ${String(r.rebalances).padStart(5)} ${f(r.costUsd).padStart(7)} ${f(r.fundingUsd).padStart(6)} ${f(r.annualizedReturnPct).padStart(8)} ${f(r.annualizedReturnExFundingPct).padStart(8)} ${f(r.fundingContributionPct).padStart(7)} ${f(r.trackingErrorDailyPct, 3).padStart(9)} ${f(r.maxDrawdownPct).padStart(7)} ${f(r.worstDayPct).padStart(9)}${r.isSelected ? "  <- selected" : ""}`,
      );
    }
    lines.push("Scenarios (shock: NAV / hedge / net):");
    lines.push(
      "  " + model.scenarios.map((s) => `${s.shockPct > 0 ? "+" : ""}${f(s.shockPct, 0)}%: ${f(s.navChangePct)}/${f(s.hedgePnlPct)}/${f(s.netPct, 4)}`).join("  "),
    );
    lines.push(`Warnings: ${model.meta.warnings.length === 0 ? "none" : model.meta.warnings.join(" | ")}`);
    console.log(`\n${lines.join("\n")}`);
    expect(lines.length).toBeGreaterThan(10);
  });
});

describe("review additions (10 Dec)", () => {
  it("lists Phoenix as a Solana-native, verified hourly venue for ETH and BTC", () => {
    for (const asset of ["ETH", "BTC"] as const) {
      const phoenix = model.venues[asset].find((v) => v.market === "Phoenix");
      expect(phoenix, `Phoenix ${asset}`).toBeDefined();
      expect(phoenix!.isSolanaNative).toBe(true);
      expect(phoenix!.intervalHours).toBe(1);
      expect(phoenix!.intervalAssumed).toBe(false);
    }
  });

  it("shows what a pool-weight hedge would leave you with under price shocks", () => {
    // The net-delta hedge is exact while trader positions are held fixed; the weight-based one is not.
    for (const row of model.scenarios) {
      expect(Math.abs(row.netPct)).toBeLessThan(0.01);
    }
    const down30 = model.scenarios.find((r) => r.shockPct === -30)!;
    const up30 = model.scenarios.find((r) => r.shockPct === 30)!;
    // Weights overstate crypto exposure (they ignore trader longs), so a weight hedge is over-short:
    // it gains when prices fall and loses when they rise.
    expect(down30.naiveNetPct).toBeGreaterThan(0.1);
    expect(up30.naiveNetPct).toBeLessThan(-0.1);
    console.log(
      "[scenarios] naive weight-hedge net %:",
      model.scenarios.map((r) => `${r.shockPct}%: ${r.naiveNetPct.toFixed(3)}`).join(", "),
    );
  });
});

describe("exit liquidity (Getting out)", () => {
  it("computes pool shares, totals, 7-day candles (oldest first) and level from real fixtures", () => {
    const exit = model.exit!;
    expect(exit).not.toBeNull();
    expect(exit.pools).toHaveLength(5);

    // Top 5 pools sorted by reserveUsd descending
    for (let i = 1; i < exit.pools.length; i += 1) {
      expect(exit.pools[i - 1]!.reserveUsd.value).toBeGreaterThanOrEqual(
        exit.pools[i]!.reserveUsd.value,
      );
    }

    const pos = model.position.positionUsd.value;
    const top = exit.pools[0]!;
    expect(top.address).toBe("6a3m2EgFFKfsFuQtP4LJJXPcAe3TQYXNyHUjjZpUxYgd");
    expect(top.name).toBe("JLP / SOL");
    expect(top.dex).toBe("orca");
    expect(top.reserveUsd.value).toBeCloseTo(1_033_733.0261, 4);
    expect(top.volume24hUsd.value).toBeCloseTo(3_463_468.17336453, 4);
    expect(top.reserveUsd.computedByUs).toBe(false);
    expect(top.volume24hUsd.computedByUs).toBe(false);

    // Hand-computed share of each pool and total liquidity/volume
    const expectedTotalReserve = exit.pools.reduce((s, p) => s + p.reserveUsd.value, 0);
    const expectedTotalVol = exit.pools.reduce((s, p) => s + p.volume24hUsd.value, 0);
    expect(exit.totalReserveUsd.value).toBeCloseTo(expectedTotalReserve, 6);
    expect(exit.totalReserveUsd.value).toBeCloseTo(2_270_396.2574, 3);
    expect(exit.positionShareOfTopPoolPct.value).toBeCloseTo((pos / top.reserveUsd.value) * 100, 9);
    expect(exit.positionShareOfTopPoolPct.formulaId).toBe("exit_share");
    expect(exit.positionShareOfDayVolumePct).not.toBeNull();
    expect(exit.positionShareOfDayVolumePct!.value).toBeCloseTo((pos / expectedTotalVol) * 100, 9);
    for (const p of exit.pools) {
      expect(p.sharePct.value).toBeCloseTo((pos / p.reserveUsd.value) * 100, 9);
      expect(p.sharePct.formulaId).toBe("exit_share");
    }

    // 10,000 JLP ≈ $33,217 -> ~3.21% of the $1.034M top pool -> "noticeable"
    expect(exit.positionShareOfTopPoolPct.value).toBeGreaterThan(3);
    expect(exit.positionShareOfTopPoolPct.value).toBeLessThan(3.5);
    expect(exit.level).toBe("noticeable");

    // Candles: 168 hourly closes sorted oldest first with ISO timestamps
    expect(exit.candles).toHaveLength(168);
    expect(exit.candles[0]!.t).toBe("2026-12-03T09:00:00.000Z");
    expect(exit.candles[167]!.t).toBe("2026-12-10T08:00:00.000Z");
    for (let i = 1; i < exit.candles.length; i += 1) {
      expect(Date.parse(exit.candles[i]!.t)).toBeGreaterThan(Date.parse(exit.candles[i - 1]!.t));
    }
    expect(exit.candlePool).toEqual({
      name: top.name,
      dex: top.dex,
      address: top.address,
    });
    expect(exit.high7d.value).toBeCloseTo(3.575642257774797, 9);
    expect(exit.low7d.value).toBeCloseTo(3.0468529346880207, 9);
    expect(exit.change7dPct.value).toBeCloseTo(
      ((exit.candles[167]!.close - exit.candles[0]!.close) / exit.candles[0]!.close) * 100,
      9,
    );
    expect(exit.high7d.formulaId).toBe("exit_range");
    expect(exit.low7d.formulaId).toBe("exit_range");
    expect(exit.change7dPct.formulaId).toBe("exit_range");
  });

  it("classifies level thresholds accurately at 0.99%, 1%, 10%, and 10.01%", () => {
    const nav = model.pool.navUsd.value;
    const syntheticJlp = {
      ...(payloads.jlp as Record<string, unknown>),
      pools: [
        {
          address: "pool-small",
          name: "JLP / USDC",
          dex: "meteora",
          reserve_usd: 200_000,
          volume_24h: 50_000,
        },
        {
          address: "pool-top",
          name: "JLP / SOL",
          dex: "orca",
          reserve_usd: 1_000_000,
          volume_24h: 500_000,
        },
      ],
      ohlcv: [
        [1796889600, 3.3, 3.4, 3.2, 3.35, 1000],
        [1796886000, 3.2, 3.3, 3.1, 3.25, 2000],
      ],
    };

    const atPct = (pct: number) =>
      buildDeskModel(
        { ...payloads, jlp: syntheticJlp },
        withInputs({ jlpAmount: ((pct / 100) * 1_000_000) / nav }),
        FIXTURE_NOW,
      ).exit!;

    const p099 = atPct(0.99);
    expect(p099.positionShareOfTopPoolPct.value).toBeCloseTo(0.99, 6);
    expect(p099.level).toBe("small");
    // Unsorted pools in payload are sorted deepest-first
    expect(p099.pools[0]!.address).toBe("pool-top");
    expect(p099.pools[1]!.address).toBe("pool-small");
    // Candles reversed to oldest-first
    expect(p099.candles.map((c) => c.close)).toEqual([3.25, 3.35]);
    expect(p099.change7dPct.value).toBeCloseTo(((3.35 - 3.25) / 3.25) * 100, 9);

    const p100 = atPct(1.0);
    expect(p100.positionShareOfTopPoolPct.value).toBeCloseTo(1.0, 6);
    expect(p100.level).toBe("noticeable");

    const p1000 = atPct(10.0);
    expect(p1000.positionShareOfTopPoolPct.value).toBeCloseTo(10.0, 6);
    expect(p1000.level).toBe("noticeable");

    const p1001 = atPct(10.01);
    expect(p1001.positionShareOfTopPoolPct.value).toBeCloseTo(10.01, 6);
    expect(p1001.level).toBe("too_big");
  });

  it("handles null payload, empty pools, and zero 24h volume cleanly", () => {
    const missing = buildDeskModel({ ...payloads, jlp: null }, DEFAULT_INPUTS, FIXTURE_NOW);
    expect(missing.exit).toBeNull();

    const emptyPools = buildDeskModel(
      { ...payloads, jlp: { ...(payloads.jlp as Record<string, unknown>), pools: [] } },
      DEFAULT_INPUTS,
      FIXTURE_NOW,
    );
    expect(emptyPools.exit).toBeNull();

    const zeroVol = buildDeskModel(
      {
        ...payloads,
        jlp: {
          ...(payloads.jlp as Record<string, unknown>),
          pools: [
            {
              address: "pool-zero-vol",
              name: "JLP / SOL",
              dex: "orca",
              reserve_usd: 500_000,
              volume_24h: 0,
            },
          ],
          ohlcv: [],
        },
      },
      DEFAULT_INPUTS,
      FIXTURE_NOW,
    );
    expect(zeroVol.exit).not.toBeNull();
    expect(zeroVol.exit!.positionShareOfDayVolumePct).toBeNull();
    expect(zeroVol.exit!.candles).toEqual([]);
  });
});

describe("market-wide open interest (underlyings)", () => {
  it("maps bitcoin, ethereum and solana open interest and 24h change from fixtures", () => {
    expect(model.market.SOL).not.toBeNull();
    expect(model.market.ETH).not.toBeNull();
    expect(model.market.BTC).not.toBeNull();

    expect(model.market.SOL!.openInterestUsd.value).toBeCloseTo(3_380_082_687.35, 2);
    expect(model.market.SOL!.oiChange24hPct.value).toBeCloseTo(3.7851343230855727, 6);
    expect(model.market.ETH!.openInterestUsd.value).toBeCloseTo(21_744_005_441.9, 2);
    expect(model.market.ETH!.oiChange24hPct.value).toBeCloseTo(5.299648205334244, 6);
    expect(model.market.BTC!.openInterestUsd.value).toBeCloseTo(37_812_724_113.45, 2);
    expect(model.market.BTC!.oiChange24hPct.value).toBeCloseTo(3.3021411235114755, 6);

    for (const asset of ["SOL", "ETH", "BTC"] as const) {
      const entry = model.market[asset]!;
      expect(entry.openInterestUsd.computedByUs).toBe(false);
      expect(entry.openInterestUsd.formulaId).toBe("market_oi");
      expect(entry.openInterestUsd.sourceIds).toEqual(["cg-derivatives"]);
      expect(entry.oiChange24hPct.computedByUs).toBe(false);
      expect(entry.oiChange24hPct.formulaId).toBe("market_oi");
    }
  });

  it("returns null per asset when derivatives or underlyings are absent", () => {
    const noDeriv = buildDeskModel({ ...payloads, derivatives: null }, DEFAULT_INPUTS, FIXTURE_NOW);
    expect(noDeriv.market).toEqual({ SOL: null, ETH: null, BTC: null });

    const { underlyings: _omit, ...withoutUnderlyings } = payloads.derivatives as Record<string, unknown>;
    void _omit;
    const noUnder = buildDeskModel(
      { ...payloads, derivatives: withoutUnderlyings },
      DEFAULT_INPUTS,
      FIXTURE_NOW,
    );
    expect(noUnder.market).toEqual({ SOL: null, ETH: null, BTC: null });

    const partial = buildDeskModel(
      {
        ...payloads,
        derivatives: {
          ...withoutUnderlyings,
          underlyings: [
            { id: "solana", open_interest: 1_500_000_000, open_interest_change_percentage_24h: -2.4 },
          ],
        },
      },
      DEFAULT_INPUTS,
      FIXTURE_NOW,
    );
    expect(partial.market.SOL!.openInterestUsd.value).toBe(1_500_000_000);
    expect(partial.market.SOL!.oiChange24hPct.value).toBe(-2.4);
    expect(partial.market.ETH).toBeNull();
    expect(partial.market.BTC).toBeNull();
  });
});

describe("real Hyperliquid funding & rolling betas replay", () => {
  it("reproduces the 2025-12-10 -> 2026-12-09 reference table to 0.01", () => {
    expect(model.bands.params.fundingAssumption).toBe("actual");
    expect(model.bands.params.targetMode).toBe("rolling");
    expect(model.bands.params.days).toBe(365);
    expect(model.bands.params.startDate).toBe("2025-12-10");
    expect(model.bands.params.endDate).toBe("2026-12-09");

    // Past-365-day Hyperliquid funding sums: SOL 1.25%, ETH 6.00%, BTC 5.77%
    expect(model.fundingPastYearPct.SOL!.value).toBeCloseTo(1.25, 2);
    expect(model.fundingPastYearPct.ETH!.value).toBeCloseTo(6.0, 2);
    expect(model.fundingPastYearPct.BTC!.value).toBeCloseTo(5.77, 2);
    for (const asset of ["SOL", "ETH", "BTC"] as const) {
      expect(model.fundingPastYearPct[asset]!.formulaId).toBe("funding_past_year");
      expect(model.fundingPastYearPct[asset]!.sourceIds).toEqual(["hyperliquid-funding"]);
    }

    // Reference band rows (hedge 100%, 8 bps cost = 5 + 3 bps, 365 days)
    const expected = [
      { bandPct: 0.02, total: 7.87, exFunding: 5.94, funding: 1.93, rebalances: 43 },
      { bandPct: 0.05, total: 5.4, exFunding: 3.45, funding: 1.95, rebalances: 12 },
      { bandPct: 0.1, total: 7.17, exFunding: 5.25, funding: 1.93, rebalances: 3 },
      { bandPct: null, total: 3.08, exFunding: 1.62, funding: 1.45, rebalances: 0 },
    ] as const;

    expect(model.bands.rows).toHaveLength(4);
    for (const exp of expected) {
      const row = model.bands.rows.find((r) => r.bandPct === exp.bandPct)!;
      expect(row).toBeDefined();
      expect(row.rebalances).toBe(exp.rebalances);
      expect(row.annualizedReturnPct).toBeCloseTo(exp.total, 2);
      expect(row.annualizedReturnExFundingPct).toBeCloseTo(exp.exFunding, 2);
      expect(row.fundingContributionPct).toBeCloseTo(exp.funding, 2);
    }

    // Replay on capital + JLP-only compounded return (−29.8% for 2025-12-10 -> 2026-12-09)
    const replay = model.apy.replay!;
    expect(replay.fundingBasis).toBe("actual");
    expect(replay.startDate).toBe("2025-12-10");
    expect(replay.endDate).toBe("2026-12-09");
    expect(replay.days).toBe(365);
    expect(replay.jlpOnlyPct.value).toBeCloseTo(-29.76, 2);
    expect(replay.exFundingOnCapitalPct.value + replay.fundingOnCapitalPct.value).toBeCloseTo(
      replay.onCapitalPct.value,
      9,
    );
  });

  it("stability: changing today's derivatives payload or pool snapshot does not change apy.replay or band rows (except dollar scaling)", () => {
    // 1. Drastically change today's derivatives payload (flip funding signs and multiply by 5)
    const origDeriv = payloads.derivatives as {
      tickers: Array<Record<string, unknown>>;
      [k: string]: unknown;
    };
    const mutatedDeriv = {
      ...origDeriv,
      tickers: origDeriv.tickers.map((t) => ({
        ...t,
        funding_rate: typeof t.funding_rate === "number" ? -t.funding_rate * 5 - 0.05 : -0.05,
      })),
    };
    const mDeriv = buildDeskModel(
      { ...payloads, derivatives: mutatedDeriv },
      DEFAULT_INPUTS,
      FIXTURE_NOW,
    );
    expect(mDeriv.consensusFundingAprPct.SOL.value).not.toBeCloseTo(
      model.consensusFundingAprPct.SOL.value,
      1,
    );
    expect(mDeriv.apy.replay).toEqual(model.apy.replay);
    expect(mDeriv.bands.rows).toEqual(model.bands.rows);

    // 2. Drastically change today's pool snapshot prices (double SOL, halve ETH, triple BTC)
    const origPool = payloads.pool as {
      prices: Record<string, number>;
      [k: string]: unknown;
    };
    const mutatedPrices: Record<string, number> = { ...origPool.prices };
    mutatedPrices["So11111111111111111111111111111111111111112"] =
      (mutatedPrices["So11111111111111111111111111111111111111112"] ?? 100) * 2;
    mutatedPrices["7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs"] =
      (mutatedPrices["7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs"] ?? 2000) * 0.5;
    mutatedPrices["3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh"] =
      (mutatedPrices["3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh"] ?? 80000) * 3;

    const mPool = buildDeskModel(
      { ...payloads, pool: { ...origPool, prices: mutatedPrices } },
      DEFAULT_INPUTS,
      FIXTURE_NOW,
    );
    const scale = mPool.position.positionUsd.value / model.position.positionUsd.value;
    expect(Math.abs(scale - 1)).toBeGreaterThan(0.1);
    expect(mPool.apy.replay!.onCapitalPct.value).toBeCloseTo(model.apy.replay!.onCapitalPct.value, 12);
    expect(mPool.apy.replay!.exFundingOnCapitalPct.value).toBeCloseTo(
      model.apy.replay!.exFundingOnCapitalPct.value,
      12,
    );
    expect(mPool.apy.replay!.fundingOnCapitalPct.value).toBeCloseTo(
      model.apy.replay!.fundingOnCapitalPct.value,
      12,
    );
    expect(mPool.apy.replay!.jlpOnlyPct.value).toBeCloseTo(model.apy.replay!.jlpOnlyPct.value, 12);
    for (let i = 0; i < model.bands.rows.length; i += 1) {
      const a = model.bands.rows[i]!;
      const b = mPool.bands.rows[i]!;
      expect(b.rebalances).toBe(a.rebalances);
      expect(b.annualizedReturnPct).toBeCloseTo(a.annualizedReturnPct, 12);
      expect(b.annualizedReturnExFundingPct).toBeCloseTo(a.annualizedReturnExFundingPct, 12);
      expect(b.fundingContributionPct).toBeCloseTo(a.fundingContributionPct, 12);
      expect(b.trackingErrorDailyPct).toBeCloseTo(a.trackingErrorDailyPct, 12);
      expect(b.maxDrawdownPct).toBeCloseTo(a.maxDrawdownPct, 12);
      expect(b.worstDayPct).toBeCloseTo(a.worstDayPct, 12);
      expect(b.costUsd).toBeCloseTo(a.costUsd * scale, 6);
      expect(b.fundingUsd).toBeCloseTo(a.fundingUsd * scale, 6);
      expect(b.tradedNotionalUsd).toBeCloseTo(a.tradedNotionalUsd * scale, 6);
      expect(b.finalEquityUsd).toBeCloseTo(a.finalEquityUsd * scale, 6);
    }
  });

  it("falls back to constant consensus funding with flag and warning when funding payload is missing", () => {
    const m = buildDeskModel({ ...payloads, funding: null }, DEFAULT_INPUTS, FIXTURE_NOW);
    expect(m.meta.available.funding).toBe(false);
    expect(m.fundingPastYearPct).toEqual({ SOL: null, ETH: null, BTC: null });
    expect(m.bands.params.fundingAssumption).toBe("assumed constant");
    expect(m.apy.replay!.fundingBasis).toBe("assumed constant");
    expect(m.bands.params.fundingAprByAsset.SOL).toBeCloseTo(
      m.consensusFundingAprPct.SOL.value,
      12,
    );
    expect(m.meta.warnings.some((w) => w.toLowerCase().includes("funding"))).toBe(true);
    // Ex-funding return still uses rolling betas, so it matches actual-funding ex-funding return
    expect(m.apy.replay!.exFundingOnCapitalPct.value).toBeCloseTo(
      model.apy.replay!.exFundingOnCapitalPct.value,
      9,
    );
    expect(m.apy.replay!.onCapitalPct.value).not.toBeCloseTo(
      model.apy.replay!.onCapitalPct.value,
      1,
    );
  });

  it("cuts gaps in funding data instead of filling them, and starts window 'all' where funding + betas exist", () => {
    const orig = payloads.funding as {
      days: Record<"SOL" | "ETH" | "BTC", Record<string, number>>;
      [k: string]: unknown;
    };

    // 1. Trailing gap: drop the last 10 days (2026-11-30 .. 2026-12-09) from SOL
    const trimmedEnd = structuredClone(orig);
    const allDates = Object.keys(trimmedEnd.days.SOL).sort();
    const droppedTail = allDates.slice(-10);
    for (const d of droppedTail) delete trimmedEnd.days.SOL[d];

    const mTail = buildDeskModel(
      { ...payloads, funding: trimmedEnd },
      DEFAULT_INPUTS,
      FIXTURE_NOW,
    );
    expect(mTail.bands.params.fundingAssumption).toBe("actual");
    expect(mTail.bands.params.days).toBe(355);
    expect(mTail.bands.params.startDate).toBe("2025-12-10");
    expect(mTail.bands.params.endDate).toBe("2026-11-29");
    expect(mTail.apy.replay!.days).toBe(355);
    expect(mTail.apy.replay!.endDate).toBe("2026-11-29");
    expect(mTail.bands.curves[0]!.points).toHaveLength(355);
    expect(mTail.bands.curves[0]!.points.some((p) => droppedTail.includes(p.date))).toBe(false);

    // 2. Leading gap in window "all": drop the first 20 decomposed days from ETH
    const allModel = buildDeskModel(payloads, withInputs({ decompositionWindow: "all" }), FIXTURE_NOW);
    const trimmedStart = structuredClone(orig);
    const first20 = allModel.decomposition.series.slice(0, 20).map((s) => s.date);
    for (const d of first20) delete trimmedStart.days.ETH[d];
    const mAll = buildDeskModel(
      { ...payloads, funding: trimmedStart },
      withInputs({ decompositionWindow: "all" }),
      FIXTURE_NOW,
    );
    expect(mAll.bands.params.days).toBe(allModel.bands.params.days - 20);
    expect(mAll.bands.params.startDate).toBe(allModel.decomposition.series[20]!.date);
    expect(mAll.bands.params.endDate).toBe("2026-12-09");

    // 3. Internal gap: delete a single date inside the 365-day window
    const gapDate = "2026-06-15";
    const withGap = structuredClone(orig);
    delete withGap.days.BTC[gapDate];
    const mGap = buildDeskModel({ ...payloads, funding: withGap }, DEFAULT_INPUTS, FIXTURE_NOW);
    expect(mGap.bands.params.fundingAssumption).toBe("actual");
    expect(mGap.bands.params.days).toBeLessThan(365);
    expect(mGap.bands.curves[0]!.points.some((p) => p.date === gapDate)).toBe(false);
  });
});
