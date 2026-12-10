import { COINGECKO_ATTRIBUTION } from "../../../../lib/server/attribution";
import {
  COINGECKO_JLP_COIN_ID,
  getMarketChartRange,
} from "../../../../lib/server/coingecko";
import { getJupiterPerpsDaily } from "../../../../lib/server/defillama";
import { FIXTURE_CAPTURED_AT, isFixtureMode } from "../../../../lib/server/env";
import { errorResponse, jsonWithCache } from "../../../../lib/server/route-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_SEC = 3600;
const ALL_START_SEC = Math.floor(Date.UTC(2024, 0, 1) / 1000);
const SECONDS_PER_DAY = 86_400;

type DaysParam = "365" | "730" | "all";

function parseDaysParam(raw: string | null): DaysParam | null {
  if (raw === null || raw === "") {
    return "365";
  }
  if (raw === "365" || raw === "730" || raw === "all") {
    return raw;
  }
  return null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const days = parseDaysParam(url.searchParams.get("days"));

  if (days === null) {
    return jsonWithCache(
      {
        error: 'Invalid "days" query parameter. Expected one of: 365, 730, all.',
      },
      0,
      400,
    );
  }

  const toSec = isFixtureMode()
    ? Math.floor(Date.parse(FIXTURE_CAPTURED_AT) / 1000)
    : Math.floor(Date.now() / 1000);

  const fromSec =
    days === "all"
      ? ALL_START_SEC
      : toSec - Number(days) * SECONDS_PER_DAY;

  try {
    const [jlpRes, solRes, ethRes, btcRes, feesRes, lpRes] = await Promise.all([
      getMarketChartRange(COINGECKO_JLP_COIN_ID, fromSec, toSec),
      getMarketChartRange("solana", fromSec, toSec),
      getMarketChartRange("ethereum", fromSec, toSec),
      getMarketChartRange("bitcoin", fromSec, toSec),
      getJupiterPerpsDaily("dailyFees"),
      getJupiterPerpsDaily("dailySupplySideRevenue"),
    ]);

    const fees = feesRes.data.totalDataChart.filter(
      ([ts]) => ts >= fromSec && ts <= toSec,
    );
    // The part of the fees that goes to JLP holders (DeFiLlama supply-side revenue).
    const lpRevenue = lpRes.data.totalDataChart.filter(
      ([ts]) => ts >= fromSec && ts <= toSec,
    );

    return jsonWithCache(
      {
        days,
        from: fromSec,
        to: toSec,
        jlp: {
          prices: jlpRes.data.prices,
          market_caps: jlpRes.data.market_caps,
        },
        sol: {
          prices: solRes.data.prices,
          market_caps: solRes.data.market_caps,
        },
        eth: {
          prices: ethRes.data.prices,
          market_caps: ethRes.data.market_caps,
        },
        btc: {
          prices: btcRes.data.prices,
          market_caps: btcRes.data.market_caps,
        },
        fees,
        lpRevenue,
        sources: [
          jlpRes.source,
          solRes.source,
          ethRes.source,
          btcRes.source,
          feesRes.source,
          lpRes.source,
        ],
        attribution: COINGECKO_ATTRIBUTION,
      },
      CACHE_TTL_SEC,
    );
  } catch (error) {
    return errorResponse(error, "coingecko");
  }
}
