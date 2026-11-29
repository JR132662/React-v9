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
