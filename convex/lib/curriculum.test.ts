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
