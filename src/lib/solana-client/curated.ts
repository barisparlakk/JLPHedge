export type TopHolder = {
  rank: number;
  address: string;
  label: string | null;
  jlp: number;
  valueUsd: number;
  sharePct: number;
};

export type TopHoldersResponse = {
  mode: "live" | "fixture";
  capturedAt?: string;
  holders: TopHolder[];
  sources: Array<
    | { provider: string; endpoint: string; fetchedAt: string; cacheTtlSec: number }
    | { text: string; href: string }
  >;
};

export async function fetchTopHolders(
  signal?: AbortSignal,
): Promise<TopHoldersResponse> {
  const res = await fetch("/api/market/jlp/holders", { signal });
  const body = (await res.json()) as TopHoldersResponse & { error?: string };
  if (!res.ok) {
    throw new Error(body.error ?? `Top holders request failed (${res.status})`);
  }
  return body;
}
