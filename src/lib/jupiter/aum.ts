import {
  BPS_POWER,
  DBPS_POWER,
  DEBT_POWER,
  HOURS_IN_A_YEAR,
  RATE_POWER,
  USD_DECIMALS,
} from "./constants";
import type { Custody } from "./layout";

const ONE_USD_6 = 10n ** BigInt(USD_DECIMALS);

export type PriceMap =
  | ReadonlyMap<string, bigint>
  | Readonly<Record<string, bigint>>;

export type BorrowRateMechanism = "Linear" | "Jump";

// Integer ceiling division (rounds away from zero when remainder is non-zero).
// Reference: src/utils.ts:19-25 (divCeil)
export function divCeil(a: bigint, b: bigint): bigint {
  if (b === 0n) {
    throw new RangeError("Division by zero in divCeil");
  }
  const q = a / b;
  const r = a % b;
  if (r === 0n) return q;
  const sameSign = (a >= 0n) === (b >= 0n);
  return sameSign ? q + 1n : q - 1n;
}

// Pure borrowed principal in raw token units: ceil(max(debt - borrowLendInterestsAccured, 0) / DEBT_POWER).
// Reference: src/examples/calculate-pool-aum.ts:90-95 (getDebt)
// Reference: src/examples/get-borrow-fee-and-funding-rate.ts:64-69 (getDebt)
export function getDebt(custody: Custody): bigint {
  const netDebt =
    custody.debt > custody.borrowLendInterestsAccured
      ? custody.debt - custody.borrowLendInterestsAccured
      : 0n;
  return divCeil(netDebt, DEBT_POWER);
}

// True owned token amount including principal lent out via borrow-lend (not held in custody.assets.owned).
// Reference: src/examples/calculate-pool-aum.ts:98-100 (theoreticallyOwned)
export function theoreticallyOwned(custody: Custody): bigint {
  return custody.assets.owned + getDebt(custody);
}

// True locked token amount including borrow-lend principal.
// Reference: src/examples/calculate-pool-aum.ts:103-105 & get-borrow-fee-and-funding-rate.ts:75-77 (totalLocked)
export function totalLocked(custody: Custody): bigint {
  return custody.assets.locked + getDebt(custody);
}

// Converts raw token amount to USD at 6 decimals using a 6-decimal USD price.
// Reference: src/examples/calculate-pool-aum.ts:14-34 (checkedDecimalMul) & 69-85 (getAssetAmountUsd)
function assetAmountUsd6(
  tokenAmount: bigint,
  tokenDecimals: number,
  priceUsd6: bigint,
): bigint {
  if (tokenAmount === 0n || priceUsd6 === 0n) {
    return 0n;
  }
  const scale = 10n ** BigInt(tokenDecimals);
  return (tokenAmount * priceUsd6) / scale;
}

// Computes the pool's AUM contribution for a single custody in USD scaled to 6 decimals.
// Reference: src/examples/calculate-pool-aum.ts:127-177 (getAssetUnderManagementUsdForCustody)
export function custodyAumUsd(custody: Custody, priceUsd6: bigint): bigint {
  // Include borrow-lend debt principal in owned balance.
  // Reference: calculate-pool-aum.ts:139
  const owned = theoreticallyOwned(custody);

  if (custody.isStable) {
    // Stablecoin depeg safety floor: stable assets are valued at max(price, $1.00).
    // Reference: calculate-pool-aum.ts:58-66 (getOraclePriceForStable) & 141-148
    const effectivePrice = priceUsd6 > ONE_USD_6 ? priceUsd6 : ONE_USD_6;
    return assetAmountUsd6(owned, custody.decimals, effectivePrice);
  }

  // Non-stable custody AUM consists of three terms:
  // 1. guaranteedUsd: fixed USD claim the pool holds against locked long collateral (sizeUsd - collateralUsd).
  //    Reference: calculate-pool-aum.ts:152
  let aumUsd = custody.assets.guaranteedUsd;

  // 2. Unencumbered owned tokens valued at spot: max(0, theoreticallyOwned - locked) * price.
  //    (Uses custody.assets.locked, not totalLocked, because borrowed debt tokens remain pool-owned exposure.)
  //    Reference: calculate-pool-aum.ts:154-160
  const netAssetsToken =
    owned > custody.assets.locked ? owned - custody.assets.locked : 0n;
  const netAssetsUsd = assetAmountUsd6(
    netAssetsToken,
    custody.decimals,
    priceUsd6,
  );
  aumUsd += netAssetsUsd;

  // 3. Counterparty PnL from global short open interest.
  //    tradersPnlDelta = globalShortSizes * |avgPrice - price| / avgPrice.
  //    If avgPrice > price, short traders are in profit so the pool loses (subtract, clamped at 0).
  //    If avgPrice <= price, short traders are at a loss so the pool gains (add).
  //    Reference: calculate-pool-aum.ts:107-122 (getGlobalShortPnl) & 162-174
  if (custody.assets.globalShortSizes > 0n) {
    const averagePrice = custody.assets.globalShortAveragePrices;
    if (averagePrice > 0n) {
      const priceDelta =
        averagePrice >= priceUsd6
          ? averagePrice - priceUsd6
          : priceUsd6 - averagePrice;
      const tradersPnlDelta =
        (custody.assets.globalShortSizes * priceDelta) / averagePrice;
      const tradersHasProfit = averagePrice > priceUsd6;

      if (tradersHasProfit) {
        aumUsd = aumUsd > tradersPnlDelta ? aumUsd - tradersPnlDelta : 0n;
      } else {
        aumUsd += tradersPnlDelta;
      }
    }
  }

  return aumUsd;
}

