import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures.test-helpers";
import type { Id } from "./_generated/dataModel";

async function seedUnread(t: ReturnType<typeof makeTest>, userId: Id<"users">, workspaceId: Id<"workspaces">, n: number) {
  await t.run(async (ctx) => {
    for (let i = 0; i < n; i++) {
      await ctx.db.insert("notifications", { userId, workspaceId, type: "mention", createdAt: i });
    }
  });
}

test("unread count is exact below the cap", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "A");
  const { workspaceId } = await makeSchool(t, userId);
  await seedUnread(t, userId, workspaceId, 7);

  expect(await as.query(api.notifications.countUnreadByWorkspace, { workspaceId })).toBe(7);
});

test("unread count stops at 100 (the badge shows 99+)", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "A");
  const { workspaceId } = await makeSchool(t, userId);
  await seedUnread(t, userId, workspaceId, 150);

  expect(await as.query(api.notifications.countUnreadByWorkspace, { workspaceId })).toBe(100);
});

test("mark all read clears unread", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "A");
  const { workspaceId } = await makeSchool(t, userId);
  await seedUnread(t, userId, workspaceId, 12);

  await as.mutation(api.notifications.markAllRead, { workspaceId });

  expect(await as.query(api.notifications.countUnreadByWorkspace, { workspaceId })).toBe(0);
});
