import "server-only";

import bs58 from "bs58";
import {
  JLP_DECIMALS,
  JLP_MINT_PUBKEY,
  JLP_POOL_PUBKEY,
} from "../jupiter/constants";
import {
  getSolanaRpcUrl,
  isFixtureMode,
  type SolanaCluster,
} from "./env";
import { readFixtureJson } from "./fixtures";
import { fetchJson, UpstreamError } from "./http";

const SNAPSHOT_TTL_MS = 10_000;
// Example balance for offline use. Not a real wallet; the UI labels it as an example.
const FIXTURE_JLP_AMOUNT_RAW = "12345678901";
const FIXTURE_JLP_UI_AMOUNT = 12345.678901;

export class InvalidSolanaAddressError extends Error {
  constructor(address: string) {
    super(`Invalid Solana address: ${address}`);
    this.name = "InvalidSolanaAddressError";
  }
}

export interface SnapshotPool {
  pubkey: string;
  name: string;
  owner: string;
  dataBase64: string;
  custodies: string[];
}

export interface SnapshotCustody {
  pubkey: string;
  owner: string;
  dataBase64: string;
  mint: string;
  tokenAccount: string;
  decimals: number;
  isStable: boolean;
}

export interface SnapshotVault {
  pubkey: string;
  mint: string;
  owner: string;
  amount: string;
  decimals: number;
}

export interface SnapshotJlpSupply {
  amount: string;
  decimals: number;
}

export interface MainnetSnapshot {
  capturedAt: string;
  slot: number;
  rpc: string;
  pool: SnapshotPool;
  custodies: SnapshotCustody[];
  vaults: SnapshotVault[];
  jlpSupply: SnapshotJlpSupply;
}

export interface WalletJlpBalance {
  owner: string;
  amountRaw: string;
  decimals: number;
  uiAmount: number;
}

interface JsonRpcResponse<T> {
  jsonrpc: string;
  id: number | string | null;
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

interface RpcAccountBase64 {
  data: [string, string];
  owner: string;
  lamports: number;
  executable: boolean;
  rentEpoch: number;
}

interface RpcAccountJsonParsed {
  data: {
    program: string;
    parsed: {
      type: string;
      info: {
        mint: string;
        owner: string;
        tokenAmount: {
          amount: string;
          decimals: number;
          uiAmount: number | null;
          uiAmountString: string;
        };
      };
    };
  };
  owner: string;
}

interface RpcContextValue<T> {
  context: { slot: number };
  value: T;
}

interface SnapshotCacheEntry {
  snapshot: MainnetSnapshot;
  expiresAt: number;
}

let snapshotCache: SnapshotCacheEntry | null = null;

export function clearSolanaSnapshotCache(): void {
  snapshotCache = null;
}

export function isValidSolanaAddress(address: string): boolean {
  if (!address || typeof address !== "string") {
    return false;
  }
  try {
    const decoded = bs58.decode(address);
    return decoded.length === 32;
  } catch {
    return false;
  }
}

export async function rpc<T>(
  cluster: SolanaCluster,
  method: string,
  params: unknown[] = [],
  ttlMs = 0,
): Promise<T> {
  const url = getSolanaRpcUrl(cluster);
  const response = await fetchJson<JsonRpcResponse<T>>(
    url,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params,
      }),
    },
    {
      ttlMs,
      upstream: "solana-rpc",
    },
  );

  if (response.error) {
    throw new UpstreamError(
      502,
      "solana-rpc",
      `Solana RPC error (${response.error.code}): ${response.error.message}`,
    );
  }

  if (response.result === undefined) {
    throw new UpstreamError(
      502,
      "solana-rpc",
      `Solana RPC returned empty result for ${method}`,
    );
  }

  return response.result;
}

