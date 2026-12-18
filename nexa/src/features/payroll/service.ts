import { displayName } from "@/lib/format";
import { hasEmployee, requireEmployeeId } from "@/lib/auth/employee";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest, Conflict, Forbidden, NotFound } from "@/lib/api/errors";
import { can } from "@/lib/auth/rbac";
import type { AccessClaims } from "@/lib/auth/jwt";
import { sendEmail } from "@/lib/email";
import { getCompanyProfile } from "@/features/company/service";
import {
  computePayroll,
  hourlyBaseHours,
  isValidPeriod,
  periodLabel,
  systemLineAmount,
  type LineItem,
  type TaxDeductionInputs,
  unpaidHourRate,
  unpaidHoursCharged,
} from "./calc";
import { holidayDatesBetween } from "@/features/holiday/service";
import { leaveDaysInPeriod, PAID_LEAVE_TYPES, type HolidaySet } from "@/features/leave/days";
import { renderPayslipEmailHtml } from "./payslip-email";
import { getOutstandingLoansForPayroll, sumInstallments } from "@/features/company-loan/service";
import type { PayrollAdjustInput, PayrollListQuery } from "./schema";

type Meta = { ip?: string; userAgent?: string };

const json = (v: unknown) => v as Prisma.InputJsonValue;

interface ManualAdjustments {
  earnings: LineItem[];
  deductions: LineItem[];
}

function readAdjustments(raw: unknown): ManualAdjustments {
  const v = raw as Partial<ManualAdjustments> | null | undefined;
  return { earnings: v?.earnings ?? [], deductions: v?.deductions ?? [] };
}

/** Map an employee's declared tax-deduction fields onto computePayroll()'s input shape. */
function toTaxDeductions(emp: {
  taxSpouseNoIncome: boolean;
  taxChildrenStandard: number;
  taxChildrenEnhanced: number;
  taxParentCareCount: number;
  taxLifeInsurance: Prisma.Decimal;
  taxHealthInsurance: Prisma.Decimal;
}): TaxDeductionInputs {
  return {
    spouseNoIncome: emp.taxSpouseNoIncome,
    childrenStandard: emp.taxChildrenStandard,
    childrenEnhanced: emp.taxChildrenEnhanced,
    parentCareCount: emp.taxParentCareCount,
    lifeInsurance: Number(emp.taxLifeInsurance),
    healthInsurance: Number(emp.taxHealthInsurance),
  };
}

const recordSelect = {
  id: true,
  period: true,
  periodLabel: true,
  earnings: true,
  deductions: true,
  manualAdjustments: true,
  note: true,
  gross: true,
  totalDeductions: true,
  net: true,
  status: true,
  paidAt: true,
} satisfies Prisma.PayrollRecordSelect;

const recordWithEmployeeSelect = {
  ...recordSelect,
  employee: {
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      lastName: true,
      nickname: true,
      avatarUrl: true,
      email: true,
      departmentId: true,
      nationalId: true,
      bankName: true,
      bankAccountNo: true,
    },
  },
} satisfies Prisma.PayrollRecordSelect;

const DAY_MS = 86_400_000;

/**
 * The company holidays inside the requests that cross the period's edge: the only requests whose days inside the
 * period are counted again (see leaveDaysInPeriod). Nothing is read when no request crosses an edge.
 */
async function holidaysForCrossing(
  companyId: string,
  requests: { startDate: Date; endDate: Date }[],
  from: Date,
  to: Date,
): Promise<HolidaySet | undefined> {
  const crossing = requests.filter((r) => !(r.startDate >= from && r.endDate < to));
  if (crossing.length === 0) return undefined;
  const start = new Date(Math.min(...crossing.map((r) => r.startDate.getTime())));
  const end = new Date(Math.max(...crossing.map((r) => r.endDate.getTime())));
  return holidayDatesBetween(companyId, start, end);
}

/**
 * Approved unpaid-leave days per employee overlapping [from, to) — clipped to
 * the period for the rare request that spans a payroll cutover (the stored
 * `days` field covers the whole request, not just the part inside this
 * period). Half-day precision isn't preserved across a boundary split; an
 * acceptable simplification for that edge case.
 */
async function getUnpaidLeaveDaysByEmployee(
  companyId: string,
  from: Date,
  to: Date,
  employeeId?: string,
): Promise<Map<string, number>> {
  const requests = await prisma.leaveRequest.findMany({
    where: {
      companyId,
      deletedAt: null,
      status: "APPROVED",
      type: "UNPAID",
      startDate: { lt: to },
      endDate: { gte: from },
      ...(employeeId ? { employeeId } : {}),
    },
    select: { employeeId: true, startDate: true, endDate: true, days: true },
  });

  const holidays = await holidaysForCrossing(companyId, requests, from, to);
  const map = new Map<string, number>();
  for (const r of requests) {
    // A request across two periods counts its working days on each side, like the request itself (holidays skipped when the request skipped them).
    const days = leaveDaysInPeriod(r, from, to, holidays);
    map.set(r.employeeId, (map.get(r.employeeId) ?? 0) + days);
  }
  return map;
}

/**
 * Approved hour-unit unpaid leave per employee in [from, to).
 *
 * How much of each request is charged depends on the pay type and that day's
 * scans (see unpaidHoursCharged in calc.ts).
 *
 * @param payType Employee id → compensationType for everyone to compute.
 */
