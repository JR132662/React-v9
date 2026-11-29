import { expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";

test("replying updates the parent's thread counters", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const b = await makeUser(t, "Bob");
  await addMember(t, workspaceId, b.userId);

  const { messageId: parentId } = await a.as.mutation(api.messages.send, { channelId, body: "question" });
  await b.as.mutation(api.messages.send, { channelId, body: "r1", parentMessageId: parentId });
  const { messageId: r2 } = await b.as.mutation(api.messages.send, { channelId, body: "r2", parentMessageId: parentId });

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(2);
  expect(parent?.lastReplyId).toBe(r2);
});

test("deleting the latest reply rolls the counters back", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { channelId } = await makeSchool(t, a.userId);

  const { messageId: parentId } = await a.as.mutation(api.messages.send, { channelId, body: "q" });
  const { messageId: r1 } = await a.as.mutation(api.messages.send, { channelId, body: "r1", parentMessageId: parentId });
  const { messageId: r2 } = await a.as.mutation(api.messages.send, { channelId, body: "r2", parentMessageId: parentId });

  await a.as.mutation(api.messages.remove, { messageId: r2 });

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(1);
  expect(parent?.lastReplyId).toBe(r1);
});

test("deleting a non-latest reply decrements the count and keeps the latest pointer", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { channelId } = await makeSchool(t, a.userId);

  const { messageId: parentId } = await a.as.mutation(api.messages.send, { channelId, body: "q" });
  const { messageId: r1 } = await a.as.mutation(api.messages.send, { channelId, body: "r1", parentMessageId: parentId });
  const { messageId: r2 } = await a.as.mutation(api.messages.send, { channelId, body: "r2", parentMessageId: parentId });
  const { messageId: r3 } = await a.as.mutation(api.messages.send, { channelId, body: "r3", parentMessageId: parentId });

  await a.as.mutation(api.messages.remove, { messageId: r1 });

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(2);
  expect(parent?.lastReplyId).toBe(r3);
  expect(r2).not.toBe(r3);
});

test("deleting the only reply clears the counters", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { channelId } = await makeSchool(t, a.userId);

  const { messageId: parentId } = await a.as.mutation(api.messages.send, { channelId, body: "q" });
  const { messageId: r1 } = await a.as.mutation(api.messages.send, { channelId, body: "r1", parentMessageId: parentId });

  await a.as.mutation(api.messages.remove, { messageId: r1 });

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(0);
  expect(parent?.lastReplyAt).toBeUndefined();
  expect(parent?.lastReplyId).toBeUndefined();
});

test("an admin deleting another member's reply updates the counters", async () => {
  const t = makeTest();
  const admin = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, admin.userId);
  const b = await makeUser(t, "Bob");
  await addMember(t, workspaceId, b.userId);

  const { messageId: parentId } = await admin.as.mutation(api.messages.send, { channelId, body: "q" });
  const { messageId: r1 } = await b.as.mutation(api.messages.send, { channelId, body: "r1", parentMessageId: parentId });
  const { messageId: r2 } = await b.as.mutation(api.messages.send, { channelId, body: "r2", parentMessageId: parentId });

  await admin.as.mutation(api.messages.remove, { messageId: r2 });

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(1);
  expect(parent?.lastReplyId).toBe(r1);
});

test("deleting a reply on a legacy parent without counters recounts the replies", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const { parentId, firstReply } = await t.run(async (ctx) => {
    const p = await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "legacy", createdAt: 1 });
    const r1 = await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "x", parentMessageId: p, createdAt: 2 });
    await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "y", parentMessageId: p, createdAt: 3 });
    await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "z", parentMessageId: p, createdAt: 4 });
    return { parentId: p, firstReply: r1 };
  });

  await a.as.mutation(api.messages.remove, { messageId: firstReply });

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(2);
  expect(parent?.lastReplyAt).toBe(4);
});

test("my threads include threads I started and threads I replied in", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const b = await makeUser(t, "Bob");
  await addMember(t, workspaceId, b.userId);

  const { messageId: mine } = await a.as.mutation(api.messages.send, { channelId, body: "my question" });
  await b.as.mutation(api.messages.send, { channelId, body: "answer", parentMessageId: mine });
  const { messageId: bobs } = await b.as.mutation(api.messages.send, { channelId, body: "bob question" });
  await a.as.mutation(api.messages.send, { channelId, body: "my reply", parentMessageId: bobs });
  await a.as.mutation(api.messages.send, { channelId, body: "no replies here" });

  const threads = await a.as.query(api.messages.listMyThreadsByWorkspace, { workspaceId });

  expect(threads.map((th) => th.parentMessageId).sort()).toEqual([mine, bobs].sort());
  expect(threads.every((th) => th.replyCount === 1)).toBe(true);
});

test("backfill sets counters on messages created before counters existed", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const parentId = await t.run(async (ctx) => {
    const p = await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "legacy", createdAt: 1 });
    await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "x", parentMessageId: p, createdAt: 2 });
    await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: "y", parentMessageId: p, createdAt: 3 });
    return p;
  });

  await t.mutation(internal.migrations.backfillThreadCounters, {});

  const parent = await t.run((ctx) => ctx.db.get(parentId));
  expect(parent?.replyCount).toBe(2);
  expect(parent?.lastReplyAt).toBe(3);
});

test("backfill walks multiple batches until every parent has counters", async () => {
  const t = makeTest();
  const a = await makeUser(t, "Alice");
  const { workspaceId, channelId } = await makeSchool(t, a.userId);
  const parentIds = await t.run(async (ctx) => {
    const ids = [];
    for (let i = 0; i < 30; i++) {
      const p = await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: `p${i}`, createdAt: 1000 + i });
      await ctx.db.insert("messages", { channelId, workspaceId, userId: a.userId, body: `r${i}`, parentMessageId: p, createdAt: 2000 + i });
      ids.push(p);
    }
    return ids;
  });

  vi.useFakeTimers();
  try {
    await t.mutation(internal.migrations.backfillThreadCounters, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  } finally {
    vi.useRealTimers();
  }

  const counts = await t.run(async (ctx) => Promise.all(parentIds.map(async (id) => (await ctx.db.get(id))?.replyCount)));
  expect(counts).toEqual(parentIds.map(() => 1));
});
