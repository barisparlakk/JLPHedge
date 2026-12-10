import type { HedgeAssetSymbol } from "../jupiter/constants";
import { consensusFundingAprPct, type VenueMatrix } from "./funding";

export type TargetBetas = Readonly<Record<HedgeAssetSymbol, number>>;

export interface BandBacktestDayInput {
  date: string;
  rJlp: number;
  rSol: number;
  rEth: number;
  rBtc: number;
  /** Rolling target betas known prior to this day's returns (used when `constantTargetBetas` is not set). */
  targetBetas?: TargetBetas;
  /** Actual daily funding rates (decimal per day, positive = shorts receive). When set on every day, overrides constant `fundingAprPct`. */
  fundingDaily?: Readonly<Record<HedgeAssetSymbol, number>>;
}

export interface BandBacktestOptions {
  /** Initial JLP position size in USD (default $10,000). */
  positionUsd?: number;
  /**
   * Constant parametric funding APR (%) per asset. Positive = shorts receive funding.
   * Explicitly labeled `"assumed constant"` on results. When omitted it defaults to the
   * open-interest-weighted consensus across verified venues (`consensusFundingAprPct(matrix, asset)`),
   * which requires `matrix`. It deliberately does NOT default to the best single venue.
   */
  fundingAprPct?: Readonly<Record<HedgeAssetSymbol, number>>;
  /** Venue matrix used to derive the consensus funding when `fundingAprPct` is not given. */
  matrix?: VenueMatrix;
  /**
   * Optional constant target hedge betas (e.g. current onchain `deltaShare`s).
   * When omitted, each day uses `day.targetBetas` (rolling betas).
   */
  constantTargetBetas?: TargetBetas;
  /** One-way taker fee in bps (default 5). */
  takerFeeBps?: number;
  /** One-way slippage in bps (default 2). */
  slippageBps?: number;
  /** Rebalance drift thresholds to test (default `[0.02, 0.05, 0.10, Infinity]`). */
  bands?: readonly number[];
}

export interface BandEquityPoint {
  date: string;
  equity: number;
  jlpValue: number;
  totalShortUsd: number;
  dailyReturnPct: number;
  fundingUsd: number;
  costUsd: number;
  rebalanced: boolean;
}

export interface BandBacktestResult {
  /** Drift threshold (`max_i |short_i - beta_i * value| / value > band`). `Infinity` = never rebalance. */
  band: number;
  fundingAssumption: "actual" | "assumed constant";
  targetMode: "rolling" | "constant";
  rebalances: number;
  totalCostUsd: number;
  fundingUsd: number;
  finalEquity: number;
  /** Simple total return over the backtest: `(finalEquity / positionUsd - 1) * 100`. */
  totalReturnPct: number;
  /** Compounded annualized return (%): `((finalEquity / positionUsd)^(365 / nDays) - 1) * 100`. */
  annualizedReturnPct: number;
  /**
   * Annualized return with the funding cashflow removed: `(((finalEquity - fundingUsd) / positionUsd)^(365 / nDays) - 1) * 100`.
   * Exact, because positions do not depend on equity, so funding enters equity additively.
   * Reads the hedge quality separately from the funding assumption.
   */
  annualizedReturnExFundingPct: number;
  /** `annualizedReturnPct - annualizedReturnExFundingPct`, in percentage points per year. */
  fundingContributionPct: number;
  /** Sum of absolute rebalance trade notionals in USD (`totalCostUsd / costRate`). */
  tradedNotionalUsd: number;
  /** Sample standard deviation of daily hedged portfolio returns (%) — tracking error. */
  dailyHedgedPnlStdevPct: number;
  /** Maximum peak-to-trough equity drawdown magnitude in percentage points (>= 0). */
  maxDrawdownPct: number;
  /** Worst single-day hedged return in percentage points (signed). */
  worstDayPct: number;
  equityCurve: BandEquityPoint[];
}

const DEFAULT_BANDS: readonly number[] = [0.02, 0.05, 0.1, Infinity];
const ASSETS: readonly HedgeAssetSymbol[] = ["SOL", "ETH", "BTC"];

function getTargetBetas(
  day: BandBacktestDayInput,
  constantTargetBetas?: TargetBetas,
): TargetBetas {
  if (constantTargetBetas) return constantTargetBetas;
  if (!day.targetBetas) {
    throw new Error(
      `Missing targetBetas for day ${day.date} when constantTargetBetas is not provided`,
    );
  }
  return day.targetBetas;
}

