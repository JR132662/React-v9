import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";

test("members.get, getByMemberId and listByWorkspace hide emails from students, show them to staff", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const s = await makeUser(t, "Student");
  await addMember(t, workspaceId, s.userId, "student");
  const other = await makeUser(t, "Other Student");
  const otherMemberId = await addMember(t, workspaceId, other.userId, "student");

  const list = await s.as.query(api.members.listByWorkspace, { workspaceId });
  expect(list.filter((m) => m.user._id !== s.userId).every((m) => m.user.email === undefined)).toBe(true);

  const got = await s.as.query(api.members.get, { workspaceId, userId: other.userId });
  expect(got?.user.name).toBe("Other Student");
  expect(got?.user.email).toBeUndefined();

  const byId = await s.as.query(api.members.getByMemberId, { workspaceId, memberId: otherMemberId });
  expect(byId?.user.name).toBe("Other Student");
  expect(byId?.user.email).toBeUndefined();

  expect((await owner.as.query(api.members.get, { workspaceId, userId: other.userId }))?.user.email).toBe("other.student@example.test");
  expect((await owner.as.query(api.members.getByMemberId, { workspaceId, memberId: otherMemberId }))?.user.email).toBe(
    "other.student@example.test"
  );
});