async function getUnpaidLeaveHours(
  companyId: string,
  from: Date,
  to: Date,
  payType: ReadonlyMap<string, string>,
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const employeeIds = [...payType.keys()];
  if (employeeIds.length === 0) return map;
  const requests = await prisma.leaveRequest.findMany({
    where: {
      companyId,
      deletedAt: null,
      status: "APPROVED",
      type: "UNPAID",
      unit: "HOUR",
      employeeId: { in: employeeIds },
      startDate: { gte: from, lt: to },
    },
    select: { employeeId: true, startDate: true, hours: true, startTime: true, endTime: true },
  });
  if (requests.length === 0) return map;
  const checkIds = [...new Set(requests.map((r) => r.employeeId).filter((id) => payType.get(id) !== "MONTHLY"))];
  const worked = checkIds.length === 0 ? [] : await prisma.attendanceRecord.findMany({
    where: {
      companyId,
      deletedAt: null,
      employeeId: { in: checkIds },
      workDate: { gte: from, lt: to },
      clockInAt: { not: null },
    },
    select: { employeeId: true, workDate: true, clockInAt: true, clockOutAt: true },
  });
  const scans = new Map(worked.map((w) => [`${w.employeeId}|${w.workDate.toISOString().slice(0, 10)}`, w]));
  for (const r of requests) {
    const date = r.startDate.toISOString().slice(0, 10);
    const scan = scans.get(`${r.employeeId}|${date}`);
    const charged = unpaidHoursCharged({
      pay: payType.get(r.employeeId) ?? "MONTHLY",
      hours: r.hours ?? 0,
      date,
      startTime: r.startTime,
      endTime: r.endTime,
      clockInAt: scan?.clockInAt ?? null,
      clockOutAt: scan?.clockOutAt ?? null,
    });
    if (charged > 0) map.set(r.employeeId, (map.get(r.employeeId) ?? 0) + charged);
  }
  return map;
}


/**
 * Adds approved paid leave to the worked days/hours of DAILY and HOURLY staff,
 * in the unit each is paid in. Used by both generatePayroll and
 * updatePayrollAdjustments so editing a payslip never drops the leave pay.
 */
async function addPaidLeaveCredit(
  companyId: string,
  from: Date,
  to: Date,
  employees: { id: string; compensationType: string }[],
  workedMap: Map<string, { days: number; hours: number }>,
): Promise<void> {
  const waged = employees.filter((e) => e.compensationType !== "MONTHLY");
  if (waged.length === 0) return;
  const dailyIds = new Set(waged.filter((e) => e.compensationType === "DAILY").map((e) => e.id));
  const paidLeaveMap = await getPaidLeaveCreditByEmployee(companyId, from, to, waged.map((e) => e.id), dailyIds);
  for (const emp of waged) {
    const credit = paidLeaveMap.get(emp.id);
    if (!credit) continue;
    const row = workedMap.get(emp.id) ?? { days: 0, hours: 0 };
    if (emp.compensationType === "DAILY") {
      row.days += credit.days + credit.hours / 8;
    } else {
      row.hours += credit.hours + credit.days * 8;
    }
    workedMap.set(emp.id, row);
  }
}

/**
 * Days-present (any record with a clock-in) and total clocked hours per
 * employee, for DAILY/HOURLY compensation — base pay for those two types is
 * literally rate × actual attendance, unlike MONTHLY which pays the fixed
 * baseSalary regardless (adjusted only by the unpaid-leave deduction above).
 */
async function getWorkedDaysAndHours(
  companyId: string,
  from: Date,
  to: Date,
  employeeIds: string[],
): Promise<Map<string, { days: number; hours: number }>> {
  const recs = await prisma.attendanceRecord.findMany({
    where: { companyId, deletedAt: null, employeeId: { in: employeeIds }, workDate: { gte: from, lt: to } },
    select: { employeeId: true, clockInAt: true, clockOutAt: true },
  });
  const map = new Map<string, { days: number; hours: number }>();
  for (const r of recs) {
    if (!r.clockInAt) continue;
    const row = map.get(r.employeeId) ?? { days: 0, hours: 0 };
    row.days += 1;
    if (r.clockOutAt) row.hours += (r.clockOutAt.getTime() - r.clockInAt.getTime()) / 3_600_000;
    map.set(r.employeeId, row);
  }
  return map;
}

/**
 * Approved PAID-leave credit for DAILY/HOURLY employees (ANNUAL/SICK/PERSONAL
 * — see leave/days.ts's PAID_LEAVE_TYPES) over [from, to). Base pay for these
 * two compensation types is literally rate × actual clocked attendance
 * (getWorkedDaysAndHours), which has no way to know about a day nobody
 * clocked into because they were on approved leave — without this, an
 * approved paid-leave day is silently never paid at all. Returns per-employee
 * { days, hours } credit in the *request's own unit*; the caller converts to
 * whichever unit that employee is actually paid in.
 */
