import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";

const DAY = 86_400_000;
let sent: Array<{ to: string[]; subject: string; html: string }>;

beforeEach(() => {
  sent = [];
  vi.stubEnv("SITE_URL", "https://app.example");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_FROM", "Sunshine <enroll@example.com>");
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup(capacity = 40) {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const start = Date.now() + 7 * DAY;
  const { cohortId } = await owner.as.mutation(api.cohorts.create, { workspaceId, name: "January Class D", startDate: start, endDate: start + 5 * DAY, capacity });
  return { t, owner, workspaceId, cohortId };
}
const tokenOf = (link: string) => link.split("/invite/")[1];

test("admin invites a student by email; the email carries a working one-time link", async () => {
  const { owner, cohortId } = await setup();
  const { link } = await owner.as.action(api.invites.createManual, { cohortId, email: " Stu.Dent@Example.test ", name: "Stu Dent" });

  expect(link).toMatch(/^https:\/\/app\.example\/invite\/[A-Za-z0-9_-]{43}$/);
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toEqual(["stu.dent@example.test"]);
  expect(sent[0].html).toContain(link);

  const preview = await owner.as.query(api.invites.preview, { token: tokenOf(link) });
  expect(preview.status).toBe("pending");
  if (preview.status === "pending") {
    expect(preview.cohortName).toBe("January Class D");
    expect(preview.emailHint).toBe("s***@example.test");
  }
  const list = await owner.as.query(api.invites.listForCohort, { cohortId });
  expect(list[0].emailStatus).toBe("sent");
  expect(list[0]).not.toHaveProperty("tokenHash");
});

test("accepting with the matching account enrolls the student once", async () => {
  const { t, owner, workspaceId, cohortId } = await setup();
  const { link } = await owner.as.action(api.invites.createManual, { cohortId, email: "stu.dent@example.test", name: "Stu Dent" });
  const stu = await makeUser(t, "Stu Dent");

  const res = await stu.as.mutation(api.invites.accept, { token: tokenOf(link) });

  expect(res.workspaceId).toBe(workspaceId);
  expect((await stu.as.query(api.members.current, { workspaceId }))?.role).toBe("student");
  expect(await owner.as.query(api.enrollments.listRoster, { cohortId })).toHaveLength(1);
  await expect(stu.as.mutation(api.invites.accept, { token: tokenOf(link) })).rejects.toThrow(/already been used/);
});

test("a different account cannot use someone else's invite; junk tokens are invalid", async () => {
  const { t, owner, cohortId } = await setup();
  const { link } = await owner.as.action(api.invites.createManual, { cohortId, email: "stu.dent@example.test", name: "Stu Dent" });
  const other = await makeUser(t, "Someone Else");

  await expect(other.as.mutation(api.invites.accept, { token: tokenOf(link) })).rejects.toThrow(/s\*\*\*@example\.test/);
  expect((await other.as.query(api.invites.preview, { token: "nope" })).status).toBe("invalid");
});

test("pending invites hold seats", async () => {
  const { owner, cohortId } = await setup(1);
  await owner.as.action(api.invites.createManual, { cohortId, email: "a@example.test", name: "A" });
  await expect(owner.as.action(api.invites.createManual, { cohortId, email: "b@example.test", name: "B" })).rejects.toThrow(/full/);
});

test("resend issues a new link and kills the old one; revoke frees the seat", async () => {
  const { owner, cohortId } = await setup(1);
  const first = await owner.as.action(api.invites.createManual, { cohortId, email: "a@example.test", name: "A" });
  const [invite] = await owner.as.query(api.invites.listForCohort, { cohortId });

  const second = await owner.as.action(api.invites.resend, { inviteId: invite._id });
  expect(second.link).not.toBe(first.link);
  expect((await owner.as.query(api.invites.preview, { token: tokenOf(first.link) })).status).toBe("invalid");
  expect((await owner.as.query(api.invites.preview, { token: tokenOf(second.link) })).status).toBe("pending");

  await owner.as.mutation(api.invites.revoke, { inviteId: invite._id });
  expect((await owner.as.query(api.invites.preview, { token: tokenOf(second.link) })).status).toBe("invalid");
  await owner.as.action(api.invites.createManual, { cohortId, email: "b@example.test", name: "B" });
});

test("without Resend configured the invite is still created and the admin gets the link", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  const { owner, cohortId } = await setup();
  const { link } = await owner.as.action(api.invites.createManual, { cohortId, email: "a@example.test", name: "A" });

  expect(link).toContain("/invite/");
  expect(sent).toHaveLength(0);
  expect((await owner.as.query(api.invites.listForCohort, { cohortId }))[0].emailStatus).toBe("not_configured");
});

test("only admins can invite", async () => {
  const { t, workspaceId, cohortId } = await setup();
  const s = await makeUser(t, "Student");
  await addMember(t, workspaceId, s.userId, "student");
  await expect(s.as.action(api.invites.createManual, { cohortId, email: "x@example.test", name: "X" })).rejects.toThrow(/Not authorized/);
});

test("resending an expired invite cannot overbook a class whose seat was taken meanwhile", async () => {
  const { t, owner, cohortId } = await setup(1);
  await owner.as.action(api.invites.createManual, { cohortId, email: "a@example.test", name: "A" });
  const [stale] = await owner.as.query(api.invites.listForCohort, { cohortId });
  await t.run((ctx) => ctx.db.patch(stale._id, { expiresAt: Date.now() - 1 }));
  await owner.as.action(api.invites.createManual, { cohortId, email: "b@example.test", name: "B" });

  await expect(owner.as.action(api.invites.resend, { inviteId: stale._id })).rejects.toThrow(/full/);
});

test("an invite can't be accepted into a cancelled or completed class", async () => {
  const { t, owner, cohortId } = await setup();
  const { link } = await owner.as.action(api.invites.createManual, { cohortId, email: "stu.dent@example.test", name: "Stu Dent" });
  const stu = await makeUser(t, "Stu Dent");

  await owner.as.mutation(api.cohorts.setStatus, { cohortId, status: "cancelled" });
  await expect(stu.as.mutation(api.invites.accept, { token: tokenOf(link) })).rejects.toThrow(/no longer open/);

  await owner.as.mutation(api.cohorts.setStatus, { cohortId, status: "completed" });
  await expect(stu.as.mutation(api.invites.accept, { token: tokenOf(link) })).rejects.toThrow(/no longer open/);
});
