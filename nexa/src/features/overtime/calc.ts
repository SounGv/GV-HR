export const DEFAULT_MULTIPLIER = 1.5;
/** Working on a day off (a holiday or an off Saturday) is paid at double rate (the rate HR gave for this). */
export const DAY_OFF_MULTIPLIER = 2;

export const OT_DAY_TYPES = ["NORMAL", "DAY_OFF"] as const;
export type OtDayType = (typeof OT_DAY_TYPES)[number];

/** Pay multiplier for the kind of day an OT request is for. */
export const multiplierFor = (dayType: OtDayType): number => (dayType === "DAY_OFF" ? DAY_OFF_MULTIPLIER : DEFAULT_MULTIPLIER);

/**
 * Why a date counts as a day off, or null for an ordinary working day. Used by
 * the server to set the rate and by the request form to show it, so both agree.
 * A company holiday wins over Sunday so the reason names the holiday. An off
 * Saturday is not detected: the system does not know it yet, so the approver
 * corrects the day type when approving.
 *
 * @param date Calendar date as "YYYY-MM-DD".
 * @param holidays Company holidays; each `date` starts with "YYYY-MM-DD".
 */
export function dayOffReason(date: string, holidays: ReadonlyArray<{ date: string; name: string }> = []): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const holiday = holidays.find((h) => h.date.slice(0, 10) === date);
  if (holiday) return `เป็นวันหยุด “${holiday.name}”`;
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 0 ? "เป็นวันอาทิตย์" : null;
}

/** Below this, a clock-out a few minutes past shift end is just clock-skew
 * noise, not real overtime worth an approval record. Shared by the
 * attendance import's inline OT generation and the standalone attendance→OT
 * reconciliation pass. */
export const MIN_OT_MINUTES = 15;

/**
 * Minutes elapsed between the Bangkok midnight that begins `workDate` and
 * `clockOutAt` (a real UTC instant) — correctly handles a clock-out that
 * lands on the calendar day AFTER workDate (an overnight shift). A plain
 * "minutes since midnight of clockOutAt's own day" calculation wraps back to
 * a small number for an after-midnight clock-out (e.g. 00:20 → 20), which
 * then computes as far *less* than the shift end instead of hours past it,
 * silently dropping real overtime instead of crediting it.
 * `workDate` must be UTC midnight of the Bangkok calendar date (see
 * lib/datetime.ts's bangkokParts.dateUTC) — Bangkok is UTC+7 with no DST.
 */
export function minutesSinceWorkDateStart(clockOutAt: Date, workDate: Date): number {
  const bangkokMidnightUtcMs = workDate.getTime() - 7 * 60 * 60 * 1000;
  return Math.round((clockOutAt.getTime() - bangkokMidnightUtcMs) / 60000);
}

