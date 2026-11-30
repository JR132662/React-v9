"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { CalendarDays, Loader, MonitorPlay } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { CURRICULUM, REQUIRED_LECTURE_HOURS } from "../../../../../convex/lib/curriculum";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { formatInZone } from "@/lib/school-time";

export default function StudentHomePage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const step = useQuery(api.onboarding.nextStep, { workspaceId });
  const sessions = useQuery(api.sessions.listMyUpcoming, { workspaceId });
  const tz = useQuery(api.school.getTimezone, { workspaceId });
  const classes = useQuery(api.cohorts.list, { workspaceId });

  // Students who haven't finished onboarding belong on the wizard.
  React.useEffect(() => {
    if (step === "onboarding") router.replace(`/workspaces/${workspaceId}/onboarding`);
  }, [step, router, workspaceId]);

  if (step === undefined || step === "onboarding" || sessions === undefined || tz === undefined || classes === undefined) {
    return <div className="h-full flex items-center justify-center"><Loader className="size-5 animate-spin text-muted-foreground" /></div>;
  }

  const next = sessions[0];
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Welcome back</h1>
          <p className="text-sm text-muted-foreground">{classes.map((c) => c.name).join(" · ") || "You're not in a class yet."}</p>
        </div>

        <section className="rounded-lg border p-5 space-y-2">
          <p className="text-sm font-medium text-muted-foreground flex items-center gap-1"><MonitorPlay className="size-4" /> Next session</p>
          {next ? (
            <>
              <p className="text-xl font-semibold">{formatInZone(next.startsAt, tz, "EEEE, MMM d · h:mm a")}</p>
              <p className="text-sm text-muted-foreground">
                {next.kind === "exam" ? "Final exam" : next.moduleNumbers.map((n) => CURRICULUM[n - 1]?.title).join(", ")}
                {next.instructorName ? ` · Instructor ${next.instructorName}` : ""}
              </p>
              <p className="text-sm">The Join button appears here 10 minutes before class starts.</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No sessions scheduled yet. We&apos;ll email you when your schedule is set.</p>
          )}
        </section>

        <section className="rounded-lg border p-5 space-y-2">
          <p className="text-sm font-medium text-muted-foreground">Training hours</p>
          <p className="text-xl font-semibold tabular-nums">0 / {REQUIRED_LECTURE_HOURS}</p>
          <p className="text-sm text-muted-foreground">Hours are credited automatically while you attend live class.</p>
        </section>

        <Link href={`/workspaces/${workspaceId}/schedule`} className="text-sm underline inline-flex items-center gap-1">
          <CalendarDays className="size-4" /> Full schedule
        </Link>
      </div>
    </div>
  );
}