async function getPaidLeaveCreditByEmployee(
  companyId: string,
  from: Date,
  to: Date,
  employeeIds: string[],
  dailyIds: ReadonlySet<string>,
): Promise<Map<string, { days: number; hours: number }>> {
  const requests = await prisma.leaveRequest.findMany({
    where: {
      companyId,
      deletedAt: null,
      status: "APPROVED",
      type: { in: [...PAID_LEAVE_TYPES] },
      employeeId: { in: employeeIds },
      startDate: { lt: to },
      endDate: { gte: from },
    },
    select: { employeeId: true, startDate: true, endDate: true, days: true, unit: true, hours: true },
  });

  // A DAILY worker who clocked in that day is already paid the whole day, so
  // hourly paid leave on that day adds nothing (it used to add hours ÷ 8 more).
  const dailyHourly = requests.filter((r) => r.unit === "HOUR" && dailyIds.has(r.employeeId));
  const scanned = dailyHourly.length
    ? await prisma.attendanceRecord.findMany({
        where: {
          companyId,
          deletedAt: null,
          employeeId: { in: [...new Set(dailyHourly.map((r) => r.employeeId))] },
          workDate: { gte: from, lt: to },
          clockInAt: { not: null },
        },
        select: { employeeId: true, workDate: true },
      })
    : [];
  const workedDay = new Set(scanned.map((w) => `${w.employeeId}|${w.workDate.toISOString().slice(0, 10)}`));

  const holidays = await holidaysForCrossing(companyId, requests, from, to);
  const map = new Map<string, { days: number; hours: number }>();
  for (const r of requests) {
    const row = map.get(r.employeeId) ?? { days: 0, hours: 0 };
    if (r.unit === "HOUR") {
      // Hour-unit requests are always within a single day (startDate ===
      // endDate, per the schema), so no period-boundary clipping is needed.
      if (dailyIds.has(r.employeeId) && workedDay.has(`${r.employeeId}|${r.startDate.toISOString().slice(0, 10)}`)) continue;
      row.hours += r.hours ?? 0;
    } else {
      row.days += leaveDaysInPeriod(r, from, to, holidays);
    }
    map.set(r.employeeId, row);
  }
  return map;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Per-employee absence/lateness for MONTHLY employees over [from, to),
 * mirroring the day-status derivation already used by the "my calendar"
 * view (features/calendar/service.ts): a Mon–Fri day is a candidate only
 * if it isn't a company holiday, isn't covered by any APPROVED leave
 * (any type), and isn't still in the future. Lateness reuses the
 * AttendanceRecord "LATE" status already set at clock-in time
 * (lib/datetime.ts) rather than re-deriving it against shift times here.
 *
 * A day with no AttendanceRecord at all is NOT auto-counted as an absence —
 * there is no confirmed-absent signal anywhere in this app today; "no
 * record" only ever means nobody's clocked in yet or the punch was never
 * imported. Treating that as absence auto-deducted real pay for a day HR
 * never actually reviewed. Those days land in `pendingReviewDays` instead
 * (zero deduction) so payroll/reports can flag them for a human to check —
 * confirming a genuine unexcused absence, if HR wants it deducted, still
 * goes through the existing manual extraDeductions adjustment.
 */
async function getAbsenceAndLateByEmployee(
  companyId: string,
  from: Date,
  to: Date,
  employeeIds: string[],
): Promise<Map<string, { absentDays: number; pendingReviewDays: number; lateOccurrences: number }>> {
  const [holidays, leaves, records] = [
    await prisma.holiday.findMany({
      where: { companyId, deletedAt: null, date: { gte: from, lt: to } },
      select: { date: true },
    }),
    await prisma.leaveRequest.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: "APPROVED",
        employeeId: { in: employeeIds },
        startDate: { lt: to },
        endDate: { gte: from },
      },
      select: { employeeId: true, startDate: true, endDate: true },
    }),
    await prisma.attendanceRecord.findMany({
      where: { companyId, deletedAt: null, employeeId: { in: employeeIds }, workDate: { gte: from, lt: to } },
      select: { employeeId: true, workDate: true, clockInAt: true, status: true },
    }),
  ];

  const holidaySet = new Set(holidays.map((h) => iso(h.date)));
  const leavesByEmployee = new Map<string, { startDate: Date; endDate: Date }[]>();
  for (const l of leaves) {
    const list = leavesByEmployee.get(l.employeeId) ?? [];
    list.push(l);
    leavesByEmployee.set(l.employeeId, list);
  }
  const recordByKey = new Map(records.map((r) => [`${r.employeeId}|${iso(r.workDate)}`, r]));
  const todayIso = iso(new Date());

  const result = new Map<string, { absentDays: number; pendingReviewDays: number; lateOccurrences: number }>();
  for (const employeeId of employeeIds) {
    const myLeaves = leavesByEmployee.get(employeeId) ?? [];
    let pendingReviewDays = 0;
    let lateOccurrences = 0;
    for (let cur = new Date(from); cur.getTime() < to.getTime(); cur = new Date(cur.getTime() + DAY_MS)) {
      const curIso = iso(cur);
      if (curIso > todayIso) continue; // hasn't happened yet — not absent, not pending
      const weekday = cur.getUTCDay();
      if (weekday === 0 || weekday === 6) continue; // weekend
      if (holidaySet.has(curIso)) continue;
      const onLeave = myLeaves.some((l) => l.startDate.getTime() <= cur.getTime() && cur.getTime() <= l.endDate.getTime());
      if (onLeave) continue;
      const rec = recordByKey.get(`${employeeId}|${curIso}`);
      if (!rec?.clockInAt) {
        pendingReviewDays += 1;
      } else if (rec.status === "LATE") {
        lateOccurrences += 1;
      }
    }
    // absentDays stays 0 automatically — no code path today confirms a real
    // unexcused absence; see doc comment above.
    result.set(employeeId, { absentDays: 0, pendingReviewDays, lateOccurrences });
  }
  return result;
}

/** Base pay this period, per the employee's own compensation type. */
function computeBasePay(
  emp: { compensationType: string; baseSalary: unknown; dailyRate: unknown; hourlyRate: unknown },
  worked: { days: number; hours: number } | undefined,
  approvedOtHours = 0,
): number {
  if (emp.compensationType === "DAILY") return Number(emp.dailyRate ?? 0) * (worked?.days ?? 0);
  if (emp.compensationType === "HOURLY") {
    return Number(emp.hourlyRate ?? 0) * hourlyBaseHours(worked?.hours ?? 0, approvedOtHours);
  }
  return Number(emp.baseSalary ?? 0);
}


