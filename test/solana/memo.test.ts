import nacl from "tweetnacl";
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  buildMemoTransaction,
  MEMO_PROGRAM_ID,
  waitForSignature,
} from "../../src/lib/solana-client/memo";
import { memoText } from "../../src/lib/solana-client/policy";

const HASH = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const BLOCKHASH = "EETubP5AKHgjPAhzPAFcb8BAY1hMH639CWCFTqi3hq1k";

describe("buildMemoTransaction", () => {
  it("builds one Memo v2 instruction signed by the fee payer", () => {
    const payer = Keypair.fromSeed(nacl.randomBytes(32));
    const tx = buildMemoTransaction(payer.publicKey, BLOCKHASH, HASH, 99);

    expect(MEMO_PROGRAM_ID.toBase58()).toBe("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
    expect(tx.feePayer?.equals(payer.publicKey)).toBe(true);
    expect(tx.recentBlockhash).toBe(BLOCKHASH);
    expect(tx.instructions).toHaveLength(1);

    const ix = tx.instructions[0]!;
    expect(ix.programId.equals(MEMO_PROGRAM_ID)).toBe(true);
    expect(ix.keys).toHaveLength(1);
    expect(ix.keys[0]!.pubkey.equals(payer.publicKey)).toBe(true);
    expect(ix.keys[0]!.isSigner).toBe(true);
    expect(new TextDecoder().decode(ix.data)).toBe(memoText(HASH));
    expect(Array.from(ix.data)).toEqual(Array.from(new TextEncoder().encode(`jlphedge:v1:${HASH}`)));
  });

  it("serializes after signing with the payer key", () => {
    const payer = Keypair.fromSeed(nacl.randomBytes(32));
    const tx = buildMemoTransaction(payer.publicKey, BLOCKHASH, HASH);
    tx.sign(payer);
    expect(tx.verifySignatures()).toBe(true);
    expect(tx.serialize().length).toBeGreaterThan(64);
    expect(tx.signature).not.toBeNull();
    expect(new PublicKey(tx.feePayer!).toBase58()).toBe(payer.publicKey.toBase58());
  });
});

function fakeSource(responses: Array<{ err?: unknown; confirmationStatus?: string } | null>) {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    async getSignatureStatuses() {
      const value = responses[Math.min(calls, responses.length - 1)] ?? null;
      calls += 1;
      return { value: [value && { err: value.err ?? null, confirmationStatus: value.confirmationStatus }] };
    },
  };
}

function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

describe("waitForSignature", () => {
  it("polls until confirmed", async () => {
    const src = fakeSource([null, { confirmationStatus: "processed" }, { confirmationStatus: "confirmed" }]);
    const res = await waitForSignature(src, "sig", fakeClock());
    expect(res).toEqual({ state: "confirmed", confirmationStatus: "confirmed" });
    expect(src.calls).toBe(3);
  });

  it("reports an on-chain failure", async () => {
    const src = fakeSource([{ err: { InstructionError: [0, "Custom"] } }]);
    const res = await waitForSignature(src, "sig", fakeClock());
    expect(res.state).toBe("failed");
  });

  it("times out after 45s with 1.5s polls", async () => {
    const src = fakeSource([null]);
    const res = await waitForSignature(src, "sig", fakeClock());
    expect(res).toEqual({ state: "timeout" });
    expect(src.calls).toBe(31);
  });
});
