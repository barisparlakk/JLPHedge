import bs58 from "bs58";
import nacl from "tweetnacl";
import { describe, expect, it } from "vitest";
import { POST } from "../../src/app/api/policy/verify/route";

function post(body: unknown, raw?: string) {
  return POST(
    new Request("http://localhost/api/policy/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: raw ?? JSON.stringify(body),
    }),
  );
}

const kp = nacl.sign.keyPair();
const message = "JLPHedge hedge policy v1\nHash: abc\nThis signature costs nothing and moves no funds.";
const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey));
const publicKey = bs58.encode(kp.publicKey);

describe("POST /api/policy/verify", () => {
  it("accepts a valid signature", async () => {
    const res = await post({ publicKey, message, signature });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ valid: true });
  });

  it("rejects a tampered message", async () => {
    const res = await post({ publicKey, message: message + "!", signature });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ valid: false });
  });

  it("rejects a signature from another key", async () => {
    const other = nacl.sign.keyPair();
    const res = await post({ publicKey: bs58.encode(other.publicKey), message, signature });
    expect(await res.json()).toEqual({ valid: false });
  });

  it("returns 400 for bad base58 or wrong lengths", async () => {
    expect((await post({ publicKey: "0OIl", message, signature })).status).toBe(400);
    expect((await post({ publicKey, message, signature: "not-base58!" })).status).toBe(400);
    expect((await post({ publicKey: bs58.encode(kp.publicKey.slice(0, 31)), message, signature })).status).toBe(400);
    expect((await post({ publicKey, message, signature: bs58.encode(new Uint8Array(63)) })).status).toBe(400);
  });

  it("returns 400 for missing, invalid or oversized input", async () => {
    expect((await post({ publicKey, signature })).status).toBe(400);
    expect((await post({ publicKey, message: "", signature })).status).toBe(400);
    expect((await post({ publicKey, message: "x".repeat(2001), signature })).status).toBe(400);
    expect((await post(null, "{nope")).status).toBe(400);
    expect((await post([1, 2])).status).toBe(400);
    expect((await post({ publicKey, message: "x".repeat(9000), signature })).status).toBe(413);
  });
});
