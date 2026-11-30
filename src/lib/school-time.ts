import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

export const FLORIDA_TIMEZONES = [
  { value: "America/New_York", label: "Eastern (most of Florida)" },
  { value: "America/Chicago", label: "Central (western Panhandle)" },
] as const;

export type FloridaTimezone = (typeof FLORIDA_TIMEZONES)[number]["value"];

/** "2027-01-15" + "09:00" in `tz` -> UTC epoch ms. Inputs match <input type="date"> and <input type="time">. */
export function wallTimeToUtcMs(date: string, time: string, tz: string): number {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!d || !t) throw new Error("Invalid date or time");
  const zoned = new TZDate(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]), tz);
  // TZDate rolls impossible dates over (2027-02-31 becomes March 3); reject those instead.
  if (Number.isNaN(zoned.getTime()) || format(zoned, "yyyy-MM-dd") !== date) throw new Error("Invalid date or time");
  return zoned.getTime();
}

export function formatInZone(ms: number, tz: string, pattern = "EEE, MMM d · h:mm a"): string {
  return format(new TZDate(ms, tz), pattern);
}

/** Value for an <input type="date"> showing `ms` in `tz`. */
export function dateInputValue(ms: number, tz: string): string {
  return format(new TZDate(ms, tz), "yyyy-MM-dd");
}
