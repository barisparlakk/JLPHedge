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
export const AIRDROP_ERROR_MESSAGE =
  "Devnet's faucet did not answer. Get free devnet SOL at faucet.solana.com, then try again.";
export const MIN_MEMO_BALANCE_LAMPORTS = 1_000_000; // 0.001 SOL
export const POLL_INTERVAL_MS = 1500;
export const POLL_TIMEOUT_MS = 45_000;

/** Maps any devnet airdrop failure to a single plain message; raw library text never reaches the UI. */
export function mapAirdropError(_err?: unknown): string {
  void _err;
  return AIRDROP_ERROR_MESSAGE;
}

/** Maps any devnet memo failure to a plain message; raw library text never reaches the UI. */
export function mapMemoError(err: unknown, rejected = false): string {
  if (rejected) {
    return "Transaction request was rejected";
  }
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (/below 0\.001|insufficient|attempt to debit|0x1/i.test(raw)) {
    return "Devnet balance is below 0.001 SOL. Get free devnet SOL at faucet.solana.com, then try again.";
  }
  if (/blockhash|expired/i.test(raw)) {
    return "The devnet transaction expired before it landed. Try again.";
  }
  if (/429|rate|limit|too many/i.test(raw)) {
    return "Solana devnet is busy right now. Wait a moment and try again.";
  }
  return "Could not write the memo to Solana devnet. Try again in a moment.";
}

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
