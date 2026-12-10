"use client";

import { useCallback, useState } from "react";
import bs58 from "bs58";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  canonicalJson,
  policyMessage,
  sha256Hex,
  type HedgePolicy,
} from "./policy";

export type SignPolicyState = {
  status: "idle" | "signing" | "verifying" | "done" | "error";
  signature: string | null;
  hash: string | null;
  valid: boolean | null;
  error: string | null;
};

const IDLE: SignPolicyState = {
  status: "idle",
  signature: null,
  hash: null,
  valid: null,
  error: null,
};

export function isRejection(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /reject|denied|declin|cancel|refus/i.test(text);
}

export function useSignPolicy() {
  const { publicKey, signMessage } = useWallet();
  const [state, setState] = useState<SignPolicyState>(IDLE);

  const sign = useCallback(
    async (policy: HedgePolicy): Promise<SignPolicyState> => {
      const fail = (error: string, hash: string | null = null) => {
        const next: SignPolicyState = { ...IDLE, status: "error", hash, error };
        setState(next);
        return next;
      };

      if (!publicKey) {
        return fail("Connect a wallet first");
      }
      if (!signMessage) {
        return fail("Your wallet doesn't support message signing");
      }

      let hash: string;
      let message: string;
      try {
        hash = await sha256Hex(canonicalJson(policy));
        message = policyMessage(policy, hash);
      } catch (err) {
        return fail(
          err instanceof Error ? err.message : "Could not prepare the policy",
        );
      }

      setState({ ...IDLE, status: "signing", hash });
      let signature: string;
      try {
        const bytes = await signMessage(new TextEncoder().encode(message));
        signature = bs58.encode(bytes);
      } catch (err) {
        return fail(
          isRejection(err)
            ? "Signature request was rejected"
            : err instanceof Error && err.message
              ? err.message
              : "Signing failed",
          hash,
        );
      }

      setState({ ...IDLE, status: "verifying", hash, signature });
      try {
        const res = await fetch("/api/policy/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            publicKey: publicKey.toBase58(),
            message,
            signature,
          }),
        });
        const body = (await res.json()) as { valid?: boolean; error?: string };
        if (!res.ok || typeof body.valid !== "boolean") {
          throw new Error(body.error ?? `Verification failed (${res.status})`);
        }
        const next: SignPolicyState = {
          status: "done",
          signature,
          hash,
          valid: body.valid,
          error: null,
        };
        setState(next);
        return next;
      } catch (err) {
        const next: SignPolicyState = {
          status: "error",
          signature,
          hash,
          valid: null,
          error: err instanceof Error ? err.message : "Verification failed",
        };
        setState(next);
        return next;
      }
    },
    [publicKey, signMessage],
  );

  const reset = useCallback(() => setState(IDLE), []);

  return { ...state, sign, reset };
}
