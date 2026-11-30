# Sunshine Security School: Plan 2B (Enrollment and Onboarding) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a student pays on the marketing website, they get an email with a one-time link. They create an account, join the class, finish onboarding (legal name and phone, government photo ID plus selfie, camera and mic check, class rules), and land on a student home page that shows their next session. Admins can also invite a student by hand from the class screen.

**Architecture:**
- **Invites table.** Each invite holds a seat in a class and is identified by a random token. Only the token's SHA-256 hash is stored.
- **Token creation.** Tokens are created only in Convex actions or HTTP actions, where randomness is real, never in mutations.
- **Webhook.** The marketing site calls a signed Convex HTTP endpoint. The signature is HMAC-SHA256 over `timestamp.body`, with a 5-minute window, and calls are idempotent on the order ID.
- **Invite email.** Sent through the Resend REST API from the same action.
- **Onboarding storage.** Onboarding state lives in a `studentProfiles` table. ID and selfie images go in private Convex storage, and only admins, instructors and auditors can ever get URLs to them (Plan 3 adds the instructor's live ID verification).

**Tech Stack:** Next.js 16, React 19, Convex 1.31 (HTTP actions, actions, storage), @convex-dev/auth, Web Crypto, Resend REST API, Vitest and convex-test.

**Spec:** `docs/superpowers/specs/2026-11-28-sunshine-security-school-design.md`, section 5 (student flow), plus Rule 5N-1.140(1)(f)5 (photo ID) and (f)7 (single device, which goes into the class rules).

**Conventions for every task:**
- Test fixtures are in `convex/testing/fixtures.test-helpers.ts`:
  - `makeTest()`
  - `makeUser(t, name)` → `{ userId, as }`; the email is the name lowercased with spaces as dots, `@example.test`
  - `makeSchool(t, ownerId)` → `{ workspaceId, channelId }`
  - `addMember(t, workspaceId, userId, role)`
- Run `npx convex codegen` after Convex changes. Never run `npx convex deploy`.
- No `any`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (as a second `-m`).
- User-facing errors thrown from Convex functions use `ConvexError` with a plain string, so the UI and the webhook can show `error.data`.

**Environment variables (Convex):** `npx convex env set NAME value`

| Name | Purpose |
|---|---|
| `SITE_URL` | App base URL. Convex Auth already uses it. Example: `http://localhost:3000` |
| `ENROLLMENT_WEBHOOK_SECRET` | Shared secret with the marketing site (32+ random chars) |
| `RESEND_API_KEY` | Resend API key |
| `EMAIL_FROM` | Example: `Sunshine Security School <enroll@yourdomain.com>` (domain verified in Resend) |

---

## File map

| Action | Path | Responsibility |
|---|---|---|
| Create | `convex/lib/crypto.ts` (+ test) | HMAC signing and verification, SHA-256, random tokens |
| Create | `convex/lib/enrollmentPayload.ts` (+ test) | Validate the webhook JSON |
| Create | `convex/lib/onboarding.ts` (+ test) | ID types, class rules text and version, step logic, phone normalization |
| Create | `convex/lib/inviteEmail.ts` | Build and send the invite email through Resend |
| Create | `convex/invites.ts` (+ test) | Issue, preview, accept, resend, revoke and list invites |
| Create | `convex/webhooks.ts` (+ test) | `POST /webhooks/enrollment`, `GET /public/cohorts` |
| Create | `convex/onboarding.ts` (+ test) | Student onboarding steps; where to send a user after sign-in |
| Modify | `convex/schema.ts`, `convex/http.ts`, `convex/cohorts.ts`, `convex/enrollments.ts` | Tables, routes, seat counting |
| Create | `src/app/invite/[token]/page.tsx` | Accept an invite (sign up or sign in, then join) |
| Create | `src/app/workspaces/[workspaceId]/onboarding/page.tsx` + `src/features/onboarding/components/*.tsx` | Onboarding wizard |
| Create | `src/app/workspaces/[workspaceId]/home/page.tsx` | Student home |
| Create | `src/features/admin/components/invite-panel.tsx` | Invite a student and see pending invites |
| Modify | `src/middleware.ts`, `src/features/auth/components/signin-card.tsx`, `signup-card.tsx`, `src/app/workspaces/[workspaceId]/page.tsx`, `.../admin/cohorts/[cohortId]/page.tsx`, `README.md` | Public invite route, auth redirect, routing, docs |

---

### Task 1: Crypto, payload and onboarding rules (pure modules)

**Files:** Create `convex/lib/crypto.ts`, `convex/lib/crypto.test.ts`, `convex/lib/enrollmentPayload.ts`, `convex/lib/enrollmentPayload.test.ts`, `convex/lib/onboarding.ts`, `convex/lib/onboarding.test.ts`

- [ ] **Step 1: Write the failing tests**

`convex/lib/crypto.test.ts`:
```ts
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
```

`convex/lib/enrollmentPayload.test.ts`:
```ts
import { expect, test } from "vitest";
import { parseEnrollment } from "./enrollmentPayload";

test("accepts a complete payload and trims fields", () => {
  const r = parseEnrollment({ orderId: " A-100 ", cohortId: "k1", email: " Stu@Example.com ", name: " Stu Dent ", phone: "407-555-0100" });
  expect(r).toEqual({ ok: true, value: { orderId: "A-100", cohortId: "k1", email: "stu@example.com", name: "Stu Dent", phone: "407-555-0100" } });
});

test("rejects missing or malformed fields", () => {
  expect(parseEnrollment(null).ok).toBe(false);
  expect(parseEnrollment({ cohortId: "k1", email: "a@b.co", name: "A" }).ok).toBe(false);
  expect(parseEnrollment({ orderId: "1", cohortId: "k1", email: "not-an-email", name: "A" }).ok).toBe(false);
  expect(parseEnrollment({ orderId: "1", cohortId: "k1", email: "a@b.co", name: "" }).ok).toBe(false);
  expect(parseEnrollment({ orderId: "x".repeat(201), cohortId: "k1", email: "a@b.co", name: "A" }).ok).toBe(false);
});
```

`convex/lib/onboarding.test.ts`:
```ts
import { expect, test } from "vitest";
import { onboardingSteps, normalizeUsPhone, RULES_VERSION, ID_TYPES, CLASS_RULES } from "./onboarding";

test("steps complete only when every part is done with the current rules version", () => {
  expect(onboardingSteps(null)).toEqual({ profile: false, id: false, device: false, rules: false, complete: false });
  const done = { legalName: "Stu Dent", phone: "(407) 555-0100", idSubmittedAt: 1, deviceCheckedAt: 2, rulesVersion: RULES_VERSION };
  expect(onboardingSteps(done).complete).toBe(true);
  expect(onboardingSteps({ ...done, rulesVersion: "old" }).rules).toBe(false);
});

test("US phone numbers normalize; others are rejected", () => {
  expect(normalizeUsPhone("407-555-0100")).toBe("(407) 555-0100");
  expect(normalizeUsPhone("+1 (407) 555 0100")).toBe("(407) 555-0100");
  expect(normalizeUsPhone("555-0100")).toBeNull();
});

test("only U.S. state or federal photo IDs are offered; rules mention one device and challenges", () => {
  expect(ID_TYPES.map((t) => t.value)).toContain("fl_driver_license");
  expect(ID_TYPES.map((t) => t.value)).toContain("us_passport");
  expect(CLASS_RULES.join(" ")).toMatch(/one device/i);
  expect(CLASS_RULES.join(" ")).toMatch(/2 hours/);
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run convex/lib/crypto.test.ts convex/lib/enrollmentPayload.test.ts convex/lib/onboarding.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `convex/lib/crypto.ts`**

```ts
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
```

- [ ] **Step 4: Implement `convex/lib/enrollmentPayload.ts`**

```ts
export type EnrollmentPayload = { orderId: string; cohortId: string; email: string; name: string; phone?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s && s.length <= max ? s : null;
}

/** Validates the JSON body the marketing site sends to POST /webhooks/enrollment. */
export function parseEnrollment(input: unknown): { ok: true; value: EnrollmentPayload } | { ok: false; error: string } {
  if (typeof input !== "object" || input === null) return { ok: false, error: "Body must be a JSON object" };
  const o = input as Record<string, unknown>;
  const orderId = str(o.orderId, 200);
  const cohortId = str(o.cohortId, 100);
  const name = str(o.name, 200);
  const emailRaw = str(o.email, 320);
  const email = emailRaw?.toLowerCase() ?? null;
  if (!orderId) return { ok: false, error: "orderId is required" };
  if (!cohortId) return { ok: false, error: "cohortId is required" };
  if (!email || !EMAIL_RE.test(email)) return { ok: false, error: "A valid email is required" };
  if (!name) return { ok: false, error: "name is required" };
  const phone = o.phone === undefined ? undefined : str(o.phone, 40) ?? undefined;
  return { ok: true, value: phone ? { orderId, cohortId, email, name, phone } : { orderId, cohortId, email, name } };
}
```

- [ ] **Step 5: Implement `convex/lib/onboarding.ts`**

```ts
/** Accepted IDs: U.S. state or federal photo ID (Rule 5N-1.140(1)(f)5). */
export const ID_TYPES = [
  { value: "fl_driver_license", label: "Florida driver license" },
  { value: "fl_id_card", label: "Florida ID card" },
  { value: "other_state_driver_license", label: "Other U.S. state driver license" },
  { value: "other_state_id_card", label: "Other U.S. state ID card" },
  { value: "us_passport", label: "U.S. passport" },
  { value: "us_passport_card", label: "U.S. passport card" },
  { value: "military_id", label: "U.S. military ID" },
  { value: "permanent_resident_card", label: "Permanent resident card" },
] as const;

export type IdType = (typeof ID_TYPES)[number]["value"];

/** Bump when CLASS_RULES changes; students re-accept. */
export const RULES_VERSION = "2026-11-30";

export const CLASS_RULES: readonly string[] = [
  "Keep your camera on and your face visible for the whole class.",
  "Use one device only. Signing in on a second device signs the first one out and alerts the instructor.",
  "Answer the attendance check-in that appears at least every 2 hours. Missing it and the retry 5 minutes later marks you absent.",
  "Classes are taught live by a licensed instructor and are recorded for make-up lessons and state audits.",
  "Your instructor will compare your photo ID with your camera before you get credit.",
  "During the final exam, no notes, other people, other apps or AI tools.",
  "The school keeps your training records for at least 2 years, as Florida requires.",
];

export type OnboardingState = {
  legalName?: string;
  phone?: string;
  idSubmittedAt?: number;
  deviceCheckedAt?: number;
  rulesVersion?: string;
};

export function onboardingSteps(p: OnboardingState | null) {
  const profile = Boolean(p?.legalName && p?.phone);
  const id = Boolean(p?.idSubmittedAt);
  const device = Boolean(p?.deviceCheckedAt);
  const rules = p?.rulesVersion === RULES_VERSION;
  return { profile, id, device, rules, complete: profile && id && device && rules };
}

/** "(407) 555-0100" for 10-digit US numbers (optional leading 1); otherwise null. */
export function normalizeUsPhone(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) return null;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}
```

- [ ] **Step 6: Run the tests**

Run: `npx vitest run convex/lib`
Expected: all pass (8 new tests, plus the existing lib tests).

- [ ] **Step 7: Commit**

```bash
git add convex/lib/crypto.ts convex/lib/crypto.test.ts convex/lib/enrollmentPayload.ts convex/lib/enrollmentPayload.test.ts convex/lib/onboarding.ts convex/lib/onboarding.test.ts
git commit -m "feat: webhook signing, token, payload and onboarding rule modules" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Invites backend (issue, email, preview, accept, resend, revoke)

