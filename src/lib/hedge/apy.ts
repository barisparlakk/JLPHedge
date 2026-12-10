import type { HedgeAssetSymbol } from "../jupiter/constants";
import type { VenueMatrix, VenueQuote } from "./funding";
import { sizeHedge } from "./hedge";
import type { PoolSnapshot } from "./snapshot";

export interface HedgeApyLegInput {
  symbol: string;
  /** Short hedge notional in USD. */
  shortUsd: number;
  /** Annualized perpetual funding rate in percentage points (positive = shorts receive). */
  fundingAprPct: number;
  /** Exchange taker fee in basis points per one-way trade (e.g. 5 = 0.05%). */
  takerFeeBps: number;
  /** Expected slippage in basis points per one-way trade (e.g. 2 = 0.02%). */
  slippageBps: number;
}

export interface NetHedgedApyInput {
  /**
   * Annual JLP yield in percentage points.
   * Caller explicitly chooses whether to pass Jupiter's published weekly fee APR
   * or a trailing realized fee yield from `feeYieldSummary`.
   */
  jlpApyPct: number;
  /** JLP spot position value in USD. */
  positionUsd: number;
  /** Per-asset short hedge legs. */
  legs: readonly HedgeApyLegInput[];
  /** Perpetual futures margin leverage (> 0). Margin = totalShortUsd / leverage. */
  leverage: number;
  /**
   * Annualized one-way rebalance notional turnover as a multiple of short notional
   * (e.g. 2 means rebalancing trades 2× the short notional per year, in addition to open + close).
   */
  rebalanceTurnoverPerYear: number;
}

export interface HedgeApyLegBreakdown {
  symbol: string;
  shortUsd: number;
  fundingAprPct: number;
  /** Annual funding cashflow in USD (`shortUsd * fundingAprPct / 100`, signed; positive = received). */
  fundingUsd: number;
  /** Annual trading cost in USD (`(2 + rebalanceTurnoverPerYear) * shortUsd * (takerFeeBps + slippageBps) / 10_000`). */
  tradingCostUsd: number;
  /** Margin collateral required for this leg (`shortUsd / leverage`). */
  marginUsd: number;
  /** Net annual leg carry after trading costs (`fundingUsd - tradingCostUsd`). */
  netLegUsd: number;
}

export interface NetHedgedApyResult {
  /** Annual JLP yield in USD: `positionUsd * (jlpApyPct / 100)`. */
  jlpYieldUsd: number;
  /** Total annual funding carry in USD: `Σ shortUsd_i * (fundingAprPct_i / 100)` (signed; positive = shorts receive). */
  fundingUsd: number;
  /** Total annual execution cost in USD: `Σ (2 + rebalanceTurnoverPerYear) * shortUsd_i * (takerFeeBps_i + slippageBps_i) / 10_000`. */
  tradingCostUsd: number;
  /** Total perpetual margin collateral in USD: `totalShortUsd / leverage`. */
  marginUsd: number;
  /** Total deployed capital in USD: `positionUsd + marginUsd`. */
  capitalUsd: number;
  /** Net annual dollar return: `jlpYieldUsd + fundingUsd - tradingCostUsd`. */
  netUsd: number;
  /** Net APY on total deployed capital (%): `(netUsd / capitalUsd) * 100`. */
  netApyOnCapitalPct: number;
  /** Net APY on JLP position notional only (%): `(netUsd / positionUsd) * 100`. */
  netApyOnPositionPct: number;
  /** Per-leg cashflow and cost breakdown. */
  breakdown: HedgeApyLegBreakdown[];
}

/**
 * Computes net annual dollar carry and APY for a delta-hedged JLP position.
 *
 * Formulas (all simple annual rates, USD):
 * - `jlpYieldUsd      = positionUsd * (jlpApyPct / 100)`
 * - `fundingUsd_i     = shortUsd_i * (fundingAprPct_i / 100)` (positive = shorts receive)
 * - `fundingUsd       = Σ fundingUsd_i`
 * - `tradingCostUsd_i = (2 + rebalanceTurnoverPerYear) * shortUsd_i * (takerFeeBps_i + slippageBps_i) / 10_000`
 *                       (open 1× + close 1× + annual rebalance turnover)
 * - `tradingCostUsd   = Σ tradingCostUsd_i`
 * - `marginUsd        = (Σ shortUsd_i) / leverage`
 * - `capitalUsd       = positionUsd + marginUsd`
 * - `netUsd           = jlpYieldUsd + fundingUsd - tradingCostUsd`
 * - `netApyOnCapitalPct  = (netUsd / capitalUsd) * 100`
 * - `netApyOnPositionPct = (netUsd / positionUsd) * 100`
 */
