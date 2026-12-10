/**
 * `buildDeskModel`: pure, synchronous and browser-safe. It turns the raw JSON of the four data routes plus the
 * user's inputs into the `DeskModel` the UI renders. Decoding the pool and fitting the decomposition are memoized
 * on payload identity; everything that depends on inputs is recomputed on every call.
 */

import { bestVenuePerAsset, netHedgedApy, type HedgeApyLegInput } from "../hedge/apy";
import { runBandBacktest, type BandBacktestDayInput } from "../hedge/bands";
import {
  alignDaily,
  decomposeReturns,
  feeYieldSummary,
  realizedVsOnchain,
  summarizeWindow,
  toUtcDayKey,
  type AlignDailyResult,
  type DecomposedDay,
  type DecompositionResult,
  type DecompositionWindowKey,
} from "../hedge/decomposition";
import {
  consensusFundingAprPct,
  venueMatrix,
  type VenueMatrix,
  type VenueQuote,
} from "../hedge/funding";
import { sizeHedge } from "../hedge/hedge";
import { DEFAULT_SHOCKS, shockScenarios } from "../hedge/scenarios";
import { buildPoolSnapshot, type PoolSnapshot } from "../hedge/snapshot";
import { JLP_MINT_PUBKEY } from "../jupiter/constants";
import { decodeCustody, decodePool, type Custody, type Pool } from "../jupiter/layout";
import { DEFAULT_TURNOVER_PER_YEAR, FORMULAS, LP_FEE_SHARE } from "./formulas";
import {
  describeUnavailable,
  fetchedAtOf,
  parseDerivatives,
  parseFunding,
  parseHistory,
  parseJlp,
  parsePool,
  type ParsedDerivatives,
  type ParsedFunding,
  type ParsedHistory,
  type ParsedJlp,
  type ParsedPool,
  type SourceMeta,
} from "./payloads";
import {
  DEFAULT_INPUTS,
  type AprSource,
  type AssetSymbol,
  type BandRow,
  type DeskExit,
  type DeskInputs,
  type DeskModel,
  type DeskPayloads,
  type Figure,
  type SourceRef,
  type TicketLine,
  type VenueRow,
} from "./types";

const ASSETS: readonly AssetSymbol[] = ["SOL", "ETH", "BTC"];
const APR_SOURCES: readonly AprSource[] = [
  "jupiter_weekly",
  "trailing_7d",
  "trailing_30d",
  "trailing_365d",
];
const WINDOWS: ReadonlyArray<DeskInputs["decompositionWindow"]> = [30, 90, 180, 365, "all"];
const BAND_CHOICES: readonly number[] = [0.02, 0.05, 0.1];
/** Backtests run at a fixed reference size and are scaled linearly: every dollar quantity is proportional to it. */
const BACKTEST_REFERENCE_USD = 10_000;
const MIN_ALIGNED_DAYS = 62;
const START_REASON =
  "CoinGecko's JLP market-cap series starts 9 Apr 2025, so the fee share can't be measured earlier";
const COINGECKO_ATTRIBUTION = {
  text: "Powered by CoinGecko API",
  href: "https://www.coingecko.com/en/api?utm_source=jlphedge&utm_medium=referral",
} as const;
/** Mints CoinGecko's /simple/price quotes in the pool route (SOL, ETH, BTC, USDC, USDT). */
const CG_PRICED_MINTS: ReadonlySet<string> = new Set([
  "So11111111111111111111111111111111111111112",
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

const POOL_IDS = ["pool-rpc", "cg-simple-price"];

// ---------------------------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------------------------

function fig(
  value: number,
  unit: Figure["unit"],
  sourceIds: readonly string[],
  computedByUs: boolean,
  formulaId?: string,
): Figure {
  return {
    value,
    unit,
    sourceIds: [...sourceIds],
    computedByUs,
    ...(formulaId !== undefined ? { formulaId } : {}),
  };
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function isAsset(value: unknown): value is AssetSymbol {
  return value === "SOL" || value === "ETH" || value === "BTC";
}

function formatTokens(value: number): string {
  const abs = Math.abs(value);
  const maxDigits = abs >= 100 ? 1 : abs >= 1 ? 3 : 5;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  }).format(value);
}

function venueLabel(market: string): string {
  return market
    .replace(/\s*\((?:Futures|Derivatives)\)\s*$/, "")
    .replace(/\s+Futures$/, "")
    .trim();
}

function isSolanaNative(market: string): boolean {
  return (
    market === "Phoenix" ||
    market === "Pacifica" ||
    market === "GMX Perpetuals V2 (Solana)" ||
    market.startsWith("Jupiter")
  );
}

function sanitizeInputs(raw: DeskInputs, warnings: string[]): DeskInputs {
  const finite = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);
  const hedgedAssets = [...new Set((raw.hedgedAssets ?? []).filter(isAsset))];
  const hedgeRatio = clamp(finite(raw.hedgeRatio, 1), 0, 1.5);
  if (hedgeRatio !== raw.hedgeRatio) warnings.push("Hedge ratio was out of range and was clamped to 0 to 1.5.");
  const leverage = clamp(finite(raw.leverage, DEFAULT_INPUTS.leverage), 1, 100);
  if (leverage !== raw.leverage) warnings.push("Leverage was out of range and was clamped to 1 to 100.");
  return {
    jlpAmount: Math.max(0, finite(raw.jlpAmount, 0)),
    hedgeRatio,
    hedgedAssets,
    venueByAsset: raw.venueByAsset ?? {},
    aprSource: APR_SOURCES.includes(raw.aprSource) ? raw.aprSource : DEFAULT_INPUTS.aprSource,
    leverage,
    takerFeeBps: Math.max(0, finite(raw.takerFeeBps, DEFAULT_INPUTS.takerFeeBps)),
    slippageBps: Math.max(0, finite(raw.slippageBps, DEFAULT_INPUTS.slippageBps)),
    bandPct:
      Number.isFinite(raw.bandPct) && raw.bandPct > 0 ? raw.bandPct : DEFAULT_INPUTS.bandPct,
    decompositionWindow: WINDOWS.includes(raw.decompositionWindow)
      ? raw.decompositionWindow
      : DEFAULT_INPUTS.decompositionWindow,
  };
}

// ---------------------------------------------------------------------------------------------
// memoized work, keyed on payload identity
// ---------------------------------------------------------------------------------------------

interface DecodedPool {
  parsed: ParsedPool;
  pool: Pool;
  custodies: Custody[];
  snapshot: PoolSnapshot;
}

const decodedPoolCache = new WeakMap<object, DecodedPool>();