function lookupPrice(prices: PriceMap, mint: string): bigint {
  if (prices instanceof Map) {
    const price = prices.get(mint);
    if (price === undefined) {
      throw new Error(`Missing price for custody mint ${mint}`);
    }
    return price;
  }
  const record = prices as Readonly<Record<string, bigint>>;
  const price = record[mint];
  if (price === undefined) {
    throw new Error(`Missing price for custody mint ${mint}`);
  }
  return price;
}

// Sums custodyAumUsd across all custodies in the pool (USD scaled to 6 decimals).
export function poolAumUsd(
  custodies: readonly Custody[],
  prices: PriceMap,
): bigint {
  let total = 0n;
  for (const custody of custodies) {
    const priceUsd6 = lookupPrice(prices, custody.mint);
    total += custodyAumUsd(custody, priceUsd6);
  }
  return total;
}

// JLP virtual price / NAV in USD scaled to 6 decimals: floor(aumUsd6 * 10^jlpDecimals / jlpSupplyRaw).
// Reference: src/examples/get-jlp-virtual-price.ts:12-15
export function jlpNavUsd6(
  aumUsd6: bigint,
  jlpSupplyRaw: bigint,
  jlpDecimals: number,
): bigint {
  if (jlpSupplyRaw <= 0n) {
    throw new RangeError("jlpSupplyRaw must be greater than zero");
  }
  const scale = 10n ** BigInt(jlpDecimals);
  return (aumUsd6 * scale) / jlpSupplyRaw;
}

// Pool's net spot-equivalent token delta (d(AUM)/d(price)) for a custody, in raw token units.
//
// Derivation from custodyAumUsd(P) for a non-stable custody:
//   AUM(P) = guaranteedUsd
//          + max(0, theoreticallyOwned - locked) * P
//          + globalShortSizes * (P - globalShortAveragePrices) / globalShortAveragePrices
//
// Taking the partial derivative with respect to asset price P:
//   1. d(guaranteedUsd)/dP = 0.
//      Locked tokens back trader longs; the pool's USD claim on those longs is fixed in
//      guaranteedUsd (sizeUsd - collateralUsd), so locked tokens carry zero price delta.
//   2. d(max(0, theoreticallyOwned - locked) * P)/dP = max(0, theoreticallyOwned - locked).
//      Unencumbered owned tokens (including lent-out debt principal) move 1:1 with P.
//   3. d(globalShortSizes * (P - avgP) / avgP)/dP = globalShortSizes / avgP.
//      The pool is the counterparty to trader shorts, so it is effectively long
//      (globalShortSizes / globalShortAveragePrices) tokens. Since both globalShortSizes
//      and globalShortAveragePrices share USD_DECIMALS (6), their ratio is in whole tokens;
//      multiplying by 10^decimals converts to raw token units.
//
// Stable custodies are valued at max(P, $1.00) and treated as zero directional crypto delta.
export function netDeltaTokens(custody: Custody): {
  tokens: bigint;
  decimals: number;
} {
  if (custody.isStable) {
    return { tokens: 0n, decimals: custody.decimals };
  }

  const owned = theoreticallyOwned(custody);
  const unencumberedOwned =
    owned > custody.assets.locked ? owned - custody.assets.locked : 0n;

  let shortCounterpartyTokens = 0n;
  if (
    custody.assets.globalShortSizes > 0n &&
    custody.assets.globalShortAveragePrices > 0n
  ) {
    const tokenScale = 10n ** BigInt(custody.decimals);
    shortCounterpartyTokens =
      (custody.assets.globalShortSizes * tokenScale) /
      custody.assets.globalShortAveragePrices;
  }

  return {
    tokens: unencumberedOwned + shortCounterpartyTokens,
    decimals: custody.decimals,
  };
}