export function canManagePayroll(session: AccessClaims): boolean {
  return can(session.perms, "payroll:create") || can(session.perms, "payroll:approve");
}

export async function getPayrollPeriodStatus(companyId: string, period: string) {
  const closed = await prisma.payrollPeriod.findUnique({
    where: { companyId_period: { companyId, period } },
    select: { closedAt: true },
  });
  return { period, closed: !!closed, closedAt: closed?.closedAt ?? null };
}

async function isPeriodClosed(companyId: string, period: string): Promise<boolean> {
  const closed = await prisma.payrollPeriod.findUnique({
    where: { companyId_period: { companyId, period } },
    select: { id: true },
  });
  return !!closed;
}

async function requirePeriodOpen(companyId: string, period: string) {
  if (await isPeriodClosed(companyId, period)) throw BadRequest("งวดนี้ปิดแล้ว ไม่สามารถประมวลผลหรือแก้ไขได้อีก");
}

/**
 * Close a payroll period company-wide — blocks generate/adjust for every
 * record in that period from this point on, including brand-new employees
 * added later (unlike the existing per-record PAID lock, which only protects
 * records already marked paid). Same authority level as marking a payslip
 * paid, so it reuses `payroll:approve` rather than a new permission action.
 */
export async function closePayrollPeriod(
  companyId: string,
  session: AccessClaims,
  period: string,
  meta?: Meta,
) {
  if (!isValidPeriod(period)) throw BadRequest("รูปแบบงวดต้องเป็น YYYY-MM เช่น 2026-11");
  const existing = await prisma.payrollPeriod.findUnique({
    where: { companyId_period: { companyId, period } },
    select: { id: true },
  });
  if (existing) throw BadRequest("งวดนี้ปิดไปแล้ว");

  // The findUnique check above is a TOCTOU race (two concurrent "close
  // period" clicks can both see no existing row) — the unique constraint on
  // (companyId, period) is the real guard and always wins, but a plain
  // create() would surface that as a raw Prisma P2002 instead of the same
  // friendly message as the check above.
  try {
    await prisma.payrollPeriod.create({
      data: { companyId, period, closedById: session.sub },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw BadRequest("งวดนี้ปิดไปแล้ว");
    }
    throw err;
  }

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "payroll.close_period",
    entity: "PayrollPeriod",
    after: { period },
    ...meta,
  });

  return getPayrollPeriodStatus(companyId, period);
}

