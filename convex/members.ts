import { mutation, query, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";
import type { Doc, Id } from "./_generated/dataModel";
import { roleValidator, isStaff, requireMembership } from "./lib/roles";

const populateUser = async (
  ctx: QueryCtx,
  member: Doc<"members">
): Promise<Doc<"users"> | null> => {
  return await ctx.db.get(member.userId);
};

/** The users doc as other members may see it: staff get everything, everyone else
 *  gets name and avatar only (no email). */
export function publicUser(user: Doc<"users">, viewerIsStaff: boolean) {
  if (viewerIsStaff) return user;
  return { _id: user._id, _creationTime: user._creationTime, name: user.name, image: user.image, email: undefined };
}

const getMyMemberOrNull = async (
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">
): Promise<Doc<"members"> | null> => {
  const userId = await auth.getUserId(ctx);
  if (!userId) return null;

  return await ctx.db
    .query("members")
    .withIndex("by_workspace_id_user_id", (q) =>
      q.eq("workspaceId", workspaceId).eq("userId", userId)
    )
    .unique();
};

export const get = query({
  args: { workspaceId: v.id("workspaces"), userId: v.id("users") },
  handler: async (ctx, args) => {
    // Avoid crashing the UI: if caller isn't a member yet, just return null
    const myMember = await getMyMemberOrNull(ctx, args.workspaceId);
    if (!myMember) return null;

    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", args.userId)
      )
      .unique();

    if (!member) return null;

    const user = await populateUser(ctx, member);
    if (!user) return null;

    // Old shape: { member, user }
    return { member, user: publicUser(user, isStaff(myMember)) };
  },
});

export const current = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const userId = await auth.getUserId(ctx);

    if (!userId) {
      return null;
    }

    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", userId)
      )
      .unique();

    if (!member) {
      return null;
    }

    return member;
  },
});

const requireMember = (ctx: QueryCtx, workspaceId: Id<"workspaces">) => requireMembership(ctx, workspaceId);
const requireAdmin = (ctx: QueryCtx, workspaceId: Id<"workspaces">) => requireMembership(ctx, workspaceId, ["admin"]);

/** Throws if `target` is an admin and no other admin would remain. */
async function assertNotLastAdmin(ctx: QueryCtx, workspaceId: Id<"workspaces">, target: Doc<"members">) {
  if (target.role !== "admin") return;
  const admins = await ctx.db
    .query("members")
    .withIndex("by_workspace_role", (q) => q.eq("workspaceId", workspaceId).eq("role", "admin"))
    .take(2);
  if (admins.length < 2) throw new Error("A school needs at least one admin");
}

/** Sessions are capped at 12 hours, so anything starting within the last 12 hours may still be running. */
const MAX_SESSION_MS = 12 * 60 * 60 * 1000;

/** Throws if `userId` teaches any non-cancelled session in this school that hasn't ended yet. */
async function assertNoUpcomingTeaching(ctx: QueryCtx, workspaceId: Id<"workspaces">, userId: Id<"users">) {
  const now = Date.now();
  const upcoming = await ctx.db
    .query("sessions")
    .withIndex("by_instructor_start", (q) => q.eq("instructorUserId", userId).gt("startsAt", now - MAX_SESSION_MS))
    .filter((q) =>
      q.and(
        q.eq(q.field("workspaceId"), workspaceId),
        q.neq(q.field("status"), "cancelled"),
        q.gt(q.field("endsAt"), now)
      )
    )
    .take(500);
  if (upcoming.length > 0) {
    const n = upcoming.length;
    throw new Error(`Reassign or cancel this instructor's ${n} upcoming session${n === 1 ? "" : "s"} first`);
  }
}

export const listByWorkspace = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    // Avoid "Not authorized" runtime overlay for new accounts / not-yet-joined users
    const myMember = await getMyMemberOrNull(ctx, args.workspaceId);
    if (!myMember) return [];

    const showEmail = isStaff(myMember);
    const data = await ctx.db
      .query("members")
      .withIndex("by_Workspace_Id", (q) => q.eq("workspaceId", args.workspaceId))
      .take(1000);

    const members = [];
    for (const member of data) {
      const user = await populateUser(ctx, member);
      if (!user) continue;
      members.push({
        member,
        user: publicUser(user, showEmail),
      });
    }
    return members;
  },
});

export const getByMemberId = query({
  args: { workspaceId: v.id("workspaces"), memberId: v.id("members") },
  handler: async (ctx, args) => {
    // Avoid crashing the UI: if caller isn't a member yet, just return null
    const myMember = await getMyMemberOrNull(ctx, args.workspaceId);
    if (!myMember) return null;

    const member = await ctx.db.get(args.memberId);
    if (!member) return null;

    if (member.workspaceId !== args.workspaceId) return null;

    const user = await populateUser(ctx, member);
    if (!user) return null;

    return { member, user: publicUser(user, isStaff(myMember)) };
  },
});

export const updateRole = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    role: roleValidator,
  },
  handler: async (ctx, args) => {
    const { userId: callerId } = await requireAdmin(ctx, args.workspaceId);
    if (callerId === args.userId) {
      throw new Error("You cannot change your own role");
    }

    const target = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", args.userId)
      )
      .unique();

    if (!target) {
      throw new Error("Member not found");
    }

    if (args.role !== "admin") await assertNotLastAdmin(ctx, args.workspaceId, target);

    const teaches = target.role === "instructor" || target.role === "admin";
    const willTeach = args.role === "instructor" || args.role === "admin";
    if (teaches && !willTeach) await assertNoUpcomingTeaching(ctx, args.workspaceId, args.userId);

    await ctx.db.patch(target._id, { role: args.role });
    return { success: true };
  },
});

export const removeMember = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const { userId: callerId } = await requireAdmin(ctx, args.workspaceId);
    if (callerId === args.userId) throw new Error("You cannot remove yourself");

    const workspace = await ctx.db.get(args.workspaceId);
    if (workspace?.userId === args.userId) throw new Error("You cannot remove the school owner");

    const target = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", args.userId)
      )
      .unique();

    if (!target) {
      throw new Error("Member not found");
    }

    await assertNotLastAdmin(ctx, args.workspaceId, target);
    await assertNoUpcomingTeaching(ctx, args.workspaceId, args.userId);

    await ctx.db.delete(target._id);
    return { success: true };
  },
});

export const updateMyNotificationSettings = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    muted: v.boolean(),
    notificationLevel: v.union(
      v.literal("all"),
      v.literal("mentions"),
      v.literal("none")
    ),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.workspaceId);

    const me = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", userId)
      )
      .unique();

    if (!me) {
      throw new Error("Member not found");
    }

    await ctx.db.patch(me._id, {
      muted: args.muted,
      notificationLevel: args.notificationLevel,
    });

    return { success: true };
  },
});