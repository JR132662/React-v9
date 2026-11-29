import { expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";

test("joining by code makes you a student", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const s = await makeUser(t, "Student");

  await s.as.mutation(api.workspaces.join, { joinCode: "ABC123" });

  const me = await s.as.query(api.members.current, { workspaceId });
  expect(me?.role).toBe("student");
});

test("admin can make someone an instructor; nobody can change their own role", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const e = await makeUser(t, "Emmanuel");
  await addMember(t, workspaceId, e.userId, "student");

  await owner.as.mutation(api.members.updateRole, { workspaceId, userId: e.userId, role: "instructor" });
  expect((await e.as.query(api.members.current, { workspaceId }))?.role).toBe("instructor");

  await expect(
    owner.as.mutation(api.members.updateRole, { workspaceId, userId: owner.userId, role: "student" })
  ).rejects.toThrow(/own role/);
});

test("students cannot change roles", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const s = await makeUser(t, "Student");
  await addMember(t, workspaceId, s.userId, "student");

  await expect(
    s.as.mutation(api.members.updateRole, { workspaceId, userId: s.userId, role: "admin" })
  ).rejects.toThrow(/Not authorized/);
});

test("migration turns legacy 'member' rows into students", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const old = await makeUser(t, "Old");
  await t.run((ctx) => ctx.db.insert("members", { userId: old.userId, workspaceId, role: "member" }));

  const res = await t.mutation(internal.migrations.memberRoleToStudent, {});

  expect(res.changed).toBe(1);
  expect((await old.as.query(api.members.current, { workspaceId }))?.role).toBe("student");
});

test("member list hides emails from students but shows them to staff", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const s = await makeUser(t, "Student");
  await addMember(t, workspaceId, s.userId, "student");

  const asStudent = await s.as.query(api.members.listByWorkspace, { workspaceId });
  const asAdmin = await owner.as.query(api.members.listByWorkspace, { workspaceId });

  expect(asStudent.every((m) => m.user.email === undefined)).toBe(true);
  expect(asAdmin.some((m) => m.user.email === "student@example.test")).toBe(true);
});
