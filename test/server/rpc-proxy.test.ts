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
});
