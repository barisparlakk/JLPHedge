import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildDeskModel,
  DEFAULT_INPUTS,
  type DeskInputs,
  type DeskModel,
  type DeskPayloads,
} from "../../src/lib/desk";
import { SolanaProviders } from "../../src/lib/solana-client";
import { Balance, balanceSentence } from "../../src/components/desk/Balance";
import { Bands } from "../../src/components/desk/Bands";
import { ModelContext } from "../../src/components/desk/context";
import { Exit, exitSentence } from "../../src/components/desk/Exit";
import { Header } from "../../src/components/desk/Header";
import { Orders, orderParts } from "../../src/components/desk/Orders";
import { History } from "../../src/components/desk/History";
import { Methods } from "../../src/components/desk/Methods";
import { PositionPanel } from "../../src/components/desk/PositionPanel";
import { Shocks } from "../../src/components/desk/Shocks";
import { SignPolicy, Ticket } from "../../src/components/desk/Ticket";
import { Venues } from "../../src/components/desk/Venues";
import { YieldHero } from "../../src/components/desk/Yield";
import { intervalLabel, intervalLabelShort, parseAmount } from "../../src/components/desk/fmt";
import { FIXTURE_NOW, loadFixturePayloads } from "../desk/payloads";

let payloads: DeskPayloads;

beforeAll(async () => {
  payloads = await loadFixturePayloads();
});

const noop = () => {};

function build(patch: Partial<DeskInputs> = {}, p: Partial<DeskPayloads> = {}): DeskModel {
  return buildDeskModel({ ...payloads, ...p }, { ...DEFAULT_INPUTS, ...patch }, FIXTURE_NOW);
}

function renderAll(model: DeskModel, inputs: DeskInputs): string {
  const node: ReactElement = (
    <SolanaProviders>
      <ModelContext.Provider value={model}>
        <Header model={model} fetchedAt={null} refreshing={false} onRefresh={noop} />
        <YieldHero model={model} />
        <Balance model={model} hedgeRatio={inputs.hedgeRatio} />
        <Orders model={model} inputs={inputs} />
        <PositionPanel
          model={model}
          inputs={inputs}
          onChange={noop}
          signAction={<SignPolicy model={model} inputs={inputs} />}
        />
        <Ticket model={model} inputs={inputs} />
        <Venues model={model} inputs={inputs} onChange={noop} onRetry={noop} />
        <History model={model} inputs={inputs} onChange={noop} onRetry={noop} />
        <Bands model={model} inputs={inputs} onChange={noop} onRetry={noop} />
        <Shocks model={model} />
        <Exit model={model} onRetry={noop} />
        <Methods model={model} />
      </ModelContext.Provider>
    </SolanaProviders>
  );
  return renderToStaticMarkup(node);
}