**Files:**
- Modify: `convex/schema.ts`, `convex/cohorts.ts`, `convex/enrollments.ts`
- Create: `convex/lib/inviteEmail.ts`, `convex/invites.ts`, `convex/invites.test.ts`

- [ ] **Step 1: Add the `invites` table**

In `convex/schema.ts`, add:
```ts
  invites: defineTable({
    workspaceId: v.id("workspaces"),
    cohortId: v.id("cohorts"),
    email: v.string(), // lowercased
    name: v.string(),
    phone: v.optional(v.string()),
    tokenHash: v.string(), // SHA-256 of the emailed token; the token itself is never stored
    source: v.union(v.literal("webhook"), v.literal("manual")),
    externalOrderId: v.optional(v.string()),
    status: v.union(v.literal("pending"), v.literal("accepted"), v.literal("revoked")),
    expiresAt: v.number(),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
    acceptedAt: v.optional(v.number()),
    acceptedBy: v.optional(v.id("users")),
    emailStatus: v.union(v.literal("queued"), v.literal("sent"), v.literal("failed"), v.literal("not_configured")),
    emailError: v.optional(v.string()),
    emailSentAt: v.optional(v.number()),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_order", ["externalOrderId"])
    .index("by_cohort", ["cohortId"]),
```

- [ ] **Step 2: Write the failing tests**

Create `convex/invites.test.ts`:
```ts
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";

const DAY = 86_400_000;
let sent: Array<{ to: string[]; subject: string; html: string }>;

beforeEach(() => {
  sent = [];
  vi.stubEnv("SITE_URL", "https://app.example");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_FROM", "Sunshine <enroll@example.com>");
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup(capacity = 40) {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const start = Date.now() + 7 * DAY;
  const { cohortId } = await owner.as.mutation(api.cohorts.create, { workspaceId, name: "January Class D", startDate: start, endDate: start + 5 * DAY, capacity });
  return { t, owner, workspaceId, cohortId };
}
const tokenOf = (link: string) => link.split("/invite/")[1];

test("admin invites a student by email; the email carries a working one-time link", async () => {
  const { owner, cohortId } = await setup();
  const { link } = await owner.as.action(api.invites.createManual, { cohortId, email: " Stu.Dent@Example.test ", name: "Stu Dent" });

  expect(link).toMatch(/^https:\/\/app\.example\/invite\/[A-Za-z0-9_-]{43}$/);
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toEqual(["stu.dent@example.test"]);
  expect(sent[0].html).toContain(link);

  const preview = await owner.as.query(api.invites.preview, { token: tokenOf(link) });
  expect(preview.status).toBe("pending");
  if (preview.status === "pending") {
    expect(preview.cohortName).toBe("January Class D");
    expect(preview.emailHint).toBe("s***@example.test");
  }
  const list = await owner.as.query(api.invites.listForCohort, { cohortId });
  expect(list[0].emailStatus).toBe("sent");
  expect(list[0]).not.toHaveProperty("tokenHash");
});

test("accepting with the matching account enrolls the student once", async () => {
  const { t, owner, workspaceId, cohortId } = await setup();
  const { link } = await owner.as.action(api.invites.createManual, { cohortId, email: "stu.dent@example.test", name: "Stu Dent" });
  const stu = await makeUser(t, "Stu Dent");

  const res = await stu.as.mutation(api.invites.accept, { token: tokenOf(link) });

  expect(res.workspaceId).toBe(workspaceId);
  expect((await stu.as.query(api.members.current, { workspaceId }))?.role).toBe("student");
  expect(await owner.as.query(api.enrollments.listRoster, { cohortId })).toHaveLength(1);
  await expect(stu.as.mutation(api.invites.accept, { token: tokenOf(link) })).rejects.toThrow(/already been used/);
});

test("a different account cannot use someone else's invite; junk tokens are invalid", async () => {
  const { t, owner, cohortId } = await setup();
  const { link } = await owner.as.action(api.invites.createManual, { cohortId, email: "stu.dent@example.test", name: "Stu Dent" });
  const other = await makeUser(t, "Someone Else");

  await expect(other.as.mutation(api.invites.accept, { token: tokenOf(link) })).rejects.toThrow(/s\*\*\*@example\.test/);
  expect((await other.as.query(api.invites.preview, { token: "nope" })).status).toBe("invalid");
});

test("pending invites hold seats", async () => {
  const { owner, cohortId } = await setup(1);
  await owner.as.action(api.invites.createManual, { cohortId, email: "a@example.test", name: "A" });
  await expect(owner.as.action(api.invites.createManual, { cohortId, email: "b@example.test", name: "B" })).rejects.toThrow(/full/);
});

test("resend issues a new link and kills the old one; revoke frees the seat", async () => {
  const { owner, cohortId } = await setup(1);
  const first = await owner.as.action(api.invites.createManual, { cohortId, email: "a@example.test", name: "A" });
  const [invite] = await owner.as.query(api.invites.listForCohort, { cohortId });

  const second = await owner.as.action(api.invites.resend, { inviteId: invite._id });
  expect(second.link).not.toBe(first.link);
  expect((await owner.as.query(api.invites.preview, { token: tokenOf(first.link) })).status).toBe("invalid");
  expect((await owner.as.query(api.invites.preview, { token: tokenOf(second.link) })).status).toBe("pending");

  await owner.as.mutation(api.invites.revoke, { inviteId: invite._id });
  expect((await owner.as.query(api.invites.preview, { token: tokenOf(second.link) })).status).toBe("invalid");
  await owner.as.action(api.invites.createManual, { cohortId, email: "b@example.test", name: "B" });
});

test("without Resend configured the invite is still created and the admin gets the link", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  const { owner, cohortId } = await setup();
  const { link } = await owner.as.action(api.invites.createManual, { cohortId, email: "a@example.test", name: "A" });

  expect(link).toContain("/invite/");
  expect(sent).toHaveLength(0);
  expect((await owner.as.query(api.invites.listForCohort, { cohortId }))[0].emailStatus).toBe("not_configured");
});

test("only admins can invite", async () => {
  const { t, workspaceId, cohortId } = await setup();
  const s = await makeUser(t, "Student");
  await addMember(t, workspaceId, s.userId, "student");
  await expect(s.as.action(api.invites.createManual, { cohortId, email: "x@example.test", name: "X" })).rejects.toThrow(/Not authorized/);
});
```

