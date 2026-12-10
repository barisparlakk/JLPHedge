// Pure transaction builder and confirmation poller. No wallet or React imports.
import { Buffer } from "buffer";
import {
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { memoText } from "./policy";

export const MEMO_PROGRAM_ID = new PublicKey(
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
);

export const DEVNET_FAUCET_URL = "https://faucet.solana.com";
export const MIN_MEMO_BALANCE_LAMPORTS = 1_000_000; // 0.001 SOL
export const POLL_INTERVAL_MS = 1500;
export const POLL_TIMEOUT_MS = 45_000;

export function explorerTxUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

/** One Memo v2 instruction, signed by (and paid for by) the wallet. */
export function buildMemoTransaction(
  feePayer: PublicKey,
  blockhash: string,
  hash: string,
  lastValidBlockHeight?: number,
): Transaction {
  const ix = new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: [{ pubkey: feePayer, isSigner: true, isWritable: false }],
    data: Buffer.from(memoText(hash), "utf8"),
  });
  const tx = new Transaction({
    feePayer,
    blockhash,
    lastValidBlockHeight: lastValidBlockHeight ?? 0,
  });
  tx.add(ix);
  return tx;
}

export interface SignatureStatusSource {
  getSignatureStatuses(signatures: string[]): Promise<{
    value: Array<{
      err: unknown;
      confirmationStatus?: string | null;
    } | null>;
  }>;
}

export type PollResult =
  | { state: "confirmed"; confirmationStatus: string }
  | { state: "failed"; error: string }
  | { state: "timeout" };

/** HTTP-only confirmation: polls getSignatureStatuses, never opens a websocket. */
export async function waitForSignature(
  source: SignatureStatusSource,
  signature: string,
  opts: {
    intervalMs?: number;
    timeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
  } = {},
): Promise<PollResult> {
  const intervalMs = opts.intervalMs ?? POLL_INTERVAL_MS;
  const timeoutMs = opts.timeoutMs ?? POLL_TIMEOUT_MS;
  const sleep =
    opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const deadline = now() + timeoutMs;

  while (true) {
    try {
      const { value } = await source.getSignatureStatuses([signature]);
      const status = value[0];
      if (status) {
        if (status.err) {
          return { state: "failed", error: JSON.stringify(status.err) };
        }
        if (
          status.confirmationStatus === "confirmed" ||
          status.confirmationStatus === "finalized"
        ) {
          return {
            state: "confirmed",
            confirmationStatus: status.confirmationStatus,
          };
        }
      }
    } catch {
      // Transient proxy or network error: keep polling until the deadline.
    }
    if (now() + intervalMs > deadline) {
      return { state: "timeout" };
    }
    await sleep(intervalMs);
  }
}
