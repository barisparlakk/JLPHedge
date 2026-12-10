import type { HedgeAssetSymbol } from "../jupiter/constants";

/**
 * CoinGecko `/derivatives` `funding_rate` is reported as a PERCENT per funding interval.
 * Verified against OKX public API (`fixtures/external/okx-funding-btc.json`):
 *   OKX BTC-USDT-SWAP CoinGecko `funding_rate = 0.000582` (%) ≙ OKX API `0.0000061856` (decimal).
 *
 * Sign convention:
 *   Positive `funding_rate` means LONGS pay SHORTS, so a short hedge RECEIVES funding.
 *   Negative `funding_rate` means SHORTS pay LONGS, so a short hedge PAYS funding.
 */

export interface VenueFundingIntervalEntry {
  readonly hours: number;
  readonly source: string;
  readonly verified: boolean;
  /**
   * True when `hours` is a best guess that could not be proven against the venue's own API.
   * Quotes from such venues are flagged `intervalAssumed` and never picked as the best venue.
   */
  readonly assumed?: boolean;
  readonly note?: string;
}

export interface ResolvedVenueFundingInterval {
  readonly hours: number;
  readonly source: string;
  readonly verified: boolean;
  /** True when the venue is unlisted (fell back to 8h) or its listed interval is flagged `assumed`. */
  readonly assumed: boolean;
  readonly note?: string;
}

/**
 * Funding settlement intervals (hours) keyed by CoinGecko `/derivatives` `market` name.
 *
 * Verified hourly venues:
 * - `Hyperliquid (Futures)`: CoinGecko shows its 0.00125% baseline (= 0.01%/8h ÷ 8), matching Hyperliquid hourly funding.
 * - `Pacifica`: https://pacifica.gitbook.io/docs/trading-on-pacifica/funding-rates
 * - `Phoenix`: https://solanacompass.com/trading/perps/funding-rates and Solflare Perps docs
 *
 * Assumed (excluded from best-venue selection and from the consensus):
 * - `dYdX Chain`: protocol settles hourly, but CoinGecko's figure cannot be proven to be per hour
 *   (unit unverified), so it is kept at 1h with `assumed: true`.
 *
 * 8-hour venues:
 * - `OKX (Futures)`: verified directly against OKX public funding API (`fixtures/external/okx-funding-btc.json`)
 * - Other major CEXes default to 8h with `verified: false` until verified per-contract.
 */
export const VENUE_FUNDING_INTERVAL_HOURS: Readonly<
  Record<string, VenueFundingIntervalEntry>
> = {
  // Verified hourly funding venues
  "Hyperliquid (Futures)": {
    hours: 1,
    verified: true,
    source:
      "CoinGecko /derivatives shows 0.00125% baseline (= 0.01%/8h ÷ 8), matching Hyperliquid hourly funding",
  },
  Pacifica: {
    hours: 1,
    verified: true,
    source: "https://pacifica.gitbook.io/docs/trading-on-pacifica/funding-rates",
  },
  Phoenix: {
    hours: 1,
    verified: true,
    source:
      "https://solanacompass.com/trading/perps/funding-rates and Solflare Perps docs",
  },
  "dYdX Chain": {
    hours: 1,
    verified: false,
    assumed: true,
    note: "unverified unit",
    source:
      "dYdX v4 settles funding hourly, but CoinGecko's reported unit could not be verified",
  },

  // 8-hour funding venues
  "OKX (Futures)": {
    hours: 8,
    verified: true,
    source:
      "Verified against OKX public API (fixtures/external/okx-funding-btc.json)",
  },
  "Binance (Futures)": {
    hours: 8,
    verified: false,
    source: "Standard 8h perpetual funding interval (unverified per contract)",
  },
  "Bybit (Futures)": {
    hours: 8,
    verified: false,
    source: "Standard 8h perpetual funding interval (unverified per contract)",
  },
  "Gate (Futures)": {
    hours: 8,
    verified: false,
    source: "Standard 8h perpetual funding interval (unverified per contract)",
  },
  "Bitget Futures": {
    hours: 8,
    verified: false,
    source: "Standard 8h perpetual funding interval (unverified per contract)",
  },
  "KuCoin Futures": {
    hours: 8,
    verified: false,
    source: "Standard 8h perpetual funding interval (unverified per contract)",
  },
  "MEXC (Futures)": {
    hours: 8,
    verified: false,
    source: "Standard 8h perpetual funding interval (unverified per contract)",
  },
  Deribit: {
    hours: 8,
    verified: false,
    source: "Standard 8h perpetual funding interval (unverified per contract)",
  },
  "Kraken (Futures)": {
    hours: 8,
    verified: false,
    source: "Standard 8h perpetual funding interval (unverified per contract)",
  },
};

