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