export function netHedgedApy(input: NetHedgedApyInput): NetHedgedApyResult {
  if (!Number.isFinite(input.positionUsd) || input.positionUsd < 0) {
    throw new RangeError(
      `positionUsd must be a non-negative finite number, got ${input.positionUsd}`,
    );
  }
  if (!Number.isFinite(input.jlpApyPct)) {
    throw new RangeError(
      `jlpApyPct must be finite, got ${input.jlpApyPct}`,
    );
  }
  if (!Number.isFinite(input.leverage) || input.leverage <= 0) {
    throw new RangeError(
      `leverage must be a positive finite number, got ${input.leverage}`,
    );
  }
  if (
    !Number.isFinite(input.rebalanceTurnoverPerYear) ||
    input.rebalanceTurnoverPerYear < 0
  ) {
    throw new RangeError(
      `rebalanceTurnoverPerYear must be a non-negative finite number, got ${input.rebalanceTurnoverPerYear}`,
    );
  }

  const jlpYieldUsd = input.positionUsd * (input.jlpApyPct / 100);

  let fundingUsd = 0;
  let tradingCostUsd = 0;
  let totalShortUsd = 0;

  const breakdown: HedgeApyLegBreakdown[] = input.legs.map((leg) => {
    const legFundingUsd = leg.shortUsd * (leg.fundingAprPct / 100);
    const totalCostBps = leg.takerFeeBps + leg.slippageBps;
    const legTradingCostUsd =
      (2 + input.rebalanceTurnoverPerYear) *
      leg.shortUsd *
      (totalCostBps / 10_000);
    const legMarginUsd = leg.shortUsd / input.leverage;

    fundingUsd += legFundingUsd;
    tradingCostUsd += legTradingCostUsd;
    totalShortUsd += leg.shortUsd;

    return {
      symbol: leg.symbol,
      shortUsd: leg.shortUsd,
      fundingAprPct: leg.fundingAprPct,
      fundingUsd: legFundingUsd,
      tradingCostUsd: legTradingCostUsd,
      marginUsd: legMarginUsd,
      netLegUsd: legFundingUsd - legTradingCostUsd,
    };
  });

  const marginUsd = totalShortUsd / input.leverage;
  const capitalUsd = input.positionUsd + marginUsd;
  const netUsd = jlpYieldUsd + fundingUsd - tradingCostUsd;
  const netApyOnCapitalPct = capitalUsd > 0 ? (netUsd / capitalUsd) * 100 : 0;
  const netApyOnPositionPct =
    input.positionUsd > 0 ? (netUsd / input.positionUsd) * 100 : 0;

  return {
    jlpYieldUsd,
    fundingUsd,
    tradingCostUsd,
    marginUsd,
    capitalUsd,
    netUsd,
    netApyOnCapitalPct,
    netApyOnPositionPct,
    breakdown,
  };
}

const HEDGE_ASSETS: readonly HedgeAssetSymbol[] = ["SOL", "ETH", "BTC"];

function pickBestQuote(quotes: readonly VenueQuote[]): VenueQuote | null {
  let best: VenueQuote | null = null;
  for (const quote of quotes) {
    if (quote.intervalAssumed) continue;
    if (
      best === null ||
      quote.fundingAprPct > best.fundingAprPct ||
      (quote.fundingAprPct === best.fundingAprPct &&
        quote.openInterestUsd > best.openInterestUsd)
    ) {
      best = quote;
    }
  }
  return best;
}

/**
 * Selects the highest-funding-APR perpetual venue for each of SOL, ETH, and BTC.
 * Explicitly EXCLUDES venues whose funding interval is `assumed` (`intervalAssumed === true`).
 * Ties in `fundingAprPct` are broken in favor of higher `openInterestUsd`.
 */
export function bestVenuePerAsset(
  matrix: VenueMatrix,
): Record<HedgeAssetSymbol, VenueQuote | null> {
  return {
    SOL: pickBestQuote(matrix.SOL),
    ETH: pickBestQuote(matrix.ETH),
    BTC: pickBestQuote(matrix.BTC),
  };
}

export interface VenueComparisonParams {
  /** JLP annual yield in % (defaults to `snapshot.feeAprPct`). */
  jlpApyPct?: number;
  /** Target hedge ratio (default 1.0). */
  hedgeRatio?: number;
  /** Perp margin leverage (default 3). */
  leverage?: number;
  /** Annual rebalance turnover multiple (default 2). */
  rebalanceTurnoverPerYear?: number;
  /** One-way taker fee in bps (default 5). */
  takerFeeBps?: number;
  /** One-way slippage in bps (default 2). */
  slippageBps?: number;
  /** Hedgeable asset symbols to include (default `["SOL", "ETH", "BTC"]`). */
  assets?: readonly HedgeAssetSymbol[];
}

export interface VenueComparisonRow {
  /** Display label: exchange market name for single-venue hedges, or `"Best per asset (multi-venue)"`. */
  label: string;
  isMultiVenue: boolean;
  /** Selected quote per hedged asset. */
  quotes: Partial<Record<HedgeAssetSymbol, VenueQuote>>;
  /** Minimum open interest across the selected legs (bottleneck liquidity). */
  minOpenInterestUsd: number;
  /** Sum of open interest across the selected legs. */
  totalOpenInterestUsd: number;
  apy: NetHedgedApyResult;
}

