import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";
import type { Id } from "./_generated/dataModel";

const H = 3_600_000;
const DAY = 24 * H;
const license = { diLicenseNumber: "DI1234567", diLicenseExpiresAt: Date.now() + 365 * DAY, divisionNotifiedAt: Date.now() - DAY };

async function setup() {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const e = await makeUser(t, "Emmanuel");
  await addMember(t, workspaceId, e.userId, "student");
  await owner.as.mutation(api.instructors.upsertProfile, { workspaceId, userId: e.userId, ...license });
  const s = await makeUser(t, "Student");
  await addMember(t, workspaceId, s.userId, "student");
  const start = Date.now() + 7 * DAY;
  const { cohortId } = await owner.as.mutation(api.cohorts.create, {
    workspaceId, name: "January Class D", startDate: start, endDate: start + 5 * DAY, capacity: 40,
  });
  const lecture = (dayOffset: number, hours: number, moduleNumbers: number[]) => ({
    workspaceId, cohortId, kind: "lecture" as const,
    startsAt: start + dayOffset * DAY, endsAt: start + dayOffset * DAY + hours * H,
    moduleNumbers, instructorUserId: e.userId,
  });
  return { t, owner, e, s, workspaceId, cohortId, start, lecture };
}

test("admin schedules a lecture; coverage reflects it", async () => {
  const { owner, cohortId, lecture } = await setup();
  await owner.as.mutation(api.sessions.create, lecture(0, 8, [1, 2]));

  const detail = (await owner.as.query(api.cohorts.get, { cohortId }))!;
  expect(detail.sessions).toHaveLength(1);
  expect(detail.sessions[0].instructorName).toBe("Emmanuel");
  expect(detail.coverage.lectureHours).toBe(8);
  expect(detail.coverage.unscheduledModules).not.toContain(1);
});

test("rejects bad sessions: end before start, unknown module, overlap, ineligible instructor", async () => {
  const { t, owner, workspaceId, start, lecture } = await setup();

  await expect(owner.as.mutation(api.sessions.create, { ...lecture(0, 8, [1]), endsAt: start - H })).rejects.toThrow(/end after/);
  await expect(owner.as.mutation(api.sessions.create, lecture(0, 4, [19]))).rejects.toThrow(/module/);
  await expect(owner.as.mutation(api.sessions.create, lecture(0, 13, [1]))).rejects.toThrow(/12 hours/);

  await owner.as.mutation(api.sessions.create, lecture(0, 8, [1]));
  await expect(owner.as.mutation(api.sessions.create, { ...lecture(0, 2, [2]), startsAt: start + 2 * H, endsAt: start + 4 * H })).rejects.toThrow(/overlaps/);

  const noNotice = await makeUser(t, "New Instructor");
  await addMember(t, workspaceId, noNotice.userId, "student");
  await owner.as.mutation(api.instructors.upsertProfile, { workspaceId, userId: noNotice.userId, ...license, divisionNotifiedAt: undefined });
  await expect(
    owner.as.mutation(api.sessions.create, { ...lecture(1, 4, [3]), instructorUserId: noNotice.userId as Id<"users"> })
  ).rejects.toThrow(/5N-1\.138/);
});

test("exam sessions carry no modules and must be at least 2 hours", async () => {
  const { owner, workspaceId, cohortId, start, e } = await setup();
  const exam = { workspaceId, cohortId, kind: "exam" as const, startsAt: start + 4 * DAY, moduleNumbers: [], instructorUserId: e.userId };

  await expect(owner.as.mutation(api.sessions.create, { ...exam, endsAt: start + 4 * DAY + H })).rejects.toThrow(/2 hours/);
  await expect(owner.as.mutation(api.sessions.create, { ...exam, moduleNumbers: [1], endsAt: start + 4 * DAY + 3 * H })).rejects.toThrow(/modules/);
  await owner.as.mutation(api.sessions.create, { ...exam, endsAt: start + 4 * DAY + 3 * H });
});

test("roster: add student, no duplicates, capacity enforced, withdraw", async () => {
  const { t, owner, s, workspaceId, cohortId } = await setup();

  await owner.as.mutation(api.enrollments.addStudent, { cohortId, userId: s.userId });
  await expect(owner.as.mutation(api.enrollments.addStudent, { cohortId, userId: s.userId })).rejects.toThrow(/already enrolled/);
  expect(await owner.as.query(api.enrollments.listRoster, { cohortId })).toHaveLength(1);

  await t.run((ctx) => ctx.db.patch(cohortId, { capacity: 1 }));
  const s2 = await makeUser(t, "Second");
  await addMember(t, workspaceId, s2.userId, "student");
  await expect(owner.as.mutation(api.enrollments.addStudent, { cohortId, userId: s2.userId })).rejects.toThrow(/full/);

  await owner.as.mutation(api.enrollments.withdraw, { cohortId, userId: s.userId });
  expect(await owner.as.query(api.enrollments.listRoster, { cohortId })).toHaveLength(0);
});

