/**
 * Safe parsing for X account creation dates.
 *
 * TwitterAPI.io documentation (checked 2026-12-05) says the format depends
 * on the endpoint:
 * - /twitter/user/info returns ISO 8601, e.g. "2007-12-19T20:20:32.000000Z"
 * - user objects inside tweets use the classic X format,
 *   e.g. "Wed Dec 19 20:20:32 +0000 2007"
 *
 * We support exactly those two documented formats. Anything else returns
 * null, and the caller must treat the age check as "Unable to Verify" —
 * never guess a date, and never mark the check passed or failed.
 */

const MONTHS: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};

// ISO 8601 with a time and an explicit timezone (Z or ±HH:MM / ±HHMM).
const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

// Classic X format: "Wed Dec 19 20:20:32 +0000 2007"
const CLASSIC_PATTERN =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}) (\d{2}):(\d{2}):(\d{2}) ([+-]\d{4}) (\d{4})$/;

function isRealUtcDate(
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): boolean {
  if (monthIndex < 0 || monthIndex > 11) return false;
  if (day < 1 || day > 31) return false;
  if (hour > 23 || minute > 59 || second > 60) return false;
  const probe = new Date(Date.UTC(year, monthIndex, day));
  // Rejects impossible dates such as 30 February, which would roll over.
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === monthIndex &&
    probe.getUTCDate() === day
  );
}

function offsetMinutes(offset: string): number | null {
  if (offset === "Z") return 0;
  const match = /^([+-])(\d{2}):?(\d{2})$/.exec(offset);
  if (!match) return null;
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 14 || minutes > 59) return null;
  const total = hours * 60 + minutes;
  return match[1] === "-" ? -total : total;
}

/**
 * Parse a documented X `createdAt` value.
 * Returns a Date, or null when the value is missing, not a string,
 * in an unknown format, or an impossible calendar date.
 */
export function parseXCreatedAt(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;

  const iso = ISO_PATTERN.exec(text);
  if (iso) {
    const [, y, mo, d, h, mi, s, fraction, offset] = iso;
    const year = Number(y);
    const monthIndex = Number(mo) - 1;
    const day = Number(d);
    if (!isRealUtcDate(year, monthIndex, day, Number(h), Number(mi), Number(s))) {
      return null;
    }
    const off = offsetMinutes(offset);
    if (off === null) return null;
    const millis = fraction
      ? Math.round(Number(`0${fraction}`) * 1000)
      : 0;
    const utcMs =
      Date.UTC(year, monthIndex, day, Number(h), Number(mi), Number(s), millis) -
      off * 60_000;
    const date = new Date(utcMs);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const classic = CLASSIC_PATTERN.exec(text);
  if (classic) {
    const [, weekdayName, monthName, d, h, mi, s, offset, y] = classic;
    const year = Number(y);
    const monthIndex = MONTHS[monthName];
    const day = Number(d);
    if (!isRealUtcDate(year, monthIndex, day, Number(h), Number(mi), Number(s))) {
      return null;
    }
    // The written weekday must match the written calendar date.
    const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    if (weekdays[new Date(Date.UTC(year, monthIndex, day)).getUTCDay()] !== weekdayName) {
      return null;
    }
    const off = offsetMinutes(offset);
    if (off === null) return null;
    const utcMs =
      Date.UTC(year, monthIndex, day, Number(h), Number(mi), Number(s)) -
      off * 60_000;
    const date = new Date(utcMs);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  return null;
}

export type AgeCheckResult =
  | { outcome: "passed"; ageDays: number }
  | { outcome: "failed"; ageDays: number }
  | { outcome: "unable_to_verify"; ageDays: null };

/**
 * UTC-safe age check. An unparseable or future creation date is
 * "unable_to_verify", never a pass and never a fail.
 */
export function checkAccountAge(
  createdAtValue: unknown,
  minimumAgeDays: number,
  now: Date = new Date(),
): AgeCheckResult {
  const createdAt = parseXCreatedAt(createdAtValue);
  if (!createdAt) return { outcome: "unable_to_verify", ageDays: null };

  const ageMs = now.getTime() - createdAt.getTime();
  if (ageMs < 0) return { outcome: "unable_to_verify", ageDays: null };

  const ageDays = Math.floor(ageMs / 86_400_000);
  return ageMs >= minimumAgeDays * 86_400_000
    ? { outcome: "passed", ageDays }
    : { outcome: "failed", ageDays };
}