function parsePoolHeader(bytes: Uint8Array): {
  name: string;
  custodies: string[];
} {
  if (bytes.length < 16) {
    throw new UpstreamError(502, "solana-rpc", "Pool account data truncated");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8; // 8-byte Anchor discriminator
  const nameLen = view.getUint32(offset, true);
  offset += 4;

  if (offset + nameLen + 4 > bytes.length) {
    throw new UpstreamError(502, "solana-rpc", "Pool name length out of bounds");
  }
  const name = new TextDecoder().decode(bytes.subarray(offset, offset + nameLen));
  offset += nameLen;

  const custodyCount = view.getUint32(offset, true);
  offset += 4;

  if (offset + custodyCount * 32 > bytes.length) {
    throw new UpstreamError(
      502,
      "solana-rpc",
      "Pool custody list out of bounds",
    );
  }

  const custodies: string[] = [];
  for (let i = 0; i < custodyCount; i++) {
    custodies.push(bs58.encode(bytes.subarray(offset, offset + 32)));
    offset += 32;
  }

  return { name, custodies };
}

function parseCustodyHeader(bytes: Uint8Array): {
  mint: string;
  tokenAccount: string;
  decimals: number;
  isStable: boolean;
} {
  if (bytes.length < 106) {
    throw new UpstreamError(502, "solana-rpc", "Custody account data truncated");
  }
  const mint = bs58.encode(bytes.subarray(40, 72));
  const tokenAccount = bs58.encode(bytes.subarray(72, 104));
  const decimals = bytes[104]!;
  const isStable = bytes[105]! !== 0;

  return { mint, tokenAccount, decimals, isStable };
}

export async function getJlpSnapshotRaw(): Promise<MainnetSnapshot> {
  if (isFixtureMode()) {
    return readFixtureJson<MainnetSnapshot>("mainnet", "snapshot.json");
  }

  const now = Date.now();
  if (snapshotCache && snapshotCache.expiresAt > now) {
    return snapshotCache.snapshot;
  }

  const poolRes = await rpc<RpcContextValue<RpcAccountBase64 | null>>(
    "mainnet",
    "getAccountInfo",
    [JLP_POOL_PUBKEY, { encoding: "base64" }],
    SNAPSHOT_TTL_MS,
  );

  if (!poolRes.value) {
    throw new UpstreamError(502, "solana-rpc", "JLP pool account not found");
  }

  const poolDataBase64 = poolRes.value.data[0];
  const poolBytes = new Uint8Array(Buffer.from(poolDataBase64, "base64"));
  const { name, custodies: custodyPubkeys } = parsePoolHeader(poolBytes);

  const custodiesRes = await rpc<
    RpcContextValue<Array<RpcAccountBase64 | null>>
  >(
    "mainnet",
    "getMultipleAccounts",
    [custodyPubkeys, { encoding: "base64" }],
    SNAPSHOT_TTL_MS,
  );

  const custodies: SnapshotCustody[] = custodyPubkeys.map((pubkey, idx) => {
    const account = custodiesRes.value[idx];
    if (!account) {
      throw new UpstreamError(
        502,
        "solana-rpc",
        `Custody account ${pubkey} not found`,
      );
    }
    const dataBase64 = account.data[0];
    const bytes = new Uint8Array(Buffer.from(dataBase64, "base64"));
    const parsed = parseCustodyHeader(bytes);
    return {
      pubkey,
      owner: account.owner,
      dataBase64,
      mint: parsed.mint,
      tokenAccount: parsed.tokenAccount,
      decimals: parsed.decimals,
      isStable: parsed.isStable,
    };
  });

  const vaultPubkeys = custodies.map((c) => c.tokenAccount);
  const [vaultsRes, supplyRes] = await Promise.all([
    rpc<RpcContextValue<Array<RpcAccountJsonParsed | null>>>(
      "mainnet",
      "getMultipleAccounts",
      [vaultPubkeys, { encoding: "jsonParsed" }],
      SNAPSHOT_TTL_MS,
    ),
    rpc<
      RpcContextValue<{
        amount: string;
        decimals: number;
      }>
    >("mainnet", "getTokenSupply", [JLP_MINT_PUBKEY], SNAPSHOT_TTL_MS),
  ]);

  const vaults: SnapshotVault[] = vaultPubkeys.map((pubkey, idx) => {
    const account = vaultsRes.value[idx];
    const info = account?.data?.parsed?.info;
    if (!info) {
      throw new UpstreamError(
        502,
        "solana-rpc",
        `Vault token account ${pubkey} not found`,
      );
    }
    return {
      pubkey,
      mint: info.mint,
      owner: info.owner,
      amount: info.tokenAmount.amount,
      decimals: info.tokenAmount.decimals,
    };
  });

  let rpcHost = "solana-rpc";
  try {
    rpcHost = new URL(getSolanaRpcUrl("mainnet")).hostname;
  } catch {
    // keep default
  }

  const snapshot: MainnetSnapshot = {
    capturedAt: new Date().toISOString(),
    slot: poolRes.context.slot,
    rpc: rpcHost,
    pool: {
      pubkey: JLP_POOL_PUBKEY,
      name,
      owner: poolRes.value.owner,
      dataBase64: poolDataBase64,
      custodies: custodyPubkeys,
    },
    custodies,
    vaults,
    jlpSupply: {
      amount: supplyRes.value.amount,
      decimals: supplyRes.value.decimals,
    },
  };

  snapshotCache = {
    snapshot,
    expiresAt: Date.now() + SNAPSHOT_TTL_MS,
  };

  return snapshot;
}

export async function getJlpBalance(owner: string): Promise<WalletJlpBalance> {
  if (!isValidSolanaAddress(owner)) {
    throw new InvalidSolanaAddressError(owner);
  }

  if (isFixtureMode()) {
    return {
      owner,
      amountRaw: FIXTURE_JLP_AMOUNT_RAW,
      decimals: JLP_DECIMALS,
      uiAmount: FIXTURE_JLP_UI_AMOUNT,
    };
  }

  const res = await rpc<
    RpcContextValue<Array<{ pubkey: string; account: RpcAccountJsonParsed }>>
  >(
    "mainnet",
    "getTokenAccountsByOwner",
    [owner, { mint: JLP_MINT_PUBKEY }, { encoding: "jsonParsed" }],
    10_000,
  );

  let totalRaw = 0n;
  let decimals = JLP_DECIMALS;

  for (const item of res.value) {
    const tokenAmount = item.account?.data?.parsed?.info?.tokenAmount;
    if (!tokenAmount) {
      continue;
    }
    totalRaw += BigInt(tokenAmount.amount);
    decimals = tokenAmount.decimals;
  }

  const uiAmount = Number(totalRaw) / 10 ** decimals;

  return {
    owner,
    amountRaw: totalRaw.toString(),
    decimals,
    uiAmount,
  };
}
