export type InstructorLicense = {
  diLicenseNumber: string;
  diLicenseExpiresAt: number;
  divisionNotifiedAt?: number;
};

/** Whether an instructor may teach a session at `atMs`: a DI license on file, not
 *  expired by then, and the Division told the school employs them (Rule 5N-1.138(3)). */
export function instructorEligibility(profile: InstructorLicense | null, atMs: number): { ok: boolean; reasons: string[] } {
  if (!profile) return { ok: false, reasons: ["No instructor profile on file"] };
  const reasons: string[] = [];
  if (!profile.diLicenseNumber.trim()) reasons.push("Missing DI license number");
  if (profile.diLicenseExpiresAt <= atMs) reasons.push("DI license expired before this session");
  if (!profile.divisionNotifiedAt) {
    reasons.push("Division not yet notified that the school employs this instructor (Rule 5N-1.138(3))");
  }
  return { ok: reasons.length === 0, reasons };
}
