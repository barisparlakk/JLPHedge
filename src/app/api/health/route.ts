import { getCoingeckoApiKey, isFixtureMode } from "../../../lib/server/env";
import { jsonWithCache } from "../../../lib/server/route-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const fixtureMode = isFixtureMode();
  const hasCoingeckoKey = Boolean(getCoingeckoApiKey());

  return jsonWithCache(
    {
      ok: true,
      fixtureMode,
      hasCoingeckoKey,
    },
    0,
  );
}