/** Generate/refresh DRAFT payslips for all active salaried employees in a period. */
export async function generatePayroll(
  companyId: string,
  session: AccessClaims,
  period: string,
  meta?: Meta,
) {
  await requirePeriodOpen(companyId, period);

  const employees = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      status: "ACTIVE",
      OR: [
        { compensationType: "MONTHLY", baseSalary: { not: null } },
        { compensationType: "DAILY", dailyRate: { not: null } },
        { compensationType: "HOURLY", hourlyRate: { not: null } },
      ],
    },
    select: {
      id: true,
      compensationType: true,
      baseSalary: true,
      dailyRate: true,
      hourlyRate: true,
      taxSpouseNoIncome: true,
      taxChildrenStandard: true,
      taxChildrenEnhanced: true,
      taxParentCareCount: true,
      taxLifeInsurance: true,
      taxHealthInsurance: true,
    },
  });
  const label = periodLabel(period);

  // Auto-include approved overtime for the period into each payslip.
  // paidAt: null excludes OT already credited to a payslip that's since been
  // marked PAID — belt-and-suspenders alongside the existing "never
  // recompute a PAID payslip" guard below (see markPaid() for where paidAt
  // gets stamped).
  const [y, m] = period.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1));
  const to = new Date(Date.UTC(y, m, 1));
  const otAgg = await prisma.overtimeRequest.groupBy({
    by: ["employeeId"],
    where: { companyId, deletedAt: null, status: "APPROVED", paidAt: null, date: { gte: from, lt: to } },
    _sum: { estimatedAmount: true, hours: true },
  });
  const otMap = new Map(otAgg.map((o) => [o.employeeId, o._sum.estimatedAmount ?? 0]));
  // HOURLY base must not re-pay the same minutes that the OT line already covers at the multiplier.
  const otHoursMap = new Map(otAgg.map((o) => [o.employeeId, o._sum.hours ?? 0]));
  const unpaidLeaveMap = await getUnpaidLeaveDaysByEmployee(companyId, from, to);
  const wagedIds = employees.filter((e) => e.compensationType !== "MONTHLY").map((e) => e.id);
  const unpaidHoursMap = await getUnpaidLeaveHours(companyId, from, to, new Map(employees.map((e) => [e.id, e.compensationType])));
  const workedMap =
    wagedIds.length > 0 ? await getWorkedDaysAndHours(companyId, from, to, wagedIds) : new Map();
  // Credit approved paid leave into DAILY/HOURLY base pay — see
  // getPaidLeaveCreditByEmployee's doc comment for why this can't just be
  // left out. Converted into whichever unit this specific employee is paid
  // in (a day-unit request becomes ×8 hours for an HOURLY employee, and an
  // hour-unit request becomes ÷8 days for a DAILY employee).
  await addPaidLeaveCredit(companyId, from, to, employees, workedMap);

  const attendancePolicy = await prisma.company.findUnique({
    where: { id: companyId },
    select: { attendanceDeductionEnabled: true, lateDeductionPerOccurrence: true },
  });
  const monthlyIds = employees.filter((e) => e.compensationType === "MONTHLY").map((e) => e.id);
  const absenceMap =
    attendancePolicy?.attendanceDeductionEnabled && monthlyIds.length > 0
      ? await getAbsenceAndLateByEmployee(companyId, from, to, monthlyIds)
      : new Map<string, { absentDays: number; pendingReviewDays: number; lateOccurrences: number }>();
  // Auto-deduct this period's loan installment for anyone with an
  // outstanding company loan — see company-loan/service.ts's
  // getOutstandingLoansForPayroll() doc comment.
  const loanMap = await getOutstandingLoansForPayroll(companyId, employees.map((e) => e.id));

  // Existing records for this period — read so a re-generate (e.g. after new
  // OT gets approved) never wipes HR's manual adjustments, and never touches
  // a payslip that's already been marked PAID.
  const existing = await prisma.payrollRecord.findMany({
    where: { companyId, period, employeeId: { in: employees.map((e) => e.id) } },
    select: { employeeId: true, status: true, manualAdjustments: true },
  });
  const existingMap = new Map(existing.map((r) => [r.employeeId, r]));

  let count = 0;
  let closedMidRun = false;

  for (const emp of employees) {
    const prior = existingMap.get(emp.id);
    if (prior?.status === "PAID") continue; // never recompute a finalized payslip

    const adj = readAdjustments(prior?.manualAdjustments);
    const isMonthly = emp.compensationType === "MONTHLY";
    const comp = computePayroll({
      baseSalary: computeBasePay(emp, workedMap.get(emp.id), otHoursMap.get(emp.id) ?? 0),
      compensationType: emp.compensationType as "MONTHLY" | "DAILY" | "HOURLY",
      overtime: otMap.get(emp.id) ?? 0,
      // Unpaid leave only makes sense to deduct for MONTHLY — DAILY/HOURLY
      // base pay already excludes unworked days/hours by construction.
      unpaidLeaveDays: isMonthly ? unpaidLeaveMap.get(emp.id) ?? 0 : 0,
      unpaidLeaveHours: unpaidHoursMap.get(emp.id) ?? 0,
      unpaidLeaveHourRate: unpaidHourRate(emp),
      absentDays: absenceMap.get(emp.id)?.absentDays ?? 0,
      pendingReviewDays: absenceMap.get(emp.id)?.pendingReviewDays ?? 0,
      lateOccurrences: absenceMap.get(emp.id)?.lateOccurrences ?? 0,
      lateDeductionPerOccurrence: Number(attendancePolicy?.lateDeductionPerOccurrence ?? 0),
      loan: sumInstallments(loanMap.get(emp.id)),
      extraEarnings: adj.earnings,
      extraDeductions: adj.deductions,
      taxDeductions: toTaxDeductions(emp),
    });
    // A run takes a long time with one DB connection: the period may have been
    // closed since the check at the top. Stop here rather than write into it.
    if (await isPeriodClosed(companyId, period)) {
      closedMidRun = true;
      break;
    }
    if (prior) {
      // Write only while the slip is still a DRAFT: if finance marked it paid
      // since `existing` was read, the guard matches nothing and it is left alone.
      const { count: n } = await prisma.payrollRecord.updateMany({
        where: { companyId, employeeId: emp.id, period, status: "DRAFT" },
        data: {
          periodLabel: label,
          earnings: json(comp.earnings),
          deductions: json(comp.deductions),
          gross: comp.gross,
          totalDeductions: comp.totalDeductions,
          net: comp.net,
          updatedById: session.sub,
        },
      });
      if (n === 0) continue;
    } else {
      try {
        await prisma.payrollRecord.create({
          data: {
            companyId,
            employeeId: emp.id,
            period,
            periodLabel: label,
            earnings: json(comp.earnings),
            deductions: json(comp.deductions),
            gross: comp.gross,
            totalDeductions: comp.totalDeductions,
            net: comp.net,
            status: "DRAFT",
            createdById: session.sub,
            updatedById: session.sub,
          },
        });
      } catch (err) {
        // Another run created this payslip after `existing` was read: leave it to that run.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }
    }
    count++;
  }

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "payroll.generate",
    entity: "PayrollRecord",
    after: { period, count },
    ...meta,
  });
  if (closedMidRun) throw BadRequest("งวดนี้ถูกปิดระหว่างประมวลผล รายการที่ทำไปแล้วยังอยู่ ส่วนที่เหลือไม่ได้ประมวลผล");

  return { period, periodLabel: label, count };
}

export async function listPayroll(
  companyId: string,
  session: AccessClaims,
  query: PayrollListQuery,
) {
  if (query.scope === "me") {
    // No employee record (admin, system account): nothing is "mine", so an empty list, not an error.
    if (!hasEmployee(session)) return [];
    const employeeId = requireEmployeeId(session);
    // Employees only see paid slips — drafts stay on the HR manage tab until finance marks them paid.
    return prisma.payrollRecord.findMany({
      where: {
        companyId,
        deletedAt: null,
        employeeId,
        status: "PAID",
        ...(query.period ? { period: query.period } : {}),
      },
      select: recordSelect,
      orderBy: { period: "desc" },
      take: 60,
    });
  }
  // Company-wide (caller must hold manage permission — enforced in the route).
  return prisma.payrollRecord.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(query.period ? { period: query.period } : {}),
      ...(query.departmentId || query.search
        ? {
            employee: {
              ...(query.departmentId ? { departmentId: query.departmentId } : {}),
              ...(query.search
                ? {
                    OR: [
                      { firstName: { contains: query.search, mode: "insensitive" } },
                      { lastName: { contains: query.search, mode: "insensitive" } },
                      { nickname: { contains: query.search, mode: "insensitive" } },
                      { employeeCode: { contains: query.search, mode: "insensitive" } },
                      { email: { contains: query.search, mode: "insensitive" } },
                    ],
                  }
                : {}),
            },
          }
        : {}),
    },
    select: recordWithEmployeeSelect,
    orderBy: [{ period: "desc" }, { net: "desc" }],
    take: 500,
  });
}

