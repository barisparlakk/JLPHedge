import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  memoText,
  policyMessage,
  sha256Hex,
  type HedgePolicy,
} from "../../src/lib/solana-client/policy";

const policy: HedgePolicy = {
  v: 1,
  app: "jlphedge",
  createdAt: "2026-12-10T08:00:00.000Z",
  slot: 123,
  navUsd: 10000.1234567,
  jlpAmount: 3000,
  hedgeRatio: 1,
  bandPct: 0.05,
  legs: [
    { symbol: "SOL", tokens: 1204.5, venue: "Hyperliquid", contract: "SOL-USD" },
    { symbol: "ETH", tokens: 12.3, venue: "Hyperliquid", contract: "ETH-USD" },
  ],
};

describe("canonicalJson", () => {
  it("is independent of key order, at any depth", () => {
    const reordered = {
      legs: policy.legs.map((l) => ({ contract: l.contract, venue: l.venue, tokens: l.tokens, symbol: l.symbol })),
      bandPct: 0.05,
      hedgeRatio: 1,
      jlpAmount: 3000,
      navUsd: policy.navUsd,
      slot: 123,
      createdAt: policy.createdAt,
      app: "jlphedge",
      v: 1,
    };
    expect(canonicalJson(reordered)).toBe(canonicalJson(policy));
  });

  it("sorts keys and emits no whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[3,{"y":2,"z":1}],"d":2},"b":1}',
    );
  });

  it("rounds numbers to 6 decimals stably", () => {
    expect(canonicalJson({ x: 1.23456789 })).toBe('{"x":1.234568}');
    expect(canonicalJson({ x: 0.1 + 0.2 })).toBe('{"x":0.3}');
    expect(canonicalJson({ x: -0 })).toBe('{"x":0}');
    expect(canonicalJson({ x: 5 })).toBe('{"x":5}');
    const once = canonicalJson(policy);
    expect(canonicalJson(JSON.parse(once))).toBe(once);
  });

  it("rejects non-finite numbers", () => {
    expect(() => canonicalJson({ x: Number.NaN })).toThrow();
  });
});

describe("sha256Hex", () => {
  it("matches the known vector for abc", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("policyMessage and memoText", () => {
  it("builds the wallet text", async () => {
    const hash = await sha256Hex(canonicalJson(policy));
    const msg = policyMessage(policy, hash);
    expect(msg.startsWith("JLPHedge hedge policy v1\nHash: " + hash + "\n")).toBe(true);
    expect(msg).toContain("Short 1,204.5 SOL on Hyperliquid");
    expect(msg).toContain("Short 12.3 ETH on Hyperliquid");
    expect(msg).toContain("Rebalance band: 5%");
    expect(msg.endsWith("This signature costs nothing and moves no funds.")).toBe(true);
    expect(msg.length).toBeLessThan(2000);
  });

  it("keeps four decimals so a small BTC leg is not rounded away", () => {
    const small: HedgePolicy = {
      ...policy,
      navUsd: 3.3217,
      legs: [{ symbol: "BTC", tokens: 0.0714, venue: "Hyperliquid", contract: "BTC-USD" }],
    };
    const msg = policyMessage(small, "abc");
    expect(msg).toContain("Short 0.0714 BTC on Hyperliquid");
    expect(msg).toContain("(NAV $3.3217)");
  });

  it("formats the memo", () => {
    expect(memoText("abc")).toBe("jlphedge:v1:abc");
  });
});
