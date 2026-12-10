"use client";

import { useCallback, useEffect, useState } from "react";

export type JlpBalanceState = {
  status: "idle" | "loading" | "ready" | "error";
  uiAmount: number | null;
  amountRaw: string | null;
  decimals: number | null;
  mode: "live" | "fixture" | null;
  error: string | null;
};

const IDLE: JlpBalanceState = {
  status: "idle",
  uiAmount: null,
  amountRaw: null,
  decimals: null,
  mode: null,
  error: null,
};

export function useJlpBalance(owner?: string): JlpBalanceState & {
  refresh: () => void;
} {
  const [state, setState] = useState<JlpBalanceState>(IDLE);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!owner) {
      setState(IDLE);
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({ ...prev, status: "loading", error: null }));
    (async () => {
      try {
        const res = await fetch(
          `/api/wallet/${encodeURIComponent(owner)}/jlp`,
          { signal: controller.signal },
        );
        const body = (await res.json()) as {
          uiAmount?: number;
          amountRaw?: string;
          decimals?: number;
          mode?: "live" | "fixture";
          error?: string;
        };
        if (!res.ok) {
          throw new Error(body.error ?? `Balance request failed (${res.status})`);
        }
        setState({
          status: "ready",
          uiAmount: body.uiAmount ?? 0,
          amountRaw: body.amountRaw ?? "0",
          decimals: body.decimals ?? 0,
          mode: body.mode ?? null,
          error: null,
        });
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        setState({
          ...IDLE,
          status: "error",
          error: err instanceof Error ? err.message : "Balance request failed",
        });
      }
    })();
    return () => controller.abort();
  }, [owner, tick]);

  return { ...state, refresh };
}