export async function getPayslip(companyId: string, session: AccessClaims, id: string) {
  const record = await prisma.payrollRecord.findFirst({
    where: { id, companyId, deletedAt: null },
    select: recordWithEmployeeSelect,
  });
  if (!record) throw NotFound("ไม่พบสลิปเงินเดือน");
  if (record.employee.id !== session.employeeId && !canManagePayroll(session)) {
    throw Forbidden("ไม่มีสิทธิ์ดูสลิปนี้");
  }
  // Employees only open paid slips (same rule as listPayroll scope=me); HR may still open drafts.
  if (record.employee.id === session.employeeId && record.status !== "PAID" && !canManagePayroll(session)) {
    throw Forbidden("สลิปนี้ยังไม่จ่าย จึงยังดูไม่ได้");
  }
  return record;
}

/**
 * HR adds/edits ad-hoc earnings & deductions on a DRAFT payslip (allowance,
 * bonus, salary advance recovery, other) — recomputes the full payslip
 * (salary + approved OT for the period + these adjustments) so gross/net
 * stay consistent. Only allowed before the payslip is marked PAID.
 */
/**
 * Whoever runs payroll must not change or pay what they are paid themselves: the same rule leave, OT and claims already
 * follow (nobody approves their own). Someone else with payroll access does it instead.
 */
async function assertNotOwnPayslip(companyId: string, employeeId: string, session: AccessClaims): Promise<void> {
  const owner = await prisma.employee.findFirst({ where: { id: employeeId, companyId }, select: { userId: true } });
  if (owner?.userId && owner.userId === session.sub) {
    throw Forbidden("แก้ไขหรือจ่ายสลิปเงินเดือนของตัวเองไม่ได้ ให้ผู้อื่นที่มีสิทธิ์เงินเดือนทำแทน");
  }
}

export async function updatePayrollAdjustments(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: PayrollAdjustInput,
  meta?: Meta,
) {
  const record = await prisma.payrollRecord.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, employeeId: true, period: true, periodLabel: true, status: true },
  });
  if (!record) throw NotFound("ไม่พบสลิปเงินเดือน");
  if (record.status === "PAID") throw BadRequest("แก้ไขไม่ได้ — รายการนี้จ่ายแล้ว");
  await assertNotOwnPayslip(companyId, record.employeeId, session);
  await requirePeriodOpen(companyId, record.period);

  const employee = await prisma.employee.findFirst({
    where: { id: record.employeeId, companyId, deletedAt: null },
    select: {
      compensationType: true,
      baseSalary: true,
      dailyRate: true,
      hourlyRate: true,
      taxSpouseNoIncome: true,
      taxChildrenStandard: true,
      taxChildrenEnhanced: true,
      taxParentCareCount: true,
      taxLifeInsurance: true,
      taxHealthInsurance: true,
    },
  });
  if (!employee) throw NotFound("ไม่พบข้อมูลพนักงาน");
  const hasRate =
    (employee.compensationType === "MONTHLY" && employee.baseSalary != null) ||
    (employee.compensationType === "DAILY" && employee.dailyRate != null) ||
    (employee.compensationType === "HOURLY" && employee.hourlyRate != null);
  if (!hasRate) throw BadRequest("พนักงานยังไม่ได้ตั้งอัตราค่าจ้างสำหรับประเภทการจ้างนี้");

  const [y, m] = record.period.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1));
  const to = new Date(Date.UTC(y, m, 1));
  const otAgg = await prisma.overtimeRequest.aggregate({
    where: { companyId, employeeId: record.employeeId, deletedAt: null, status: "APPROVED", date: { gte: from, lt: to } },
    _sum: { estimatedAmount: true, hours: true },
  });
  const isMonthly = employee.compensationType === "MONTHLY";
  const unpaidLeaveMap = isMonthly
    ? await getUnpaidLeaveDaysByEmployee(companyId, from, to, record.employeeId)
    : new Map<string, number>();
  const workedMap = isMonthly
    ? new Map<string, { days: number; hours: number }>()
    : await getWorkedDaysAndHours(companyId, from, to, [record.employeeId]);
  const unpaidHoursMap = await getUnpaidLeaveHours(companyId, from, to, new Map([[record.employeeId, employee.compensationType]]));

  const attendancePolicy = await prisma.company.findUnique({
    where: { id: companyId },
    select: { attendanceDeductionEnabled: true, lateDeductionPerOccurrence: true },
  });
  const absenceMap =
    isMonthly && attendancePolicy?.attendanceDeductionEnabled
      ? await getAbsenceAndLateByEmployee(companyId, from, to, [record.employeeId])
      : new Map<string, { absentDays: number; pendingReviewDays: number; lateOccurrences: number }>();
  // Same paid-leave pay the generator adds; without it, saving an adjustment dropped it.
  await addPaidLeaveCredit(companyId, from, to, [{ id: record.employeeId, compensationType: employee.compensationType }], workedMap);
  // Same auto-loan-deduction the DRAFT generator applies (generatePayroll,
  // above) — without this, editing/importing adjustments on top of an
  // already-generated payslip silently drops the loan installment line.
  const loanMap = await getOutstandingLoansForPayroll(companyId, [record.employeeId]);

  const adjustments: ManualAdjustments = {
    earnings: input.extraEarnings ?? [],
    deductions: input.extraDeductions ?? [],
  };
  const comp = computePayroll({
    baseSalary: computeBasePay(employee, workedMap.get(record.employeeId), otAgg._sum.hours ?? 0),
    compensationType: employee.compensationType as "MONTHLY" | "DAILY" | "HOURLY",
    overtime: otAgg._sum.estimatedAmount ?? 0,
    unpaidLeaveDays: unpaidLeaveMap.get(record.employeeId) ?? 0,
    unpaidLeaveHours: unpaidHoursMap.get(record.employeeId) ?? 0,
    unpaidLeaveHourRate: unpaidHourRate(employee),
    absentDays: absenceMap.get(record.employeeId)?.absentDays ?? 0,
    pendingReviewDays: absenceMap.get(record.employeeId)?.pendingReviewDays ?? 0,
    lateOccurrences: absenceMap.get(record.employeeId)?.lateOccurrences ?? 0,
    lateDeductionPerOccurrence: Number(attendancePolicy?.lateDeductionPerOccurrence ?? 0),
    loan: sumInstallments(loanMap.get(record.employeeId)),
    extraEarnings: adjustments.earnings,
    extraDeductions: adjustments.deductions,
    taxDeductions: toTaxDeductions(employee),
  });

  // Many awaits have passed since the status/period check above: look at the
  // period lock again and write only while the payslip is still a DRAFT, so a
  // concurrent "mark paid" or "close period" is never overwritten.
  await requirePeriodOpen(companyId, record.period);
  const { count: written } = await prisma.payrollRecord.updateMany({
    where: { id: record.id, companyId, status: "DRAFT" },
    data: {
      earnings: json(comp.earnings),
      deductions: json(comp.deductions),
      manualAdjustments: json(adjustments),
      note: input.note ?? null,
      gross: comp.gross,
      totalDeductions: comp.totalDeductions,
      net: comp.net,
      updatedById: session.sub,
    },
  });
  if (written === 0) throw Conflict("รายการนี้จ่ายแล้วหรือมีคนอื่นเปลี่ยนไปแล้ว รีเฟรชหน้าแล้วลองใหม่");
  const updated = await prisma.payrollRecord.findFirstOrThrow({
    where: { id: record.id },
    select: recordWithEmployeeSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "payroll.adjust",
    entity: "PayrollRecord",
    entityId: record.id,
    after: { extraEarnings: adjustments.earnings, extraDeductions: adjustments.deductions },
    ...meta,
  });

  return updated;
}

