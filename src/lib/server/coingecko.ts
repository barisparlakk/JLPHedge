import "server-only";

import { JLP_MINT_PUBKEY } from "../jupiter/constants";
import { FIXTURE_CAPTURED_AT, getCoingeckoApiKey, isFixtureMode } from "./env";
import { readFixtureJson } from "./fixtures";
import { fetchJson, UpstreamError } from "./http";

const COINGECKO_BASE_URL = "https://pro-api.coingecko.com/api/v3";
const DERIVATIVES_PAGE_SIZE = 250;
const DERIVATIVES_MAX_PAGES = 20;
/** Venues below this open interest are never shown, so pages past it are not fetched. */
export const DERIVATIVES_MIN_OPEN_INTEREST_USD = 1_000_000;

export const COINGECKO_JLP_COIN_ID =
  "jupiter-perpetuals-liquidity-provider-token";

export interface SourceInfo {
  provider: string;
  endpoint: string;
  fetchedAt: string;
  cacheTtlSec: number;
}

export interface CoingeckoResponse<T> {
  data: T;
  source: SourceInfo;
  truncated?: boolean;
}

export interface CoingeckoDerivativeTicker {
  market: string;
  symbol: string;
  index_id: string | null;
  coin_id?: string | null;
  exchange_id?: string | null;
  price: string | number;
  price_percentage_change_24h?: number | null;
  contract_type: string;
  index?: number | null;
  basis?: number | null;
  spread?: number | null;
  funding_rate?: number | null;
  open_interest?: number | null;
  volume_24h?: number | null;
  last_traded_at?: number | null;
  expired_at?: number | null;
  [key: string]: unknown;
}

export interface CoingeckoDerivativeUnderlying {
  id: string;
  symbol: string;
  name: string;
  underlying_type?: string;
  current_price?: number | null;
  price_change_percentage_24h?: number | null;
  open_interest?: number | null;
  funding_rate?: number | null;
  total_volume?: number | null;
  [key: string]: unknown;
}

export interface CoingeckoMarketChartRange {
  prices: [number, number][];
  market_caps: [number, number][];
  total_volumes: [number, number][];
}

export type CoingeckoSimplePrice = Record<
  string,
  { usd: number; last_updated_at?: number }
>;

export interface CoingeckoOnchainTokenPriceResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      token_prices: Record<string, string>;
      market_cap_usd?: Record<string, string>;
      h24_volume_usd?: Record<string, string>;
      total_reserve_in_usd?: Record<string, string>;
      [key: string]: unknown;
    };
  };
}

export interface CoingeckoOnchainPoolItem {
  id: string;
  type: string;
  attributes: {
    address: string;
    name: string;
    pool_created_at?: string | null;
    reserve_in_usd?: string | null;
    volume_usd?: {
      h24?: string | null;
      [key: string]: string | null | undefined;
    };
    [key: string]: unknown;
  };
  relationships?: {
    dex?: {
      data?: {
        id?: string;
        type?: string;
      };
    };
    [key: string]: unknown;
  };
}

export interface CoingeckoOnchainPoolsResponse {
  data: CoingeckoOnchainPoolItem[];
}

export type OhlcvCandle = [number, number, number, number, number, number];

export interface CoingeckoPoolOhlcvResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      ohlcv_list: OhlcvCandle[];
    };
  };
  meta?: Record<string, unknown>;
}

function makeSource(endpoint: string, cacheTtlSec: number): SourceInfo {
  return {
    provider: "CoinGecko",
    endpoint,
    fetchedAt: isFixtureMode() ? FIXTURE_CAPTURED_AT : new Date().toISOString(),
    cacheTtlSec,
  };
}

async function cgFetch<T>(
  pathWithQuery: string,
  ttlSec: number,
): Promise<T> {
  const apiKey = getCoingeckoApiKey();
  if (!apiKey) {
    throw new UpstreamError(
      500,
      "coingecko",
      "COINGECKO_API_KEY is not configured",
    );
  }

  return fetchJson<T>(
    `${COINGECKO_BASE_URL}${pathWithQuery}`,
    {
      method: "GET",
      headers: {
        accept: "application/json",
        "x-cg-pro-api-key": apiKey,
      },
    },
    {
      ttlMs: ttlSec * 1000,
      upstream: "coingecko",
    },
  );
}

export async function getDerivatives(): Promise<
  CoingeckoResponse<CoingeckoDerivativeTicker[]>
