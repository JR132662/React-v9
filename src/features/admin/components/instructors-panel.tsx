"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CheckCircle2, AlertTriangle, FileText } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dateInputValue, formatInZone, wallTimeToUtcMs } from "@/lib/school-time";
import { Field, selectClass } from "./field";

type Editing = { isNew: boolean; userId: Id<"users"> | ""; diLicenseNumber: string; expires: string; notified: string; qualifications: string };
const blank: Editing = { isNew: true, userId: "", diLicenseNumber: "", expires: "", notified: "", qualifications: "" };

export function InstructorsPanel({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const instructors = useQuery(api.instructors.list, { workspaceId });
  const members = useQuery(api.members.listByWorkspace, { workspaceId });
  const tz = useQuery(api.school.getTimezone, { workspaceId }) ?? "America/New_York";
  const upsert = useMutation(api.instructors.upsertProfile);
  const uploadUrl = useMutation(api.instructors.generateLicenseUploadUrl);

  const [editing, setEditing] = React.useState<Editing | null>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [pending, setPending] = React.useState(false);

  function openEditor(next: Editing) {
    setFile(null);
    setEditing(next);
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || !editing.userId) return;
    setPending(true);
    try {
      let licenseCopyId: Id<"_storage"> | undefined;
      if (file) {
        const url = await uploadUrl({ workspaceId });
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
        if (!res.ok) throw new Error("License copy upload failed");
        licenseCopyId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
      }
      await upsert({
        workspaceId,
        userId: editing.userId,
        diLicenseNumber: editing.diLicenseNumber,
        diLicenseExpiresAt: wallTimeToUtcMs(editing.expires, "23:59", tz),
        divisionNotifiedAt: editing.notified ? wallTimeToUtcMs(editing.notified, "12:00", tz) : undefined,
        qualifications: editing.qualifications || undefined,
        licenseCopyId,
      });
      toast.success("Instructor saved");
      setEditing(null);
      setFile(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">DI instructors</h2>
          <p className="text-sm text-muted-foreground">Only instructors with a current DI license and a Division notice on file can be scheduled.</p>
        </div>
        <Button onClick={() => openEditor({ ...blank })}>Add instructor</Button>
      </div>

      {instructors === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : instructors.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          No instructors yet. Have your instructor create an account and join the school, then add them here.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {instructors.map((i) => (
            <li key={i.userId} className="p-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="font-medium">{i.name ?? i.email ?? "Unnamed"}</p>
                <p className="text-sm text-muted-foreground">
                  DI {i.profile.diLicenseNumber} · expires {formatInZone(i.profile.diLicenseExpiresAt, tz, "MMM d, yyyy")}
                </p>
                {i.eligibleNow.ok ? (
                  <p className="text-sm text-emerald-600 flex items-center gap-1"><CheckCircle2 className="size-4" /> Can teach</p>
                ) : (
                  <p className="text-sm text-amber-600 flex items-center gap-1"><AlertTriangle className="size-4" /> {i.eligibleNow.reasons.join("; ")}</p>
                )}
                {i.licenseCopyUrl ? (
                  <a className="text-sm underline flex items-center gap-1" href={i.licenseCopyUrl} target="_blank" rel="noreferrer">
                    <FileText className="size-4" /> License copy
                  </a>
                ) : null}
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  openEditor({
                    isNew: false,
                    userId: i.userId,
                    diLicenseNumber: i.profile.diLicenseNumber,
                    expires: dateInputValue(i.profile.diLicenseExpiresAt, tz),
                    notified: i.profile.divisionNotifiedAt ? dateInputValue(i.profile.divisionNotifiedAt, tz) : "",
                    qualifications: i.profile.qualifications ?? "",
                  })
                }
              >
                Edit
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Instructor details</DialogTitle>
          </DialogHeader>
          {editing ? (
            <form onSubmit={onSave} className="space-y-4">
              <Field id="instructor-user" label="Person">
                <select
                  id="instructor-user"
                  className={selectClass}
                  value={editing.userId}
                  onChange={(e) => setEditing({ ...editing, userId: e.target.value as Id<"users"> })}
                  disabled={!editing.isNew}
                  required
                >
                  <option value="">Choose a school member…</option>
                  {(members ?? []).map(({ member, user }) => (
                    <option key={member._id} value={member.userId}>{user.name ?? member.userId}</option>
                  ))}
                </select>
              </Field>
              <Field id="di-number" label="DI license number">
                <Input id="di-number" value={editing.diLicenseNumber} onChange={(e) => setEditing({ ...editing, diLicenseNumber: e.target.value })} required />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="di-expires" label="License expires">
                  <Input id="di-expires" type="date" value={editing.expires} onChange={(e) => setEditing({ ...editing, expires: e.target.value })} required />
                </Field>
                <Field id="di-notified" label="Division notified on" hint="Rule 5N-1.138(3)">
                  <Input id="di-notified" type="date" value={editing.notified} onChange={(e) => setEditing({ ...editing, notified: e.target.value })} />
                </Field>
              </div>
              <Field id="di-qual" label="Qualifications (for the instructor file)">
                <Input id="di-qual" value={editing.qualifications} onChange={(e) => setEditing({ ...editing, qualifications: e.target.value })} placeholder="e.g. 3 yrs Class D, AS Criminal Justice" />
              </Field>
              <Field id="di-copy" label="License copy (PDF or photo)">
                <Input id="di-copy" type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </Field>
              <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save instructor"}</Button>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