test("schedule visibility: students see only their class; instructors see what they teach", async () => {
  const { t, owner, e, s, workspaceId, cohortId, lecture } = await setup();
  await owner.as.mutation(api.sessions.create, lecture(0, 8, [1, 2]));

  expect(await s.as.query(api.sessions.listMyUpcoming, { workspaceId })).toHaveLength(0);
  await owner.as.mutation(api.enrollments.addStudent, { cohortId, userId: s.userId });
  expect(await s.as.query(api.sessions.listMyUpcoming, { workspaceId })).toHaveLength(1);
  expect(await e.as.query(api.sessions.listMyUpcoming, { workspaceId })).toHaveLength(1);
  expect(await owner.as.query(api.sessions.listMyUpcoming, { workspaceId })).toHaveLength(1);

  const other = await makeUser(t, "Other");
  await addMember(t, workspaceId, other.userId, "student");
  await expect(other.as.query(api.cohorts.get, { cohortId })).rejects.toThrow(/Not authorized/);
  await expect(s.as.mutation(api.sessions.create, lecture(1, 2, [3]))).rejects.toThrow(/Not authorized/);
});

test("cancelled sessions drop out of coverage and schedules", async () => {
  const { owner, s, workspaceId, cohortId, lecture } = await setup();
  await owner.as.mutation(api.enrollments.addStudent, { cohortId, userId: s.userId });
  const { sessionId } = await owner.as.mutation(api.sessions.create, lecture(0, 8, [1]));

  await owner.as.mutation(api.sessions.cancel, { sessionId });

  expect((await owner.as.query(api.cohorts.get, { cohortId }))!.coverage.lectureHours).toBe(0);
  expect(await s.as.query(api.sessions.listMyUpcoming, { workspaceId })).toHaveLength(0);
});

test("a demoted instructor can't be scheduled", async () => {
  const { owner, e, workspaceId, lecture } = await setup();
  await owner.as.mutation(api.members.updateRole, { workspaceId, userId: e.userId, role: "student" });
  await expect(owner.as.mutation(api.sessions.create, lecture(0, 4, [1]))).rejects.toThrow(/not an instructor/);
});

async function secondSchool(t: Awaited<ReturnType<typeof setup>>["t"], start: number) {
  const owner2 = await makeUser(t, "Owner Two");
  const { workspaceId: ws2 } = await makeSchool(t, owner2.userId, "Other School");
  const { cohortId: cohort2 } = await owner2.as.mutation(api.cohorts.create, {
    workspaceId: ws2, name: "Other Class", startDate: start, endDate: start + 5 * DAY, capacity: 40,
  });
  return { owner2, ws2, cohort2 };
}

test("an instructor in two schools sees only this school's sessions", async () => {
  const { t, owner, e, workspaceId, start, lecture } = await setup();
  await owner.as.mutation(api.sessions.create, lecture(0, 8, [1]));
  const { owner2, ws2, cohort2 } = await secondSchool(t, start);
  await addMember(t, ws2, e.userId, "student");
  await owner2.as.mutation(api.instructors.upsertProfile, { workspaceId: ws2, userId: e.userId, ...license });
  await owner2.as.mutation(api.sessions.create, {
    workspaceId: ws2, cohortId: cohort2, kind: "lecture", startsAt: start + 2 * DAY, endsAt: start + 2 * DAY + 4 * H,
    moduleNumbers: [2], instructorUserId: e.userId,
  });

  const mine = await e.as.query(api.sessions.listMyUpcoming, { workspaceId });
  expect(mine).toHaveLength(1);
  expect(mine[0].workspaceId).toBe(workspaceId);
  expect(await e.as.query(api.sessions.listMyUpcoming, { workspaceId: ws2 })).toHaveLength(1);
});

