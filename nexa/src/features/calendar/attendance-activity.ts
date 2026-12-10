/**
 * Who counts as "using the clock-in app" on a given day. Pure and import-free so it can be checked on its own
 * (`node --experimental-strip-types scripts/check-calendar-activity.mjs`).
 */

const DAY_MS = 86_400_000;

/** Same lookback as the attendance dashboard and the day panel. */
export const ACTIVITY_LOOKBACK_DAYS = 60;

/**
 * True when the person had a clock-in record on `dayMs` or in the ACTIVITY_LOOKBACK_DAYS before it. Someone who first scanned
 * after that day, or who had not scanned for longer than the lookback, has not started using the app yet, so a day with no
 * scan is not an absence for them. `recordDays` are the record dates as UTC-midnight milliseconds, in any order.
 */
export function usedClockInBy(dayMs: number, recordDays: readonly number[]): boolean {
  const from = dayMs - ACTIVITY_LOOKBACK_DAYS * DAY_MS;
  return recordDays.some((t) => t >= from && t <= dayMs);
}

/**
 * Whether a cell of the month calendar may show the "ลา" number taken from the approved leave list. A weekend or a company holiday
 * counts no absence, leave or lateness (the day panel says so), but a leave that runs over it is still a row of the leave list, so
 * drawing that row as "ลา 1" on a Saturday sent people into a panel with no leave in it.
 */
export function showsLeaveCount(isWeekend: boolean, isHoliday: boolean): boolean {
  return !isWeekend && !isHoliday;
}

/**
 * On a Saturday or a listed holiday, whether an approved whole-day leave counts as "on leave" that day. Only a leave that starts or
 * ends on the day does: a long leave that merely runs across it is not a leave day (none is charged), so counting it would show
 * "ลา" for everyone who is away that week. A leave filed for exactly that day still shows, so a wrongly listed holiday cannot hide it.
 * Dates are UTC-midnight milliseconds.
 */
export function leaveCountsOnSoftDay(startMs: number, endMs: number, dayMs: number): boolean {
  return startMs === dayMs || endMs === dayMs;
}
