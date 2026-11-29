# Sunshine Security School: Plan 2A (Roles, School Setup and Schedule) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The school admin can enter the DS license details, register Emmanuel as a DI instructor, create a class (cohort), schedule its sessions against the state curriculum, and add students. Every role sees the right schedule.

**Architecture:** One Convex workspace is the school. Roles live on `members` (`admin | instructor | student | auditor`) and every function checks them on the server through one helper. New tables: `schoolSettings`, `instructorProfiles`, `cohorts`, `sessions` and `enrollments`. `sessions` replaces the old `events` table. Pure rule logic (curriculum totals, instructor eligibility, schedule coverage, Florida time zones) lives in small, tested modules that the server and the UI share.

**Tech Stack:** Next.js 16, React 19, Convex 1.31, @convex-dev/auth, Vitest and convex-test, date-fns 4 with `@date-fns/tz`.

**Spec:** `docs/superpowers/specs/2026-11-28-sunshine-security-school-design.md`, sections 2 (curriculum table), 3 (roles) and 4 (data model). Plan 2B (enrollment webhook, invites, onboarding with ID upload) builds on this.

**Conventions for every task:**
- Test fixtures are in `convex/testing/fixtures.test-helpers.ts`.
- Run `npx convex codegen` after schema or function changes. It is safe here. Never run `npx convex deploy`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- New files must not use `any`. Lint enforces this.

---

## File map

| Action | Path | Responsibility |
|---|---|---|
| Create | `convex/lib/roles.ts` | Role type, validator and `requireMembership` |
| Create | `convex/lib/curriculum.ts` (+ `curriculum.test.ts`) | P-01878 modules, totals, schedule coverage |
| Create | `convex/lib/eligibility.ts` (+ `eligibility.test.ts`) | Can this instructor teach at this time? |
| Create | `convex/school.ts` (+ test) | School settings (DS license, facility, time zone, policies) |
| Create | `convex/instructors.ts` (+ test) | Instructor profiles (DI license, Division notice) |
| Create | `convex/cohorts.ts` (+ test) | Classes |
| Create | `convex/sessions.ts` (+ test) | Scheduled lecture and exam sessions |
| Create | `convex/enrollments.ts` (+ test) | Manual student roster |
| Create | `src/lib/school-time.ts` (+ test) | Convert Florida wall-clock times to UTC and format them |
| Create | `src/app/workspaces/[workspaceId]/schedule/page.tsx` | Schedule for every role |
| Create | `src/app/workspaces/[workspaceId]/admin/page.tsx` | Admin: settings, instructors, classes |
| Create | `src/app/workspaces/[workspaceId]/admin/cohorts/[cohortId]/page.tsx` | One class: sessions and roster |
| Create | `src/features/admin/components/*.tsx` | Admin panels (one per file) |
| Modify | `convex/schema.ts` | New tables, role union, `by_workspace_role` index, drop `events` |
| Modify | `convex/members.ts`, `convex/workspaces.ts`, `convex/auth.ts`, `convex/migrations.ts` | Roles, privacy, signup fix |
| Modify | `convex/testing/fixtures.test-helpers.ts` | `addMember` takes a role |
| Modify | `src/app/workspaces/[workspaceId]/sidebar.tsx`, `preferences-modal.tsx` | Schedule and Admin buttons, role picker |
| Delete | `convex/events.ts`, `convex/events.test.ts`, `src/app/workspaces/[workspaceId]/events/`, `src/app/workspaces/[workspaceId]/courses/` (empty leftover) | Replaced by sessions |

---

### Task 1: Roles (widen the schema, migrate `member` to `student`, close the signup hole)

`members.role` is `admin | member` today. Convex validates existing rows against the schema, so we widen it first, migrate, and narrow it in Task 2.

`convex/auth.ts` also copies a client-supplied `role` param onto the user record at signup, so anyone can send `role: "admin"`. Roles belong only on `members`, set by the server.

**Files:**
- Create: `convex/lib/roles.ts`, `convex/roles.test.ts`
- Modify: `convex/schema.ts`, `convex/migrations.ts`, `convex/members.ts`, `convex/workspaces.ts`, `convex/auth.ts`, `convex/testing/fixtures.test-helpers.ts`, `src/app/workspaces/[workspaceId]/preferences-modal.tsx`, `convex/workspaces.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `convex/roles.test.ts`:
```ts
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
```

- [ ] **Step 2: Let fixtures add members with a role**

In `convex/testing/fixtures.test-helpers.ts`, replace `addMember` with:
```ts
export async function addMember(
  t: T,
  workspaceId: Id<"workspaces">,
  userId: Id<"users">,
  role: "admin" | "instructor" | "student" | "auditor" = "student"
) {
  return await t.run((ctx) => ctx.db.insert("members", { userId, workspaceId, role }));
}
```

- [ ] **Step 3: Run the tests and watch them fail**

Run: `npx vitest run convex/roles.test.ts`
Expected: FAIL (the `role: "student"` insert fails schema validation, and `memberRoleToStudent` doesn't exist).

- [ ] **Step 4: Create `convex/lib/roles.ts`**

```ts
import { v } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { auth } from "../auth";

export const ROLES = ["admin", "instructor", "student", "auditor"] as const;
export type Role = (typeof ROLES)[number];
export const STAFF: readonly Role[] = ["admin", "instructor"];

export const roleValidator = v.union(
  v.literal("admin"),
  v.literal("instructor"),
  v.literal("student"),
  v.literal("auditor")
);

/** Throws unless the caller is signed in, belongs to the school and (if `allowed`
 *  is given) has one of those roles. Works with query and mutation contexts. */
export async function requireMembership(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  allowed?: readonly Role[]
): Promise<{ userId: Id<"users">; member: Doc<"members"> }> {
  const userId = await auth.getUserId(ctx);
  if (!userId) throw new Error("Not authenticated");

  const member = await ctx.db
    .query("members")
    .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
    .unique();
  if (!member) throw new Error("Not authorized");
  if (allowed && !allowed.includes(member.role as Role)) throw new Error("Not authorized");

  return { userId, member };
}

export function isStaff(member: Doc<"members">): boolean {
  return STAFF.includes(member.role as Role);
}
```

- [ ] **Step 5: Widen the schema**

In `convex/schema.ts`, change the `members` table's `role` field and indexes to:
```ts
    // "member" is legacy and removed by Task 2 after migrations.memberRoleToStudent runs.
    role: v.union(
      v.literal("admin"),
      v.literal("instructor"),
      v.literal("student"),
      v.literal("auditor"),
      v.literal("member")
    ),
```
and add `.index("by_workspace_role", ["workspaceId", "role"])` to the `members` index chain.

- [ ] **Step 6: Add the migration**

Append to `convex/migrations.ts`:
```ts
/** One-off (Plan 2A): legacy "member" role becomes "student". Small table; one pass.
 *  Run once per deployment: npx convex run migrations:memberRoleToStudent */
export const memberRoleToStudent = internalMutation({
  args: {},
  handler: async (ctx) => {
    let changed = 0;
    for await (const m of ctx.db.query("members")) {
      if (m.role === "member") {
        await ctx.db.patch(m._id, { role: "student" });
        changed++;
      }
    }
    return { changed };
  },
});
```

- [ ] **Step 7: Use the new roles in members and workspaces**

In `convex/workspaces.ts`, in `join`, change the inserted role from `"member"` to `"student"`. In `convex/workspaces.test.ts`, change `expect(member?.role).toBe("member");` to `expect(member?.role).toBe("student");`.

In `convex/members.ts`:
1. Add `import { roleValidator, isStaff } from "./lib/roles";`.
2. In `updateRole`, change the `role` arg to `role: roleValidator,`, and right after `const { userId: callerId } = await requireAdmin(ctx, args.workspaceId);` add (renaming the destructure accordingly):
```ts
    if (callerId === args.userId) {
      throw new Error("You cannot change your own role");
    }
```
3. Replace the body of `listByWorkspace` after the `myMember` check with:
```ts
    const showEmail = isStaff(myMember);
    const data = await ctx.db
      .query("members")
      .withIndex("by_Workspace_Id", (q) => q.eq("workspaceId", args.workspaceId))
      .take(1000);

    const members = [];
    for (const member of data) {
      const user = await populateUser(ctx, member);
      if (!user) continue;
      members.push({
        member,
        user: showEmail
          ? user
          : { _id: user._id, _creationTime: user._creationTime, name: user.name, image: user.image, email: undefined },
      });
    }
    return members;
```

- [ ] **Step 8: Stop accepting a role at signup**

In `convex/auth.ts`, change the profile function to:
```ts
  profile(params) {
    return {
      email: params.email as string,
      name: params.name as string,
    };
  },
```

- [ ] **Step 9: Role picker in the preferences modal**

In `src/app/workspaces/[workspaceId]/preferences-modal.tsx`, replace the `<Button size="sm" variant="secondary" ...>{member.role === "admin" ? "Make member" : "Make admin"}</Button>` element (currently lines 291-310) with:
```tsx
                            <select
                              aria-label="Role"
                              className="h-8 rounded-md border bg-background px-2 text-sm"
                              value={member.role === "member" ? "student" : member.role}
                              onChange={async (e) => {
                                if (!workspaceId) return;
                                try {
                                  await updateRole({
                                    workspaceId,
                                    userId: member.userId,
                                    role: e.target.value as "admin" | "instructor" | "student" | "auditor",
                                  });
                                  toast.success("Role updated");
                                } catch (err) {
                                  toast.error((err as Error).message);
                                }
                              }}
                            >
                              <option value="student">Student</option>
                              <option value="instructor">Instructor</option>
                              <option value="admin">Admin</option>
                              <option value="auditor">Auditor</option>
                            </select>
```

- [ ] **Step 10: Run the tests**

Run: `npx convex codegen && npm test && npm run typecheck && npm run lint`
Expected: all pass (`roles.test.ts`: 5 passed).

- [ ] **Step 11: Push and migrate dev**

Run: `npx convex dev --once && npx convex run migrations:memberRoleToStudent`
Expected: `{ "changed": <n> }`.

- [ ] **Step 12: Commit**

```bash
git add -A convex src
git commit -m "feat: school roles (admin/instructor/student/auditor); hide emails from students; ignore client-supplied role at signup" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Narrow the role union (drop legacy `member`)