> {
  const endpoint = "/derivatives";
  const cacheTtlSec = 60;

  if (isFixtureMode()) {
    const data = readFixtureJson<CoingeckoDerivativeTicker[]>(
      "coingecko",
      "derivatives.json",
    );
    return {
      data,
      source: makeSource(endpoint, cacheTtlSec),
    };
  }

  const allRows: CoingeckoDerivativeTicker[] = [];
  let truncated = false;

  // Pages are fetched in parallel batches (the Analyst plan allows 500 req/min); results are
  // appended in page order so the stop conditions below see the same sequence as serial paging.
  const BATCH = 4;
  paging: for (let first = 1; first <= DERIVATIVES_MAX_PAGES; first += BATCH) {
    const pages = Array.from(
      { length: Math.min(BATCH, DERIVATIVES_MAX_PAGES - first + 1) },
      (_, i) => first + i,
    );
    const batch = await Promise.all(
      pages.map((page) =>
        cgFetch<CoingeckoDerivativeTicker[]>(
          `/derivatives?per_page=${DERIVATIVES_PAGE_SIZE}&page=${page}`,
          cacheTtlSec,
        ),
      ),
    );
    for (let i = 0; i < batch.length; i++) {
      const rows = batch[i] ?? [];
      const page = pages[i] ?? first + i;
      allRows.push(...rows);
      if (rows.length < DERIVATIVES_PAGE_SIZE) {
        break paging;
      }
      // CoinGecko returns /derivatives sorted by open interest, descending (verified on the
      // 10 Dec capture: 1499/1499 adjacent pairs). Once a page ends below the OI floor, every
      // later page is smaller still and can never pass the venue filter, so stop paging.
      const lastOi = rows[rows.length - 1]?.open_interest;
      if (typeof lastOi === "number" && lastOi < DERIVATIVES_MIN_OPEN_INTEREST_USD) {
        break paging;
      }
      if (page === DERIVATIVES_MAX_PAGES) {
        truncated = true;
      }
    }
  }

  return {
    data: allRows,
    source: makeSource(endpoint, cacheTtlSec),
    ...(truncated ? { truncated: true } : {}),
  };
}

export async function getDerivativesUnderlyings(): Promise<
  CoingeckoResponse<CoingeckoDerivativeUnderlying[]>
> {
  const endpoint = "/derivatives/underlyings";
  const cacheTtlSec = 60;

  if (isFixtureMode()) {
    const data = readFixtureJson<CoingeckoDerivativeUnderlying[]>(
      "coingecko",
      "derivatives-underlyings.json",
    );
    return {
      data,
      source: makeSource(endpoint, cacheTtlSec),
    };
  }

  const data = await cgFetch<CoingeckoDerivativeUnderlying[]>(
    endpoint,
    cacheTtlSec,
  );
  return {
    data,
    source: makeSource(endpoint, cacheTtlSec),
  };
}

const MARKET_CHART_FIXTURES: Record<string, string> = {
  [COINGECKO_JLP_COIN_ID]: "jlp-market-chart-range.json",
  jlp: "jlp-market-chart-range.json",
  solana: "sol-market-chart-range.json",
  sol: "sol-market-chart-range.json",
  ethereum: "eth-market-chart-range.json",
  eth: "eth-market-chart-range.json",
  bitcoin: "btc-market-chart-range.json",
  btc: "btc-market-chart-range.json",
};

function sliceSeries(
  series: [number, number][],
  fromMs: number,
  toMs: number,
): [number, number][] {
  return series.filter(([ts]) => ts >= fromMs && ts <= toMs);
}

export async function getMarketChartRange(
  coinId: string,
  fromSec: number,
  toSec: number,
): Promise<CoingeckoResponse<CoingeckoMarketChartRange>> {
  const safeCoinId = encodeURIComponent(coinId);
  const endpoint = `/coins/${safeCoinId}/market_chart/range`;
  const cacheTtlSec = 3600;
  const from = Math.floor(fromSec);
  const to = Math.floor(toSec);

  if (isFixtureMode()) {
    const fixtureFile = MARKET_CHART_FIXTURES[coinId];
    if (!fixtureFile) {
      throw new UpstreamError(
        404,
        "coingecko",
        `No market chart fixture for coinId "${coinId}"`,
      );
    }
    const raw = readFixtureJson<CoingeckoMarketChartRange>(
      "coingecko",
      fixtureFile,
    );
    const fromMs = from * 1000;
    const toMs = to * 1000;
    return {
      data: {
        prices: sliceSeries(raw.prices, fromMs, toMs),
        market_caps: sliceSeries(raw.market_caps, fromMs, toMs),
        total_volumes: sliceSeries(raw.total_volumes, fromMs, toMs),
      },
      source: makeSource(endpoint, cacheTtlSec),
    };
  }

  const data = await cgFetch<CoingeckoMarketChartRange>(
    `${endpoint}?vs_currency=usd&from=${from}&to=${to}`,
    cacheTtlSec,
  );
  return {
    data,
    source: makeSource(endpoint, cacheTtlSec),
  };
}

export async function getSimplePrice(
  ids: string[],
): Promise<CoingeckoResponse<CoingeckoSimplePrice>> {
  const endpoint = "/simple/price";
  const cacheTtlSec = 30;

  if (isFixtureMode()) {
    const raw = readFixtureJson<CoingeckoSimplePrice>(
      "coingecko",
      "simple-price.json",
    );
    const filtered: CoingeckoSimplePrice = {};
    for (const id of ids) {
      const entry = raw[id];
      if (entry) {
        filtered[id] = entry;
      }
    }
    return {
      data: filtered,
      source: makeSource(endpoint, cacheTtlSec),
    };
  }

  const joined = encodeURIComponent(ids.join(","));
  const data = await cgFetch<CoingeckoSimplePrice>(
    `${endpoint}?ids=${joined}&vs_currencies=usd&include_last_updated_at=true`,
    cacheTtlSec,
  );
  return {
    data,
    source: makeSource(endpoint, cacheTtlSec),
  };
}