export function parseHM(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/**
 * On a normal working day, overtime is time outside the shift: before it
 * starts or after it ends. A request that overlaps the shift is really a
 * worked day (or a missed scan), already paid as normal time.
 *
 * @param start OT start, "HH:mm".
 * @param end OT end, "HH:mm".
 * @param shift The day's shift in minutes since midnight.
 * @param nextShift The shift assigned on the day after, if any. The part of an overnight OT after midnight
 *   must end by the time it starts.
 * @returns A message saying what is allowed, or null when the request is fine.
 *   An overnight shift (end at or before start) is not checked. For OT that
 *   runs past midnight (end at or before start), the part on the request's own
 *   date overlaps when it starts before the shift ends, and the part after
 *   midnight overlaps when it ends after the next day's assigned shift starts.
 */
export function shiftOverlapMessage(
  start: string,
  end: string,
  shift: { startMin: number; endMin: number },
  nextShift?: { startMin: number; endMin: number } | null,
): string | null {
  const overnight = isOvernightRange(start, end);
  if (shift.endMin > shift.startMin) {
    const overlaps = overnight
      ? parseHM(start) < shift.endMin
      : parseHM(start) < shift.endMin && parseHM(end) > shift.startMin;
    if (overlaps) {
      return `วันทำงานปกติขอ OT ได้หลังเลิกงาน ${hhmm(shift.endMin)} น. (หรือก่อนเข้างาน ${hhmm(shift.startMin)} น.) ถ้าทำงานแต่ลืมลงเวลา ให้ขอแก้เวลาแทน`;
    }
  }
  if (overnight && nextShift && nextShift.endMin > nextShift.startMin && parseHM(end) > nextShift.startMin) {
    return `OT นี้เลยเที่ยงคืนไปทับกะของวันถัดไปที่เข้างาน ${hhmm(nextShift.startMin)} น. ขอ OT ได้ถึง ${hhmm(nextShift.startMin)} น. ของวันถัดไป`;
  }
  return null;
}

const DAY_MIN = 24 * 60;

/**
 * An OT range as [start, end) minutes on one timeline measured from midnight of the new request's date.
 * `dayOffset` is the stored request's date minus that date in days (-1, 0 or 1). A range that runs past
 * midnight (end at or before start) ends on the next day, so its end goes past 1440.
 */
export function otTimeline(start: string, end: string, dayOffset = 0): [number, number] {
  const base = dayOffset * DAY_MIN;
  return [base + parseHM(start), base + parseHM(end) + (isOvernightRange(start, end) ? DAY_MIN : 0)];
}

/**
 * The first stored OT request whose time overlaps the new one, comparing the day before, the same day and
 * the day after on one timeline, so 22:00-02:00 on one day clashes with 00:30-03:00 on the next.
 *
 * @param start New request start, "HH:mm".
 * @param end New request end, "HH:mm" (at or before start = past midnight).
 * @param others Stored requests with `dayOffset` = their date minus the new request's date in days.
 */
export function findOtClash<T extends { startTime: string; endTime: string; dayOffset: number }>(
  start: string,
  end: string,
  others: ReadonlyArray<T>,
): T | undefined {
  const [s, e] = otTimeline(start, end);
  return others.find((o) => {
    const [os, oe] = otTimeline(o.startTime, o.endTime, o.dayOffset);
    return s < oe && os < e;
  });
}

/** What to tell the requester when findOtClash finds a request already covering that time. */
export function otClashMessage(clash: { startTime: string; endTime: string; dayOffset: number }): string {
  const day = clash.dayOffset < 0 ? "วันก่อนหน้า" : clash.dayOffset > 0 ? "วันถัดไป" : "วันนั้น";
  const nextDay = isOvernightRange(clash.startTime, clash.endTime) ? " (ถึงวันถัดไป)" : "";
  return `${day}มีคำขอ OT ${clash.startTime}-${clash.endTime} น.${nextDay} อยู่แล้ว เลือกช่วงเวลาที่ไม่ซ้ำกัน`;
}

/**
 * A stored OT range whose end is at or before its start runs past midnight:
 * the end is on the day after the request's date. The record has no separate
 * "next day" field, so the time strings carry it (the overlap check in
 * service.ts and the attendance import already read it this way).
 */
export function isOvernightRange(start: string, end: string): boolean {
  return parseHM(end) <= parseHM(start);
}

/**
 * Minutes of OT between two "HH:mm" times. With `endsNextDay` the end is on
 * the following day (end + 24h - start), which is only valid when the end is
 * before the start, so the stored strings still read as overnight. Returns 0
 * for any range that is not valid in its mode (same day: end must be after
 * start; next day: end must be before start, so the total stays under 24h).
 */
export function otMinutes(start: string, end: string, endsNextDay = false): number {
  const s = parseHM(start);
  const e = parseHM(end);
  if (endsNextDay) return e < s ? e + 24 * 60 - s : 0;
  return e > s ? e - s : 0;
}

/** What to tell the requester when otMinutes is 0. Shared by the API schema and the request form. */
export function otRangeMessage(endsNextDay: boolean | undefined): string {
  return endsNextDay
    ? "ออกงานวันถัดไป เวลาสิ้นสุดต้องก่อนเวลาเริ่ม (OT ข้ามคืนได้ไม่ถึง 24 ชั่วโมง)"
    : "เวลาสิ้นสุดต้องหลังเวลาเริ่ม ถ้าทำ OT เลยเที่ยงคืนให้ติ๊ก “ออกงานวันถัดไป”";
}

/** "20:00–01:00" with a next-day note when the stored range runs past midnight. */
export function otTimeRangeLabel(start: string, end: string): string {
  return `${start}–${end}${isOvernightRange(start, end) ? " (วันถัดไป)" : ""}`;
}

/** OT hours between two "HH:mm" times, 2 dp; 0 when the range is not valid (see otMinutes). */
export function computeHours(start: string, end: string, endsNextDay = false): number {
  const diff = otMinutes(start, end, endsNextDay);
  if (diff <= 0) return 0;
  return Math.round((diff / 60) * 100) / 100;
}

/**
 * Estimated OT pay: hourly wage × multiplier × hours. The hourly wage
 * depends on how this employee is actually paid (compensationType) — a
 * MONTHLY salary is amortized over 30 days × 8 hours, a DAILY rate over
 * 8 hours, and an HOURLY rate is already per-hour. Using baseSalary alone
 * regardless of pay type silently priced every daily/hourly-wage
 * employee's OT at ฿0 (their baseSalary is null), which is most of the
 * workforce here.
 *
 * OT hours are credited in half-hour blocks, rounded to the nearest 0.5 —
 * confirmed against HR's own manual payroll sheet (e.g. a 20-minute excess
 * pays as 0.5h, a 63-minute excess pays as 1.0h, not the exact-minute
 * fraction). `hours` itself (what's stored/displayed on the request) stays
 * the real clocked duration; only the money calculation rounds.
 */
export function estimateAmount(
  compensation: {
    compensationType: "MONTHLY" | "DAILY" | "HOURLY" | string;
    baseSalary: number | null | undefined;
    dailyRate: number | null | undefined;
    hourlyRate: number | null | undefined;
  },
  hours: number,
  multiplier: number,
): number {
  let hourly: number;
  if (compensation.compensationType === "DAILY") {
    if (!compensation.dailyRate) return 0;
    hourly = compensation.dailyRate / 8;
  } else if (compensation.compensationType === "HOURLY") {
    if (!compensation.hourlyRate) return 0;
    hourly = compensation.hourlyRate;
  } else {
    if (!compensation.baseSalary) return 0;
    hourly = compensation.baseSalary / 30 / 8;
  }
  const billedHours = Math.round(hours * 2) / 2;
  return Math.round(hourly * multiplier * billedHours);
}
