import type { HedgeAssetSymbol } from "../jupiter/constants";
import type { PoolSnapshot } from "./snapshot";

/** Honest label for the unexplained residual in daily return decomposition. */
export const RESIDUAL_LABEL =
  "trader PnL + rebalancing + borrow fees; residual, not measured";

export type TimestampValuePair = readonly [number, number];

export interface AlignDailyInput {
  /** CoinGecko JLP daily prices `[msTimestamp, priceUsd]`. */
  jlpPrices: readonly TimestampValuePair[];
  /** CoinGecko JLP daily market caps `[msTimestamp, marketCapUsd]`. */
  jlpMarketCaps: readonly TimestampValuePair[];
  /** CoinGecko SOL daily prices `[msTimestamp, priceUsd]`. */
  solPrices: readonly TimestampValuePair[];
  /** CoinGecko ETH daily prices `[msTimestamp, priceUsd]`. */
  ethPrices: readonly TimestampValuePair[];
  /** CoinGecko BTC daily prices `[msTimestamp, priceUsd]`. */
  btcPrices: readonly TimestampValuePair[];
  /** DeFiLlama Jupiter Perps daily supply-side (LP) revenue `[unixSec, revenueUsd]`. Used directly without any hardcoded share. */
  lpRevenueDaily: readonly TimestampValuePair[];
}

export interface AlignedDailyPoint {
  /** UTC calendar date key `YYYY-MM-DD`. */
  date: string;
  jlpPrice: number;
  jlpMarketCap: number;
  solPrice: number;
  ethPrice: number;
  btcPrice: number;
  lpRevenueUsd: number;
}

export interface AlignDailyResult {
  days: AlignedDailyPoint[];
  /** Number of candidate UTC days dropped due to any missing or invalid (non-positive price/mcap) value. */
  droppedCount: number;
  /** Total unique UTC days seen across all input series before dropping incomplete days. */
  totalCandidateDays: number;
}

export function toUtcDayKey(timestamp: number, unit: "ms" | "sec"): string {
  const ms = unit === "ms" ? timestamp : timestamp * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

function indexByUtcDay(
  series: readonly TimestampValuePair[],
  unit: "ms" | "sec",
  requirePositive: boolean,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const [ts, val] of series) {
    if (!Number.isFinite(ts) || !Number.isFinite(val)) continue;
    if (requirePositive ? val <= 0 : val < 0) continue;
    map.set(toUtcDayKey(ts, unit), val);
  }
  return map;
}

/**
 * Aligns CoinGecko daily price/market-cap series (millisecond timestamps) and DeFiLlama
 * daily LP supply-side revenue (second timestamps) on UTC `YYYY-MM-DD` day keys.
 *
 * Any UTC day missing one or more inputs — or carrying a zero/non-positive price or
 * market cap (e.g. early JLP market cap = 0 before CoinGecko began tracking it) — is
 * dropped and tallied in `droppedCount`.
 */