/**
 * Public payslip verification (no auth). Returns only non-sensitive fields to
 * confirm authenticity — never salary amounts. `id` is an unguessable UUID.
 */
export async function verifyPayslip(id: string) {
  const rec = await prisma.payrollRecord.findFirst({
    where: { id, deletedAt: null },
    select: {
      periodLabel: true,
      status: true,
      paidAt: true,
      createdAt: true,
      company: { select: { name: true, legalName: true } },
      employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true } },
    },
  });
  if (!rec) return null;
  return {
    valid: true,
    company: rec.company.legalName ?? rec.company.name,
    employeeCode: rec.employee.employeeCode,
    name: displayName(rec.employee),
    period: rec.periodLabel,
    status: rec.status,
    issuedAt: (rec.paidAt ?? rec.createdAt).toISOString(),
  };
}

export async function markPaid(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const record = await prisma.payrollRecord.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, status: true, employeeId: true, period: true, earnings: true, deductions: true },
  });
  if (!record) throw NotFound("ไม่พบสลิปเงินเดือน");
  if (record.status === "PAID") throw BadRequest("รายการนี้จ่ายแล้ว");
  await assertNotOwnPayslip(companyId, record.employeeId, session);

  // Drift guard: this payslip's stored OT/loan-installment amounts were
  // computed whenever generatePayroll last ran — if OT got approved (or a
  // loan issued) *after* that but *before* this pay click, the amount about
  // to be stamped paidAt (making it permanently ineligible for any future
  // payslip) was never actually included in gross/net here. Money would
  // simply disappear. Refuse and ask HR to regenerate first instead of
  // silently marking it paid anyway.
  const [y, m] = record.period.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1));
  const to = new Date(Date.UTC(y, m, 1));
  const currentOtAgg = await prisma.overtimeRequest.aggregate({
    where: { companyId, employeeId: record.employeeId, status: "APPROVED", paidAt: null, date: { gte: from, lt: to } },
    _sum: { estimatedAmount: true },
  });
  const currentOtSum = currentOtAgg._sum.estimatedAmount ?? 0;
  const loanMap = await getOutstandingLoansForPayroll(companyId, [record.employeeId]);
  const installments = loanMap.get(record.employeeId);
  const currentLoanSum = sumInstallments(installments);

  const earnings = (record.earnings as unknown as LineItem[] | null) ?? [];
  const deductions = (record.deductions as unknown as LineItem[] | null) ?? [];
  // Matched by line kind, so an HR-typed line with the same label is not mistaken for the system line.
  const storedOtSum = systemLineAmount({ earnings, deductions }, "ot");
  const storedLoanSum = systemLineAmount({ earnings, deductions }, "loan");

  if (currentOtSum !== storedOtSum || currentLoanSum !== storedLoanSum) {
    throw BadRequest(
      "ยอด OT หรือเงินกู้ที่ยังไม่จ่ายมีการเปลี่ยนแปลงหลังจากคำนวณสลิปนี้ครั้งล่าสุด คำนวณเงินเดือนงวดนี้ใหม่ก่อนกดจ่าย",
    );
  }

  // One transaction: the status flip, the OT paidAt stamps and the loan
  // repayments all happen or none do, so a failure part-way can never leave a
  // PAID payslip whose OT/loan was not finalized (the retry would only say
  // "already paid" and the installment would be deducted again next month).
  //
  // The status write is a compare-and-swap: two concurrent "mark paid" clicks
  // could both pass the status check above before either write lands, and
  // only the first may apply the side effects. The OT/loan finalize is safe
  // because the drift guard above proved these sums match the stored payslip.
  // Loan repayment uses { increment } so it is not a read-then-write.
  const paidAt = new Date();
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.payrollRecord.updateMany({
      where: { id, companyId, status: { not: "PAID" } },
      data: { status: "PAID", paidAt, updatedById: session.sub },
    });
    if (count === 0) throw Conflict("รายการนี้มีคนอื่นจ่ายไปแล้ว รีเฟรชหน้าแล้วลองใหม่");

    await tx.overtimeRequest.updateMany({
      where: { companyId, employeeId: record.employeeId, status: "APPROVED", paidAt: null, date: { gte: from, lt: to } },
      data: { paidAt },
    });
    for (const { loanId, installment, amount } of installments ?? []) {
      // Same ceiling as manual repay so a concurrent repayment cannot push repaidAmount past principal.
      const ceiling = Math.round((amount + 0.01 - installment) * 100) / 100;
      const { count: loanCount } = await tx.companyLoanRequest.updateMany({
        where: {
          id: loanId,
          companyId,
          deletedAt: null,
          status: "PAID",
          repaidAmount: { lte: new Prisma.Decimal(ceiling) },
        },
        data: { repaidAmount: { increment: installment }, updatedById: session.sub },
      });
      if (loanCount === 0) {
        throw Conflict("ยอดผ่อนชำระเงินกู้เปลี่ยนระหว่างจ่ายเงินเดือน รีเฟรชแล้วคำนวณงวดนี้ใหม่ก่อนกดจ่าย");
      }
    }
  });

  for (const { loanId, installment } of installments ?? []) {
    await writeAudit({
      companyId,
      actorUserId: session.sub,
      action: "loan.repay",
      entity: "CompanyLoanRequest",
      entityId: loanId,
      after: { amount: installment, source: "payroll" },
      ...meta,
    });
  }

  const updated = await prisma.payrollRecord.findFirstOrThrow({
    where: { id },
    select: recordWithEmployeeSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "payroll.pay",
    entity: "PayrollRecord",
    entityId: id,
    ...meta,
  });

  return updated;
}

