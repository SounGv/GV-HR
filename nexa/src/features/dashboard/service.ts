import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/auth/rbac";
import type { RequestStep } from "@/features/workflow/types";
import { getRemainingBalance, isCompanyLeaveQuotaConfigured, isDailyCompensation } from "@/features/leave/service";
import { LEAVE_TYPE_LABEL } from "@/features/leave/labels";
import { bangkokParts } from "@/lib/datetime";
import { hasSwapApproveAll } from "@/features/shift/service";

/** The three paid leave types that actually deduct an annual quota (see `deductsBalance`) — UNPAID/OTHER have no meaningful "remaining" to show. */
const LEAVE_TYPES_FOR_SUMMARY = ["ANNUAL", "SICK", "PERSONAL"] as const;

export interface DashboardActions {
  approvals: { leave: number; overtime: number; correction: number; expense: number; loan: number; workflow: number; shiftSwap: number };
  myPending: number;
  /** All of my own leave/OT/expense/workflow requests, any status — for a
   * "how many have I filed" glance stat, distinct from myPending's "how many
   * still need a decision" (mobile Home's "สรุปของฉัน"/"คำขอของฉัน" tile). */
  myTotal: number;
  shiftToday: { name: string; startTime: string; endTime: string } | null;
}

/**
 * "What needs my attention" — pending approvals routed to me (as a manager /
 * role-based approver) plus my own open items. Company-scoped and role-aware,
 * so the dashboard adapts to whoever is viewing it.
 */
