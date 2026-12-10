import { getHyperliquidFundingHistory } from "../../../../lib/server/hyperliquid";
import { errorResponse, jsonWithCache } from "../../../../lib/server/route-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_SEC = 6 * 60 * 60; // 6 hours
const FAILED_TOPUP_CACHE_TTL_SEC = 60;

export async function GET() {
  try {
    const result = await getHyperliquidFundingHistory();
    return jsonWithCache(
      {
        venue: result.venue,
        from: result.from,
        through: result.through,
        days: result.days,
        ...(result.topUpFailed ? { topUpFailed: true } : {}),
        sources: [result.source],
      },
      result.topUpFailed ? FAILED_TOPUP_CACHE_TTL_SEC : CACHE_TTL_SEC,
    );
  } catch (error) {
    return errorResponse(error, "hyperliquid");
  }
}
