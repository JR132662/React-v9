"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CLASS_RULES, RULES_VERSION } from "../../../../convex/lib/onboarding";
import { Button } from "@/components/ui/button";

export function RulesStep({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const accept = useMutation(api.onboarding.acceptRules);
  const [agreed, setAgreed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  return (
    <div className="space-y-4">
      <ol className="list-decimal pl-5 space-y-2 text-sm">
        {CLASS_RULES.map((r) => <li key={r}>{r}</li>)}
      </ol>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        I have read and agree to these class rules.
      </label>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button
        disabled={!agreed}
        onClick={async () => {
          try {
            await accept({ workspaceId, rulesVersion: RULES_VERSION });
          } catch (err) {
            setError(err instanceof ConvexError ? String(err.data) : "Couldn't save. Try again.");
          }
        }}
      >
        Finish
      </Button>
    </div>
  );
}
