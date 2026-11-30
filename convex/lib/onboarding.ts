/** Accepted IDs: U.S. state or federal photo ID (Rule 5N-1.140(1)(f)5). */
export const ID_TYPES = [
  { value: "fl_driver_license", label: "Florida driver license" },
  { value: "fl_id_card", label: "Florida ID card" },
  { value: "other_state_driver_license", label: "Other U.S. state driver license" },
  { value: "other_state_id_card", label: "Other U.S. state ID card" },
  { value: "us_passport", label: "U.S. passport" },
  { value: "us_passport_card", label: "U.S. passport card" },
  { value: "military_id", label: "U.S. military ID" },
  { value: "permanent_resident_card", label: "Permanent resident card" },
] as const;

export type IdType = (typeof ID_TYPES)[number]["value"];

/** Bump when CLASS_RULES changes; students re-accept. */
export const RULES_VERSION = "2026-11-30";

export const CLASS_RULES: readonly string[] = [
  "Keep your camera on and your face visible for the whole class.",
  "Use one device only. Signing in on a second device signs the first one out and alerts the instructor.",
  "Answer the attendance check-in that appears at least every 2 hours. Missing it and the retry 5 minutes later marks you absent.",
  "Classes are taught live by a licensed instructor and are recorded for make-up lessons and state audits.",
  "Your instructor will compare your photo ID with your camera before you get credit.",
  "During the final exam, no notes, other people, other apps or AI tools.",
  "The school keeps your training records for at least 2 years, as Florida requires.",
];

export type OnboardingState = {
  legalName?: string;
  phone?: string;
  idSubmittedAt?: number;
  deviceCheckedAt?: number;
  rulesVersion?: string;
};

export function onboardingSteps(p: OnboardingState | null) {
  const profile = Boolean(p?.legalName && p?.phone);
  const id = Boolean(p?.idSubmittedAt);
  const device = Boolean(p?.deviceCheckedAt);
  const rules = p?.rulesVersion === RULES_VERSION;
  return { profile, id, device, rules, complete: profile && id && device && rules };
}

/** "(407) 555-0100" for 10-digit US numbers (optional leading 1); otherwise null. */
export function normalizeUsPhone(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) return null;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}
