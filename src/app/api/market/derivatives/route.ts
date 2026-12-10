import { COINGECKO_ATTRIBUTION } from "../../../../lib/server/attribution";
import {
  getDerivatives,
  getDerivativesUnderlyings,
} from "../../../../lib/server/coingecko";
import { errorResponse, jsonWithCache } from "../../../../lib/server/route-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_SEC = 60;
const ALLOWED_INDEX_IDS = new Set(["SOL", "ETH", "BTC"]);

export async function GET() {
  try {
    const [derivativesRes, underlyingsRes] = await Promise.all([
      getDerivatives(),
      getDerivativesUnderlyings(),
    ]);

    const tickers = derivativesRes.data.filter((ticker) => {
      if (ticker.contract_type !== "perpetual") {
        return false;
      }
      const indexId =
        typeof ticker.index_id === "string"
          ? ticker.index_id.toUpperCase()
          : "";
      return ALLOWED_INDEX_IDS.has(indexId);
    });

    return jsonWithCache(
      {
        tickers,
        underlyings: underlyingsRes.data,
        ...(derivativesRes.truncated ? { truncated: true } : {}),
        sources: [derivativesRes.source, underlyingsRes.source],
        attribution: COINGECKO_ATTRIBUTION,
      },
      CACHE_TTL_SEC,
    );
  } catch (error) {
    return errorResponse(error, "coingecko");
  }
}