**Files:** Modify `convex/schema.ts`, `convex/migrations.ts`, `convex/roles.test.ts`, `src/app/workspaces/[workspaceId]/preferences-modal.tsx`

- [ ] **Step 1: Narrow the schema**

In `convex/schema.ts`, change the `members.role` field to `role: v.union(v.literal("admin"), v.literal("instructor"), v.literal("student"), v.literal("auditor")),` and delete the "legacy" comment.

- [ ] **Step 2: Remove the migration and its test**

Delete the `memberRoleToStudent` export from `convex/migrations.ts` (it has done its job and no longer typechecks), and delete the `"migration turns legacy 'member' rows into students"` test from `convex/roles.test.ts`.

- [ ] **Step 3: Simplify the role picker**

In `preferences-modal.tsx`, change `value={member.role === "member" ? "student" : member.role}` to `value={member.role}`.

- [ ] **Step 4: Verify and push**

Run: `npx convex codegen && npm test && npm run typecheck && npm run lint && npx convex dev --once`
Expected: all pass, and the push succeeds. If the push fails because a `member` row still exists, re-run the Task 1 migration from that commit (`git stash; git checkout HEAD~1 -- convex/migrations.ts convex/schema.ts; npx convex dev --once; npx convex run migrations:memberRoleToStudent; git checkout HEAD -- convex; git stash pop`) and push again.

- [ ] **Step 5: Commit**

```bash
git add -A convex src
git commit -m "chore: drop legacy 'member' role after migration" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Curriculum and eligibility rules (pure, shared)

**Files:**
- Create: `convex/lib/curriculum.ts`, `convex/lib/curriculum.test.ts`, `convex/lib/eligibility.ts`, `convex/lib/eligibility.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `convex/lib/curriculum.test.ts`:
```ts
import { expect, test } from "vitest";
import { CURRICULUM, REQUIRED_LECTURE_HOURS, EXAM_QUESTION_TOTAL, isModuleNumber, scheduleCoverage } from "./curriculum";

const H = 3_600_000;

test("P-01878 has 18 modules totaling 40 hours and 170 exam questions", () => {
  expect(CURRICULUM).toHaveLength(18);
  expect(CURRICULUM.reduce((s, m) => s + m.hours, 0)).toBe(REQUIRED_LECTURE_HOURS);
  expect(CURRICULUM.reduce((s, m) => s + m.examQuestions, 0)).toBe(EXAM_QUESTION_TOTAL);
  expect(CURRICULUM.map((m) => m.number)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
});

test("module numbers are 1..18 integers", () => {
  expect(isModuleNumber(1)).toBe(true);
  expect(isModuleNumber(18)).toBe(true);
  expect(isModuleNumber(0)).toBe(false);
  expect(isModuleNumber(19)).toBe(false);
  expect(isModuleNumber(2.5)).toBe(false);
});

test("coverage sums lecture and exam hours, skips cancelled, lists unscheduled modules", () => {
  const cov = scheduleCoverage([
    { kind: "lecture", startsAt: 0, endsAt: 8 * H, moduleNumbers: [1, 2], status: "scheduled" },
    { kind: "lecture", startsAt: 24 * H, endsAt: 32 * H, moduleNumbers: [3], status: "cancelled" },
    { kind: "exam", startsAt: 48 * H, endsAt: 50 * H, moduleNumbers: [], status: "scheduled" },
  ]);
  expect(cov.lectureHours).toBe(8);
  expect(cov.examHours).toBe(2);
  expect(cov.lectureHoursShort).toBe(32);
  expect(cov.unscheduledModules).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
});
```

Create `convex/lib/eligibility.test.ts`:
```ts
import { expect, test } from "vitest";
import { instructorEligibility } from "./eligibility";

const now = Date.UTC(2027, 0, 15);
const ok = { diLicenseNumber: "DI1234567", diLicenseExpiresAt: Date.UTC(2028, 0, 1), divisionNotifiedAt: Date.UTC(2026, 11, 1) };

test("valid, unexpired, Division-notified instructor is eligible", () => {
  expect(instructorEligibility(ok, now)).toEqual({ ok: true, reasons: [] });
});

test("missing profile, expired license and no Division notice are each reported", () => {
  expect(instructorEligibility(null, now).ok).toBe(false);
  expect(instructorEligibility({ ...ok, diLicenseExpiresAt: now - 1 }, now).reasons).toContain("DI license expired before this session");
  expect(instructorEligibility({ ...ok, divisionNotifiedAt: undefined }, now).reasons[0]).toMatch(/5N-1\.138/);
  expect(instructorEligibility({ ...ok, diLicenseNumber: "  " }, now).reasons).toContain("Missing DI license number");
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run convex/lib`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `convex/lib/curriculum.ts`**

```ts
/** Florida Security Officer Training Curriculum Guide, FDACS-P-01878 Rev. 11/18 (Rule 5N-1.140(1)(a)). */
export type CurriculumModule = { number: number; title: string; hours: number; examQuestions: number };

export const CURRICULUM: readonly CurriculumModule[] = [
  { number: 1, title: "Legal Aspects of Private Security", hours: 6, examQuestions: 26 },
  { number: 2, title: "Role of Private Security Officers", hours: 2, examQuestions: 9 },
  { number: 3, title: "Security Officer Conduct", hours: 3, examQuestions: 13 },
  { number: 4, title: "Principles of Communications", hours: 2, examQuestions: 9 },
  { number: 5, title: "Observation and Incident Reporting", hours: 4, examQuestions: 17 },
  { number: 6, title: "Principles of Access Control", hours: 1, examQuestions: 4 },
  { number: 7, title: "Patrols", hours: 1, examQuestions: 4 },
  { number: 8, title: "Principles of Safeguarding Information", hours: 1, examQuestions: 4 },
  { number: 9, title: "Physical Security", hours: 1, examQuestions: 4 },
  { number: 10, title: "Interviewing Techniques", hours: 1, examQuestions: 4 },
  { number: 11, title: "Emergency Preparedness", hours: 1.5, examQuestions: 6 },
  { number: 12, title: "Safety Awareness", hours: 2.5, examQuestions: 11 },
  { number: 13, title: "Medical Emergencies", hours: 4.5, examQuestions: 19 },
  { number: 14, title: "Terrorism", hours: 2.5, examQuestions: 11 },
  { number: 15, title: "Event Security and Special Assignments", hours: 1, examQuestions: 4 },
  { number: 16, title: "Communications Systems", hours: 1, examQuestions: 4 },
  { number: 17, title: "Special Issues", hours: 4, examQuestions: 17 },
  { number: 18, title: "Introduction to Weapons", hours: 1, examQuestions: 4 },
];

export const REQUIRED_LECTURE_HOURS = 40;
export const EXAM_QUESTION_TOTAL = 170;
export const MIN_EXAM_HOURS = 2;

export function isModuleNumber(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= CURRICULUM.length;
}

type SessionLike = {
  kind: "lecture" | "exam";
  startsAt: number;
  endsAt: number;
  moduleNumbers: number[];
  status: "scheduled" | "cancelled";
};

const HOUR_MS = 3_600_000;

/** Planned coverage for a class schedule. Credited hours are tracked live in Plan 3. */
export function scheduleCoverage(sessions: readonly SessionLike[]) {
  let lectureHours = 0;
  let examHours = 0;
  const covered = new Set<number>();
  for (const s of sessions) {
    if (s.status === "cancelled") continue;
    const hours = (s.endsAt - s.startsAt) / HOUR_MS;
    if (s.kind === "lecture") {
      lectureHours += hours;
      s.moduleNumbers.forEach((n) => covered.add(n));
    } else {
      examHours += hours;
    }
  }
  return {
    lectureHours,
    examHours,
    lectureHoursShort: Math.max(0, REQUIRED_LECTURE_HOURS - lectureHours),
    unscheduledModules: CURRICULUM.map((m) => m.number).filter((n) => !covered.has(n)),
  };
}
```

- [ ] **Step 4: Implement `convex/lib/eligibility.ts`**

```ts
export type InstructorLicense = {
  diLicenseNumber: string;
  diLicenseExpiresAt: number;
  divisionNotifiedAt?: number;
};

/** Whether an instructor may teach a session at `atMs`: a DI license on file, not
 *  expired by then, and the Division told the school employs them (Rule 5N-1.138(3)). */
export function instructorEligibility(profile: InstructorLicense | null, atMs: number): { ok: boolean; reasons: string[] } {
  if (!profile) return { ok: false, reasons: ["No instructor profile on file"] };
  const reasons: string[] = [];
  if (!profile.diLicenseNumber.trim()) reasons.push("Missing DI license number");
  if (profile.diLicenseExpiresAt <= atMs) reasons.push("DI license expired before this session");
  if (!profile.divisionNotifiedAt) {
    reasons.push("Division not yet notified that the school employs this instructor (Rule 5N-1.138(3))");
  }
  return { ok: reasons.length === 0, reasons };
}
```

In `eligibility.test.ts`, the Division-notice assertion reads `reasons[0]`, which only works if the notice is the sole reason in that case. It is, because the license number and expiry are valid. Keep it.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run convex/lib`
Expected: `5 passed`.

- [ ] **Step 6: Commit**

```bash
git add convex/lib/curriculum.ts convex/lib/curriculum.test.ts convex/lib/eligibility.ts convex/lib/eligibility.test.ts
git commit -m "feat: P-01878 curriculum, schedule coverage and instructor eligibility rules" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Florida time helpers

Sessions are stored in UTC and entered and shown in the school's time zone. Most of Florida is Eastern; the western Panhandle is Central.

**Files:** Create `src/lib/school-time.ts`, `src/lib/school-time.test.ts`; Modify `package.json`

- [ ] **Step 1: Add the dependency explicitly**

