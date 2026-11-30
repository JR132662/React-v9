import { expect, test } from "vitest";
import { parseEnrollment } from "./enrollmentPayload";

test("accepts a complete payload and trims fields", () => {
  const r = parseEnrollment({ orderId: " A-100 ", cohortId: "k1", email: " Stu@Example.com ", name: " Stu Dent ", phone: "407-555-0100" });
  expect(r).toEqual({ ok: true, value: { orderId: "A-100", cohortId: "k1", email: "stu@example.com", name: "Stu Dent", phone: "407-555-0100" } });
});

test("rejects missing or malformed fields", () => {
  expect(parseEnrollment(null).ok).toBe(false);
  expect(parseEnrollment({ cohortId: "k1", email: "a@b.co", name: "A" }).ok).toBe(false);
  expect(parseEnrollment({ orderId: "1", cohortId: "k1", email: "not-an-email", name: "A" }).ok).toBe(false);
  expect(parseEnrollment({ orderId: "1", cohortId: "k1", email: "a@b.co", name: "" }).ok).toBe(false);
  expect(parseEnrollment({ orderId: "x".repeat(201), cohortId: "k1", email: "a@b.co", name: "A" }).ok).toBe(false);
});
