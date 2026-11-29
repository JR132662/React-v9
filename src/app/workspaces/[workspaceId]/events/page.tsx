"use client";

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { useWorkspaceId } from "@/hooks/use-workspace-id";
import { useAutoTranslate } from "@/hooks/use-auto-translate";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";

import { useSearchParams, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

function formatDateTime(ms: number) {
  const d = new Date(ms);
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDateOnly(d: Date) {
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function parseTimeToHoursMinutes(time: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  if (!match) return null;
  return { h: Number(match[1]), m: Number(match[2]) };
}

function combineDateAndTime(date: Date, time: string): number | undefined {
  const parsed = parseTimeToHoursMinutes(time);
  if (!parsed) return undefined;

  const d = new Date(date);
  d.setHours(parsed.h, parsed.m, 0, 0);
  return d.getTime();
}

function CreateEventDialog({
  open,
  onOpenChange,
  workspaceId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
}) {
  const createEvent = useMutation(api.events.create);

  const tTitle = useAutoTranslate("Create event");
  const tName = useAutoTranslate("Event title");
  const tDesc = useAutoTranslate("Description");
  const tDate = useAutoTranslate("Date");
  const tStart = useAutoTranslate("Start time");
  const tEnd = useAutoTranslate("End time (optional)");
  const tLocation = useAutoTranslate("Location (optional)");
  const tLink = useAutoTranslate("Virtual link (optional)");
  const tCancel = useAutoTranslate("Cancel");
  const tCreate = useAutoTranslate("Create");

  const tPickDate = useAutoTranslate("Pick a date");
  const tErrPickDate = useAutoTranslate("Please pick a date.");
  const tErrStartFormat = useAutoTranslate("Start time must be in HH:MM format.");
  const tErrEndFormat = useAutoTranslate("End time must be in HH:MM format.");
  const tErrEndBeforeStart = useAutoTranslate("End time must be after the start time.");
  const tErrCreateFailed = useAutoTranslate("Could not create event. Please try again.");

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [virtualLink, setVirtualLink] = React.useState("");

  const [date, setDate] = React.useState<Date | undefined>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });

  const [startTime, setStartTime] = React.useState("18:00");
  const [endTime, setEndTime] = React.useState("");

  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // reset when opened
  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setTitle("");
    setDescription("");
    setLocation("");
    setVirtualLink("");
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    setDate(d);
    setStartTime("18:00");
    setEndTime("");
  }, [open]);

  const canSubmit = Boolean(title.trim()) && Boolean(date) && Boolean(parseTimeToHoursMinutes(startTime));

  async function onSubmit() {
    setError(null);

    if (!date) return setError(tErrPickDate);

    const startMs = combineDateAndTime(date, startTime);
    if (startMs === undefined) return setError(tErrStartFormat);

    let endMs: number | undefined = undefined;
    if (endTime.trim()) {
      const computed = combineDateAndTime(date, endTime);
      if (computed === undefined) return setError(tErrEndFormat);
      endMs = computed;
      if (endMs <= startMs) return setError(tErrEndBeforeStart);
    }

    setSubmitting(true);
    try {
      await createEvent({
        workspaceId,
        title: title.trim(),
        description: description.trim() || undefined,
        startTime: startMs,
        endTime: endMs,
        location: location.trim() || undefined,
        virtualLink: virtualLink.trim() || undefined,
      });
      onOpenChange(false);
    } catch {
      setError(tErrCreateFailed);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{tTitle}</DialogTitle>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label>{tName}</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sunday Service" />
          </div>

          <div className="grid gap-2">
            <Label>{tDesc}</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this event about?"
              rows={4}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>{tDate}</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="secondary" className="justify-start">
                    {date ? formatDateOnly(date) : tPickDate}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="p-2" align="start">
                  <Calendar mode="single" selected={date} onSelect={setDate} initialFocus />
                </PopoverContent>
              </Popover>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label>{tStart}</Label>
                <Input
                  type="time"
                  step={60}
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label>{tEnd}</Label>
                <Input
                  type="time"
                  step={60}
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>{tLocation}</Label>
              <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Sanctuary" />
            </div>
            <div className="grid gap-2">
              <Label>{tLink}</Label>
              <Input value={virtualLink} onChange={(e) => setVirtualLink(e.target.value)} placeholder="https://..." />
            </div>
          </div>

          {error ? <div className="text-sm text-destructive">{error}</div> : null}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={submitting}>
            {tCancel}
          </Button>
          <Button onClick={onSubmit} disabled={!canSubmit || submitting}>
            {tCreate}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function EventsPage() {
  const workspaceId = useWorkspaceId();
  const searchParams = useSearchParams();
  const router = useRouter();

  const title = useAutoTranslate("Events");
  const subtitle = useAutoTranslate("Church calendar, upcoming services, and group meetups.");
  const createLabel = useAutoTranslate("Create event");
  const emptyLabel = useAutoTranslate("No events yet.");

  const events = useQuery(api.events.listByWorkspace, { workspaceId });

  const [createOpen, setCreateOpen] = React.useState(false);

  const createParam = searchParams.get("create");
  const eventsBaseUrl = React.useMemo(() => {
    if (!workspaceId) return null;
    return `/workspaces/${workspaceId}/events`;
  }, [workspaceId]);

  // If someone lands on /events?create=1, open the dialog.
  React.useEffect(() => {
    if (createParam !== "1") return;
    setCreateOpen(true);
  }, [createParam]);

  function setCreateOpenAndCleanUrl(next: boolean) {
    setCreateOpen(next);

    if (!next && createParam === "1" && eventsBaseUrl) {
      router.replace(eventsBaseUrl);
    }
  }

  return (
    <div className="h-full flex flex-col">
      <div className="border-b border-border bg-background px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{title}</h1>
            <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
          </div>

          <Button variant="secondary" size="sm" onClick={() => setCreateOpen(true)} disabled={!workspaceId}>
            {createLabel}
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="space-y-3 max-w-3xl">
          {(events ?? []).length === 0 ? (
            <div className="text-sm text-muted-foreground">{emptyLabel}</div>
          ) : (
            (events ?? []).map((e) => (
              <Card key={e._id} className={cn("p-4 bg-card/60 border-border")}>
                <div className="min-w-0">
                  <div className="font-semibold truncate">{e.title}</div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {formatDateTime(e.startTime)}
                    {e.endTime ? ` – ${formatDateTime(e.endTime)}` : ""}
                  </div>
                  {e.location ? (
                    <div className="text-xs text-muted-foreground mt-1 truncate">Location: {e.location}</div>
                  ) : null}
                  {e.virtualLink ? (
                    <div className="text-xs text-muted-foreground mt-1 truncate">Link: {e.virtualLink}</div>
                  ) : null}
                  {e.description ? (
                    <div className="text-sm text-muted-foreground mt-2 whitespace-pre-wrap">{e.description}</div>
                  ) : null}
                </div>
              </Card>
            ))
          )}
        </div>
      </div>

      {workspaceId ? (
        <CreateEventDialog open={createOpen} onOpenChange={setCreateOpenAndCleanUrl} workspaceId={workspaceId} />
      ) : null}
    </div>
  );
}