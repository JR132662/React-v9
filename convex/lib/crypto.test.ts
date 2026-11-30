import { expect, test } from "vitest";
import { hmacSha256Hex, newToken, sha256Hex, verifySignature, SIGNATURE_TOLERANCE_MS } from "./crypto";

test("sha256 matches the standard test vector", async () => {
  expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("a correctly signed, fresh request verifies; tampering, staleness and junk do not", async () => {
  const now = Date.UTC(2027, 0, 15, 12);
  const ts = String(Math.floor(now / 1000));
  const body = '{"orderId":"A1"}';
  const sig = await hmacSha256Hex("s3cret", `${ts}.${body}`);

  expect(await verifySignature({ secret: "s3cret", timestamp: ts, body, signature: sig, now })).toBe("ok");
  expect(await verifySignature({ secret: "s3cret", timestamp: ts, body, signature: sig.toUpperCase(), now })).toBe("ok");
  expect(await verifySignature({ secret: "s3cret", timestamp: ts, body: body + " ", signature: sig, now })).toBe("bad");
  expect(await verifySignature({ secret: "other", timestamp: ts, body, signature: sig, now })).toBe("bad");
  expect(await verifySignature({ secret: "s3cret", timestamp: ts, body, signature: sig, now: now + SIGNATURE_TOLERANCE_MS + 1000 })).toBe("stale");
  expect(await verifySignature({ secret: "s3cret", timestamp: "abc", body, signature: sig, now })).toBe("bad");
});

test("tokens are long, URL-safe, unique, and hash deterministically", async () => {
  const a = await newToken();
  const b = await newToken();
  expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(a.token).not.toBe(b.token);
  expect(a.hash).toBe(await sha256Hex(a.token));
});
