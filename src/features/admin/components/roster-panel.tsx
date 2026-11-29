"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { selectClass } from "./field";

export function RosterPanel({ workspaceId, cohortId, capacity }: { workspaceId: Id<"workspaces">; cohortId: Id<"cohorts">; capacity: number }) {
  const roster = useQuery(api.enrollments.listRoster, { cohortId });
  const members = useQuery(api.members.listByWorkspace, { workspaceId });
  const add = useMutation(api.enrollments.addStudent);
  const withdraw = useMutation(api.enrollments.withdraw);
  const [pick, setPick] = React.useState("");

  const enrolledIds = new Set((roster ?? []).map((r) => r.userId));
  const candidates = (members ?? []).filter(({ member }) => member.role === "student" && !enrolledIds.has(member.userId));

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Students</h2>
        <p className="text-sm tabular-nums">{roster?.length ?? 0} / {capacity}</p>
      </div>

      <div className="flex gap-2">
        <select aria-label="Student to add" className={selectClass} value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Add a student…</option>
          {candidates.map(({ member, user }) => (
            <option key={member._id} value={member.userId}>{user.name ?? member.userId}</option>
          ))}
        </select>
        <Button
          disabled={!pick}
          onClick={async () => {
            try {
              await add({ cohortId, userId: pick as Id<"users"> });
              toast.success("Student added");
              setPick("");
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        >
          Add
        </Button>
      </div>

      {roster === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : roster.length === 0 ? (
        <p className="text-sm text-muted-foreground">No students enrolled yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {roster.map((r) => (
            <li key={r.enrollmentId} className="p-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{r.name ?? "Unnamed"}</p>
                <p className="text-xs text-muted-foreground truncate">{r.email}</p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  if (!window.confirm(`Withdraw ${r.name ?? "this student"} from the class?`)) return;
                  try {
                    await withdraw({ cohortId, userId: r.userId });
                    toast.success("Student withdrawn");
                  } catch (err) {
                    toast.error((err as Error).message);
                  }
                }}
              >
                Withdraw
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
