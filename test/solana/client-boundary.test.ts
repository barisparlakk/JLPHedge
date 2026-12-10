import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = path.resolve(process.cwd(), "src/lib/solana-client");
const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f));

describe("solana-client boundary", () => {
  it("never imports src/lib/server", () => {
    expect(files.length).toBeGreaterThan(0);
    const forbidden = /(?:from\s+["'][^"']*lib\/server|import\s*\(\s*["'][^"']*lib\/server|["']server-only["'])/;
    for (const f of files) {
      expect(forbidden.test(readFileSync(path.join(dir, f), "utf8")), `${f} must stay client-safe`).toBe(false);
    }
  });

  it("keeps policy.ts pure (no imports at all)", () => {
    const src = readFileSync(path.join(dir, "policy.ts"), "utf8");
    expect(/^\s*import\s/m.test(src)).toBe(false);
  });
});