Run: `npm install @date-fns/tz@1`
(It's already in `node_modules` through react-day-picker; this makes it a direct dependency.)

- [ ] **Step 2: Write the failing test**

Create `src/lib/school-time.test.ts`:
```ts
import { expect, test } from "vitest";
import { wallTimeToUtcMs, formatInZone, dateInputValue } from "./school-time";

test("Eastern standard and daylight time convert correctly", () => {
  expect(wallTimeToUtcMs("2027-01-15", "09:00", "America/New_York")).toBe(Date.UTC(2027, 0, 15, 14, 0));
  expect(wallTimeToUtcMs("2027-07-15", "09:00", "America/New_York")).toBe(Date.UTC(2027, 6, 15, 13, 0));
});

test("Central time (western Panhandle) converts correctly", () => {
  expect(wallTimeToUtcMs("2027-01-15", "09:00", "America/Chicago")).toBe(Date.UTC(2027, 0, 15, 15, 0));
});

test("formats back into the school's zone", () => {
  const ms = Date.UTC(2027, 0, 15, 14, 0);
  expect(formatInZone(ms, "America/New_York", "HH:mm")).toBe("09:00");
  expect(dateInputValue(ms, "America/New_York")).toBe("2027-01-15");
});

test("rejects malformed input", () => {
  expect(() => wallTimeToUtcMs("2027-1-15", "09:00", "America/New_York")).toThrow();
  expect(() => wallTimeToUtcMs("2027-01-15", "9am", "America/New_York")).toThrow();
});
```

- [ ] **Step 3: Run it and watch it fail**

Run: `npx vitest run src/lib/school-time.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 4: Implement `src/lib/school-time.ts`**

```ts
import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

export const FLORIDA_TIMEZONES = [
  { value: "America/New_York", label: "Eastern (most of Florida)" },
  { value: "America/Chicago", label: "Central (western Panhandle)" },
] as const;

export type FloridaTimezone = (typeof FLORIDA_TIMEZONES)[number]["value"];

/** "2027-01-15" + "09:00" in `tz` -> UTC epoch ms. Inputs match <input type="date"> and <input type="time">. */
export function wallTimeToUtcMs(date: string, time: string, tz: string): number {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!d || !t) throw new Error("Invalid date or time");
  return new TZDate(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]), tz).getTime();
}

export function formatInZone(ms: number, tz: string, pattern = "EEE, MMM d · h:mm a"): string {
  return format(new TZDate(ms, tz), pattern);
}

/** Value for an <input type="date"> showing `ms` in `tz`. */
export function dateInputValue(ms: number, tz: string): string {
  return format(new TZDate(ms, tz), "yyyy-MM-dd");
}
```

- [ ] **Step 5: Run the test**

Run: `npx vitest run src/lib/school-time.test.ts`
Expected: `4 passed`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/school-time.ts src/lib/school-time.test.ts package.json package-lock.json
git commit -m "feat: Florida time zone helpers for scheduling" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: School settings and instructor profiles (backend)

**Files:**
- Modify: `convex/schema.ts`
- Create: `convex/school.ts`, `convex/school.test.ts`, `convex/instructors.ts`, `convex/instructors.test.ts`

- [ ] **Step 1: Add the tables**

In `convex/schema.ts`, add:
```ts
  schoolSettings: defineTable({
    workspaceId: v.id("workspaces"),
    dsLicenseNumber: v.optional(v.string()),
    dsLicenseExpiresAt: v.optional(v.number()),
    facilityAddress: v.optional(
      v.object({
        line1: v.string(),
        line2: v.optional(v.string()),
        city: v.string(),
        state: v.literal("FL"),
        zip: v.string(),
      })
    ),
    timezone: v.union(v.literal("America/New_York"), v.literal("America/Chicago")),
    locationMode: v.union(v.literal("any_florida"), v.literal("licensed_address")),
    retakeMaxAttempts: v.number(),
    retakeWaitHours: v.number(),
    updatedAt: v.number(),
    updatedBy: v.id("users"),
  }).index("by_workspace", ["workspaceId"]),

  instructorProfiles: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    diLicenseNumber: v.string(),
    diLicenseExpiresAt: v.number(),
    divisionNotifiedAt: v.optional(v.number()),
    licenseCopyId: v.optional(v.id("_storage")),
    qualifications: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_workspace_user", ["workspaceId", "userId"]),
```

- [ ] **Step 2: Write the failing tests**

Create `convex/school.test.ts`:
```ts
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";

const settings = {
  dsLicenseNumber: " DS2700001 ",
  dsLicenseExpiresAt: Date.UTC(2028, 10, 1),
  facilityAddress: { line1: "100 Main St", city: "Orlando", state: "FL" as const, zip: "32801" },
  timezone: "America/New_York" as const,
  locationMode: "any_florida" as const,
  retakeMaxAttempts: 2,
  retakeWaitHours: 24,
};

test("defaults before anything is saved", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);

  const s = await owner.as.query(api.school.getSettings, { workspaceId });
  expect(s.timezone).toBe("America/New_York");
  expect(s.locationMode).toBe("any_florida");
  expect(s.retakeMaxAttempts).toBe(2);
  expect(s.dsLicenseNumber).toBeUndefined();
});

test("admin saves settings; values are trimmed; everyone can read the time zone", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const s = await makeUser(t, "Student");
  await addMember(t, workspaceId, s.userId, "student");

  await owner.as.mutation(api.school.updateSettings, { workspaceId, ...settings });

  expect((await owner.as.query(api.school.getSettings, { workspaceId })).dsLicenseNumber).toBe("DS2700001");
  expect(await s.as.query(api.school.getTimezone, { workspaceId })).toBe("America/New_York");
  await expect(s.as.query(api.school.getSettings, { workspaceId })).rejects.toThrow(/Not authorized/);
  await expect(s.as.mutation(api.school.updateSettings, { workspaceId, ...settings })).rejects.toThrow(/Not authorized/);
});

test("rejects nonsense retake policy and bad ZIP", async () => {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);

  await expect(owner.as.mutation(api.school.updateSettings, { workspaceId, ...settings, retakeMaxAttempts: 0 })).rejects.toThrow(/attempts/);
  await expect(
    owner.as.mutation(api.school.updateSettings, { workspaceId, ...settings, facilityAddress: { ...settings.facilityAddress, zip: "ABCDE" } })
  ).rejects.toThrow(/ZIP/);
});
```

Create `convex/instructors.test.ts`:
```ts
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
```

- [ ] **Step 3: Run the tests and watch them fail**

Run: `npx convex codegen; npx vitest run convex/school.test.ts convex/instructors.test.ts`
Expected: FAIL (`api.school` and `api.instructors` don't exist).

- [ ] **Step 4: Implement `convex/school.ts`**

```ts
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireMembership } from "./lib/roles";

const timezoneValidator = v.union(v.literal("America/New_York"), v.literal("America/Chicago"));

export const DEFAULT_SETTINGS = {
  timezone: "America/New_York" as const,
  locationMode: "any_florida" as const,
  retakeMaxAttempts: 2,
  retakeWaitHours: 24,
};

async function loadSettings(ctx: QueryCtx, workspaceId: Id<"workspaces">) {
  return await ctx.db
    .query("schoolSettings")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .unique();
}

export const getTimezone = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireMembership(ctx, workspaceId);
    return (await loadSettings(ctx, workspaceId))?.timezone ?? DEFAULT_SETTINGS.timezone;
  },
});

export const getSettings = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireMembership(ctx, workspaceId, ["admin"]);
    const row = await loadSettings(ctx, workspaceId);
    return {
      dsLicenseNumber: row?.dsLicenseNumber,
      dsLicenseExpiresAt: row?.dsLicenseExpiresAt,
      facilityAddress: row?.facilityAddress,
      timezone: row?.timezone ?? DEFAULT_SETTINGS.timezone,
      locationMode: row?.locationMode ?? DEFAULT_SETTINGS.locationMode,
      retakeMaxAttempts: row?.retakeMaxAttempts ?? DEFAULT_SETTINGS.retakeMaxAttempts,
      retakeWaitHours: row?.retakeWaitHours ?? DEFAULT_SETTINGS.retakeWaitHours,
      updatedAt: row?.updatedAt,
    };
  },
});

export const updateSettings = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    dsLicenseNumber: v.optional(v.string()),
    dsLicenseExpiresAt: v.optional(v.number()),
    facilityAddress: v.optional(
      v.object({ line1: v.string(), line2: v.optional(v.string()), city: v.string(), state: v.literal("FL"), zip: v.string() })
    ),
    timezone: timezoneValidator,
    locationMode: v.union(v.literal("any_florida"), v.literal("licensed_address")),
    retakeMaxAttempts: v.number(),
    retakeWaitHours: v.number(),
  },
  handler: async (ctx, { workspaceId, ...input }) => {
    const { userId } = await requireMembership(ctx, workspaceId, ["admin"]);

    if (!Number.isInteger(input.retakeMaxAttempts) || input.retakeMaxAttempts < 1 || input.retakeMaxAttempts > 5) {
      throw new Error("Exam attempts must be a whole number from 1 to 5");
    }
    if (input.retakeWaitHours < 0 || input.retakeWaitHours > 24 * 30) {
      throw new Error("Retake wait must be between 0 and 720 hours");
    }
    const address = input.facilityAddress
      ? {
          line1: input.facilityAddress.line1.trim(),
          line2: input.facilityAddress.line2?.trim() || undefined,
          city: input.facilityAddress.city.trim(),
          state: "FL" as const,
          zip: input.facilityAddress.zip.trim(),
        }
      : undefined;
    if (address && !/^\d{5}(-\d{4})?$/.test(address.zip)) throw new Error("ZIP must be 5 digits (or ZIP+4)");
    if (address && (!address.line1 || !address.city)) throw new Error("Street and city are required");
    if (input.locationMode === "licensed_address" && !address) {
      throw new Error("Enter the licensed facility address to require teaching from it");
    }

    const doc = {
      workspaceId,
      dsLicenseNumber: input.dsLicenseNumber?.trim() || undefined,
      dsLicenseExpiresAt: input.dsLicenseExpiresAt,
      facilityAddress: address,
      timezone: input.timezone,
      locationMode: input.locationMode,
      retakeMaxAttempts: input.retakeMaxAttempts,
      retakeWaitHours: input.retakeWaitHours,
      updatedAt: Date.now(),
      updatedBy: userId,
    };
    const existing = await loadSettings(ctx, workspaceId);
    if (existing) await ctx.db.replace(existing._id, doc);
    else await ctx.db.insert("schoolSettings", doc);
    return { success: true };
  },
});
```

- [ ] **Step 5: Implement `convex/instructors.ts`**

```ts
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireMembership } from "./lib/roles";
import { instructorEligibility } from "./lib/eligibility";

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireMembership(ctx, workspaceId, ["admin"]);
    const profiles = await ctx.db
      .query("instructorProfiles")
      .withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId))
      .take(200);
    const now = Date.now();
    return await Promise.all(
      profiles.map(async (profile) => {
        const user = await ctx.db.get(profile.userId);
        return {
          userId: profile.userId,
          name: user?.name ?? null,
          email: user?.email ?? null,
          profile,
          licenseCopyUrl: profile.licenseCopyId ? await ctx.storage.getUrl(profile.licenseCopyId) : null,
          eligibleNow: instructorEligibility(profile, now),
        };
      })
    );
  },
});

