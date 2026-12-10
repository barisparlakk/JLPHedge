import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function walkFiles(dir: string, predicate: (filePath: string) => boolean): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      results.push(...walkFiles(fullPath, predicate));
    } else if (predicate(fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("server-only boundary guard", () => {
  it("ensures no src/app/**/*.tsx file imports from src/lib/server", () => {
    const appDir = path.resolve(process.cwd(), "src/app");
    const tsxFiles = walkFiles(appDir, (file) => file.endsWith(".tsx"));
    expect(tsxFiles.length).toBeGreaterThan(0);

    const forbiddenImportPattern =
      /(?:from\s+["'][^"']*lib\/server(?:\/[^"']*)?["']|import\s*\(\s*["'][^"']*lib\/server(?:\/[^"']*)?["']\s*\))/;

    for (const file of tsxFiles) {
      const source = readFileSync(file, "utf8");
      expect(
        forbiddenImportPattern.test(source),
        `File ${path.relative(process.cwd(), file)} must not import from src/lib/server`,
      ).toBe(false);
    }
  });

  it("ensures every src/lib/server/*.ts module imports server-only", () => {
    const serverDir = path.resolve(process.cwd(), "src/lib/server");
    const serverFiles = walkFiles(serverDir, (file) => file.endsWith(".ts"));
    expect(serverFiles.length).toBeGreaterThan(0);

    for (const file of serverFiles) {
      const source = readFileSync(file, "utf8");
      expect(
        source.includes('import "server-only"') ||
          source.includes("import 'server-only'"),
        `File ${path.relative(process.cwd(), file)} must import "server-only"`,
      ).toBe(true);
    }
  });
});
