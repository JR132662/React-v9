import { expect, test, vi } from "vitest";
import type { GenericDataModel, GenericMutationCtx } from "convex/server";
import { api } from "./_generated/api";
import { makeTest, makeUser, makeSchool, addMember } from "./testing/fixtures.test-helpers";
import { RULES_VERSION } from "./lib/onboarding";

async function setup() {
  const t = makeTest();
  const owner = await makeUser(t, "Owner");
  const { workspaceId } = await makeSchool(t, owner.userId);
  const s = await makeUser(t, "Stu Dent");
  await addMember(t, workspaceId, s.userId, "student");
  return { t, owner, s, workspaceId };
}

const image = (t: ReturnType<typeof makeTest>, type = "image/jpeg") =>
  t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob([new Uint8Array(1000)], { type }));
    // convex-test (0.0.38) doesn't record contentType on _storage docs; the real backend does.
    const db = ctx.db as unknown as GenericMutationCtx<GenericDataModel>["db"];
    await db.patch(id, { contentType: type });
    return id;
  });

test("a student moves from onboarding to home after all four steps", async () => {
  const { t, s, workspaceId } = await setup();
  expect(await s.as.query(api.onboarding.nextStep, { workspaceId })).toBe("onboarding");

  await s.as.mutation(api.onboarding.saveProfile, { workspaceId, legalName: "Stu A. Dent", phone: "407-555-0100" });
  await s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "fl_driver_license", idImageId: await image(t), selfieImageId: await image(t) });
  await s.as.mutation(api.onboarding.recordDeviceCheck, { workspaceId, camera: true, microphone: true });
  await s.as.mutation(api.onboarding.acceptRules, { workspaceId, rulesVersion: RULES_VERSION });

  const mine = await s.as.query(api.onboarding.getMine, { workspaceId });
  expect(mine.steps.complete).toBe(true);
  expect(mine.phone).toBe("(407) 555-0100");
  expect(await s.as.query(api.onboarding.nextStep, { workspaceId })).toBe("home");
});

test("staff skip onboarding; outsiders get none", async () => {
  const { t, owner, workspaceId } = await setup();
  expect(await owner.as.query(api.onboarding.nextStep, { workspaceId })).toBe("staff");
  const outsider = await makeUser(t, "Outsider");
  expect(await outsider.as.query(api.onboarding.nextStep, { workspaceId })).toBe("none");
});

test("validation: bad phone, non-image upload, outdated rules, device check must pass", async () => {
  const { t, s, workspaceId } = await setup();
  await expect(s.as.mutation(api.onboarding.saveProfile, { workspaceId, legalName: "Stu Dent", phone: "555" })).rejects.toThrow(/phone/);
  await expect(
    s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: await image(t, "text/plain"), selfieImageId: await image(t) })
  ).rejects.toThrow(/image/);
  await expect(s.as.mutation(api.onboarding.acceptRules, { workspaceId, rulesVersion: "old" })).rejects.toThrow(/latest/);
  await expect(s.as.mutation(api.onboarding.recordDeviceCheck, { workspaceId, camera: true, microphone: false })).rejects.toThrow(/microphone/);
});

test("replacing an ID deletes the old images", async () => {
  const { t, s, workspaceId } = await setup();
  const oldId = await image(t);
  await s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: oldId, selfieImageId: await image(t) });
  await s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: await image(t), selfieImageId: await image(t) });
  expect(await t.run((ctx) => ctx.storage.getUrl(oldId))).toBeNull();
});

test("the ID photo and the selfie must be different files", async () => {
  const { t, s, workspaceId } = await setup();
  const same = await image(t);
  await expect(
    s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: same, selfieImageId: same })
  ).rejects.toThrow(/two different photos/);
});

test("a file already used by another student can't be reused", async () => {
  const { t, s, workspaceId } = await setup();
  const other = await makeUser(t, "Other Student");
  await addMember(t, workspaceId, other.userId, "student");
  const theirId = await image(t);
  await other.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: theirId, selfieImageId: await image(t) });

  await expect(
    s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: theirId, selfieImageId: await image(t) })
  ).rejects.toThrow(/Upload a new photo/);
  // Also when their ID file is offered as a selfie.
  await expect(
    s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: await image(t), selfieImageId: theirId })
  ).rejects.toThrow(/Upload a new photo/);
});

test("a student can resubmit their own files", async () => {
  const { t, s, workspaceId } = await setup();
  const a = await image(t);
  const b = await image(t);
  await s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: a, selfieImageId: b });
  await s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: a, selfieImageId: b });
});

test("a file stored more than an hour ago is rejected", async () => {
  const { t, s, workspaceId } = await setup();
  const a = await image(t);
  const b = await image(t);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.now() + 61 * 60 * 1000);
    await expect(
      s.as.mutation(api.onboarding.submitId, { workspaceId, idType: "us_passport", idImageId: a, selfieImageId: b })
    ).rejects.toThrow(/Upload a new photo/);
  } finally {
    vi.useRealTimers();
  }
});
