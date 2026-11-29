"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatInZone, wallTimeToUtcMs } from "@/lib/school-time";
import { Field } from "./field";

export function CohortsPanel({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const cohorts = useQuery(api.cohorts.list, { workspaceId });
  const tz = useQuery(api.school.getTimezone, { workspaceId }) ?? "America/New_York";
  const create = useMutation(api.cohorts.create);
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  async function onCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    setPending(true);
    try {
      await create({
        workspaceId,
        name: text("name"),
        startDate: wallTimeToUtcMs(text("start"), "00:00", tz),
        endDate: wallTimeToUtcMs(text("end"), "23:59", tz),
        capacity: Number(text("capacity")),
      });
      toast.success("Class created");
      setOpen(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Classes</h2>
        <Button onClick={() => setOpen(true)}>New class</Button>
      </div>

      {cohorts === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : cohorts.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">No classes yet. Create your first Class D class.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {cohorts.map((c) => (
            <li key={c._id}>
              <Link href={`/workspaces/${workspaceId}/admin/cohorts/${c._id}`} className="p-4 flex items-center justify-between gap-4 hover:bg-accent/40">
                <div>
                  <p className="font-medium">{c.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatInZone(c.startDate, tz, "MMM d")} to {formatInZone(c.endDate, tz, "MMM d, yyyy")} · {c.status.replace("_", " ")}
                  </p>
                </div>
                <p className="text-sm tabular-nums whitespace-nowrap">{c.enrolled} / {c.capacity}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New class</DialogTitle>
          </DialogHeader>
          <form onSubmit={onCreate} className="space-y-4">
            <Field id="name" label="Name">
              <Input id="name" name="name" placeholder="Class D · January 2027" required />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="start" label="First day">
                <Input id="start" name="start" type="date" required />
              </Field>
              <Field id="end" label="Last day">
                <Input id="end" name="end" type="date" required />
              </Field>
            </div>
            <Field id="capacity" label="Seats">
              <Input id="capacity" name="capacity" type="number" min={1} max={100} defaultValue={40} required />
            </Field>
            <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create class"}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
