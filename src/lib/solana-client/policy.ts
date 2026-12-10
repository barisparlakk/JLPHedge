// Pure module: no browser, wallet or server imports. Used by the client hooks and the tests.

export type HedgePolicy = {
  v: 1;
  app: "jlphedge";
  createdAt: string;
  slot: number;
  navUsd: number;
  jlpAmount: number;
  /** Fraction of the delta that is hedged: 1 means 100%. */
  hedgeRatio: number;
  /** Rebalance band as a fraction, the same unit as DeskInputs.bandPct: 0.05 means 5%. */
  bandPct: number;
  legs: Array<{ symbol: "SOL" | "ETH" | "BTC"; tokens: number; venue: string; contract: string }>;
};

function normalize(value: unknown): unknown {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Policy contains a non-finite number");
    }
    // Number(toFixed) keeps the shortest round-trip form and turns -0 into 0.
    const rounded = Number(value.toFixed(6));
    return Object.is(rounded, -0) ? 0 : rounded;
  }
  if (Array.isArray(value)) {
    return value.map(normalize);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) {
        out[key] = normalize(v);
      }
    }
    return out;
  }
  return value;
}

/** Sorted keys, numbers rounded to 6 decimals, no whitespace. */
export function canonicalJson(policy: unknown): string {
  return JSON.stringify(normalize(policy));
}

/** Lowercase hex SHA-256 of the UTF-8 text, via WebCrypto (browser and Node 20+). */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

const NUMBER_FORMAT = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 4,
});

function pct(value: number): string {
  return `${Number((value * 100).toFixed(2))}%`;
}

/** The text the wallet shows when asked to sign the policy. */
export function policyMessage(policy: HedgePolicy, hash: string): string {
  const lines = [
    "JLPHedge hedge policy v1",
    `Hash: ${hash}`,
    `Created: ${policy.createdAt} (slot ${policy.slot})`,
    `JLP held: ${NUMBER_FORMAT.format(policy.jlpAmount)} (NAV $${NUMBER_FORMAT.format(policy.navUsd)})`,
    `Hedge ratio: ${pct(policy.hedgeRatio)}`,
    ...policy.legs.map(
      (leg) =>
        `Short ${NUMBER_FORMAT.format(leg.tokens)} ${leg.symbol} on ${leg.venue}, contract ${leg.contract}`,
    ),
    `Rebalance band: ${pct(policy.bandPct)}`,
    "This signature costs nothing and moves no funds.",
  ];
  return lines.join("\n");
}

export function memoText(hash: string): string {
  return `jlphedge:v1:${hash}`;
}
