/**
 * Defensive readers for the four route payloads. This module is browser-safe: no Node APIs and no
 * imports from `src/lib/server`; shapes are described locally and validated from `unknown`.
 */

import type { CoinGeckoDerivativeTicker } from "../hedge/funding";
import { LP_FEE_SHARE } from "./formulas";

export type Rec = Record<string, unknown>;
export type Pair = [number, number];

export function asRec(value: unknown): Rec | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Rec)
    : null;
}

export function asArr(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

export function asNum(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function asStr(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Short human reason when a route returned its `{ error, upstream }` body or something unusable. */
export function describeUnavailable(name: string, value: unknown): string {
  const rec = asRec(value);
  const error = rec ? asStr(rec.error) : null;
  const upstream = rec ? asStr(rec.upstream) : null;
  if (error) {
    return `${name} data unavailable${upstream ? ` (upstream: ${upstream})` : ""}: ${error.slice(0, 160)}`;
  }
  return value === null || value === undefined
    ? `${name} data was not provided`
    : `${name} data is malformed`;
}

export function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export interface SourceMeta {
  endpoint: string;
  fetchedAt: string;
}

function parseSources(value: unknown): SourceMeta[] {
  const list = asArr(value) ?? [];
  const out: SourceMeta[] = [];
  for (const item of list) {
    const rec = asRec(item);
    const endpoint = rec ? asStr(rec.endpoint) : null;
    const fetchedAt = rec ? asStr(rec.fetchedAt) : null;
    if (endpoint && fetchedAt) out.push({ endpoint, fetchedAt });
  }
  return out;
}

export function fetchedAtOf(
  sources: readonly SourceMeta[],
  endpointPart: string,
  fallback: string,
): string {
  return sources.find((s) => s.endpoint.includes(endpointPart))?.fetchedAt ?? fallback;
}

// ---------------------------------------------------------------------------------------------
// pool
// ---------------------------------------------------------------------------------------------

export interface ParsedPool {
  mode: "live" | "fixture";
  capturedAt?: string;
  slot: number;
  snapshotCapturedAt?: string;
  poolBytes: Uint8Array;
  custodies: Array<{ mint: string; bytes: Uint8Array }>;
  vaults: Array<{ mint: string; amountRaw: bigint; decimals: number }>;
  jlpSupplyRaw: bigint;
  jlpDecimals: number;
  /** USD per whole token, keyed by mint (CoinGecko /simple/price, stablecoins defaulted to 1). */
  prices: Record<string, number>;
  jupiter: {
    aumUsd: number | null;
    navUsd: number | null;
    aprPct: number | null;
  } | null;
  sources: SourceMeta[];
}

/** Throws when the pool payload is missing or malformed: nothing can be shown without it. */
export function parsePool(value: unknown): ParsedPool {
  const root = asRec(value);
  if (!root) throw new Error(describeUnavailable("pool", value));
  const snapshot = asRec(root.snapshot);
  if (!snapshot) throw new Error(describeUnavailable("pool", value));

  const poolRec = asRec(snapshot.pool);
  const poolB64 = poolRec ? asStr(poolRec.dataBase64) : null;
  const custodyList = asArr(snapshot.custodies);
  const supply = asRec(snapshot.jlpSupply);
  const slot = asNum(snapshot.slot);
  if (!poolB64 || !custodyList || !supply || slot === null) {
    throw new Error("pool payload is missing the pool account, custodies, JLP supply or slot");
  }

  const custodies: ParsedPool["custodies"] = [];
  for (const item of custodyList) {
    const rec = asRec(item);
    const mint = rec ? asStr(rec.mint) : null;
    const b64 = rec ? asStr(rec.dataBase64) : null;
    if (!mint || !b64) throw new Error("pool payload has a malformed custody entry");
    custodies.push({ mint, bytes: decodeBase64(b64) });
  }

  const supplyAmount = asStr(supply.amount);
  const supplyDecimals = asNum(supply.decimals);
  if (supplyAmount === null || supplyDecimals === null) {
    throw new Error("pool payload has a malformed JLP supply");
  }

  const vaults: ParsedPool["vaults"] = [];
  for (const item of asArr(snapshot.vaults) ?? []) {
    const rec = asRec(item);
    const mint = rec ? asStr(rec.mint) : null;
    const amount = rec ? asStr(rec.amount) : null;
    const decimals = rec ? asNum(rec.decimals) : null;
    if (mint && amount && decimals !== null && /^\d+$/.test(amount)) {
      vaults.push({ mint, amountRaw: BigInt(amount), decimals });
    }
  }

  const prices: Record<string, number> = {};
  const priceRec = asRec(root.prices);
  if (priceRec) {
    for (const [mint, price] of Object.entries(priceRec)) {
      const n = asNum(price);
      if (n !== null) prices[mint] = n;
    }
  }

  let jupiter: ParsedPool["jupiter"] = null;
  const jup = asRec(root.jupiter);
  if (jup) {
    const aumRaw = asNum(jup.aumUsd);
    const priceRaw = asNum(jup.jlpPriceUsd);
    jupiter = {
      aumUsd: aumRaw === null ? null : aumRaw / 1e6,
      navUsd: priceRaw === null ? null : priceRaw / 1e6,
      aprPct: asNum(jup.jlpAprPct),
    };
  }

  const capturedAt = asStr(root.capturedAt) ?? undefined;
  const snapshotCapturedAt = asStr(snapshot.capturedAt) ?? undefined;
  return {
    mode: root.mode === "fixture" ? "fixture" : "live",
    ...(capturedAt !== undefined ? { capturedAt } : {}),
    slot,
    ...(snapshotCapturedAt !== undefined ? { snapshotCapturedAt } : {}),
    poolBytes: decodeBase64(poolB64),
    custodies,
    vaults,
    jlpSupplyRaw: BigInt(supplyAmount),
    jlpDecimals: supplyDecimals,
    prices,
    jupiter,
    sources: parseSources(root.sources),
  };
}

// ---------------------------------------------------------------------------------------------
// derivatives
// ---------------------------------------------------------------------------------------------

const UNDERLYING_ID_TO_ASSET: Readonly<Record<string, "SOL" | "ETH" | "BTC">> = {
  solana: "SOL",
  ethereum: "ETH",
  bitcoin: "BTC",
};

export interface ParsedUnderlyingOi {
  openInterestUsd: number;
  oiChange24hPct: number;
}

export interface ParsedDerivatives {
  tickers: CoinGeckoDerivativeTicker[];
  underlyings: Partial<Record<"SOL" | "ETH" | "BTC", ParsedUnderlyingOi>>;
  sources: SourceMeta[];
  truncated: boolean;
}

export function parseDerivatives(value: unknown): ParsedDerivatives | null {
  const root = asRec(value);
  const list = root ? asArr(root.tickers) : null;
  if (!root || !list) return null;
  const tickers: CoinGeckoDerivativeTicker[] = [];
  for (const item of list) {
    const rec = asRec(item);
    if (!rec) continue;
    const market = asStr(rec.market);
    const symbol = asStr(rec.symbol);
    if (!market || !symbol) continue;
    const indexId = asStr(rec.index_id);
    tickers.push({
      market,
      symbol,
      index_id: indexId === null ? null : indexId.toUpperCase(),
      contract_type: asStr(rec.contract_type),
      basis: asNum(rec.basis),
      spread: asNum(rec.spread),
      funding_rate: asNum(rec.funding_rate),
      open_interest: asNum(rec.open_interest),
      volume_24h: asNum(rec.volume_24h),
      last_traded_at: asNum(rec.last_traded_at),
    });
  }
  const underlyings: ParsedDerivatives["underlyings"] = {};
  for (const item of asArr(root.underlyings) ?? []) {
    const rec = asRec(item);
    if (!rec) continue;
    const id = asStr(rec.id)?.toLowerCase();
    const asset = id ? UNDERLYING_ID_TO_ASSET[id] : undefined;
    if (!asset) continue;
    const openInterestUsd = asNum(rec.open_interest);
    const oiChange24hPct = asNum(rec.open_interest_change_percentage_24h);
    if (openInterestUsd === null || openInterestUsd < 0 || oiChange24hPct === null) continue;
    underlyings[asset] = { openInterestUsd, oiChange24hPct };
  }
  return {
    tickers,
    underlyings,
    sources: parseSources(root.sources),
    truncated: root.truncated === true,
  };
}

// ---------------------------------------------------------------------------------------------
// history
// ---------------------------------------------------------------------------------------------

export interface ParsedHistory {
  jlpPrices: Pair[];
  jlpMarketCaps: Pair[];
  solPrices: Pair[];
  ethPrices: Pair[];
  btcPrices: Pair[];
  /** `[unixSec, usd]` LP revenue per day. */
  lpRevenue: Pair[];
  /** `supply_side` = a DeFiLlama LP series was supplied; `fees_share` = derived as `LP_FEE_SHARE × total fees`. */
  lpSource: "supply_side" | "fees_share";
  sources: SourceMeta[];
}

function parsePairs(value: unknown): Pair[] | null {
  const list = asArr(value);
  if (!list) return null;
  const out: Pair[] = [];
  for (const item of list) {
    const pair = asArr(item);
    const a = pair ? asNum(pair[0]) : null;
    const b = pair ? asNum(pair[1]) : null;
    if (a !== null && b !== null) out.push([a, b]);
  }
  return out;
}

function parseSeries(value: unknown, key: "prices" | "market_caps"): Pair[] | null {
  const rec = asRec(value);
  return rec ? parsePairs(rec[key]) : null;
}

/**
 * The history route currently returns DeFiLlama TOTAL fees in `fees`. If the payload carries an LP series
 * (`lpRevenue` or `supplySideRevenue`, `[unixSec, usd][]`) it is used as is; otherwise LP revenue is derived
 * as `LP_FEE_SHARE × fees` and the caller reports that in `meta.warnings`.
 */
export function parseHistory(value: unknown): ParsedHistory | null {
  const root = asRec(value);
  if (!root) return null;
  const jlpPrices = parseSeries(root.jlp, "prices");
  const jlpMarketCaps = parseSeries(root.jlp, "market_caps");
  const solPrices = parseSeries(root.sol, "prices");
  const ethPrices = parseSeries(root.eth, "prices");
  const btcPrices = parseSeries(root.btc, "prices");
  if (!jlpPrices || !jlpMarketCaps || !solPrices || !ethPrices || !btcPrices) return null;

  const supplySide = parsePairs(root.lpRevenue) ?? parsePairs(root.supplySideRevenue);
  const fees = parsePairs(root.fees);
  let lpRevenue: Pair[];
  let lpSource: ParsedHistory["lpSource"];
  if (supplySide && supplySide.length > 0) {
    lpRevenue = supplySide;
    lpSource = "supply_side";
  } else if (fees && fees.length > 0) {
    lpRevenue = fees.map(([ts, v]): Pair => [ts, v * LP_FEE_SHARE]);
    lpSource = "fees_share";
  } else {
    return null;
  }

  return {
    jlpPrices,
    jlpMarketCaps,
    solPrices,
    ethPrices,
    btcPrices,
    lpRevenue,
    lpSource,
    sources: parseSources(root.sources),
  };
}

// ---------------------------------------------------------------------------------------------
// jlp (CoinGecko onchain)
// ---------------------------------------------------------------------------------------------

export interface ParsedJlpPool {
  address: string;
  name: string;
  dex: string;
  reserveUsd: number;
  volume24hUsd: number;
}

export interface ParsedJlpCandle {
  t: string;
  close: number;
}

export interface ParsedJlp {
  dexPriceUsd: number;
  pools: ParsedJlpPool[];
  candles: ParsedJlpCandle[];
  sources: SourceMeta[];
}

export function parseJlp(value: unknown, jlpMint: string): ParsedJlp | null {
  const root = asRec(value);
  const onchain = root ? asRec(root.onchainPrice) : null;
  const prices = onchain ? asRec(onchain.token_prices) : null;
  const price = prices ? asNum(prices[jlpMint]) : null;
  if (!root || price === null || price <= 0) return null;

  const pools: ParsedJlpPool[] = [];
  for (const item of asArr(root.pools) ?? []) {
    const rec = asRec(item);
    if (!rec) continue;
    const address = asStr(rec.address);
    const name = asStr(rec.name);
    const reserveUsd = asNum(rec.reserve_usd);
    if (!address || !name || reserveUsd === null || reserveUsd < 0) continue;
    const volume24hUsd = Math.max(0, asNum(rec.volume_24h) ?? 0);
    pools.push({
      address,
      name,
      dex: asStr(rec.dex) ?? "",
      reserveUsd,
      volume24hUsd,
    });
  }
  pools.sort((a, b) => b.reserveUsd - a.reserveUsd);
  const topPools = pools.slice(0, 5);

  const rawCandles: Array<{ ts: number; close: number }> = [];
  for (const item of asArr(root.ohlcv) ?? []) {
    const arr = asArr(item);
    if (!arr || arr.length < 5) continue;
    const tsRaw = asNum(arr[0]);
    const close = asNum(arr[4]);
    if (tsRaw === null || tsRaw <= 0 || close === null || close <= 0) continue;
    const tsMs = tsRaw >= 1e12 ? tsRaw : tsRaw * 1000;
    rawCandles.push({ ts: tsMs, close });
  }
  rawCandles.sort((a, b) => a.ts - b.ts);
  const candles: ParsedJlpCandle[] = rawCandles.map((c) => ({
    t: new Date(c.ts).toISOString(),
    close: c.close,
  }));

  return {
    dexPriceUsd: price,
    pools: topPools,
    candles,
    sources: parseSources(root.sources),
  };
}

// ---------------------------------------------------------------------------------------------
// funding history (Hyperliquid daily)
// ---------------------------------------------------------------------------------------------

export interface ParsedFunding {
  venue: string;
  from: string;
  through: string;
  days: Record<"SOL" | "ETH" | "BTC", Record<string, number>>;
  topUpFailed: boolean;
  sources: SourceMeta[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseFundingAsset(value: unknown): Record<string, number> | null {
  const rec = asRec(value);
  if (!rec) return null;
  const out: Record<string, number> = {};
  let count = 0;
  for (const [date, raw] of Object.entries(rec)) {
    if (!DATE_RE.test(date)) continue;
    const rate = asNum(raw);
    if (rate === null) continue;
    out[date] = rate;
    count += 1;
  }
  return count > 0 ? out : null;
}

export function parseFunding(value: unknown): ParsedFunding | null {
  const root = asRec(value);
  const daysRec = root ? asRec(root.days) : null;
  if (!root || !daysRec) return null;

  const sol = parseFundingAsset(daysRec.SOL);
  const eth = parseFundingAsset(daysRec.ETH);
  const btc = parseFundingAsset(daysRec.BTC);
  if (!sol || !eth || !btc) return null;

  const commonDates = Object.keys(sol)
    .filter((d) => Object.prototype.hasOwnProperty.call(eth, d) && Object.prototype.hasOwnProperty.call(btc, d))
    .sort();
  if (commonDates.length === 0) return null;

  return {
    venue: asStr(root.venue) ?? "Hyperliquid",
    from: commonDates[0]!,
    through: commonDates[commonDates.length - 1]!,
    days: { SOL: sol, ETH: eth, BTC: btc },
    topUpFailed: root.topUpFailed === true,
    sources: parseSources(root.sources),
  };
}
