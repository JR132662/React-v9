"use client";

import * as React from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const errorText = (e: unknown) => (e instanceof ConvexError ? String(e.data) : (e as Error).message);

const EMAIL_LABEL: Record<string, string> = {
  queued: "Sending…",
  sent: "Email sent",
  failed: "Email failed",
  not_configured: "Email not set up, share the link",
};

export function InvitePanel({ cohortId }: { cohortId: Id<"cohorts"> }) {
  const invites = useQuery(api.invites.listForCohort, { cohortId });
  const create = useAction(api.invites.createManual);
  const resend = useAction(api.invites.resend);
  const revoke = useMutation(api.invites.revoke);
  const [lastLink, setLastLink] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function onInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setPending(true);
    try {
      const { link } = await create({ cohortId, name: String(f.get("name") ?? ""), email: String(f.get("email") ?? "") });
      setLastLink(link);
      toast.success("Invite created");
      form.reset();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setPending(false);
    }
  }

  const pendingInvites = (invites ?? []).filter((i) => i.status === "pending");

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Invite a student</h2>
      <form onSubmit={onInvite} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <Input name="name" placeholder="Full name" aria-label="Student name" required />
        <Input name="email" type="email" placeholder="Email" aria-label="Student email" required />
        <Button type="submit" disabled={pending}>{pending ? "Inviting…" : "Invite"}</Button>
      </form>

      {lastLink ? (
        <div className="rounded-md border p-3 text-sm space-y-2">
          <p className="font-medium">Invite link (one-time, 30 days)</p>
          <p className="break-all text-muted-foreground">{lastLink}</p>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(lastLink);
                toast.success("Copied");
              } catch {
                toast.error("Copy failed. Select the link and copy it manually.");
              }
            }}
          >
            Copy link
          </Button>
        </div>
      ) : null}

      {pendingInvites.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {pendingInvites.map((i) => (
            <li key={i._id} className="p-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{i.name}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {i.email} · {i.expired ? "Expired" : EMAIL_LABEL[i.emailStatus]}{i.source === "webhook" ? " · from website" : ""}
                </p>
              </div>
              <div className="flex gap-1 shrink-0">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    try {
                      const { link } = await resend({ inviteId: i._id });
                      setLastLink(link);
                      toast.success("New link sent");
                    } catch (err) {
                      toast.error(errorText(err));
                    }
                  }}
                >
                  Resend
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    if (!window.confirm(`Revoke ${i.name}'s invite? This frees their seat.`)) return;
                    try {
                      await revoke({ inviteId: i._id });
                      toast.success("Invite revoked");
                    } catch (err) {
                      toast.error(errorText(err));
                    }
                  }}
                >
                  Revoke
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
