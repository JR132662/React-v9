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

const DAY = 86_400_000;
const settings = {
  timezone: "America/New_York" as const,
  locationMode: "any_florida" as const,
  retakeMaxAttempts: 2,
  retakeWaitHours: 24,
};

test("settings, class and instructor inputs reject non-finite and fractional numbers", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);

  await expect(owner.as.mutation(api.school.updateSettings, { workspaceId, ...settings, retakeWaitHours: 1.5 })).rejects.toThrow(/whole number/);
  await expect(owner.as.mutation(api.school.updateSettings, { workspaceId, ...settings, retakeWaitHours: NaN })).rejects.toThrow(/whole number/);
  await expect(
    owner.as.mutation(api.school.updateSettings, { workspaceId, ...settings, dsLicenseExpiresAt: Infinity })
  ).rejects.toThrow(/license expiry/i);

  const start = Date.now() + 7 * DAY;
  const cohort = { workspaceId, name: "Class", startDate: start, endDate: start + DAY, capacity: 10 };
  await expect(owner.as.mutation(api.cohorts.create, { ...cohort, startDate: NaN })).rejects.toThrow(/valid dates/);
  await expect(owner.as.mutation(api.cohorts.create, { ...cohort, endDate: Infinity })).rejects.toThrow(/valid dates/);

  const e = await makeUser(t, "Emmanuel");
  await addMember(t, workspaceId, e.userId, "student");
  const profile = { workspaceId, userId: e.userId, diLicenseNumber: "DI1", diLicenseExpiresAt: Date.now() + 365 * DAY };
  await expect(owner.as.mutation(api.instructors.upsertProfile, { ...profile, diLicenseExpiresAt: NaN })).rejects.toThrow(/expiry/);
  await expect(owner.as.mutation(api.instructors.upsertProfile, { ...profile, divisionNotifiedAt: NaN })).rejects.toThrow(/notice date/);
  await expect(
    owner.as.mutation(api.instructors.upsertProfile, { ...profile, divisionNotifiedAt: Date.now() + 3 * DAY })
  ).rejects.toThrow(/future/);
  await owner.as.mutation(api.instructors.upsertProfile, { ...profile, divisionNotifiedAt: Date.now() + DAY / 2 });
});

test("replacing an instructor's license copy deletes the old file", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const e = await makeUser(t, "Emmanuel");
  await addMember(t, workspaceId, e.userId, "student");
  const first = await t.run((ctx) => ctx.storage.store(new Blob(["first"])));
  const second = await t.run((ctx) => ctx.storage.store(new Blob(["second"])));
  const profile = { workspaceId, userId: e.userId, diLicenseNumber: "DI1", diLicenseExpiresAt: Date.now() + 365 * DAY };

  await owner.as.mutation(api.instructors.upsertProfile, { ...profile, licenseCopyId: first });
  await owner.as.mutation(api.instructors.upsertProfile, profile); // no new file: keep the old one
  expect(await t.run((ctx) => ctx.storage.getUrl(first))).not.toBeNull();

  await owner.as.mutation(api.instructors.upsertProfile, { ...profile, licenseCopyId: second });
  expect(await t.run((ctx) => ctx.storage.getUrl(first))).toBeNull();
  expect(await t.run((ctx) => ctx.storage.getUrl(second))).not.toBeNull();
});

test("re-enrolling a withdrawn student puts them back on the roster as a fresh manual enrollment", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const s = await makeUser(t, "Student");
  await addMember(t, workspaceId, s.userId, "student");
  const start = Date.now() + 7 * DAY;
  const { cohortId } = await owner.as.mutation(api.cohorts.create, { workspaceId, name: "Class", startDate: start, endDate: start + DAY, capacity: 10 });

  await owner.as.mutation(api.enrollments.addStudent, { cohortId, userId: s.userId });
  await owner.as.mutation(api.enrollments.withdraw, { cohortId, userId: s.userId });
  // Pretend the first enrollment came from an old webhook order, by someone else, long ago.
  await t.run(async (ctx) => {
    const row = await ctx.db.query("enrollments").withIndex("by_cohort_user", (q) => q.eq("cohortId", cohortId).eq("userId", s.userId)).unique();
    await ctx.db.patch(row!._id, { source: "webhook", createdAt: 1, createdBy: undefined });
  });

  await owner.as.mutation(api.enrollments.addStudent, { cohortId, userId: s.userId });
  const roster = await owner.as.query(api.enrollments.listRoster, { cohortId });
  expect(roster.map((r) => r.userId)).toEqual([s.userId]);
  expect(roster[0].source).toBe("manual");
  expect(roster[0].createdAt).toBeGreaterThan(1);
  const row = await t.run((ctx) => ctx.db.get(roster[0].enrollmentId));
  expect(row?.createdBy).toBe(owner.userId);
});
