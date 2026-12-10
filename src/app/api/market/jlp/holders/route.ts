import { COINGECKO_ATTRIBUTION } from "../../../../../lib/server/attribution";
import { getJlpTopHolders } from "../../../../../lib/server/coingecko";
import { errorResponse, jsonWithCache } from "../../../../../lib/server/route-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_SEC = 600;
const HOLDERS_LIMIT = 20;

function num(value: string | number | null | undefined): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function GET() {
  try {
    const res = await getJlpTopHolders(HOLDERS_LIMIT);
    const holders = res.data.data.attributes.holders
      .map((h) => ({
        rank: h.rank,
        address: h.address,
        label: h.label ?? null,
        jlp: num(h.amount),
        valueUsd: num(h.value),
        sharePct: num(h.percentage),
      }))
      .sort((a, b) => a.rank - b.rank);

    return jsonWithCache(
      {
        holders,
        sources: [res.source, COINGECKO_ATTRIBUTION],
      },
      CACHE_TTL_SEC,
    );
  } catch (error) {
    return errorResponse(error, "coingecko");
  }
}
