import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireMembership, READ_ALL } from "./lib/roles";
import { countActiveEnrollments } from "./cohorts";

export const addStudent = mutation({
  args: { cohortId: v.id("cohorts"), userId: v.id("users") },
  handler: async (ctx, { cohortId, userId }) => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new Error("Class not found");
    const { userId: adminId } = await requireMembership(ctx, cohort.workspaceId, ["admin"]);
    if (cohort.status === "cancelled" || cohort.status === "completed") throw new Error("This class is closed");

    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", cohort.workspaceId).eq("userId", userId))
      .unique();
    if (!member || member.role !== "student") throw new Error("Only students can be enrolled");

    const existing = await ctx.db
      .query("enrollments")
      .withIndex("by_cohort_user", (q) => q.eq("cohortId", cohortId).eq("userId", userId))
      .unique();
    if (existing?.status === "active") throw new Error("That student is already enrolled");
    if ((await countActiveEnrollments(ctx, cohortId)) >= cohort.capacity) throw new Error("This class is full");

    if (existing) {
      await ctx.db.patch(existing._id, { status: "active", source: "manual", createdAt: Date.now(), createdBy: adminId });
    } else {
      await ctx.db.insert("enrollments", {
        workspaceId: cohort.workspaceId,
        cohortId,
        userId,
        source: "manual",
        status: "active",
        createdAt: Date.now(),
        createdBy: adminId,
      });
    }
    return { success: true };
  },
});

export const withdraw = mutation({
  args: { cohortId: v.id("cohorts"), userId: v.id("users") },
  handler: async (ctx, { cohortId, userId }) => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new Error("Class not found");
    await requireMembership(ctx, cohort.workspaceId, ["admin"]);
    const existing = await ctx.db
      .query("enrollments")
      .withIndex("by_cohort_user", (q) => q.eq("cohortId", cohortId).eq("userId", userId))
      .unique();
    if (!existing || existing.status !== "active") throw new Error("That student isn't enrolled");
    await ctx.db.patch(existing._id, { status: "withdrawn" });
    return { success: true };
  },
});

export const listRoster = query({
  args: { cohortId: v.id("cohorts") },
  handler: async (ctx, { cohortId }) => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new Error("Class not found");
    await requireMembership(ctx, cohort.workspaceId, READ_ALL);
    const rows = await ctx.db.query("enrollments").withIndex("by_cohort", (q) => q.eq("cohortId", cohortId)).take(200);
    const active = rows.filter((r) => r.status === "active");
    return await Promise.all(
      active.map(async (r) => {
        const user = await ctx.db.get(r.userId);
        return { enrollmentId: r._id, userId: r.userId, name: user?.name ?? null, email: user?.email ?? null, source: r.source, createdAt: r.createdAt };
      })
    );
  },
});
