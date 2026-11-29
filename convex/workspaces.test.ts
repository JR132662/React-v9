import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool } from "./testing/fixtures.test-helpers";

test("joining with a valid code makes the user a member", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId); // joinCode "ABC123"
  const student = await makeUser(t, "Student");

  const joined = await student.as.mutation(api.workspaces.join, { joinCode: "ABC123" });

  expect(joined?._id).toBe(workspaceId);
  const member = await t.run((ctx) =>
    ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", student.userId))
      .unique()
  );
  expect(member?.role).toBe("student");
});

test("joining with a wrong code fails", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  await makeSchool(t, owner.userId);
  const student = await makeUser(t, "Student");

  await expect(student.as.mutation(api.workspaces.join, { joinCode: "NOPE00" })).rejects.toThrow(/Invalid join code/);
});
