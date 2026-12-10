import { NextResponse } from "next/server";
import bs58 from "bs58";
import nacl from "tweetnacl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 8 * 1024;
const MAX_MESSAGE_CHARS = 2000;

function bad(message: string, status = 400) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function decodeBase58(value: unknown, bytes: number): Uint8Array | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 128) {
    return null;
  }
  try {
    const decoded = bs58.decode(value);
    return decoded.length === bytes ? decoded : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return bad("Failed to read request body");
  }
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return bad("Request body exceeds 8 KB limit", 413);
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("Invalid JSON payload");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return bad("Body must be a JSON object");
  }

  const { publicKey, message, signature } = body as Record<string, unknown>;
  const pk = decodeBase58(publicKey, 32);
  if (!pk) {
    return bad("publicKey must be a base58-encoded 32-byte key");
  }
  const sig = decodeBase58(signature, 64);
  if (!sig) {
    return bad("signature must be a base58-encoded 64-byte signature");
  }
  if (
    typeof message !== "string" ||
    message.length === 0 ||
    message.length > MAX_MESSAGE_CHARS
  ) {
    return bad(`message must be a string of 1-${MAX_MESSAGE_CHARS} characters`);
  }

  const valid = nacl.sign.detached.verify(
    new TextEncoder().encode(message),
    sig,
    pk,
  );
  return NextResponse.json(
    { valid },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
