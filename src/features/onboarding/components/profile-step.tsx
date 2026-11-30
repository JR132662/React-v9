"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ProfileStep({ workspaceId, legalName, phone }: { workspaceId: Id<"workspaces">; legalName: string | null; phone: string | null }) {
  const save = useMutation(api.onboarding.saveProfile);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await save({ workspaceId, legalName: String(f.get("legalName") ?? ""), phone: String(f.get("phone") ?? "") });
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : "Couldn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="legalName">Full legal name (as on your ID)</Label>
        <Input id="legalName" name="legalName" autoComplete="name" defaultValue={legalName ?? ""} required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="phone">Mobile phone</Label>
        <Input id="phone" name="phone" type="tel" autoComplete="tel" inputMode="tel" defaultValue={phone ?? ""} required />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Continue"}</Button>
    </form>
  );
}