/**
 * Emails each selected payslip as a full HTML statement (no PDF generation
 * exists server-side today — see payslip-email.ts). Employees without an
 * email on file are skipped, not failed, so one missing address doesn't
 * block the rest of the batch.
 */
export async function sendPayslipEmails(
  companyId: string,
  session: AccessClaims,
  payrollRecordIds: string[],
  verifyBaseUrl: string,
  meta?: Meta,
) {
  const records = await prisma.payrollRecord.findMany({
    where: { id: { in: payrollRecordIds }, companyId, deletedAt: null },
    select: recordWithEmployeeSelect,
  });
  if (records.length === 0) throw NotFound("ไม่พบสลิปเงินเดือนที่เลือก");

  const company = await getCompanyProfile(companyId);

  const sent: string[] = [];
  const skipped: { employeeId: string; name: string; reason: string }[] = [];

  for (const record of records) {
    const name = displayName(record.employee);
    if (record.status !== "PAID") {
      skipped.push({ employeeId: record.employee.id, name, reason: "ยังไม่จ่าย — ส่งได้เฉพาะสลิปที่จ่ายแล้ว" });
      continue;
    }
    if (!record.employee.email) {
      skipped.push({ employeeId: record.employee.id, name, reason: "ไม่มีอีเมล" });
      continue;
    }

    const html = renderPayslipEmailHtml({
      record: {
        id: record.id,
        periodLabel: record.periodLabel,
        earnings: record.earnings as unknown as { label: string; amount: number }[],
        deductions: record.deductions as unknown as { label: string; amount: number }[],
        gross: record.gross,
        totalDeductions: record.totalDeductions,
        net: record.net,
        status: record.status,
        note: record.note,
        employee: { employeeCode: record.employee.employeeCode, firstName: record.employee.firstName, lastName: record.employee.lastName },
      },
      company: { name: company.name, legalName: company.legalName, taxId: company.taxId, addressLine: company.addressLine, subDistrict: company.subDistrict, district: company.district, province: company.province, postalCode: company.postalCode, phone: company.phone },
      verifyUrl: `${verifyBaseUrl}/verify/payslip/${record.id}`,
    });

    // One failing address must not stop the rest, and a failure is never counted as sent.
    const delivered = await sendEmail({ to: record.employee.email, subject: `สลิปเงินเดือน ${record.periodLabel}`, html }).catch(
      () => false,
    );
    if (delivered) {
      sent.push(record.employee.id);
    } else {
      skipped.push({ employeeId: record.employee.id, name, reason: "ส่งอีเมลไม่สำเร็จ ตรวจการตั้งค่าอีเมลของระบบ" });
    }
  }

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "payroll.send_email",
    entity: "PayrollRecord",
    after: { sent: sent.length, skipped: skipped.length },
    ...meta,
  });

  return { sent, skipped };
}
