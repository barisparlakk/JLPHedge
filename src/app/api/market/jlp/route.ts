import { COINGECKO_ATTRIBUTION } from "../../../../lib/server/attribution";
import {
  getJlpOnchainPrice,
  getJlpPools,
  getPoolOhlcv,
  type OhlcvCandle,
  type SourceInfo,
} from "../../../../lib/server/coingecko";
import { errorResponse, jsonWithCache } from "../../../../lib/server/route-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_SEC = 30;
const TOP_POOLS_LIMIT = 5;
const OHLCV_HOURLY_LIMIT = 168;

interface PoolSummary {
  address: string;
  name: string;
  dex: string;
  reserve_usd: number;
  volume_24h: number;
  created_at: string | null;
}

function parseNumeric(value: string | null | undefined): number {
  if (!value) {
    return 0;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function GET() {
  try {
    const [onchainPriceRes, poolsRes] = await Promise.all([
      getJlpOnchainPrice(),
      getJlpPools(),
    ]);

    const pools: PoolSummary[] = poolsRes.data.data
      .map((item) => ({
        address: item.attributes.address,
        name: item.attributes.name,
        dex: item.relationships?.dex?.data?.id ?? "",
        reserve_usd: parseNumeric(item.attributes.reserve_in_usd),
        volume_24h: parseNumeric(item.attributes.volume_usd?.h24),
        created_at: item.attributes.pool_created_at ?? null,
      }))
      .sort((a, b) => b.reserve_usd - a.reserve_usd)
      .slice(0, TOP_POOLS_LIMIT);

    const sources: SourceInfo[] = [onchainPriceRes.source, poolsRes.source];
    let ohlcv: OhlcvCandle[] = [];

    const topPool = pools[0];
    if (topPool) {
      const ohlcvRes = await getPoolOhlcv(
        topPool.address,
        "hour",
        1,
        OHLCV_HOURLY_LIMIT,
      );
      ohlcv = ohlcvRes.data.data.attributes.ohlcv_list.slice(
        0,
        OHLCV_HOURLY_LIMIT,
      );
      sources.push(ohlcvRes.source);
    }

    return jsonWithCache(
      {
        onchainPrice: onchainPriceRes.data.data.attributes,
        pools,
        ohlcv,
        sources,
        attribution: COINGECKO_ATTRIBUTION,
      },
      CACHE_TTL_SEC,
    );
  } catch (error) {
    return errorResponse(error, "coingecko");
  }
}