test("a student in two schools sees only this school's classes and sessions", async () => {
  const { t, owner, s, workspaceId, cohortId, start, lecture } = await setup();
  await owner.as.mutation(api.sessions.create, lecture(0, 8, [1]));
  const { owner2, ws2, cohort2 } = await secondSchool(t, start);
  await addMember(t, ws2, s.userId, "student");
  await owner2.as.mutation(api.enrollments.addStudent, { cohortId: cohort2, userId: s.userId });
  // Enough enrollments elsewhere to push this school's one past any small fixed window.
  for (let i = 0; i < 20; i++) {
    const { cohortId: extra } = await owner2.as.mutation(api.cohorts.create, {
      workspaceId: ws2, name: `Extra ${i}`, startDate: start, endDate: start + 5 * DAY, capacity: 40,
    });
    await owner2.as.mutation(api.enrollments.addStudent, { cohortId: extra, userId: s.userId });
  }
  await owner.as.mutation(api.enrollments.addStudent, { cohortId, userId: s.userId });

  const classes = await s.as.query(api.cohorts.list, { workspaceId });
  expect(classes.map((c) => c._id)).toEqual([cohortId]);
  const sessions = await s.as.query(api.sessions.listMyUpcoming, { workspaceId });
  expect(sessions).toHaveLength(1);
  expect(sessions[0].cohortId).toBe(cohortId);
});

test("an instructor with upcoming sessions can't be demoted until they're reassigned or cancelled", async () => {
  const { owner, e, workspaceId, lecture } = await setup();
  const { sessionId } = await owner.as.mutation(api.sessions.create, lecture(0, 4, [1]));
  await owner.as.mutation(api.sessions.create, lecture(1, 4, [2]));

  await expect(owner.as.mutation(api.members.updateRole, { workspaceId, userId: e.userId, role: "student" })).rejects.toThrow(
    /Reassign or cancel this instructor.s 2 upcoming sessions first/
  );
  await expect(owner.as.mutation(api.members.updateRole, { workspaceId, userId: e.userId, role: "auditor" })).rejects.toThrow(/upcoming/);

  await owner.as.mutation(api.sessions.cancel, { sessionId });
  await expect(owner.as.mutation(api.members.updateRole, { workspaceId, userId: e.userId, role: "student" })).rejects.toThrow(
    /1 upcoming session first/
  );
});

test("an instructor with upcoming sessions can't be removed from the school", async () => {
  const { owner, e, workspaceId, lecture } = await setup();
  await owner.as.mutation(api.sessions.create, lecture(0, 4, [1]));

  await expect(owner.as.mutation(api.members.removeMember, { workspaceId, userId: e.userId })).rejects.toThrow(
    /1 upcoming session first/
  );
});

test("a session already in progress also blocks demotion", async () => {
  const { t, owner, e, workspaceId, cohortId } = await setup();
  const now = Date.now();
  await t.run((ctx) =>
    ctx.db.insert("sessions", {
      workspaceId, cohortId, kind: "lecture", startsAt: now - H, endsAt: now + H,
      moduleNumbers: [1], instructorUserId: e.userId, status: "scheduled", createdBy: owner.userId, createdAt: now,
    })
  );

  await expect(owner.as.mutation(api.members.updateRole, { workspaceId, userId: e.userId, role: "student" })).rejects.toThrow(
    /1 upcoming session first/
  );
});

test("sessions must fall within the class dates", async () => {
  const { owner, lecture } = await setup();
  await expect(owner.as.mutation(api.sessions.create, lecture(-1, 4, [1]))).rejects.toThrow(/within the class dates/);
  await expect(owner.as.mutation(api.sessions.create, lecture(5, 4, [1]))).rejects.toThrow(/within the class dates/);
  await expect(owner.as.mutation(api.sessions.create, { ...lecture(4, 4, [1]), endsAt: lecture(5, 4, [1]).startsAt + H })).rejects.toThrow(
    /within the class dates/
  );
  await owner.as.mutation(api.sessions.create, lecture(4, 4, [1]));
});

test("auditors can read any class and its roster but can't change anything", async () => {
  const { t, owner, s, workspaceId, cohortId, lecture } = await setup();
  await owner.as.mutation(api.enrollments.addStudent, { cohortId, userId: s.userId });
  const auditor = await makeUser(t, "Auditor");
  await addMember(t, workspaceId, auditor.userId, "auditor");

  expect((await auditor.as.query(api.cohorts.get, { cohortId }))!.cohort._id).toBe(cohortId);
  expect(await auditor.as.query(api.enrollments.listRoster, { cohortId })).toHaveLength(1);
  expect((await auditor.as.query(api.cohorts.list, { workspaceId })).map((c) => c._id)).toEqual([cohortId]);
  await expect(auditor.as.mutation(api.sessions.create, lecture(0, 4, [1]))).rejects.toThrow(/Not authorized/);
  await expect(auditor.as.mutation(api.enrollments.withdraw, { cohortId, userId: s.userId })).rejects.toThrow(/Not authorized/);
});

test("cohorts.get returns null for a class that no longer exists", async () => {
  const { t, owner, cohortId } = await setup();
  await t.run((ctx) => ctx.db.delete(cohortId));
  expect(await owner.as.query(api.cohorts.get, { cohortId })).toBeNull();
});
