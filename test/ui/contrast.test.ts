import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(process.cwd(), "src/app/tokens.css"), "utf8");

type Theme = Record<string, string>;

function declarations(block: string): Theme {
  const out: Theme = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    out[m[1]!] = m[2]!.toLowerCase();
  }
  return out;
}

function blockAfter(marker: string): string {
  const start = css.indexOf(marker);
  if (start < 0) throw new Error(`tokens.css has no ${marker}`);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}") {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error("unbalanced braces");
}

const light = declarations(blockAfter(":root {"));
const darkMedia = declarations(blockAfter(':root:not([data-theme="light"])'));
const darkStamp = declarations(blockAfter(':root[data-theme="dark"]'));
const themes: Array<[string, Theme]> = [
  ["light", light],
  ["dark", { ...light, ...darkMedia }],
];

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

export function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Text token on background token, minimum WCAG ratio. */
const TEXT_PAIRS: Array<[fg: string, bg: string, min: number]> = [
  ["ink", "paper", 7],
  ["ink", "paper-2", 7],
  ["ink", "field", 7],
  ["ink-2", "paper", 4.5],
  ["ink-2", "paper-2", 4.5],
  ["ink-2", "field", 4.5],
  ["ink-3", "paper", 4.5],
  ["ink-3", "paper-2", 4.5],
  ["ink-3", "field", 4.5],
  ["exposure-ink", "paper", 4.5],
  ["exposure-ink", "paper-2", 4.5],
  ["exposure-ink", "field", 4.5],
  ["hedge", "paper", 4.5],
  ["hedge", "paper-2", 4.5],
  ["hedge", "field", 4.5],
  ["residual", "paper", 4.5],
  ["residual", "paper-2", 4.5],
  ["bad", "paper", 4.5],
  ["bad", "paper-2", 4.5],
  ["bad", "field", 4.5],
  ["fees-ink", "paper", 4.5],
  ["fees-ink", "paper-2", 4.5],
  ["hedge-on", "hedge", 4.5],
  ["badge-ink", "badge-bg", 7],
  ["exp-sol-on", "exp-sol", 4.5],
  ["exp-eth-on", "exp-eth", 4.5],
  ["exp-btc-on", "exp-btc", 4.5],
  ["sh-sol-on", "sh-sol", 4.5],
  ["sh-eth-on", "sh-eth", 4.5],
  ["sh-btc-on", "sh-btc", 4.5],
];

/** Non-text marks and control boundaries need 3:1 against the surface they sit on. */
const GRAPHIC_PAIRS: Array<[fg: string, bg: string, min: number]> = [
  ["edge", "paper", 3],
  ["edge", "field", 3],
  ["focus", "paper", 3],
  ["focus", "paper-2", 3],
  ["focus", "field", 3],
  ["exposure", "paper", 3],
  ["hedge", "paper", 3],
  ["residual", "paper", 3],
  ["fees", "paper", 3],
  ["naive", "paper", 3],
  ["ink", "paper", 3],
  ["exp-sol", "paper", 3],
  ["sh-sol", "paper", 3],
];

describe("token contrast", () => {
  for (const [name, theme] of themes) {
    describe(name, () => {
      for (const [fg, bg, min] of TEXT_PAIRS) {
        it(`text ${fg} on ${bg} is at least ${min}:1`, () => {
          const f = theme[fg];
          const b = theme[bg];
          expect(f, `--${fg} missing`).toBeTruthy();
          expect(b, `--${bg} missing`).toBeTruthy();
          expect(ratio(f!, b!)).toBeGreaterThanOrEqual(min);
        });
      }
      for (const [fg, bg, min] of GRAPHIC_PAIRS) {
        it(`mark ${fg} on ${bg} is at least ${min}:1`, () => {
          expect(ratio(theme[fg]!, theme[bg]!)).toBeGreaterThanOrEqual(min);
        });
      }
    });
  }

  it("keeps the dark stamp identical to the dark media block", () => {
    expect(darkStamp).toEqual(darkMedia);
  });

  it("re-derives every colour token for dark instead of inheriting the light value", () => {
    for (const key of Object.keys(light)) {
      expect(darkMedia[key], `--${key} is missing from the dark theme`).toBeTruthy();
    }
  });
});
