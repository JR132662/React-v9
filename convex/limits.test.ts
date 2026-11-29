import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures.test-helpers";

test("listReplies returns at most 500 replies, oldest first", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const parentId = await t.run(async (ctx) => {
    const p = await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "q", createdAt: 0 });
    for (let i = 1; i <= 510; i++) {
      await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: `r${i}`, parentMessageId: p, createdAt: i });
    }
    return p;
  });

  const replies = await a.as.query(api.messages.listReplies, { parentMessageId: parentId });

  expect(replies).toHaveLength(500);
  expect(replies[0].body).toBe("r1");
});