export async function getActionCenter(
  companyId: string,
  employeeId: string | null,
  roles: string[],
  perms: string[],
): Promise<DashboardActions> {
  const reportIds = employeeId
    ? (
        await prisma.employee.findMany({
          where: { companyId, managerId: employeeId, deletedAt: null },
          select: { id: true },
        })
      ).map((r) => r.id)
    : [];

  const hasReports = reportIds.length > 0;
  const reportFilter = { companyId, deletedAt: null, status: "PENDING" as const };
  // Company-wide approvers do not count their own requests: approving one's own request is refused.
  const notMine = employeeId ? { employeeId: { not: employeeId } } : {};

  // Bangkok calendar day (the server runs in UTC, where "today" is still
  // yesterday until 07:00 Bangkok time).
  const todayUtc = bangkokParts().dateUTC;

  // Sequential, not Promise.all — this app's pooled connection runs with
  // connection_limit=1, where concurrent Prisma calls can throw P2024
  // instead of all completing (same reasoning documented at every other
  // call site in this codebase). To keep this page fast anyway, "my
  // pending" and "my total" for each request type are read off a single
  // findMany (just the status column) instead of two separate count()
  // round trips — same data, half the queries, no raw SQL involved.
  // HR-level approvers (leave:approve / overtime:approve, incl. via the
  // "leave:*"/"overtime:*" wildcard) act company-wide, not just on their own
  // direct reports — same rule listLeave/listOvertime apply for the "team"
  // scope, so the count here has to match what the Approvals tab actually
  // shows or the tile silently disappears (data.approvals[key] === 0 hides
  // it) even though there are real pending requests to act on.
  const isHrForLeave = can(perms, "leave:approve");
  const isHrForOvertime = can(perms, "overtime:approve");
  const leave = isHrForLeave
    ? await prisma.leaveRequest.count({ where: { ...reportFilter, ...notMine } })
    : hasReports
      ? await prisma.leaveRequest.count({ where: { ...reportFilter, employeeId: { in: reportIds } } })
      : 0;
  const overtime = isHrForOvertime
    ? await prisma.overtimeRequest.count({ where: { ...reportFilter, ...notMine } })
    : hasReports
      ? await prisma.overtimeRequest.count({ where: { ...reportFilter, employeeId: { in: reportIds } } })
      : 0;
  // Attendance corrections follow the same rule (HR-level = attendance:approve,
  // listAttendanceCorrections applies it for the "team" scope) — they were the
  // one approval type missing from this banner and from the sidebar badge.
  const correction = can(perms, "attendance:approve")
    ? await prisma.attendanceCorrectionRequest.count({ where: { ...reportFilter, ...notMine } })
    : hasReports
      ? await prisma.attendanceCorrectionRequest.count({ where: { ...reportFilter, employeeId: { in: reportIds } } })
      : 0;
  // Expense claims and company loans are decided only by expense:approve holders, company-wide (the decide routes
  // require it; listExpenses/listLoans give them the whole company). A manager without it cannot act on a report's
  // claim, so it is not counted for them, and nobody counts their own.
  const isFinance = can(perms, "expense:approve");
  const expense = isFinance ? await prisma.expenseClaim.count({ where: { ...reportFilter, ...notMine } }) : 0;
  const loan = isFinance ? await prisma.companyLoanRequest.count({ where: { ...reportFilter, ...notMine } }) : 0;
  // Shift swap requests: the requester's manager, or a shift:approve holder for any (same rule as decideSwapRequest
  // and the swap inbox); nobody counts their own, which decideSwapRequest refuses.
  const swapPending = { companyId, status: "PENDING" as const };
  const shiftSwap = hasSwapApproveAll(perms)
    ? await prisma.shiftSwapRequest.count({ where: { ...swapPending, ...(employeeId ? { requesterEmployeeId: { not: employeeId } } : {}) } })
    : hasReports
      ? await prisma.shiftSwapRequest.count({ where: { ...swapPending, requesterEmployee: { managerId: employeeId } } })
      : 0;
  // Same cap + order as workflow inbox (listRequests scope=inbox) so the home
  // count does not silently drop older pending requests the inbox still shows.
  const pendingRequests = await prisma.approvalRequest.findMany({
    where: { companyId, status: "PENDING" },
    select: { steps: true, currentStep: true, requesterEmployeeId: true },
    orderBy: { createdAt: "desc" },
    take: 5000,
  });
  const myLeaveRows = employeeId
    ? await prisma.leaveRequest.findMany({ where: { companyId, deletedAt: null, employeeId }, select: { status: true } })
    : [];
  const myOvertimeRows = employeeId
    ? await prisma.overtimeRequest.findMany({ where: { companyId, deletedAt: null, employeeId }, select: { status: true } })
    : [];
  const myCorrectionRows = employeeId
    ? await prisma.attendanceCorrectionRequest.findMany({ where: { companyId, deletedAt: null, employeeId }, select: { status: true } })
    : [];
  const shift = employeeId
    ? await prisma.shiftAssignment.findUnique({
        where: { employeeId_date: { employeeId, date: todayUtc } },
        select: { template: { select: { name: true, startTime: true, endTime: true } } },
      })
    : null;

  const myLeave = myLeaveRows.filter((r) => r.status === "PENDING").length;
  const myOvertime = myOvertimeRows.filter((r) => r.status === "PENDING").length;

  const roleSet = new Set(roles);
  const workflow = pendingRequests.filter((r) => {
    if (r.requesterEmployeeId === employeeId) return false;
    const steps = (r.steps as unknown as RequestStep[]) ?? [];
    const step = steps[r.currentStep];
    return step ? roleSet.has(step.approverRole) : false;
  }).length;

  return {
    approvals: { leave, overtime, correction, expense, loan, workflow, shiftSwap },
    // The same three kinds "คำขอของฉัน" (/requests) lists — leave, OT and time corrections —
    // so the number on the home page matches what opens. Expense claims and workflow
    // requests have their own pages.
    myPending: myLeave + myOvertime + myCorrectionRows.filter((r) => r.status === "PENDING").length,
    myTotal: myLeaveRows.length + myOvertimeRows.length + myCorrectionRows.length,
    shiftToday: shift?.template ?? null,
  };
}

export interface LeaveBalanceSummary {
  type: string;
  label: string;
  remaining: number;
  /** False when `remaining` is just the historical system fallback (10/30/3)
   * because HR hasn't configured a real day-quota yet — see leave/service.ts. */
  configured: boolean;
}