export function alignDaily(input: AlignDailyInput): AlignDailyResult {
  const jlpPriceMap = indexByUtcDay(input.jlpPrices, "ms", true);
  const jlpMcapMap = indexByUtcDay(input.jlpMarketCaps, "ms", true);
  const solMap = indexByUtcDay(input.solPrices, "ms", true);
  const ethMap = indexByUtcDay(input.ethPrices, "ms", true);
  const btcMap = indexByUtcDay(input.btcPrices, "ms", true);
  const revMap = indexByUtcDay(input.lpRevenueDaily, "sec", false);

  const allDates = new Set<string>();
  for (const [ts] of input.jlpPrices) {
    if (Number.isFinite(ts)) allDates.add(toUtcDayKey(ts, "ms"));
  }
  for (const [ts] of input.jlpMarketCaps) {
    if (Number.isFinite(ts)) allDates.add(toUtcDayKey(ts, "ms"));
  }
  for (const [ts] of input.solPrices) {
    if (Number.isFinite(ts)) allDates.add(toUtcDayKey(ts, "ms"));
  }
  for (const [ts] of input.ethPrices) {
    if (Number.isFinite(ts)) allDates.add(toUtcDayKey(ts, "ms"));
  }
  for (const [ts] of input.btcPrices) {
    if (Number.isFinite(ts)) allDates.add(toUtcDayKey(ts, "ms"));
  }
  for (const [ts] of input.lpRevenueDaily) {
    if (Number.isFinite(ts)) allDates.add(toUtcDayKey(ts, "sec"));
  }

  const sortedDates = Array.from(allDates).sort();
  const days: AlignedDailyPoint[] = [];
  let droppedCount = 0;

  for (const date of sortedDates) {
    const jlpPrice = jlpPriceMap.get(date);
    const jlpMarketCap = jlpMcapMap.get(date);
    const solPrice = solMap.get(date);
    const ethPrice = ethMap.get(date);
    const btcPrice = btcMap.get(date);
    const lpRevenueUsd = revMap.get(date);

    if (
      jlpPrice === undefined ||
      jlpMarketCap === undefined ||
      solPrice === undefined ||
      ethPrice === undefined ||
      btcPrice === undefined ||
      lpRevenueUsd === undefined
    ) {
      droppedCount += 1;
      continue;
    }

    days.push({
      date,
      jlpPrice,
      jlpMarketCap,
      solPrice,
      ethPrice,
      btcPrice,
      lpRevenueUsd,
    });
  }

  return {
    days,
    droppedCount,
    totalCandidateDays: sortedDates.length,
  };
}

export interface OlsObservation {
  y: number;
  rSol: number;
  rEth: number;
  rBtc: number;
}

export interface BetaEstimate {
  beta: number;
  se: number;
  tStat: number;
}

export interface OlsResult {
  n: number;
  alpha: number;
  alphaSe: number;
  alphaTStat: number;
  betas: Record<HedgeAssetSymbol, BetaEstimate>;
  /** Sum of the three crypto betas: `β_SOL + β_ETH + β_BTC`. */
  betaSum: number;
  /** Exact standard error of `betaSum` accounting for off-diagonal covariances: `sqrt(c^T Cov c)`. */
  betaSumSe: number;
  rSquared: number;
  residualStd: number;
}

/**
 * Solves `A x = b` and computes `A^{-1}` simultaneously via Gauss-Jordan elimination
 * with partial pivoting for a small square matrix `A` (4×4 in our OLS normal equations).
 */
export function solveAndInvert(
  matrix: readonly (readonly number[])[],
  rhs: readonly number[],
): { solution: number[]; inverse: number[][] } {
  const n = matrix.length;
  if (rhs.length !== n) {
    throw new RangeError("Matrix and RHS dimension mismatch");
  }

  // Augmented matrix [A | b | I_n] of shape n × (2n + 1)
  const aug: number[][] = Array.from({ length: n }, (_, i) => {
    const row = new Array<number>(2 * n + 1).fill(0);
    const src = matrix[i]!;
    for (let j = 0; j < n; j++) {
      row[j] = src[j]!;
    }
    row[n] = rhs[i]!;
    row[n + 1 + i] = 1;
    return row;
  });

  for (let col = 0; col < n; col++) {
    // Partial pivoting: find row with maximum absolute value in `col`
    let pivotRow = col;
    let pivotAbs = Math.abs(aug[col]![col]!);
    for (let r = col + 1; r < n; r++) {
      const candidate = Math.abs(aug[r]![col]!);
      if (candidate > pivotAbs) {
        pivotAbs = candidate;
        pivotRow = r;
      }
    }

    if (pivotAbs < 1e-18) {
      throw new Error(
        `Singular or near-singular normal equations matrix at column ${col}`,
      );
    }

    if (pivotRow !== col) {
      const tmp = aug[col]!;
      aug[col] = aug[pivotRow]!;
      aug[pivotRow] = tmp;
    }

    // Normalize pivot row
    const pivotRowRef = aug[col]!;
    const pivotVal = pivotRowRef[col]!;
    for (let j = col; j < 2 * n + 1; j++) {
      pivotRowRef[j] = pivotRowRef[j]! / pivotVal;
    }

    // Eliminate column in all other rows
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const targetRow = aug[r]!;
      const factor = targetRow[col]!;
      if (factor === 0) continue;
      for (let j = col; j < 2 * n + 1; j++) {
        targetRow[j] = targetRow[j]! - factor * pivotRowRef[j]!;
      }
    }
  }

  const solution = aug.map((row) => row[n]!);
  const inverse = aug.map((row) => row.slice(n + 1));
  return { solution, inverse };
}

