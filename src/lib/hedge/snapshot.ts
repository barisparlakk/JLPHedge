import {
  borrowAprFromCustody,
  custodyAumUsd,
  getDebt,
  jlpNavUsd6,
  netDeltaTokens,
  poolAumUsd,
  theoreticallyOwned,
  totalLocked,
  utilization,
} from "../jupiter/aum";
import { ASSET_META, USD_DECIMALS } from "../jupiter/constants";
import type { Custody, Pool } from "../jupiter/layout";
import { numberToRaw, rawToNumber } from "./format";

export interface AssetExposure {
  mint: string;
  symbol: string;
  isStable: boolean;
  decimals: number;
  priceUsd: number;
  /** Total pool-owned tokens (`theoreticallyOwned = assets.owned + debtTokens`). */
  ownedTokens: number;
  /** Total locked tokens (`totalLocked = assets.locked + debtTokens`, consistent with `utilization`). */
  lockedTokens: number;
  /** Pure borrow-lend debt principal lent out (`getDebt(custody)`). */
  debtTokens: number;
  /** Natively staked tokens held outside the SPL vault (`custody.stakedAmount`). */
  stakedTokens: number;
  guaranteedUsd: number;
  shortSizeUsd: number;
  shortAvgPrice: number;
  custodyAumUsd: number;
  /** Share of recomputed pool AUM (`custodyAumUsd / recomputedAumUsd`). Sums to 1 across custodies. */
  weight: number;
  /** Pool's exact spot-equivalent token delta `d(custodyAum)/d(price)` in whole tokens. */
  netDeltaTokens: number;
  /** Dollar delta (`netDeltaTokens * priceUsd`). */
  netDeltaUsd: number;
  /** Dollar delta as a fraction of recomputed pool AUM (`netDeltaUsd / recomputedAumUsd`). */
  deltaShare: number;
  /** Custody utilization ratio in [0, 1+]: `totalLocked / theoreticallyOwned`. */
  utilization: number;
  /** Annualized borrow APR in percentage points (e.g. 12.5 means 12.5% APR). */
  borrowApr: number;
}

export interface PoolSnapshot {
  slot: number;
  /** Decoded onchain `pool.aumUsd` (USD). */
  poolAumUsd: number;
  /** Pool AUM recomputed from individual custodies via exact onchain `custodyAumUsd` formula (USD). */
  recomputedAumUsd: number;
  /** Total circulating JLP supply in whole JLP tokens. */
  jlpSupply: number;
  /** JLP virtual price / NAV in USD (`recomputedAumUsd / jlpSupply`, computed via bigint `jlpNavUsd6`). */
  navUsd: number;
  assets: AssetExposure[];
  /** Published Jupiter fee APR in percentage points (`pool.poolApr.feeAprBps / 100`). */
  feeAprPct: number;
  /** Realized fee USD recorded in `pool.poolApr.realizedFeeUsd`. */
  realizedFeeUsd: number;
}

/**
 * Builds a floating-point `PoolSnapshot` from decoded onchain `Pool` and `Custody` accounts
 * by invoking the exact bigint AUM, NAV, net-delta, utilization and borrow-APR math in
 * `src/lib/jupiter/aum.ts` at the boundary.
 *
 * Prices in `pricesByMint` (USD per whole token) are converted to 6-decimal USD integers
 * with `Math.round(price * 1e6)`.
 */
export function buildPoolSnapshot(
  pool: Pool,
  custodies: readonly Custody[],
  jlpSupplyRaw: bigint,
  jlpDecimals: number,
  pricesByMint: Readonly<Record<string, number>>,
  slot: number,
  nowSec: number,
): PoolSnapshot {
  const pricesUsd6: Record<string, bigint> = {};
  for (const custody of custodies) {
    const price = pricesByMint[custody.mint];
    if (price === undefined || !Number.isFinite(price) || price < 0) {
      throw new Error(`Missing or invalid USD price for custody mint ${custody.mint}`);
    }
    pricesUsd6[custody.mint] = numberToRaw(price, USD_DECIMALS);
  }

  const recomputedAumRaw = poolAumUsd(custodies, pricesUsd6);
  const recomputedAum = rawToNumber(recomputedAumRaw, USD_DECIMALS);
  const decodedPoolAum = rawToNumber(pool.aumUsd, USD_DECIMALS);
  const jlpSupply = rawToNumber(jlpSupplyRaw, jlpDecimals);
  const navRaw = jlpNavUsd6(recomputedAumRaw, jlpSupplyRaw, jlpDecimals);
  const navUsd = rawToNumber(navRaw, USD_DECIMALS);
  const nowSecBigInt = BigInt(Math.trunc(nowSec));

  const assets: AssetExposure[] = custodies.map((custody) => {
    const priceUsd = pricesByMint[custody.mint]!;
    const priceUsd6 = pricesUsd6[custody.mint]!;
    const custodyAumRaw = custodyAumUsd(custody, priceUsd6);
    const custodyAum = rawToNumber(custodyAumRaw, USD_DECIMALS);

    const delta = netDeltaTokens(custody);
    const deltaTokens = rawToNumber(delta.tokens, delta.decimals);
    const deltaUsd = deltaTokens * priceUsd;

    const meta = ASSET_META[custody.mint];
    const symbol = meta?.symbol ?? custody.mint.slice(0, 6);

    return {
      mint: custody.mint,
      symbol,
      isStable: custody.isStable,
      decimals: custody.decimals,
      priceUsd,
      ownedTokens: rawToNumber(theoreticallyOwned(custody), custody.decimals),
      lockedTokens: rawToNumber(totalLocked(custody), custody.decimals),
      debtTokens: rawToNumber(getDebt(custody), custody.decimals),
      stakedTokens: rawToNumber(custody.stakedAmount, custody.decimals),
      guaranteedUsd: rawToNumber(custody.assets.guaranteedUsd, USD_DECIMALS),
      shortSizeUsd: rawToNumber(custody.assets.globalShortSizes, USD_DECIMALS),
      shortAvgPrice: rawToNumber(
        custody.assets.globalShortAveragePrices,
        USD_DECIMALS,
      ),
      custodyAumUsd: custodyAum,
      weight: recomputedAum > 0 ? custodyAum / recomputedAum : 0,
      netDeltaTokens: deltaTokens,
      netDeltaUsd: deltaUsd,
      deltaShare: recomputedAum > 0 ? deltaUsd / recomputedAum : 0,
      utilization: utilization(custody),
      borrowApr: borrowAprFromCustody(custody, nowSecBigInt),
    };
  });

  return {
    slot,
    poolAumUsd: decodedPoolAum,
    recomputedAumUsd: recomputedAum,
    jlpSupply,
    navUsd,
    assets,
    feeAprPct: Number(pool.poolApr.feeAprBps) / 100,
    realizedFeeUsd: rawToNumber(pool.poolApr.realizedFeeUsd, USD_DECIMALS),
  };
}