export interface MySnapshot {
  clockInAt: string | null;
  clockOutAt: string | null;
  leaveBalances: LeaveBalanceSummary[];
  latestPayslip: { periodLabel: string; net: number } | null;
  recognition: { star: number; award: number; heart: number; point: number };
}

/**
 * Personal "for me" snapshot shown on the dashboard — today's clock status,
 * remaining leave balance, latest payslip, and recognition tally. Company-wide
 * KPIs above are abstract to an individual contributor; this is the part of
 * the dashboard that's actually about them.
 */
export async function getMySnapshot(
  companyId: string,
  employeeId: string,
  /** Pay figures are HR/finance-only — ordinary employees get `latestPayslip: null` and nothing is even queried. */
  includePayslip = false,
): Promise<MySnapshot> {
  const bkk = bangkokParts();
  const year = bkk.year;
  const todayStart = bkk.dateUTC;

  // Sequential, not Promise.all — connection_limit=1 (see getActionCenter above).
  const today = await prisma.attendanceRecord.findFirst({
    where: { companyId, employeeId, workDate: todayStart, deletedAt: null },
    select: { clockInAt: true, clockOutAt: true },
  });
  // Daily-wage employees show a real, deliberate 0 (not "not configured") —
  // see leave/service.ts's isDailyCompensation.
  const isDaily = await isDailyCompensation(employeeId);
  const daysConfigured = isDaily ? true : await isCompanyLeaveQuotaConfigured(companyId);
  const leaveBalances: LeaveBalanceSummary[] = [];
  for (const type of LEAVE_TYPES_FOR_SUMMARY) {
    leaveBalances.push({
      type,
      label: LEAVE_TYPE_LABEL[type],
      remaining: await getRemainingBalance(companyId, employeeId, type, year),
      configured: daysConfigured,
    });
  }
  const latestPayslip = includePayslip
    ? await prisma.payrollRecord.findFirst({
        where: { companyId, employeeId },
        orderBy: { period: "desc" },
        select: { periodLabel: true, net: true },
      })
    : null;
  const recognitionRows = await prisma.recognition.groupBy({
    by: ["type"],
    where: { companyId, employeeId, deletedAt: null },
    _count: { _all: true },
    _sum: { points: true },
  });

  const recognition = { star: 0, award: 0, heart: 0, point: 0 };
  for (const row of recognitionRows) {
    if (row.type === "STAR") recognition.star = row._count._all;
    else if (row.type === "AWARD") recognition.award = row._count._all;
    else if (row.type === "HEART") recognition.heart = row._count._all;
    else if (row.type === "POINT") recognition.point = row._sum.points ?? 0;
  }

  return {
    clockInAt: today?.clockInAt?.toISOString() ?? null,
    clockOutAt: today?.clockOutAt?.toISOString() ?? null,
    leaveBalances,
    latestPayslip: latestPayslip ? { periodLabel: latestPayslip.periodLabel, net: Number(latestPayslip.net) } : null,
    recognition,
  };
}

export interface DashboardSummary {
  headcount: number;
  active: number;
  onLeave: number;
  newThisMonth: number;
  presentToday: number;
  lateToday: number;
  onLeaveToday: number;
  otHoursToday: number;
  attendanceRate: number; // % of active present today
  byDepartment: { id: string | null; name: string; count: number }[];
  byStatus: { status: string; count: number }[];
  byEmploymentType: { type: string; count: number }[];
}

/**
 * Real, company-scoped headcount analytics derived from the Employee table.
 * `employeeWhere` narrows every count/query down to a subset of employees —
 * used only by the AI Assistant's scoped access (see `src/lib/ai/scope.ts`);
 * the real dashboard page never passes it, so its behavior is unchanged.
 */
