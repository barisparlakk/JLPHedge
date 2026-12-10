import "server-only";

import type { SourceInfo } from "./coingecko";
import { FIXTURE_CAPTURED_AT, isFixtureMode } from "./env";
import { readFixtureJson } from "./fixtures";
import { fetchJson } from "./http";

const HYPERLIQUID_INFO_URL = "https://api.hyperliquid.xyz/info";
const CACHE_TTL_SEC = 6 * 60 * 60; // 6 hours
const PAGE_LIMIT = 500;
const MAX_PAGES = 100;
const MS_PER_DAY = 86_400_000;
const ASSETS = ["SOL", "ETH", "BTC"] as const;

export type FundingAsset = (typeof ASSETS)[number];

export interface HyperliquidDailyFundingFixture {
  venue: string;
  capturedAt: string;
  from: string;
  through: string;
  days: Record<FundingAsset, Record<string, number>>;
}

export interface HyperliquidFundingRow {
  coin?: string;
  fundingRate?: string | number;
  time?: number;
}

export interface HyperliquidFundingHistoryResult {
  venue: string;
  from: string;
  through: string;
  days: Record<FundingAsset, Record<string, number>>;
  topUpFailed: boolean;
  source: SourceInfo;
}

function addUtcDays(dateStr: string, deltaDays: number): string {
  const ms = Date.parse(`${dateStr}T00:00:00.000Z`);
  return new Date(ms + deltaDays * MS_PER_DAY).toISOString().slice(0, 10);
}

function utcDayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function yesterdayUtc(nowMs: number): string {
  const today = utcDayOf(nowMs);
  return addUtcDays(today, -1);
}

function commonRange(
  days: Record<FundingAsset, Record<string, number>>,
  fallbackFrom: string,
  fallbackThrough: string,
): { from: string; through: string } {
  let from: string | null = null;
  let through: string | null = null;
  for (const asset of ASSETS) {
    const dates = Object.keys(days[asset]).sort();
    if (dates.length === 0) {
      return { from: fallbackFrom, through: fallbackThrough };
    }
    const first = dates[0]!;
    const last = dates[dates.length - 1]!;
    if (from === null || first > from) from = first;
    if (through === null || last < through) through = last;
  }
  return {
    from: from ?? fallbackFrom,
    through: through ?? fallbackThrough,
  };
}

/**
 * Fetches hourly Hyperliquid funding rates for one coin over `[startTime, endTime]`,
 * paging 500 rows at a time, and aggregates them into complete 24-hour UTC days.
 */
async function fetchTopUpCoin(
  coin: FundingAsset,
  firstDay: string,
  lastDay: string,
): Promise<Record<string, number>> {
  const startTime = Date.parse(`${firstDay}T00:00:00.000Z`);
  const endTime = Date.parse(`${addUtcDays(lastDay, 1)}T00:00:00.000Z`) - 1;
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime > endTime) {
    return {};
  }

  const byDayHour = new Map<string, Map<number, number>>();
  let cursor = startTime;

  for (let page = 0; page < MAX_PAGES && cursor <= endTime; page++) {
    const rows = await fetchJson<HyperliquidFundingRow[]>(
      HYPERLIQUID_INFO_URL,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          type: "fundingHistory",
          coin,
          startTime: cursor,
          endTime,
        }),
      },
      {
        ttlMs: CACHE_TTL_SEC * 1000,
        upstream: "hyperliquid",
      },
    );

    if (!Array.isArray(rows) || rows.length === 0) {
      break;
    }

    let maxTime = -1;
    for (const row of rows) {
      const time = typeof row.time === "number" ? row.time : Number(row.time);
      const rate =
        typeof row.fundingRate === "number"
          ? row.fundingRate
          : Number(row.fundingRate);
      if (!Number.isFinite(time) || !Number.isFinite(rate)) continue;
      if (time > maxTime) maxTime = time;
      if (time < startTime || time > endTime) continue;

      const day = utcDayOf(time);
      if (day < firstDay || day > lastDay) continue;
      const hour = new Date(time).getUTCHours();

      let hourMap = byDayHour.get(day);
      if (!hourMap) {
        hourMap = new Map<number, number>();
        byDayHour.set(day, hourMap);
      }
      hourMap.set(hour, rate);
    }

    if (rows.length < PAGE_LIMIT || maxTime < cursor) {
      break;
    }
    cursor = maxTime + 1;
  }

  const completed: Record<string, number> = {};
  for (const [day, hourMap] of byDayHour.entries()) {
    if (hourMap.size !== 24) continue;
    let sum = 0;
    for (const rate of hourMap.values()) {
      sum += rate;
    }
    completed[day] = Number(sum.toFixed(10));
  }
  return completed;
}

export async function getHyperliquidFundingHistory(
  nowMs: number = Date.now(),
): Promise<HyperliquidFundingHistoryResult> {
  const fixture = readFixtureJson<HyperliquidDailyFundingFixture>(
    "external",
    "hyperliquid-funding-daily.json",
  );

  const source: SourceInfo = {
    provider: "Hyperliquid",
    endpoint: "/info (fundingHistory)",
    fetchedAt: isFixtureMode() ? FIXTURE_CAPTURED_AT : new Date(nowMs).toISOString(),
    cacheTtlSec: CACHE_TTL_SEC,
  };

  const baseDays: Record<FundingAsset, Record<string, number>> = {
    SOL: { ...fixture.days.SOL },
    ETH: { ...fixture.days.ETH },
    BTC: { ...fixture.days.BTC },
  };

  if (isFixtureMode()) {
    const range = commonRange(baseDays, fixture.from, fixture.through);
    return {
      venue: fixture.venue,
      from: range.from,
      through: range.through,
      days: baseDays,
      topUpFailed: false,
      source,
    };
  }

  const nextDay = addUtcDays(fixture.through, 1);
  const targetThrough = yesterdayUtc(nowMs);

  if (nextDay > targetThrough) {
    const range = commonRange(baseDays, fixture.from, fixture.through);
    return {
      venue: fixture.venue,
      from: range.from,
      through: range.through,
      days: baseDays,
      topUpFailed: false,
      source,
    };
  }

  try {
    const [solExtra, ethExtra, btcExtra] = await Promise.all([
      fetchTopUpCoin("SOL", nextDay, targetThrough),
      fetchTopUpCoin("ETH", nextDay, targetThrough),
      fetchTopUpCoin("BTC", nextDay, targetThrough),
    ]);

    const merged: Record<FundingAsset, Record<string, number>> = {
      SOL: { ...baseDays.SOL, ...solExtra },
      ETH: { ...baseDays.ETH, ...ethExtra },
      BTC: { ...baseDays.BTC, ...btcExtra },
    };
    const range = commonRange(merged, fixture.from, fixture.through);

    return {
      venue: fixture.venue,
      from: range.from,
      through: range.through,
      days: merged,
      topUpFailed: false,
      source,
    };
  } catch {
    const range = commonRange(baseDays, fixture.from, fixture.through);
    return {
      venue: fixture.venue,
      from: range.from,
      through: range.through,
      days: baseDays,
      topUpFailed: true,
      source,
    };
  }
}