export function resolveVenueFundingInterval(
  market: string,
): ResolvedVenueFundingInterval {
  const entry = VENUE_FUNDING_INTERVAL_HOURS[market];
  if (entry) {
    return {
      hours: entry.hours,
      source: entry.source,
      verified: entry.verified,
      assumed: entry.assumed ?? false,
      ...(entry.note !== undefined ? { note: entry.note } : {}),
    };
  }
  return {
    hours: 8,
    source: "Assumed 8h default (market not listed in VENUE_FUNDING_INTERVAL_HOURS)",
    verified: false,
    assumed: true,
  };
}

/**
 * Annualizes a per-interval funding rate (in percentage points) to simple (non-compounded) APR (%):
 *
 *   `fundingAprPct = ratePct * (24 * 365 / intervalHours)`
 *
 * Example: `0.01` (% per 8h) -> `0.01 * 1095 = 10.95` (% APR).
 * Simple annualization is used intentionally rather than compounding because funding payments
 * are settled in cash rather than auto-compounded into perp notional.
 */
export function annualizeFundingPct(
  ratePct: number,
  intervalHours: number,
): number {
  if (!Number.isFinite(ratePct)) {
    throw new RangeError(`ratePct must be finite, got ${ratePct}`);
  }
  if (!Number.isFinite(intervalHours) || intervalHours <= 0) {
    throw new RangeError(
      `intervalHours must be a positive finite number, got ${intervalHours}`,
    );
  }
  return ratePct * ((24 * 365) / intervalHours);
}

export interface CoinGeckoDerivativeTicker {
  market: string;
  symbol: string;
  index_id: string | null;
  contract_type: string | null;
  basis?: number | null;
  spread?: number | null;
  funding_rate: number | null;
  open_interest: number | null;
  volume_24h?: number | null;
  last_traded_at: number | null;
}

export interface VenueQuote {
  market: string;
  symbol: string;
  /** Per-interval funding rate in percentage points (positive = shorts receive). */
  fundingRatePct: number;
  intervalHours: number;
  /** True when the venue is not in `VENUE_FUNDING_INTERVAL_HOURS` and fell back to 8h. */
  intervalAssumed: boolean;
  /** True only for venues whose interval is listed with `verified: true` (and not assumed). */
  intervalVerified: boolean;
  /** Simple annualized funding APR in percentage points (positive = shorts receive). */
  fundingAprPct: number;
  basisPct: number | null;
  spreadPct: number | null;
  openInterestUsd: number;
  volume24hUsd: number | null;
  lastTradedAt: number;
}

export type VenueMatrix = Record<HedgeAssetSymbol, VenueQuote[]>;

export interface VenueMatrixOptions {
  /** Minimum open interest in USD to include a quote (default $5,000,000). */
  minOpenInterestUsd?: number;
}

const HEDGE_INDEX_IDS: ReadonlySet<string> = new Set<HedgeAssetSymbol>([
  "SOL",
  "ETH",
  "BTC",
]);

// Matches USD-margined contract symbols referencing USDT, USDC, or USD (not USD1/USDG/ETHBTC/PERP-only).
const USD_MARGINED_SYMBOL_RE = /(?:USDT|USDC|USD)(?![A-Z0-9])/i;

// Venues whose perps are all USDC-margined but are listed by CoinGecko under the bare asset
// symbol ("BTC", "ETH"). Phoenix settles every perp in USDC (https://www.phoenix.trade).
const BARE_SYMBOL_USD_MARGINED_MARKETS: ReadonlySet<string> = new Set(["Phoenix"]);

function isUsdMarginedTicker(market: string | undefined, symbol: string): boolean {
  if (USD_MARGINED_SYMBOL_RE.test(symbol)) return true;
  return (
    market !== undefined &&
    BARE_SYMBOL_USD_MARGINED_MARKETS.has(market) &&
    HEDGE_INDEX_IDS.has(symbol.toUpperCase())
  );
}

const ONE_DAY_SEC = 86_400;

/**
 * Filters and normalizes CoinGecko `/derivatives` tickers into a per-asset venue matrix
 * for SOL, ETH, and BTC perpetual swaps.
 *
 * Filters applied:
 * 1. `contract_type === "perpetual"`
 * 2. `index_id` in `{SOL, ETH, BTC}`
 * 3. USD-margined symbols containing `USDT`, `USDC`, or `USD`
 * 4. Non-null finite `funding_rate` and `open_interest >= minOpenInterestUsd`
 * 5. Fresh `last_traded_at` within 24 hours (86,400s) of the maximum `last_traded_at` in the payload
 *
 * Sorted by `fundingAprPct` descending (shorts receive positive funding), breaking ties by
 * `openInterestUsd` descending.
 */