export async function getDashboardSummary(
  companyId: string,
  employeeWhere?: Prisma.EmployeeWhereInput,
): Promise<DashboardSummary> {
  const bkk = bangkokParts();
  const startOfMonth = new Date(Date.UTC(bkk.year, bkk.month - 1, 1));

  const activeFilter = { companyId, deletedAt: null, ...(employeeWhere ?? {}) };
  // People still working. Resigned / terminated / suspended rows stay in the table
  // (deletedAt is only for removed records), so counting `activeFilter` alone kept
  // them in "พนักงานทั้งหมด" (97 instead of 94 after 3 resignations, 13 Nov 2026).
  const workingFilter = { ...activeFilter, status: { in: ["ACTIVE" as const, "ON_LEAVE" as const] } };

  const todayStart = bkk.dateUTC;
  const todayEnd = new Date(todayStart.getTime() + 86_400_000);

  // Only resolved when scoped — the unscoped (real dashboard) path never
  // needs a concrete id list since it filters attendance/leave/OT by
  // companyId alone.
  const scopedIds = employeeWhere
    ? (await prisma.employee.findMany({ where: activeFilter, select: { id: true } })).map((e) => e.id)
    : null;
  const employeeIdFilter = scopedIds ? { employeeId: { in: scopedIds } } : {};

  // Sequential, not Promise.all — connection_limit=1 (see getActionCenter above).
  const headcount = await prisma.employee.count({ where: workingFilter });
  const active = await prisma.employee.count({ where: { ...activeFilter, status: "ACTIVE" } });
  const onLeave = await prisma.employee.count({ where: { ...activeFilter, status: "ON_LEAVE" } });
  const newThisMonth = await prisma.employee.count({ where: { ...workingFilter, hireDate: { gte: startOfMonth } } });
  const presentToday = await prisma.attendanceRecord.count({
    where: { companyId, deletedAt: null, workDate: { gte: todayStart, lt: todayEnd }, clockInAt: { not: null }, ...employeeIdFilter },
  });
  const lateToday = await prisma.attendanceRecord.count({
    where: { companyId, deletedAt: null, workDate: { gte: todayStart, lt: todayEnd }, status: "LATE", ...employeeIdFilter },
  });
  const onLeaveTodayRows = await prisma.leaveRequest.findMany({
    // Day leave only: an hour of leave does not take the person out of the day.
    where: { companyId, deletedAt: null, status: "APPROVED", unit: "DAY", startDate: { lt: todayEnd }, endDate: { gte: todayStart }, ...employeeIdFilter },
    select: { employeeId: true },
  });
  const otTodayAgg = await prisma.overtimeRequest.aggregate({
    _sum: { hours: true },
    where: { companyId, deletedAt: null, status: "APPROVED", date: { gte: todayStart, lt: todayEnd }, ...employeeIdFilter },
  });
  const byDeptRaw = await prisma.employee.groupBy({
    by: ["departmentId"],
    where: workingFilter,
    _count: { _all: true },
  });
  const byStatusRaw = await prisma.employee.groupBy({
    by: ["status"],
    where: activeFilter,
    _count: { _all: true },
  });
  const byTypeRaw = await prisma.employee.groupBy({
    by: ["employmentType"],
    where: workingFilter,
    _count: { _all: true },
  });
  const depts = await prisma.department.findMany({
    where: { companyId, deletedAt: null },
    select: { id: true, name: true },
  });

  const deptName = new Map(depts.map((d) => [d.id, d.name]));
  const onLeaveToday = new Set(onLeaveTodayRows.map((r) => r.employeeId)).size;
  const otHoursToday = Math.round((otTodayAgg._sum.hours ?? 0) * 10) / 10;
  const attendanceRate = active > 0 ? Math.round((presentToday / active) * 1000) / 10 : 0;

  return {
    headcount,
    active,
    onLeave,
    newThisMonth,
    presentToday,
    lateToday,
    onLeaveToday,
    otHoursToday,
    attendanceRate,
    byDepartment: byDeptRaw
      .map((r) => ({
        id: r.departmentId ?? null,
        name: r.departmentId ? (deptName.get(r.departmentId) ?? "ไม่ระบุ") : "ไม่ระบุ",
        count: r._count._all,
      }))
      .sort((a, b) => b.count - a.count),
    byStatus: byStatusRaw.map((r) => ({ status: r.status, count: r._count._all })),
    byEmploymentType: byTypeRaw.map((r) => ({ type: r.employmentType, count: r._count._all })),
  };
}