export const upsertProfile = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    diLicenseNumber: v.string(),
    diLicenseExpiresAt: v.number(),
    divisionNotifiedAt: v.optional(v.number()),
    licenseCopyId: v.optional(v.id("_storage")),
    qualifications: v.optional(v.string()),
  },
  handler: async (ctx, { workspaceId, userId, ...input }) => {
    await requireMembership(ctx, workspaceId, ["admin"]);

    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
      .unique();
    if (!member) throw new Error("That person is not a member of this school");

    const diLicenseNumber = input.diLicenseNumber.trim();
    if (!diLicenseNumber) throw new Error("DI license number is required");

    const existing = await ctx.db
      .query("instructorProfiles")
      .withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId))
      .unique();
    const doc = {
      workspaceId,
      userId,
      diLicenseNumber,
      diLicenseExpiresAt: input.diLicenseExpiresAt,
      divisionNotifiedAt: input.divisionNotifiedAt,
      licenseCopyId: input.licenseCopyId ?? existing?.licenseCopyId,
      qualifications: input.qualifications?.trim() || undefined,
      updatedAt: Date.now(),
    };
    if (existing) await ctx.db.replace(existing._id, doc);
    else await ctx.db.insert("instructorProfiles", doc);

    if (member.role !== "admin" && member.role !== "instructor") {
      await ctx.db.patch(member._id, { role: "instructor" });
    }
    return { success: true };
  },
});

export const generateLicenseUploadUrl = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    await requireMembership(ctx, workspaceId, ["admin"]);
    return await ctx.storage.generateUploadUrl();
  },
});
```

- [ ] **Step 6: Run the tests**

Run: `npx convex codegen && npx vitest run convex/school.test.ts convex/instructors.test.ts && npm run typecheck`
Expected: `6 passed`, and typecheck is clean.

- [ ] **Step 7: Commit**

```bash
git add -A convex
git commit -m "feat: school settings (DS license, facility, time zone, retake policy) and DI instructor profiles" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Cohorts, sessions and enrollments (backend), replacing events

**Files:**
- Modify: `convex/schema.ts`
- Create: `convex/cohorts.ts`, `convex/sessions.ts`, `convex/enrollments.ts`, `convex/scheduling.test.ts`
- Delete: `convex/events.ts`, `convex/events.test.ts`

- [ ] **Step 1: Add the tables; remove `events`**

In `convex/schema.ts`, delete the whole `events: defineTable({...}).index("by_workspace_start", ...)` block and add:
```ts
  cohorts: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    startDate: v.number(),
    endDate: v.number(),
    capacity: v.number(),
    status: v.union(v.literal("scheduled"), v.literal("in_progress"), v.literal("completed"), v.literal("cancelled")),
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_workspace_start", ["workspaceId", "startDate"]),

  sessions: defineTable({
    workspaceId: v.id("workspaces"),
    cohortId: v.id("cohorts"),
    kind: v.union(v.literal("lecture"), v.literal("exam")),
    startsAt: v.number(),
    endsAt: v.number(),
    moduleNumbers: v.array(v.number()),
    instructorUserId: v.id("users"),
    status: v.union(v.literal("scheduled"), v.literal("cancelled")),
    createdBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_cohort_start", ["cohortId", "startsAt"])
    .index("by_workspace_start", ["workspaceId", "startsAt"])
    .index("by_instructor_start", ["instructorUserId", "startsAt"]),

  enrollments: defineTable({
    workspaceId: v.id("workspaces"),
    cohortId: v.id("cohorts"),
    userId: v.id("users"),
    source: v.union(v.literal("manual"), v.literal("webhook")),
    externalOrderId: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("withdrawn")),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
  })
    .index("by_cohort", ["cohortId"])
    .index("by_user", ["userId"])
    .index("by_cohort_user", ["cohortId", "userId"]),
```
Then run `git rm convex/events.ts convex/events.test.ts`.

- [ ] **Step 2: Write the failing tests**

Create `convex/scheduling.test.ts`:
```ts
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

  const detail = await owner.as.query(api.cohorts.get, { cohortId });
  expect(detail.sessions).toHaveLength(1);
  expect(detail.sessions[0].instructorName).toBe("Emmanuel");
  expect(detail.coverage.lectureHours).toBe(8);
  expect(detail.coverage.unscheduledModules).not.toContain(1);
});

test("rejects bad sessions: end before start, unknown module, overlap, ineligible instructor", async () => {
  const { t, owner, workspaceId, cohortId, start, lecture } = await setup();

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

  expect((await owner.as.query(api.cohorts.get, { cohortId })).coverage.lectureHours).toBe(0);
  expect(await s.as.query(api.sessions.listMyUpcoming, { workspaceId })).toHaveLength(0);
});
```

- [ ] **Step 3: Run the tests and watch them fail**

Run: `npx convex codegen; npx vitest run convex/scheduling.test.ts`
Expected: FAIL (`api.cohorts` and the other new modules don't exist).

- [ ] **Step 4: Implement `convex/cohorts.ts`**

```ts
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMembership, isStaff } from "./lib/roles";
import { scheduleCoverage } from "./lib/curriculum";

const DAY_MS = 86_400_000;

/** Staff may see any class; students only classes they're actively enrolled in. */
export async function requireCohortAccess(ctx: QueryCtx, cohortId: Id<"cohorts">) {
  const cohort = await ctx.db.get(cohortId);
  if (!cohort) throw new Error("Class not found");
  const { userId, member } = await requireMembership(ctx, cohort.workspaceId);
  if (!isStaff(member)) {
    const enrollment = await ctx.db
      .query("enrollments")
      .withIndex("by_cohort_user", (q) => q.eq("cohortId", cohortId).eq("userId", userId))
      .unique();
    if (!enrollment || enrollment.status !== "active") throw new Error("Not authorized");
  }
  return { cohort, userId, member };
}

export async function countActiveEnrollments(ctx: QueryCtx, cohortId: Id<"cohorts">) {
  let n = 0;
  for await (const e of ctx.db.query("enrollments").withIndex("by_cohort", (q) => q.eq("cohortId", cohortId))) {
    if (e.status === "active") n++;
  }
  return n;
}

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    const { userId, member } = await requireMembership(ctx, workspaceId);
    let cohorts: Doc<"cohorts">[];
    if (isStaff(member)) {
      cohorts = await ctx.db
        .query("cohorts")
        .withIndex("by_workspace_start", (q) => q.eq("workspaceId", workspaceId))
        .order("desc")
        .take(100);
    } else {
      const mine = await ctx.db.query("enrollments").withIndex("by_user", (q) => q.eq("userId", userId)).take(20);
      const docs = await Promise.all(mine.filter((e) => e.status === "active").map((e) => ctx.db.get(e.cohortId)));
      cohorts = docs.filter((c): c is Doc<"cohorts"> => c !== null && c.workspaceId === workspaceId);
    }
    return await Promise.all(cohorts.map(async (c) => ({ ...c, enrolled: await countActiveEnrollments(ctx, c._id) })));
  },
});

export const get = query({
  args: { cohortId: v.id("cohorts") },
  handler: async (ctx, { cohortId }) => {
    const { cohort } = await requireCohortAccess(ctx, cohortId);
    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_cohort_start", (q) => q.eq("cohortId", cohortId))
      .take(100);
    const withNames = await Promise.all(
      sessions.map(async (s) => ({ ...s, instructorName: (await ctx.db.get(s.instructorUserId))?.name ?? null }))
    );
    return {
      cohort,
      enrolled: await countActiveEnrollments(ctx, cohortId),
      sessions: withNames,
      coverage: scheduleCoverage(sessions),
    };
  },
});

export const create = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    startDate: v.number(),
    endDate: v.number(),
    capacity: v.number(),
  },
  handler: async (ctx, { workspaceId, ...input }) => {
    const { userId } = await requireMembership(ctx, workspaceId, ["admin"]);
    const name = input.name.trim();
    if (!name) throw new Error("Class name is required");
    if (input.endDate < input.startDate) throw new Error("End date must be on or after the start date");
    if (input.endDate - input.startDate > 60 * DAY_MS) throw new Error("A class can run at most 60 days");
    if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 100) {
      throw new Error("Capacity must be a whole number from 1 to 100");
    }
    const cohortId = await ctx.db.insert("cohorts", {
      workspaceId,
      name,
      startDate: input.startDate,
      endDate: input.endDate,
      capacity: input.capacity,
      status: "scheduled",
      createdBy: userId,
      createdAt: Date.now(),
    });
    return { cohortId };
  },
});

export const setStatus = mutation({
  args: {
    cohortId: v.id("cohorts"),
    status: v.union(v.literal("scheduled"), v.literal("in_progress"), v.literal("completed"), v.literal("cancelled")),
  },
  handler: async (ctx, { cohortId, status }) => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new Error("Class not found");
    await requireMembership(ctx, cohort.workspaceId, ["admin"]);
    await ctx.db.patch(cohortId, { status });
    return { success: true };
  },
});
```

- [ ] **Step 5: Implement `convex/sessions.ts`**

```ts
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMembership } from "./lib/roles";
import { isModuleNumber, MIN_EXAM_HOURS } from "./lib/curriculum";
import { instructorEligibility } from "./lib/eligibility";

const HOUR_MS = 3_600_000;
const MAX_SESSION_HOURS = 12;
const UPCOMING_LIMIT = 100;

function overlaps(a: { startsAt: number; endsAt: number }, b: { startsAt: number; endsAt: number }) {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/** Live sessions whose start is within MAX_SESSION_HOURS before `endsAt`; enough to find any overlap. */
async function nearbyForCohort(ctx: QueryCtx, cohortId: Id<"cohorts">, startsAt: number, endsAt: number) {
  return await ctx.db
    .query("sessions")
    .withIndex("by_cohort_start", (q) =>
      q.eq("cohortId", cohortId).gt("startsAt", startsAt - MAX_SESSION_HOURS * HOUR_MS).lt("startsAt", endsAt)
    )
    .take(50);
}

async function nearbyForInstructor(ctx: QueryCtx, instructorUserId: Id<"users">, startsAt: number, endsAt: number) {
  return await ctx.db
    .query("sessions")
    .withIndex("by_instructor_start", (q) =>
      q.eq("instructorUserId", instructorUserId).gt("startsAt", startsAt - MAX_SESSION_HOURS * HOUR_MS).lt("startsAt", endsAt)
    )
    .take(50);
}

export const create = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    cohortId: v.id("cohorts"),
    kind: v.union(v.literal("lecture"), v.literal("exam")),
    startsAt: v.number(),
    endsAt: v.number(),
    moduleNumbers: v.array(v.number()),
    instructorUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireMembership(ctx, args.workspaceId, ["admin"]);
    const cohort = await ctx.db.get(args.cohortId);
    if (!cohort || cohort.workspaceId !== args.workspaceId) throw new Error("Class not found");
    if (cohort.status === "cancelled" || cohort.status === "completed") throw new Error("This class is closed");

    if (args.endsAt <= args.startsAt) throw new Error("A session must end after it starts");
    const hours = (args.endsAt - args.startsAt) / HOUR_MS;
    if (hours > MAX_SESSION_HOURS) throw new Error(`A session can be at most ${MAX_SESSION_HOURS} hours`);

    const moduleNumbers = [...new Set(args.moduleNumbers)].sort((a, b) => a - b);
    if (args.kind === "lecture") {
      if (moduleNumbers.length === 0) throw new Error("Pick at least one curriculum module for a lecture");
      if (!moduleNumbers.every(isModuleNumber)) throw new Error("Unknown curriculum module");
    } else {
      if (moduleNumbers.length > 0) throw new Error("Exam sessions don't cover curriculum modules");
      if (hours < MIN_EXAM_HOURS) throw new Error(`The exam session must be at least ${MIN_EXAM_HOURS} hours (Rule 5N-1.140(1)(b))`);
    }

    const instructorMember = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.instructorUserId))
      .unique();
    if (!instructorMember) throw new Error("Instructor is not a member of this school");
    const profile = await ctx.db
      .query("instructorProfiles")
      .withIndex("by_workspace_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.instructorUserId))
      .unique();
    const eligibility = instructorEligibility(profile, args.endsAt);
    if (!eligibility.ok) throw new Error(`Instructor can't teach this session: ${eligibility.reasons.join("; ")}`);

    const candidate = { startsAt: args.startsAt, endsAt: args.endsAt };
    const clash = (list: Doc<"sessions">[]) => list.some((s) => s.status !== "cancelled" && overlaps(s, candidate));
    if (clash(await nearbyForCohort(ctx, args.cohortId, args.startsAt, args.endsAt))) {
      throw new Error("This overlaps another session in the same class");
    }
    if (clash(await nearbyForInstructor(ctx, args.instructorUserId, args.startsAt, args.endsAt))) {
      throw new Error("This overlaps another session the instructor is teaching");
    }

    const sessionId = await ctx.db.insert("sessions", {
      workspaceId: args.workspaceId,
      cohortId: args.cohortId,
      kind: args.kind,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      moduleNumbers,
      instructorUserId: args.instructorUserId,
      status: "scheduled",
      createdBy: userId,
      createdAt: Date.now(),
    });
    return { sessionId };
  },
});

