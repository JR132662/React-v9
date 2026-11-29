import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures.test-helpers";

const DAY = 24 * 60 * 60 * 1000;

test("signed-out users cannot list or create events", async () => {
  const t = makeTest();
  const { userId } = await makeUser(t, "Admin");
  const { workspaceId } = await makeSchool(t, userId);

  await expect(t.query(api.events.listByWorkspace, { workspaceId })).rejects.toThrow(/Not authenticated/);
  await expect(
    t.mutation(api.events.create, { workspaceId, title: "x", startTime: Date.now() })
  ).rejects.toThrow(/Not authenticated/);
});

test("non-members cannot list events", async () => {
  const t = makeTest();
  const { userId } = await makeUser(t, "Admin");
  const { workspaceId } = await makeSchool(t, userId);
  const outsider = await makeUser(t, "Outsider");

  await expect(outsider.as.query(api.events.listByWorkspace, { workspaceId })).rejects.toThrow(/Not authorized/);
});

test("lists only upcoming events (from 24h ago), soonest first", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "Admin");
  const { workspaceId } = await makeSchool(t, userId);
  const now = Date.now();

  await as.mutation(api.events.create, { workspaceId, title: "old", startTime: now - 3 * DAY });
  await as.mutation(api.events.create, { workspaceId, title: "later", startTime: now + 2 * DAY });
  await as.mutation(api.events.create, { workspaceId, title: "soon", startTime: now + DAY });

  const events = await as.query(api.events.listByWorkspace, { workspaceId });

  expect(events.map((e) => e.title)).toEqual(["soon", "later"]);
});
