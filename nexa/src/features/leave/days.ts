const MS_PER_DAY = 86_400_000;

/** The working week is Monday to Saturday: Sunday is never a leave day. */
export const isSunday = (d: Date): boolean => d.getUTCDay() === 0;

/** Company holidays as "YYYY-MM-DD" dates (the holiday list, national and company ones alike). */
export type HolidaySet = ReadonlySet<string>;

const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

/** A day that is not a leave day: a Sunday, or a company holiday (owner, 18 Dec 2026: leave on a holiday is not counted). */
export const isLeaveFreeDay = (d: Date, holidays?: HolidaySet): boolean => isSunday(d) || (!!holidays && holidays.has(isoDay(d)));

/**
 * Leave days in a request: every day from start to end, Monday to Saturday, without company holidays
 * (Sundays and holidays are skipped). A half-day request counts 0.5 on a leave day.
 * A request that falls only on Sundays and holidays counts 0, which callers must reject.
 * Without `holidays` only Sundays are skipped (a caller that has no holiday list yet).
 */
export function computeLeaveDays(start: Date, end: Date, halfDay: boolean, holidays?: HolidaySet): number {
  if (halfDay) return isLeaveFreeDay(start, holidays) ? 0 : 0.5;
  const s = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const e = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  const total = Math.floor((e - s) / MS_PER_DAY) + 1;
  if (total <= 0) return 0;
  let count = 0;
  for (let i = 0; i < Math.min(total, 1100); i++) {
    if (!isLeaveFreeDay(new Date(s + i * MS_PER_DAY), holidays)) count++;
  }
  return count;
}

/** The calendar years from the year of `start` to the year of `end` ("YYYY-MM-DD"), at most `max`; empty while either is not a date yet. */
export function holidayYears(start: string | undefined, end: string | undefined, max = 5): number[] {
  const a = Number(start?.slice(0, 4));
  const b = Number(end?.slice(0, 4));
  const ok = (y: number) => Number.isInteger(y) && y >= 2000 && y <= 2100;
  if (!ok(a)) return [];
  const last = ok(b) && b >= a ? Math.min(b, a + max - 1) : a;
  return Array.from({ length: last - a + 1 }, (_, i) => a + i);
}

export const SUNDAY_ONLY_MESSAGE = "วันอาทิตย์เป็นวันหยุด ไม่ต้องลา เลือกวันจันทร์ถึงเสาร์";
export const HOLIDAY_ONLY_MESSAGE = "วันที่เลือกเป็นวันอาทิตย์หรือวันหยุดบริษัท ไม่ต้องลา เลือกวันทำงาน";

/** Why a request with nothing to count is refused: only Sundays, or Sundays and holidays together. */
export function noLeaveDayMessage(start: Date, end: Date, holidays?: HolidaySet): string {
  if (!holidays || holidays.size === 0) return SUNDAY_ONLY_MESSAGE;
  const s = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const e = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  for (let d = s; d <= e && d - s < 1100 * MS_PER_DAY; d += MS_PER_DAY) {
    if (new Date(d).getUTCDay() !== 0) return HOLIDAY_ONLY_MESSAGE;
  }
  return SUNDAY_ONLY_MESSAGE;
}

/** Sick leave longer than this many days in one request needs a medical certificate (owner, 14 Nov 2026). */
export const MEDICAL_CERT_AFTER_DAYS = 2;

/**
 * The first this many sick-leave uses of a month need no medical certificate; the next one does
 * (owner, 28 Nov 2026 for the count, 1 Dec 2026: per month, not per year).
 */
export const SICK_USES_WITHOUT_CERT = 2;

/** First day of the month (inclusive) and of the next month (exclusive), in UTC; month 11 rolls into January of the next year. */
export function monthRangeUtc(year: number, month: number): { from: Date; to: Date } {
  return { from: new Date(Date.UTC(year, month, 1)), to: new Date(Date.UTC(year, month + 1, 1)) };
}

