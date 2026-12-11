/**
 * Pure rule for annual leave by years of service (no imports; checked by
 * `node --experimental-strip-types scripts/check-leave-tenure.mjs`).
 *
 * HR's rule (11 Dec 2026): under 1 full year 0 days, 1 year 6 days, 2 years 7 days, 3 years or more 10 days.
 * Years count from each person's own hire date, and on the anniversary the person gets the whole new amount at once
 * (no pro-rating). It applies from 2027 on; earlier years keep what HR set.
 *
 * Dates are Bangkok calendar dates held as UTC midnight (`bangkokParts(d).dateUTC`), compared by UTC year, month, day.
 */

export const TENURE_RULE_FROM_YEAR = 2027;

/** Completed years of service for a rule band: index 0 is under 1 year, the last is 3 years or more. */
export const TENURE_DAYS = [0, 6, 7, 10] as const;

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Full years between the hire date and `on` (negative before the hire date). */
export function completedYears(hireDate: Date, on: Date): number {
  let years = on.getUTCFullYear() - hireDate.getUTCFullYear();
  const month = on.getUTCMonth() - hireDate.getUTCMonth();
  const day = on.getUTCDate() - hireDate.getUTCDate();
  if (month < 0 || (month === 0 && day < 0)) years--;
  return years;
}

/** Annual leave days for a number of completed years. */
export function annualDaysForYears(years: number): number {
  if (years < 1) return TENURE_DAYS[0];
  return TENURE_DAYS[Math.min(years, TENURE_DAYS.length - 1)];
}

/** Days on `on` for someone hired on `hireDate`, or null when the hire date is unknown. */
export function annualDaysByTenure(hireDate: Date | null, on: Date): number | null {
  if (!hireDate || Number.isNaN(hireDate.getTime())) return null;
  return annualDaysForYears(completedYears(hireDate, on));
}

/** The next anniversary that raises the days (null once the person is at the top band). */
export function nextTenureChange(hireDate: Date, on: Date): { date: Date; years: number; days: number } | null {
  const done = Math.max(0, completedYears(hireDate, on));
  if (done >= TENURE_DAYS.length - 1) return null;
  const years = done + 1;
  return {
    date: new Date(Date.UTC(hireDate.getUTCFullYear() + years, hireDate.getUTCMonth(), hireDate.getUTCDate())),
    years,
    days: annualDaysForYears(years),
  };
}

/** The date a year's entitlement is judged on: today, kept inside that year (a preview in December shows 1 January). */
export function asOfForYear(year: number, today: Date): Date {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year, 11, 31);
  return new Date(Math.min(Math.max(today.getTime(), start), end));
}

export interface TenureRowInput {
  year: number;
  asOf: Date;
  hireDate: Date | null;
  isDaily: boolean;
  /** HR set this person's number by hand for this year: the rule never overwrites it. */
  manual: boolean;
  row: { totalDays: number; usedDays: number; carriedDays: number } | null;
}

export type TenureSkip = "before_rule_year" | "daily" | "manual" | "no_hire_date" | "below_used";

export type TenureAction =
  | { kind: "create"; base: number; total: number }
  | { kind: "update"; base: number; total: number; from: number }
  | { kind: "same"; base: number }
  | { kind: "skip"; reason: TenureSkip };

/**
 * What to do with one person's annual row. The row keeps carried-over days on top of the rule's base. A row is never
 * cut below what the person already used, and a person with no row gets one even at 0 days (with no row the company
 * default would apply, which would hand someone under a year the full default).
 */
export function planTenureRow(i: TenureRowInput): TenureAction {
  if (i.year < TENURE_RULE_FROM_YEAR) return { kind: "skip", reason: "before_rule_year" };
  if (i.isDaily) return { kind: "skip", reason: "daily" };
  if (i.manual) return { kind: "skip", reason: "manual" };
  const base = annualDaysByTenure(i.hireDate, i.asOf);
  if (base === null) return { kind: "skip", reason: "no_hire_date" };
  const total = r1(base + (i.row?.carriedDays ?? 0));
  if (!i.row) return { kind: "create", base, total };
  if (Math.abs(i.row.totalDays - total) < 0.05) return { kind: "same", base };
  if (total < i.row.usedDays) return { kind: "skip", reason: "below_used" };
  return { kind: "update", base, total, from: i.row.totalDays };
}
