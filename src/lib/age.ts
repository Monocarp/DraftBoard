// Player ages, worked out from birth dates. Sources write ages differently
// (DraftBuzz as years.months, so "22.10" is 22 years 10 months, which a number
// column turns into 22.1; PFF as decimal years; the old ages table as
// years.months at its own date), so a birth date, when there is one, is the
// one reliable input. No Next.js imports here.

/** Draft day used once a class's draft has passed (late April). */
const DRAFT_MONTH = 3; // April, 0-based
const DRAFT_DAY = 25;
const YEAR_MS = 365.2425 * 24 * 60 * 60 * 1000;

/**
 * A birth date as stored on players.dob ("MM/DD/YYYY", "M/D/YYYY", or
 * "YYYY-MM-DD" with an optional time). Placeholders like "TBD", "0" or
 * "00:00:00" give null.
 */
export function parseBirthDate(dob: string | null | undefined): Date | null {
  const s = (dob ?? "").trim();
  let y: number, m: number, d: number;
  let match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (match) {
    [m, d, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/.exec(s))) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    return null;
  }
  if (y < 1970 || y > 2020 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 ? date : null; // rejects 02/31 and the like
}

/** "MM/DD/YYYY", the way players.dob stores birth dates. */
export function formatBirthDate(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(date.getUTCMonth() + 1)}/${p(date.getUTCDate())}/${date.getUTCFullYear()}`;
}

/** Ages are shown as of today, or as of draft day once the class has been drafted. */
export function ageReferenceDate(draftYear: number | null | undefined, today: Date = new Date()): Date {
  if (!draftYear) return today;
  const draftDay = new Date(Date.UTC(draftYear, DRAFT_MONTH, DRAFT_DAY));
  return today < draftDay ? today : draftDay;
}

/** Age in years on a date, to one decimal, rounded down (21.96 is 21.9). */
export function ageOn(birth: Date, on: Date): number {
  return Math.floor(((on.getTime() - birth.getTime()) / YEAR_MS) * 10) / 10;
}

/** The old ages table's age_final ("21.11" = 21 years 11 months; "TBD" = none) in decimal years. */
function legacyAge(raw: string | number | null | undefined): number | null {
  const m = /^(\d{2})(?:\.(\d{1,2}))?$/.exec(String(raw ?? "").trim());
  if (!m) return null;
  const months = m[2] ? Number(m[2]) : 0;
  return months < 12 ? Math.floor((Number(m[1]) + months / 12) * 10) / 10 : null;
}

/**
 * The age to show for a player: from the birth date when there is one, else the
 * stored age, else the old ages table's value.
 */
export function playerAge(
  p: { dob?: string | null; age?: number | string | null },
  draftYear: number | null | undefined,
  opts: { legacy?: string | number | null; today?: Date } = {},
): number | null {
  const birth = parseBirthDate(p.dob);
  if (birth) return ageOn(birth, ageReferenceDate(draftYear, opts.today));
  const stored = typeof p.age === "number" ? p.age : parseFloat(String(p.age ?? ""));
  if (Number.isFinite(stored) && stored > 15 && stored < 35) return stored;
  return legacyAge(opts.legacy);
}