/**
 * Builds a ranked table of net hedged APY across single-venue hedge options (every non-assumed
 * venue that lists all requested assets) plus the optimal multi-venue combination (`bestVenuePerAsset`).
 *
 * Sorted by `apy.netApyOnCapitalPct` descending (highest net return / cheapest hedge first),
 * breaking ties by `totalOpenInterestUsd` descending.
 */
export function venueComparison(
  snapshot: PoolSnapshot,
  jlpAmount: number,
  matrix: VenueMatrix,
  params?: VenueComparisonParams,
): VenueComparisonRow[] {
  const assets = params?.assets ?? HEDGE_ASSETS;
  const jlpApyPct = params?.jlpApyPct ?? snapshot.feeAprPct;
  const hedgeRatio = params?.hedgeRatio ?? 1;
  const leverage = params?.leverage ?? 3;
  const rebalanceTurnoverPerYear = params?.rebalanceTurnoverPerYear ?? 2;
  const takerFeeBps = params?.takerFeeBps ?? 5;
  const slippageBps = params?.slippageBps ?? 2;

  const sizing = sizeHedge(snapshot, jlpAmount, { hedgeRatio, assets });
  const legBySymbol = new Map(sizing.legs.map((leg) => [leg.symbol, leg]));
  const activeAssets = assets.filter((sym) => legBySymbol.has(sym));

  if (activeAssets.length === 0) {
    return [];
  }

  // Group non-assumed quotes by market -> asset -> best quote on that market
  const perMarket = new Map<string, Partial<Record<HedgeAssetSymbol, VenueQuote>>>();
  for (const sym of activeAssets) {
    for (const quote of matrix[sym]) {
      if (quote.intervalAssumed) continue;
      let marketMap = perMarket.get(quote.market);
      if (!marketMap) {
        marketMap = {};
        perMarket.set(quote.market, marketMap);
      }
      const existing = marketMap[sym];
      if (
        !existing ||
        quote.fundingAprPct > existing.fundingAprPct ||
        (quote.fundingAprPct === existing.fundingAprPct &&
          quote.openInterestUsd > existing.openInterestUsd)
      ) {
        marketMap[sym] = quote;
      }
    }
  }

  const rows: VenueComparisonRow[] = [];

  const evaluateCombination = (
    label: string,
    isMultiVenue: boolean,
    quotes: Partial<Record<HedgeAssetSymbol, VenueQuote>>,
  ): void => {
    const legInputs: HedgeApyLegInput[] = [];
    let minOi = Infinity;
    let totalOi = 0;

    for (const sym of activeAssets) {
      const quote = quotes[sym];
      const leg = legBySymbol.get(sym);
      if (!quote || !leg) return;
      minOi = Math.min(minOi, quote.openInterestUsd);
      totalOi += quote.openInterestUsd;
      legInputs.push({
        symbol: sym,
        shortUsd: leg.shortUsd,
        fundingAprPct: quote.fundingAprPct,
        takerFeeBps,
        slippageBps,
      });
    }

    const apy = netHedgedApy({
      jlpApyPct,
      positionUsd: sizing.positionUsd,
      legs: legInputs,
      leverage,
      rebalanceTurnoverPerYear,
    });

    rows.push({
      label,
      isMultiVenue,
      quotes,
      minOpenInterestUsd: Number.isFinite(minOi) ? minOi : 0,
      totalOpenInterestUsd: totalOi,
      apy,
    });
  };

  for (const [market, quotes] of perMarket.entries()) {
    if (activeAssets.every((sym) => quotes[sym] !== undefined)) {
      evaluateCombination(market, false, quotes);
    }
  }

  // Best-per-asset multi-venue combination
  const bestMap = bestVenuePerAsset(matrix);
  const multiQuotes: Partial<Record<HedgeAssetSymbol, VenueQuote>> = {};
  let hasAllMulti = true;
  const distinctMarkets = new Set<string>();
  for (const sym of activeAssets) {
    const q = bestMap[sym];
    if (!q) {
      hasAllMulti = false;
      break;
    }
    multiQuotes[sym] = q;
    distinctMarkets.add(q.market);
  }
  if (hasAllMulti && distinctMarkets.size > 1) {
    evaluateCombination("Best per asset (multi-venue)", true, multiQuotes);
  }

  rows.sort((a, b) => {
    if (b.apy.netApyOnCapitalPct !== a.apy.netApyOnCapitalPct) {
      return b.apy.netApyOnCapitalPct - a.apy.netApyOnCapitalPct;
    }
    return b.totalOpenInterestUsd - a.totalOpenInterestUsd;
  });

  return rows;
}
