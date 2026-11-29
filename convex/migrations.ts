import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";

const BATCH = 100;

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
      const replies = await ctx.db
        .query("messages")
        .withIndex("by_parent_message_id", (q) => q.eq("parentMessageId", parent._id))
        .collect();
      if (replies.length === 0) continue;
      const latest = replies.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
      await ctx.db.patch(parent._id, {
        replyCount: replies.length,
        lastReplyAt: latest.createdAt,
        lastReplyId: latest._id,
      });
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.migrations.backfillThreadCounters, {
        cursor: page.continueCursor,
      });
    }
    return { processed: page.page.length, done: page.isDone };
  },
});
