import type { PoolSnapshot } from "./snapshot";

export interface SizeHedgeOptions {
  /** Target fraction of directional crypto delta to hedge (default 1.0 = 100% delta-neutral). */
  hedgeRatio?: number;
  /** Optional allowlist of asset symbols to hedge (e.g. `["SOL", "ETH", "BTC"]`). Defaults to all non-stable assets. */
  assets?: readonly string[];
}

export interface HedgeLeg {
  symbol: string;
  /** Exact short quantity in whole tokens: `netDeltaTokens * (jlpAmount / jlpSupply) * hedgeRatio`. */
  shortTokens: number;
  /** Exact short notional in USD: `shortTokens * priceUsd`. */
  shortUsd: number;
  /**
   * Naive weight-based short notional for comparison: `weight * positionUsd * hedgeRatio`
   * (equals `weight * positionUsd` at the default `hedgeRatio = 1`).
   */
  naiveShortUsd: number;
  /** Difference between exact delta hedge and naive weight hedge (`shortUsd - naiveShortUsd`). */
  diffUsd: number;
}

export interface HedgeSizing {
  /** USD value of the JLP holding (`jlpAmount * snapshot.navUsd`). */
  positionUsd: number;
  /** Holder's pro-rata share of the JLP pool (`jlpAmount / snapshot.jlpSupply`). */
  shareOfPool: number;
  legs: HedgeLeg[];
  /** Sum of exact short notionals across all hedged legs (`Σ shortUsd`). */
  totalShortUsd: number;
  /**
   * Zero-delta USD-equivalent share of the position (`positionUsd - totalCryptoDeltaUsd`):
   * stablecoin custodies plus fixed `guaranteedUsd` claims net of short PnL offsets.
   * Satisfies `totalShortUsd + netDeltaUsdAfterHedge + residualStableUsd === positionUsd`.
   */
  residualStableUsd: number;
  /** Remaining unhedged directional crypto delta in USD (`totalCryptoDeltaUsd - totalShortUsd`). */
  netDeltaUsdAfterHedge: number;
}

/**
 * Computes exact per-asset short hedge sizes for a JLP holding using the pool's true onchain
 * spot-equivalent delta (`netDeltaTokens`) rather than naive AUM weights.
 *
 * Formulas:
 *   - `shareOfPool = jlpAmount / snapshot.jlpSupply`
 *   - `positionUsd = jlpAmount * snapshot.navUsd`
 *   - `shortTokens_i = netDeltaTokens_i * shareOfPool * hedgeRatio`
 *   - `shortUsd_i = shortTokens_i * priceUsd_i`
 *   - `naiveShortUsd_i = weight_i * positionUsd * hedgeRatio`
 *   - `diffUsd_i = shortUsd_i - naiveShortUsd_i`
 *   - `totalCryptoDeltaUsd = Σ_{non-stable} netDeltaUsd_i * shareOfPool`
 *   - `netDeltaUsdAfterHedge = totalCryptoDeltaUsd - totalShortUsd`
 *   - `residualStableUsd = positionUsd - totalCryptoDeltaUsd`
 */
export function sizeHedge(
  snapshot: PoolSnapshot,
  jlpAmount: number,
  opts?: SizeHedgeOptions,
): HedgeSizing {
  if (!Number.isFinite(jlpAmount) || jlpAmount < 0) {
    throw new RangeError(`jlpAmount must be a non-negative finite number, got ${jlpAmount}`);
  }
  const hedgeRatio = opts?.hedgeRatio ?? 1;
  if (!Number.isFinite(hedgeRatio) || hedgeRatio < 0) {
    throw new RangeError(`hedgeRatio must be a non-negative finite number, got ${hedgeRatio}`);
  }

  const shareOfPool = snapshot.jlpSupply > 0 ? jlpAmount / snapshot.jlpSupply : 0;
  const positionUsd = jlpAmount * snapshot.navUsd;
  const assetFilter = opts?.assets ? new Set(opts.assets) : null;

  let totalCryptoDeltaUsd = 0;
  const legs: HedgeLeg[] = [];

  for (const asset of snapshot.assets) {
    if (asset.isStable) {
      continue;
    }
    const assetDeltaUsd = asset.netDeltaUsd * shareOfPool;
    totalCryptoDeltaUsd += assetDeltaUsd;

    if (assetFilter !== null && !assetFilter.has(asset.symbol)) {
      continue;
    }

    const shortTokens = asset.netDeltaTokens * shareOfPool * hedgeRatio;
    const shortUsd = shortTokens * asset.priceUsd;
    const naiveShortUsd = asset.weight * positionUsd * hedgeRatio;
    const diffUsd = shortUsd - naiveShortUsd;

    legs.push({
      symbol: asset.symbol,
      shortTokens,
      shortUsd,
      naiveShortUsd,
      diffUsd,
    });
  }

  const totalShortUsd = legs.reduce((sum, leg) => sum + leg.shortUsd, 0);
  const netDeltaUsdAfterHedge = totalCryptoDeltaUsd - totalShortUsd;
  const residualStableUsd = positionUsd - totalCryptoDeltaUsd;

  return {
    positionUsd,
    shareOfPool,
    legs,
    totalShortUsd,
    residualStableUsd,
    netDeltaUsdAfterHedge,
  };
}
