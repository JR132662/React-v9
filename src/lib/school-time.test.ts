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

test("rejects impossible calendar dates", () => {
  expect(() => wallTimeToUtcMs("2027-02-31", "09:00", "America/New_York")).toThrow(/Invalid date or time/);
  expect(() => wallTimeToUtcMs("2027-13-01", "09:00", "America/New_York")).toThrow(/Invalid date or time/);
  expect(wallTimeToUtcMs("2028-02-29", "09:00", "America/New_York")).toBe(Date.UTC(2028, 1, 29, 14, 0));
});