function sampleStdev(values: readonly number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / n;
  let sq = 0;
  for (const v of values) {
    const d = v - mean;
    sq += d * d;
  }
  return Math.sqrt(sq / (n - 1));
}

function simulateSingleBand(
  days: readonly BandBacktestDayInput[],
  band: number,
  positionUsd: number,
  fundingAprPct: Readonly<Record<HedgeAssetSymbol, number>> | null,
  fundingAssumption: "actual" | "assumed constant",
  costRate: number,
  constantTargetBetas?: TargetBetas,
): BandBacktestResult {
  const targetMode: "rolling" | "constant" = constantTargetBetas
    ? "constant"
    : "rolling";

  if (days.length === 0) {
    return {
      band,
      fundingAssumption,
      targetMode,
      rebalances: 0,
      totalCostUsd: 0,
      fundingUsd: 0,
      finalEquity: positionUsd,
      totalReturnPct: 0,
      annualizedReturnPct: 0,
      annualizedReturnExFundingPct: 0,
      fundingContributionPct: 0,
      tradedNotionalUsd: 0,
      dailyHedgedPnlStdevPct: 0,
      maxDrawdownPct: 0,
      worstDayPct: 0,
      equityCurve: [],
    };
  }

  // Day 0: initialize JLP value and short notional legs at β_i * value
  let jlpValue = positionUsd;
  let equity = positionUsd;
  let peakEquity = positionUsd;
  let maxDrawdownPct = 0;
  let worstDayPct = Infinity;
  let rebalances = 0;
  let totalCostUsd = 0;
  let totalFundingUsd = 0;
  let tradedNotionalUsd = 0;

  const initBetas = getTargetBetas(days[0]!, constantTargetBetas);
  const shortNotional: Record<HedgeAssetSymbol, number> = {
    SOL: initBetas.SOL * jlpValue,
    ETH: initBetas.ETH * jlpValue,
    BTC: initBetas.BTC * jlpValue,
  };

  const dailyReturnsPct: number[] = [];
  const equityCurve: BandEquityPoint[] = [];

  for (let t = 0; t < days.length; t++) {
    const day = days[t]!;
    const prevEquity = equity;

    const jlpPnl = jlpValue * day.rJlp;
    jlpValue = jlpValue * (1 + day.rJlp);

    const returnsByAsset: Record<HedgeAssetSymbol, number> = {
      SOL: day.rSol,
      ETH: day.rEth,
      BTC: day.rBtc,
    };

    let dayShortPnl = 0;
    let dayFunding = 0;
    for (const sym of ASSETS) {
      const s = shortNotional[sym];
      const r = returnsByAsset[sym];
      dayShortPnl += -s * r;
      const dailyRate =
        fundingAssumption === "actual"
          ? day.fundingDaily![sym]
          : fundingAprPct![sym] / 100 / 365;
      dayFunding += s * dailyRate;
      shortNotional[sym] = s * (1 + r);
    }
    totalFundingUsd += dayFunding;

    // Drift check at end of day against target betas for next day (or constant betas)
    const nextDay = days[t + 1] ?? day;
    const targetBetas = getTargetBetas(nextDay, constantTargetBetas);

    let maxDrift = 0;
    const targets: Record<HedgeAssetSymbol, number> = {
      SOL: targetBetas.SOL * jlpValue,
      ETH: targetBetas.ETH * jlpValue,
      BTC: targetBetas.BTC * jlpValue,
    };

    if (jlpValue > 0) {
      for (const sym of ASSETS) {
        const drift = Math.abs(shortNotional[sym] - targets[sym]) / jlpValue;
        if (drift > maxDrift) maxDrift = drift;
      }
    }

    let cost = 0;
    let rebalanced = false;
    if (maxDrift > band) {
      let tradedNotional = 0;
      for (const sym of ASSETS) {
        tradedNotional += Math.abs(targets[sym] - shortNotional[sym]);
        shortNotional[sym] = targets[sym];
      }
      cost = tradedNotional * costRate;
      tradedNotionalUsd += tradedNotional;
      rebalances += 1;
      totalCostUsd += cost;
      rebalanced = true;
    }

    const dayPnl = jlpPnl + dayShortPnl + dayFunding - cost;
    equity = prevEquity + dayPnl;

    const dailyReturnPct = prevEquity > 0 ? (dayPnl / prevEquity) * 100 : 0;
    dailyReturnsPct.push(dailyReturnPct);
    if (dailyReturnPct < worstDayPct) worstDayPct = dailyReturnPct;

    if (equity > peakEquity) peakEquity = equity;
    const ddPct = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    const totalShortUsd =
      shortNotional.SOL + shortNotional.ETH + shortNotional.BTC;
    equityCurve.push({
      date: day.date,
      equity,
      jlpValue,
      totalShortUsd,
      dailyReturnPct,
      fundingUsd: dayFunding,
      costUsd: cost,
      rebalanced,
    });
  }

  const totalReturnPct =
    positionUsd > 0 ? (equity / positionUsd - 1) * 100 : 0;
  const annualize = (finalValue: number): number =>
    positionUsd > 0 && finalValue > 0
      ? (Math.pow(finalValue / positionUsd, 365 / days.length) - 1) * 100
      : -100;
  const annualizedReturnPct = annualize(equity);
  const annualizedReturnExFundingPct = annualize(equity - totalFundingUsd);

  return {
    band,
    fundingAssumption,
    targetMode,
    rebalances,
    totalCostUsd,
    fundingUsd: totalFundingUsd,
    finalEquity: equity,
    totalReturnPct,
    annualizedReturnPct,
    annualizedReturnExFundingPct,
    fundingContributionPct: annualizedReturnPct - annualizedReturnExFundingPct,
    tradedNotionalUsd,
    dailyHedgedPnlStdevPct: sampleStdev(dailyReturnsPct),
    maxDrawdownPct,
    worstDayPct: Number.isFinite(worstDayPct) ? worstDayPct : 0,
    equityCurve,
  };
}

