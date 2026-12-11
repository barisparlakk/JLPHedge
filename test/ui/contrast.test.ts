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

const tokens = declarations(blockAfter(":root {"));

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
  ["on-cobalt", "cobalt", 7],
  ["on-cobalt", "cobalt-deep", 7],
  ["on-cobalt-2", "cobalt", 4.5],
  ["on-cobalt-2", "cobalt-deep", 4.5],
  ["gap-cobalt", "cobalt", 4.5],
  ["cobalt-deep", "on-cobalt", 7],
  ["cobalt-deep", "on-cobalt-2", 7],
  ["ink", "paper", 7],
  ["ink", "shade", 7],
  ["ink", "select", 7],
  ["ink-2", "paper", 4.5],
  ["ink-3", "paper", 4.5],
  ["ink-3", "shade", 4.5],
  ["ink-3", "select", 4.5],
  ["cobalt", "paper", 4.5],
  ["gain", "paper", 4.5],
  ["gain", "shade", 4.5],
  ["gain", "select", 4.5],
  ["loss", "paper", 4.5],
  ["loss", "shade", 4.5],
  ["loss", "select", 4.5],
];

/** Non-text marks and control boundaries need 3:1 against the surface they sit on. */
const GRAPHIC_PAIRS: Array<[fg: string, bg: string, min: number]> = [
  ["long-cobalt", "cobalt", 3],
  ["short-cobalt", "cobalt", 3],
  ["gap-cobalt", "cobalt", 3],
  ["cobalt-edge", "cobalt", 3],
  ["edge", "paper", 3],
  ["long", "paper", 3],
  ["short", "paper", 3],
  ["short", "select", 3],
  ["fees", "paper", 3],
  ["rest", "paper", 3],
];

describe("token contrast", () => {
  for (const [fg, bg, min] of [...TEXT_PAIRS, ...GRAPHIC_PAIRS]) {
    it(`${fg} on ${bg} is at least ${min}:1`, () => {
      const f = tokens[fg];
      const b = tokens[bg];
      expect(f, `--${fg} missing`).toBeTruthy();
      expect(b, `--${bg} missing`).toBeTruthy();
      expect(ratio(f!, b!)).toBeGreaterThanOrEqual(min);
    });
  }
});
