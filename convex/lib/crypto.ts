const enc = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(input: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(input))));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message))));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** How far the sender's clock (timestamp header, in seconds) may be from ours. */
export const SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000;

/** Verifies `signature` = hex(HMAC-SHA256(secret, `${timestamp}.${body}`)). */
export async function verifySignature(input: {
  secret: string;
  timestamp: string;
  body: string;
  signature: string;
  now: number;
}): Promise<"ok" | "stale" | "bad"> {
  if (!/^\d{9,11}$/.test(input.timestamp)) return "bad";
  if (Math.abs(input.now - Number(input.timestamp) * 1000) > SIGNATURE_TOLERANCE_MS) return "stale";
  const expected = await hmacSha256Hex(input.secret, `${input.timestamp}.${input.body}`);
  return constantTimeEqual(expected, input.signature.trim().toLowerCase()) ? "ok" : "bad";
}

/** 32 random bytes as a URL-safe token, plus its SHA-256 hash (the only thing we store).
 *  Call from actions/HTTP actions only; mutations are deterministic. */
export async function newToken(): Promise<{ token: string; hash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = toBase64Url(bytes);
  return { token, hash: await sha256Hex(token) };
}
