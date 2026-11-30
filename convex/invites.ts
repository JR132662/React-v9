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
    const now = Date.now();
    // An expired invite no longer holds its seat; re-check capacity before reviving it.
    if (invite.expiresAt <= now) {
      const cohort = await ctx.db.get(invite.cohortId);
      if (!cohort) throw new ConvexError("Class not found");
      if ((await seatsTaken(ctx, invite.cohortId, now)) >= cohort.capacity) throw new ConvexError("This class is full");
    }
    await ctx.db.patch(inviteId, { tokenHash, expiresAt: now + INVITE_TTL_MS, emailStatus: "queued", emailError: undefined });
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
      .map((row) => {
        const { tokenHash, ...r } = row;
        void tokenHash;
        return { ...r, expired: r.status === "pending" && r.expiresAt <= now };
      });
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
    const cohort = await ctx.db.get(invite.cohortId);
    if (!cohort || cohort.status === "cancelled" || cohort.status === "completed") {
      throw new ConvexError("This class is no longer open. Contact the school.");
    }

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
