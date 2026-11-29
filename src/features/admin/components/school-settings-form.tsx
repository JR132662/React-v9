"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FLORIDA_TIMEZONES, type FloridaTimezone, dateInputValue, wallTimeToUtcMs } from "@/lib/school-time";
import { Field, selectClass } from "./field";

export function SchoolSettingsForm({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const settings = useQuery(api.school.getSettings, { workspaceId });
  const save = useMutation(api.school.updateSettings);
  const [pending, setPending] = React.useState(false);

  if (settings === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const tz = settings.timezone;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const timezone = text("timezone") as FloridaTimezone;
    const line1 = text("line1");
    setPending(true);
    try {
      await save({
        workspaceId,
        dsLicenseNumber: text("dsLicenseNumber") || undefined,
        dsLicenseExpiresAt: text("dsLicenseExpiresAt") ? wallTimeToUtcMs(text("dsLicenseExpiresAt"), "23:59", timezone) : undefined,
        facilityAddress: line1
          ? { line1, line2: text("line2") || undefined, city: text("city"), state: "FL", zip: text("zip") }
          : undefined,
        timezone,
        locationMode: text("locationMode") === "licensed_address" ? "licensed_address" : "any_florida",
        retakeMaxAttempts: Number(text("retakeMaxAttempts")),
        retakeWaitHours: Number(text("retakeWaitHours")),
      });
      toast.success("School settings saved");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  const a = settings.facilityAddress;
  return (
    <form onSubmit={onSubmit} className="space-y-8 max-w-2xl">
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Class DS license</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="dsLicenseNumber" label="DS license number">
            <Input id="dsLicenseNumber" name="dsLicenseNumber" defaultValue={settings.dsLicenseNumber ?? ""} placeholder="DS…" />
          </Field>
          <Field id="dsLicenseExpiresAt" label="Expires on" hint="DS licenses renew every 2 years.">
            <Input
              id="dsLicenseExpiresAt"
              name="dsLicenseExpiresAt"
              type="date"
              defaultValue={settings.dsLicenseExpiresAt ? dateInputValue(settings.dsLicenseExpiresAt, tz) : ""}
            />
          </Field>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Licensed facility (Florida)</h2>
        <Field id="line1" label="Street address">
          <Input id="line1" name="line1" defaultValue={a?.line1 ?? ""} />
        </Field>
        <Field id="line2" label="Suite or unit (optional)">
          <Input id="line2" name="line2" defaultValue={a?.line2 ?? ""} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="city" label="City">
            <Input id="city" name="city" defaultValue={a?.city ?? ""} />
          </Field>
          <Field id="state" label="State">
            <Input id="state" value="FL" disabled />
          </Field>
          <Field id="zip" label="ZIP">
            <Input id="zip" name="zip" inputMode="numeric" defaultValue={a?.zip ?? ""} />
          </Field>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Class rules</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="timezone" label="School time zone">
            <select id="timezone" name="timezone" className={selectClass} defaultValue={settings.timezone}>
              {FLORIDA_TIMEZONES.map((z) => (
                <option key={z.value} value={z.value}>{z.label}</option>
              ))}
            </select>
          </Field>
          <Field id="locationMode" label="Instructors must teach from" hint="Pending the Division's answer on Rule 5N-1.140(1)(f)2.">
            <select id="locationMode" name="locationMode" className={selectClass} defaultValue={settings.locationMode}>
              <option value="any_florida">Any location in Florida</option>
              <option value="licensed_address">The licensed facility address</option>
            </select>
          </Field>
          <Field id="retakeMaxAttempts" label="Exam attempts allowed">
            <Input id="retakeMaxAttempts" name="retakeMaxAttempts" type="number" min={1} max={5} defaultValue={settings.retakeMaxAttempts} />
          </Field>
          <Field id="retakeWaitHours" label="Hours to wait before a retake">
            <Input id="retakeWaitHours" name="retakeWaitHours" type="number" min={0} max={720} defaultValue={settings.retakeWaitHours} />
          </Field>
        </div>
      </section>

      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save settings"}</Button>
    </form>
  );
}