- [ ] **Step 3: Run the tests and watch them fail**

Run: `npx convex codegen; npx vitest run convex/invites.test.ts`
Expected: FAIL (`api.invites` doesn't exist).

- [ ] **Step 4: Count seats with pending invites**

In `convex/cohorts.ts`, add below `countActiveEnrollments`:
```ts
/** Seats in use: active enrollments plus pending, unexpired invites (a paid student's seat is held until they accept). */
export async function seatsTaken(ctx: QueryCtx, cohortId: Id<"cohorts">, now: number) {
  let n = await countActiveEnrollments(ctx, cohortId);
  for await (const i of ctx.db.query("invites").withIndex("by_cohort", (q) => q.eq("cohortId", cohortId))) {
    if (i.status === "pending" && i.expiresAt > now) n++;
  }
  return n;
}
```
In `convex/enrollments.ts` `addStudent`, replace the capacity check `(await countActiveEnrollments(ctx, cohortId)) >= cohort.capacity` with `(await seatsTaken(ctx, cohortId, Date.now())) >= cohort.capacity`, and import `seatsTaken` from `./cohorts` (keep the `countActiveEnrollments` import only if it's still used).

- [ ] **Step 5: Create `convex/lib/inviteEmail.ts`**

```ts
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function inviteLink(token: string): string {
  const base = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  if (!base) throw new Error("SITE_URL is not set in the Convex environment");
  return `${base}/invite/${token}`;
}

export type InviteEmailResult = { status: "sent" | "failed" | "not_configured"; error?: string };

/** Sends the invite through Resend. Never throws for delivery problems; returns a status to record. */
export async function sendInviteEmail(input: {
  to: string;
  name: string;
  cohortName: string;
  startDate: number;
  timezone: string;
  link: string;
}): Promise<InviteEmailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return { status: "not_configured", error: "Set RESEND_API_KEY and EMAIL_FROM in the Convex environment" };

  const date = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: input.timezone }).format(input.startDate);
  const first = input.name.split(/\s+/)[0] ?? input.name;
  const subject = `You're enrolled: ${input.cohortName} at Sunshine Security School`;
  const text = `Hi ${first},\n\nYou're enrolled in ${input.cohortName}, starting ${date}.\n\nSet up your student account here (link valid for 30 days):\n${input.link}\n\nYou'll need a U.S. government photo ID, a webcam and a microphone.\n\nSunshine Security School`;
  const html = `<p>Hi ${esc(first)},</p><p>You're enrolled in <strong>${esc(input.cohortName)}</strong>, starting ${esc(date)}.</p><p><a href="${esc(input.link)}">Set up your student account</a> (link valid for 30 days):<br>${esc(input.link)}</p><p>You'll need a U.S. government photo ID, a webcam and a microphone.</p><p>Sunshine Security School</p>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [input.to], subject, text, html }),
    });
    if (!res.ok) return { status: "failed", error: `Resend ${res.status}: ${(await res.text()).slice(0, 200)}` };
    return { status: "sent" };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : "Network error" };
  }
}
```

- [ ] **Step 6: Create `convex/invites.ts`**

```ts
import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query, type ActionCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { auth } from "./auth";
import { requireMembership, READ_ALL } from "./lib/roles";
import { newToken, sha256Hex } from "./lib/crypto";
import { inviteLink, sendInviteEmail, type InviteEmailResult } from "./lib/inviteEmail";
import { seatsTaken } from "./cohorts";

export const INVITE_TTL_MS = 30 * 86_400_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sourceValidator = v.union(v.literal("webhook"), v.literal("manual"));

export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  return `${user.slice(0, 1)}***@${domain}`;
}

async function inviteByToken(ctx: QueryCtx, token: string): Promise<Doc<"invites"> | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  return await ctx.db.query("invites").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).unique();
}

async function schoolTimezone(ctx: QueryCtx, workspaceId: Id<"workspaces">): Promise<string> {
  const s = await ctx.db.query("schoolSettings").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).unique();
  return s?.timezone ?? "America/New_York";
}

// ---------- internal building blocks (used by actions and the webhook) ----------

export const insertInvite = internalMutation({
  args: {
    cohortId: v.id("cohorts"),
    email: v.string(),
    name: v.string(),
    phone: v.optional(v.string()),
    tokenHash: v.string(),
    source: sourceValidator,
    externalOrderId: v.optional(v.string()),
    createdBy: v.optional(v.id("users")),
  },
  handler: async (ctx, a): Promise<{ inviteId: Id<"invites">; duplicate: boolean }> => {
    if (a.externalOrderId) {
      const dup = await ctx.db.query("invites").withIndex("by_order", (q) => q.eq("externalOrderId", a.externalOrderId)).first();
      if (dup) return { inviteId: dup._id, duplicate: true };
    }
    const cohort = await ctx.db.get(a.cohortId);
    if (!cohort) throw new ConvexError("Class not found");
    if (cohort.status !== "scheduled" && cohort.status !== "in_progress") throw new ConvexError("This class is not open for enrollment");

    const email = a.email.trim().toLowerCase();
    const name = a.name.trim();
    if (!EMAIL_RE.test(email)) throw new ConvexError("A valid email is required");
    if (!name) throw new ConvexError("Student name is required");

    const now = Date.now();
    for await (const i of ctx.db.query("invites").withIndex("by_cohort", (q) => q.eq("cohortId", a.cohortId))) {
      if (i.email === email && i.status === "pending" && i.expiresAt > now) {
        throw new ConvexError("This student already has a pending invite for this class");
      }
    }
    if ((await seatsTaken(ctx, a.cohortId, now)) >= cohort.capacity) throw new ConvexError("This class is full");

    const inviteId = await ctx.db.insert("invites", {
      workspaceId: cohort.workspaceId,
      cohortId: a.cohortId,
      email,
      name,
      phone: a.phone?.trim() || undefined,
      tokenHash: a.tokenHash,
      source: a.source,
      externalOrderId: a.externalOrderId,
      status: "pending",
      expiresAt: now + INVITE_TTL_MS,
      createdAt: now,
      createdBy: a.createdBy,
      emailStatus: "queued",
    });
    return { inviteId, duplicate: false };
  },
});

export const emailContext = internalQuery({
  args: { inviteId: v.id("invites") },
  handler: async (ctx, { inviteId }) => {
    const invite = await ctx.db.get(inviteId);
    if (!invite) throw new ConvexError("Invite not found");
    const cohort = await ctx.db.get(invite.cohortId);
    return {
      to: invite.email,
      name: invite.name,
      cohortName: cohort?.name ?? "your class",
      startDate: cohort?.startDate ?? Date.now(),
      timezone: await schoolTimezone(ctx, invite.workspaceId),
    };
  },
});

export const recordEmail = internalMutation({
  args: {
    inviteId: v.id("invites"),
    status: v.union(v.literal("sent"), v.literal("failed"), v.literal("not_configured")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { inviteId, status, error }) => {
    await ctx.db.patch(inviteId, { emailStatus: status, emailError: error, emailSentAt: status === "sent" ? Date.now() : undefined });
  },
});

/** Admin of the class's school, for actions (which can't read the db directly). */
export const adminForCohort = internalQuery({
  args: { cohortId: v.id("cohorts") },
  handler: async (ctx, { cohortId }): Promise<Id<"users">> => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new ConvexError("Class not found");
    const { userId } = await requireMembership(ctx, cohort.workspaceId, ["admin"]);
    return userId;
  },
});

export const adminForInvite = internalQuery({
  args: { inviteId: v.id("invites") },
  handler: async (ctx, { inviteId }): Promise<Id<"users">> => {
    const invite = await ctx.db.get(inviteId);
    if (!invite) throw new ConvexError("Invite not found");
    const { userId } = await requireMembership(ctx, invite.workspaceId, ["admin"]);
    return userId;
  },
});

export const rotateToken = internalMutation({
  args: { inviteId: v.id("invites"), tokenHash: v.string() },
  handler: async (ctx, { inviteId, tokenHash }) => {
    const invite = await ctx.db.get(inviteId);
    if (!invite || invite.status !== "pending") throw new ConvexError("Only pending invites can be resent");
    await ctx.db.patch(inviteId, { tokenHash, expiresAt: Date.now() + INVITE_TTL_MS, emailStatus: "queued", emailError: undefined });
  },
});

async function deliver(ctx: ActionCtx, inviteId: Id<"invites">, token: string): Promise<{ link: string; email: InviteEmailResult }> {
  const link = inviteLink(token);
  const info = await ctx.runQuery(internal.invites.emailContext, { inviteId });
  const email = await sendInviteEmail({ ...info, link });
  await ctx.runMutation(internal.invites.recordEmail, { inviteId, status: email.status, error: email.error });
  return { link, email };
}

/** Shared by the admin action and the webhook. Returns the link (null for a duplicate order). */
export async function issueAndSend(
  ctx: ActionCtx,
  input: { cohortId: Id<"cohorts">; email: string; name: string; phone?: string; source: "webhook" | "manual"; externalOrderId?: string; createdBy?: Id<"users"> }
): Promise<{ inviteId: Id<"invites">; duplicate: boolean; link: string | null }> {
  const { token, hash } = await newToken();
  const res = await ctx.runMutation(internal.invites.insertInvite, { ...input, tokenHash: hash });
  if (res.duplicate) return { inviteId: res.inviteId, duplicate: true, link: null };
  const { link } = await deliver(ctx, res.inviteId, token);
  return { inviteId: res.inviteId, duplicate: false, link };
}

// ---------- admin ----------

export const createManual = action({
  args: { cohortId: v.id("cohorts"), email: v.string(), name: v.string() },
  handler: async (ctx, args): Promise<{ link: string }> => {
    const adminId = await ctx.runQuery(internal.invites.adminForCohort, { cohortId: args.cohortId });
    const res = await issueAndSend(ctx, { ...args, source: "manual", createdBy: adminId });
    return { link: res.link! };
  },
});

export const resend = action({
  args: { inviteId: v.id("invites") },
  handler: async (ctx, { inviteId }): Promise<{ link: string }> => {
    await ctx.runQuery(internal.invites.adminForInvite, { inviteId });
    const { token, hash } = await newToken();
    await ctx.runMutation(internal.invites.rotateToken, { inviteId, tokenHash: hash });
    const { link } = await deliver(ctx, inviteId, token);
    return { link };
  },
});

export const revoke = mutation({
  args: { inviteId: v.id("invites") },
  handler: async (ctx, { inviteId }) => {
    const invite = await ctx.db.get(inviteId);
    if (!invite) throw new ConvexError("Invite not found");
    await requireMembership(ctx, invite.workspaceId, ["admin"]);
    if (invite.status !== "pending") throw new ConvexError("Only pending invites can be revoked");
    await ctx.db.patch(inviteId, { status: "revoked" });
    return { success: true };
  },
});

export const listForCohort = query({
  args: { cohortId: v.id("cohorts") },
  handler: async (ctx, { cohortId }) => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new ConvexError("Class not found");
    await requireMembership(ctx, cohort.workspaceId, READ_ALL);
    const rows = await ctx.db.query("invites").withIndex("by_cohort", (q) => q.eq("cohortId", cohortId)).take(200);
    const now = Date.now();
    return rows
      .filter((r) => r.status !== "accepted")
      .map(({ tokenHash: _omit, ...r }) => ({ ...r, expired: r.status === "pending" && r.expiresAt <= now }));
  },
});

// ---------- student ----------

export const preview = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const invite = await inviteByToken(ctx, token);
    if (!invite || invite.status === "revoked" || (invite.status === "pending" && invite.expiresAt <= Date.now())) {
      return { status: "invalid" as const };
    }
    if (invite.status === "accepted") return { status: "accepted" as const, workspaceId: invite.workspaceId };
    const cohort = await ctx.db.get(invite.cohortId);
    return {
      status: "pending" as const,
      firstName: invite.name.split(/\s+/)[0] ?? invite.name,
      cohortName: cohort?.name ?? "",
      startDate: cohort?.startDate ?? 0,
      endDate: cohort?.endDate ?? 0,
      timezone: await schoolTimezone(ctx, invite.workspaceId),
      emailHint: maskEmail(invite.email),
    };
  },
});

export const accept = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }): Promise<{ workspaceId: Id<"workspaces"> }> => {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new ConvexError("Sign in first");
    const invite = await inviteByToken(ctx, token);
    if (!invite || invite.status === "revoked") throw new ConvexError("This invite link is not valid");
    if (invite.status === "accepted") throw new ConvexError("This invite has already been used");
    if (invite.expiresAt <= Date.now()) throw new ConvexError("This invite has expired. Ask the school to resend it.");

    const user = await ctx.db.get(userId);
    if ((user?.email ?? "").toLowerCase() !== invite.email) {
      throw new ConvexError(`Sign in with the email you enrolled with (${maskEmail(invite.email)})`);
    }

    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", invite.workspaceId).eq("userId", userId))
      .unique();
    if (member && member.role !== "student") throw new ConvexError("Staff accounts can't be enrolled as students");
    if (!member) {
      await ctx.db.insert("members", { userId, workspaceId: invite.workspaceId, role: "student", muted: false, notificationLevel: "all" });
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("enrollments")
      .withIndex("by_cohort_user", (q) => q.eq("cohortId", invite.cohortId).eq("userId", userId))
      .unique();
    const fields = { status: "active" as const, source: invite.source, externalOrderId: invite.externalOrderId, createdAt: now, createdBy: invite.createdBy };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("enrollments", { workspaceId: invite.workspaceId, cohortId: invite.cohortId, userId, ...fields });

    await ctx.db.patch(invite._id, { status: "accepted", acceptedAt: now, acceptedBy: userId });
    return { workspaceId: invite.workspaceId };
  },
});
```

- [ ] **Step 7: Run the tests**

Run: `npx convex codegen && npx vitest run convex/invites.test.ts && npm test && npm run typecheck && npm run lint`
Expected: `invites.test.ts` 7 passed, and everything else is green. Notes:
- If convex-test doesn't propagate `vi.stubEnv` to `process.env` inside functions, set `process.env.X = ...` in `beforeEach` and delete the keys in `afterEach`.
- If `crypto.subtle` isn't available inside convex-test queries, report it rather than working around it.
- Lint may flag `_omit` as unused. If so, use `const { tokenHash, ...rest } = r; void tokenHash;` instead.

- [ ] **Step 8: Commit**

```bash
git add -A convex
git commit -m "feat: student invites with emailed one-time links, held seats, resend and revoke" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Enrollment webhook and public class list

**Contract for the marketing site** (also goes in the README, Task 8):
- `POST {CONVEX_SITE_URL}/webhooks/enrollment`
  - Headers: `X-Sunshine-Timestamp: <unix seconds>` and `X-Sunshine-Signature: hex(HMAC_SHA256(ENROLLMENT_WEBHOOK_SECRET, "<timestamp>.<raw body>"))`
  - Body: `{"orderId","cohortId","email","name","phone"?}`
  - Responses: `200 {"status":"created"|"duplicate","inviteId"}`, `400` bad body, `401` bad or stale signature, `404` unknown class, `409` class full, `422` other rule failure, `503` not configured.
  - Safe to retry with the same `orderId`.
- `GET {CONVEX_SITE_URL}/public/cohorts` returns `200 [{"id","name","startDate","endDate","seatsLeft","timezone"}]` for classes that haven't started and still have seats. CORS is open.

**Files:** Create `convex/webhooks.ts`, `convex/webhooks.test.ts`; Modify `convex/http.ts`

- [ ] **Step 1: Write the failing tests**

Create `convex/webhooks.test.ts`:
```ts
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
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run convex/webhooks.test.ts`
Expected: FAIL (404 from the routes not existing).

- [ ] **Step 3: Implement `convex/webhooks.ts`**

```ts
import { ConvexError, v } from "convex/values";
import { httpAction, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { verifySignature } from "./lib/crypto";
import { parseEnrollment } from "./lib/enrollmentPayload";
import { issueAndSend } from "./invites";
import { seatsTaken } from "./cohorts";

function json(body: unknown, status: number, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...extra } });
}