export interface AttendanceTrendPoint {
  date: string; // "YYYY-MM-DD"
  label: string; // "26 ส.ค."
  present: number;
  late: number;
  absent: number;
  leave: number;
  otHours: number;
}

const THAI_MONTH_SHORT = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];

/**
 * Day-by-day attendance/leave/OT trend for the last `days` business days —
 * "absent" isn't a status anything ever writes (same as the report/payroll
 * absence logic elsewhere): a business day this employee has no clock-in and
 * no approved leave, and it isn't a holiday. `active` is snapshotted once
 * (today's headcount) rather than reconstructed historically — a reasonable
 * approximation for a trend chart, not a payroll-grade figure.
 */
export async function getAttendanceTrend(companyId: string, days = 14): Promise<AttendanceTrendPoint[]> {
  const DAY_MS = 86_400_000;
  const bkk = bangkokParts();
  const end = new Date(Date.UTC(bkk.year, bkk.month - 1, bkk.day + 1));
  const start = new Date(end.getTime() - days * DAY_MS);

  // Sequential, not Promise.all — connection_limit=1 (see getActionCenter above).
  const activeCount = await prisma.employee.count({ where: { companyId, deletedAt: null, status: "ACTIVE" } });
  const records = await prisma.attendanceRecord.findMany({
    where: { companyId, deletedAt: null, workDate: { gte: start, lt: end } },
    select: { workDate: true, status: true, clockInAt: true, employeeId: true },
  });
  const holidays = await prisma.holiday.findMany({ where: { companyId, deletedAt: null, date: { gte: start, lt: end } }, select: { date: true } });
  const leaves = await prisma.leaveRequest.findMany({
    where: { companyId, deletedAt: null, status: "APPROVED", unit: "DAY", startDate: { lt: end }, endDate: { gte: start } },
    select: { startDate: true, endDate: true, employeeId: true },
  });
  const otRows = await prisma.overtimeRequest.groupBy({
    by: ["date"],
    where: { companyId, deletedAt: null, status: "APPROVED", date: { gte: start, lt: end } },
    _sum: { hours: true },
  });

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const holidaySet = new Set(holidays.map((h) => iso(h.date)));
  const otByDate = new Map(otRows.map((r) => [iso(r.date), r._sum.hours ?? 0]));

  const recordsByDate = new Map<string, typeof records>();
  for (const r of records) {
    const key = iso(r.workDate);
    const list = recordsByDate.get(key) ?? [];
    list.push(r);
    recordsByDate.set(key, list);
  }

  const points: AttendanceTrendPoint[] = [];
  for (let d = new Date(start); d.getTime() < end.getTime(); d = new Date(d.getTime() + DAY_MS)) {
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue; // weekend
    const key = iso(d);
    if (holidaySet.has(key)) continue;

    const dayRecords = recordsByDate.get(key) ?? [];
    const present = dayRecords.filter((r) => r.clockInAt).length;
    const late = dayRecords.filter((r) => r.status === "LATE").length;
    // On leave = approved day leave (hourly leave is not a day off) and no scan that day, so nobody is counted twice.
    const punchedIds = new Set(dayRecords.filter((r) => r.clockInAt).map((r) => r.employeeId));
    const onLeaveEmployeeIds = new Set(
      leaves.filter((l) => l.startDate.getTime() <= d.getTime() && l.endDate.getTime() >= d.getTime() && !punchedIds.has(l.employeeId)).map((l) => l.employeeId),
    );
    const absent = Math.max(0, activeCount - present - onLeaveEmployeeIds.size);

    points.push({
      date: key,
      label: `${d.getUTCDate()} ${THAI_MONTH_SHORT[d.getUTCMonth()]}`,
      present,
      late,
      absent,
      leave: onLeaveEmployeeIds.size,
      otHours: Math.round((otByDate.get(key) ?? 0) * 10) / 10,
    });
  }

  return points;
}

