import "server-only";

import type { SourceInfo } from "./coingecko";
import { FIXTURE_CAPTURED_AT, isFixtureMode } from "./env";
import { readFixtureJson } from "./fixtures";
import { fetchJson } from "./http";

const JUPITER_JLP_INFO_URL = "https://perps-api.jup.ag/v1/jlp-info";
const CACHE_TTL_SEC = 30;

export interface JupiterJlpInfo {
  aumUsd: string;
  aumUsdFormatted: string;
  aumLimitUsd: string;
  aumLimitUsdFormatted: string;
  jlpPriceUsd: string;
  jlpPriceUsdFormatted: string;
  jlpTotalSupply: string;
  jlpTotalSupplyFormatted: string;
  jlpAprBps: string;
  jlpAprPct: string;
  jlpApyBps: string;
  jlpApyPct: string;
  jlpAprLastUpdatedTimestamp: string;
  jlpRealizedFeeUsd: string;
  custodies: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface JupiterJlpInfoResponse {
  data: JupiterJlpInfo;
  source: SourceInfo;
}

export async function getJlpInfo(): Promise<JupiterJlpInfoResponse> {
  const source: SourceInfo = {
    provider: "Jupiter",
    endpoint: "/v1/jlp-info",
    fetchedAt: isFixtureMode() ? FIXTURE_CAPTURED_AT : new Date().toISOString(),
    cacheTtlSec: CACHE_TTL_SEC,
  };

  if (isFixtureMode()) {
    const data = readFixtureJson<JupiterJlpInfo>(
      "mainnet",
      "jupiter-jlp-info.json",
    );
    return { data, source };
  }

  const data = await fetchJson<JupiterJlpInfo>(
    JUPITER_JLP_INFO_URL,
    {
      method: "GET",
      headers: {
        accept: "application/json",
      },
    },
    {
      ttlMs: CACHE_TTL_SEC * 1000,
      upstream: "jupiter",
    },
  );

  return { data, source };
}