export const cancel = mutation({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (!session) throw new Error("Session not found");
    await requireMembership(ctx, session.workspaceId, ["admin"]);
    await ctx.db.patch(sessionId, { status: "cancelled" });
    return { success: true };
  },
});

/** Upcoming (and in-progress) sessions for the caller: admins see the school,
 *  instructors what they teach, students their active classes. */
export const listMyUpcoming = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    const { userId, member } = await requireMembership(ctx, workspaceId);
    const from = Date.now() - MAX_SESSION_HOURS * HOUR_MS;
    let sessions: Doc<"sessions">[] = [];

    if (member.role === "admin" || member.role === "auditor") {
      sessions = await ctx.db
        .query("sessions")
        .withIndex("by_workspace_start", (q) => q.eq("workspaceId", workspaceId).gt("startsAt", from))
        .take(UPCOMING_LIMIT);
    } else if (member.role === "instructor") {
      sessions = await ctx.db
        .query("sessions")
        .withIndex("by_instructor_start", (q) => q.eq("instructorUserId", userId).gt("startsAt", from))
        .take(UPCOMING_LIMIT);
    } else {
      const enrollments = await ctx.db.query("enrollments").withIndex("by_user", (q) => q.eq("userId", userId)).take(20);
      for (const e of enrollments) {
        if (e.status !== "active" || e.workspaceId !== workspaceId) continue;
        const batch = await ctx.db
          .query("sessions")
          .withIndex("by_cohort_start", (q) => q.eq("cohortId", e.cohortId).gt("startsAt", from))
          .take(UPCOMING_LIMIT);
        sessions.push(...batch);
      }
    }

    const now = Date.now();
    const live = sessions.filter((s) => s.status !== "cancelled" && s.endsAt > now).sort((a, b) => a.startsAt - b.startsAt);
    return await Promise.all(
      live.slice(0, UPCOMING_LIMIT).map(async (s) => ({
        ...s,
        cohortName: (await ctx.db.get(s.cohortId))?.name ?? "",
        instructorName: (await ctx.db.get(s.instructorUserId))?.name ?? null,
      }))
    );
  },
});
```

- [ ] **Step 6: Implement `convex/enrollments.ts`**

```ts
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireMembership, STAFF } from "./lib/roles";
import { countActiveEnrollments } from "./cohorts";

export const addStudent = mutation({
  args: { cohortId: v.id("cohorts"), userId: v.id("users") },
  handler: async (ctx, { cohortId, userId }) => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new Error("Class not found");
    const { userId: adminId } = await requireMembership(ctx, cohort.workspaceId, ["admin"]);
    if (cohort.status === "cancelled" || cohort.status === "completed") throw new Error("This class is closed");

    const member = await ctx.db
      .query("members")
      .withIndex("by_workspace_id_user_id", (q) => q.eq("workspaceId", cohort.workspaceId).eq("userId", userId))
      .unique();
    if (!member || member.role !== "student") throw new Error("Only students can be enrolled");

    const existing = await ctx.db
      .query("enrollments")
      .withIndex("by_cohort_user", (q) => q.eq("cohortId", cohortId).eq("userId", userId))
      .unique();
    if (existing?.status === "active") throw new Error("That student is already enrolled");
    if ((await countActiveEnrollments(ctx, cohortId)) >= cohort.capacity) throw new Error("This class is full");

    if (existing) {
      await ctx.db.patch(existing._id, { status: "active" });
    } else {
      await ctx.db.insert("enrollments", {
        workspaceId: cohort.workspaceId,
        cohortId,
        userId,
        source: "manual",
        status: "active",
        createdAt: Date.now(),
        createdBy: adminId,
      });
    }
    return { success: true };
  },
});

export const withdraw = mutation({
  args: { cohortId: v.id("cohorts"), userId: v.id("users") },
  handler: async (ctx, { cohortId, userId }) => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new Error("Class not found");
    await requireMembership(ctx, cohort.workspaceId, ["admin"]);
    const existing = await ctx.db
      .query("enrollments")
      .withIndex("by_cohort_user", (q) => q.eq("cohortId", cohortId).eq("userId", userId))
      .unique();
    if (!existing || existing.status !== "active") throw new Error("That student isn't enrolled");
    await ctx.db.patch(existing._id, { status: "withdrawn" });
    return { success: true };
  },
});

export const listRoster = query({
  args: { cohortId: v.id("cohorts") },
  handler: async (ctx, { cohortId }) => {
    const cohort = await ctx.db.get(cohortId);
    if (!cohort) throw new Error("Class not found");
    await requireMembership(ctx, cohort.workspaceId, STAFF);
    const rows = await ctx.db.query("enrollments").withIndex("by_cohort", (q) => q.eq("cohortId", cohortId)).take(200);
    const active = rows.filter((r) => r.status === "active");
    return await Promise.all(
      active.map(async (r) => {
        const user = await ctx.db.get(r.userId);
        return { enrollmentId: r._id, userId: r.userId, name: user?.name ?? null, email: user?.email ?? null, source: r.source, createdAt: r.createdAt };
      })
    );
  },
});
```

- [ ] **Step 7: Run the tests**

Run: `npx convex codegen && npx vitest run convex/scheduling.test.ts && npm test && npm run typecheck`
Expected: `scheduling.test.ts` 6 passed and the full suite passes. Typecheck will FAIL only in `src/app/workspaces/[workspaceId]/events/page.tsx`, which Task 7 deletes. Anything else must be fixed here.

- [ ] **Step 8: Commit**

```bash
git add -A convex
git commit -m "feat: cohorts, sessions (replacing events) and manual enrollments with server-side scheduling rules" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Schedule page and sidebar

**Files:**
- Create: `src/app/workspaces/[workspaceId]/schedule/page.tsx`
- Modify: `src/app/workspaces/[workspaceId]/sidebar.tsx`
- Delete: `src/app/workspaces/[workspaceId]/events/`, `src/app/workspaces/[workspaceId]/courses/` (empty leftover)

- [ ] **Step 1: Delete the old pages**

```bash
git rm -r "src/app/workspaces/[workspaceId]/events"
rm -rf "src/app/workspaces/[workspaceId]/courses"
```

- [ ] **Step 2: Create the schedule page**

