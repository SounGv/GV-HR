import { prisma } from "@/lib/prisma";
import { SHIFT_START_MIN, SHIFT_END_MIN, SATURDAY_SHIFT_END_MIN } from "@/lib/datetime";
import { ShiftMap, parseHHMM, pickShift, standingShiftFor, toDefaultRow, type ShiftMinutes } from "@/lib/shift-rules";

export type { ShiftMinutes };

/**
 * The company default when nothing else applies — Saturday is a
 * half day (09:00–12:00) for MONTHLY/other staff, every other day (and
 * every day for DAILY_WORKER) is 09:00–18:00.
 *
 * DAILY_WORKER is exempted from the Saturday half-day rule, not the whole
 * company — confirmed 2026-09-24 against real attendance data: 100% of
 * Saturday clock-outs for the daily-wage warehouse team land at 17:00–19:30
 * (a normal full day), zero exceptions across 56 real records. Applying the
 * half-day cutoff to them was crediting a full afternoon of ordinary work as
 * "OT" every Saturday. The half-day default itself is still real for
 * whichever other employment types actually observe it.
 *
 * `workDate` is UTC midnight of the Bangkok calendar date (see
 * lib/datetime.ts's bangkokParts), so getUTCDay() reads the correct weekday.
 */
function defaultShiftFor(workDate: Date, employmentType?: string): ShiftMinutes {
  return { startMin: SHIFT_START_MIN, endMin: isHalfDaySaturday(workDate, employmentType) ? SATURDAY_SHIFT_END_MIN : SHIFT_END_MIN };
}

/** True when the company default for this day is the Saturday half day. */
function isHalfDaySaturday(workDate: Date, employmentType?: string): boolean {
  return workDate.getUTCDay() === 6 && employmentType !== "DAILY_WORKER";
}

async function employmentTypeOf(employeeId: string): Promise<string | undefined> {
  const e = await prisma.employee.findUnique({ where: { id: employeeId }, select: { employmentType: true } });
  return e?.employmentType;
}

/**
 * An employee's real shift for one day, in this order: the shift HR scheduled for that
 * date via "กะการทำงาน" (ShiftAssignment → ShiftTemplate), then the person's standing shift
 * (EmployeeDefaultShift), then the company default (see defaultShiftFor), which is the case
 * for most employees today. Pass `employmentType` when the caller already has
 * it in hand to skip an extra lookup; otherwise it's only fetched on a
 * Saturday (the one case defaultShiftFor actually needs it for).
 */
export async function resolveShiftMinutes(employeeId: string, workDate: Date, employmentType?: string): Promise<ShiftMinutes> {
  const assignment = await prisma.shiftAssignment.findUnique({
    where: { employeeId_date: { employeeId, date: workDate } },
    select: { template: { select: { startTime: true, endTime: true } } },
  });
  if (assignment) {
    return { startMin: parseHHMM(assignment.template.startTime), endMin: parseHHMM(assignment.template.endTime) };
  }
  // The standing shift in force on that day: latest effectiveFrom on or before it.
  const standing = await prisma.employeeDefaultShift.findFirst({
    where: { employeeId, effectiveFrom: { lte: workDate } },
    orderBy: { effectiveFrom: "desc" },
    select: { effectiveFrom: true, saturdayFull: true, template: { select: { startTime: true, endTime: true } } },
  });
  const type = employmentType ?? (workDate.getUTCDay() === 6 ? await employmentTypeOf(employeeId) : undefined);
  const fallback = defaultShiftFor(workDate, type);
  return standing ? standingShiftFor(toDefaultRow(standing), workDate, fallback, isHalfDaySaturday(workDate, type)) : fallback;
}

/**
 * Batch version for report/import loops over many (employeeId, date) pairs —
 * one query for the whole range instead of one round-trip per row, which the
 * pooled DB connection (connection_limit=1) can't afford at report scale.
 * Two queries in all: the day assignments in the range, and the company's standing shifts.
 */
export async function resolveShiftMinutesBatch(
  companyId: string,
  start: Date,
  end: Date,
): Promise<ShiftMap> {
  // Sequential, not Promise.all — connection_limit=1.
  const assignments = await prisma.shiftAssignment.findMany({
    where: { companyId, date: { gte: start, lt: end } },
    select: { employeeId: true, date: true, template: { select: { startTime: true, endTime: true } } },
  });
  // History up to the end of the range (rows that start later cannot apply); ascending so pickShift can stop early.
  const standing = await prisma.employeeDefaultShift.findMany({
    where: { companyId, effectiveFrom: { lt: end } },
    orderBy: { effectiveFrom: "asc" },
    select: { employeeId: true, effectiveFrom: true, saturdayFull: true, template: { select: { startTime: true, endTime: true } } },
  });
  const map = new ShiftMap();
  for (const a of assignments) {
    map.set(`${a.employeeId}|${a.date.toISOString().slice(0, 10)}`, {
      startMin: parseHHMM(a.template.startTime),
      endMin: parseHHMM(a.template.endTime),
    });
  }
  for (const s of standing) {
    const history = map.defaults.get(s.employeeId) ?? [];
    history.push(toDefaultRow(s));
    map.defaults.set(s.employeeId, history);
  }
  return map;
}

export function shiftMinutesFromBatch(
  map: Map<string, ShiftMinutes>,
  employeeId: string,
  workDate: Date,
  employmentType?: string,
): ShiftMinutes {
  return pickShift(map, employeeId, workDate, defaultShiftFor(workDate, employmentType), isHalfDaySaturday(workDate, employmentType));
}
