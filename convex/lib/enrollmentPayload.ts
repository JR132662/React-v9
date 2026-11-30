export type EnrollmentPayload = { orderId: string; cohortId: string; email: string; name: string; phone?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s && s.length <= max ? s : null;
}

/** Validates the JSON body the marketing site sends to POST /webhooks/enrollment. */
export function parseEnrollment(input: unknown): { ok: true; value: EnrollmentPayload } | { ok: false; error: string } {
  if (typeof input !== "object" || input === null) return { ok: false, error: "Body must be a JSON object" };
  const o = input as Record<string, unknown>;
  const orderId = str(o.orderId, 200);
  const cohortId = str(o.cohortId, 100);
  const name = str(o.name, 200);
  const emailRaw = str(o.email, 320);
  const email = emailRaw?.toLowerCase() ?? null;
  if (!orderId) return { ok: false, error: "orderId is required" };
  if (!cohortId) return { ok: false, error: "cohortId is required" };
  if (!email || !EMAIL_RE.test(email)) return { ok: false, error: "A valid email is required" };
  if (!name) return { ok: false, error: "name is required" };
  const phone = o.phone === undefined ? undefined : str(o.phone, 40) ?? undefined;
  return { ok: true, value: phone ? { orderId, cohortId, email, name, phone } : { orderId, cohortId, email, name } };
}
