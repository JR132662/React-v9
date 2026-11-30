"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { ConvexError } from "convex/values";
import { Loader, ShieldCheck } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { SignInCard } from "@/features/auth/components/signin-card";
import { SignUpCard } from "@/features/auth/components/signup-card";
import type { SignInFlow } from "@/features/auth/types";
import { formatInZone } from "@/lib/school-time";
import { BRAND } from "@/lib/brand";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <div className="w-full max-w-md space-y-4">{children}</div>
    </div>
  );
}

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const preview = useQuery(api.invites.preview, { token });
  const { isAuthenticated, isLoading } = useConvexAuth();
  const accept = useMutation(api.invites.accept);
  const { signOut } = useAuthActions();
  const [flow, setFlow] = React.useState<SignInFlow>("SignUp");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  if (preview === undefined || isLoading) {
    return <Shell><Loader className="size-6 mx-auto animate-spin text-muted-foreground" /></Shell>;
  }

  if (preview.status === "invalid") {
    return (
      <Shell>
        <h1 className="text-2xl font-bold">This link isn&apos;t valid</h1>
        <p className="text-muted-foreground">It may have expired or been replaced by a newer email. Contact {BRAND.name} and we&apos;ll send a new one.</p>
      </Shell>
    );
  }

  if (preview.status === "accepted") {
    return (
      <Shell>
        <h1 className="text-2xl font-bold">You&apos;re already enrolled</h1>
        <Button asChild><Link href={`/workspaces/${preview.workspaceId}`}>Go to your class</Link></Button>
      </Shell>
    );
  }

  async function onJoin() {
    setPending(true);
    setError(null);
    try {
      const { workspaceId } = await accept({ token });
      router.replace(`/workspaces/${workspaceId}/onboarding`);
    } catch (e) {
      setError(e instanceof ConvexError ? String(e.data) : "Something went wrong. Try again.");
      setPending(false);
    }
  }

  return (
    <Shell>
      <div className="rounded-lg border p-5 space-y-1">
        <p className="text-sm text-muted-foreground flex items-center gap-1"><ShieldCheck className="size-4" /> {BRAND.name}</p>
        <h1 className="text-2xl font-bold">Welcome, {preview.firstName}</h1>
        <p>
          You&apos;re enrolled in <strong>{preview.cohortName}</strong>, {formatInZone(preview.startDate, preview.timezone, "MMM d")} to{" "}
          {formatInZone(preview.endDate, preview.timezone, "MMM d, yyyy")}.
        </p>
        <p className="text-sm text-muted-foreground">Use the email you enrolled with: {preview.emailHint}</p>
      </div>

      {isAuthenticated ? (
        <div className="space-y-3">
          <Button className="w-full" size="lg" onClick={onJoin} disabled={pending}>{pending ? "Joining…" : "Join my class"}</Button>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <button
            type="button"
            className="block mx-auto text-sm text-muted-foreground underline-offset-4 hover:underline"
            onClick={() => void signOut()}
          >
            Not you? Sign out
          </button>
        </div>
      ) : flow === "SignUp" ? (
        <SignUpCard setState={setFlow} redirectTo={`/invite/${token}`} />
      ) : (
        <SignInCard setState={setFlow} redirectTo={`/invite/${token}`} />
      )}
    </Shell>
  );
}
