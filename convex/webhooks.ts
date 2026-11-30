import { ConvexError, v } from "convex/values";
import { httpAction, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { verifySignature } from "./lib/crypto";
import { parseEnrollment } from "./lib/enrollmentPayload";
import { issueAndSend } from "./invites";
import { seatsTaken } from "./cohorts";

const MIN_SECRET_LENGTH = 32;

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
      const tz =
        (await ctx.db.query("schoolSettings").withIndex("by_workspace", (q) => q.eq("workspaceId", c.workspaceId)).unique())?.timezone ??
        "America/New_York";
      out.push({ id: c._id, name: c.name, startDate: c.startDate, endDate: c.endDate, seatsLeft, timezone: tz });
    }
    return out.sort((a, b) => a.startDate - b.startDate);
  },
});

export const enrollmentWebhook = httpAction(async (ctx, req) => {
  const secret = process.env.ENROLLMENT_WEBHOOK_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) return json({ error: "Enrollment webhook is not configured" }, 503);

  // Verify the signature over the raw body before parsing anything.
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
    // Only ConvexError messages are meant for callers; anything else stays internal.
    const message = e instanceof ConvexError ? String(e.data) : "Enrollment failed";
    return json({ error: message }, /full/i.test(message) ? 409 : 422);
  }
});

export const publicCohorts = httpAction(async (ctx) => {
  const list = await ctx.runQuery(internal.webhooks.openCohorts, {});
  return json(list, 200, { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60" });
});