export const resolveCohort = internalQuery({
  args: { cohortId: v.string() },
  handler: async (ctx, { cohortId }): Promise<Id<"cohorts"> | null> => {
    const id = ctx.db.normalizeId("cohorts", cohortId);
    if (!id) return null;
    return (await ctx.db.get(id)) ? id : null;
  },
});

export const openCohorts = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const cohorts = await ctx.db.query("cohorts").order("desc").take(200);
    const out = [];
    for (const c of cohorts) {
      if (c.status !== "scheduled" || c.startDate <= now) continue;
      const seatsLeft = c.capacity - (await seatsTaken(ctx, c._id, now));
      if (seatsLeft <= 0) continue;
      const tz = (await ctx.db.query("schoolSettings").withIndex("by_workspace", (q) => q.eq("workspaceId", c.workspaceId)).unique())?.timezone ?? "America/New_York";
      out.push({ id: c._id, name: c.name, startDate: c.startDate, endDate: c.endDate, seatsLeft, timezone: tz });
    }
    return out.sort((a, b) => a.startDate - b.startDate);
  },
});

export const enrollmentWebhook = httpAction(async (ctx, req) => {
  const secret = process.env.ENROLLMENT_WEBHOOK_SECRET;
  if (!secret) return json({ error: "Enrollment webhook is not configured" }, 503);

  const body = await req.text();
  const verdict = await verifySignature({
    secret,
    timestamp: req.headers.get("x-sunshine-timestamp") ?? "",
    signature: req.headers.get("x-sunshine-signature") ?? "",
    body,
    now: Date.now(),
  });
  if (verdict !== "ok") return json({ error: verdict === "stale" ? "Stale timestamp" : "Bad signature" }, 401);

  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  const parsed = parseEnrollment(raw);
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  const cohortId = await ctx.runQuery(internal.webhooks.resolveCohort, { cohortId: parsed.value.cohortId });
  if (!cohortId) return json({ error: "Unknown class" }, 404);

  try {
    const res = await issueAndSend(ctx, {
      cohortId,
      email: parsed.value.email,
      name: parsed.value.name,
      phone: parsed.value.phone,
      source: "webhook",
      externalOrderId: parsed.value.orderId,
    });
    return json({ status: res.duplicate ? "duplicate" : "created", inviteId: res.inviteId }, 200);
  } catch (e) {
    const message = e instanceof ConvexError ? String(e.data) : "Enrollment failed";
    return json({ error: message }, /full/i.test(message) ? 409 : 422);
  }
});