function decodePoolCached(payload: unknown, nowIso: string): DecodedPool {
  if (typeof payload === "object" && payload !== null) {
    const hit = decodedPoolCache.get(payload);
    if (hit) return hit;
  }
  const parsed = parsePool(payload);
  const pool = decodePool(parsed.poolBytes);
  const custodies = parsed.custodies.map((c) => decodeCustody(c.bytes));
  const stamp = parsed.snapshotCapturedAt ?? parsed.capturedAt ?? nowIso;
  const parsedMs = Date.parse(stamp);
  const nowSec = Math.floor((Number.isFinite(parsedMs) ? parsedMs : Date.now()) / 1000);
  const snapshot = buildPoolSnapshot(
    pool,
    custodies,
    parsed.jlpSupplyRaw,
    parsed.jlpDecimals,
    parsed.prices,
    parsed.slot,
    nowSec,
  );
  const decoded: DecodedPool = { parsed, pool, custodies, snapshot };
  if (typeof payload === "object" && payload !== null) decodedPoolCache.set(payload, decoded);
  return decoded;
}

interface HistoryAnalysis {
  /** UTC day the analysis was cut at: revenue from this day on is excluded (incomplete). */
  cutDay: string | null;
  parsed: ParsedHistory;
  aligned: AlignDailyResult;
  decomposition: DecompositionResult | null;
  failure: string | null;
}

const historyCache = new WeakMap<object, HistoryAnalysis>();

function analyzeHistory(payload: unknown, nowIso: string): HistoryAnalysis | null {
  const nowMs = Date.parse(nowIso);
  const cutDay = Number.isFinite(nowMs) ? toUtcDayKey(nowMs, "ms") : null;
  if (typeof payload === "object" && payload !== null) {
    const hit = historyCache.get(payload);
    if (hit && hit.cutDay === cutDay) return hit;
  }
  const parsed = parseHistory(payload);
  if (!parsed) return null;

  const lpRevenueDaily =
    cutDay === null
      ? parsed.lpRevenue
      : parsed.lpRevenue.filter(([ts]) => toUtcDayKey(ts, "sec") < cutDay);
  const aligned = alignDaily({
    jlpPrices: parsed.jlpPrices,
    jlpMarketCaps: parsed.jlpMarketCaps,
    solPrices: parsed.solPrices,
    ethPrices: parsed.ethPrices,
    btcPrices: parsed.btcPrices,
    lpRevenueDaily,
  });

  let decomposition: DecompositionResult | null = null;
  let failure: string | null = null;
  if (aligned.days.length < MIN_ALIGNED_DAYS) {
    failure = `only ${aligned.days.length} aligned days of history (need ${MIN_ALIGNED_DAYS})`;
  } else {
    try {
      decomposition = decomposeReturns(aligned.days);
    } catch (error) {
      failure = error instanceof Error ? error.message : "decomposition failed";
    }
  }
  const analysis: HistoryAnalysis = { cutDay, parsed, aligned, decomposition, failure };
  if (typeof payload === "object" && payload !== null) historyCache.set(payload, analysis);
  return analysis;
}

const derivativesCache = new WeakMap<object, { parsed: ParsedDerivatives; matrix: VenueMatrix }>();

function matrixFor(payload: unknown): { parsed: ParsedDerivatives; matrix: VenueMatrix } | null {
  if (typeof payload === "object" && payload !== null) {
    const hit = derivativesCache.get(payload);
    if (hit) return hit;
  }
  const parsed = parseDerivatives(payload);
  if (!parsed) return null;
  const value = { parsed, matrix: venueMatrix(parsed.tickers) };
  if (typeof payload === "object" && payload !== null) derivativesCache.set(payload, value);
  return value;
}

const fundingCache = new WeakMap<object, ParsedFunding>();

function fundingFor(payload: unknown): ParsedFunding | null {
  if (typeof payload === "object" && payload !== null) {
    const hit = fundingCache.get(payload);
    if (hit) return hit;
  }
  const parsed = parseFunding(payload);
  if (!parsed) return null;
  if (typeof payload === "object" && payload !== null) fundingCache.set(payload, parsed);
  return parsed;
}

function hasFundingForDate(funding: ParsedFunding, date: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(funding.days.SOL, date) &&
    Object.prototype.hasOwnProperty.call(funding.days.ETH, date) &&
    Object.prototype.hasOwnProperty.call(funding.days.BTC, date)
  );
}

interface FundedSlice {
  days: DecomposedDay[];
  useActual: boolean;
  cutDays: number;
}

/**
 * Aligns a decomposed day window with actual Hyperliquid daily funding without ever inventing
 * missing days: trailing and leading days without funding are trimmed, and if an internal gap
 * exists only the longest contiguous funded run (ties to the latest run) is kept.
 */
function selectFundedSlice(
  days: readonly DecomposedDay[],
  funding: ParsedFunding | null,
): FundedSlice {
  if (!funding || days.length === 0) {
    return { days: [...days], useActual: false, cutDays: 0 };
  }

  let start = 0;
  let end = days.length;
  while (end > start && !hasFundingForDate(funding, days[end - 1]!.date)) {
    end -= 1;
  }
  while (start < end && !hasFundingForDate(funding, days[start]!.date)) {
    start += 1;
  }

  let bestStart = start;
  let bestLen = 0;
  let runStart = -1;
  for (let i = start; i <= end; i += 1) {
    const ok = i < end && hasFundingForDate(funding, days[i]!.date);
    if (ok && runStart === -1) {
      runStart = i;
    } else if (!ok && runStart !== -1) {
      const len = i - runStart;
      if (len >= bestLen) {
        bestLen = len;
        bestStart = runStart;
      }
      runStart = -1;
    }
  }

  if (bestLen === 0) {
    return { days: [...days], useActual: false, cutDays: 0 };
  }

  const kept = days.slice(bestStart, bestStart + bestLen);
  return {
    days: kept,
    useActual: true,
    cutDays: days.length - kept.length,
  };
}

function rollingTargetBetas(
  day: DecomposedDay,
  hedgedAssets: readonly AssetSymbol[],
  hedgeRatio: number,
): Record<AssetSymbol, number> {
  const has = (asset: AssetSymbol): boolean => hedgedAssets.includes(asset);
  return {
    SOL: has("SOL") ? day.prevOls.betas.SOL.beta * hedgeRatio : 0,
    ETH: has("ETH") ? day.prevOls.betas.ETH.beta * hedgeRatio : 0,
    BTC: has("BTC") ? day.prevOls.betas.BTC.beta * hedgeRatio : 0,
  };
}

function toBacktestInputs(
  days: readonly DecomposedDay[],
  hedgedAssets: readonly AssetSymbol[],
  hedgeRatio: number,
  funding: ParsedFunding | null,
  useActual: boolean,
): BandBacktestDayInput[] {
  return days.map((d) => ({
    date: d.date,
    rJlp: d.rJlp,
    rSol: d.rSol,
    rEth: d.rEth,
    rBtc: d.rBtc,
    targetBetas: rollingTargetBetas(d, hedgedAssets, hedgeRatio),
    ...(useActual && funding
      ? {
          fundingDaily: {
            SOL: funding.days.SOL[d.date]!,
            ETH: funding.days.ETH[d.date]!,
            BTC: funding.days.BTC[d.date]!,
          },
        }
      : {}),
  }));
}