export async function getJlpOnchainPrice(): Promise<
  CoingeckoResponse<CoingeckoOnchainTokenPriceResponse>
> {
  const endpoint = `/onchain/simple/networks/solana/token_price/${JLP_MINT_PUBKEY}`;
  const cacheTtlSec = 30;

  if (isFixtureMode()) {
    const data = readFixtureJson<CoingeckoOnchainTokenPriceResponse>(
      "coingecko",
      "jlp-token-price.json",
    );
    return {
      data,
      source: makeSource(endpoint, cacheTtlSec),
    };
  }

  const data = await cgFetch<CoingeckoOnchainTokenPriceResponse>(
    `${endpoint}?include_market_cap=true&include_24hr_vol=true&include_total_reserve_in_usd=true`,
    cacheTtlSec,
  );
  return {
    data,
    source: makeSource(endpoint, cacheTtlSec),
  };
}

export async function getJlpPools(): Promise<
  CoingeckoResponse<CoingeckoOnchainPoolsResponse>
> {
  const endpoint = `/onchain/networks/solana/tokens/${JLP_MINT_PUBKEY}/pools`;
  const cacheTtlSec = 300;

  if (isFixtureMode()) {
    const data = readFixtureJson<CoingeckoOnchainPoolsResponse>(
      "coingecko",
      "jlp-pools.json",
    );
    return {
      data,
      source: makeSource(endpoint, cacheTtlSec),
    };
  }

  const data = await cgFetch<CoingeckoOnchainPoolsResponse>(
    `${endpoint}?page=1`,
    cacheTtlSec,
  );
  return {
    data,
    source: makeSource(endpoint, cacheTtlSec),
  };
}

export async function getPoolOhlcv(
  poolAddress: string,
  timeframe: "day" | "hour" | "minute",
  aggregate = 1,
  limit = 168,
  beforeTimestamp?: number,
): Promise<CoingeckoResponse<CoingeckoPoolOhlcvResponse>> {
  const safePool = encodeURIComponent(poolAddress);
  const endpoint = `/onchain/networks/solana/pools/${safePool}/ohlcv/${timeframe}`;
  const cacheTtlSec = 300;

  if (isFixtureMode()) {
    const fixtureFile =
      timeframe === "day"
        ? "jlp-pool-ohlcv-day.json"
        : "jlp-pool-ohlcv-hour.json";
    const raw = readFixtureJson<CoingeckoPoolOhlcvResponse>(
      "coingecko",
      fixtureFile,
    );
    let list = raw.data.attributes.ohlcv_list;
    if (beforeTimestamp !== undefined) {
      list = list.filter((candle) => candle[0] <= beforeTimestamp);
    }
    const sliced = list.slice(0, limit);
    return {
      data: {
        ...raw,
        data: {
          ...raw.data,
          attributes: {
            ...raw.data.attributes,
            ohlcv_list: sliced,
          },
        },
      },
      source: makeSource(endpoint, cacheTtlSec),
    };
  }

  const params = new URLSearchParams({
    aggregate: String(aggregate),
    limit: String(limit),
    currency: "usd",
  });
  if (beforeTimestamp !== undefined) {
    params.set("before_timestamp", String(Math.floor(beforeTimestamp)));
  }

  const data = await cgFetch<CoingeckoPoolOhlcvResponse>(
    `${endpoint}?${params.toString()}`,
    cacheTtlSec,
  );
  return {
    data,
    source: makeSource(endpoint, cacheTtlSec),
  };
}

export interface CoingeckoTopHolder {
  rank: number;
  address: string;
  label: string | null;
  amount: string;
  percentage: string;
  value: string;
}

export interface CoingeckoTopHoldersResponse {
  data: {
    id?: string;
    type?: string;
    attributes: {
      last_updated_at?: string;
      holders: CoingeckoTopHolder[];
    };
  };
}

export async function getJlpTopHolders(
  limit = 20,
): Promise<CoingeckoResponse<CoingeckoTopHoldersResponse>> {
  const endpoint = `/onchain/networks/solana/tokens/${JLP_MINT_PUBKEY}/top_holders`;
  const cacheTtlSec = 600;

  if (isFixtureMode()) {
    const raw = readFixtureJson<CoingeckoTopHoldersResponse>(
      "coingecko",
      "jlp-top-holders.json",
    );
    return {
      data: {
        ...raw,
        data: {
          ...raw.data,
          attributes: {
            ...raw.data.attributes,
            holders: raw.data.attributes.holders.slice(0, limit),
          },
        },
      },
      source: makeSource(endpoint, cacheTtlSec),
    };
  }

  const data = await cgFetch<CoingeckoTopHoldersResponse>(
    `${endpoint}?holders=${Math.floor(limit)}`,
    cacheTtlSec,
  );
  return {
    data,
    source: makeSource(endpoint, cacheTtlSec),
  };
}
