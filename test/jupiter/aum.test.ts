import { describe, expect, it } from "vitest";
import {
  borrowAprFromCustody,
  custodyAumUsd,
  getCumulativeInterest,
  getCurrentFundingRate,
  getDebt,
  getHourlyBorrowRate,
  jlpNavUsd6,
  netDeltaTokens,
  poolAumUsd,
  theoreticallyOwned,
  totalLocked,
  utilization,
} from "../../src/lib/jupiter/aum";
import { DEBT_POWER, RATE_POWER } from "../../src/lib/jupiter/constants";
import type { Custody } from "../../src/lib/jupiter/layout";

function makeCustody(overrides: {
  mint?: string;
  decimals: number;
  isStable: boolean;
  owned?: bigint;
  locked?: bigint;
  guaranteedUsd?: bigint;
  globalShortSizes?: bigint;
  globalShortAveragePrices?: bigint;
  feesReserves?: bigint;
  debt?: bigint;
  borrowLendInterestsAccured?: bigint;
  hourlyFundingDbps?: bigint;
  borrowHourlyFundingDbps?: bigint;
  lastUpdate?: bigint;
  cumulativeInterestRate?: bigint;
  jumpRateState?: Custody["jumpRateState"];
  stakedAmount?: bigint;
}): Custody {
  return {
    pool: "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq",
    mint: overrides.mint ?? "So11111111111111111111111111111111111111112",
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
      feesReserves: overrides.feesReserves ?? 0n,
      owned: overrides.owned ?? 0n,
      locked: overrides.locked ?? 0n,
      guaranteedUsd: overrides.guaranteedUsd ?? 0n,
      globalShortSizes: overrides.globalShortSizes ?? 0n,
      globalShortAveragePrices: overrides.globalShortAveragePrices ?? 0n,
    },
    fundingRateState: {
      cumulativeInterestRate: overrides.cumulativeInterestRate ?? 0n,
      lastUpdate: overrides.lastUpdate ?? 1_700_000_000n,
      hourlyFundingDbps: overrides.hourlyFundingDbps ?? 0n,
    },
    bump: 255,
    tokenAccountBump: 255,
    increasePositionBps: 0n,
    decreasePositionBps: 0n,
    maxPositionSizeUsd: 0n,
    dovesOracle: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz",
    jumpRateState: overrides.jumpRateState ?? {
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
      lastUpdate: overrides.lastUpdate ?? 1_700_000_000n,
      hourlyFundingDbps: overrides.borrowHourlyFundingDbps ?? 0n,
    },
    debt: overrides.debt ?? 0n,
    borrowLendInterestsAccured: overrides.borrowLendInterestsAccured ?? 0n,
    borrowLimitInTokenAmount: 0n,
    minInterestFeeBps: 0n,
    minInterestFeeGracePeriodSeconds: 0n,
    stakedAmount: overrides.stakedAmount ?? 0n,
    __bytesRead: 1068,
    __bytesTotal: 1068,
  };
}

