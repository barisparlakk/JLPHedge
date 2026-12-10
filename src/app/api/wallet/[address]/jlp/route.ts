import { errorResponse, jsonWithCache } from "../../../../../lib/server/route-utils";
import {
  getJlpBalance,
  InvalidSolanaAddressError,
} from "../../../../../lib/server/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_SEC = 10;

export async function GET(
  _request: Request,
  context: { params: Promise<{ address: string }> },
) {
  const { address } = await context.params;

  try {
    const balance = await getJlpBalance(address);
    return jsonWithCache(
      {
        owner: balance.owner,
        amountRaw: balance.amountRaw,
        decimals: balance.decimals,
        uiAmount: balance.uiAmount,
      },
      CACHE_TTL_SEC,
    );
  } catch (error) {
    if (error instanceof InvalidSolanaAddressError) {
      return jsonWithCache(
        {
          error: error.message,
        },
        0,
        400,
      );
    }
    return errorResponse(error, "solana-rpc");
  }
}