export interface DepartmentWatchRow {
  name: string;
  absent: number;
  late: number;
}

/**
 * "Which departments need attention" — late + absent occurrences per
 * department over the last `days` days, descending. Reuses the same absence
 * derivation as `getAttendanceTrend` but bucketed by department instead of
 * by day, so HR gets a ranked list to focus on instead of just a companywide
 * trend line.
 */
export async function getDepartmentWatchlist(companyId: string, days = 30): Promise<DepartmentWatchRow[]> {
  const DAY_MS = 86_400_000;
  const bkk = bangkokParts();
  const end = new Date(Date.UTC(bkk.year, bkk.month - 1, bkk.day + 1));
  const start = new Date(end.getTime() - days * DAY_MS);

  // Sequential, not Promise.all — connection_limit=1 (see getActionCenter above).
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, status: "ACTIVE" },
    select: { id: true, departmentId: true, hireDate: true, terminationDate: true, department: { select: { name: true } } },
  });
  const records = await prisma.attendanceRecord.findMany({
    where: { companyId, deletedAt: null, workDate: { gte: start, lt: end } },
    select: { workDate: true, status: true, clockInAt: true, employeeId: true },
  });
  const holidays = await prisma.holiday.findMany({ where: { companyId, deletedAt: null, date: { gte: start, lt: end } }, select: { date: true } });
  const leaves = await prisma.leaveRequest.findMany({
    where: { companyId, deletedAt: null, status: "APPROVED", unit: "DAY", startDate: { lt: end }, endDate: { gte: start } },
    select: { startDate: true, endDate: true, employeeId: true },
  });

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const holidaySet = new Set(holidays.map((h) => iso(h.date)));
  const deptById = new Map(employees.map((e) => [e.id, e.department?.name ?? "ไม่ระบุแผนก"]));

  const recordsByEmployeeDay = new Map<string, { status: string; clockInAt: Date | null }>();
  for (const r of records) {
    recordsByEmployeeDay.set(`${r.employeeId}|${iso(r.workDate)}`, r);
  }
  const leavesByEmployee = new Map<string, { startDate: Date; endDate: Date }[]>();
  for (const l of leaves) {
    const list = leavesByEmployee.get(l.employeeId) ?? [];
    list.push(l);
    leavesByEmployee.set(l.employeeId, list);
  }

  const scoreByDept = new Map<string, { absent: number; late: number }>();
  for (const emp of employees) {
    const deptName = deptById.get(emp.id) ?? "ไม่ระบุแผนก";
    const myLeaves = leavesByEmployee.get(emp.id) ?? [];
    for (let d = new Date(start); d.getTime() < end.getTime(); d = new Date(d.getTime() + DAY_MS)) {
      const dow = d.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      const key = iso(d);
      if (holidaySet.has(key)) continue;
      // Not absent before the person was hired or after they left.
      if (emp.hireDate && key < iso(emp.hireDate)) continue;
      if (emp.terminationDate && key > iso(emp.terminationDate)) continue;
      const onLeave = myLeaves.some((l) => l.startDate.getTime() <= d.getTime() && l.endDate.getTime() >= d.getTime());
      if (onLeave) continue;
      const rec = recordsByEmployeeDay.get(`${emp.id}|${key}`);
      const row = scoreByDept.get(deptName) ?? { absent: 0, late: 0 };
      if (!rec?.clockInAt) {
        row.absent += 1;
      } else if (rec.status === "LATE") {
        row.late += 1;
      }
      scoreByDept.set(deptName, row);
    }
  }

  return [...scoreByDept.entries()]
    .map(([name, row]) => ({ name, ...row }))
    .filter((r) => r.absent + r.late > 0)
    .sort((a, b) => b.absent + b.late - (a.absent + a.late))
    .slice(0, 10);
}