describe("custodyAumUsd and netDeltaTokens", () => {
  it("values stable custody at max(price, $1.00) and reports zero delta", () => {
    // Hand computation:
    //   owned = 1,000,000 USDC = 1_000_000_000_000 raw (decimals = 6)
    //   price = $0.999 = 999_000 (USD_DECIMALS = 6)
    //   effectivePrice = max(999_000, 1_000_000) = 1_000_000 ($1.00)
    //   aumUsd = 1_000_000_000_000 * 1_000_000 / 10^6 = 1_000_000_000_000 ($1,000,000.000000)
    const usdc = makeCustody({
      mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      decimals: 6,
      isStable: true,
      owned: 1_000_000_000_000n,
    });

    expect(custodyAumUsd(usdc, 999_000n)).toBe(1_000_000_000_000n);
    // Above $1.00 uses actual price: 1,000,000 * $1.002 = $1,002,000
    expect(custodyAumUsd(usdc, 1_002_000n)).toBe(1_002_000_000_000n);
    expect(netDeltaTokens(usdc)).toEqual({ tokens: 0n, decimals: 6 });
  });

  it("computes exact non-stable SOL custody AUM and net delta (traders profitable on shorts)", () => {
    // Hand computation:
    //   SOL decimals = 9
    //   owned = 1,000 SOL = 1_000_000_000_000n
    //   locked = 300 SOL = 300_000_000_000n
    //   guaranteedUsd = $20,000 = 20_000_000_000n
    //   globalShortSizes = $50,000 = 50_000_000_000n
    //   globalShortAveragePrices = $200 = 200_000_000n
    //   spot price = $180 = 180_000_000n
    //
    //   1. guaranteedUsd = $20,000 (20_000_000_000n)
    //   2. netAssetsToken = 1,000 - 300 = 700 SOL (700_000_000_000n)
    //      netAssetsUsd = 700_000_000_000 * 180_000_000 / 10^9 = 126_000_000_000n ($126,000)
    //   3. Short PnL: avg ($200) > spot ($180) => tradersHasProfit = true (pool loses)
    //      priceDelta = $200 - $180 = $20 (20_000_000n)
    //      tradersPnlDelta = 50_000_000_000 * 20_000_000 / 200_000_000 = 5_000_000_000n ($5,000)
    //   Total AUM = $20,000 + $126,000 - $5,000 = $141,000 = 141_000_000_000n
    //
    //   Net delta tokens:
    //     unencumberedOwned = 1,000 - 300 = 700 SOL (700_000_000_000n)
    //     shortCounterpartyTokens = $50,000 / $200 = 250 SOL = (50_000_000_000 * 10^9) / 200_000_000 = 250_000_000_000n
    //     total = 950 SOL = 950_000_000_000n (decimals = 9)
    const sol = makeCustody({
      mint: "So11111111111111111111111111111111111111112",
      decimals: 9,
      isStable: false,
      owned: 1_000_000_000_000n,
      locked: 300_000_000_000n,
      guaranteedUsd: 20_000_000_000n,
      globalShortSizes: 50_000_000_000n,
      globalShortAveragePrices: 200_000_000n,
    });

    expect(custodyAumUsd(sol, 180_000_000n)).toBe(141_000_000_000n);
    expect(netDeltaTokens(sol)).toEqual({
      tokens: 950_000_000_000n,
      decimals: 9,
    });

    // Cross-check when spot rises to $220 (traders lose $5,000, pool gains $5,000):
    //   $20,000 + 700 * $220 ($154,000) + $5,000 = $179,000 = 179_000_000_000n
    expect(custodyAumUsd(sol, 220_000_000n)).toBe(179_000_000_000n);

    // Cross-check derivative: +$1 price move ($180 -> $181) adds $950 = 950 SOL * $1
    expect(custodyAumUsd(sol, 181_000_000n) - custodyAumUsd(sol, 180_000_000n)).toBe(
      950_000_000n,
    );
  });

  it("clamps custody AUM at zero when traders' short profit exceeds guaranteedUsd + netAssetsUsd", () => {
    // Hand computation:
    //   owned = 100 SOL, locked = 100 SOL => netAssetsToken = 0
    //   guaranteedUsd = $10,000 (10_000_000_000n)
    //   globalShortSizes = $50,000 at avg $200, spot $100
    //   tradersPnlDelta = $50,000 * ($200 - $100) / $200 = $25,000 (25_000_000_000n)
    //   $10,000 - $25,000 < 0 => clamped to 0n
    const sol = makeCustody({
      decimals: 9,
      isStable: false,
      owned: 100_000_000_000n,
      locked: 100_000_000_000n,
      guaranteedUsd: 10_000_000_000n,
      globalShortSizes: 50_000_000_000n,
      globalShortAveragePrices: 200_000_000n,
    });

    expect(custodyAumUsd(sol, 100_000_000n)).toBe(0n);
  });

  it("includes borrow-lend pure debt (ceil((debt - accrued) / DEBT_POWER)) in owned, locked, and AUM", () => {
    // debt = 50 SOL * DEBT_POWER + 1, accrued = 0 => getDebt = 50_000_000_001 raw lamports (divCeil)
    const solWithDebt = makeCustody({
      decimals: 9,
      isStable: false,
      owned: 100_000_000_000n,
      locked: 20_000_000_000n,
      guaranteedUsd: 5_000_000_000n,
      debt: 50_000_000_000n * DEBT_POWER + 1n,
      borrowLendInterestsAccured: 0n,
    });

    expect(getDebt(solWithDebt)).toBe(50_000_000_001n);
    expect(theoreticallyOwned(solWithDebt)).toBe(150_000_000_001n);
    expect(totalLocked(solWithDebt)).toBe(70_000_000_001n);

    // netAssetsToken = 150_000_000_001 - 20_000_000_000 = 130_000_000_001 lamports
    // At $100 (100_000_000n): floor(130_000_000_001 * 100_000_000 / 10^9) = 13_000_000_000n ($13,000)
    // Plus guaranteedUsd ($5,000) = $18,000 = 18_000_000_000n
    expect(custodyAumUsd(solWithDebt, 100_000_000n)).toBe(18_000_000_000n);

    // If accrued interest exceeds debt, pure debt clamps to 0
    const fullyAccrued = makeCustody({
      decimals: 6,
      isStable: true,
      owned: 1_000_000n,
      debt: 100n * DEBT_POWER,
      borrowLendInterestsAccured: 200n * DEBT_POWER,
    });
    expect(getDebt(fullyAccrued)).toBe(0n);
  });
});