// Custody utilization ratio = totalLocked / theoreticallyOwned as a fraction in [0, 1+].
// Uses RATE_POWER fixed-point intermediate math to preserve precision for large u64/u128 balances.
// Reference: src/examples/get-borrow-fee-and-funding-rate.ts:84-85 & 102-105
export function utilization(custody: Custody): number {
  const owned = theoreticallyOwned(custody);
  const locked = totalLocked(custody);
  if (owned <= 0n || locked <= 0n) {
    return 0;
  }
  const scaled = (locked * RATE_POWER) / owned;
  return Number(scaled) / Number(RATE_POWER);
}

// Reference: src/examples/get-borrow-fee-and-funding-rate.ts:47-53
export function getBorrowRateMechanism(custody: Custody): BorrowRateMechanism {
  return custody.fundingRateState.hourlyFundingDbps !== 0n ? "Linear" : "Jump";
}

// Hourly borrow rate scaled by RATE_POWER (1e9).
// Reference: src/examples/get-borrow-fee-and-funding-rate.ts:79-137 (getHourlyBorrowRate)
export function getHourlyBorrowRate(
  custody: Custody,
  isBorrowCurve = false,
): bigint {
  const mechanism = getBorrowRateMechanism(custody);
  const owned = theoreticallyOwned(custody);
  const locked = totalLocked(custody);

  if (mechanism === "Linear") {
    const fundingRateState = isBorrowCurve
      ? custody.borrowsFundingRateState
      : custody.fundingRateState;
    const hourlyFundingRate =
      (fundingRateState.hourlyFundingDbps * RATE_POWER) / DBPS_POWER;

    return owned > 0n && locked > 0n
      ? divCeil(locked * hourlyFundingRate, owned)
      : 0n;
  }

  const { minRateBps, maxRateBps, targetRateBps, targetUtilizationRate } =
    custody.jumpRateState;

  const utilizationRate =
    owned > 0n && locked > 0n ? (locked * RATE_POWER) / owned : 0n;

  let yearlyRate: bigint;

  if (utilizationRate <= targetUtilizationRate) {
    const rateSpread =
      targetRateBps > minRateBps ? targetRateBps - minRateBps : 0n;
    const slopeTerm =
      targetUtilizationRate > 0n
        ? divCeil(rateSpread * utilizationRate, targetUtilizationRate)
        : 0n;
    yearlyRate = ((slopeTerm + minRateBps) * RATE_POWER) / BPS_POWER;
  } else {
    const rateDiff =
      maxRateBps > targetRateBps ? maxRateBps - targetRateBps : 0n;
    const utilDiff = utilizationRate - targetUtilizationRate;
    const denom =
      RATE_POWER > targetUtilizationRate
        ? RATE_POWER - targetUtilizationRate
        : 0n;

    if (denom === 0n) {
      throw new Error("Denominator is 0");
    }

    yearlyRate =
      ((divCeil(rateDiff * utilDiff, denom) + targetRateBps) * RATE_POWER) /
      BPS_POWER;
  }

  return yearlyRate / BigInt(HOURS_IN_A_YEAR);
}

// Accrued funding rate delta over [fundingRateState.lastUpdate, nowSec], scaled by RATE_POWER.
// Reference: src/examples/get-borrow-fee-and-funding-rate.ts:148-155 (getCurrentFundingRate)
export function getCurrentFundingRate(
  custody: Custody,
  nowSec: bigint,
): bigint {
  if (custody.assets.owned === 0n) return 0n;
  const interval = nowSec - custody.fundingRateState.lastUpdate;
  if (interval <= 0n) return 0n;
  const currentFundingRate = getHourlyBorrowRate(custody, false);
  return divCeil(currentFundingRate * interval, 3600n);
}

// Cumulative interest rate up to nowSec, scaled by RATE_POWER.
// Reference: src/examples/get-borrow-fee-and-funding-rate.ts:55-62 (getCumulativeInterest)
export function getCumulativeInterest(
  custody: Custody,
  nowSec: bigint,
): bigint {
  if (nowSec > custody.fundingRateState.lastUpdate) {
    return (
      custody.fundingRateState.cumulativeInterestRate +
      getCurrentFundingRate(custody, nowSec)
    );
  }
  return custody.fundingRateState.cumulativeInterestRate;
}

// Annualized borrow APR as a percentage (e.g. 12.5 means 12.5% APR).
// Instantaneous rate comes from utilization & the active Linear/Jump rate curve;
// nowSec is accepted for interface parity with time-dependent funding queries.
// Reference: src/examples/get-borrow-fee-and-funding-rate.ts:139-146 (getBorrowApr)
export function borrowAprFromCustody(
  custody: Custody,
  nowSec?: bigint | number,
  isBorrowCurve = false,
): number {
  void nowSec;
  const hourlyRate = getHourlyBorrowRate(custody, isBorrowCurve);
  return (Number(hourlyRate) / Number(RATE_POWER)) * HOURS_IN_A_YEAR * 100;
}
