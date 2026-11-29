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
