import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";

const fixtureCache = new Map<string, unknown>();

export function readFixtureJson<T>(...segments: string[]): T {
  const relKey = segments.join("/");
  const cached = fixtureCache.get(relKey);
  if (cached !== undefined) {
    return cached as T;
  }

  const filePath = path.resolve(process.cwd(), "fixtures", ...segments);
  const raw = readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw) as T;
  fixtureCache.set(relKey, parsed);
  return parsed;
}
