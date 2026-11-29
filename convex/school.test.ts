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
