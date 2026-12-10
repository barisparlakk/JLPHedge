import { Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { POST as postRpcRoute } from "../../src/app/api/rpc/[cluster]/route";
import { clearHttpCache } from "../../src/lib/server/http";

describe("POST /api/rpc/[cluster] proxy", () => {
  const prevFixtureMode = process.env.FIXTURE_MODE;

  beforeEach(() => {
    process.env.FIXTURE_MODE = "0";
    clearHttpCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (prevFixtureMode === undefined) {
      delete process.env.FIXTURE_MODE;
    } else {
      process.env.FIXTURE_MODE = prevFixtureMode;
    }
  });

  it("forwards an allowlisted mainnet method to upstream RPC", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 42, result: 123456789 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await postRpcRoute(
      new Request("http://localhost/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 42, method: "getSlot", params: [] }),
      }),
      { params: Promise.resolve({ cluster: "mainnet" }) },
    );

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const body = (await res.json()) as {
      jsonrpc: string;
      id: number;
      result: number;
      mode: string;
    };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.id).toBe(42);
    expect(body.result).toBe(123456789);
    expect(body.mode).toBe("live");
  });

  it("rejects sendTransaction on mainnet with 403", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const res = await postRpcRoute(
      new Request("http://localhost/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "sendTransaction",
          params: ["base64tx"],
        }),
      }),
      { params: Promise.resolve({ cluster: "mainnet" }) },
    );

    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();

    const body = (await res.json()) as {
      jsonrpc: string;
      error: { code: number; message: string };
      mode: string;
    };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.error.code).toBe(-32601);
    expect(body.mode).toBe("live");
  });

  it("allows sendTransaction on devnet", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 7, result: "sig123" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await postRpcRoute(
      new Request("http://localhost/api/rpc/devnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 7,
          method: "sendTransaction",
          params: ["base64tx"],
        }),
      }),
      { params: Promise.resolve({ cluster: "devnet" }) },
    );

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = (await res.json()) as { result: string };
    expect(body.result).toBe("sig123");
  });

  it("rejects JSON-RPC batch arrays with 400", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const res = await postRpcRoute(
      new Request("http://localhost/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify([
          { jsonrpc: "2.0", id: 1, method: "getSlot" },
          { jsonrpc: "2.0", id: 2, method: "getVersion" },
        ]),
      }),
      { params: Promise.resolve({ cluster: "mainnet" }) },
    );

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects payloads larger than 64 KB with 413", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const oversized = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getAccountInfo",
      params: ["x".repeat(70_000)],
    });

    const res = await postRpcRoute(
      new Request("http://localhost/api/rpc/mainnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: oversized,
      }),
      { params: Promise.resolve({ cluster: "mainnet" }) },
    );

    expect(res.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("wraps an upstream 410 HTML body as a JSON-RPC error with the request id (no superstruct error in web3.js)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("<html><body>410 Gone</body></html>", {
        status: 410,
        headers: { "content-type": "text/html" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await postRpcRoute(
      new Request("http://localhost/api/rpc/devnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "airdrop-1",
          method: "requestAirdrop",
          params: ["5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq", LAMPORTS_PER_SOL],
        }),
      }),
      { params: Promise.resolve({ cluster: "devnet" }) },
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      jsonrpc: string;
      id: string;
      error: { code: number; message: string };
    };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.id).toBe("airdrop-1");
    expect(body.error.code).toBeLessThanOrEqual(-32000);
    expect(body.error.code).toBeGreaterThanOrEqual(-32099);
    expect(body.error.message).toContain("410");

    // End-to-end check with real @solana/web3.js Connection: throws SolanaJSONRPCError, not superstruct union error
    const conn = new Connection("http://localhost/api/rpc/devnet", {
      commitment: "confirmed",
      fetch: (async (_url: unknown, init?: RequestInit) =>
        postRpcRoute(
          new Request("http://localhost/api/rpc/devnet", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: String(init?.body ?? ""),
          }),
          { params: Promise.resolve({ cluster: "devnet" }) },
        )) as unknown as typeof fetch,
    });
    await expect(
      conn.requestAirdrop(Keypair.generate().publicKey, LAMPORTS_PER_SOL),
    ).rejects.toThrow(/Solana RPC responded with HTTP 410/);
  });

  it("wraps an upstream 429 plain-text response as a JSON-RPC error with the request id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("Too Many Requests", {
        status: 429,
        headers: { "content-type": "text/plain" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await postRpcRoute(
      new Request("http://localhost/api/rpc/devnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "getBalance", params: [] }),
      }),
      { params: Promise.resolve({ cluster: "devnet" }) },
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      jsonrpc: string;
      id: number;
      error: { code: number; message: string };
    };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.id).toBe(99);
    expect(body.error.code).toBe(-32029);
    expect(body.error.message).toContain("429");
  });

  it("passes through upstream JSON-RPC error code and message on non-200 HTTP status", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 55,
          error: { code: -32602, message: "Invalid param: bad pubkey" },
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await postRpcRoute(
      new Request("http://localhost/api/rpc/devnet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "req-55",
          method: "requestAirdrop",
          params: ["bad"],
        }),
      }),
      { params: Promise.resolve({ cluster: "devnet" }) },
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      jsonrpc: string;
      id: string;
      error: { code: number; message: string };
    };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.id).toBe("req-55");
    expect(body.error).toEqual({ code: -32602, message: "Invalid param: bad pubkey" });
  });
});