describe("poolAumUsd and jlpNavUsd6", () => {
  it("sums custody AUMs and computes floor JLP NAV", () => {
    const usdcMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const solMint = "So11111111111111111111111111111111111111112";

    const usdc = makeCustody({
      mint: usdcMint,
      decimals: 6,
      isStable: true,
      owned: 1_000_000_000_000n, // $1,000,000
    });
    const sol = makeCustody({
      mint: solMint,
      decimals: 9,
      isStable: false,
      owned: 1_000_000_000_000n,
      locked: 300_000_000_000n,
      guaranteedUsd: 20_000_000_000n,
      globalShortSizes: 50_000_000_000n,
      globalShortAveragePrices: 200_000_000n,
    });

    const pricesRecord = {
      [usdcMint]: 999_000n,
      [solMint]: 180_000_000n,
    };
    const pricesMap = new Map<string, bigint>(Object.entries(pricesRecord));

    // $1,000,000 + $141,000 = $1,141,000 = 1_141_000_000_000n
    const total = poolAumUsd([usdc, sol], pricesRecord);
    expect(total).toBe(1_141_000_000_000n);
    expect(poolAumUsd([usdc, sol], pricesMap)).toBe(1_141_000_000_000n);

    // Supply = 300,000 JLP (6 decimals => 300_000_000_000n)
    // NAV = floor(1_141_000_000_000 * 1_000_000 / 300_000_000_000) = 3_803_333 ($3.803333)
    expect(jlpNavUsd6(total, 300_000_000_000n, 6)).toBe(3_803_333n);

    expect(() => poolAumUsd([usdc, sol], { [usdcMint]: 1_000_000n })).toThrow(
      /Missing price/,
    );
    expect(() => jlpNavUsd6(total, 0n, 6)).toThrow(/greater than zero/);
  });
});

describe("utilization and borrowAprFromCustody", () => {
  it("computes utilization and Jump rate APR below and above target utilization", () => {
    // Jump curve: min=0 bps, target=800 bps (8%), max=10000 bps (100%), targetUtil=80% (800_000_000)
    // Case A: 40% utilization (below 80% target) => yearlyRate = 400 bps = 4.0%
    const belowTarget = makeCustody({
      decimals: 9,
      isStable: false,
      owned: 1_000_000_000_000n,
      locked: 400_000_000_000n,
      hourlyFundingDbps: 0n,
      jumpRateState: {
        minRateBps: 0n,
        maxRateBps: 10_000n,
        targetRateBps: 800n,
        targetUtilizationRate: 800_000_000n,
      },
    });

    expect(utilization(belowTarget)).toBeCloseTo(0.4, 9);
    // yearlyRate = 400 * 1e9 / 10000 = 40_000_000
    // hourlyRate = floor(40_000_000 / 8760) = 4566
    expect(getHourlyBorrowRate(belowTarget)).toBe(4566n);
    expect(borrowAprFromCustody(belowTarget, 1_700_003_600n)).toBeCloseTo(
      (4566 / Number(RATE_POWER)) * 8760 * 100,
      9,
    );

    // Case B: 90% utilization (above 80% target):
    //   rateDiff = 10000 - 800 = 9200
    //   utilDiff = 0.1e9, denom = 0.2e9 => ceil(9200 * 0.1e9 / 0.2e9) = 4600
    //   yearlyBps = 4600 + 800 = 5400 bps = 54%
    //   yearlyRate = 5400 * 1e9 / 10000 = 540_000_000
    //   hourlyRate = floor(540_000_000 / 8760) = 61643
    const aboveTarget = makeCustody({
      decimals: 9,
      isStable: false,
      owned: 1_000_000_000_000n,
      locked: 900_000_000_000n,
      hourlyFundingDbps: 0n,
      jumpRateState: {
        minRateBps: 0n,
        maxRateBps: 10_000n,
        targetRateBps: 800n,
        targetUtilizationRate: 800_000_000n,
      },
    });

    expect(utilization(aboveTarget)).toBeCloseTo(0.9, 9);
    expect(getHourlyBorrowRate(aboveTarget)).toBe(61643n);
    expect(borrowAprFromCustody(aboveTarget, 1_700_003_600n)).toBeCloseTo(
      54,
      1,
    );
  });

  it("computes Linear rate APR and funding accrual over elapsed time", () => {
    // Linear curve: hourlyFundingDbps = 10 (10 / 100_000 = 0.01% per hour at 100% util)
    // At 50% utilization: hourlyFundingRate = 10 * 1e9 / 100_000 = 100_000
    // hourlyBorrowRate = ceil(500 * 100_000 / 1000) = 50_000
    // APR = (50_000 / 1e9) * 8760 * 100 = 43.8%
    const linear = makeCustody({
      decimals: 9,
      isStable: false,
      owned: 1_000_000_000_000n,
      locked: 500_000_000_000n,
      hourlyFundingDbps: 10n,
      lastUpdate: 1_700_000_000n,
      cumulativeInterestRate: 1_000_000n,
    });

    expect(getHourlyBorrowRate(linear)).toBe(50_000n);
    expect(borrowAprFromCustody(linear, 1_700_003_600n)).toBeCloseTo(43.8, 6);

    // Over 1800 seconds (0.5 hour): accrued = ceil(50_000 * 1800 / 3600) = 25_000
    expect(getCurrentFundingRate(linear, 1_700_001_800n)).toBe(25_000n);
    expect(getCumulativeInterest(linear, 1_700_001_800n)).toBe(1_025_000n);
    expect(getCumulativeInterest(linear, 1_700_000_000n)).toBe(1_000_000n);
  });
});