function resolveFundingAprPct(
  opts: BandBacktestOptions,
): Readonly<Record<HedgeAssetSymbol, number>> {
  if (opts.fundingAprPct) return opts.fundingAprPct;
  if (!opts.matrix) {
    throw new RangeError(
      "runBandBacktest needs either `fundingAprPct` or a venue `matrix` to derive the consensus funding",
    );
  }
  return {
    SOL: consensusFundingAprPct(opts.matrix, "SOL") ?? 0,
    ETH: consensusFundingAprPct(opts.matrix, "ETH") ?? 0,
    BTC: consensusFundingAprPct(opts.matrix, "BTC") ?? 0,
  };
}

/**
 * Simulates a delta-hedged JLP portfolio across multiple drift rebalance bands
 * (default `[0.02, 0.05, 0.10, Infinity]`).
 *
 * Daily mechanics:
 * - Day 0: short each asset `i` at `β_i * positionUsd`.
 * - Each day:
 *   - `jlpValue *= (1 + r_jlp)`
 *   - `shortPnl_i = -short_i * r_i`
 *   - `funding_i  = short_i * (fundingAprPct_i / 100) / 365` (assumed constant; default = verified-venue consensus)
 *   - `short_i   *= (1 + r_i)`
 *   - `drift_i    = |short_i - β_i * jlpValue| / jlpValue`
 *   - If `max_i(drift_i) > band`, rebalance all legs to `β_i * jlpValue` at cost
 *     `Σ |target_i - short_i| * (takerFeeBps + slippageBps) / 10_000`.
 */
export function runBandBacktest(
  days: readonly BandBacktestDayInput[],
  opts: BandBacktestOptions,
): BandBacktestResult[] {
  const positionUsd = opts.positionUsd ?? 10_000;
  if (!Number.isFinite(positionUsd) || positionUsd <= 0) {
    throw new RangeError(
      `positionUsd must be a positive finite number, got ${positionUsd}`,
    );
  }
  const takerFeeBps = opts.takerFeeBps ?? 5;
  const slippageBps = opts.slippageBps ?? 2;
  const costRate = (takerFeeBps + slippageBps) / 10_000;
  const bands = opts.bands ?? DEFAULT_BANDS;

  const daysWithFunding = days.filter((d) => d.fundingDaily !== undefined).length;
  if (daysWithFunding > 0 && daysWithFunding < days.length) {
    throw new RangeError(
      "runBandBacktest requires fundingDaily on every day or on none; do not mix missing days",
    );
  }
  const useActualFunding = days.length > 0 && daysWithFunding === days.length;
  const fundingAssumption: "actual" | "assumed constant" = useActualFunding
    ? "actual"
    : "assumed constant";
  const fundingAprPct = useActualFunding ? null : resolveFundingAprPct(opts);

  return bands.map((band) =>
    simulateSingleBand(
      days,
      band,
      positionUsd,
      fundingAprPct,
      fundingAssumption,
      costRate,
      opts.constantTargetBetas,
    ),
  );
}
