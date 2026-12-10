import "server-only";

import type { SourceInfo } from "./coingecko";
import { FIXTURE_CAPTURED_AT, isFixtureMode } from "./env";
import { readFixtureJson } from "./fixtures";
import { fetchJson } from "./http";

const DEFILLAMA_BASE_URL = "https://api.llama.fi";
const CACHE_TTL_SEC = 6 * 60 * 60; // 6 hours

export type DefiLlamaDataType =
  | "dailyFees"
  | "dailySupplySideRevenue"
  | "dailyRevenue";

export interface DefiLlamaDailyResponse {
  totalDataChart: [number, number][];
  [key: string]: unknown;
}

export interface DefiLlamaResult {
  data: DefiLlamaDailyResponse;
  source: SourceInfo;
}

const FIXTURE_FILES: Record<DefiLlamaDataType, string> = {
  dailyFees: "defillama-jupiter-perps-fees.json",
  dailySupplySideRevenue: "defillama-jupiter-perps-supply-side-revenue.json",
  dailyRevenue: "defillama-jupiter-perps-revenue.json",
};

export async function getJupiterPerpsDaily(
  dataType: DefiLlamaDataType,
): Promise<DefiLlamaResult> {
  const endpoint = `/summary/fees/jupiter-perpetual-exchange?dataType=${dataType}`;
  const source: SourceInfo = {
    provider: "DeFiLlama",
    endpoint,
    fetchedAt: isFixtureMode() ? FIXTURE_CAPTURED_AT : new Date().toISOString(),
    cacheTtlSec: CACHE_TTL_SEC,
  };

  if (isFixtureMode()) {
    const data = readFixtureJson<DefiLlamaDailyResponse>(
      "external",
      FIXTURE_FILES[dataType],
    );
    return { data, source };
  }

  const data = await fetchJson<DefiLlamaDailyResponse>(
    `${DEFILLAMA_BASE_URL}${endpoint}`,
    {
      method: "GET",
      headers: {
        accept: "application/json",
      },
    },
    {
      ttlMs: CACHE_TTL_SEC * 1000,
      upstream: "defillama",
    },
  );

  return { data, source };
}
