"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { Check, Loader } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { ProfileStep } from "@/features/onboarding/components/profile-step";
import { IdStep } from "@/features/onboarding/components/id-step";
import { DeviceStep } from "@/features/onboarding/components/device-step";
import { RulesStep } from "@/features/onboarding/components/rules-step";

const STEPS = [
  { key: "profile", title: "Your details" },
  { key: "id", title: "Photo ID" },
  { key: "device", title: "Camera and mic" },
  { key: "rules", title: "Class rules" },
] as const;

export default function OnboardingPage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const next = useQuery(api.onboarding.nextStep, { workspaceId });
  // getMine throws for non-students, so only ask once we know this is a student.
  const mine = useQuery(api.onboarding.getMine, next === "onboarding" || next === "home" ? { workspaceId } : "skip");

  React.useEffect(() => {
    if (next === "home") router.replace(`/workspaces/${workspaceId}/home`);
    else if (next === "staff") router.replace(`/workspaces/${workspaceId}`);
  }, [next, router, workspaceId]);

  if (next === "none") {
    return <div className="h-full flex items-center justify-center text-sm text-muted-foreground">You&apos;re not enrolled in this school.</div>;
  }

  if (next !== "onboarding" || mine === undefined) {
    return <div className="h-full flex items-center justify-center"><Loader className="size-5 animate-spin text-muted-foreground" /></div>;
  }

  const current = STEPS.find((s) => !mine.steps[s.key])?.key ?? "rules";

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Get ready for class</h1>
          <p className="text-sm text-muted-foreground">About 5 minutes. You only do this once.</p>
        </div>
        <ol className="grid grid-cols-4 gap-2">
          {STEPS.map((s, i) => {
            const done = mine.steps[s.key];
            const active = s.key === current;
            return (
              <li key={s.key} className={`rounded-md border p-2 text-xs ${active ? "border-primary" : ""}`}>
                <span className="flex items-center gap-1 font-medium">
                  {done ? <Check className="size-3.5 text-emerald-600" /> : <span className="tabular-nums">{i + 1}.</span>} {s.title}
                </span>
              </li>
            );
          })}
        </ol>
        <section className="rounded-lg border p-5">
          {current === "profile" ? <ProfileStep workspaceId={workspaceId} legalName={mine.legalName} phone={mine.phone} /> : null}
          {current === "id" ? <IdStep workspaceId={workspaceId} /> : null}
          {current === "device" ? <DeviceStep workspaceId={workspaceId} /> : null}
          {current === "rules" ? <RulesStep workspaceId={workspaceId} /> : null}
        </section>
      </div>
    </div>
  );
}
