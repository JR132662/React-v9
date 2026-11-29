import { v } from "convex/values";
import { query, mutation, type QueryCtx } from "./_generated/server";
import { auth } from "./auth";

const UPCOMING_LIMIT = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

async function requireMember(ctx: QueryCtx, rawWorkspaceId: string) {
  const userId = await auth.getUserId(ctx);
  if (!userId) throw new Error("Not authenticated");

  const workspaceId = ctx.db.normalizeId("workspaces", rawWorkspaceId);
  if (!workspaceId) throw new Error("Not authorized");

  const member = await ctx.db
    .query("members")
    .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
    .unique();
  if (!member) throw new Error("Not authorized");

  return { userId, workspaceId, member };
}

export const listByWorkspace = query({
  args: { workspaceId: v.string() },
  handler: async (ctx, { workspaceId }) => {
    await requireMember(ctx, workspaceId);
    return await ctx.db
      .query("events")
      .withIndex("by_workspace_start", (q) =>
        q.eq("workspaceId", workspaceId).gte("startTime", Date.now() - DAY_MS)
      )
      .order("asc")
      .take(UPCOMING_LIMIT);
  },
});

export const create = mutation({
  args: {
    workspaceId: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    startTime: v.number(),
    endTime: v.optional(v.number()),
    location: v.optional(v.string()),
    virtualLink: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.workspaceId);
    const title = args.title.trim();
    if (!title) throw new Error("Title is required");

    return await ctx.db.insert("events", {
      workspaceId: args.workspaceId,
      title,
      description: args.description,
      startTime: args.startTime,
      endTime: args.endTime,
      location: args.location,
      virtualLink: args.virtualLink,
      createdBy: userId,
      createdAt: Date.now(),
    });
  },
});