/** Every month (UTC) from the one `start` is in to the one `end` is in, oldest first. An end before the start counts as the start. */
export function monthsTouched(start: Date, end: Date): { year: number; month: number }[] {
  const last = end < start ? start : end;
  const out: { year: number; month: number }[] = [];
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  const endKey = last.getUTCFullYear() * 12 + last.getUTCMonth();
  // A leave never runs for years; the cap only stops a bad date from looping.
  while (y * 12 + m <= endKey && out.length < 36) {
    out.push({ year: y, month: m });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  return out;
}

/**
 * The stretch of time to read existing requests from for a new leave: the first day of the first month it runs through
 * (inclusive) up to the first day of the month after the last one (exclusive). Existing requests that overlap it are the
 * only ones that can count.
 */
export function sickWindow(start: Date, end: Date): { from: Date; to: Date } {
  const months = monthsTouched(start, end);
  const first = months[0]!;
  const last = months[months.length - 1]!;
  return { from: monthRangeUtc(first.year, first.month).from, to: monthRangeUtc(last.year, last.month).to };
}

/**
 * The dates a form's start and end ("YYYY-MM-DD") stand for. An empty or unreadable start means the month of `now`
 * (leave dates are UTC calendar dates, `now` is the person's own clock, so each is read the way it is stored);
 * an empty or unreadable end, or one before the start, means the start.
 */
export function sickCountRange(start: string | undefined, end: string | undefined, now: Date): { start: Date; end: Date } {
  const s = start ? new Date(start) : null;
  const from = s && !Number.isNaN(s.getTime()) ? s : new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
  const e = end ? new Date(end) : null;
  const to = e && !Number.isNaN(e.getTime()) && e >= from ? e : from;
  return { start: from, end: to };
}

/**
 * How many times the person has used sick leave in one month: requests that are waiting or approved (a rejected or
 * cancelled request is not a use), counted per request whatever its length. A request counts in every month it runs
 * through (month by month, owner 1 Dec 2026); without an end date it counts in the month it starts. A waiting
 * request counts so that sending several at once cannot get around the rule.
 * @param month 0 to 11, as in Date.getUTCMonth()
 */
export function countSickUses(
  requests: readonly { type: string; status: string; startDate: Date | string; endDate?: Date | string | null }[],
  year: number,
  month: number,
): number {
  const { from, to } = monthRangeUtc(year, month);
  return requests.filter((r) => {
    if (r.type !== "SICK" || (r.status !== "PENDING" && r.status !== "APPROVED")) return false;
    const s = new Date(r.startDate);
    const e = r.endDate ? new Date(r.endDate) : s;
    return s < to && e >= from;
  }).length;
}

/**
 * The prior sick-leave uses that count against a new request running from `start` to `end`: the highest monthly count
 * among the months it runs through, because the certificate is asked for as soon as any one of them already has 2 uses.
 */
export function sickUsesBefore(
  requests: readonly { type: string; status: string; startDate: Date | string; endDate?: Date | string | null }[],
  start: Date,
  end: Date,
): number {
  return Math.max(0, ...monthsTouched(start, end).map(({ year, month }) => countSickUses(requests, year, month)));
}

/**
 * Whether this request has to carry a medical certificate before it can be sent. Either rule asks for one:
 * the request is sick leave of more than {@link MEDICAL_CERT_AFTER_DAYS} days (hourly sick leave is within one day, so
 * this part never applies to it), or it is the {@link SICK_USES_WITHOUT_CERT}+1 th use of sick leave this month or later.
 * @param priorSickUses sick-leave uses already made in the months the leave runs through (sickUsesBefore), not counting this request
 */
export function needsMedicalCertificate(type: string, unit: string | undefined, days: number | null, priorSickUses = 0): boolean {
  if (type !== "SICK") return false;
  if (priorSickUses >= SICK_USES_WITHOUT_CERT) return true;
  return unit !== "HOUR" && days != null && days > MEDICAL_CERT_AFTER_DAYS;
}

export const MEDICAL_CERT_MESSAGE = `ลาป่วยเกิน ${MEDICAL_CERT_AFTER_DAYS} วัน ต้องแนบใบรับรองแพทย์ก่อนส่งคำขอ`;
export const MEDICAL_CERT_NTH_MESSAGE = `ลาป่วยครั้งที่ ${SICK_USES_WITHOUT_CERT + 1} ขึ้นไปในเดือนเดียวกัน ต้องแนบใบรับรองแพทย์ก่อนส่งคำขอ`;

/** The message that says why the certificate is needed: the monthly count when it applies, else the length of the request. */
export function medicalCertMessage(priorSickUses: number): string {
  return priorSickUses >= SICK_USES_WITHOUT_CERT ? MEDICAL_CERT_NTH_MESSAGE : MEDICAL_CERT_MESSAGE;
}

/** Paid leave types deduct from the annual balance; UNPAID/OTHER do not. */
export function deductsBalance(type: string): boolean {
  return type === "ANNUAL" || type === "SICK" || type === "PERSONAL";
}

/** Leave types with an HR-configurable annual quota (see Company.leaveQuota* fields). */
export const PAID_LEAVE_TYPES = ["ANNUAL", "SICK", "PERSONAL"] as const;

/** Leave types that can be requested by the hour instead of by the day. */
export const HOURLY_LEAVE_TYPES = ["SICK", "PERSONAL"] as const;

/**
 * Whether this person may take this leave type by the hour.
 *
 * Sick and personal leave by the hour come out of the quota. Unpaid leave by
 * the hour has no quota and is open to everyone (owner's call, 2026-11-12):
 * payroll takes the hours off at the hourly value of the person's pay (see
 * payroll/service.ts unpaidHourRate).
 *
 * @param type The leave type.
 */
export function canTakeHourly(type: string): boolean {
  return (HOURLY_LEAVE_TYPES as readonly string[]).includes(type) || type === "UNPAID";
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutes since midnight for an "HH:mm" string — throws if malformed. */
function parseTimeToMinutes(time: string): number {
  const match = TIME_RE.exec(time);
  if (!match) throw new Error(`Invalid time "${time}"`);
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Leave days of a request that fall inside a payroll period, Sundays skipped
 * the same way computeLeaveDays counts them.
 *
 * @param start First day of the request.
 * @param end Last day of the request.
 * @param from First day of the period.
 * @param toExclusive The day after the period.
 * @returns Working days (Mon-Sat) of the request inside the period.
 */
export function leaveDaysWithin(start: Date, end: Date, from: Date, toExclusive: Date, holidays?: HolidaySet): number {
  const clipStart = start < from ? from : start;
  const lastInPeriod = new Date(toExclusive.getTime() - MS_PER_DAY);
  const clipEnd = end > lastInPeriod ? lastInPeriod : end;
  if (clipEnd < clipStart) return 0;
  return computeLeaveDays(clipStart, clipEnd, false, holidays);
}

/**
 * The leave days of an approved request that belong to a payroll period. A request inside the period is its stored
 * `days`. One that crosses the period's edge is counted again for the part inside, skipping the holidays the request
 * itself skipped (`skippedHolidays`, saved when it was made; empty for older requests whose stored days still include
 * holidays), so both halves add up to the stored days whatever happens to the holiday list afterwards.
 */
export function leaveDaysInPeriod(
  r: { startDate: Date; endDate: Date; days: number; skippedHolidays?: readonly string[] },
  from: Date,
  toExclusive: Date,
): number {
  if (r.startDate >= from && r.endDate < toExclusive) return r.days;
  const skipped = r.skippedHolidays && r.skippedHolidays.length > 0 ? new Set(r.skippedHolidays) : undefined;
  return leaveDaysWithin(r.startDate, r.endDate, from, toExclusive, skipped);
}

/** Whether two same-day "HH:mm" ranges share any minute (touching ends do not count). */
export function timeRangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return parseTimeToMinutes(aStart) < parseTimeToMinutes(bEnd) && parseTimeToMinutes(bStart) < parseTimeToMinutes(aEnd);
}

/** Hours between two "HH:mm" wall-clock times on the same day (e.g. "09:00"→"11:30" = 2.5). */
export function computeLeaveHours(startTime: string, endTime: string): number {
  const minutes = parseTimeToMinutes(endTime) - parseTimeToMinutes(startTime);
  return Math.round((minutes / 60) * 100) / 100;
}

/**
 * `startTime` plus a whole number of hours, as "HH:mm" — used by the leave
 * form's single "ลา N ชั่วโมง" picker to derive `endTime` from `startTime`
 * without a second time picker. Clamped to 23:59 rather than wrapping past
 * midnight: a leave request never spans into the next day (see the
 * same-day refine in schema.ts).
 */
export function addHoursToTime(startTime: string, hours: number): string {
  const minutes = Math.min(23 * 60 + 59, parseTimeToMinutes(startTime) + Math.round(hours * 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