/**
 * Fits 4-parameter OLS with intercept:
 *   `y = alpha + beta_SOL * rSol + beta_ETH * rEth + beta_BTC * rBtc + eps`
 * via the 4×4 normal equations `(X^T X) theta = X^T y`.
 */
export function fitOls(observations: readonly OlsObservation[]): OlsResult {
  const n = observations.length;
  if (n <= 4) {
    throw new RangeError(
      `OLS requires at least 5 observations for 4 parameters, got ${n}`,
    );
  }

  // Build 4×4 X^T X and 4×1 X^T y
  const xtx: number[][] = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  const xty: number[] = [0, 0, 0, 0];

  let ySum = 0;
  for (const obs of observations) {
    const x = [1, obs.rSol, obs.rEth, obs.rBtc] as const;
    ySum += obs.y;
    for (let i = 0; i < 4; i++) {
      xty[i] = xty[i]! + x[i]! * obs.y;
      const row = xtx[i]!;
      for (let j = 0; j < 4; j++) {
        row[j] = row[j]! + x[i]! * x[j]!;
      }
    }
  }

  const { solution, inverse } = solveAndInvert(xtx, xty);
  const [alpha, betaSol, betaEth, betaBtc] = solution as [
    number,
    number,
    number,
    number,
  ];

  const yMean = ySum / n;
  let ssr = 0;
  let sst = 0;
  for (const obs of observations) {
    const fitted =
      alpha + betaSol * obs.rSol + betaEth * obs.rEth + betaBtc * obs.rBtc;
    const resid = obs.y - fitted;
    ssr += resid * resid;
    const diff = obs.y - yMean;
    sst += diff * diff;
  }

  const df = n - 4;
  const sigma2 = ssr / df;
  const rSquared = sst > 0 ? 1 - ssr / sst : 0;

  const se = (idx: number): number =>
    Math.sqrt(Math.max(0, sigma2 * inverse[idx]![idx]!));
  const tStat = (val: number, stdErr: number): number => {
    if (stdErr > 0) return val / stdErr;
    if (val === 0) return 0;
    return val > 0 ? Infinity : -Infinity;
  };

  const alphaSe = se(0);
  const solSe = se(1);
  const ethSe = se(2);
  const btcSe = se(3);

  // Var(β_SOL + β_ETH + β_BTC) = c^T (sigma2 * (X^T X)^{-1}) c, where c = [0, 1, 1, 1]
  let sumVar = 0;
  for (let i = 1; i <= 3; i++) {
    for (let j = 1; j <= 3; j++) {
      sumVar += sigma2 * inverse[i]![j]!;
    }
  }
  const betaSum = betaSol + betaEth + betaBtc;
  const betaSumSe = Math.sqrt(Math.max(0, sumVar));

  return {
    n,
    alpha,
    alphaSe,
    alphaTStat: tStat(alpha, alphaSe),
    betas: {
      SOL: { beta: betaSol, se: solSe, tStat: tStat(betaSol, solSe) },
      ETH: { beta: betaEth, se: ethSe, tStat: tStat(betaEth, ethSe) },
      BTC: { beta: betaBtc, se: btcSe, tStat: tStat(betaBtc, btcSe) },
    },
    betaSum,
    betaSumSe,
    rSquared,
    residualStd: Math.sqrt(Math.max(0, sigma2)),
  };
}

export interface DailyReturnRow {
  date: string;
  rJlp: number;
  rSol: number;
  rEth: number;
  rBtc: number;
  /** `lpRevenue_t / jlpMarketCap_{t-1}` */
  feeYield: number;
  /** `rJlp - feeYield` */
  excessReturn: number;
}

