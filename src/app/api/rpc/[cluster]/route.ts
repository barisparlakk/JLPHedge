import { NextResponse } from "next/server";
import {
  getSolanaRpcUrl,
  isFixtureMode,
  type SolanaCluster,
} from "../../../../lib/server/env";
import { sanitizeErrorMessage } from "../../../../lib/server/http";
import { getModeFields } from "../../../../lib/server/route-utils";
import { getJlpSnapshotRaw } from "../../../../lib/server/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024; // 64 KB
const UPSTREAM_TIMEOUT_MS = 15_000;

const MAINNET_ALLOWLIST = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getTokenAccountsByOwner",
  "getTokenSupply",
  "getBalance",
  "getSlot",
  "getLatestBlockhash",
  "getEpochInfo",
  "getGenesisHash",
  "getVersion",
  "getSignatureStatuses",
  "simulateTransaction",
]);

const DEVNET_ALLOWLIST = new Set([
  ...MAINNET_ALLOWLIST,
  "sendTransaction",
  "getFeeForMessage",
  "getMinimumBalanceForRentExemption",
  "requestAirdrop",
  "getTransaction",
  "getSignaturesForAddress",
  "isBlockhashValid",
]);

interface JsonRpcRequestBody {
  jsonrpc?: string;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

function extractJsonRpcError(
  value: unknown,
): { code: number; message: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const err = (value as Record<string, unknown>).error;
  if (!err || typeof err !== "object" || Array.isArray(err)) {
    return null;
  }
  const code = (err as Record<string, unknown>).code;
  const message = (err as Record<string, unknown>).message;
  if (typeof code === "number" && Number.isFinite(code) && typeof message === "string") {
    return { code, message: sanitizeErrorMessage(message) };
  }
  return null;
}

function tryParseJson(rawText: string): unknown {
  if (!rawText) return null;
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

function jsonRpcErrorResponse(
  id: string | number | null,
  code: number,
  message: string,
  status: number,
): NextResponse {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id,
      error: { code, message },
      ...getModeFields(),
    },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

async function handleFixtureRpc(
  id: string | number | null,
  method: string,
  params: unknown,
): Promise<NextResponse> {
  const snapshot = await getJlpSnapshotRaw();
  const paramList = Array.isArray(params) ? params : [];
  let result: unknown;

  switch (method) {
    case "getSlot":
      result = snapshot.slot;
      break;
    case "getTokenSupply":
      result = {
        context: { slot: snapshot.slot },
        value: {
          amount: snapshot.jlpSupply.amount,
          decimals: snapshot.jlpSupply.decimals,
          uiAmount:
            Number(snapshot.jlpSupply.amount) /
            10 ** snapshot.jlpSupply.decimals,
          uiAmountString: (
            Number(snapshot.jlpSupply.amount) /
            10 ** snapshot.jlpSupply.decimals
          ).toString(),
        },
      };
      break;
    case "getAccountInfo": {
      const pubkey = typeof paramList[0] === "string" ? paramList[0] : "";
      if (pubkey === snapshot.pool.pubkey) {
        result = {
          context: { slot: snapshot.slot },
          value: {
            data: [snapshot.pool.dataBase64, "base64"],
            owner: snapshot.pool.owner,
            executable: false,
            lamports: 0,
            rentEpoch: 0,
          },
        };
      } else {
        const custody = snapshot.custodies.find((c) => c.pubkey === pubkey);
        result = {
          context: { slot: snapshot.slot },
          value: custody
            ? {
                data: [custody.dataBase64, "base64"],
                owner: custody.owner,
                executable: false,
                lamports: 0,
                rentEpoch: 0,
              }
            : null,
        };
      }
      break;
    }
    case "getMultipleAccounts": {
      const keys = Array.isArray(paramList[0]) ? paramList[0] : [];
      const values = keys.map((key) => {
        if (typeof key !== "string") {
          return null;
        }
        if (key === snapshot.pool.pubkey) {
          return {
            data: [snapshot.pool.dataBase64, "base64"],
            owner: snapshot.pool.owner,
            executable: false,
            lamports: 0,
            rentEpoch: 0,
          };
        }
        const custody = snapshot.custodies.find((c) => c.pubkey === key);
        if (custody) {
          return {
            data: [custody.dataBase64, "base64"],
            owner: custody.owner,
            executable: false,
            lamports: 0,
            rentEpoch: 0,
          };
        }
        const vault = snapshot.vaults.find((v) => v.pubkey === key);
        if (vault) {
          return {
            data: {
              program: "spl-token",
              parsed: {
                type: "account",
                info: {
                  mint: vault.mint,
                  owner: vault.owner,
                  tokenAmount: {
                    amount: vault.amount,
                    decimals: vault.decimals,
                    uiAmount: Number(vault.amount) / 10 ** vault.decimals,
                    uiAmountString: (
                      Number(vault.amount) /
                      10 ** vault.decimals
                    ).toString(),
                  },
                },
              },
            },
            owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          };
        }
        return null;
      });
      result = {
        context: { slot: snapshot.slot },
        value: values,
      };
      break;
    }
    case "getVersion":
      result = { "solana-core": "fixture" };
      break;
    default:
      result = { context: { slot: snapshot.slot }, value: null };
      break;
  }

  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id,
      result,
      ...getModeFields(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ cluster: string }> },
) {
  const { cluster } = await context.params;
  if (cluster !== "mainnet" && cluster !== "devnet") {
    return jsonRpcErrorResponse(
      null,
      -32600,
      `Invalid cluster "${cluster}". Expected "mainnet" or "devnet".`,
      400,
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_BODY_BYTES) {
      return jsonRpcErrorResponse(
        null,
        -32600,
        "Request body exceeds 64 KB limit",
        413,
      );
    }
  }

  let rawBytes: ArrayBuffer;
  try {
    rawBytes = await request.arrayBuffer();
  } catch {
    return jsonRpcErrorResponse(null, -32700, "Failed to read request body", 400);
  }

  if (rawBytes.byteLength > MAX_BODY_BYTES) {
    return jsonRpcErrorResponse(
      null,
      -32600,
      "Request body exceeds 64 KB limit",
      413,
    );
  }

  let parsed: unknown;
  try {
    const rawText = new TextDecoder("utf-8").decode(rawBytes);
    parsed = JSON.parse(rawText);
  } catch {
    return jsonRpcErrorResponse(null, -32700, "Invalid JSON payload", 400);
  }

  if (Array.isArray(parsed)) {
    return jsonRpcErrorResponse(
      null,
      -32600,
      "Batch JSON-RPC requests are not allowed",
      400,
    );
  }

  if (!parsed || typeof parsed !== "object") {
    return jsonRpcErrorResponse(
      null,
      -32600,
      "Request body must be a JSON-RPC object",
      400,
    );
  }

  const rpcBody = parsed as JsonRpcRequestBody;
  const reqId =
    typeof rpcBody.id === "string" ||
    typeof rpcBody.id === "number" ||
    rpcBody.id === null
      ? rpcBody.id
      : null;

  if (typeof rpcBody.method !== "string" || rpcBody.method.length === 0) {
    return jsonRpcErrorResponse(
      reqId,
      -32600,
      'Missing or invalid JSON-RPC "method"',
      400,
    );
  }

  const allowlist =
    cluster === "mainnet" ? MAINNET_ALLOWLIST : DEVNET_ALLOWLIST;
  if (!allowlist.has(rpcBody.method)) {
    return jsonRpcErrorResponse(
      reqId,
      -32601,
      `Method "${rpcBody.method}" is not allowed on ${cluster}`,
      403,
    );
  }

  if (isFixtureMode()) {
    return handleFixtureRpc(reqId, rpcBody.method, rpcBody.params);
  }

  const targetUrl = getSolanaRpcUrl(cluster as SolanaCluster);
  const upstreamPayload = {
    jsonrpc: "2.0",
    id: reqId ?? 1,
    method: rpcBody.method,
    ...(rpcBody.params !== undefined ? { params: rpcBody.params } : {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const response = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify(upstreamPayload),
      signal: controller.signal,
    });

    const rawText = await response.text().catch(() => "");
    const parsedUpstream = tryParseJson(rawText);
    const upstreamRpcErr = extractJsonRpcError(parsedUpstream);

    if (!response.ok) {
      if (upstreamRpcErr) {
        return jsonRpcErrorResponse(
          reqId,
          upstreamRpcErr.code,
          upstreamRpcErr.message,
          200,
        );
      }
      if (response.status === 429) {
        return jsonRpcErrorResponse(
          reqId,
          -32029,
          "Solana RPC rate limited (HTTP 429)",
          200,
        );
      }
      return jsonRpcErrorResponse(
        reqId,
        -32002,
        `Solana RPC responded with HTTP ${response.status}`,
        200,
      );
    }

    if (upstreamRpcErr) {
      return jsonRpcErrorResponse(
        reqId,
        upstreamRpcErr.code,
        upstreamRpcErr.message,
        200,
      );
    }

    if (
      !parsedUpstream ||
      typeof parsedUpstream !== "object" ||
      Array.isArray(parsedUpstream) ||
      !("result" in parsedUpstream)
    ) {
      return jsonRpcErrorResponse(
        reqId,
        -32002,
        "Solana RPC returned an invalid response",
        200,
      );
    }

    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: reqId,
        ...(parsedUpstream as Record<string, unknown>),
        ...getModeFields(),
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    const isAbort =
      error instanceof Error &&
      (error.name === "AbortError" || error.name === "TimeoutError");
    return jsonRpcErrorResponse(
      reqId,
      isAbort ? -32004 : -32002,
      isAbort
        ? "Solana RPC request timed out"
        : "Solana RPC network request failed",
      200,
    );
  } finally {
    clearTimeout(timer);
  }
}