Create `src/app/workspaces/[workspaceId]/schedule/page.tsx`:
```tsx
"use client";

import { useQuery } from "convex/react";
import { CalendarDays, Loader, MonitorPlay, ClipboardCheck } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { CURRICULUM } from "../../../../../convex/lib/curriculum";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { formatInZone } from "@/lib/school-time";

const moduleTitle = (n: number) => CURRICULUM.find((m) => m.number === n)?.title ?? `Module ${n}`;

export default function SchedulePage() {
  const workspaceId = useWorkspaceId();
  const tz = useQuery(api.school.getTimezone, { workspaceId });
  const sessions = useQuery(api.sessions.listMyUpcoming, { workspaceId });

  if (tz === undefined || sessions === undefined) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader className="size-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const zoneLabel = tz === "America/Chicago" ? "Central" : "Eastern";

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto p-6">
        <h1 className="text-2xl font-bold">Class schedule</h1>
        <p className="text-sm text-muted-foreground mb-6">All times are Florida {zoneLabel} time.</p>

        {sessions.length === 0 ? (
          <div className="rounded-lg border border-dashed p-10 text-center">
            <CalendarDays className="size-8 mx-auto mb-3 text-muted-foreground" />
            <p className="font-medium">No upcoming sessions</p>
            <p className="text-sm text-muted-foreground">Your class sessions will appear here once they are scheduled.</p>
          </div>
        ) : (
          <ol className="space-y-3">
            {sessions.map((s) => {
              const Icon = s.kind === "exam" ? ClipboardCheck : MonitorPlay;
              return (
                <li key={s._id} className="rounded-lg border p-4 flex gap-4">
                  <div className="w-28 shrink-0">
                    <p className="text-sm font-semibold">{formatInZone(s.startsAt, tz, "EEE, MMM d")}</p>
                    <p className="text-sm text-muted-foreground whitespace-nowrap">
                      {formatInZone(s.startsAt, tz, "h:mm a")} to {formatInZone(s.endsAt, tz, "h:mm a")}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium flex items-center gap-2">
                      <Icon className="size-4 text-muted-foreground" />
                      {s.kind === "exam" ? "Final exam (live proctored)" : s.moduleNumbers.map(moduleTitle).join(", ")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {s.cohortName}
                      {s.instructorName ? ` · Instructor ${s.instructorName}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Update the sidebar**

Replace `src/app/workspaces/[workspaceId]/sidebar.tsx` with:
```tsx
"use client";
import { UserButton } from "@/features/auth/components/user-button";
import { Bell, CalendarDays, Home, MessagesSquare, MoreHorizontal, ShieldCheck } from "lucide-react";
import WorkspaceSwitcher from "./workspace-switcher";
import SideBarButton from "./sidebar-button";
import { usePathname } from "next/navigation";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";

const Sidebar = () => {
  const pathname = usePathname();
  const workspaceId = useWorkspaceId();

  const unreadAlerts = useQuery(api.notifications.countUnreadByWorkspace, { workspaceId });
  const me = useQuery(api.members.current, { workspaceId });

  const base = `/workspaces/${workspaceId}`;

  return (
    <aside className="w-17.5 h-full bg-sidebar flex flex-col items-center gap-y-4 pt-2.25 pb-4">
      <WorkspaceSwitcher />

      <SideBarButton icon={Home} label="home" href={base} isActive={pathname === base} />

      <SideBarButton
        icon={CalendarDays}
        label="Schedule"
        href={`${base}/schedule`}
        isActive={pathname.startsWith(`${base}/schedule`)}
      />

      <SideBarButton
        icon={MessagesSquare}
        label="DM's"
        href={`${base}/dms`}
        isActive={pathname.startsWith(`${base}/dms`)}
      />

      <SideBarButton
        icon={Bell}
        label="alerts"
        href={`${base}/activity`}
        isActive={pathname.startsWith(`${base}/activity`)}
        badgeCount={unreadAlerts ?? 0}
      />

      {me?.role === "admin" ? (
        <SideBarButton
          icon={ShieldCheck}
          label="Admin"
          href={`${base}/admin`}
          isActive={pathname.startsWith(`${base}/admin`)}
        />
      ) : null}

      <SideBarButton
        icon={MoreHorizontal}
        label="more"
        href={`${base}/more`}
        isActive={pathname.startsWith(`${base}/more`)}
      />

      <div className="flex flex-col items-center justify-center gap-y-1 mt-auto">
        <UserButton />
      </div>
    </aside>
  );
};

export default Sidebar;
```

- [ ] **Step 4: Verify**

Run: `git grep -n "api.events\|/events" -- src`
Expected: no output.
Run: `npm run typecheck && npm run lint && npm test`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "feat: schedule page for every role; Admin entry for admins; remove events page" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Admin screens (settings, instructors, classes)

Each panel is its own file under `src/features/admin/components/`. They use the existing shadcn `Button`, `Input`, `Label`, `Tabs` and `Dialog` components, native `<select>`, `<input type="date">` and `<input type="time">` for speed, and `sonner` toasts as elsewhere in the app.

**Files:**
- Create: `src/features/admin/components/field.tsx`, `school-settings-form.tsx`, `instructors-panel.tsx`, `cohorts-panel.tsx`
- Create: `src/app/workspaces/[workspaceId]/admin/page.tsx`

- [ ] **Step 1: Create the shared field wrapper**

Create `src/features/admin/components/field.tsx`:
```tsx
import { Label } from "@/components/ui/label";

export const selectClass = "h-9 w-full rounded-md border bg-background px-3 text-sm";

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
```

- [ ] **Step 2: Create the school settings form**

Create `src/features/admin/components/school-settings-form.tsx`:
```tsx
"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FLORIDA_TIMEZONES, type FloridaTimezone, dateInputValue, wallTimeToUtcMs } from "@/lib/school-time";
import { Field, selectClass } from "./field";

export function SchoolSettingsForm({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const settings = useQuery(api.school.getSettings, { workspaceId });
  const save = useMutation(api.school.updateSettings);
  const [pending, setPending] = React.useState(false);

  if (settings === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const tz = settings.timezone;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const timezone = text("timezone") as FloridaTimezone;
    const line1 = text("line1");
    setPending(true);
    try {
      await save({
        workspaceId,
        dsLicenseNumber: text("dsLicenseNumber") || undefined,
        dsLicenseExpiresAt: text("dsLicenseExpiresAt") ? wallTimeToUtcMs(text("dsLicenseExpiresAt"), "23:59", timezone) : undefined,
        facilityAddress: line1
          ? { line1, line2: text("line2") || undefined, city: text("city"), state: "FL", zip: text("zip") }
          : undefined,
        timezone,
        locationMode: text("locationMode") === "licensed_address" ? "licensed_address" : "any_florida",
        retakeMaxAttempts: Number(text("retakeMaxAttempts")),
        retakeWaitHours: Number(text("retakeWaitHours")),
      });
      toast.success("School settings saved");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  const a = settings.facilityAddress;
  return (
    <form onSubmit={onSubmit} className="space-y-8 max-w-2xl">
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Class DS license</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="dsLicenseNumber" label="DS license number">
            <Input id="dsLicenseNumber" name="dsLicenseNumber" defaultValue={settings.dsLicenseNumber ?? ""} placeholder="DS…" />
          </Field>
          <Field id="dsLicenseExpiresAt" label="Expires on" hint="DS licenses renew every 2 years.">
            <Input
              id="dsLicenseExpiresAt"
              name="dsLicenseExpiresAt"
              type="date"
              defaultValue={settings.dsLicenseExpiresAt ? dateInputValue(settings.dsLicenseExpiresAt, tz) : ""}
            />
          </Field>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Licensed facility (Florida)</h2>
        <Field id="line1" label="Street address">
          <Input id="line1" name="line1" defaultValue={a?.line1 ?? ""} />
        </Field>
        <Field id="line2" label="Suite or unit (optional)">
          <Input id="line2" name="line2" defaultValue={a?.line2 ?? ""} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="city" label="City">
            <Input id="city" name="city" defaultValue={a?.city ?? ""} />
          </Field>
          <Field id="state" label="State">
            <Input id="state" value="FL" disabled />
          </Field>
          <Field id="zip" label="ZIP">
            <Input id="zip" name="zip" inputMode="numeric" defaultValue={a?.zip ?? ""} />
          </Field>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Class rules</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="timezone" label="School time zone">
            <select id="timezone" name="timezone" className={selectClass} defaultValue={settings.timezone}>
              {FLORIDA_TIMEZONES.map((z) => (
                <option key={z.value} value={z.value}>{z.label}</option>
              ))}
            </select>
          </Field>
          <Field id="locationMode" label="Instructors must teach from" hint="Pending the Division's answer on Rule 5N-1.140(1)(f)2.">
            <select id="locationMode" name="locationMode" className={selectClass} defaultValue={settings.locationMode}>
              <option value="any_florida">Any location in Florida</option>
              <option value="licensed_address">The licensed facility address</option>
            </select>
          </Field>
          <Field id="retakeMaxAttempts" label="Exam attempts allowed">
            <Input id="retakeMaxAttempts" name="retakeMaxAttempts" type="number" min={1} max={5} defaultValue={settings.retakeMaxAttempts} />
          </Field>
          <Field id="retakeWaitHours" label="Hours to wait before a retake">
            <Input id="retakeWaitHours" name="retakeWaitHours" type="number" min={0} max={720} defaultValue={settings.retakeWaitHours} />
          </Field>
        </div>
      </section>

      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save settings"}</Button>
    </form>
  );
}
```

- [ ] **Step 3: Create the instructors panel**