export function venueMatrix(
  tickers: readonly CoinGeckoDerivativeTicker[],
  opts?: VenueMatrixOptions,
): VenueMatrix {
  const minOpenInterestUsd = opts?.minOpenInterestUsd ?? 5_000_000;

  let maxLastTradedAt = -Infinity;
  for (const ticker of tickers) {
    if (
      typeof ticker.last_traded_at === "number" &&
      Number.isFinite(ticker.last_traded_at) &&
      ticker.last_traded_at > maxLastTradedAt
    ) {
      maxLastTradedAt = ticker.last_traded_at;
    }
  }

  const result: VenueMatrix = {
    SOL: [],
    ETH: [],
    BTC: [],
  };

  if (!Number.isFinite(maxLastTradedAt)) {
    return result;
  }

  for (const ticker of tickers) {
    if (ticker.contract_type !== "perpetual") continue;
    if (!ticker.index_id || !HEDGE_INDEX_IDS.has(ticker.index_id)) continue;
    if (!ticker.symbol || !isUsdMarginedTicker(ticker.market, ticker.symbol)) continue;
    if (
      typeof ticker.funding_rate !== "number" ||
      !Number.isFinite(ticker.funding_rate)
    ) {
      continue;
    }
    if (
      typeof ticker.open_interest !== "number" ||
      !Number.isFinite(ticker.open_interest) ||
      ticker.open_interest < minOpenInterestUsd
    ) {
      continue;
    }
    if (
      typeof ticker.last_traded_at !== "number" ||
      !Number.isFinite(ticker.last_traded_at) ||
      maxLastTradedAt - ticker.last_traded_at > ONE_DAY_SEC
    ) {
      continue;
    }

    const interval = resolveVenueFundingInterval(ticker.market);
    const fundingAprPct = annualizeFundingPct(
      ticker.funding_rate,
      interval.hours,
    );

    const quote: VenueQuote = {
      market: ticker.market,
      symbol: ticker.symbol,
      fundingRatePct: ticker.funding_rate,
      intervalHours: interval.hours,
      intervalAssumed: interval.assumed,
      intervalVerified: interval.verified && !interval.assumed,
      fundingAprPct,
      basisPct:
        typeof ticker.basis === "number" && Number.isFinite(ticker.basis)
          ? ticker.basis
          : null,
      spreadPct:
        typeof ticker.spread === "number" && Number.isFinite(ticker.spread)
          ? ticker.spread
          : null,
      openInterestUsd: ticker.open_interest,
      volume24hUsd:
        typeof ticker.volume_24h === "number" &&
        Number.isFinite(ticker.volume_24h)
          ? ticker.volume_24h
          : null,
      lastTradedAt: ticker.last_traded_at,
    };

    const asset = ticker.index_id as HedgeAssetSymbol;
    result[asset].push(quote);
  }

  for (const asset of ["SOL", "ETH", "BTC"] as const) {
    result[asset].sort((a, b) => {
      if (b.fundingAprPct !== a.fundingAprPct) {
        return b.fundingAprPct - a.fundingAprPct;
      }
      return b.openInterestUsd - a.openInterestUsd;
    });
  }

  return result;
}

/** Minimum open interest (USD) for a venue to count toward the consensus funding figure. */
export const CONSENSUS_MIN_OPEN_INTEREST_USD = 5_000_000;

/**
 * Open-interest-weighted mean funding APR (%) across VERIFIED venues with open interest of at least
 * `minOpenInterestUsd` (default $5M) for one asset:
 *
 *   `consensusAprPct = Σ (OI_v × aprPct_v) / Σ OI_v`
 *
 * Venues with an assumed or unverified interval are excluded. Returns `null` when no venue qualifies.
 * This is the funding figure to assume for a long horizon, because it does not depend on whichever
 * single venue happens to be highest today.
 */
export function consensusFundingAprPct(
  matrix: VenueMatrix,
  asset: HedgeAssetSymbol,
  minOpenInterestUsd: number = CONSENSUS_MIN_OPEN_INTEREST_USD,
): number | null {
  let weighted = 0;
  let totalOi = 0;
  for (const quote of matrix[asset]) {
    if (!quote.intervalVerified || quote.intervalAssumed) continue;
    if (quote.openInterestUsd < minOpenInterestUsd) continue;
    weighted += quote.openInterestUsd * quote.fundingAprPct;
    totalOi += quote.openInterestUsd;
  }
  return totalOi > 0 ? weighted / totalOi : null;
}