function expectClean(html: string) {
  expect(html).not.toMatch(/NaN|Infinity|undefined|\[object/);
}

describe("desk sections render from the fixture model", () => {
  it("renders every section with the default inputs", () => {
    const model = build();
    const html = renderAll(model, DEFAULT_INPUTS);
    expectClean(html);
    for (const heading of [
      "Your position",
      "Net yield, current rate",
      "The balance",
      "Hedge ticket",
      "Net yield, line by line",
      "Where to short",
      "Where JLP&#x27;s return came from",
      "Rebalance bands",
      "If prices move",
      "Getting out",
      "How these numbers are made",
    ]) {
      expect(html, heading).toContain(heading);
    }
    expect(html).toContain("Snapshot from 10 Dec 2026");
    expect(html).not.toContain("Updated ");
    expect(html).toContain("Powered by CoinGecko API");
    expect(html).toContain("Signing is free and moves no funds");
    expect(html).toContain("Sign this policy");
    expect(html).toContain("https://faucet.solana.com");
  });

  it("leads with the net yield as one numeral and sets it against the unhedged yield and replay", () => {
    const model = build();
    const html = renderAll(model, DEFAULT_INPUTS);
    expect(html).toMatch(/>25\.1%<\/p>/);
    expect(html).toContain("net yield on capital");
    expect(html).toContain("vs 20.8% unhedged");
    expect(html).toContain("Past year, replayed:");
    expect(html).toContain(">4.5%<");
    expect(html).toContain("holding JLP: −29.8%");
    expect(html).toContain("Past year on Hyperliquid: SOL +1.3%, ETH +6.0%, BTC +5.8%");
    expect(html).toContain("is far from typical");
    expect(html).not.toContain("removes the price risk");
    expect(html).toContain("offsets SOL, ETH and BTC price moves");
  });

  it("typesets each short order with its size apart from the words around it", () => {
    const model = build();
    const html = renderAll(model, DEFAULT_INPUTS);
    expect(html).toMatch(/Short<\/span><span[^>]*>255<\/span><span[^>]*>SOL<\/span><span[^>]*>on Kraken<\/span><span[^>]*>PF_SOLUSD<\/span>/);
    expect(orderParts(model.ticket[0]!)).toEqual({ size: "255", venue: "Kraken" });
    expect(orderParts({ ...model.ticket[0]!, text: "Short 255 SOL" })).toEqual({
      size: "255",
      venue: "",
    });
  });

  it("describes the balance band and gives it a data table", () => {
    const model = build();
    const html = renderAll(model, DEFAULT_INPUTS);
    expect(html).toContain("The balance: what your JLP exposes you to");
    expect(html).toContain("Exposure and hedge by asset, in US dollars");
    expect(html).toContain("Pool-weight hedge");
  });

  it("shows ours and the pool-weight hedge side by side in the shock table", () => {
    const model = build();
    const html = renderAll(model, DEFAULT_INPUTS);
    expect(html).toContain("Left over, our hedge");
    expect(html).toContain("Left over, pool-weight hedge");
    expect(html).toContain("sized to the pool&#x27;s net delta");
  });

  it("labels funding intervals the three ways", () => {
    expect(intervalLabel({ hours: 1, verified: true, assumed: false })).toBe("1h");
    expect(intervalLabel({ hours: 8, verified: false, assumed: false })).toBe(
      "8h, standard, not checked",
    );
    expect(intervalLabel({ hours: 8, verified: false, assumed: true })).toBe("8h, assumed");
    expect(intervalLabelShort({ hours: 1, verified: true, assumed: false })).toBe("1h");
    expect(intervalLabelShort({ hours: 8, verified: false, assumed: false })).toBe(
      "8h, unconfirmed",
    );
    expect(intervalLabelShort({ hours: 8, verified: false, assumed: true })).toBe("8h, assumed");
  });

  it("states the funding basis (actual and fallback) and the beta verdict from the model", () => {
    const model = build();
    const html = renderAll(model, DEFAULT_INPUTS);
    expect(html).toContain("actual daily Hyperliquid funding");
    expect(html).toContain("prices known the day before");
    expect(html).toContain(model.decomposition.betaSum.agrees ? "These agree." : "do not agree");

    const fallbackModel = build({}, { funding: null });
    const fallbackHtml = renderAll(fallbackModel, DEFAULT_INPUTS);
    expectClean(fallbackHtml);
    expect(fallbackHtml).toContain("funding is assumed constant");
  });

  it("shows past-year Hyperliquid funding beside consensus funding in Where to short", () => {
    const model = build();
    const html = renderAll(model, DEFAULT_INPUTS);
    expect(html).toContain("Past year on Hyperliquid:");
    expect(html).toContain("+1.3%");
  });

  it("shows market-wide open interest beside consensus funding in Where to short", () => {
    const model = build();
    const html = renderAll(model, DEFAULT_INPUTS);
    expect(html).toContain("Open interest, all venues:");
    expect(html).toContain("$3.38B");
    expect(html).toContain("+3.8%");
    expect(html).toContain("in 24h");

    const { underlyings: _omit, ...withoutUnderlyings } = payloads.derivatives as Record<string, unknown>;
    void _omit;
    const noOiHtml = renderAll(build({}, { derivatives: withoutUnderlyings }), DEFAULT_INPUTS);
    expectClean(noOiHtml);
    expect(noOiHtml).not.toContain("Open interest, all venues:");
  });

  it("renders Getting out with 7-day DEX price vs today's NAV and top 5 pools", () => {
    const model = build();
    const html = renderAll(model, DEFAULT_INPUTS);
    expect(html).toContain("Getting out");
    expect(html).toContain("JLP / SOL");
    expect(html).toContain("Orca");
    expect(html).toContain("today&#x27;s onchain NAV");
    expect(html).toContain("not historical NAV");
    expect(html).toContain("not estimated here");
    expect(exitSentence(model)).toContain("deepest JLP pool");
    expect(exitSentence(build({ jlpAmount: 500 }))).toContain("little disruption");
    expect(exitSentence(build({ jlpAmount: 50_000 }))).toContain("move the pool");
  });

  it("generates the balance sentence from the model", () => {
    const model = build();
    const text = balanceSentence(model, 1);
    expect(text).toContain("holds");
    expect(text).toContain("The pool weights alone would say");
    expect(text).toContain("net delta is zero");
  });
});

describe("extremes and degraded data", () => {
  it.each([
    ["hedge ratio 0", { hedgeRatio: 0 }],
    ["hedge ratio 150%", { hedgeRatio: 1.5 }],
    ["one leg", { hedgedAssets: ["ETH"] as DeskInputs["hedgedAssets"] }],
    ["no legs", { hedgedAssets: [] as DeskInputs["hedgedAssets"] }],
    ["zero JLP", { jlpAmount: 0 }],
    ["tiny JLP", { jlpAmount: 0.5 }],
    ["huge JLP", { jlpAmount: 90_000_000 }],
    ["every window", { decompositionWindow: 30 as const }],
    ["all history", { decompositionWindow: "all" as const }],
    ["jupiter apr", { aprSource: "jupiter_weekly" as const }],
    ["chosen venue", { venueByAsset: { SOL: "OKX (Futures)" } }],
  ])("renders with %s", (_name, patch) => {
    const inputs = { ...DEFAULT_INPUTS, ...patch };
    const html = renderAll(build(patch), inputs);
    expectClean(html);
    expect(html).toContain("The balance");
    expect(html).toContain("Net delta");
  });

  it("explains the net delta when the hedge is not 100%", () => {
    const model = build({ hedgeRatio: 0.5 });
    expect(balanceSentence(model, 0.5)).toMatch(/left \$[\d,]+ long/);
    const over = build({ hedgeRatio: 1.5 });
    expect(balanceSentence(over, 1.5)).toMatch(/left \$[\d,]+ short/);
  });

  it("degrades without derivatives, and blocks signing a ticket with no venue", () => {
    const model = build({}, { derivatives: null });
    expect(model.meta.available.derivatives).toBe(false);
    const html = renderAll(model, DEFAULT_INPUTS);
    expectClean(html);
    expect(html).toContain("Venue funding did not load");
    expect(html).toContain("No venue data loaded");
    expect(html).toContain("Try again");
  });

  it("degrades without history", () => {
    const model = build({}, { history: { error: "upstream timeout" } });
    expect(model.meta.available.history).toBe(false);
    const html = renderAll(model, DEFAULT_INPUTS);
    expectClean(html);
    expect(html).not.toContain("Past year, replayed:");
    expect(html).toContain("Price and fee history did not load");
    expect(html).toContain("The band backtest is not available");
  });

  it("degrades without the JLP market payload", () => {
    const model = build({}, { jlp: null });
    const html = renderAll(model, DEFAULT_INPUTS);
    expectClean(html);
    expect(html).toContain("Not loaded");
    expect(html).toContain("DEX liquidity is not loaded");
  });

  it("throws on a missing pool so the page can show its full-page error", () => {
    expect(() => build({}, { pool: null })).toThrow();
  });
});

describe("amount parsing", () => {
  it("accepts separators and rejects junk", () => {
    expect(parseAmount("12,345.6")).toBe(12345.6);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("-4")).toBeNull();
  });
});

describe("house style in the UI source", () => {
  const roots = [
    path.resolve(process.cwd(), "src/components"),
    path.resolve(process.cwd(), "src/app"),
  ];
  function walk(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "api" || entry.name === "dev") continue;
        walk(full, out);
      } else if (/\.(tsx|css)$/.test(entry.name)) out.push(full);
    }
    return out;
  }
  const files = roots.flatMap((r) => walk(r));

  it("has no all-caps labels, monospace data, arrows on buttons or middle-dot meta strings", () => {
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const rel = path.relative(process.cwd(), f);
      expect(src, `${rel} uppercase`).not.toMatch(/text-transform:\s*uppercase/);
      expect(src, `${rel} monospace`).not.toMatch(/monospace|ui-monospace|Courier/i);
      expect(src, `${rel} arrow`).not.toMatch(/→|←|->\s*<|&rarr;/);
      expect(src, `${rel} middle dot`).not.toMatch(/·|&middot;/);
      expect(src, `${rel} gradient`).not.toMatch(/linear-gradient/);
      expect(src, `${rel} emoji`).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  it("never credits an assistant", () => {
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/claude|anthropic|gemini|generated (with|by)|co-authored/i);
    }
  });
});