Create `src/features/admin/components/instructors-panel.tsx`:
```tsx
"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CheckCircle2, AlertTriangle, FileText } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dateInputValue, formatInZone, wallTimeToUtcMs } from "@/lib/school-time";
import { Field, selectClass } from "./field";

type Editing = { userId: Id<"users"> | ""; diLicenseNumber: string; expires: string; notified: string; qualifications: string };
const blank: Editing = { userId: "", diLicenseNumber: "", expires: "", notified: "", qualifications: "" };

export function InstructorsPanel({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const instructors = useQuery(api.instructors.list, { workspaceId });
  const members = useQuery(api.members.listByWorkspace, { workspaceId });
  const tz = useQuery(api.school.getTimezone, { workspaceId }) ?? "America/New_York";
  const upsert = useMutation(api.instructors.upsertProfile);
  const uploadUrl = useMutation(api.instructors.generateLicenseUploadUrl);

  const [editing, setEditing] = React.useState<Editing | null>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [pending, setPending] = React.useState(false);

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || !editing.userId) return;
    setPending(true);
    try {
      let licenseCopyId: Id<"_storage"> | undefined;
      if (file) {
        const url = await uploadUrl({ workspaceId });
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
        if (!res.ok) throw new Error("License copy upload failed");
        licenseCopyId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
      }
      await upsert({
        workspaceId,
        userId: editing.userId,
        diLicenseNumber: editing.diLicenseNumber,
        diLicenseExpiresAt: wallTimeToUtcMs(editing.expires, "23:59", tz),
        divisionNotifiedAt: editing.notified ? wallTimeToUtcMs(editing.notified, "12:00", tz) : undefined,
        qualifications: editing.qualifications || undefined,
        licenseCopyId,
      });
      toast.success("Instructor saved");
      setEditing(null);
      setFile(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">DI instructors</h2>
          <p className="text-sm text-muted-foreground">Only instructors with a current DI license and a Division notice on file can be scheduled.</p>
        </div>
        <Button onClick={() => setEditing({ ...blank })}>Add instructor</Button>
      </div>

      {instructors === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : instructors.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          No instructors yet. Have Emmanuel create an account and join the school, then add him here.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {instructors.map((i) => (
            <li key={i.userId} className="p-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="font-medium">{i.name ?? i.email ?? "Unnamed"}</p>
                <p className="text-sm text-muted-foreground">
                  DI {i.profile.diLicenseNumber} · expires {formatInZone(i.profile.diLicenseExpiresAt, tz, "MMM d, yyyy")}
                </p>
                {i.eligibleNow.ok ? (
                  <p className="text-sm text-emerald-600 flex items-center gap-1"><CheckCircle2 className="size-4" /> Can teach</p>
                ) : (
                  <p className="text-sm text-amber-600 flex items-center gap-1"><AlertTriangle className="size-4" /> {i.eligibleNow.reasons.join("; ")}</p>
                )}
                {i.licenseCopyUrl ? (
                  <a className="text-sm underline flex items-center gap-1" href={i.licenseCopyUrl} target="_blank" rel="noreferrer">
                    <FileText className="size-4" /> License copy
                  </a>
                ) : null}
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setEditing({
                    userId: i.userId,
                    diLicenseNumber: i.profile.diLicenseNumber,
                    expires: dateInputValue(i.profile.diLicenseExpiresAt, tz),
                    notified: i.profile.divisionNotifiedAt ? dateInputValue(i.profile.divisionNotifiedAt, tz) : "",
                    qualifications: i.profile.qualifications ?? "",
                  })
                }
              >
                Edit
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Instructor details</DialogTitle>
          </DialogHeader>
          {editing ? (
            <form onSubmit={onSave} className="space-y-4">
              <Field id="instructor-user" label="Person">
                <select
                  id="instructor-user"
                  className={selectClass}
                  value={editing.userId}
                  onChange={(e) => setEditing({ ...editing, userId: e.target.value as Id<"users"> })}
                  required
                >
                  <option value="">Choose a school member…</option>
                  {(members ?? []).map(({ member, user }) => (
                    <option key={member._id} value={member.userId}>{user.name ?? member.userId}</option>
                  ))}
                </select>
              </Field>
              <Field id="di-number" label="DI license number">
                <Input id="di-number" value={editing.diLicenseNumber} onChange={(e) => setEditing({ ...editing, diLicenseNumber: e.target.value })} required />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="di-expires" label="License expires">
                  <Input id="di-expires" type="date" value={editing.expires} onChange={(e) => setEditing({ ...editing, expires: e.target.value })} required />
                </Field>
                <Field id="di-notified" label="Division notified on" hint="Rule 5N-1.138(3)">
                  <Input id="di-notified" type="date" value={editing.notified} onChange={(e) => setEditing({ ...editing, notified: e.target.value })} />
                </Field>
              </div>
              <Field id="di-qual" label="Qualifications (for the instructor file)">
                <Input id="di-qual" value={editing.qualifications} onChange={(e) => setEditing({ ...editing, qualifications: e.target.value })} placeholder="e.g. 3 yrs Class D, AS Criminal Justice" />
              </Field>
              <Field id="di-copy" label="License copy (PDF or photo)">
                <Input id="di-copy" type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </Field>
              <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save instructor"}</Button>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
```

- [ ] **Step 4: Create the cohorts panel**

Create `src/features/admin/components/cohorts-panel.tsx`:
```tsx
"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatInZone, wallTimeToUtcMs } from "@/lib/school-time";
import { Field } from "./field";

export function CohortsPanel({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const cohorts = useQuery(api.cohorts.list, { workspaceId });
  const tz = useQuery(api.school.getTimezone, { workspaceId }) ?? "America/New_York";
  const create = useMutation(api.cohorts.create);
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  async function onCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    setPending(true);
    try {
      await create({
        workspaceId,
        name: text("name"),
        startDate: wallTimeToUtcMs(text("start"), "00:00", tz),
        endDate: wallTimeToUtcMs(text("end"), "23:59", tz),
        capacity: Number(text("capacity")),
      });
      toast.success("Class created");
      setOpen(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Classes</h2>
        <Button onClick={() => setOpen(true)}>New class</Button>
      </div>

      {cohorts === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : cohorts.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">No classes yet. Create your first Class D class.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {cohorts.map((c) => (
            <li key={c._id}>
              <Link href={`/workspaces/${workspaceId}/admin/cohorts/${c._id}`} className="p-4 flex items-center justify-between gap-4 hover:bg-accent/40">
                <div>
                  <p className="font-medium">{c.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatInZone(c.startDate, tz, "MMM d")} to {formatInZone(c.endDate, tz, "MMM d, yyyy")} · {c.status.replace("_", " ")}
                  </p>
                </div>
                <p className="text-sm tabular-nums whitespace-nowrap">{c.enrolled} / {c.capacity}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New class</DialogTitle>
          </DialogHeader>
          <form onSubmit={onCreate} className="space-y-4">
            <Field id="name" label="Name">
              <Input id="name" name="name" placeholder="Class D · January 2027" required />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="start" label="First day">
                <Input id="start" name="start" type="date" required />
              </Field>
              <Field id="end" label="Last day">
                <Input id="end" name="end" type="date" required />
              </Field>
            </div>
            <Field id="capacity" label="Seats">
              <Input id="capacity" name="capacity" type="number" min={1} max={100} defaultValue={40} required />
            </Field>
            <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create class"}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
```

- [ ] **Step 5: Create the admin page**

Create `src/app/workspaces/[workspaceId]/admin/page.tsx`:
```tsx
"use client";

import { useQuery } from "convex/react";
import { Loader } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SchoolSettingsForm } from "@/features/admin/components/school-settings-form";
import { InstructorsPanel } from "@/features/admin/components/instructors-panel";
import { CohortsPanel } from "@/features/admin/components/cohorts-panel";

export default function AdminPage() {
  const workspaceId = useWorkspaceId();
  const me = useQuery(api.members.current, { workspaceId });

  if (me === undefined) {
    return <div className="h-full flex items-center justify-center"><Loader className="size-5 animate-spin text-muted-foreground" /></div>;
  }
  if (me?.role !== "admin") {
    return <div className="h-full flex items-center justify-center text-sm text-muted-foreground">Admins only.</div>;
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-6">
        <h1 className="text-2xl font-bold mb-4">School admin</h1>
        <Tabs defaultValue="classes">
          <TabsList>
            <TabsTrigger value="classes">Classes</TabsTrigger>
            <TabsTrigger value="instructors">Instructors</TabsTrigger>
            <TabsTrigger value="settings">School settings</TabsTrigger>
          </TabsList>
          <TabsContent value="classes" className="pt-4"><CohortsPanel workspaceId={workspaceId} /></TabsContent>
          <TabsContent value="instructors" className="pt-4"><InstructorsPanel workspaceId={workspaceId} /></TabsContent>
          <TabsContent value="settings" className="pt-4"><SchoolSettingsForm workspaceId={workspaceId} /></TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Verify**

Run: `npm run typecheck && npm run lint && npm test`
Expected: all pass. If `TabsContent`/`TabsList`/`TabsTrigger` aren't exported from `src/components/ui/tabs.tsx`, check the file's `export { ... }` line and use the names it exports.

- [ ] **Step 7: Commit**

```bash
git add -A src
git commit -m "feat: admin screens for school settings, DI instructors and classes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Class detail screen (sessions, coverage, roster)

**Files:**
- Create: `src/features/admin/components/coverage-summary.tsx`, `sessions-panel.tsx`, `roster-panel.tsx`
- Create: `src/app/workspaces/[workspaceId]/admin/cohorts/[cohortId]/page.tsx`

- [ ] **Step 1: Create the coverage summary**

Create `src/features/admin/components/coverage-summary.tsx`:
```tsx
import { CURRICULUM, REQUIRED_LECTURE_HOURS } from "../../../../convex/lib/curriculum";

type Coverage = { lectureHours: number; examHours: number; lectureHoursShort: number; unscheduledModules: number[] };

export function CoverageSummary({ coverage }: { coverage: Coverage }) {
  const pct = Math.min(100, (coverage.lectureHours / REQUIRED_LECTURE_HOURS) * 100);
  const done = coverage.lectureHoursShort === 0 && coverage.unscheduledModules.length === 0 && coverage.examHours >= 2;
  return (
    <div className="rounded-lg border p-4 space-y-3">
      <div className="flex items-baseline justify-between">
        <p className="font-medium">Scheduled lecture hours</p>
        <p className="tabular-nums text-sm">{coverage.lectureHours.toFixed(1)} / {REQUIRED_LECTURE_HOURS}</p>
      </div>
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-sm text-muted-foreground">
        Exam: {coverage.examHours > 0 ? `${coverage.examHours.toFixed(1)} h scheduled` : "not scheduled yet"} (minimum 2 h).
      </p>
      {coverage.unscheduledModules.length > 0 ? (
        <p className="text-sm">
          <span className="font-medium">Not yet scheduled:</span>{" "}
          {coverage.unscheduledModules.map((n) => `${n}. ${CURRICULUM[n - 1].title}`).join(" · ")}
        </p>
      ) : null}
      {done ? <p className="text-sm text-emerald-600 font-medium">Schedule covers all 18 modules, 40 hours and the exam.</p> : null}
    </div>
  );
}
```

