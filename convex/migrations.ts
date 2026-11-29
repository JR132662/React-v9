import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";

const BATCH = 25;

/** One-off: sets replyCount/lastReplyAt/lastReplyId on top-level messages created
 *  before thread counters existed. Processes one batch and schedules the next.
 *  Run once per deployment: npx convex run migrations:backfillThreadCounters */
export const backfillThreadCounters = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("messages")
      .withIndex("by_parent_message_id", (q) => q.eq("parentMessageId", undefined))
      .paginate({ numItems: BATCH, cursor: cursor ?? null });

    for (const parent of page.page) {
      let count = 0;
      let latest: Doc<"messages"> | null = null;
      for await (const reply of ctx.db
        .query("messages")
        .withIndex("by_parent_message_id", (q) => q.eq("parentMessageId", parent._id))) {
        count += 1;
        if (!latest || reply.createdAt > latest.createdAt) latest = reply;
      }
      if (!latest) continue;
      await ctx.db.patch(parent._id, {
        replyCount: count,
        lastReplyAt: latest.createdAt,
        lastReplyId: latest._id,
      });
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.migrations.backfillThreadCounters, {
        cursor: page.continueCursor,
      });
    }
    const result = { processed: page.page.length, done: page.isDone };
    console.log("backfillThreadCounters", { ...result, cursor: page.continueCursor });
    return result;
  },
});

/** One-off (Plan 2A): legacy "member" role becomes "student". Small table; one pass.
 *  Run once per deployment: npx convex run migrations:memberRoleToStudent */
export const memberRoleToStudent = internalMutation({
  args: {},
  handler: async (ctx) => {
    let changed = 0;
    for await (const m of ctx.db.query("members")) {
      if (m.role === "member") {
        await ctx.db.patch(m._id, { role: "student" });
        changed++;
      }
    }
    return { changed };
  },
});