function windowActualFundingApr(
  days: readonly DecomposedDay[],
  funding: ParsedFunding,
): Record<AssetSymbol, number> {
  const scale = days.length > 0 ? (365 / days.length) * 100 : 0;
  const out: Record<AssetSymbol, number> = { SOL: 0, ETH: 0, BTC: 0 };
  for (const asset of ASSETS) {
    let sum = 0;
    for (const d of days) {
      sum += funding.days[asset][d.date]!;
    }
    out[asset] = sum * scale;
  }
  return out;
}

function computeFundingPastYearPct(
  funding: ParsedFunding | null,
  cutDay: string | null,
): Record<AssetSymbol, Figure | null> {
  if (!funding) {
    return { SOL: null, ETH: null, BTC: null };
  }
  const out = {} as Record<AssetSymbol, Figure | null>;
  for (const asset of ASSETS) {
    const dates = Object.keys(funding.days[asset])
      .filter((d) => cutDay === null || d < cutDay)
      .sort();
    if (dates.length < 365) {
      out[asset] = null;
      continue;
    }
    const last365 = dates.slice(-365);
    let sum = 0;
    for (const d of last365) {
      sum += funding.days[asset][d]!;
    }
    out[asset] = fig(sum * 100, "pct", ["hyperliquid-funding"], true, "funding_past_year");
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// venue resolution
// ---------------------------------------------------------------------------------------------

/** Same rule as `bestVenuePerAsset`: highest funding APR, ties to higher open interest. */
function pickByRule(quotes: readonly VenueQuote[], includeAssumed: boolean): VenueQuote | null {
  let best: VenueQuote | null = null;
  for (const q of quotes) {
    if (!includeAssumed && q.intervalAssumed) continue;
    if (
      best === null ||
      q.fundingAprPct > best.fundingAprPct ||
      (q.fundingAprPct === best.fundingAprPct && q.openInterestUsd > best.openInterestUsd)
    ) {
      best = q;
    }
  }
  return best;
}

function resolveSelected(
  matrix: VenueMatrix,
  best: Record<AssetSymbol, VenueQuote | null>,
  inputs: DeskInputs,
  warnings: string[],
): Record<AssetSymbol, VenueQuote | null> {
  const out: Record<AssetSymbol, VenueQuote | null> = { SOL: null, ETH: null, BTC: null };
  for (const asset of ASSETS) {
    const wanted = inputs.venueByAsset[asset];
    if (wanted && best[asset]?.market === wanted) {
      out[asset] = best[asset];
    } else if (wanted) {
      const inMarket = matrix[asset].filter((q) => q.market === wanted);
      const picked = pickByRule(inMarket, true);
      if (picked) {
        out[asset] = picked;
      } else {
        warnings.push(
          `${wanted} has no ${asset} contract with enough open interest; using the best available venue.`,
        );
        out[asset] = best[asset];
      }
    } else {
      out[asset] = best[asset];
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// the builder
// ---------------------------------------------------------------------------------------------

export function buildDeskModel(
  payloads: DeskPayloads,
  inputsIn: DeskInputs,
  nowIso: string,
): DeskModel {
  const warnings: string[] = [];
  const inputs = sanitizeInputs(inputsIn, warnings);

  // Pool: required. Throws when it is missing or malformed.
  const decoded = decodePoolCached(payloads.pool, nowIso);
  const { parsed: poolPayload, snapshot } = decoded;

  // Optional payloads. Each one degrades to an empty section plus a warning.
  const jlp: ParsedJlp | null = parseJlp(payloads.jlp, JLP_MINT_PUBKEY);
  if (!jlp) warnings.push(`${describeUnavailable("JLP market", payloads.jlp)}; DEX price and premium are hidden.`);

  const analysis = analyzeHistory(payloads.history, nowIso);
  if (!analysis) {
    warnings.push(`${describeUnavailable("history", payloads.history)}; trailing APRs, decomposition and band backtest are hidden.`);
  } else {
    if (analysis.failure) {
      warnings.push(`History could not be analysed: ${analysis.failure}.`);
    }
    if (analysis.parsed.lpSource === "fees_share") {
      warnings.push(
        `The history feed carries total Jupiter fees, so LP revenue is taken as ${LP_FEE_SHARE * 100}% of them (Jupiter's published split).`,
      );
    }
  }
  const decomposition = analysis?.decomposition ?? null;

  const deriv = matrixFor(payloads.derivatives);
  if (!deriv) {
    warnings.push(`${describeUnavailable("derivatives", payloads.derivatives)}; the ticket has no venue and funding is treated as zero.`);
  } else if (deriv.parsed.truncated) {
    warnings.push("The derivatives list was truncated by the data route; some venues may be missing.");
  }
  const matrix: VenueMatrix = deriv?.matrix ?? { SOL: [], ETH: [], BTC: [] };

  const funding = fundingFor(payloads.funding);
  if (!funding) {
    warnings.push(
      `${describeUnavailable("funding history", payloads.funding)}; replay and band backtest fall back to today's consensus funding held constant.`,
    );
  }
  const nowMs = Date.parse(nowIso);
  const cutDay = Number.isFinite(nowMs) ? toUtcDayKey(nowMs, "ms") : null;
  const fundingPastYearPct = computeFundingPastYearPct(funding, cutDay);

  const mode = poolPayload.mode;
  const fallbackStamp = poolPayload.snapshotCapturedAt ?? poolPayload.capturedAt ?? nowIso;

  // ---- sources
  const sources = buildSources(poolPayload, jlp, analysis, deriv, funding, fallbackStamp);

  // ---- pool
  const jup = poolPayload.jupiter;
  const jupAum = jup?.aumUsd ?? null;
  const jupNav = jup?.navUsd ?? null;
  const aumCheck = ((snapshot.recomputedAumUsd - snapshot.poolAumUsd) / snapshot.poolAumUsd) * 100;

  const feeSummary =
    analysis && analysis.aligned.days.length >= 2
      ? feeYieldSummary(analysis.aligned.days)
      : null;
  const trailingIds = ["defillama-lp-revenue", "cg-market-chart"];
  const apr: Record<AprSource, Figure | null> = {
    jupiter_weekly:
      jup?.aprPct != null
        ? fig(jup.aprPct, "pct", ["jupiter-jlp-info"], false)
        : fig(snapshot.feeAprPct, "pct", ["pool-rpc"], false),
    trailing_7d: feeSummary
      ? fig(feeSummary.trailing7d.aprPct, "pct", trailingIds, true, "fee_apr_trailing")
      : null,
    trailing_30d: feeSummary
      ? fig(feeSummary.trailing30d.aprPct, "pct", trailingIds, true, "fee_apr_trailing")
      : null,
    trailing_365d: feeSummary
      ? fig(feeSummary.trailing365d.aprPct, "pct", trailingIds, true, "fee_apr_trailing")
      : null,
  };

  const dexPrice = jlp
    ? fig(jlp.dexPriceUsd, "usd", ["cg-onchain-jlp"], false)
    : null;
  const dexPremium = jlp
    ? fig(
        ((jlp.dexPriceUsd - snapshot.navUsd) / snapshot.navUsd) * 100,
        "pct",
        ["cg-onchain-jlp", ...POOL_IDS],
        true,
        "dex_premium",
      )
    : null;

  const poolSection: DeskModel["pool"] = {
    aumUsd: fig(snapshot.poolAumUsd, "usd", ["pool-rpc"], false),
    recomputedAumUsd: fig(snapshot.recomputedAumUsd, "usd", POOL_IDS, true, "aum_recompute"),
    aumCheckPct: fig(aumCheck, "pct", POOL_IDS, true, "aum_check"),
    jupiterAumUsd: jupAum !== null ? fig(jupAum, "usd", ["jupiter-jlp-info"], false) : null,
    aumVsJupiterPct:
      jupAum !== null && jupAum > 0
        ? fig(
            ((snapshot.recomputedAumUsd - jupAum) / jupAum) * 100,
            "pct",
            [...POOL_IDS, "jupiter-jlp-info"],
            true,
            "aum_vs_jupiter",
          )
        : null,
    navUsd: fig(snapshot.navUsd, "usd", POOL_IDS, true, "nav"),
    jupiterNavUsd: jupNav !== null ? fig(jupNav, "usd", ["jupiter-jlp-info"], false) : null,
    dexPriceUsd: dexPrice,
    dexPremiumPct: dexPremium,
    jlpSupply: fig(snapshot.jlpSupply, "tokens", ["pool-rpc"], false),
    apr,
    onchainFeeAprPct: fig(snapshot.feeAprPct, "pct", ["pool-rpc"], false),
  };

  // ---- assets
  const vaultByMint = new Map(poolPayload.vaults.map((v) => [v.mint, v]));
  const assets: DeskModel["assets"] = snapshot.assets.map((a) => {
    const vault = vaultByMint.get(a.mint);
    const vaultTokens = vault ? Number(vault.amountRaw) / 10 ** vault.decimals : 0;
    const expectedVault = a.ownedTokens - a.debtTokens - a.stakedTokens;
    const diff = vaultTokens - expectedVault;
    const diffPct = vault && vaultTokens > 0 ? (diff / vaultTokens) * 100 : 0;
    const explained = !vault
      ? "No vault balance was captured for this custody."
      : Math.abs(diffPct) < 0.01
        ? a.stakedTokens > 0
          ? "Vault matches assets.owned minus the natively staked tokens."
          : "Vault matches assets.owned."
        : `Vault holds ${formatTokens(Math.abs(diff))} ${a.symbol} ${diff > 0 ? "more" : "less"} than assets.owned${a.stakedTokens > 0 ? " minus staked" : ""} records. The AUM formula uses assets.owned, so this gap does not change AUM.`;
    const pegAssumed = a.isStable && !CG_PRICED_MINTS.has(a.mint);
    return {
      symbol: a.symbol,
      mint: a.mint,
      isStable: a.isStable,
      priceUsd: pegAssumed
        ? fig(a.priceUsd, "usd", [], true, "stable_peg")
        : fig(a.priceUsd, "usd", ["cg-simple-price"], false),
      weightPct: fig(a.weight * 100, "pct", POOL_IDS, true, "weight"),
      deltaSharePct: fig(a.deltaShare * 100, "pct", POOL_IDS, true, "delta_share"),
      netDeltaTokens: fig(a.netDeltaTokens, "tokens", ["pool-rpc"], true, "net_delta"),
      netDeltaUsd: fig(a.netDeltaUsd, "usd", POOL_IDS, true, "net_delta"),
      ownedTokens: fig(a.ownedTokens, "tokens", ["pool-rpc"], true, "net_delta"),
      lockedTokens: fig(a.lockedTokens, "tokens", ["pool-rpc"], true, "net_delta"),
      debtTokens: fig(a.debtTokens, "tokens", ["pool-rpc"], true, "net_delta"),
      stakedTokens: fig(a.stakedTokens, "tokens", ["pool-rpc"], false),
      vaultTokens: fig(vaultTokens, "tokens", ["pool-rpc"], false),
      vaultCheck: { diffPct, explained },
      utilizationPct: fig(a.utilization * 100, "pct", ["pool-rpc"], true, "utilization"),
      borrowAprPct: fig(a.borrowApr, "pct", ["pool-rpc"], true, "borrow_apr"),
    };
  });

  // ---- position, balance, hedge sizing
  const sizing = sizeHedge(snapshot, inputs.jlpAmount, {
    hedgeRatio: inputs.hedgeRatio,
    assets: inputs.hedgedAssets,
  });
  const positionUsd = sizing.positionUsd;
  const share = sizing.shareOfPool;
  const position: DeskModel["position"] = {
    jlpAmount: inputs.jlpAmount,
    positionUsd: fig(positionUsd, "usd", POOL_IDS, true, "position_value"),
    shareOfPoolPct: fig(share * 100, "pct", ["pool-rpc"], true, "pool_share"),
  };

  const exposure: DeskModel["balance"]["exposure"] = ASSETS.map((symbol) => {
    const a = snapshot.assets.find((x) => x.symbol === symbol && !x.isStable);
    return { symbol, usd: a ? a.netDeltaUsd * share : 0 };
  });
  const exposureTotal = exposure.reduce((s, e) => s + e.usd, 0);
  const hedgeLegs = sizing.legs.filter((leg): leg is typeof leg & { symbol: AssetSymbol } =>
    isAsset(leg.symbol),
  );
  const hedge: DeskModel["balance"]["hedge"] = hedgeLegs.map((leg) => ({
    symbol: leg.symbol,
    usd: leg.shortUsd,
    naiveUsd: leg.naiveShortUsd,
    tokens: leg.shortTokens,
  }));
  const hedgeTotal = hedge.reduce((s, h) => s + h.usd, 0);
  const netAfter = exposureTotal - hedgeTotal;
  const balance: DeskModel["balance"] = {
    exposure,
    hedge,
    stableUsd: positionUsd - exposureTotal,
    netDeltaAfterHedgeUsd: netAfter,
    netDeltaAfterHedgePct: positionUsd > 0 ? (netAfter / positionUsd) * 100 : 0,
  };

  // ---- funding venues
  const best = bestVenuePerAsset(matrix);
  const selected = resolveSelected(matrix, best, inputs, warnings);
  const consensus: Record<AssetSymbol, number | null> = {
    SOL: consensusFundingAprPct(matrix, "SOL"),
    ETH: consensusFundingAprPct(matrix, "ETH"),
    BTC: consensusFundingAprPct(matrix, "BTC"),
  };
  if (deriv) {
    for (const asset of ASSETS) {
      if (consensus[asset] === null) {
        warnings.push(`No verified venue has $5M open interest for ${asset}; its consensus funding is shown as 0%.`);
      }
    }
  }
  const consensusFigures = Object.fromEntries(
    ASSETS.map((asset) => [
      asset,
      fig(consensus[asset] ?? 0, "pct", ["cg-derivatives"], true, "consensus_funding"),
    ]),
  ) as Record<AssetSymbol, Figure>;

  const market = Object.fromEntries(
    ASSETS.map((asset) => {
      const u = deriv?.parsed.underlyings[asset];
      return [
        asset,
        u
          ? {
              openInterestUsd: fig(u.openInterestUsd, "usd", ["cg-derivatives"], false, "market_oi"),
              oiChange24hPct: fig(u.oiChange24hPct, "pct", ["cg-derivatives"], false, "market_oi"),
            }
          : null,
      ];
    }),
  ) as DeskModel["market"];

  // ---- APR used
  const aprOrder: AprSource[] = [inputs.aprSource, "trailing_30d", "jupiter_weekly"];
  let aprSourceUsed: AprSource = "jupiter_weekly";
  for (const candidate of aprOrder) {
    if (poolSection.apr[candidate] !== null) {
      aprSourceUsed = candidate;
      break;
    }
  }
  if (aprSourceUsed !== inputs.aprSource) {
    warnings.push(
      `The ${inputs.aprSource.replace("_", " ")} APR is unavailable, so the ${aprSourceUsed.replace("_", " ")} APR is used.`,
    );
  }
  const aprFigure = poolSection.apr[aprSourceUsed] as Figure;
  const jlpApyPct = aprFigure.value;

  // ---- bands (backtest) and turnover
  const bandSet = [...BAND_CHOICES];
  if (!bandSet.some((b) => Math.abs(b - inputs.bandPct) < 1e-9)) bandSet.push(inputs.bandPct);
  bandSet.sort((a, b) => a - b);

  const consensusFundingByAsset: Record<AssetSymbol, number> = {
    SOL: consensus.SOL ?? 0,
    ETH: consensus.ETH ?? 0,
    BTC: consensus.BTC ?? 0,
  };

  const windowKey: DecompositionWindowKey = inputs.decompositionWindow;
  const rawWindowDays =
    decomposition === null
      ? []
      : windowKey === "all"
        ? decomposition.days
        : decomposition.days.slice(Math.max(0, decomposition.days.length - windowKey));
  const bandSlice = selectFundedSlice(rawWindowDays, funding);
  const bandDays = bandSlice.days;
  const bandsFundingAssumption: "actual" | "assumed constant" = bandSlice.useActual
    ? "actual"
    : "assumed constant";
  const backtestDays = toBacktestInputs(
    bandDays,
    inputs.hedgedAssets,
    inputs.hedgeRatio,
    funding,
    bandSlice.useActual,
  );
  const bandInitBetas: Record<AssetSymbol, number> = backtestDays[0]?.targetBetas
    ? { ...backtestDays[0].targetBetas }
    : { SOL: 0, ETH: 0, BTC: 0 };
  const fundingAprByAsset: Record<AssetSymbol, number> =
    bandSlice.useActual && funding && bandDays.length > 0
      ? windowActualFundingApr(bandDays, funding)
      : consensusFundingByAsset;

  const results =
    backtestDays.length > 0
      ? runBandBacktest(backtestDays, {
          positionUsd: BACKTEST_REFERENCE_USD,
          ...(bandSlice.useActual ? {} : { fundingAprPct: consensusFundingByAsset }),
          takerFeeBps: inputs.takerFeeBps,
          slippageBps: inputs.slippageBps,
          bands: bandSet.concat([Infinity]),
        })
      : [];
  const k = positionUsd / BACKTEST_REFERENCE_USD;
  const isSelectedBand = (band: number): boolean => Math.abs(band - inputs.bandPct) < 1e-9;
  const bandRows: BandRow[] = results.map((r) => ({
    bandPct: Number.isFinite(r.band) ? r.band : null,
    rebalances: r.rebalances,
    costUsd: r.totalCostUsd * k,
    fundingUsd: r.fundingUsd * k,
    annualizedReturnPct: r.annualizedReturnPct,
    annualizedReturnExFundingPct: r.annualizedReturnExFundingPct,
    trackingErrorDailyPct: r.dailyHedgedPnlStdevPct,
    maxDrawdownPct: r.maxDrawdownPct,
    worstDayPct: r.worstDayPct,
    isSelected: isSelectedBand(r.band),
    fundingContributionPct: r.fundingContributionPct,
    tradedNotionalUsd: r.tradedNotionalUsd * k,
    finalEquityUsd: r.finalEquity * k,
  }));
  const curves: DeskModel["bands"]["curves"] = results.map((r) => ({
    bandPct: Number.isFinite(r.band) ? r.band : null,
    points: r.equityCurve.map((p) => ({ date: p.date, equity: p.equity * k })),
  }));

  const selectedResult = results.find((r) => isSelectedBand(r.band));
  const betaTotal = ASSETS.reduce((s, a) => s + bandInitBetas[a], 0);
  let turnoverPerYear = DEFAULT_TURNOVER_PER_YEAR;
  let turnoverBasis: DeskModel["apy"]["turnoverBasis"] = "default_assumption";
  if (selectedResult && backtestDays.length > 0) {
    const initialShort = BACKTEST_REFERENCE_USD * betaTotal;
    turnoverPerYear =
      initialShort > 0
        ? (selectedResult.tradedNotionalUsd / initialShort) * (365 / backtestDays.length)
        : 0;
    turnoverBasis = "selected_band_backtest";
  } else if (inputs.hedgeRatio > 0 && inputs.hedgedAssets.length > 0) {
    warnings.push(
      `No band backtest is available, so annual rebalance turnover is assumed at ${DEFAULT_TURNOVER_PER_YEAR}x.`,
    );
  }

  // ---- ticket and APY
  const venueIds = ["cg-derivatives"];
  const ticket: TicketLine[] = [];
  const legInputs: HedgeApyLegInput[] = [];
  for (const leg of hedgeLegs) {
    const quote = selected[leg.symbol];
    legInputs.push({
      symbol: leg.symbol,
      shortUsd: leg.shortUsd,
      fundingAprPct: quote?.fundingAprPct ?? 0,
      takerFeeBps: inputs.takerFeeBps,
      slippageBps: inputs.slippageBps,
    });
    if (!(leg.shortTokens > 0)) continue;
    const marginUsd = leg.shortUsd / inputs.leverage;
    const label = quote ? ` on ${venueLabel(quote.market)}` : "";
    ticket.push({
      symbol: leg.symbol,
      side: "short",
      tokens: fig(leg.shortTokens, "tokens", POOL_IDS, true, "hedge_size"),
      notionalUsd: fig(leg.shortUsd, "usd", POOL_IDS, true, "hedge_size"),
      naiveNotionalUsd: fig(leg.naiveShortUsd, "usd", POOL_IDS, true, "naive_hedge"),
      venue: quote?.market ?? "",
      contract: quote?.symbol ?? "",
      fundingAprPct: fig(quote?.fundingAprPct ?? 0, "pct", venueIds, true, "funding_apr"),
      intervalHours: quote?.intervalHours ?? 0,
      intervalAssumed: quote?.intervalAssumed ?? true,
      intervalVerified: quote?.intervalVerified ?? false,
      marginUsd: fig(marginUsd, "usd", POOL_IDS, true, "margin"),
      text: `Short ${formatTokens(leg.shortTokens)} ${leg.symbol}${label}`,
    });
  }

  const apyResult = netHedgedApy({
    jlpApyPct,
    positionUsd,
    legs: legInputs,
    leverage: inputs.leverage,
    rebalanceTurnoverPerYear: turnoverPerYear,
  });

  // ---- one-year hedged replay on capital (always last 365 days, independent of decompositionWindow)
  let replay: DeskModel["apy"]["replay"] = null;
  if (decomposition !== null && decomposition.days.length > 0) {
    const rawReplayDays = decomposition.days.slice(
      Math.max(0, decomposition.days.length - 365),
    );
    const replaySlice = selectFundedSlice(rawReplayDays, funding);
    const replayDays = replaySlice.days;
    const replayFundingBasis: "actual" | "assumed constant" = replaySlice.useActual
      ? "actual"
      : "assumed constant";
    if (funding && !replaySlice.useActual) {
      warnings.push(
        "Funding history does not overlap the replay window; falling back to today's consensus funding held constant.",
      );
    } else if (funding?.topUpFailed && replaySlice.cutDays > 0) {
      warnings.push(
        `Hyperliquid funding history could not be topped up past ${funding.through}; replay and band backtest end on ${replayDays[replayDays.length - 1]!.date}.`,
      );
    }
    const canReuseSelected =
      selectedResult !== undefined &&
      backtestDays.length === replayDays.length &&
      backtestDays[0]?.date === replayDays[0]?.date &&
      backtestDays[backtestDays.length - 1]?.date === replayDays[replayDays.length - 1]?.date &&
      bandsFundingAssumption === replayFundingBasis;
    const replayBacktestDays = canReuseSelected
      ? backtestDays
      : toBacktestInputs(
          replayDays,
          inputs.hedgedAssets,
          inputs.hedgeRatio,
          funding,
          replaySlice.useActual,
        );
    const replayResult = canReuseSelected
      ? selectedResult
      : runBandBacktest(replayBacktestDays, {
          positionUsd: BACKTEST_REFERENCE_USD,
          ...(replaySlice.useActual ? {} : { fundingAprPct: consensusFundingByAsset }),
          takerFeeBps: inputs.takerFeeBps,
          slippageBps: inputs.slippageBps,
          bands: [inputs.bandPct],
        })[0]!;
    const refPos = BACKTEST_REFERENCE_USD;
    const replayInitBetas = replayBacktestDays[0]!.targetBetas!;
    const replayFirstBetaSum = ASSETS.reduce((s, a) => s + replayInitBetas[a], 0);
    const margin0 = (replayFirstBetaSum * refPos) / inputs.leverage;
    const replayCapital = refPos + margin0;
    const annualizeOnCapital = (pnlUsd: number): number => {
      const growth = 1 + pnlUsd / replayCapital;
      return replayCapital > 0 && growth > 0
        ? (Math.pow(growth, 365 / replayDays.length) - 1) * 100
        : -100;
    };
    let jlpCompounded = 1;
    let residualSum = 0;
    for (const d of replayDays) {
      jlpCompounded *= 1 + d.rJlp;
      residualSum += d.residual;
    }
    const onCapitalVal = annualizeOnCapital(replayResult.finalEquity - refPos);
    const exFundingVal = annualizeOnCapital(
      replayResult.finalEquity - replayResult.fundingUsd - refPos,
    );
    const fundingOnCapitalVal = onCapitalVal - exFundingVal;
    const decompIds = ["cg-market-chart", "defillama-lp-revenue"];
    const replayOnCapitalIds =
      replayFundingBasis === "actual"
        ? [...decompIds, "hyperliquid-funding"]
        : [...decompIds, ...venueIds];
    replay = {
      days: replayDays.length,
      startDate: replayDays[0]!.date,
      endDate: replayDays[replayDays.length - 1]!.date,
      fundingBasis: replayFundingBasis,
      onCapitalPct: fig(onCapitalVal, "pct", replayOnCapitalIds, true, "apy_replay"),
      exFundingOnCapitalPct: fig(exFundingVal, "pct", decompIds, true, "apy_replay"),
      fundingOnCapitalPct: fig(
        fundingOnCapitalVal,
        "pct",
        replayOnCapitalIds,
        true,
        "apy_replay",
      ),
      jlpOnlyPct: fig((jlpCompounded - 1) * 100, "pct", ["cg-market-chart"], true, "decomp_compounded"),
      residualPct: fig(residualSum * 100, "pct", decompIds, true, "decomp_residual"),
    };
  }

  const apyIds = [...POOL_IDS, ...venueIds, ...(aprFigure.sourceIds ?? [])];
  const uniqueApyIds = [...new Set(apyIds)];
  const apy: DeskModel["apy"] = {
    jlpYieldUsd: fig(apyResult.jlpYieldUsd, "usd", aprFigure.sourceIds, true, "apy_jlp_yield"),
    fundingUsd: fig(apyResult.fundingUsd, "usd", uniqueApyIds, true, "apy_funding"),
    tradingCostUsd: fig(apyResult.tradingCostUsd, "usd", POOL_IDS, true, "apy_cost"),
    marginUsd: fig(apyResult.marginUsd, "usd", POOL_IDS, true, "margin"),
    capitalUsd: fig(apyResult.capitalUsd, "usd", POOL_IDS, true, "apy_capital"),
    netUsd: fig(apyResult.netUsd, "usd", uniqueApyIds, true, "apy_net"),
    netApyOnCapitalPct: fig(apyResult.netApyOnCapitalPct, "pct", uniqueApyIds, true, "apy_net_capital"),
    netApyOnPositionPct: fig(apyResult.netApyOnPositionPct, "pct", uniqueApyIds, true, "apy_net_position"),
    unhedgedApyPct: fig(jlpApyPct, "pct", aprFigure.sourceIds, aprFigure.computedByUs, aprFigure.formulaId),
    aprSourceUsed,
    turnoverPerYear,
    turnoverBasis,
    replay,
  };

  // ---- venue table
  const sizingAll = sizeHedge(snapshot, inputs.jlpAmount, { hedgeRatio: inputs.hedgeRatio });
  const venues = { SOL: [], ETH: [], BTC: [] } as DeskModel["venues"];
  for (const asset of ASSETS) {
    const assetLeg = sizingAll.legs.find((l) => l.symbol === asset);
    const bestQuote = best[asset];
    const selectedQuote = selected[asset];
    venues[asset] = matrix[asset].map((q): VenueRow => {
      const swapped: HedgeApyLegInput[] = legInputs.filter((l) => l.symbol !== asset);
      if (assetLeg) {
        swapped.push({
          symbol: asset,
          shortUsd: assetLeg.shortUsd,
          fundingAprPct: q.fundingAprPct,
          takerFeeBps: inputs.takerFeeBps,
          slippageBps: inputs.slippageBps,
        });
      }
      const alt = netHedgedApy({
        jlpApyPct,
        positionUsd,
        legs: swapped,
        leverage: inputs.leverage,
        rebalanceTurnoverPerYear: turnoverPerYear,
      });
      return {
        market: q.market,
        symbol: q.symbol,
        fundingRatePct: q.fundingRatePct,
        intervalHours: q.intervalHours,
        intervalAssumed: q.intervalAssumed,
        intervalVerified: q.intervalVerified,
        fundingAprPct: q.fundingAprPct,
        basisPct: q.basisPct,
        spreadPct: q.spreadPct,
        openInterestUsd: q.openInterestUsd,
        volume24hUsd: q.volume24hUsd,
        netApyIfUsedPct: alt.netApyOnCapitalPct,
        isSelected: selectedQuote === q,
        isBest: bestQuote === q,
        isSolanaNative: isSolanaNative(q.market),
      };
    });
  }

  // ---- decomposition
  const decompositionSection = buildDecomposition(decomposition, snapshot, inputs);

  // ---- scenarios
  const hedgedSet = new Set<string>(inputs.hedgedAssets);
  const scenarioRows = shockScenarios(
    decoded.pool,
    decoded.custodies,
    poolPayload.jlpSupplyRaw,
    poolPayload.prices,
    DEFAULT_SHOCKS,
    {
      corr: "all",
      jlpDecimals: poolPayload.jlpDecimals,
      jlpAmount: inputs.jlpAmount,
      hedgeRatio: inputs.hedgeRatio,
    },
  );
  const scenarios: DeskModel["scenarios"] = scenarioRows.map((row) => {
    let hedgePnlUsd = 0;
    let naiveHedgePnlUsd = 0;
    const rehedgeUsd: Record<AssetSymbol, number> = { SOL: 0, ETH: 0, BTC: 0 };
    for (const a of row.assets) {
      if (!isAsset(a.symbol) || !hedgedSet.has(a.symbol)) continue;
      hedgePnlUsd += -(a.markedShortUsd - a.baseShortUsd);
      naiveHedgePnlUsd += -(a.naiveMarkedShortUsd - a.naiveBaseShortUsd);
      rehedgeUsd[a.symbol] = a.rehedgeUsd;
    }
    const hedgePnlPct = positionUsd > 0 ? (hedgePnlUsd / positionUsd) * 100 : 0;
    return {
      shockPct: row.shockPct,
      navChangePct: row.navChangePct,
      hedgePnlPct,
      netPct: row.navChangePct + hedgePnlPct,
      naiveNetPct:
        row.navChangePct + (positionUsd > 0 ? (naiveHedgePnlUsd / positionUsd) * 100 : 0),
      rehedgeUsd,
    };
  });

  // ---- exit liquidity (DEX pools + 7d hourly OHLCV)
  const exit = buildExit(jlp, positionUsd);

  return {
    meta: {
      mode,
      ...(poolPayload.capturedAt !== undefined ? { capturedAt: poolPayload.capturedAt } : {}),
      slot: snapshot.slot,
      builtAt: nowIso,
      warnings,
      available: {
        jlp: jlp !== null,
        history: decomposition !== null,
        derivatives: deriv !== null,
        funding: funding !== null,
      },
    },
    pool: poolSection,
    assets,
    position,
    balance,
    ticket,
    venues,
    consensusFundingAprPct: consensusFigures,
    fundingPastYearPct,
    market,
    apy,
    decomposition: decompositionSection,
    bands: {
      params: {
        positionUsd,
        feeBps: inputs.takerFeeBps,
        slipBps: inputs.slippageBps,
        fundingAprByAsset,
        targetBetas: bandInitBetas,
        days: backtestDays.length,
        startDate: backtestDays[0]?.date ?? "",
        endDate: backtestDays[backtestDays.length - 1]?.date ?? "",
        targetMode: "rolling",
        fundingAssumption: bandsFundingAssumption,
      },
      rows: bandRows,
      curves,
    },
    scenarios,
    exit,
    formulas: { ...FORMULAS },
    sources,
  };
}

// ---------------------------------------------------------------------------------------------
// sections
// ---------------------------------------------------------------------------------------------

function buildExit(jlp: ParsedJlp | null, positionUsd: number): DeskExit | null {
  if (!jlp || jlp.pools.length === 0) return null;
  const jlpIds = ["cg-onchain-jlp"];
  const shareIds = ["cg-onchain-jlp", ...POOL_IDS];

  const pools: DeskExit["pools"] = jlp.pools.map((p) => {
    const share = p.reserveUsd > 0 ? (positionUsd / p.reserveUsd) * 100 : 0;
    return {
      address: p.address,
      name: p.name,
      dex: p.dex,
      reserveUsd: fig(p.reserveUsd, "usd", jlpIds, false),
      volume24hUsd: fig(p.volume24hUsd, "usd", jlpIds, false),
      sharePct: fig(share, "pct", shareIds, true, "exit_share"),
    };
  });

  const topPool = jlp.pools[0]!;
  const totalReserve = jlp.pools.reduce((s, p) => s + p.reserveUsd, 0);
  const totalVolume24h = jlp.pools.reduce((s, p) => s + p.volume24hUsd, 0);
  const topShare = topPool.reserveUsd > 0 ? (positionUsd / topPool.reserveUsd) * 100 : 0;
  const level: DeskExit["level"] =
    topShare < 1 ? "small" : topShare <= 10 ? "noticeable" : "too_big";

  const candles = jlp.candles.map((c) => ({ t: c.t, close: c.close }));
  let high = jlp.dexPriceUsd;
  let low = jlp.dexPriceUsd;
  let change = 0;
  if (candles.length > 0) {
    high = -Infinity;
    low = Infinity;
    for (const c of candles) {
      if (c.close > high) high = c.close;
      if (c.close < low) low = c.close;
    }
    const first = candles[0]!.close;
    const last = candles[candles.length - 1]!.close;
    change = first > 0 ? ((last - first) / first) * 100 : 0;
  }

  return {
    pools,
    totalReserveUsd: fig(totalReserve, "usd", jlpIds, true),
    positionShareOfTopPoolPct: fig(topShare, "pct", shareIds, true, "exit_share"),
    positionShareOfDayVolumePct:
      totalVolume24h > 0
        ? fig((positionUsd / totalVolume24h) * 100, "pct", shareIds, true, "exit_share")
        : null,
    candles,
    candlePool: {
      name: topPool.name,
      dex: topPool.dex,
      address: topPool.address,
    },
    high7d: fig(high, "usd", jlpIds, true, "exit_range"),
    low7d: fig(low, "usd", jlpIds, true, "exit_range"),
    change7dPct: fig(change, "pct", jlpIds, true, "exit_range"),
    level,
  };
}

function buildDecomposition(
  decomposition: DecompositionResult | null,
  snapshot: PoolSnapshot,
  inputs: DeskInputs,
): DeskModel["decomposition"] {
  const ids = ["cg-market-chart", "defillama-lp-revenue"];
  const zero = (formulaId: string): Figure => fig(0, "pct", ids, true, formulaId);
  if (!decomposition || decomposition.days.length === 0 || !decomposition.latestOls) {
    return {
      window: inputs.decompositionWindow,
      startDate: "",
      endDate: "",
      startReason: START_REASON,
      totals: {
        totalPct: zero("decomp_cumulative"),
        basketPct: zero("decomp_basket"),
        feesPct: zero("decomp_fees"),
        residualPct: zero("decomp_residual"),
      },
      series: [],
      betas: [],
      betaSum: { realized: 0, se: 0, onchain: 0, z: 0, agrees: false },
      r2: 0,
      compoundedTotalPct: zero("decomp_compounded"),
      days: 0,
    };
  }

  const windowKey: DecompositionWindowKey = inputs.decompositionWindow;
  const summary = summarizeWindow(decomposition.days, windowKey);
  const slice =
    windowKey === "all"
      ? decomposition.days
      : decomposition.days.slice(Math.max(0, decomposition.days.length - windowKey));
  let total = 0;
  let basket = 0;
  let fees = 0;
  let residual = 0;
  const series = slice.map((d) => {
    total += d.rJlp * 100;
    basket += d.basket * 100;
    fees += d.fees * 100;
    residual += d.residual * 100;
    return { date: d.date, total, basket, fees, residual };
  });

  const comparison = realizedVsOnchain(decomposition.latestOls, snapshot);
  return {
    window: inputs.decompositionWindow,
    startDate: summary.startDate ?? "",
    endDate: summary.endDate ?? "",
    startReason: START_REASON,
    totals: {
      totalPct: fig(summary.sumTotal * 100, "pct", ids, true, "decomp_cumulative"),
      basketPct: fig(summary.sumBasket * 100, "pct", ids, true, "decomp_basket"),
      feesPct: fig(summary.sumFees * 100, "pct", ids, true, "decomp_fees"),
      residualPct: fig(summary.sumResidual * 100, "pct", ids, true, "decomp_residual"),
    },
    series,
    betas: comparison.perAsset.map((a) => ({
      symbol: a.symbol,
      beta: a.realizedBeta,
      se: a.se,
      t: a.tStat,
      onchainDeltaShare: a.onchainDeltaShare,
      noisy: a.noisy,
    })),
    betaSum: {
      realized: comparison.primary.realizedBetaSum,
      se: comparison.primary.realizedBetaSumSe,
      onchain: comparison.primary.onchainDeltaSum,
      z: comparison.primary.zScore,
      agrees: Math.abs(comparison.primary.zScore) < 3,
    },
    r2: decomposition.latestOls.rSquared,
    compoundedTotalPct: fig(summary.compoundedTotal * 100, "pct", ids, true, "decomp_compounded"),
    days: summary.daysCount,
  };
}

function buildSources(
  pool: ParsedPool,
  jlp: ParsedJlp | null,
  analysis: HistoryAnalysis | null,
  deriv: { parsed: ParsedDerivatives } | null,
  funding: ParsedFunding | null,
  fallbackStamp: string,
): SourceRef[] {
  const cg = (
    id: string,
    label: string,
    endpoint: string,
    metas: readonly SourceMeta[] | undefined,
    part: string,
  ): SourceRef => ({
    id,
    label,
    provider: "CoinGecko",
    endpoint,
    fetchedAt: fetchedAtOf(metas ?? [], part, fallbackStamp),
    attribution: { ...COINGECKO_ATTRIBUTION },
  });

  const lpEndpoint =
    analysis?.parsed.lpSource === "fees_share"
      ? "/summary/fees/jupiter-perpetual-exchange?dataType=dailyFees (× 0.75)"
      : "/summary/fees/jupiter-perpetual-exchange?dataType=dailySupplySideRevenue";
  const historyMetas = analysis?.parsed.sources ?? [];
  return [
    {
      id: "pool-rpc",
      label: "Jupiter Perps pool and custody accounts",
      provider: "Solana mainnet",
      endpoint: "getAccountInfo / getMultipleAccounts: pool 5BUwFW4… and its custodies, vaults and JLP mint",
      fetchedAt: pool.snapshotCapturedAt ?? fetchedAtOf(pool.sources, "", fallbackStamp),
    },
    cg(
      "cg-simple-price",
      "CoinGecko spot prices (SOL, ETH, BTC, USDC, USDT)",
      "/simple/price",
      pool.sources,
      "/simple/price",
    ),
    cg(
      "cg-derivatives",
      "CoinGecko perpetual tickers",
      "/derivatives",
      deriv?.parsed.sources,
      "/derivatives",
    ),
    cg(
      "cg-market-chart",
      "CoinGecko daily price and market-cap history",
      "/coins/{id}/market_chart/range",
      historyMetas,
      "/market_chart/range",
    ),
    cg(
      "cg-onchain-jlp",
      "CoinGecko onchain JLP price, DEX pools and hourly OHLCV",
      "/onchain/networks/solana/tokens/{JLP mint}/pools & OHLCV",
      jlp?.sources,
      "/onchain/",
    ),
    {
      id: "jupiter-jlp-info",
      label: "Jupiter JLP info (independent cross-check)",
      provider: "Jupiter",
      endpoint: "https://perps-api.jup.ag/v1/jlp-info",
      fetchedAt: fetchedAtOf(pool.sources, "/v1/jlp-info", fallbackStamp),
    },
    {
      id: "defillama-lp-revenue",
      label: "DeFiLlama Jupiter Perps LP revenue",
      provider: "DeFiLlama",
      endpoint: lpEndpoint,
      fetchedAt: fetchedAtOf(historyMetas, "/summary/fees", fallbackStamp),
    },
    {
      id: "hyperliquid-funding",
      label: "Hyperliquid daily perpetual funding history (SOL, ETH, BTC)",
      provider: "Hyperliquid",
      endpoint: "POST https://api.hyperliquid.xyz/info (fundingHistory)",
      fetchedAt: fetchedAtOf(funding?.sources ?? [], "fundingHistory", fallbackStamp),
    },
  ];
}

