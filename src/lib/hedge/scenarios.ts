import {
  custodyAumUsd,
  jlpNavUsd6,
  netDeltaTokens,
  poolAumUsd,
} from "../jupiter/aum";
import { ASSET_META, JLP_DECIMALS, USD_DECIMALS } from "../jupiter/constants";
import type { Custody, Pool } from "../jupiter/layout";
import { numberToRaw, rawToNumber } from "./format";

export const DEFAULT_SHOCKS: readonly number[] = [
  -0.3, -0.2, -0.1, -0.05, 0.05, 0.1, 0.2, 0.3,
];

export const SCENARIO_ASSUMPTIONS: readonly string[] = [
  "Trader positions and open interest (locked, guaranteedUsd, globalShortSizes, globalShortAveragePrices) held fixed at snapshot values",
  "No trader liquidations or auto-deleveraging modeled",
  "No JLP mint/burn flows or pool swaps during the shock",
];

export interface ShockScenarioOptions {
  /** `'all'` applies the shock uniformly to every non-stable custody; `'solOnly'` shocks only SOL. */
  corr: "all" | "solOnly";
  /** JLP token decimals (default 6). */
  jlpDecimals?: number;
  /**
   * Optional JLP holding size (whole JLP tokens) for scaling per-asset dollar deltas and
   * re-hedge USD needs. When omitted, dollar deltas are reported at pool scale (`scale = 1`).
   */
  jlpAmount?: number;
  /** Static hedge ratio sized at base prices (default 1.0). */
  hedgeRatio?: number;
}

export interface ShockAssetDelta {
  symbol: string;
  mint: string;
  basePriceUsd: number;
  shockedPriceUsd: number;
  /** True if custody AUM clamped at $0 under this shock (short trader profits >= guaranteedUsd + unencumbered spot). */
  clampedAtZero: boolean;
  /** New net spot-equivalent token delta at the shocked price (scaled by `jlpAmount / jlpSupply` if `jlpAmount` was given). */
  newNetDeltaTokens: number;
  /** New net delta in USD at the shocked price (`newNetDeltaTokens * shockedPriceUsd`). */
  newNetDeltaUsd: number;
  /** New delta as a share of shocked pool AUM (`newNetDeltaUsd / shockedPositionOrPoolAumUsd`). */
  newDeltaShare: number;
  /** Initial short notional at base prices (`baseShortTokens * basePriceUsd`). */
  baseShortUsd: number;
  /** Marked-to-market short notional at shocked prices (`baseShortTokens * shockedPriceUsd`). */
  markedShortUsd: number;
  /**
   * Additional short USD needed to re-match exact delta at the shocked price:
   * `newNetDeltaUsd * hedgeRatio - markedShortUsd`.
   * Zero for linear perp shorts unless `custodyAumUsd` clamps at $0.
   */
  rehedgeUsd: number;
  /**
   * Dollar change in target short notional vs initial base notional (`newNetDeltaUsd * hedgeRatio - baseShortUsd`).
   * Useful for sizing USD-denominated margin / notional drift.
   */
  notionalChangeUsd: number;
  /** Weight-based short (custodyAum_i / price_i × hedgeRatio, scaled to the position) valued at the base price. */
  naiveBaseShortUsd: number;
  /** The same weight-based short valued at the shocked price. */
  naiveMarkedShortUsd: number;
}

export interface ShockScenarioRow {
  /** Shock fraction (e.g. -0.30 for -30%, +0.20 for +20%). */
  shock: number;
  shockPct: number;
  corr: "all" | "solOnly";
  baseAumUsd: number;
  shockedAumUsd: number;
  baseNavUsd: number;
  shockedNavUsd: number;
  /** Unhedged JLP NAV percentage change: `(shockedNavUsd - baseNavUsd) / baseNavUsd * 100`. */
  navChangePct: number;
  /** Static short hedge PnL as % of base JLP value: `(Σ -shortTokens_i * ΔP_i) / baseValue * 100`. */
  staticHedgePnlPct: number;
  /** Combined hedged return in %: `navChangePct + staticHedgePnlPct`. */
  netHedgedPnlPct: number;
  /** Hedge PnL in % if the shorts were sized from pool weights (custodyAum_i / price_i) instead of net delta. */
  naiveHedgePnlPct: number;
  /** `navChangePct + naiveHedgePnlPct`: what a weight-based hedge leaves you with. */
  naiveNetPct: number;
  /** Per-non-stable-asset new net delta and re-hedge USD need after the shock. */
  assets: ShockAssetDelta[];
  /** Sum of `rehedgeUsd` across all non-stable assets. */
  totalRehedgeUsd: number;
  /** Explicit modeling assumptions for UI disclosure. */
  assumptions: readonly string[];
}

