import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { GET } from "../../src/app/api/market/jlp/holders/route";
import { COINGECKO_ATTRIBUTION } from "../../src/lib/server/attribution";
import { FIXTURE_CAPTURED_AT } from "../../src/lib/server/env";
import { clearHttpCache } from "../../src/lib/server/http";

describe("GET /api/market/jlp/holders in FIXTURE_MODE=1", () => {
  const prev = process.env.FIXTURE_MODE;
  beforeEach(() => {
    process.env.FIXTURE_MODE = "1";
    clearHttpCache();
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.FIXTURE_MODE;
    else process.env.FIXTURE_MODE = prev;
  });

  it("returns 20 parsed holders sorted by rank with attribution", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      mode: string;
      capturedAt?: string;
      holders: Array<{ rank: number; address: string; label: string | null; jlp: number; valueUsd: number; sharePct: number }>;
      sources: Array<Record<string, unknown>>;
    };
    expect(body.mode).toBe("fixture");
    expect(body.capturedAt).toBe(FIXTURE_CAPTURED_AT);
    expect(body.holders).toHaveLength(20);
    expect(body.holders.map((h) => h.rank)).toEqual(body.holders.map((_, i) => i + 1));
    const first = body.holders[0]!;
    expect(first.jlp).toBeCloseTo(79430400.455187, 3);
    expect(first.sharePct).toBeCloseTo(44.6178, 4);
    expect(first.valueUsd).toBeCloseTo(263019418.23, 2);
    for (const h of body.holders) {
      expect(typeof h.jlp).toBe("number");
      expect(Number.isFinite(h.valueUsd)).toBe(true);
      expect(h.address.length).toBeGreaterThan(30);
    }
    expect(body.sources).toContainEqual({ ...COINGECKO_ATTRIBUTION });
    expect(body.sources.some((s) => s.provider === "CoinGecko")).toBe(true);
  });
});