export interface DecomposedDay extends DailyReturnRow {
  /** Out-of-sample (t-1) OLS estimate used to compute `basket` with zero look-ahead. */
  prevOls: OlsResult;
  /** Current-day (through t) rolling OLS estimate, available for day t+1. */
  ols: OlsResult;
  /** `Σ β_{t-1, i} * r_{i, t}` (no look-ahead). */
  basket: number;
  /** `feeYield_t = lpRevenue_t / jlpMarketCap_{t-1}`. */
  fees: number;
  /** `rJlp_t - basket_t - fees_t` ("trader PnL + rebalancing + borrow fees; residual, not measured"). */
  residual: number;
}

export type DecompositionWindowKey = 30 | 90 | 180 | 365 | "all";

export interface WindowSummary {
  window: DecompositionWindowKey;
  daysCount: number;
  startDate: string | null;
  endDate: string | null;
  /** Sum of daily simple basket returns (additive identity: `sumBasket + sumFees + sumResidual === sumTotal`). */
  sumBasket: number;
  /** Sum of daily simple fee yields. */
  sumFees: number;
  /** Sum of daily simple residuals. */
  sumResidual: number;
  /** Sum of daily simple JLP returns. */
  sumTotal: number;
  /** Exact compounded JLP return over the window: `Π(1 + rJlp_t) - 1`. */
  compoundedTotal: number;
  /** Compounded basket component: `Π(1 + basket_t) - 1`. */
  compoundedBasket: number;
  /** Compounded fee component: `Π(1 + fees_t) - 1`. */
  compoundedFees: number;
  /** Compounded residual component: `Π(1 + residual_t) - 1`. */
  compoundedResidual: number;
  residualLabel: string;
}

export interface DecomposeReturnsOptions {
  /** Rolling OLS window in days (default 90). */
  windowDays?: number;
  /** Minimum observations before emitting rolling OLS estimates (default 60). */
  minWindowDays?: number;
}

export interface DecompositionResult {
  dailyReturns: DailyReturnRow[];
  days: DecomposedDay[];
  latestOls: OlsResult | null;
  windows: Record<DecompositionWindowKey, WindowSummary>;
  residualLabel: string;
}

export interface DailyFeeYieldInput {
  lpRevenueUsd: number;
  jlpMarketCap: number;
}

/**
 * Single day's LP fee yield divided by the previous day's JLP market cap:
 * `lpRevenue_t / jlpMarketCap_{t-1}`. Shared by `computeDailyReturns` and
 * `feeYieldSummary` so decomposition and trailing APRs cannot drift apart.
 */
export function dailyFeeYield(
  lpRevenueUsd: number,
  prevJlpMarketCap: number,
): number {
  return prevJlpMarketCap > 0 ? lpRevenueUsd / prevJlpMarketCap : 0;
}

export function computeDailyReturns(
  alignedDays: readonly AlignedDailyPoint[],
): DailyReturnRow[] {
  const rows: DailyReturnRow[] = [];
  for (let t = 1; t < alignedDays.length; t++) {
    const prev = alignedDays[t - 1]!;
    const curr = alignedDays[t]!;
    const rJlp = curr.jlpPrice / prev.jlpPrice - 1;
    const rSol = curr.solPrice / prev.solPrice - 1;
    const rEth = curr.ethPrice / prev.ethPrice - 1;
    const rBtc = curr.btcPrice / prev.btcPrice - 1;
    const feeYield = dailyFeeYield(curr.lpRevenueUsd, prev.jlpMarketCap);
    rows.push({
      date: curr.date,
      rJlp,
      rSol,
      rEth,
      rBtc,
      feeYield,
      excessReturn: rJlp - feeYield,
    });
  }
  return rows;
}

export function summarizeWindow(
  decomposedDays: readonly DecomposedDay[],
  window: DecompositionWindowKey,
): WindowSummary {
  const slice =
    window === "all"
      ? decomposedDays
      : decomposedDays.slice(Math.max(0, decomposedDays.length - window));

  let sumBasket = 0;
  let sumFees = 0;
  let sumResidual = 0;
  let sumTotal = 0;
  let prodTotal = 1;
  let prodBasket = 1;
  let prodFees = 1;
  let prodResidual = 1;

  for (const d of slice) {
    sumBasket += d.basket;
    sumFees += d.fees;
    sumResidual += d.residual;
    sumTotal += d.rJlp;
    prodTotal *= 1 + d.rJlp;
    prodBasket *= 1 + d.basket;
    prodFees *= 1 + d.fees;
    prodResidual *= 1 + d.residual;
  }

  return {
    window,
    daysCount: slice.length,
    startDate: slice.length > 0 ? slice[0]!.date : null,
    endDate: slice.length > 0 ? slice[slice.length - 1]!.date : null,
    sumBasket,
    sumFees,
    sumResidual,
    sumTotal,
    compoundedTotal: slice.length > 0 ? prodTotal - 1 : 0,
    compoundedBasket: slice.length > 0 ? prodBasket - 1 : 0,
    compoundedFees: slice.length > 0 ? prodFees - 1 : 0,
    compoundedResidual: slice.length > 0 ? prodResidual - 1 : 0,
    residualLabel: RESIDUAL_LABEL,
  };
}