/**
 * Evaluates instantaneous price-shock scenarios using the exact onchain `custodyAumUsd` formula.
 *
 * Assumptions (explicitly held constant):
 * - Trader positions and open interest (`locked`, `guaranteedUsd`, `globalShortSizes`,
 *   `globalShortAveragePrices`) are held fixed.
 * - No trader liquidations are modeled.
 * - No new JLP mint/burn or swap flows occur during the shock.
 *
 * Because `custodyAumUsd(P)` is piecewise-linear in `P` (clamped at 0 if short trader profits
 * exceed `guaranteedUsd + unencumberedSpot`), a 100% static token-delta hedge achieves ~0% net
 * hedged PnL whenever positions stay fixed and no custody hits the $0 floor, while revealing
 * exact convexity/floor behavior and the USD notional shift across every shock.
 */
export function shockScenarios(
  pool: Pool,
  custodies: readonly Custody[],
  jlpSupplyRaw: bigint,
  basePrices: Readonly<Record<string, number>>,
  shocks: readonly number[] = DEFAULT_SHOCKS,
  opts: ShockScenarioOptions = { corr: "all" },
): ShockScenarioRow[] {
  void pool;
  const corr = opts.corr;
  const jlpDecimals = opts.jlpDecimals ?? JLP_DECIMALS;
  const hedgeRatio = opts.hedgeRatio ?? 1;

  const jlpSupply = rawToNumber(jlpSupplyRaw, jlpDecimals);
  const scale =
    opts.jlpAmount !== undefined && jlpSupply > 0
      ? opts.jlpAmount / jlpSupply
      : 1;

  const basePricesUsd6: Record<string, bigint> = {};
  for (const custody of custodies) {
    const p = basePrices[custody.mint];
    if (p === undefined || !Number.isFinite(p) || p < 0) {
      throw new Error(`Missing or invalid base price for mint ${custody.mint}`);
    }
    basePricesUsd6[custody.mint] = numberToRaw(p, USD_DECIMALS);
  }

  const baseAumRaw = poolAumUsd(custodies, basePricesUsd6);
  const baseAumUsd = rawToNumber(baseAumRaw, USD_DECIMALS);
  const baseNavRaw = jlpNavUsd6(baseAumRaw, jlpSupplyRaw, jlpDecimals);
  const baseNavUsd = rawToNumber(baseNavRaw, USD_DECIMALS);

  // Base static hedge sized in tokens (pool-level)
  const baseDeltaByMint = new Map<string, number>();
  for (const custody of custodies) {
    if (custody.isStable) continue;
    const d = netDeltaTokens(custody);
    baseDeltaByMint.set(custody.mint, rawToNumber(d.tokens, d.decimals));
  }

  return shocks.map((shock) => {
    const shockedPrices: Record<string, number> = {};
    const shockedPricesUsd6: Record<string, bigint> = {};

    for (const custody of custodies) {
      const basePrice = basePrices[custody.mint]!;
      const symbol = ASSET_META[custody.mint]?.symbol ?? custody.mint.slice(0, 6);
      const shouldShock =
        !custody.isStable && (corr === "all" || symbol === "SOL");
      const shockedPrice = shouldShock
        ? Math.max(0, basePrice * (1 + shock))
        : basePrice;
      shockedPrices[custody.mint] = shockedPrice;
      shockedPricesUsd6[custody.mint] = numberToRaw(shockedPrice, USD_DECIMALS);
    }

    const shockedAumRaw = poolAumUsd(custodies, shockedPricesUsd6);
    const shockedAumUsd = rawToNumber(shockedAumRaw, USD_DECIMALS);
    const shockedNavRaw = jlpNavUsd6(shockedAumRaw, jlpSupplyRaw, jlpDecimals);
    const shockedNavUsd = rawToNumber(shockedNavRaw, USD_DECIMALS);

    const navChangePct =
      baseNavUsd > 0 ? ((shockedNavUsd - baseNavUsd) / baseNavUsd) * 100 : 0;

    let staticHedgePnlPoolUsd = 0;
    // Hedge sized from pool weights instead of net delta (what most JLP hedgers do):
    // naiveShort_i = custodyAum_i / price_i × hedgeRatio, i.e. weight_i × AUM in tokens.
    let naiveHedgePnlPoolUsd = 0;
    let totalRehedgeUsd = 0;
    const assets: ShockAssetDelta[] = [];

    for (const custody of custodies) {
      if (custody.isStable) continue;
      const symbol = ASSET_META[custody.mint]?.symbol ?? custody.mint.slice(0, 6);
      const basePriceUsd = basePrices[custody.mint]!;
      const shockedPriceUsd = shockedPrices[custody.mint]!;
      const baseDeltaPoolTokens = baseDeltaByMint.get(custody.mint) ?? 0;
      const baseShortPoolTokens = baseDeltaPoolTokens * hedgeRatio;

      staticHedgePnlPoolUsd +=
        -baseShortPoolTokens * (shockedPriceUsd - basePriceUsd);

      const baseCustodyAumUsd = rawToNumber(
        custodyAumUsd(custody, basePricesUsd6[custody.mint]!),
        USD_DECIMALS,
      );
      const naiveShortPoolTokens =
        basePriceUsd > 0 ? (baseCustodyAumUsd / basePriceUsd) * hedgeRatio : 0;
      naiveHedgePnlPoolUsd +=
        -naiveShortPoolTokens * (shockedPriceUsd - basePriceUsd);

      const shockedCustodyRaw = custodyAumUsd(
        custody,
        shockedPricesUsd6[custody.mint]!,
      );
      const clampedAtZero = shockedCustodyRaw === 0n && baseDeltaPoolTokens > 0;
      const newDeltaPoolTokens = clampedAtZero ? 0 : baseDeltaPoolTokens;

      const newNetDeltaTokens = newDeltaPoolTokens * scale;
      const newNetDeltaUsd = newNetDeltaTokens * shockedPriceUsd;
      const scaledShockedAum = shockedAumUsd * scale;
      const newDeltaShare =
        scaledShockedAum > 0 ? newNetDeltaUsd / scaledShockedAum : 0;

      const baseShortTokens = baseShortPoolTokens * scale;
      const baseShortUsd = baseShortTokens * basePriceUsd;
      const markedShortUsd = baseShortTokens * shockedPriceUsd;
      const targetShortUsd = newNetDeltaUsd * hedgeRatio;
      const rehedgeUsd = targetShortUsd - markedShortUsd;
      const notionalChangeUsd = targetShortUsd - baseShortUsd;

      totalRehedgeUsd += rehedgeUsd;

      assets.push({
        symbol,
        mint: custody.mint,
        basePriceUsd,
        shockedPriceUsd,
        clampedAtZero,
        newNetDeltaTokens,
        newNetDeltaUsd,
        newDeltaShare,
        baseShortUsd,
        markedShortUsd,
        rehedgeUsd,
        notionalChangeUsd,
        naiveBaseShortUsd: naiveShortPoolTokens * scale * basePriceUsd,
        naiveMarkedShortUsd: naiveShortPoolTokens * scale * shockedPriceUsd,
      });
    }

    const staticHedgePnlPct =
      baseAumUsd > 0 ? (staticHedgePnlPoolUsd / baseAumUsd) * 100 : 0;
    const netHedgedPnlPct = navChangePct + staticHedgePnlPct;
    const naiveHedgePnlPct =
      baseAumUsd > 0 ? (naiveHedgePnlPoolUsd / baseAumUsd) * 100 : 0;
    const naiveNetPct = navChangePct + naiveHedgePnlPct;

    return {
      shock,
      shockPct: shock * 100,
      corr,
      baseAumUsd,
      shockedAumUsd,
      baseNavUsd,
      shockedNavUsd,
      navChangePct,
      staticHedgePnlPct,
      netHedgedPnlPct,
      naiveHedgePnlPct,
      naiveNetPct,
      assets,
      totalRehedgeUsd,
      assumptions: SCENARIO_ASSUMPTIONS,
    };
  });
}
