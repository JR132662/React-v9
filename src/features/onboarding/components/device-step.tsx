"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";

type Status = "idle" | "asking" | "ready" | "denied";

export function DeviceStep({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const record = useMutation(api.onboarding.recordDeviceCheck);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const [status, setStatus] = React.useState<Status>("idle");
  const [hasMic, setHasMic] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const mountedRef = React.useRef(true);

  const stopStream = React.useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopStream();
    };
  }, [stopStream]);

  async function start() {
    setStatus("asking");
    setError(null);
    stopStream();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      setHasMic(stream.getAudioTracks().some((t) => t.readyState === "live"));
      if (videoRef.current) videoRef.current.srcObject = stream;
      setStatus("ready");
    } catch {
      if (mountedRef.current) setStatus("denied");
    }
  }

  async function confirm() {
    try {
      await record({ workspaceId, camera: true, microphone: hasMic });
      stopStream();
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : "Couldn't save. Try again.");
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Class is live on video. Let&apos;s make sure your camera and microphone work on this device.</p>
      <video ref={videoRef} autoPlay playsInline muted className="w-full max-w-sm aspect-video rounded-lg bg-muted object-cover" />
      {status === "denied" ? (
        <p className="text-sm text-destructive">
          We couldn&apos;t reach your camera or microphone. Allow access in your browser&apos;s site settings, then try again.
        </p>
      ) : null}
      {status === "ready" && !hasMic ? <p className="text-sm text-destructive">No microphone detected. Plug one in, then try again.</p> : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {status === "ready" && hasMic ? (
        <Button onClick={confirm}>I can see myself, continue</Button>
      ) : (
        <Button onClick={start} disabled={status === "asking"}>{status === "asking" ? "Waiting for permission…" : "Test camera and microphone"}</Button>
      )}
    </div>
  );
}
