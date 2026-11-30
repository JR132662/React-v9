import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMembership, canReadAll } from "./lib/roles";
import { scheduleCoverage } from "./lib/curriculum";

const DAY_MS = 86_400_000;

/** Admins, instructors and auditors may see any class; students only classes they're actively enrolled in. */
export async function requireCohortAccess(ctx: QueryCtx, cohortId: Id<"cohorts">) {
  const cohort = await ctx.db.get(cohortId);
  if (!cohort) throw new Error("Class not found");
  const { userId, member } = await requireMembership(ctx, cohort.workspaceId);
  if (!canReadAll(member)) {
    const enrollment = await ctx.db
      .query("enrollments")
      .withIndex("by_cohort_user", (q) => q.eq("cohortId", cohortId).eq("userId", userId))
      .unique();
    if (!enrollment || enrollment.status !== "active") throw new Error("Not authorized");
  }
  return { cohort, userId, member };
}

export async function countActiveEnrollments(ctx: QueryCtx, cohortId: Id<"cohorts">) {
  let n = 0;
  for await (const e of ctx.db.query("enrollments").withIndex("by_cohort", (q) => q.eq("cohortId", cohortId))) {
    if (e.status === "active") n++;
  }
  return n;
}

/** Seats in use: active enrollments plus pending, unexpired invites (a paid student's seat is held until they accept). */
export async function seatsTaken(ctx: QueryCtx, cohortId: Id<"cohorts">, now: number) {
  let n = await countActiveEnrollments(ctx, cohortId);
  for await (const i of ctx.db.query("invites").withIndex("by_cohort", (q) => q.eq("cohortId", cohortId))) {
    if (i.status === "pending" && i.expiresAt > now) n++;
  }
  return n;
}

/** The caller's active enrollments in one school (never another school's). */
export async function activeEnrollmentsInSchool(ctx: QueryCtx, userId: Id<"users">, workspaceId: Id<"workspaces">) {
  return await ctx.db
    .query("enrollments")
    .withIndex("by_user_workspace", (q) => q.eq("userId", userId).eq("workspaceId", workspaceId))
    .filter((q) => q.eq(q.field("status"), "active"))
    .take(100);
}

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    const { userId, member } = await requireMembership(ctx, workspaceId);
    let cohorts: Doc<"cohorts">[];
    if (canReadAll(member)) {
      cohorts = await ctx.db
        .query("cohorts")
        .withIndex("by_workspace_start", (q) => q.eq("workspaceId", workspaceId))
        .order("desc")
        .take(100);
    } else {
      const mine = await activeEnrollmentsInSchool(ctx, userId, workspaceId);
      const docs = await Promise.all(mine.map((e) => ctx.db.get(e.cohortId)));
      cohorts = docs.filter((c): c is Doc<"cohorts"> => c !== null && c.workspaceId === workspaceId);
    }
    return await Promise.all(cohorts.map(async (c) => ({ ...c, enrolled: await countActiveEnrollments(ctx, c._id) })));
  },
});

export const get = query({
  args: { cohortId: v.id("cohorts") },
  handler: async (ctx, { cohortId }) => {
    // A well-formed id for a deleted or never-existing class: let the page say "not found".
    if (!(await ctx.db.get(cohortId))) return null;
    const { cohort } = await requireCohortAccess(ctx, cohortId);
    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_cohort_start", (q) => q.eq("cohortId", cohortId))
      .take(100);
    const withNames = await Promise.all(
      sessions.map(async (s) => ({ ...s, instructorName: (await ctx.db.get(s.instructorUserId))?.name ?? null }))
    );
    return {
      cohort,
      enrolled: await countActiveEnrollments(ctx, cohortId),
      sessions: withNames,
      coverage: scheduleCoverage(sessions),
    };
  },
});

export const create = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    startDate: v.number(),
    endDate: v.number(),
    capacity: v.number(),
  },
  handler: async (ctx, { workspaceId, ...input }) => {
    const { userId } = await requireMembership(ctx, workspaceId, ["admin"]);
    const name = input.name.trim();
    if (!name) throw new Error("Class name is required");
    if (!Number.isFinite(input.startDate) || !Number.isFinite(input.endDate)) throw new Error("Enter valid dates for the class");
    if (input.endDate < input.startDate) throw new Error("End date must be on or after the start date");
    if (input.endDate - input.startDate > 60 * DAY_MS) throw new Error("A class can run at most 60 days");
    if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 100) {
      throw new Error("Capacity must be a whole number from 1 to 100");
    }
    const cohortId = await ctx.db.insert("cohorts", {
      workspaceId,
      name,
      startDate: input.startDate,
      endDate: input.endDate,
      capacity: input.capacity,
      status: "scheduled",
      createdBy: userId,
      createdAt: Date.now(),
    });
    return { cohortId };
  },
});

export const setStatus = mutation({
  args: {
    cohortId: v.id("cohorts"),
    status: v.union(v.literal("scheduled"), v.literal("in_progress"), v.literal("completed"), v.literal("cancelled")),
  },
  handler: async (ctx, { cohortId, status }) => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new Error("Class not found");
    await requireMembership(ctx, cohort.workspaceId, ["admin"]);
    await ctx.db.patch(cohortId, { status });
    return { success: true };
  },
});
