import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  getDerivatives,
  getSimplePrice,
  type CoingeckoDerivativeTicker,
} from "../../src/lib/server/coingecko";
import { clearHttpCache, UpstreamError } from "../../src/lib/server/http";

const TEST_KEY = "cg-super-secret-test-key-99999";

function makeTicker(i: number): CoingeckoDerivativeTicker {
  return {
    market: "TestExchange",
    symbol: `SOLUSDT-${i}`,
    index_id: "SOL",
    price: "60.5",
    contract_type: "perpetual",
  };
}

describe("coingecko server client (live mode with stubbed fetch)", () => {
  const prevFixtureMode = process.env.FIXTURE_MODE;
  const prevKey = process.env.COINGECKO_API_KEY;

  beforeEach(() => {
    process.env.FIXTURE_MODE = "0";
    process.env.COINGECKO_API_KEY = TEST_KEY;
    clearHttpCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (prevFixtureMode === undefined) {
      delete process.env.FIXTURE_MODE;
    } else {
      process.env.FIXTURE_MODE = prevFixtureMode;
    }
    if (prevKey === undefined) {
      delete process.env.COINGECKO_API_KEY;
    } else {
      process.env.COINGECKO_API_KEY = prevKey;
    }
  });

  it("sends x-cg-pro-api-key, paginates derivatives until short page, and caches responses", async () => {
    const page1 = Array.from({ length: 250 }, (_, i) => makeTicker(i));
    const page2 = Array.from({ length: 12 }, (_, i) => makeTicker(250 + i));

    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("x-cg-pro-api-key")).toBe(TEST_KEY);

      if (url.includes("page=1")) {
        return new Response(JSON.stringify(page1), { status: 200 });
      }
      if (url.includes("page=2")) {
        return new Response(JSON.stringify(page2), { status: 200 });
      }
      // Pages are fetched in batches of 4; pages past the end are empty.
      return new Response(JSON.stringify([]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = await getDerivatives();
    expect(first.data).toHaveLength(262);
    expect(first.truncated).toBeUndefined();
    expect(first.source.provider).toBe("CoinGecko");
    expect(first.source.endpoint).toBe("/derivatives");
    expect(first.source.cacheTtlSec).toBe(60);
    expect(fetchMock).toHaveBeenCalledTimes(4); // one batch of 4 pages

    // Second call should hit in-memory TTL cache with 0 additional fetches
    const second = await getDerivatives();
    expect(second.data).toHaveLength(262);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("sets truncated: true when pagination hits the 20-page safety cap", async () => {
    const fullPage = Array.from({ length: 250 }, (_, i) => makeTicker(i));
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => new Response(JSON.stringify(fullPage), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await getDerivatives();
    expect(fetchMock).toHaveBeenCalledTimes(20);
    expect(result.data).toHaveLength(20 * 250);
    expect(result.truncated).toBe(true);
  });

  it("stops paging once a full page ends below the open-interest floor", async () => {
    // Page 1 ends at $2M OI (above the $1M floor), page 2 ends at $500k, so paging stops after the
    // first batch of 4 and no second batch (pages 5-8) is requested; rows after page 2 are not kept.
    const page1 = Array.from({ length: 250 }, (_, i) => ({ ...makeTicker(i), open_interest: 2_000_000 + (249 - i) * 1_000 }));
    const page2 = Array.from({ length: 250 }, (_, i) => ({ ...makeTicker(250 + i), open_interest: 500_000 + (249 - i) * 1_000 }));
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("page=1")) return new Response(JSON.stringify(page1), { status: 200 });
      if (url.includes("page=2")) return new Response(JSON.stringify(page2), { status: 200 });
      return new Response(JSON.stringify([]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getDerivatives();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(result.data).toHaveLength(500);
    expect(result.truncated).toBeUndefined();
  });

  it("never leaks the CoinGecko API key in thrown errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: `Unauthorized for key ${TEST_KEY}`,
        }),
        { status: 401, statusText: `Bad key ${TEST_KEY}` },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    let caught: unknown;
    try {
      await getSimplePrice(["solana"]);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(UpstreamError);
    const err = caught as UpstreamError;
    expect(err.status).toBe(401);
    expect(err.upstream).toBe("coingecko");
    expect(err.message).not.toContain(TEST_KEY);
    expect(JSON.stringify(err)).not.toContain(TEST_KEY);
  });
});
