"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { ArrowLeft, Loader } from "lucide-react";
import { api } from "../../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../../convex/_generated/dataModel";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { formatInZone } from "@/lib/school-time";
import { looksLikeConvexId } from "@/lib/convex-id";
import { CoverageSummary } from "@/features/admin/components/coverage-summary";
import { SessionsPanel } from "@/features/admin/components/sessions-panel";
import { InvitePanel } from "@/features/admin/components/invite-panel";
import { RosterPanel } from "@/features/admin/components/roster-panel";

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="h-full flex items-center justify-center text-sm text-muted-foreground">{children}</div>;
}

export default function CohortPage() {
  const workspaceId = useWorkspaceId();
  const { cohortId } = useParams<{ cohortId: string }>();
  const validId = looksLikeConvexId(cohortId);
  const id = cohortId as Id<"cohorts">;
  const me = useQuery(api.members.current, { workspaceId });
  const isAdmin = me?.role === "admin";
  const detail = useQuery(api.cohorts.get, isAdmin && validId ? { cohortId: id } : "skip");
  const tz = useQuery(api.school.getTimezone, isAdmin ? { workspaceId } : "skip");

  if (me === undefined) {
    return <Centered><Loader className="size-5 animate-spin" /></Centered>;
  }
  if (!isAdmin) return <Centered>Admins only.</Centered>;
  if (!validId) return <Centered>Class not found</Centered>;
  if (detail === undefined || tz === undefined) {
    return <Centered><Loader className="size-5 animate-spin" /></Centered>;
  }

  if (detail === null) return <Centered>Class not found</Centered>;
  const { cohort, coverage, sessions } = detail;
  return (
    <div className="h-full overflow-y-auto">
      <div className="p-6 space-y-6 max-w-5xl">
        <Link href={`/workspaces/${workspaceId}/admin`} className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:underline">
          <ArrowLeft className="size-4" /> All classes
        </Link>
        <div>
          <h1 className="text-2xl font-bold">{cohort.name}</h1>
          <p className="text-sm text-muted-foreground">
            {formatInZone(cohort.startDate, tz, "MMM d")} to {formatInZone(cohort.endDate, tz, "MMM d, yyyy")} · {cohort.status.replace("_", " ")}
          </p>
        </div>
        <CoverageSummary coverage={coverage} />
        <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <SessionsPanel workspaceId={workspaceId} cohortId={id} sessions={sessions} tz={tz} />
          <div className="space-y-8">
            <InvitePanel cohortId={id} />
            <RosterPanel workspaceId={workspaceId} cohortId={id} capacity={cohort.capacity} />
          </div>
        </div>
      </div>
    </div>
  );
}
