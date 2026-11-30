import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMembership } from "./lib/roles";
import { isModuleNumber, MIN_EXAM_HOURS } from "./lib/curriculum";
import { instructorEligibility } from "./lib/eligibility";
import { activeEnrollmentsInSchool } from "./cohorts";

const HOUR_MS = 3_600_000;
const MAX_SESSION_HOURS = 12;
const UPCOMING_LIMIT = 100;

function overlaps(a: { startsAt: number; endsAt: number }, b: { startsAt: number; endsAt: number }) {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/** Live sessions whose start is within MAX_SESSION_HOURS before `endsAt`; enough to find any overlap. */
async function nearbyForCohort(ctx: QueryCtx, cohortId: Id<"cohorts">, startsAt: number, endsAt: number) {
  return await ctx.db
    .query("sessions")
    .withIndex("by_cohort_start", (q) =>
      q.eq("cohortId", cohortId).gt("startsAt", startsAt - MAX_SESSION_HOURS * HOUR_MS).lt("startsAt", endsAt)
    )
    .take(50);
}

async function nearbyForInstructor(ctx: QueryCtx, instructorUserId: Id<"users">, startsAt: number, endsAt: number) {
  return await ctx.db
    .query("sessions")
    .withIndex("by_instructor_start", (q) =>
      q.eq("instructorUserId", instructorUserId).gt("startsAt", startsAt - MAX_SESSION_HOURS * HOUR_MS).lt("startsAt", endsAt)
    )
    .take(50);
}

export const create = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    cohortId: v.id("cohorts"),
    kind: v.union(v.literal("lecture"), v.literal("exam")),
    startsAt: v.number(),
    endsAt: v.number(),
    moduleNumbers: v.array(v.number()),
    instructorUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireMembership(ctx, args.workspaceId, ["admin"]);
    const cohort = await ctx.db.get(args.cohortId);
    if (!cohort || cohort.workspaceId !== args.workspaceId) throw new Error("Class not found");
    if (cohort.status === "cancelled" || cohort.status === "completed") throw new Error("This class is closed");

    if (args.endsAt <= args.startsAt) throw new Error("A session must end after it starts");
    if (args.startsAt < cohort.startDate || args.endsAt > cohort.endDate) {
      throw new Error("Sessions must fall within the class dates");
    }
    const hours = (args.endsAt - args.startsAt) / HOUR_MS;
    if (hours > MAX_SESSION_HOURS) throw new Error(`A session can be at most ${MAX_SESSION_HOURS} hours`);

    const moduleNumbers = [...new Set(args.moduleNumbers)].sort((a, b) => a - b);
    if (args.kind === "lecture") {
      if (moduleNumbers.length === 0) throw new Error("Pick at least one curriculum module for a lecture");
      if (!moduleNumbers.every(isModuleNumber)) throw new Error("Unknown curriculum module");
    } else {
      if (moduleNumbers.length > 0) throw new Error("Exam sessions don't cover curriculum modules");
      if (hours < MIN_EXAM_HOURS) throw new Error(`The exam session must be at least ${MIN_EXAM_HOURS} hours (Rule 5N-1.140(1)(b))`);
    }

    const instructorMember = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.instructorUserId))
      .unique();
    if (!instructorMember) throw new Error("Instructor is not a member of this school");
    if (instructorMember.role !== "instructor" && instructorMember.role !== "admin") {
      throw new Error("That person is not an instructor");
    }
    const profile = await ctx.db
      .query("instructorProfiles")
      .withIndex("by_workspace_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.instructorUserId))
      .unique();
    const eligibility = instructorEligibility(profile, args.endsAt);
    if (!eligibility.ok) throw new Error(`Instructor can't teach this session: ${eligibility.reasons.join("; ")}`);

    const candidate = { startsAt: args.startsAt, endsAt: args.endsAt };
    const clash = (list: Doc<"sessions">[]) => list.some((s) => s.status !== "cancelled" && overlaps(s, candidate));
    if (clash(await nearbyForCohort(ctx, args.cohortId, args.startsAt, args.endsAt))) {
      throw new Error("This overlaps another session in the same class");
    }
    if (clash(await nearbyForInstructor(ctx, args.instructorUserId, args.startsAt, args.endsAt))) {
      throw new Error("This overlaps another session the instructor is teaching");
    }

    const sessionId = await ctx.db.insert("sessions", {
      workspaceId: args.workspaceId,
      cohortId: args.cohortId,
      kind: args.kind,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      moduleNumbers,
      instructorUserId: args.instructorUserId,
      status: "scheduled",
      createdBy: userId,
      createdAt: Date.now(),
    });
    return { sessionId };
  },
});

export const cancel = mutation({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (!session) throw new Error("Session not found");
    await requireMembership(ctx, session.workspaceId, ["admin"]);
    await ctx.db.patch(sessionId, { status: "cancelled" });
    return { success: true };
  },
});

/** Upcoming (and in-progress) sessions for the caller: admins see the school,
 *  instructors what they teach, students their active classes. */
export const listMyUpcoming = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    const { userId, member } = await requireMembership(ctx, workspaceId);
    const from = Date.now() - MAX_SESSION_HOURS * HOUR_MS;
    let sessions: Doc<"sessions">[] = [];

    if (member.role === "admin" || member.role === "auditor") {
      sessions = await ctx.db
        .query("sessions")
        .withIndex("by_workspace_start", (q) => q.eq("workspaceId", workspaceId).gt("startsAt", from))
        .take(UPCOMING_LIMIT);
    } else if (member.role === "instructor") {
      sessions = await ctx.db
        .query("sessions")
        .withIndex("by_instructor_start", (q) => q.eq("instructorUserId", userId).gt("startsAt", from))
        .filter((q) => q.eq(q.field("workspaceId"), workspaceId))
        .take(UPCOMING_LIMIT);
    } else {
      const enrollments = await activeEnrollmentsInSchool(ctx, userId, workspaceId);
      for (const e of enrollments) {
        const batch = await ctx.db
          .query("sessions")
          .withIndex("by_cohort_start", (q) => q.eq("cohortId", e.cohortId).gt("startsAt", from))
          .take(UPCOMING_LIMIT);
        sessions.push(...batch);
      }
    }

    const now = Date.now();
    const live = sessions.filter((s) => s.status !== "cancelled" && s.endsAt > now).sort((a, b) => a.startsAt - b.startsAt);
    return await Promise.all(
      live.slice(0, UPCOMING_LIMIT).map(async (s) => ({
        ...s,
        cohortName: (await ctx.db.get(s.cohortId))?.name ?? "",
        instructorName: (await ctx.db.get(s.instructorUserId))?.name ?? null,
      }))
    );
  },
});
