"use client";

import { useCallback, useState } from "react";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  buildMemoTransaction,
  DEVNET_FAUCET_URL,
  explorerTxUrl,
  mapAirdropError,
  mapMemoError,
  MIN_MEMO_BALANCE_LAMPORTS,
  waitForSignature,
} from "./memo";
import { useDevnetConnection } from "./providers";
import { isRejection } from "./useSignPolicy";

export type MemoState = {
  status:
    | "idle"
    | "airdropping"
    | "building"
    | "signing"
    | "sending"
    | "confirming"
    | "confirmed"
    | "error";
  signature: string | null;
  explorerUrl: string | null;
  error: string | null;
  faucetUrl: string;
};

const IDLE: MemoState = {
  status: "idle",
  signature: null,
  explorerUrl: null,
  error: null,
  faucetUrl: DEVNET_FAUCET_URL,
};

export type AirdropResult =
  | { ok: true; signature: string }
  | { ok: false; error: string; faucetUrl: string };

export function useDevnetMemo() {
  const connection = useDevnetConnection();
  const { publicKey, signTransaction } = useWallet();
  const [state, setState] = useState<MemoState>(IDLE);

  const balance = useCallback(
    async (pubkey: PublicKey | string): Promise<number> => {
      const key = typeof pubkey === "string" ? new PublicKey(pubkey) : pubkey;
      return (await connection.getBalance(key, "confirmed")) / LAMPORTS_PER_SOL;
    },
    [connection],
  );

  const airdrop = useCallback(
    async (pubkey: PublicKey | string): Promise<AirdropResult> => {
      const key = typeof pubkey === "string" ? new PublicKey(pubkey) : pubkey;
      setState({ ...IDLE, status: "airdropping" });
      try {
        const signature = await connection.requestAirdrop(key, LAMPORTS_PER_SOL);
        const result = await waitForSignature(connection, signature);
        if (result.state !== "confirmed") {
          throw new Error(
            result.state === "failed"
              ? `Airdrop failed: ${result.error}`
              : "Airdrop was not confirmed in time",
          );
        }
        setState(IDLE);
        return { ok: true, signature };
      } catch (err) {
        const error = mapAirdropError(err);
        setState({ ...IDLE, status: "error", error, faucetUrl: DEVNET_FAUCET_URL });
        return { ok: false, error, faucetUrl: DEVNET_FAUCET_URL };
      }
    },
    [connection],
  );

  const writeMemo = useCallback(
    async (hash: string): Promise<MemoState> => {
      const fail = (error: string, extra: Partial<MemoState> = {}) => {
        const next: MemoState = { ...IDLE, status: "error", error, ...extra };
        setState(next);
        return next;
      };

      if (!publicKey) {
        return fail("Connect a wallet first");
      }
      if (!signTransaction) {
        return fail("Your wallet doesn't support transaction signing");
      }

      try {
        setState({ ...IDLE, status: "building" });
        const lamports = await connection.getBalance(publicKey, "confirmed");
        if (lamports < MIN_MEMO_BALANCE_LAMPORTS) {
          return fail(
            "Devnet balance is below 0.001 SOL. Get free devnet SOL at faucet.solana.com, then try again.",
            { faucetUrl: DEVNET_FAUCET_URL },
          );
        }
        const { blockhash, lastValidBlockHeight } =
          await connection.getLatestBlockhash("confirmed");
        const tx = buildMemoTransaction(
          publicKey,
          blockhash,
          hash,
          lastValidBlockHeight,
        );

        setState({ ...IDLE, status: "signing" });
        let signed;
        try {
          signed = await signTransaction(tx);
        } catch (err) {
          return fail(mapMemoError(err, isRejection(err)));
        }

        setState({ ...IDLE, status: "sending" });
        const signature = await connection.sendRawTransaction(
          signed.serialize(),
          { skipPreflight: false, preflightCommitment: "confirmed" },
        );
        const explorerUrl = explorerTxUrl(signature);

        setState({ ...IDLE, status: "confirming", signature, explorerUrl });
        const result = await waitForSignature(connection, signature);
        if (result.state === "confirmed") {
          const next: MemoState = {
            ...IDLE,
            status: "confirmed",
            signature,
            explorerUrl,
          };
          setState(next);
          return next;
        }
        return fail(
          result.state === "failed"
            ? "The devnet memo transaction failed onchain. Try again."
            : "Transaction was not confirmed within 45 seconds. Check the explorer link.",
          { signature, explorerUrl },
        );
      } catch (err) {
        return fail(mapMemoError(err, isRejection(err)));
      }
    },
    [connection, publicKey, signTransaction],
  );

  const reset = useCallback(() => setState(IDLE), []);

  return { ...state, airdrop, balance, writeMemo, reset };
}
