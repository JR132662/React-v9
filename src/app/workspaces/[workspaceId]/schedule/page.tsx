"use client";

import { useQuery } from "convex/react";
import { CalendarDays, Loader, MonitorPlay, ClipboardCheck } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { CURRICULUM } from "../../../../../convex/lib/curriculum";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { formatInZone } from "@/lib/school-time";

const moduleTitle = (n: number) => CURRICULUM.find((m) => m.number === n)?.title ?? `Module ${n}`;

export default function SchedulePage() {
  const workspaceId = useWorkspaceId();
  const tz = useQuery(api.school.getTimezone, { workspaceId });
  const sessions = useQuery(api.sessions.listMyUpcoming, { workspaceId });

  if (tz === undefined || sessions === undefined) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader className="size-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const zoneLabel = tz === "America/Chicago" ? "Central" : "Eastern";

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto p-6">
        <h1 className="text-2xl font-bold">Class schedule</h1>
        <p className="text-sm text-muted-foreground mb-6">All times are Florida {zoneLabel} time.</p>

        {sessions.length === 0 ? (
          <div className="rounded-lg border border-dashed p-10 text-center">
            <CalendarDays className="size-8 mx-auto mb-3 text-muted-foreground" />
            <p className="font-medium">No upcoming sessions</p>
            <p className="text-sm text-muted-foreground">Your class sessions will appear here once they are scheduled.</p>
          </div>
        ) : (
          <ol className="space-y-3">
            {sessions.map((s) => {
              const Icon = s.kind === "exam" ? ClipboardCheck : MonitorPlay;
              return (
                <li key={s._id} className="rounded-lg border p-4 flex gap-4">
                  <div className="w-28 shrink-0">
                    <p className="text-sm font-semibold">{formatInZone(s.startsAt, tz, "EEE, MMM d")}</p>
                    <p className="text-sm text-muted-foreground whitespace-nowrap">
                      {formatInZone(s.startsAt, tz, "h:mm a")} to {formatInZone(s.endsAt, tz, "h:mm a")}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium flex items-center gap-2">
                      <Icon className="size-4 text-muted-foreground" />
                      {s.kind === "exam" ? "Final exam (live proctored)" : s.moduleNumbers.map(moduleTitle).join(", ")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {s.cohortName}
                      {s.instructorName ? ` · Instructor ${s.instructorName}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
