import { expect, test } from "vitest";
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

  expect(threads.map((th: any) => th.parentMessageId).sort()).toEqual([mine, bobs].sort());
  expect(threads.every((th: any) => th.replyCount === 1)).toBe(true);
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
