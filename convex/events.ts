import { v } from "convex/values";
import { query, mutation } from "./_generated/server";

export const listByWorkspace = query({
  args: { workspaceId: v.string() },
  handler: async (ctx, { workspaceId }) => {
    // upcoming first
    return await ctx.db
      .query("events")
      .withIndex("by_workspace_start", (q) => q.eq("workspaceId", workspaceId))
      .order("asc")
      .collect();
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
    const identity = await ctx.auth.getUserIdentity();

    return await ctx.db.insert("events", {
      workspaceId: args.workspaceId,
      title: args.title,
      description: args.description,
      startTime: args.startTime,
      endTime: args.endTime,
      location: args.location,
      virtualLink: args.virtualLink,
      createdBy: identity?.subject,
      createdAt: Date.now(),
    });
  },
});