- [ ] **Step 2: Create the sessions panel**

Create `src/features/admin/components/sessions-panel.tsx`:
```tsx
"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { CURRICULUM } from "../../../../convex/lib/curriculum";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatInZone, wallTimeToUtcMs } from "@/lib/school-time";
import { Field, selectClass } from "./field";

type SessionRow = Doc<"sessions"> & { instructorName: string | null };

export function SessionsPanel({
  workspaceId,
  cohortId,
  sessions,
  tz,
}: {
  workspaceId: Id<"workspaces">;
  cohortId: Id<"cohorts">;
  sessions: SessionRow[];
  tz: string;
}) {
  const instructors = useQuery(api.instructors.list, { workspaceId });
  const create = useMutation(api.sessions.create);
  const cancel = useMutation(api.sessions.cancel);
  const [kind, setKind] = React.useState<"lecture" | "exam">("lecture");
  const [modules, setModules] = React.useState<number[]>([]);
  const [pending, setPending] = React.useState(false);

  const toggle = (n: number) => setModules((m) => (m.includes(n) ? m.filter((x) => x !== n) : [...m, n]));

  async function onAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    setPending(true);
    try {
      await create({
        workspaceId,
        cohortId,
        kind,
        startsAt: wallTimeToUtcMs(text("date"), text("start"), tz),
        endsAt: wallTimeToUtcMs(text("date"), text("end"), tz),
        moduleNumbers: kind === "lecture" ? modules : [],
        instructorUserId: text("instructor") as Id<"users">,
      });
      toast.success("Session added");
      setModules([]);
      form.reset();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  const sorted = [...sessions].sort((a, b) => a.startsAt - b.startsAt);

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Sessions</h2>
      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">No sessions yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {sorted.map((s) => (
            <li key={s._id} className={`p-3 flex items-start justify-between gap-4 ${s.status === "cancelled" ? "opacity-50 line-through" : ""}`}>
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {formatInZone(s.startsAt, tz, "EEE, MMM d · h:mm a")} to {formatInZone(s.endsAt, tz, "h:mm a")}
                </p>
                <p className="text-sm text-muted-foreground">
                  {s.kind === "exam" ? "Final exam" : s.moduleNumbers.map((n) => `${n}. ${CURRICULUM[n - 1].title}`).join(" · ")}
                  {s.instructorName ? ` · ${s.instructorName}` : ""}
                </p>
              </div>
              {s.status !== "cancelled" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    if (!window.confirm("Cancel this session?")) return;
                    try {
                      await cancel({ sessionId: s._id });
                      toast.success("Session cancelled");
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                >
                  Cancel
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={onAdd} className="rounded-lg border p-4 space-y-4">
        <p className="font-medium">Add a session</p>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field id="kind" label="Type">
            <select id="kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as "lecture" | "exam")}>
              <option value="lecture">Lecture</option>
              <option value="exam">Final exam</option>
            </select>
          </Field>
          <Field id="date" label="Date">
            <Input id="date" name="date" type="date" required />
          </Field>
          <Field id="start" label="Starts">
            <Input id="start" name="start" type="time" required />
          </Field>
          <Field id="end" label="Ends">
            <Input id="end" name="end" type="time" required />
          </Field>
        </div>
        <Field id="instructor" label="Instructor">
          <select id="instructor" name="instructor" className={selectClass} required defaultValue="">
            <option value="" disabled>Choose…</option>
            {(instructors ?? []).map((i) => (
              <option key={i.userId} value={i.userId} disabled={!i.eligibleNow.ok}>
                {i.name ?? i.email}{i.eligibleNow.ok ? "" : " (not eligible)"}
              </option>
            ))}
          </select>
        </Field>
        {kind === "lecture" ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Curriculum modules covered</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {CURRICULUM.map((m) => (
                <label key={m.number} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={modules.includes(m.number)} onChange={() => toggle(m.number)} />
                  {m.number}. {m.title} <span className="text-muted-foreground">({m.hours} h)</span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add session"}</Button>
      </form>
    </div>
  );
}
```

- [ ] **Step 3: Create the roster panel**

Create `src/features/admin/components/roster-panel.tsx`:
```tsx
"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { selectClass } from "./field";

export function RosterPanel({ workspaceId, cohortId, capacity }: { workspaceId: Id<"workspaces">; cohortId: Id<"cohorts">; capacity: number }) {
  const roster = useQuery(api.enrollments.listRoster, { cohortId });
  const members = useQuery(api.members.listByWorkspace, { workspaceId });
  const add = useMutation(api.enrollments.addStudent);
  const withdraw = useMutation(api.enrollments.withdraw);
  const [pick, setPick] = React.useState("");

  const enrolledIds = new Set((roster ?? []).map((r) => r.userId));
  const candidates = (members ?? []).filter(({ member }) => member.role === "student" && !enrolledIds.has(member.userId));

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Students</h2>
        <p className="text-sm tabular-nums">{roster?.length ?? 0} / {capacity}</p>
      </div>

      <div className="flex gap-2">
        <select aria-label="Student to add" className={selectClass} value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Add a student…</option>
          {candidates.map(({ member, user }) => (
            <option key={member._id} value={member.userId}>{user.name ?? member.userId}</option>
          ))}
        </select>
        <Button
          disabled={!pick}
          onClick={async () => {
            try {
              await add({ cohortId, userId: pick as Id<"users"> });
              toast.success("Student added");
              setPick("");
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        >
          Add
        </Button>
      </div>

      {roster === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : roster.length === 0 ? (
        <p className="text-sm text-muted-foreground">No students enrolled yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {roster.map((r) => (
            <li key={r.enrollmentId} className="p-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{r.name ?? "Unnamed"}</p>
                <p className="text-xs text-muted-foreground truncate">{r.email}</p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  if (!window.confirm(`Withdraw ${r.name ?? "this student"} from the class?`)) return;
                  try {
                    await withdraw({ cohortId, userId: r.userId });
                    toast.success("Student withdrawn");
                  } catch (err) {
                    toast.error((err as Error).message);
                  }
                }}
              >
                Withdraw
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Create the class page**

Create `src/app/workspaces/[workspaceId]/admin/cohorts/[cohortId]/page.tsx`:
```tsx
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { ArrowLeft, Loader } from "lucide-react";
import { api } from "../../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../../convex/_generated/dataModel";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { formatInZone } from "@/lib/school-time";
import { CoverageSummary } from "@/features/admin/components/coverage-summary";
import { SessionsPanel } from "@/features/admin/components/sessions-panel";
import { RosterPanel } from "@/features/admin/components/roster-panel";

export default function CohortPage() {
  const workspaceId = useWorkspaceId();
  const { cohortId } = useParams<{ cohortId: string }>();
  const id = cohortId as Id<"cohorts">;
  const detail = useQuery(api.cohorts.get, { cohortId: id });
  const tz = useQuery(api.school.getTimezone, { workspaceId });

  if (detail === undefined || tz === undefined) {
    return <div className="h-full flex items-center justify-center"><Loader className="size-5 animate-spin text-muted-foreground" /></div>;
  }

  const { cohort, coverage, sessions } = detail;
  return (
    <div className="h-full overflow-y-auto">
      <div className="p-6 space-y-6 max-w-5xl">
        <Link href={`/workspaces/${workspaceId}/admin`} className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:underline">
          <ArrowLeft className="size-4" /> All classes
        </Link>
        <div>
          <h1 className="text-2xl font-bold">{cohort.name}</h1>
          <p className="text-sm text-muted-foreground">
            {formatInZone(cohort.startDate, tz, "MMM d")} to {formatInZone(cohort.endDate, tz, "MMM d, yyyy")} · {cohort.status.replace("_", " ")}
          </p>
        </div>
        <CoverageSummary coverage={coverage} />
        <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <SessionsPanel workspaceId={workspaceId} cohortId={id} sessions={sessions} tz={tz} />
          <RosterPanel workspaceId={workspaceId} cohortId={id} capacity={cohort.capacity} />
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Verify**

Run: `npm run typecheck && npm run lint && npm test && npm run build`
Expected: all pass. If `cohorts.get` throws for a bad URL ID, Next shows its error overlay in dev. That's acceptable for an admin-only page.

- [ ] **Step 6: Push to dev**

Run: `npx convex dev --once`
Expected: `Convex functions ready!`. If Convex refuses because the `events` table has documents, stop and ask the user before deleting SpiritRealm test events in the dashboard.

- [ ] **Step 7: Commit**

```bash
git add -A src
git commit -m "feat: class screen with sessions, curriculum coverage and roster" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Manual check

- [ ] **Step 1:** Run `npx convex dev` and `npm run dev`. Sign in as the school owner.
- [ ] **Step 2:** Admin → School settings: enter a DS number, an expiry, a facility address in FL and the time zone. Save, then reload: the values persist. A ZIP like `ABCDE` shows an error toast.
- [ ] **Step 3:** In a private window, create a second account and join with the school's join code. In Admin → Instructors, add that account with a DI number and expiry, but no Division date. It shows "Division not yet notified". Edit it and add the date: it shows "Can teach".
- [ ] **Step 4:** Admin → Classes → New class. Open it and add a lecture (modules 1 and 2, 8:00 to 4:00). The coverage bar moves, and modules 1 and 2 leave the "not yet scheduled" list. Add an overlapping session: you get an error toast. Add a 1-hour exam: you get an error toast. Add a 2-hour exam: it's accepted.
- [ ] **Step 5:** Create a third account (a student), join, then add it to the class roster. Signed in as that student, Schedule shows the class sessions, there's no Admin button, and the DM member list shows no emails.
- [ ] **Step 6:** Report anything that behaved differently.

---

## What comes next

**Plan 2B: Enrollment and onboarding.**
- A signed enrollment webhook from the marketing site, with HMAC, replay window and idempotency on the order ID.
- Email invites (magic link through Convex Auth and Resend).
- Onboarding steps: profile, government photo ID plus selfie upload (private storage), camera and mic check, rules agreement.
- A student dashboard with the next session and hours progress.
- Turning off open join codes for students.
