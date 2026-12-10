import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { GET as getFundingHistoryRoute } from "../../src/app/api/market/funding-history/route";
import { clearHttpCache } from "../../src/lib/server/http";
import { getHyperliquidFundingHistory } from "../../src/lib/server/hyperliquid";

function makeHourlyRows(
  coin: string,
  day: string,
  hoursCount: number,
  hourlyRate: number,
): Array<{ coin: string; fundingRate: string; time: number }> {
  const base = Date.parse(`${day}T00:00:00.000Z`);
  return Array.from({ length: hoursCount }, (_, h) => ({
    coin,
    fundingRate: String(hourlyRate),
    time: base + h * 3_600_000,
  }));
}

describe("Hyperliquid funding history live top-up", () => {
  const prevFixtureMode = process.env.FIXTURE_MODE;

  beforeEach(() => {
    process.env.FIXTURE_MODE = "0";
    clearHttpCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (prevFixtureMode === undefined) {
      delete process.env.FIXTURE_MODE;
    } else {
      process.env.FIXTURE_MODE = prevFixtureMode;
    }
  });

  it("tops up only complete 24-hour UTC days and pages 500 rows at a time", async () => {
    // Captured file ends 2026-12-09. Pretend "now" is 2027-01-03 (24 full days to top up: 576 hours > 500 rows per coin).
    const nowMs = Date.parse("2027-01-03T12:00:00.000Z");

    const allDays: string[] = [];
    for (let d = Date.parse("2026-12-10T00:00:00.000Z"); d <= Date.parse("2027-01-01T00:00:00.000Z"); d += 86_400_000) {
      allDays.push(new Date(d).toISOString().slice(0, 10));
    }
    // 2027-01-02 only has 12 hours (incomplete) and must be excluded.
    const buildSeries = (coin: string, hourlyRate: number) => [
      ...allDays.flatMap((day) => makeHourlyRows(coin, day, 24, hourlyRate)),
      ...makeHourlyRows(coin, "2027-01-02", 12, hourlyRate),
    ];

    const byCoin: Record<string, Array<{ coin: string; fundingRate: string; time: number }>> = {
      SOL: buildSeries("SOL", 0.00001),
      ETH: buildSeries("ETH", 0.00002),
      BTC: buildSeries("BTC", 0.00003),
    };

    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const req = JSON.parse(String(init?.body)) as {
        type: string;
        coin: string;
        startTime: number;
        endTime: number;
      };
      expect(req.type).toBe("fundingHistory");
      const rows = (byCoin[req.coin] ?? [])
        .filter((r) => r.time >= req.startTime && r.time <= req.endTime)
        .slice(0, 500);
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await getHyperliquidFundingHistory(nowMs);
    expect(res.topUpFailed).toBe(false);
    expect(res.from).toBe("2025-04-09");
    expect(res.through).toBe("2027-01-01");
    // 2 pages per coin (500 + remaining) = 6 calls
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(res.days.SOL["2026-12-10"]).toBeCloseTo(24 * 0.00001, 10);
    expect(res.days.ETH["2027-01-01"]).toBeCloseTo(24 * 0.00002, 10);
    expect(res.days.BTC["2027-01-01"]).toBeCloseTo(24 * 0.00003, 10);
    // Incomplete 12-hour day is NOT added
    expect(res.days.SOL["2027-01-02"]).toBeUndefined();
    expect(res.days.ETH["2027-01-02"]).toBeUndefined();
    expect(res.days.BTC["2027-01-02"]).toBeUndefined();
  });

  it("returns captured data with topUpFailed=true and true through date when top-up fails", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("upstream unavailable", { status: 503 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const nowMs = Date.parse("2026-12-15T12:00:00.000Z");
    const res = await getHyperliquidFundingHistory(nowMs);
    expect(res.topUpFailed).toBe(true);
    expect(res.from).toBe("2025-04-09");
    expect(res.through).toBe("2026-12-09");
    expect(Object.keys(res.days.SOL)).toHaveLength(610);
    expect(res.days.SOL["2026-12-10"]).toBeUndefined();
  });

  it("route returns 200 with topUpFailed=true when live top-up fails", async () => {
    const dateNowSpy = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.parse("2026-12-15T12:00:00.000Z"));
    try {
      const fetchMock = vi.fn().mockRejectedValue(new Error("network down"));
      vi.stubGlobal("fetch", fetchMock);

      const res = await getFundingHistoryRoute();
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        mode: string;
        through: string;
        topUpFailed?: boolean;
        days: Record<"SOL" | "ETH" | "BTC", Record<string, number>>;
      };
      expect(body.mode).toBe("live");
      expect(body.through).toBe("2026-12-09");
      expect(body.topUpFailed).toBe(true);
      expect(Object.keys(body.days.SOL)).toHaveLength(610);
    } finally {
      dateNowSpy.mockRestore();
    }
  });
});
