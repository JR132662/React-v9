import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";

const license = { diLicenseNumber: "DI1234567", diLicenseExpiresAt: Date.UTC(2028, 0, 1), divisionNotifiedAt: Date.UTC(2026, 11, 1) };

test("admin registers a member as instructor; profile and eligibility are listed", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const e = await makeUser(t, "Emmanuel");
  await addMember(t, workspaceId, e.userId, "student");

  await owner.as.mutation(api.instructors.upsertProfile, { workspaceId, userId: e.userId, ...license });

  const list = await owner.as.query(api.instructors.list, { workspaceId });
  expect(list).toHaveLength(1);
  expect(list[0].name).toBe("Emmanuel");
  expect(list[0].profile?.diLicenseNumber).toBe("DI1234567");
  expect(list[0].eligibleNow.ok).toBe(true);
  expect((await e.as.query(api.members.current, { workspaceId }))?.role).toBe("instructor");
});

test("an admin can also hold an instructor profile without losing admin", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);

  await owner.as.mutation(api.instructors.upsertProfile, { workspaceId, userId: owner.userId, ...license });

  expect((await owner.as.query(api.members.current, { workspaceId }))?.role).toBe("admin");
  expect(await owner.as.query(api.instructors.list, { workspaceId })).toHaveLength(1);
});

test("non-admins cannot manage instructors; non-members cannot be made instructors", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const s = await makeUser(t, "Student");
  await addMember(t, workspaceId, s.userId, "student");
  const outsider = await makeUser(t, "Outsider");

  await expect(s.as.mutation(api.instructors.upsertProfile, { workspaceId, userId: s.userId, ...license })).rejects.toThrow(/Not authorized/);
  await expect(owner.as.mutation(api.instructors.upsertProfile, { workspaceId, userId: outsider.userId, ...license })).rejects.toThrow(/not a member/);
});
