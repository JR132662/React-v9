"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { ID_TYPES, type IdType } from "../../../../convex/lib/onboarding";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function IdStep({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const uploadUrl = useMutation(api.onboarding.generateUploadUrl);
  const submit = useMutation(api.onboarding.submitId);
  const [idType, setIdType] = React.useState<IdType>("fl_driver_license");
  const [idFile, setIdFile] = React.useState<File | null>(null);
  const [selfie, setSelfie] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function upload(file: File): Promise<Id<"_storage">> {
    const url = await uploadUrl({ workspaceId });
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
    if (!res.ok) throw new Error("Upload failed");
    return ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!idFile || !selfie) return;
    setPending(true);
    setError(null);
    try {
      const [idImageId, selfieImageId] = await Promise.all([upload(idFile), upload(selfie)]);
      await submit({ workspaceId, idType, idImageId, selfieImageId });
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : "Upload failed. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Florida requires your instructor to check a U.S. state or federal photo ID. Only school staff can see these photos.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="idType">Type of ID</Label>
        <select id="idType" className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={idType} onChange={(e) => setIdType(e.target.value as IdType)}>
          {ID_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="idPhoto">Photo of the front of your ID</Label>
        <Input id="idPhoto" type="file" accept="image/*" capture="environment" onChange={(e) => setIdFile(e.target.files?.[0] ?? null)} required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="selfie">A selfie (face clearly visible)</Label>
        <Input id="selfie" type="file" accept="image/*" capture="user" onChange={(e) => setSelfie(e.target.files?.[0] ?? null)} required />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={pending || !idFile || !selfie}>{pending ? "Uploading…" : "Upload and continue"}</Button>
    </form>
  );
}
