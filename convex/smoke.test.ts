import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures.test-helpers";

test("a member can list channels in their school", async () => {
  const t = makeTest();
  const { userId, as } = await makeUser(t, "Admin One");
  const { workspaceId } = await makeSchool(t, userId);

  const channels = await as.query(api.channels.get, { workspaceId });

  expect(channels.map((c) => c.name)).toEqual(["general"]);
});
