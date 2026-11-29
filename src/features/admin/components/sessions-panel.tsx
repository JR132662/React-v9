"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { CURRICULUM } from "../../../../convex/lib/curriculum";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatInZone, wallTimeToUtcMs } from "@/lib/school-time";
import { Field, selectClass } from "./field";

type SessionRow = Doc<"sessions"> & { instructorName: string | null };

export function SessionsPanel({
  workspaceId,
  cohortId,
  sessions,
  tz,
}: {
  workspaceId: Id<"workspaces">;
  cohortId: Id<"cohorts">;
  sessions: SessionRow[];
  tz: string;
}) {
  const instructors = useQuery(api.instructors.list, { workspaceId });
  const create = useMutation(api.sessions.create);
  const cancel = useMutation(api.sessions.cancel);
  const [kind, setKind] = React.useState<"lecture" | "exam">("lecture");
  const [modules, setModules] = React.useState<number[]>([]);
  const [pending, setPending] = React.useState(false);

  const toggle = (n: number) => setModules((m) => (m.includes(n) ? m.filter((x) => x !== n) : [...m, n]));

  async function onAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    setPending(true);
    try {
      await create({
        workspaceId,
        cohortId,
        kind,
        startsAt: wallTimeToUtcMs(text("date"), text("start"), tz),
        endsAt: wallTimeToUtcMs(text("date"), text("end"), tz),
        moduleNumbers: kind === "lecture" ? modules : [],
        instructorUserId: text("instructor") as Id<"users">,
      });
      toast.success("Session added");
      setModules([]);
      form.reset();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  const sorted = [...sessions].sort((a, b) => a.startsAt - b.startsAt);

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Sessions</h2>
      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">No sessions yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {sorted.map((s) => (
            <li key={s._id} className={`p-3 flex items-start justify-between gap-4 ${s.status === "cancelled" ? "opacity-50 line-through" : ""}`}>
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {formatInZone(s.startsAt, tz, "EEE, MMM d · h:mm a")} to {formatInZone(s.endsAt, tz, "h:mm a")}
                </p>
                <p className="text-sm text-muted-foreground">
                  {s.kind === "exam" ? "Final exam" : s.moduleNumbers.map((n) => `${n}. ${CURRICULUM[n - 1].title}`).join(" · ")}
                  {s.instructorName ? ` · ${s.instructorName}` : ""}
                </p>
              </div>
              {s.status !== "cancelled" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    if (!window.confirm("Cancel this session?")) return;
                    try {
                      await cancel({ sessionId: s._id });
                      toast.success("Session cancelled");
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                >
                  Cancel
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={onAdd} className="rounded-lg border p-4 space-y-4">
        <p className="font-medium">Add a session</p>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field id="kind" label="Type">
            <select id="kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as "lecture" | "exam")}>
              <option value="lecture">Lecture</option>
              <option value="exam">Final exam</option>
            </select>
          </Field>
          <Field id="date" label="Date">
            <Input id="date" name="date" type="date" required />
          </Field>
          <Field id="start" label="Starts">
            <Input id="start" name="start" type="time" required />
          </Field>
          <Field id="end" label="Ends">
            <Input id="end" name="end" type="time" required />
          </Field>
        </div>
        <Field id="instructor" label="Instructor">
          <select id="instructor" name="instructor" className={selectClass} required defaultValue="">
            <option value="" disabled>Choose…</option>
            {(instructors ?? []).map((i) => (
              <option key={i.userId} value={i.userId} disabled={!i.eligibleNow.ok}>
                {i.name ?? i.email}{i.eligibleNow.ok ? "" : " (not eligible)"}
              </option>
            ))}
          </select>
        </Field>
        {kind === "lecture" ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Curriculum modules covered</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {CURRICULUM.map((m) => (
                <label key={m.number} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={modules.includes(m.number)} onChange={() => toggle(m.number)} />
                  {m.number}. {m.title} <span className="text-muted-foreground">({m.hours} h)</span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add session"}</Button>
      </form>
    </div>
  );
}
