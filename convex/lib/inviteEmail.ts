function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function inviteLink(token: string): string {
  const base = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
  if (!base) throw new Error("SITE_URL is not set in the Convex environment");
  return `${base}/invite/${token}`;
}

export type InviteEmailResult = { status: "sent" | "failed" | "not_configured"; error?: string };

/** Sends the invite through Resend. Never throws for delivery problems; returns a status to record. */
export async function sendInviteEmail(input: {
  to: string;
  name: string;
  cohortName: string;
  startDate: number;
  timezone: string;
  link: string;
}): Promise<InviteEmailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return { status: "not_configured", error: "Set RESEND_API_KEY and EMAIL_FROM in the Convex environment" };

  const date = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: input.timezone }).format(input.startDate);
  const first = input.name.split(/\s+/)[0] ?? input.name;
  const subject = `You're enrolled: ${input.cohortName} at Sunshine Security School`;
  const text = `Hi ${first},\n\nYou're enrolled in ${input.cohortName}, starting ${date}.\n\nSet up your student account here (link valid for 30 days):\n${input.link}\n\nYou'll need a U.S. government photo ID, a webcam and a microphone.\n\nSunshine Security School`;
  const html = `<p>Hi ${esc(first)},</p><p>You're enrolled in <strong>${esc(input.cohortName)}</strong>, starting ${esc(date)}.</p><p><a href="${esc(input.link)}">Set up your student account</a> (link valid for 30 days):<br>${esc(input.link)}</p><p>You'll need a U.S. government photo ID, a webcam and a microphone.</p><p>Sunshine Security School</p>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [input.to], subject, text, html }),
    });
    if (!res.ok) return { status: "failed", error: `Resend ${res.status}: ${(await res.text()).slice(0, 200)}` };
    return { status: "sent" };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : "Network error" };
  }
}