export const publicCohorts = httpAction(async (ctx) => {
  const list = await ctx.runQuery(internal.webhooks.openCohorts, {});
  return json(list, 200, { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60" });
});
```

- [ ] **Step 4: Register the routes**

Replace `convex/http.ts` with:
```ts
import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { enrollmentWebhook, publicCohorts } from "./webhooks";

const http = httpRouter();

auth.addHttpRoutes(http);
http.route({ path: "/webhooks/enrollment", method: "POST", handler: enrollmentWebhook });
http.route({ path: "/public/cohorts", method: "GET", handler: publicCohorts });

export default http;
```

- [ ] **Step 5: Run the tests**

Run: `npx convex codegen && npx vitest run convex/webhooks.test.ts && npm test && npm run typecheck && npm run lint`
Expected: `webhooks.test.ts` 4 passed; everything green.

- [ ] **Step 6: Commit**

```bash
git add -A convex
git commit -m "feat: signed enrollment webhook (idempotent on order id) and public open-class list" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Onboarding backend

**Files:** Modify `convex/schema.ts`; Create `convex/onboarding.ts`, `convex/onboarding.test.ts`

- [ ] **Step 1: Add the table**

In `convex/schema.ts`, add:
```ts
  studentProfiles: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    legalName: v.optional(v.string()),
    phone: v.optional(v.string()),
    idType: v.optional(
      v.union(
        v.literal("fl_driver_license"),
        v.literal("fl_id_card"),
        v.literal("other_state_driver_license"),
        v.literal("other_state_id_card"),
        v.literal("us_passport"),
        v.literal("us_passport_card"),
        v.literal("military_id"),
        v.literal("permanent_resident_card")
      )
    ),
    idImageId: v.optional(v.id("_storage")),
    selfieImageId: v.optional(v.id("_storage")),
    idSubmittedAt: v.optional(v.number()),
    deviceCheckedAt: v.optional(v.number()),
    rulesVersion: v.optional(v.string()),
    rulesAcceptedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_workspace_user", ["workspaceId", "userId"]),
```

- [ ] **Step 2: Write the failing tests**

Create `convex/onboarding.test.ts`:
```ts
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";
import { RULES_VERSION } from "./lib/onboarding";

async function setup() {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const s = await makeUser(t, "Stu Dent");
  await addMember(t, workspaceId, s.userId, "student");
  return { t, owner, s, workspaceId };
}

const image = (t: ReturnType<typeof makeTest>, type = "image/jpeg") =>
  t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(1000)], { type })));

test("a student moves from onboarding to home after all four steps", async () => {
  const { t, s, workspaceId } = await setup();
  expect(await s.as.query(api.onboarding.nextStep, { workspaceId })).toBe("onboarding");

  await s.as.mutation(api.onboarding.saveProfile, { workspaceId, legalName: "Stu A. Dent", phone: "407-555-0100" });
  await s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "fl_driver_license", idImageId: await image(t), selfieImageId: await image(t) });
  await s.as.mutation(api.onboarding.recordDeviceCheck, { workspaceId, camera: true, microphone: true });
  await s.as.mutation(api.onboarding.acceptRules, { workspaceId, rulesVersion: RULES_VERSION });

  const mine = await s.as.query(api.onboarding.getMine, { workspaceId });
  expect(mine.steps.complete).toBe(true);
  expect(mine.phone).toBe("(407) 555-0100");
  expect(await s.as.query(api.onboarding.nextStep, { workspaceId })).toBe("home");
});

test("staff skip onboarding; outsiders get none", async () => {
  const { t, owner, workspaceId } = await setup();
  expect(await owner.as.query(api.onboarding.nextStep, { workspaceId })).toBe("staff");
  const outsider = await makeUser(t, "Outsider");
  expect(await outsider.as.query(api.onboarding.nextStep, { workspaceId })).toBe("none");
});

test("validation: bad phone, non-image upload, outdated rules, device check must pass", async () => {
  const { t, s, workspaceId } = await setup();
  await expect(s.as.mutation(api.onboarding.saveProfile, { workspaceId, legalName: "Stu Dent", phone: "555" })).rejects.toThrow(/phone/);
  await expect(
    s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: await image(t, "text/plain"), selfieImageId: await image(t) })
  ).rejects.toThrow(/image/);
  await expect(s.as.mutation(api.onboarding.acceptRules, { workspaceId, rulesVersion: "old" })).rejects.toThrow(/latest/);
  await expect(s.as.mutation(api.onboarding.recordDeviceCheck, { workspaceId, camera: true, microphone: false })).rejects.toThrow(/microphone/);
});

test("replacing an ID deletes the old images", async () => {
  const { t, s, workspaceId } = await setup();
  const oldId = await image(t);
  await s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: oldId, selfieImageId: await image(t) });
  await s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: await image(t), selfieImageId: await image(t) });
  expect(await t.run((ctx) => ctx.storage.getUrl(oldId))).toBeNull();
});
```

- [ ] **Step 3: Run the tests and watch them fail**

Run: `npx convex codegen; npx vitest run convex/onboarding.test.ts`
Expected: FAIL (`api.onboarding` doesn't exist).

- [ ] **Step 4: Implement `convex/onboarding.ts`**

```ts
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { auth } from "./auth";
import { requireMembership } from "./lib/roles";
import { onboardingSteps, normalizeUsPhone, RULES_VERSION } from "./lib/onboarding";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const idTypeValidator = v.union(
  v.literal("fl_driver_license"),
  v.literal("fl_id_card"),
  v.literal("other_state_driver_license"),
  v.literal("other_state_id_card"),
  v.literal("us_passport"),
  v.literal("us_passport_card"),
  v.literal("military_id"),
  v.literal("permanent_resident_card")
);

async function loadProfile(ctx: QueryCtx, workspaceId: Id<"workspaces">, userId: Id<"users">) {
  return await ctx.db
    .query("studentProfiles")
    .withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
    .unique();
}

async function requireStudent(ctx: QueryCtx, workspaceId: Id<"workspaces">) {
  return await requireMembership(ctx, workspaceId, ["student"]);
}

/** Where to send a signed-in user who opens the school. */
export const nextStep = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }): Promise<"signin" | "none" | "staff" | "onboarding" | "home"> => {
    const userId = await auth.getUserId(ctx);
    if (!userId) return "signin";
    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
      .unique();
    if (!member) return "none";
    if (member.role !== "student") return "staff";
    return onboardingSteps(await loadProfile(ctx, workspaceId, userId)).complete ? "home" : "onboarding";
  },
});

export const getMine = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    const p = await loadProfile(ctx, workspaceId, userId);
    return {
      steps: onboardingSteps(p),
      legalName: p?.legalName ?? null,
      phone: p?.phone ?? null,
      idType: p?.idType ?? null,
      idSubmittedAt: p?.idSubmittedAt ?? null,
    };
  },
});

type ProfilePatch = Partial<Omit<Doc<"studentProfiles">, "_id" | "_creationTime" | "workspaceId" | "userId" | "updatedAt">>;

/** Creates or patches the caller's profile; returns the previous row (or null). */
async function upsert(ctx: MutationCtx, workspaceId: Id<"workspaces">, userId: Id<"users">, patch: ProfilePatch) {
  const existing = await loadProfile(ctx, workspaceId, userId);
  const updatedAt = Date.now();
  if (existing) await ctx.db.patch(existing._id, { ...patch, updatedAt });
  else await ctx.db.insert("studentProfiles", { workspaceId, userId, ...patch, updatedAt });
  return existing;
}

export const saveProfile = mutation({
  args: { workspaceId: v.id("workspaces"), legalName: v.string(), phone: v.string() },
  handler: async (ctx, { workspaceId, legalName, phone }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    const name = legalName.trim().replace(/\s+/g, " ");
    if (name.length < 3 || !name.includes(" ")) throw new ConvexError("Enter your full legal name as it appears on your ID");
    const normalized = normalizeUsPhone(phone);
    if (!normalized) throw new ConvexError("Enter a 10-digit U.S. phone number");
    await upsert(ctx, workspaceId, userId, { legalName: name, phone: normalized });
    return { success: true };
  },
});

export const generateUploadUrl = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireStudent(ctx, workspaceId);
    return await ctx.storage.generateUploadUrl();
  },
});

export const submitId = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    idType: idTypeValidator,
    idImageId: v.id("_storage"),
    selfieImageId: v.id("_storage"),
  },
  handler: async (ctx, { workspaceId, idType, idImageId, selfieImageId }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    for (const id of [idImageId, selfieImageId]) {
      const meta = await ctx.db.system.get(id);
      if (!meta || !meta.contentType?.startsWith("image/")) throw new ConvexError("Upload a photo (image file)");
      if (meta.size > MAX_IMAGE_BYTES) throw new ConvexError("Each photo must be under 10 MB");
    }
    const previous = await upsert(ctx, workspaceId, userId, { idType, idImageId, selfieImageId, idSubmittedAt: Date.now() });
    for (const old of [previous?.idImageId, previous?.selfieImageId]) {
      if (old && old !== idImageId && old !== selfieImageId) await ctx.storage.delete(old);
    }
    return { success: true };
  },
});

export const recordDeviceCheck = mutation({
  args: { workspaceId: v.id("workspaces"), camera: v.boolean(), microphone: v.boolean() },
  handler: async (ctx, { workspaceId, camera, microphone }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    if (!camera) throw new ConvexError("Your camera must work to take this class");
    if (!microphone) throw new ConvexError("Your microphone must work to take this class");
    await upsert(ctx, workspaceId, userId, { deviceCheckedAt: Date.now() });
    return { success: true };
  },
});

export const acceptRules = mutation({
  args: { workspaceId: v.id("workspaces"), rulesVersion: v.string() },
  handler: async (ctx, { workspaceId, rulesVersion }) => {
    const { userId } = await requireStudent(ctx, workspaceId);
    if (rulesVersion !== RULES_VERSION) throw new ConvexError("Please reload the page to read the latest class rules");
    await upsert(ctx, workspaceId, userId, { rulesVersion, rulesAcceptedAt: Date.now() });
    return { success: true };
  },
});
```
- [ ] **Step 5: Run the tests**

Run: `npx convex codegen && npx vitest run convex/onboarding.test.ts && npm test && npm run typecheck && npm run lint`
Expected: 4 passed; everything green.

- [ ] **Step 6: Commit**

```bash
git add -A convex
git commit -m "feat: student onboarding steps (legal name and phone, photo ID and selfie, device check, class rules)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Invite acceptance page

**Files:** Create `src/app/invite/[token]/page.tsx`; Modify `src/middleware.ts`, `src/features/auth/components/signin-card.tsx`, `src/features/auth/components/signup-card.tsx`

- [ ] **Step 1: Make `/invite/*` public**

In `src/middleware.ts`, change:
```ts
const isPublicPage = createRouteMatcher([/^\/auth(\/.*)?$/, /^\/join(\/.*)?$/]);
```
to:
```ts
const isPublicPage = createRouteMatcher([/^\/auth(\/.*)?$/, /^\/join(\/.*)?$/, /^\/invite(\/.*)?$/]);
```

- [ ] **Step 2: Let the auth cards return to the invite**

In `signin-card.tsx`:
- Change the props interface to `interface SignInCardProps { setState: (state: SignInFlow) => void; redirectTo?: string }`.
- Destructure `redirectTo`.
- Change the provider call `signIn(value)` to `signIn(value, redirectTo ? { redirectTo } : undefined)`.

In `signup-card.tsx`:
- Change the props to `interface SignUpCardProps { setState: (state: SignInFlow) => void; redirectTo?: string }` and destructure `redirectTo`.
- Change `signIn(value)` the same way.

(Password sign-in and sign-up stay on the page, and the invite page reacts when the user becomes authenticated.)

- [ ] **Step 3: Create the page**

Create `src/app/invite/[token]/page.tsx`:
```tsx
"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { Loader, ShieldCheck } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { SignInCard } from "@/features/auth/components/signin-card";
import { SignUpCard } from "@/features/auth/components/signup-card";
import type { SignInFlow } from "@/features/auth/types";
import { formatInZone } from "@/lib/school-time";
import { BRAND } from "@/lib/brand";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <div className="w-full max-w-md space-y-4">{children}</div>
    </div>
  );
}

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const preview = useQuery(api.invites.preview, { token });
  const { isAuthenticated, isLoading } = useConvexAuth();
  const accept = useMutation(api.invites.accept);
  const [flow, setFlow] = React.useState<SignInFlow>("SignUp");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  if (preview === undefined || isLoading) {
    return <Shell><Loader className="size-6 mx-auto animate-spin text-muted-foreground" /></Shell>;
  }

  if (preview.status === "invalid") {
    return (
      <Shell>
        <h1 className="text-2xl font-bold">This link isn't valid</h1>
        <p className="text-muted-foreground">It may have expired or been replaced by a newer email. Contact {BRAND.name} and we'll send a new one.</p>
      </Shell>
    );
  }

  if (preview.status === "accepted") {
    return (
      <Shell>
        <h1 className="text-2xl font-bold">You're already enrolled</h1>
        <Button asChild><Link href={`/workspaces/${preview.workspaceId}`}>Go to your class</Link></Button>
      </Shell>
    );
  }

  async function onJoin() {
    setPending(true);
    setError(null);
    try {
      const { workspaceId } = await accept({ token });
      router.replace(`/workspaces/${workspaceId}/onboarding`);
    } catch (e) {
      setError(e instanceof ConvexError ? String(e.data) : "Something went wrong. Try again.");
      setPending(false);
    }
  }

  return (
    <Shell>
      <div className="rounded-lg border p-5 space-y-1">
        <p className="text-sm text-muted-foreground flex items-center gap-1"><ShieldCheck className="size-4" /> {BRAND.name}</p>
        <h1 className="text-2xl font-bold">Welcome, {preview.firstName}</h1>
        <p>
          You're enrolled in <strong>{preview.cohortName}</strong>, {formatInZone(preview.startDate, preview.timezone, "MMM d")} to{" "}
          {formatInZone(preview.endDate, preview.timezone, "MMM d, yyyy")}.
        </p>
        <p className="text-sm text-muted-foreground">Use the email you enrolled with: {preview.emailHint}</p>
      </div>

      {isAuthenticated ? (
        <div className="space-y-3">
          <Button className="w-full" size="lg" onClick={onJoin} disabled={pending}>{pending ? "Joining…" : "Join my class"}</Button>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
      ) : flow === "SignUp" ? (
        <SignUpCard setState={setFlow} redirectTo={`/invite/${token}`} />
      ) : (
        <SignInCard setState={setFlow} redirectTo={`/invite/${token}`} />
      )}
    </Shell>
  );
}
```
Notes:
- If `Button` doesn't support `asChild`, use `<Link className={buttonVariants()} ...>`. Check `src/components/ui/button.tsx`.
- If `src/features/auth/types.ts` exports `SignInFlow` under a different path or with different values, adapt to them.
- The app's root layout may give `body` a fixed height. The `min-h-screen` wrapper handles that.

- [ ] **Step 4: Verify**

Run: `npm run typecheck && npm run lint && npm run build`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "feat: invite acceptance page with sign-up, sign-in and join" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Onboarding wizard and student home

**Files:**
- Create: `src/features/onboarding/components/profile-step.tsx`, `id-step.tsx`, `device-step.tsx`, `rules-step.tsx`
- Create: `src/app/workspaces/[workspaceId]/onboarding/page.tsx`, `src/app/workspaces/[workspaceId]/home/page.tsx`
- Modify: `src/app/workspaces/[workspaceId]/page.tsx`

- [ ] **Step 1: Profile step**

Create `src/features/onboarding/components/profile-step.tsx`:
```tsx
"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ProfileStep({ workspaceId, legalName, phone }: { workspaceId: Id<"workspaces">; legalName: string | null; phone: string | null }) {
  const save = useMutation(api.onboarding.saveProfile);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await save({ workspaceId, legalName: String(f.get("legalName") ?? ""), phone: String(f.get("phone") ?? "") });
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : "Couldn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="legalName">Full legal name (as on your ID)</Label>
        <Input id="legalName" name="legalName" autoComplete="name" defaultValue={legalName ?? ""} required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="phone">Mobile phone</Label>
        <Input id="phone" name="phone" type="tel" autoComplete="tel" inputMode="tel" defaultValue={phone ?? ""} required />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Continue"}</Button>
    </form>
  );
}
```

- [ ] **Step 2: ID step**

Create `src/features/onboarding/components/id-step.tsx`:
```tsx
"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { ID_TYPES, type IdType } from "../../../../convex/lib/onboarding";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function IdStep({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const uploadUrl = useMutation(api.onboarding.generateUploadUrl);
  const submit = useMutation(api.onboarding.submitId);
  const [idType, setIdType] = React.useState<IdType>("fl_driver_license");
  const [idFile, setIdFile] = React.useState<File | null>(null);
  const [selfie, setSelfie] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function upload(file: File): Promise<Id<"_storage">> {
    const url = await uploadUrl({ workspaceId });
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
    if (!res.ok) throw new Error("Upload failed");
    return ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!idFile || !selfie) return;
    setPending(true);
    setError(null);
    try {
      const [idImageId, selfieImageId] = await Promise.all([upload(idFile), upload(selfie)]);
      await submit({ workspaceId, idType, idImageId, selfieImageId });
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : "Upload failed. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Florida requires your instructor to check a U.S. state or federal photo ID. Only school staff can see these photos.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="idType">Type of ID</Label>
        <select id="idType" className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={idType} onChange={(e) => setIdType(e.target.value as IdType)}>
          {ID_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="idPhoto">Photo of the front of your ID</Label>
        <Input id="idPhoto" type="file" accept="image/*" capture="environment" onChange={(e) => setIdFile(e.target.files?.[0] ?? null)} required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="selfie">A selfie (face clearly visible)</Label>
        <Input id="selfie" type="file" accept="image/*" capture="user" onChange={(e) => setSelfie(e.target.files?.[0] ?? null)} required />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={pending || !idFile || !selfie}>{pending ? "Uploading…" : "Upload and continue"}</Button>
    </form>
  );
}
```

- [ ] **Step 3: Device step**

Create `src/features/onboarding/components/device-step.tsx`:
```tsx
"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";

type Status = "idle" | "asking" | "ready" | "denied";

export function DeviceStep({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const record = useMutation(api.onboarding.recordDeviceCheck);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const [status, setStatus] = React.useState<Status>("idle");
  const [hasMic, setHasMic] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  async function start() {
    setStatus("asking");
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      streamRef.current = stream;
      setHasMic(stream.getAudioTracks().some((t) => t.readyState === "live"));
      if (videoRef.current) videoRef.current.srcObject = stream;
      setStatus("ready");
    } catch {
      setStatus("denied");
    }
  }

  async function confirm() {
    try {
      await record({ workspaceId, camera: true, microphone: hasMic });
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : "Couldn't save. Try again.");
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Class is live on video. Let's make sure your camera and microphone work on this device.</p>
      <video ref={videoRef} autoPlay playsInline muted className="w-full max-w-sm aspect-video rounded-lg bg-muted object-cover" />
      {status === "denied" ? (
        <p className="text-sm text-destructive">
          We couldn't reach your camera or microphone. Allow access in your browser's site settings, then try again.
        </p>
      ) : null}
      {status === "ready" && !hasMic ? <p className="text-sm text-destructive">No microphone detected. Plug one in, then try again.</p> : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {status === "ready" && hasMic ? (
        <Button onClick={confirm}>I can see myself, continue</Button>
      ) : (
        <Button onClick={start} disabled={status === "asking"}>{status === "asking" ? "Waiting for permission…" : "Test camera and microphone"}</Button>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Rules step**

Create `src/features/onboarding/components/rules-step.tsx`:
```tsx
"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CLASS_RULES, RULES_VERSION } from "../../../../convex/lib/onboarding";
import { Button } from "@/components/ui/button";

export function RulesStep({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const accept = useMutation(api.onboarding.acceptRules);
  const [agreed, setAgreed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  return (
    <div className="space-y-4">
      <ol className="list-decimal pl-5 space-y-2 text-sm">
        {CLASS_RULES.map((r) => <li key={r}>{r}</li>)}
      </ol>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        I have read and agree to these class rules.
      </label>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button
        disabled={!agreed}
        onClick={async () => {
          try {
            await accept({ workspaceId, rulesVersion: RULES_VERSION });
          } catch (err) {
            setError(err instanceof ConvexError ? String(err.data) : "Couldn't save. Try again.");
          }
        }}
      >
        Finish
      </Button>
    </div>
  );
}
```

- [ ] **Step 5: Onboarding page**

Create `src/app/workspaces/[workspaceId]/onboarding/page.tsx`:
```tsx
"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { Check, Loader } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { ProfileStep } from "@/features/onboarding/components/profile-step";
import { IdStep } from "@/features/onboarding/components/id-step";
import { DeviceStep } from "@/features/onboarding/components/device-step";
import { RulesStep } from "@/features/onboarding/components/rules-step";

const STEPS = [
  { key: "profile", title: "Your details" },
  { key: "id", title: "Photo ID" },
  { key: "device", title: "Camera and mic" },
  { key: "rules", title: "Class rules" },
] as const;

export default function OnboardingPage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const mine = useQuery(api.onboarding.getMine, { workspaceId });

  React.useEffect(() => {
    if (mine?.steps.complete) router.replace(`/workspaces/${workspaceId}/home`);
  }, [mine?.steps.complete, router, workspaceId]);

  if (mine === undefined) {
    return <div className="h-full flex items-center justify-center"><Loader className="size-5 animate-spin text-muted-foreground" /></div>;
  }

  const current = STEPS.find((s) => !mine.steps[s.key])?.key ?? "rules";

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Get ready for class</h1>
          <p className="text-sm text-muted-foreground">About 5 minutes. You only do this once.</p>
        </div>
        <ol className="grid grid-cols-4 gap-2">
          {STEPS.map((s, i) => {
            const done = mine.steps[s.key];
            const active = s.key === current;
            return (
              <li key={s.key} className={`rounded-md border p-2 text-xs ${active ? "border-primary" : ""}`}>
                <span className="flex items-center gap-1 font-medium">
                  {done ? <Check className="size-3.5 text-emerald-600" /> : <span className="tabular-nums">{i + 1}.</span>} {s.title}
                </span>
              </li>
            );
          })}
        </ol>
        <section className="rounded-lg border p-5">
          {current === "profile" ? <ProfileStep workspaceId={workspaceId} legalName={mine.legalName} phone={mine.phone} /> : null}
          {current === "id" ? <IdStep workspaceId={workspaceId} /> : null}
          {current === "device" ? <DeviceStep workspaceId={workspaceId} /> : null}
          {current === "rules" ? <RulesStep workspaceId={workspaceId} /> : null}
        </section>
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Student home**

Create `src/app/workspaces/[workspaceId]/home/page.tsx`:
```tsx
"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { CalendarDays, Loader, MonitorPlay } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { CURRICULUM, REQUIRED_LECTURE_HOURS } from "../../../../../convex/lib/curriculum";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { formatInZone } from "@/lib/school-time";

export default function StudentHomePage() {
  const workspaceId = useWorkspaceId();
  const sessions = useQuery(api.sessions.listMyUpcoming, { workspaceId });
  const tz = useQuery(api.school.getTimezone, { workspaceId });
  const classes = useQuery(api.cohorts.list, { workspaceId });

  if (sessions === undefined || tz === undefined || classes === undefined) {
    return <div className="h-full flex items-center justify-center"><Loader className="size-5 animate-spin text-muted-foreground" /></div>;
  }

  const next = sessions[0];
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Welcome back</h1>
          <p className="text-sm text-muted-foreground">{classes.map((c) => c.name).join(" · ") || "You're not in a class yet."}</p>
        </div>

        <section className="rounded-lg border p-5 space-y-2">
          <p className="text-sm font-medium text-muted-foreground flex items-center gap-1"><MonitorPlay className="size-4" /> Next session</p>
          {next ? (
            <>
              <p className="text-xl font-semibold">{formatInZone(next.startsAt, tz, "EEEE, MMM d · h:mm a")}</p>
              <p className="text-sm text-muted-foreground">
                {next.kind === "exam" ? "Final exam" : next.moduleNumbers.map((n) => CURRICULUM[n - 1]?.title).join(", ")}
                {next.instructorName ? ` · Instructor ${next.instructorName}` : ""}
              </p>
              <p className="text-sm">The Join button appears here 10 minutes before class starts.</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No sessions scheduled yet. We'll email you when your schedule is set.</p>
          )}
        </section>

        <section className="rounded-lg border p-5 space-y-2">
          <p className="text-sm font-medium text-muted-foreground">Training hours</p>
          <p className="text-xl font-semibold tabular-nums">0 / {REQUIRED_LECTURE_HOURS}</p>
          <p className="text-sm text-muted-foreground">Hours are credited automatically while you attend live class.</p>
        </section>

        <Link href={`/workspaces/${workspaceId}/schedule`} className="text-sm underline inline-flex items-center gap-1">
          <CalendarDays className="size-4" /> Full schedule
        </Link>
      </div>
    </div>
  );
}
```
(The "0 / 40" figure and the Join button become live in Plan 3. Keep the copy as written.)

- [ ] **Step 7: Route students on the school's root page**

In `src/app/workspaces/[workspaceId]/page.tsx`:
- Add `import { useQuery } from "convex/react";` and `import { api } from "../../../../convex/_generated/api";`.
- Add `const next = useQuery(api.onboarding.nextStep, { workspaceId });` after the existing hooks.
- At the very start of the existing `useEffect`, insert:
```ts
    if (next === "onboarding") { router.replace(`/workspaces/${workspaceId}/onboarding`); return; }
    if (next === "home") { router.replace(`/workspaces/${workspaceId}/home`); return; }
    if (next !== "staff") return;
```
- Add `next` to that effect's dependency array.

Staff keep today's behavior (first channel, or the create-channel modal).

- [ ] **Step 8: Verify**

Run: `npm run typecheck && npm run lint && npm test && npm run build`
Expected: pass. If the `capture` attribute types complain, `capture="user"` and `capture="environment"` are valid React values for file inputs.

- [ ] **Step 9: Commit**

```bash
git add -A src
git commit -m "feat: student onboarding wizard (details, photo ID, device check, rules) and student home" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Invite panel on the class screen

**Files:** Create `src/features/admin/components/invite-panel.tsx`; Modify `src/app/workspaces/[workspaceId]/admin/cohorts/[cohortId]/page.tsx`

- [ ] **Step 1: Create the panel**

Create `src/features/admin/components/invite-panel.tsx`:
```tsx
"use client";

import * as React from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const errorText = (e: unknown) => (e instanceof ConvexError ? String(e.data) : (e as Error).message);

const EMAIL_LABEL: Record<string, string> = {
  queued: "Sending…",
  sent: "Email sent",
  failed: "Email failed",
  not_configured: "Email not set up, share the link",
};

export function InvitePanel({ cohortId }: { cohortId: Id<"cohorts"> }) {
  const invites = useQuery(api.invites.listForCohort, { cohortId });
  const create = useAction(api.invites.createManual);
  const resend = useAction(api.invites.resend);
  const revoke = useMutation(api.invites.revoke);
  const [lastLink, setLastLink] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function onInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setPending(true);
    try {
      const { link } = await create({ cohortId, name: String(f.get("name") ?? ""), email: String(f.get("email") ?? "") });
      setLastLink(link);
      toast.success("Invite created");
      form.reset();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setPending(false);
    }
  }

  const pendingInvites = (invites ?? []).filter((i) => i.status === "pending");

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Invite a student</h2>
      <form onSubmit={onInvite} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <Input name="name" placeholder="Full name" aria-label="Student name" required />
        <Input name="email" type="email" placeholder="Email" aria-label="Student email" required />
        <Button type="submit" disabled={pending}>{pending ? "Inviting…" : "Invite"}</Button>
      </form>

      {lastLink ? (
        <div className="rounded-md border p-3 text-sm space-y-2">
          <p className="font-medium">Invite link (one-time, 30 days)</p>
          <p className="break-all text-muted-foreground">{lastLink}</p>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(lastLink);
                toast.success("Copied");
              } catch {
                toast.error("Copy failed. Select the link and copy it manually.");
              }
            }}
          >
            Copy link
          </Button>
        </div>
      ) : null}

      {pendingInvites.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {pendingInvites.map((i) => (
            <li key={i._id} className="p-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{i.name}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {i.email} · {i.expired ? "Expired" : EMAIL_LABEL[i.emailStatus]}{i.source === "webhook" ? " · from website" : ""}
                </p>
              </div>
              <div className="flex gap-1 shrink-0">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    try {
                      const { link } = await resend({ inviteId: i._id });
                      setLastLink(link);
                      toast.success("New link sent");
                    } catch (err) {
                      toast.error(errorText(err));
                    }
                  }}
                >
                  Resend
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    if (!window.confirm(`Revoke ${i.name}'s invite? This frees their seat.`)) return;
                    try {
                      await revoke({ inviteId: i._id });
                      toast.success("Invite revoked");
                    } catch (err) {
                      toast.error(errorText(err));
                    }
                  }}
                >
                  Revoke
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 2: Show it on the class page**

In `src/app/workspaces/[workspaceId]/admin/cohorts/[cohortId]/page.tsx`:
- Import `InvitePanel` from `@/features/admin/components/invite-panel`.
- Inside the right-hand column, render `<InvitePanel cohortId={id} />` above `<RosterPanel ... />`. Wrap both in `<div className="space-y-8">` so they stack.

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npm run lint && npm run build`
Expected: pass.

- [ ] **Step 4: Commit**

```bash
git add -A src
git commit -m "feat: invite students from the class screen with copyable link, resend and revoke" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Docs, environment and push

**Files:** Modify `README.md`

- [ ] **Step 1: Document the webhook and env vars**

Append to `README.md`:
```markdown
## Enrollment from the marketing website

Set these in Convex (`npx convex env set NAME value`):
- `SITE_URL`: this app's URL (for example `https://app.sunshinesecurityschool.com`)
- `ENROLLMENT_WEBHOOK_SECRET`: a long random string shared with the marketing site
- `RESEND_API_KEY` and `EMAIL_FROM` (for example `Sunshine Security School <enroll@yourdomain.com>`), with the domain verified in Resend

**List open classes:** `GET https://<deployment>.convex.site/public/cohorts`
→ `[{ id, name, startDate, endDate, seatsLeft, timezone }]` (times are epoch ms; CORS open)

**Report a paid enrollment:** `POST https://<deployment>.convex.site/webhooks/enrollment`
- Headers:
  - `X-Sunshine-Timestamp: <unix seconds>`
  - `X-Sunshine-Signature: hex(HMAC-SHA256(ENROLLMENT_WEBHOOK_SECRET, "<timestamp>.<raw body>"))`
- Body: `{ "orderId": "...", "cohortId": "<id from /public/cohorts>", "email": "...", "name": "...", "phone": "..." }`
- Responses:
  - `200 { status: "created" | "duplicate", inviteId }`
  - `400` invalid body
  - `401` bad or stale signature (more than 5 minutes)
  - `404` unknown class
  - `409` class full
  - `422` other rule
  - `503` not configured
- Retrying the same `orderId` is safe.

Node.js example (marketing site):
```js
import crypto from "node:crypto";
const body = JSON.stringify({ orderId, cohortId, email, name, phone });
const ts = Math.floor(Date.now() / 1000).toString();
const sig = crypto.createHmac("sha256", process.env.ENROLLMENT_WEBHOOK_SECRET).update(`${ts}.${body}`).digest("hex");
await fetch(`${CONVEX_SITE_URL}/webhooks/enrollment`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Sunshine-Timestamp": ts, "X-Sunshine-Signature": sig },
  body,
});
```
```

- [ ] **Step 2: Push to dev and set dev env**

Run:
```bash
npx convex dev --once
npx convex env list
```
If `SITE_URL` isn't set, run `npx convex env set SITE_URL http://localhost:3000`. If `ENROLLMENT_WEBHOOK_SECRET` isn't set, run `npx convex env set ENROLLMENT_WEBHOOK_SECRET "$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"`. Leave `RESEND_API_KEY` and `EMAIL_FROM` for the user to set once their Resend domain is verified. Until then, invites show "Email not set up, share the link".

- [ ] **Step 3: Full check and commit**

Run: `npm run lint && npm run typecheck && npm test && npm run build`
Expected: all pass.
```bash
git add README.md
git commit -m "docs: enrollment webhook contract and environment setup" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Manual check

- [ ] **Step 1:** Run `npx convex dev` and `npm run dev`. As the admin, open a class and invite yourself using a second email address you control. The invite shows "Email not set up, share the link" until Resend is configured. Copy the link.
- [ ] **Step 2:** In a private window, open the link. You see the class name and dates. Sign up with that same email, then click **Join my class**: you land on onboarding.
- [ ] **Step 3:** Complete the four steps: a phone like `407-555-0100`, two photos (ID and selfie), allow camera and mic, then the rules. You land on Home with your next session.
- [ ] **Step 4:** Open the link again: it shows "You're already enrolled". As admin, the student is on the roster and the pending invite is gone.
- [ ] **Step 5:** Sign a test webhook using the README's Node snippet, with the dev `ENROLLMENT_WEBHOOK_SECRET` (`npx convex env get ENROLLMENT_WEBHOOK_SECRET`) and the `.convex.site` URL. Expect `200 {"status":"created"}`, and the second send returns `"duplicate"`.
- [ ] **Step 6:** Report anything that behaved differently.

---

## What comes next

**Plan 3: Live classroom**
- An authenticated LiveKit token action.
- Attendance from LiveKit webhooks.
- Single-device enforcement.
- An instructor Florida location check at the start of each session.
- Live ID verification against the uploaded photo ID.
- PDF slide import with reading-time enforcement.
- The instructor console.
- Cohort chat.
- Sentry error monitoring.
