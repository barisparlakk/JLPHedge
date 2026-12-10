import { vi } from "vitest";
import type { DeskPayloads } from "../../src/lib/desk";

vi.mock("server-only", () => ({}));

/** Builds the route payloads exactly as the route handlers serve them in fixture mode. */
export async function loadFixturePayloads(): Promise<DeskPayloads> {
  const prev = process.env.FIXTURE_MODE;
  process.env.FIXTURE_MODE = "1";
  try {
    const [
      { GET: getPool },
      { GET: getDerivatives },
      { GET: getHistory },
      { GET: getJlp },
      { GET: getFunding },
    ] = await Promise.all([
      import("../../src/app/api/pool/route"),
      import("../../src/app/api/market/derivatives/route"),
      import("../../src/app/api/market/history/route"),
      import("../../src/app/api/market/jlp/route"),
      import("../../src/app/api/market/funding-history/route"),
    ]);
    const [pool, derivatives, history, jlp, funding] = await Promise.all([
      getPool().then((r) => r.json() as Promise<unknown>),
      getDerivatives().then((r) => r.json() as Promise<unknown>),
      getHistory(new Request("http://localhost/api/market/history?days=all")).then(
        (r) => r.json() as Promise<unknown>,
      ),
      getJlp().then((r) => r.json() as Promise<unknown>),
      getFunding().then((r) => r.json() as Promise<unknown>),
    ]);
    return { pool, derivatives, history, jlp, funding };
  } finally {
    if (prev === undefined) delete process.env.FIXTURE_MODE;
    else process.env.FIXTURE_MODE = prev;
  }
}

/** Fixture capture time, used as "now" so the partial current UTC day is excluded as it would be live. */
export const FIXTURE_NOW = "2026-12-10T07:53:22Z";
