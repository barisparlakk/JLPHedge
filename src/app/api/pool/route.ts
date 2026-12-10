import { COINGECKO_ATTRIBUTION } from "../../../lib/server/attribution";
import { getSimplePrice, type SourceInfo } from "../../../lib/server/coingecko";
import { FIXTURE_CAPTURED_AT, isFixtureMode } from "../../../lib/server/env";
import { getJlpInfo } from "../../../lib/server/jupiter";
import { errorResponse, jsonWithCache } from "../../../lib/server/route-utils";
import { getJlpSnapshotRaw } from "../../../lib/server/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_SEC = 10;

const SOL_MINT = "So11111111111111111111111111111111111111112";
const ETH_MINT = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";
const BTC_MINT = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

const CG_PRICE_IDS = ["solana", "ethereum", "bitcoin", "usd-coin", "tether"];

export async function GET() {
  try {
    const [snapshot, jupiterResult, priceResult] = await Promise.all([
      getJlpSnapshotRaw(),
      getJlpInfo().catch(() => null),
      getSimplePrice(CG_PRICE_IDS),
    ]);

    const cgPrices = priceResult.data;
    const prices: Record<string, number> = {};

    if (cgPrices.solana?.usd !== undefined) {
      prices[SOL_MINT] = cgPrices.solana.usd;
    }
    if (cgPrices.ethereum?.usd !== undefined) {
      prices[ETH_MINT] = cgPrices.ethereum.usd;
    }
    if (cgPrices.bitcoin?.usd !== undefined) {
      prices[BTC_MINT] = cgPrices.bitcoin.usd;
    }

    prices[USDC_MINT] = cgPrices["usd-coin"]?.usd ?? 1;
    prices[USDT_MINT] = cgPrices.tether?.usd ?? 1;

    for (const custody of snapshot.custodies) {
      if (custody.isStable && prices[custody.mint] === undefined) {
        prices[custody.mint] = 1;
      }
    }

    const solanaSource: SourceInfo = {
      provider: "Solana RPC",
      endpoint: snapshot.rpc,
      fetchedAt: isFixtureMode() ? FIXTURE_CAPTURED_AT : snapshot.capturedAt,
      cacheTtlSec: CACHE_TTL_SEC,
    };

    const sources: SourceInfo[] = [
      solanaSource,
      ...(jupiterResult ? [jupiterResult.source] : []),
      priceResult.source,
    ];

    return jsonWithCache(
      {
        snapshot,
        jupiter: jupiterResult?.data ?? null,
        prices,
        sources,
        attribution: COINGECKO_ATTRIBUTION,
      },
      CACHE_TTL_SEC,
    );
  } catch (error) {
    return errorResponse(error, "pool");
  }
}
