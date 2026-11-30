import { expect, test } from "vitest";
import { onboardingSteps, normalizeUsPhone, RULES_VERSION, ID_TYPES, CLASS_RULES } from "./onboarding";

test("steps complete only when every part is done with the current rules version", () => {
  expect(onboardingSteps(null)).toEqual({ profile: false, id: false, device: false, rules: false, complete: false });
  const done = { legalName: "Stu Dent", phone: "(407) 555-0100", idSubmittedAt: 1, deviceCheckedAt: 2, rulesVersion: RULES_VERSION };
  expect(onboardingSteps(done).complete).toBe(true);
  expect(onboardingSteps({ ...done, rulesVersion: "old" }).rules).toBe(false);
});

test("US phone numbers normalize; others are rejected", () => {
  expect(normalizeUsPhone("407-555-0100")).toBe("(407) 555-0100");
  expect(normalizeUsPhone("+1 (407) 555 0100")).toBe("(407) 555-0100");
  expect(normalizeUsPhone("555-0100")).toBeNull();
});

test("only U.S. state or federal photo IDs are offered; rules mention one device and challenges", () => {
  expect(ID_TYPES.map((t) => t.value)).toContain("fl_driver_license");
  expect(ID_TYPES.map((t) => t.value)).toContain("us_passport");
  expect(CLASS_RULES.join(" ")).toMatch(/one device/i);
  expect(CLASS_RULES.join(" ")).toMatch(/2 hours/);
});
