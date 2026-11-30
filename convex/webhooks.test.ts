import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures.test-helpers";
import { hmacSha256Hex } from "./lib/crypto";

const DAY = 86_400_000;
const SECRET = "test-webhook-secret-0123456789abcdef";
let emails = 0;

beforeEach(() => {
  emails = 0;
  vi.stubEnv("SITE_URL", "https://app.example");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_FROM", "Sunshine <enroll@example.com>");
  vi.stubEnv("ENROLLMENT_WEBHOOK_SECRET", SECRET);
  vi.stubGlobal("fetch", vi.fn(async () => { emails++; return new Response("{}", { status: 200 }); }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function setup(capacity = 40) {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const start = Date.now() + 7 * DAY;
  const { cohortId } = await owner.as.mutation(api.cohorts.create, { workspaceId, name: "Feb Class D", startDate: start, endDate: start + 5 * DAY, capacity });
  return { t, owner, cohortId };
}

async function post(t: ReturnType<typeof makeTest>, payload: unknown, opts: { secret?: string; ts?: number } = {}) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor((opts.ts ?? Date.now()) / 1000));
  const sig = await hmacSha256Hex(opts.secret ?? SECRET, `${ts}.${body}`);
  return await t.fetch("/webhooks/enrollment", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Sunshine-Timestamp": ts, "X-Sunshine-Signature": sig },
    body,
  });
}

test("a signed enrollment creates an invite and emails the student; retries are idempotent", async () => {
  const { t, owner, cohortId } = await setup();
  const payload = { orderId: "ORD-1", cohortId, email: "stu@example.test", name: "Stu Dent" };

  const r1 = await post(t, payload);
  expect(r1.status).toBe(200);
  expect(await r1.json()).toMatchObject({ status: "created" });
  const r2 = await post(t, payload);
  expect(await r2.json()).toMatchObject({ status: "duplicate" });

  expect(emails).toBe(1);
  const invites = await owner.as.query(api.invites.listForCohort, { cohortId });
  expect(invites).toHaveLength(1);
  expect(invites[0].source).toBe("webhook");
  expect(invites[0].externalOrderId).toBe("ORD-1");
});

test("rejects bad signatures, stale timestamps, bad bodies, unknown classes and full classes", async () => {
  const { t, cohortId } = await setup(1);
  const ok = { orderId: "O1", cohortId, email: "a@example.test", name: "A" };

  expect((await post(t, ok, { secret: "wrong" })).status).toBe(401);
  expect((await post(t, ok, { ts: Date.now() - 10 * 60_000 })).status).toBe(401);
  expect((await post(t, { ...ok, email: "nope" })).status).toBe(400);
  expect((await post(t, { ...ok, cohortId: "not-a-real-id" })).status).toBe(404);
  expect((await post(t, ok)).status).toBe(200);
  expect((await post(t, { ...ok, orderId: "O2", email: "b@example.test" })).status).toBe(409);
});

test("webhook is disabled until a secret is configured", async () => {
  vi.stubEnv("ENROLLMENT_WEBHOOK_SECRET", "");
  const { t, cohortId } = await setup();
  expect((await post(t, { orderId: "O1", cohortId, email: "a@example.test", name: "A" })).status).toBe(503);
});

test("public class list shows upcoming classes with seats left", async () => {
  const { t, cohortId } = await setup(2);
  await post(t, { orderId: "O1", cohortId, email: "a@example.test", name: "A" });

  const res = await t.fetch("/public/cohorts", { method: "GET" });
  expect(res.status).toBe(200);
  expect(res.headers.get("access-control-allow-origin")).toBe("*");
  const list = (await res.json()) as Array<{ id: string; seatsLeft: number }>;
  expect(list).toEqual([expect.objectContaining({ id: cohortId, seatsLeft: 1 })]);
});

test("a webhook secret shorter than 32 characters counts as not configured", async () => {
  const { t, cohortId } = await setup();
  vi.stubEnv("ENROLLMENT_WEBHOOK_SECRET", "short-secret");
  const res = await post(t, { orderId: "ORD-S", cohortId, email: "s@example.test", name: "Stu Dent" }, { secret: "short-secret" });
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ error: "Enrollment webhook is not configured" });
});