/**
 * Runs rolling OLS (default 90-day window, min 60 days) of `(r_JLP - feeYield)` on
 * `[r_SOL, r_ETH, r_BTC]` with intercept and decomposes each subsequent day's JLP return
 * into basket beta return (using strictly t-1 betas to prevent look-ahead), measured LP fee
 * yield, and an honestly labeled residual.
 */
export function decomposeReturns(
  alignedDays: readonly AlignedDailyPoint[],
  opts?: DecomposeReturnsOptions,
): DecompositionResult {
  const windowDays = opts?.windowDays ?? 90;
  const minWindowDays = opts?.minWindowDays ?? 60;
  if (minWindowDays < 5) {
    throw new RangeError(
      `minWindowDays must be >= 5 for 4-parameter OLS, got ${minWindowDays}`,
    );
  }
  if (windowDays < minWindowDays) {
    throw new RangeError(
      `windowDays (${windowDays}) must be >= minWindowDays (${minWindowDays})`,
    );
  }

  const dailyReturns = computeDailyReturns(alignedDays);
  const obs: OlsObservation[] = dailyReturns.map((r) => ({
    y: r.excessReturn,
    rSol: r.rSol,
    rEth: r.rEth,
    rBtc: r.rBtc,
  }));

  const olsByIndex: (OlsResult | null)[] = new Array(dailyReturns.length).fill(
    null,
  );
  for (let i = minWindowDays - 1; i < dailyReturns.length; i++) {
    const start = Math.max(0, i + 1 - windowDays);
    olsByIndex[i] = fitOls(obs.slice(start, i + 1));
  }

  const days: DecomposedDay[] = [];
  for (let i = minWindowDays; i < dailyReturns.length; i++) {
    const prevOls = olsByIndex[i - 1];
    const currOls = olsByIndex[i];
    if (!prevOls || !currOls) continue;

    const r = dailyReturns[i]!;
    const basket =
      prevOls.betas.SOL.beta * r.rSol +
      prevOls.betas.ETH.beta * r.rEth +
      prevOls.betas.BTC.beta * r.rBtc;
    const fees = r.feeYield;
    const residual = r.rJlp - basket - fees;

    days.push({
      ...r,
      prevOls,
      ols: currOls,
      basket,
      fees,
      residual,
    });
  }

  const latestOls =
    olsByIndex.length > 0 ? (olsByIndex[olsByIndex.length - 1] ?? null) : null;

  const windows: Record<DecompositionWindowKey, WindowSummary> = {
    30: summarizeWindow(days, 30),
    90: summarizeWindow(days, 90),
    180: summarizeWindow(days, 180),
    365: summarizeWindow(days, 365),
    all: summarizeWindow(days, "all"),
  };

  return {
    dailyReturns,
    days,
    latestOls,
    windows,
    residualLabel: RESIDUAL_LABEL,
  };
}

export interface RealizedVsOnchainAssetCheck {
  symbol: HedgeAssetSymbol;
  realizedBeta: number;
  se: number;
  tStat: number;
  /** True when `|tStat| < 2` (collinear per-asset beta estimate is statistically noisy). */
  noisy: boolean;
  onchainDeltaShare: number;
  diff: number;
}

export interface RealizedVsOnchainComparison {
  primary: {
    realizedBetaSum: number;
    realizedBetaSumSe: number;
    onchainDeltaSum: number;
    diff: number;
    zScore: number;
  };
  perAsset: RealizedVsOnchainAssetCheck[];
}

