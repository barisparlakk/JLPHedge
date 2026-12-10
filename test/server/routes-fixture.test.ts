import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { GET as getHealth } from "../../src/app/api/health/route";
import { GET as getDerivativesRoute } from "../../src/app/api/market/derivatives/route";
import { GET as getFundingHistoryRoute } from "../../src/app/api/market/funding-history/route";
import { GET as getHistoryRoute } from "../../src/app/api/market/history/route";
import { GET as getMarketJlpRoute } from "../../src/app/api/market/jlp/route";
import { GET as getPoolRoute } from "../../src/app/api/pool/route";
import { POST as postRpcRoute } from "../../src/app/api/rpc/[cluster]/route";
import { GET as getWalletJlpRoute } from "../../src/app/api/wallet/[address]/jlp/route";
import { COINGECKO_ATTRIBUTION } from "../../src/lib/server/attribution";
import { FIXTURE_CAPTURED_AT } from "../../src/lib/server/env";
import { clearHttpCache } from "../../src/lib/server/http";
import { clearSolanaSnapshotCache } from "../../src/lib/server/solana";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const VALID_SOLANA_ADDRESS = "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq";

describe("route handlers in FIXTURE_MODE=1", () => {
  const prevFixtureMode = process.env.FIXTURE_MODE;

  beforeEach(() => {
    process.env.FIXTURE_MODE = "1";
    clearHttpCache();
    clearSolanaSnapshotCache();
  });

  afterEach(() => {
    if (prevFixtureMode === undefined) {
      delete process.env.FIXTURE_MODE;
    } else {
      process.env.FIXTURE_MODE = prevFixtureMode;
    }
  });

  it("GET /api/health returns ok, fixtureMode, hasCoingeckoKey, mode, and capturedAt", async () => {
    const res = await getHealth();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.fixtureMode).toBe(true);
    expect(typeof body.hasCoingeckoKey).toBe("boolean");
    expect(body.mode).toBe("fixture");
    expect(body.capturedAt).toBe(FIXTURE_CAPTURED_AT);
  });

  it("GET /api/pool returns snapshot, jupiter, mint-keyed prices including SOL, sources, and CG attribution", async () => {
    const res = await getPoolRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=10");

    const body = (await res.json()) as {
      mode: string;
      capturedAt: string;
      snapshot: { slot: number; pool: { custodies: string[] }; custodies: unknown[] };
      jupiter: { aumUsd: string } | null;
      prices: Record<string, number>;
      sources: Array<{ provider: string; endpoint: string }>;
      attribution: typeof COINGECKO_ATTRIBUTION;
    };

    expect(body.mode).toBe("fixture");
    expect(body.capturedAt).toBe(FIXTURE_CAPTURED_AT);
    expect(body.snapshot.slot).toBe(479722574);
    expect(body.snapshot.pool.custodies.length).toBeGreaterThanOrEqual(5);
    expect(body.jupiter).not.toBeNull();
    expect(body.jupiter?.aumUsd).toBeTruthy();
    expect(body.prices[SOL_MINT]).toBeGreaterThan(0);
    expect(Object.keys(body.prices).length).toBeGreaterThanOrEqual(5);
    expect(body.sources.length).toBe(3);
    expect(body.attribution).toEqual(COINGECKO_ATTRIBUTION);
  });

  it("GET /api/market/derivatives filters tickers to SOL/ETH/BTC perpetuals only", async () => {
    const res = await getDerivativesRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=60");

    const body = (await res.json()) as {
      mode: string;
      capturedAt: string;
      tickers: Array<{ contract_type: string; index_id: string }>;
      underlyings: unknown[];
      sources: unknown[];
      attribution: typeof COINGECKO_ATTRIBUTION;
    };

    expect(body.mode).toBe("fixture");
    expect(body.capturedAt).toBe(FIXTURE_CAPTURED_AT);
    expect(body.tickers.length).toBeGreaterThan(0);
    for (const ticker of body.tickers) {
      expect(ticker.contract_type).toBe("perpetual");
      expect(["SOL", "ETH", "BTC"]).toContain(ticker.index_id.toUpperCase());
    }
    expect(body.underlyings.length).toBeGreaterThan(0);
    expect(body.sources.length).toBe(2);
    expect(body.attribution).toEqual(COINGECKO_ATTRIBUTION);
  });

  it("GET /api/market/history returns sliced ranges for days=365, 730, all and rejects invalid days", async () => {
    const res365 = await getHistoryRoute(
      new Request("http://localhost/api/market/history?days=365"),
    );
    expect(res365.status).toBe(200);
    expect(res365.headers.get("cache-control")).toContain("s-maxage=3600");

    const body365 = (await res365.json()) as {
      mode: string;
      capturedAt: string;
      days: string;
      jlp: { prices: [number, number][]; market_caps: [number, number][] };
      sol: { prices: [number, number][]; market_caps: [number, number][] };
      eth: { prices: [number, number][]; market_caps: [number, number][] };
      btc: { prices: [number, number][]; market_caps: [number, number][] };
      fees: [number, number][];
      lpRevenue: [number, number][];
      sources: unknown[];
      attribution: typeof COINGECKO_ATTRIBUTION;
    };

    expect(body365.mode).toBe("fixture");
    expect(body365.capturedAt).toBe(FIXTURE_CAPTURED_AT);
    expect(body365.days).toBe("365");
    expect(body365.jlp.prices.length).toBeGreaterThan(300);
    expect(body365.jlp.market_caps.length).toBeGreaterThan(300);
    expect(body365.sol.prices.length).toBeGreaterThan(300);
    expect(body365.eth.prices.length).toBeGreaterThan(300);
    expect(body365.btc.prices.length).toBeGreaterThan(300);
    expect(body365.fees.length).toBeGreaterThan(300);
    expect(body365.lpRevenue.length).toBeGreaterThan(300);
    expect(body365.sources.length).toBe(6);
    expect(body365.attribution).toEqual(COINGECKO_ATTRIBUTION);

    const resAll = await getHistoryRoute(
      new Request("http://localhost/api/market/history?days=all"),
    );
    expect(resAll.status).toBe(200);
    const bodyAll = (await resAll.json()) as typeof body365;
    expect(bodyAll.jlp.prices.length).toBeGreaterThan(body365.jlp.prices.length);

    const resBad = await getHistoryRoute(
      new Request("http://localhost/api/market/history?days=99"),
    );
    expect(resBad.status).toBe(400);
  });

  it("GET /api/market/jlp returns onchainPrice, top 5 pools, and 168 hourly OHLCV candles", async () => {
    const res = await getMarketJlpRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=30");

    const body = (await res.json()) as {
      mode: string;
      capturedAt: string;
      onchainPrice: { token_prices: Record<string, string> };
      pools: Array<{
        address: string;
        name: string;
        dex: string;
        reserve_usd: number;
        volume_24h: number;
        created_at: string | null;
      }>;
      ohlcv: number[][];
      sources: unknown[];
      attribution: typeof COINGECKO_ATTRIBUTION;
    };

    expect(body.mode).toBe("fixture");
    expect(body.capturedAt).toBe(FIXTURE_CAPTURED_AT);
    expect(body.onchainPrice.token_prices).toBeDefined();
    expect(body.pools).toHaveLength(5);
    expect(body.pools[0]!.reserve_usd).toBeGreaterThanOrEqual(
      body.pools[1]!.reserve_usd,
    );
    expect(body.ohlcv).toHaveLength(168);
    expect(body.sources.length).toBe(3);
    expect(body.attribution).toEqual(COINGECKO_ATTRIBUTION);
  });

  it("GET /api/market/funding-history returns 610 days of SOL/ETH/BTC daily Hyperliquid funding", async () => {
    const res = await getFundingHistoryRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=21600");

    const body = (await res.json()) as {
      mode: string;
      capturedAt: string;
      venue: string;
      from: string;
      through: string;
      days: Record<"SOL" | "ETH" | "BTC", Record<string, number>>;
      topUpFailed?: boolean;
      sources: Array<{ provider: string; endpoint: string }>;
    };

    expect(body.mode).toBe("fixture");
    expect(body.capturedAt).toBe(FIXTURE_CAPTURED_AT);
    expect(body.venue).toBe("Hyperliquid");
    expect(body.from).toBe("2025-04-09");
    expect(body.through).toBe("2026-12-09");
    expect(body.topUpFailed).toBeUndefined();
    expect(Object.keys(body.days.SOL)).toHaveLength(610);
    expect(Object.keys(body.days.ETH)).toHaveLength(610);
    expect(Object.keys(body.days.BTC)).toHaveLength(610);
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0]!.provider).toBe("Hyperliquid");
  });

  it("GET /api/wallet/[address]/jlp returns fixture balance for valid address and 400 for invalid address", async () => {
    const validRes = await getWalletJlpRoute(
      new Request(`http://localhost/api/wallet/${VALID_SOLANA_ADDRESS}/jlp`),
      { params: Promise.resolve({ address: VALID_SOLANA_ADDRESS }) },
    );
    expect(validRes.status).toBe(200);
    const validBody = (await validRes.json()) as {
      mode: string;
      capturedAt: string;
      owner: string;
      amountRaw: string;
      decimals: number;
      uiAmount: number;
    };
    expect(validBody).toEqual({
      mode: "fixture",
      capturedAt: FIXTURE_CAPTURED_AT,
      owner: VALID_SOLANA_ADDRESS,
      amountRaw: "12345678901",
      decimals: 6,
      uiAmount: 12345.678901,
    });

    const invalidRes = await getWalletJlpRoute(
      new Request("http://localhost/api/wallet/not-a-valid-address/jlp"),
      { params: Promise.resolve({ address: "not-a-valid-address" }) },
    );
    expect(invalidRes.status).toBe(400);
  });

  it("POST /api/rpc/mainnet returns snapshot slot in fixture mode", async () => {
    const res = await postRpcRoute(
      new Request("http://localhost/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot" }),
      }),
      { params: Promise.resolve({ cluster: "mainnet" }) },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      jsonrpc: string;
      id: number;
      result: number;
      mode: string;
      capturedAt: string;
    };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.result).toBe(479722574);
    expect(body.mode).toBe("fixture");
    expect(body.capturedAt).toBe(FIXTURE_CAPTURED_AT);
  });
});
