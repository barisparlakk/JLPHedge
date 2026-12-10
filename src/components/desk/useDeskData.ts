"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DeskPayloads } from "../../lib/desk";

export type PayloadKey = keyof DeskPayloads;

const ROUTES: Record<PayloadKey, string> = {
  pool: "/api/pool",
  derivatives: "/api/market/derivatives",
  history: "/api/market/history?days=all",
  jlp: "/api/market/jlp",
  funding: "/api/market/funding-history",
};

const KEYS = Object.keys(ROUTES) as PayloadKey[];

export interface DeskData {
  status: "loading" | "ready";
  payloads: DeskPayloads;
  /** Which routes failed on the last attempt, with a plain reason. */
  failed: Partial<Record<PayloadKey, string>>;
  /** Wall-clock time the last full load finished. */
  fetchedAt: number | null;
  /** The "now" handed to buildDeskModel. Set once per load, never during render. */
  nowIso: string;
  refreshing: boolean;
  reload: (keys?: PayloadKey[]) => void;
}

const EMPTY: DeskPayloads = {
  pool: null,
  derivatives: null,
  history: null,
  jlp: null,
  funding: null,
};

async function load(
  key: PayloadKey,
  signal: AbortSignal,
): Promise<{ value: unknown; error?: string }> {
  try {
    const res = await fetch(ROUTES[key], { signal, cache: "no-store" });
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const reason =
        body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error
          : `The server answered ${res.status}`;
      // The error JSON goes into the payload so the model can say why the section is empty.
      return { value: body ?? { error: reason }, error: reason };
    }
    return { value: body };
  } catch (err) {
    if (signal.aborted) throw err;
    const reason = err instanceof Error ? err.message : "The request failed";
    return { value: { error: reason }, error: reason };
  }
}

function nowFor(pool: unknown): string {
  if (pool && typeof pool === "object") {
    const p = pool as { mode?: unknown; capturedAt?: unknown };
    // A snapshot is evaluated as of its capture, so the partial current UTC day is excluded as it would be live.
    if (p.mode === "fixture" && typeof p.capturedAt === "string") return p.capturedAt;
  }
  return new Date().toISOString();
}

export function useDeskData(): DeskData {
  const [payloads, setPayloads] = useState<DeskPayloads>(EMPTY);
  const [failed, setFailed] = useState<Partial<Record<PayloadKey, string>>>({});
  const [status, setStatus] = useState<"loading" | "ready">("loading");
  const [refreshing, setRefreshing] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [nowIso, setNowIso] = useState("");
  const controller = useRef<AbortController | null>(null);
  const latest = useRef<DeskPayloads>(EMPTY);

  const reload = useCallback((keys: PayloadKey[] = KEYS) => {
    controller.current?.abort();
    const ctl = new AbortController();
    controller.current = ctl;
    setRefreshing(true);
    Promise.all(keys.map(async (key) => [key, await load(key, ctl.signal)] as const))
      .then((results) => {
        if (ctl.signal.aborted) return;
        const next = { ...latest.current };
        for (const [key, r] of results) next[key] = r.value;
        latest.current = next;
        setPayloads(next);
        setNowIso(nowFor(next.pool));
        setFailed((prev) => {
          const next = { ...prev };
          for (const [key, r] of results) {
            if (r.error) next[key] = r.error;
            else delete next[key];
          }
          return next;
        });
        setFetchedAt(Date.now());
        setStatus("ready");
        setRefreshing(false);
      })
      .catch(() => {
        /* aborted by a newer load */
      });
  }, []);

  useEffect(() => {
    reload();
    return () => controller.current?.abort();
  }, [reload]);

  return { status, payloads, failed, fetchedAt, nowIso, refreshing, reload };
}