/**
 * Compares latest realized OLS betas against current onchain JLP `deltaShare`s.
 *
 * Because SOL, ETH, and BTC returns are highly collinear, per-asset OLS betas are noisy
 * (flagged `noisy: true` whenever `|t| < 2`); the primary econometric check is the sum
 * `β_SOL + β_ETH + β_BTC` vs `Σ onchain deltaShare_i`.
 */
export function realizedVsOnchain(
  latestBetas: OlsResult,
  snapshot: PoolSnapshot,
): RealizedVsOnchainComparison {
  const assets: readonly HedgeAssetSymbol[] = ["SOL", "ETH", "BTC"];
  let onchainDeltaSum = 0;

  const perAsset: RealizedVsOnchainAssetCheck[] = assets.map((symbol) => {
    const asset = snapshot.assets.find((a) => a.symbol === symbol);
    const onchainDeltaShare = asset ? asset.deltaShare : 0;
    onchainDeltaSum += onchainDeltaShare;

    const est = latestBetas.betas[symbol];
    return {
      symbol,
      realizedBeta: est.beta,
      se: est.se,
      tStat: est.tStat,
      noisy: Math.abs(est.tStat) < 2,
      onchainDeltaShare,
      diff: est.beta - onchainDeltaShare,
    };
  });

  const diff = latestBetas.betaSum - onchainDeltaSum;
  const zScore =
    latestBetas.betaSumSe > 0 ? diff / latestBetas.betaSumSe : 0;

  return {
    primary: {
      realizedBetaSum: latestBetas.betaSum,
      realizedBetaSumSe: latestBetas.betaSumSe,
      onchainDeltaSum,
      diff,
      zScore,
    },
    perAsset,
  };
}

export interface TrailingFeeYieldWindow {
  days: number;
  revenueUsd: number;
  annualizedRevenueUsd: number;
  /** Annualized LP fee yield (%): mean daily `lpRevenue_t / jlpMarketCap_{t-1}` × 365 × 100. */
  aprPct: number;
}

export interface FeeYieldSummary {
  trailing7d: TrailingFeeYieldWindow;
  trailing30d: TrailingFeeYieldWindow;
  trailing365d: TrailingFeeYieldWindow;
}

interface DailyFeeObservation {
  lpRevenueUsd: number;
  feeYield: number;
}

function trailingWindow(
  observations: readonly DailyFeeObservation[],
  windowDays: number,
): TrailingFeeYieldWindow {
  const slice = observations.slice(Math.max(0, observations.length - windowDays));
  const days = slice.length;
  const revenueUsd = slice.reduce((sum, pt) => sum + pt.lpRevenueUsd, 0);
  const annualizedRevenueUsd = days > 0 ? (revenueUsd / days) * 365 : 0;
  const sumFeeYield = slice.reduce((sum, pt) => sum + pt.feeYield, 0);
  const aprPct = days > 0 ? (sumFeeYield / days) * 365 * 100 : 0;
  return {
    days,
    revenueUsd,
    annualizedRevenueUsd,
    aprPct,
  };
}

/**
 * Computes trailing 7-day, 30-day, and 365-day realized Jupiter Perps LP supply-side
 * fee APR by dividing each day's LP revenue by that day's opening (previous day's)
 * JLP market cap via `dailyFeeYield` — matching `decomposeReturns`.
 *
 * The first element supplies the opening market cap for day 1, so `k` aligned days
 * produce `k - 1` daily fee-return observations.
 */
export function feeYieldSummary(
  series: readonly DailyFeeYieldInput[],
): FeeYieldSummary {
  const observations: DailyFeeObservation[] = [];
  for (let t = 1; t < series.length; t++) {
    const prev = series[t - 1]!;
    const curr = series[t]!;
    observations.push({
      lpRevenueUsd: curr.lpRevenueUsd,
      feeYield: dailyFeeYield(curr.lpRevenueUsd, prev.jlpMarketCap),
    });
  }
  return {
    trailing7d: trailingWindow(observations, 7),
    trailing30d: trailingWindow(observations, 30),
    trailing365d: trailingWindow(observations, 365),
  };
}
