import { rubricFor } from "@/features/appraisal-form/rating-labels";
import { summarizeAnswers, type Answer, type SnapQuestion } from "@/features/appraisal-round/answers";
import { pickForm, type RoundSnapshot } from "@/features/appraisal-round/form-snapshot";
import { RATER_LABEL as APPRAISAL_RATER_LABEL } from "@/features/appraisal-round/types";
import { prisma } from "@/lib/prisma";
import { formatDate, loginIdentifier, displayName } from "@/lib/format";
import { STATUS_LABEL, EMPLOYMENT_LABEL } from "@/features/employee/labels";
import type { EmploymentType } from "@/features/employee/types";
import { ATTENDANCE_STATUS_LABEL, WORK_MODE_LABEL } from "@/features/attendance/status-badge";
import { EXPENSE_STATUS_LABEL, EXPENSE_CATEGORY_LABEL } from "@/features/expense/labels";
import { HALF_DAY_PERIOD_LABEL, LEAVE_STATUS_LABEL, LEAVE_TYPE_LABEL } from "@/features/leave/labels";
import { bangkokParts, lateOrPresent, LATE_GRACE_MIN } from "@/lib/datetime";
import { excusedUntil, hhmmToMin, type HourRange } from "@/features/attendance-status/status-rules";
import { resolveShiftMinutesBatch, shiftMinutesFromBatch } from "@/lib/attendance-shift";
import { REPORT_LABELS, type ReportQuery } from "./schema";
import type { ReportResult, ReportSummaryDatum } from "./types";
import { capRowsByDay, laterDate } from "./daily-cap";
import { dayKindOf, isPaidByDay, netWorkedHours } from "./worked-time";
import { absentDays, employedDays, leaveCover, workingDays } from "./work-days";
import { formatLateTime } from "./late-time";
import { summarizeRound, type ScoredPerson } from "./result-insights";
import { attendanceNoteText } from "@/features/attendance/note-text";

const GOAL_STATUS_LABEL: Record<string, string> = {
  NOT_STARTED: "ยังไม่เริ่ม",
  IN_PROGRESS: "กำลังดำเนินการ",
  AT_RISK: "เสี่ยงไม่สำเร็จ",
  COMPLETED: "สำเร็จแล้ว",
  CANCELLED: "ยกเลิก",
};

/** Rolls a per-department accumulator map into the chart-ready summary array, sorted by value desc. */
function toSummary(map: Map<string, number>): ReportSummaryDatum[] {
  return [...map.entries()]
    .map(([label, value]) => ({ label, value: Math.round(value * 10) / 10 }))
    .sort((a, b) => b.value - a.value);
}

function bumpDept(map: Map<string, number>, deptName: string | undefined, amount: number) {
  const key = deptName ?? "ไม่มีแผนก";
  map.set(key, (map.get(key) ?? 0) + amount);
}

/** "09:00" from a minutes-of-day integer — for displaying a resolved shift's
 * start/end alongside the actual clock-in/out, not just using it internally. */
function minutesToHHMM(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Batch-resolve user ids (updatedById/approverUserId etc.) to a display
 * name — the linked employee's real name when there is one, else the login
 * identifier (email/username) for accounts with no employee record. One
 * query for the whole result set instead of N+1 per row. */
async function resolveUserNames(userIds: (string | null | undefined)[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, email: true, username: true, employee: { select: { firstName: true, lastName: true, nickname: true } } },
  });
  return new Map(
    users.map((u) => [u.id, u.employee ? displayName(u.employee) : loginIdentifier(u)]),
  );
}

/** "3 ปี 10 เดือน" from a start date to an end date (months floor; under a month reads "ไม่ถึง 1 เดือน"). */
function tenureLabel(from: Date, to: Date): string {
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() < from.getUTCDate()) months -= 1;
  if (months < 1) return "ไม่ถึง 1 เดือน";
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y ? `${y} ปี` : "", m ? `${m} เดือน` : ""].filter(Boolean).join(" ");
}

/** Daily attendance report limits. Rows are cut by whole days (newest kept) and
 * the result says from which day it is complete — see `truncatedFrom`. */
const ATTENDANCE_DAILY_ROW_LIMIT = 3000;
const ATTENDANCE_DAILY_RECORD_FETCH_LIMIT = 6000;
/** Absence is only reported for people who use the clock-in app: someone with no
 * attendance record at all in the report period or this many days before it is
 * not counted (most staff have no app clock-in history, so counting them would
 * list them as absent every day). */
const ABSENT_ACTIVITY_LOOKBACK_DAYS = 60;

/** Address of one attendance photo. Photos are base64 text in the database
 * (~85 KB each); returning them inside the report made the response tens of MB.
 * The row now carries this URL instead and the browser loads each image only
 * when it scrolls into view. `v` changes whenever the record changes, so the
 * long browser cache can never show a stale photo. */
function photoUrlOf(recordId: string, kind: "in" | "out", updatedAt: Date): string {
  return `/api/attendance/${recordId}/photo?kind=${kind}&v=${updatedAt.getTime()}`;
}

/** [start, end) date window. Defaults to the current calendar month, by the Bangkok calendar. */
function computeRange(q: ReportQuery) {
  const now = bangkokParts();
  const start = q.from
    ? new Date(`${q.from}T00:00:00.000Z`)
    : new Date(Date.UTC(now.year, now.month - 1, 1));
  let end: Date;
  if (q.to) {
    const [y, m, d] = q.to.split("-").map(Number);
    end = new Date(Date.UTC(y, m - 1, d + 1)); // inclusive end-of-day → exclusive
  } else {
    end = new Date(Date.UTC(now.year, now.month - 1, now.day + 1));
  }
  return { start, end };
}

function rangeLabel(start: Date, end: Date): string {
  const s = start.toISOString().slice(0, 10);
  const e = new Date(end.getTime() - 86_400_000).toISOString().slice(0, 10);
  return `${s} ถึง ${e}`;
}

export async function getReport(companyId: string, query: ReportQuery): Promise<ReportResult> {
  const title = REPORT_LABELS[query.type];
  const { start, end } = computeRange(query);
  const label = rangeLabel(start, end);
  // Direct + relation filters to scope reports to one department and/or an
  // AI-granted employee scope (see ReportQuery.employeeWhere) — merged into
  // one place so every report type below picks it up automatically.
  const employeeFilter = {
    ...(query.departmentId ? { departmentId: { in: query.departmentId } } : {}),
    ...(query.employmentType ? { employmentType: { in: query.employmentType } } : {}),
    ...(query.employeeId ? { id: { in: query.employeeId } } : {}),
    ...(query.branchId ? { branchId: { in: query.branchId } } : {}),
    ...(query.costCenterId ? { costCenterId: { in: query.costCenterId } } : {}),
    ...(query.employeeWhere ?? {}),
  };
  // Removed (soft-deleted) people stay out of every report; test accounts and ex-staff must not inflate rows or totals.
  const deptRel = { employee: { ...employeeFilter, deletedAt: null } };
  // Payroll is the exception: a person removed after being paid still belongs in that period's pay report.
  const payrollRel = Object.keys(employeeFilter).length ? { employee: employeeFilter } : {};

  if (query.type === "employees") {
    const emps = await prisma.employee.findMany({
      where: { companyId, deletedAt: null, ...employeeFilter },
      select: {
        employeeCode: true,
        firstName: true,
        lastName: true,
        nickname: true,
        status: true,
        hireDate: true,
        employmentType: true,
        probationEndDate: true,
        terminationDate: true,
        department: { select: { name: true } },
        position: { select: { title: true } },
        branch: { select: { name: true } },
        costCenter: { select: { code: true, name: true } },
        manager: { select: { firstName: true, lastName: true, nickname: true } },
      },
      orderBy: { employeeCode: "asc" },
    });
    // The branch column only helps once people sit in more than one branch; people with no branch do not count as another one.
    const showBranch = new Set(emps.flatMap((e) => (e.branch ? [e.branch.name] : []))).size > 1;
    const nowUtc = new Date();
    const dayMs = 86_400_000;
    return {
      title,
      period: null,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "department", label: "แผนก" },
        { key: "position", label: "ตำแหน่ง" },
        { key: "employmentType", label: "ประเภทการจ้าง" },
        ...(showBranch ? [{ key: "branch", label: "สาขา" }] : []),
        { key: "costCenter", label: "ศูนย์ต้นทุน" },
        { key: "manager", label: "หัวหน้างาน" },
        { key: "status", label: "สถานะ" },
        { key: "hireDate", label: "วันเริ่มงาน" },
        { key: "tenure", label: "อายุงาน" },
        { key: "probation", label: "ครบทดลองงาน" },
      ],
      rows: emps.map((e) => {
        // Tenure runs to the last working day for someone who left, otherwise to today.
        const tenure = e.hireDate ? tenureLabel(e.hireDate, e.terminationDate ?? nowUtc) : "-";
        let probation = "-";
        if (e.probationEndDate && e.status === "ACTIVE") {
          const left = Math.ceil((e.probationEndDate.getTime() - nowUtc.getTime()) / dayMs);
          probation = left >= 0 ? `${formatDate(e.probationEndDate)} (อีก ${left} วัน)` : `${formatDate(e.probationEndDate)} (ผ่านแล้ว)`;
        }
        return {
          code: e.employeeCode,
          name: displayName(e),
          department: e.department?.name ?? "-",
          position: e.position?.title ?? "-",
          employmentType: EMPLOYMENT_LABEL[e.employmentType] ?? e.employmentType,
          branch: e.branch?.name ?? "-",
          costCenter: e.costCenter ? `${e.costCenter.code} ${e.costCenter.name}` : "-",
          manager: e.manager ? displayName(e.manager) : "-",
          status: STATUS_LABEL[e.status],
          hireDate: e.hireDate ? formatDate(e.hireDate) : "-",
          tenure,
          probation,
        };
      }),
    };
  }

  if (query.type === "attendance") {
    // Absent days aren't a stored AttendanceRecord status anywhere in this
    // app (nothing ever writes status: "ABSENT" — see attendance service) —
    // they only exist as "a business day this employee has no record, no
    // approved leave, and it isn't a holiday." So this report has to start
    // from the active-employee roster (not just employees who have a
    // record), and derive absence the same way the calendar view's
    // getMyDayStatus does, aggregated over the period instead of per day.
    // Sequential, not Promise.all — connection_limit=1.
    const employees = await prisma.employee.findMany({
      where: { companyId, deletedAt: null, status: "ACTIVE", ...employeeFilter },
      select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, hireDate: true, terminationDate: true, department: { select: { name: true } } },
    });
    const recs = await prisma.attendanceRecord.findMany({
      where: { companyId, deletedAt: null, workDate: { gte: start, lt: end }, ...deptRel },
      select: {
        status: true,
        workDate: true,
        clockInAt: true,
        clockOutAt: true,
        earlyLeaveOut: true,
        workMode: true,
        employeeId: true,
        employee: { select: { employeeCode: true, employmentType: true } },
      },
    });
    // Minutes late are summed with the daily report's cutoff: the person's real shift start, pushed later by approved hourly leave.
    const shiftMap = await resolveShiftMinutesBatch(companyId, start, end);
    const hourLeaves = await prisma.leaveRequest.findMany({
      where: { companyId, deletedAt: null, status: "APPROVED", unit: "HOUR", startDate: { lt: end }, endDate: { gte: start }, ...deptRel },
      select: { employeeId: true, startDate: true, startTime: true, endTime: true },
    });
    const hourRangesByKey = new Map<string, HourRange[]>();
    for (const l of hourLeaves) {
      const startMin = hhmmToMin(l.startTime);
      const endMin = hhmmToMin(l.endTime);
      if (startMin === null || endMin === null) continue;
      const key = `${l.employeeId}|${l.startDate.toISOString().slice(0, 10)}`;
      hourRangesByKey.set(key, [...(hourRangesByKey.get(key) ?? []), { startMin, endMin }]);
    }
    const holidays = await prisma.holiday.findMany({ where: { companyId, deletedAt: null, date: { gte: start, lt: end } }, select: { date: true } });
    const leaves = await prisma.leaveRequest.findMany({
      where: { companyId, deletedAt: null, status: "APPROVED", startDate: { lt: end }, endDate: { gte: start }, ...deptRel },
      select: {
        startDate: true,
        endDate: true,
        halfDay: true,
        unit: true,
        type: true,
        attachmentUrl: true,
        employee: { select: { employeeCode: true } },
      },
    });
    // Pending requests are invisible from every other angle of this report
    // (the "leave" report type only ever queries APPROVED) — surfaced here
    // as a per-employee count so HR sees what's still awaiting a decision,
    // not just what's already settled.
    const pendingLeaves = await prisma.leaveRequest.groupBy({
      by: ["employeeId"],
      where: { companyId, deletedAt: null, status: "PENDING", startDate: { lt: end }, endDate: { gte: start }, ...deptRel },
      _count: { _all: true },
    });
    const ots = await prisma.overtimeRequest.groupBy({
      by: ["employeeId"],
      where: { companyId, deletedAt: null, status: "APPROVED", date: { gte: start, lt: end }, ...deptRel },
      _sum: { hours: true },
    });

    const holidayDates = new Set(holidays.map((h) => h.date.toISOString().slice(0, 10)));
    // A month still in progress only counts working days up to today (Bangkok): a day that hasn't happened yet
    // can't be scheduled or missed. Each person's days also start at their hire date and stop at their termination date.
    const isoDay = (d: Date) => d.toISOString().slice(0, 10);
    const todayBkk = isoDay(bangkokParts().dateUTC);
    const businessDayList = workingDays(isoDay(start), isoDay(new Date(end.getTime() - 86_400_000)), todayBkk, holidayDates);
    const personDays = new Map<string, { days: string[]; daySet: Set<string>; punched: Set<string>; cover: Map<string, number> }>();
    for (const e of employees) {
      const days = employedDays(businessDayList, e.hireDate ? isoDay(e.hireDate) : null, e.terminationDate ? isoDay(e.terminationDate) : null);
      personDays.set(e.employeeCode, { days, daySet: new Set(days), punched: new Set(), cover: new Map() });
    }

    const map = new Map<
      string,
      {
        name: string; present: number; late: number; hours: number; leave: number; earlyLeave: number;
        onsite: number; wfh: number; outside: number; otHours: number; noClockOut: number;
        sick: number; personal: number; annual: number; unpaidOther: number; maternity: number;
        attachedLeaves: number; pendingLeave: number; lateMinutes: number;
      }
    >();
    for (const e of employees) {
      map.set(e.employeeCode, {
        name: displayName(e),
        present: 0, late: 0, hours: 0, leave: 0, earlyLeave: 0, onsite: 0, wfh: 0, outside: 0, otHours: 0,
        noClockOut: 0, sick: 0, personal: 0, annual: 0, unpaidOther: 0, maternity: 0, attachedLeaves: 0, pendingLeave: 0, lateMinutes: 0,
      });
    }
    // A day covered by approved leave can still carry status:"LATE" on its
    // AttendanceRecord — e.g. an approved AM half-day leave, then the
    // employee clocks in "late" for the PM half relative to the full-day
    // shift start. Payroll's own absence/late derivation already excludes
    // these (see payroll/service.ts's getAbsenceAndLateByEmployee); this
    // report read the raw stored field directly and disagreed with payroll,
    // showing a "late" occurrence payroll never deducted for. Reuse the same
    // `leaves` rows already loaded above instead of a second query.
    const leaveRangesByCode = new Map<string, { start: Date; end: Date }[]>();
    for (const l of leaves) {
      const list = leaveRangesByCode.get(l.employee.employeeCode) ?? [];
      list.push({ start: l.startDate, end: l.endDate });
      leaveRangesByCode.set(l.employee.employeeCode, list);
    }
    const isOnLeave = (code: string, workDate: Date) =>
      (leaveRangesByCode.get(code) ?? []).some((r) => r.start.getTime() <= workDate.getTime() && workDate.getTime() <= r.end.getTime());

    const deptLate = new Map<string, number>();
    for (const r of recs) {
      const row = map.get(r.employee.employeeCode);
      if (!row) continue; // e.g. an inactive employee's leftover record
      // A scan counts as a day present only on a working day the person was employed (not a weekend or holiday).
      if (r.clockInAt) {
        const pd = personDays.get(r.employee.employeeCode);
        const day = isoDay(r.workDate);
        if (pd?.daySet.has(day)) pd.punched.add(day);
      }
      if (r.status === "LATE" && !isOnLeave(r.employee.employeeCode, r.workDate)) {
        row.late += 1;
        if (r.clockInAt) {
          const shift = shiftMinutesFromBatch(shiftMap, r.employeeId, r.workDate, r.employee.employmentType);
          const lateFrom = Math.max(shift.startMin, excusedUntil(hourRangesByKey.get(`${r.employeeId}|${isoDay(r.workDate)}`) ?? [], shift.startMin) ?? 0);
          row.lateMinutes += Math.max(0, bangkokParts(r.clockInAt).minutesOfDay - lateFrom);
        }
      }
      if (r.earlyLeaveOut) row.earlyLeave += 1;
      if (r.clockInAt && !r.clockOutAt) row.noClockOut += 1;
      if (r.clockInAt) {
        if (r.workMode === "WFH") row.wfh += 1;
        else if (r.workMode === "OUTSIDE") row.outside += 1;
        else row.onsite += 1;
      }
      if (r.clockInAt && r.clockOutAt) row.hours += (r.clockOutAt.getTime() - r.clockInAt.getTime()) / 3_600_000;
    }
    for (const l of leaves) {
      const row = map.get(l.employee.employeeCode);
      if (!row) continue;
      // Working days inside the report range and up to today; 0.5 for a half day. Hourly leave counts no whole days.
      const pd = personDays.get(l.employee.employeeCode);
      const cover = pd && l.unit === "DAY" ? leaveCover({ startIso: isoDay(l.startDate), endIso: isoDay(l.endDate), halfDay: l.halfDay }, pd.daySet) : new Map<string, number>();
      let days = 0;
      for (const [day, part] of cover) {
        days += part;
        pd!.cover.set(day, Math.min(1, (pd!.cover.get(day) ?? 0) + part));
      }
      row.leave += days;
      if (l.type === "SICK") row.sick += days;
      else if (l.type === "PERSONAL") row.personal += days;
      else if (l.type === "ANNUAL") row.annual += days;
      else if (l.type === "MATERNITY") row.maternity += days;
      else row.unpaidOther += days; // UNPAID/OTHER/HOLIDAY_SWAP
      if (l.attachmentUrl) row.attachedLeaves += 1;
    }
    for (const p of pendingLeaves) {
      const code = employees.find((e) => e.id === p.employeeId)?.employeeCode;
      const row = code ? map.get(code) : undefined;
      if (row) row.pendingLeave += p._count._all;
    }
    const codeById = new Map(employees.map((e) => [e.id, e.employeeCode]));
    for (const o of ots) {
      const code = codeById.get(o.employeeId);
      const row = code ? map.get(code) : undefined;
      if (row) row.otHours += o._sum.hours ?? 0;
    }
    for (const [code, v] of map) {
      v.present = personDays.get(code)?.punched.size ?? 0;
      if (v.late > 0) {
        const emp = employees.find((e) => e.employeeCode === code);
        bumpDept(deptLate, emp?.department?.name, v.late);
      }
    }
    // People who have never used the clock-in app (no scan in the period or the lookback before it) would otherwise read
    // as absent every working day; shown as "-" instead (owner, 2026-11-26: only the warehouse uses the scan so far).
    const noScanCodes = new Set<string>();
    if (query.maskNoScan) {
      const lookbackStart = new Date(start.getTime() - ABSENT_ACTIVITY_LOOKBACK_DAYS * 86_400_000);
      const scanned = await prisma.attendanceRecord.groupBy({
        by: ["employeeId"],
        where: { companyId, deletedAt: null, clockInAt: { not: null }, workDate: { gte: lookbackStart, lt: end }, ...deptRel },
      });
      const scannedIds = new Set(scanned.map((x) => x.employeeId));
      for (const e of employees) if (!scannedIds.has(e.id)) noScanCodes.add(e.employeeCode);
    }
    return {
      title,
      period: label,
      ...(noScanCodes.size
        ? {
            footnote: `ยังไม่ใช้การลงเวลาในแอป ${noScanCodes.size} คน (ไม่มีบันทึกการลงเวลาในช่วงนี้และ ${ABSENT_ACTIVITY_LOOKBACK_DAYS} วันก่อนหน้า) แสดงเป็น - ในช่อง วันมาทำงาน ถึง ชั่วโมงรวม และไม่นับเป็นขาดงาน ส่วนวันลาที่อนุมัติแล้วยังแสดงตามจริง`,
          }
        : {}),
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        // Grouped like Favpo's monthly report: each group's heading says what the counts under it are (days unless stated).
        { key: "scheduled", group: "วันทำงาน", label: "ตามกำหนด", numeric: true },
        { key: "present", group: "วันทำงาน", label: "มาทำงาน", numeric: true },
        { key: "rate", group: "วันทำงาน", label: "% มาทำงาน", numeric: true },
        { key: "late", group: "มาสาย", label: "ครั้ง", numeric: true, dashZero: true },
        { key: "lateTime", group: "มาสาย", label: "เวลาสายรวม (ชม:นาที)", numeric: true, dashZero: true },
        { key: "earlyLeave", group: "ออกก่อนเวลา", label: "ครั้ง", numeric: true, dashZero: true },
        { key: "noClockOut", group: "ไม่มีเวลาออกงาน", label: "วัน", numeric: true, dashZero: true },
        { key: "absent", group: "ขาดงาน", label: "วัน", numeric: true, dashZero: true },
        { key: "sick", group: "ลา (วัน)", label: "ป่วย", numeric: true, dashZero: true },
        { key: "personal", group: "ลา (วัน)", label: "กิจ", numeric: true, dashZero: true },
        { key: "annual", group: "ลา (วัน)", label: "พักร้อน", numeric: true, dashZero: true },
        { key: "unpaidOther", group: "ลา (วัน)", label: "ไม่รับค่าจ้างและอื่นๆ", numeric: true, dashZero: true },
        { key: "maternity", group: "ลา (วัน)", label: "ลาคลอด", numeric: true, dashZero: true },
        { key: "leave", group: "ลา (วัน)", label: "รวม", numeric: true, dashZero: true },
        { key: "pendingLeave", group: "ใบลา (ใบ)", label: "รออนุมัติ", numeric: true, dashZero: true },
        { key: "attachedLeaves", group: "ใบลา (ใบ)", label: "มีเอกสารแนบ", numeric: true, dashZero: true, extra: true },
        { key: "onsite", group: "ที่ทำงาน (วัน)", label: "สำนักงาน", numeric: true, extra: true },
        { key: "wfh", group: "ที่ทำงาน (วัน)", label: "WFH", numeric: true, dashZero: true, extra: true },
        { key: "outside", group: "ที่ทำงาน (วัน)", label: "นอกสถานที่", numeric: true, dashZero: true, extra: true },
        { key: "hours", group: "เวลา", label: "ชั่วโมงรวม", numeric: true, extra: true },
        { key: "otHours", group: "เวลา", label: "OT (ชม.)", numeric: true, dashZero: true, extra: true },
      ],
      rows: [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([code, v]) => {
        const pd = personDays.get(code)!;
        const scheduled = pd.days.length;
        const row = {
        code,
        name: v.name,
        scheduled,
        present: v.present,
        rate: scheduled > 0 ? Math.round((v.present / scheduled) * 1000) / 10 : 0,
        late: v.late,
        lateTime: formatLateTime(v.lateMinutes),
        earlyLeave: v.earlyLeave,
        noClockOut: v.noClockOut,
        sick: Math.round(v.sick * 10) / 10,
        personal: Math.round(v.personal * 10) / 10,
        annual: Math.round(v.annual * 10) / 10,
        unpaidOther: Math.round(v.unpaidOther * 10) / 10,
        maternity: Math.round(v.maternity * 10) / 10,
        leave: Math.round(v.leave * 10) / 10,
        attachedLeaves: v.attachedLeaves,
        pendingLeave: v.pendingLeave,
        absent: Math.round(absentDays(pd.days, pd.punched, pd.cover) * 10) / 10,
        onsite: v.onsite,
        wfh: v.wfh,
        outside: v.outside,
        hours: Math.round(v.hours * 10) / 10,
        otHours: Math.round(v.otHours * 10) / 10,
        };
        return noScanCodes.has(code)
          ? { ...row, present: "-", rate: "-", late: "-", lateTime: "-", earlyLeave: "-", noClockOut: "-", absent: "-", onsite: "-", wfh: "-", outside: "-", hours: "-" }
          : row;
      }),
      summary: toSummary(deptLate),
      summaryLabel: "จำนวนวันมาสายตามแผนก",
      summaryUnit: "วัน",
    };
  }

  if (query.type === "attendance_daily") {
    // Sequential, not Promise.all — connection_limit=1.
    const iso10 = (d: Date) => d.toISOString().slice(0, 10);
    const recsFetched = await prisma.attendanceRecord.findMany({
      where: { companyId, deletedAt: null, workDate: { gte: start, lt: end }, ...deptRel },
      select: {
        id: true,
        updatedAt: true,
        employeeId: true,
        workDate: true,
        clockInAt: true,
        clockOutAt: true,
        breakStartAt: true,
        breakEndAt: true,
        status: true,
        workMode: true,
        note: true,
        clockOutNote: true,
        clockInBranchId: true,
        clockInDistance: true,
        // No clockInPhotoUrl / clockOutPhotoUrl here: each is an inline base64
        // image (~260 KB). Over 30 days that was ~295 MB per query, the stream
        // got cut mid-way and every cut left a pooled connection stuck
        // "idle in transaction" until the pool ran out (2026-11-13 outage).
        // Which rows have a photo is read below as ids only.
        updatedById: true,
        employee: {
          select: {
            employeeCode: true,
            firstName: true,
            lastName: true,
            nickname: true,
            employmentType: true,
            compensationType: true,
            department: { select: { name: true } },
          },
        },
      },
      orderBy: [{ workDate: "desc" }, { employee: { employeeCode: "asc" } }],
      take: ATTENDANCE_DAILY_RECORD_FETCH_LIMIT + 1,
    });
    // Safety bound on the query itself: past this many records, keep only whole
    // days (newest first) and remember where coverage starts.
    const fetchCap = capRowsByDay(
      recsFetched.map((r) => ({ dateIso: iso10(r.workDate), rec: r })),
      ATTENDANCE_DAILY_RECORD_FETCH_LIMIT,
    );
    const recs = fetchCap.kept.map((x) => x.rec);
    // Which kept rows have a photo, as ids only (the images stay in the database;
    // /api/attendance/[id]/photo serves each one on its own).
    const keptIds = recs.map((r) => r.id);
    const inPhotoIds = new Set(
      keptIds.length === 0
        ? []
        : (
            await prisma.attendanceRecord.findMany({
              where: { id: { in: keptIds }, clockInPhotoUrl: { not: null } },
              select: { id: true },
            })
          ).map((r) => r.id),
    );
    const outPhotoIds = new Set(
      keptIds.length === 0
        ? []
        : (
            await prisma.attendanceRecord.findMany({
              where: { id: { in: keptIds }, clockOutPhotoUrl: { not: null } },
              select: { id: true },
            })
          ).map((r) => r.id),
    );
    // Both internal-only callers that skip name resolution (see includeNames
    // on ReportQuery) also never read the "ที่ตั้ง" column, so the branch
    // lookup is skipped alongside it — one less query at the row counts this
    // report type runs at.
    const includeNames = query.includeNames !== false;
    const branches = includeNames
      ? await prisma.branch.findMany({ where: { companyId }, select: { id: true, name: true } })
      : [];
    // Every status here (not just APPROVED) — "สถานะ OT"/"ผู้อนุมัติ OT" below
    // need to show a still-pending request too, not just go blank for it.
    // The `otByKey` hours sum (the "ชั่วโมง OT" column) only counts APPROVED.
    const ots = await prisma.overtimeRequest.findMany({
      where: { companyId, deletedAt: null, date: { gte: start, lt: end }, ...deptRel },
      select: { employeeId: true, date: true, hours: true, status: true, approverUserId: true, reason: true },
      orderBy: { createdAt: "desc" },
    });
    const shiftMap = await resolveShiftMinutesBatch(companyId, start, end);
    // resolveUserNames is its own DB round trip against up to
    // ATTENDANCE_DAILY_RECORD_FETCH_LIMIT ids — real cost at this row count,
    // not just unused object fields, so callers that never show "แก้ไขโดย"/
    // "ผู้อนุมัติ OT" (e.g. the dashboard's attendance-watch list) skip it.
    const editorNameById = includeNames ? await resolveUserNames(recs.map((r) => r.updatedById)) : new Map<string, string>();
    const otApproverNameById = includeNames
      ? await resolveUserNames(ots.map((o) => o.approverUserId))
      : new Map<string, string>();
    const branchName = new Map(branches.map((b) => [b.id, b.name]));
    const otByKey = new Map<string, number>();
    // One request per (employee, day) is the near-universal case; if more
    // than one somehow exists (e.g. resubmitted after rejection), the most
    // recently created one wins for status/approver — `ots` is already
    // ordered createdAt desc, and a Map only keeps the first value it sees
    // per key.
    const otApprovalByKey = new Map<string, { status: string; approverUserId: string | null; reason: string | null }>();
    for (const o of ots) {
      const key = `${o.employeeId}|${o.date.toISOString().slice(0, 10)}`;
      if (o.status === "APPROVED") otByKey.set(key, (otByKey.get(key) ?? 0) + o.hours);
      if (!otApprovalByKey.has(key)) otApprovalByKey.set(key, { status: o.status, approverUserId: o.approverUserId, reason: o.reason });
    }
    const OT_STATUS_LABEL_SHORT: Record<string, string> = {
      PENDING: "รออนุมัติ",
      APPROVED: "อนุมัติแล้ว",
      REJECTED: "ไม่อนุมัติ",
      CANCELLED: "ยกเลิก",
    };
    const fmtTime = (d: Date | null) =>
      d
        ? new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(d)
        : "-";
    // Same "clock-out minus clock-in" convention as attendance-history.tsx's
    // workedHours() — kept a plain rounded number (not "X.X ชม.") here since
    // the column label already states the unit and this report is also
    // exported straight to CSV.
    const hoursWorked = (clockInAt: Date | null, clockOutAt: Date | null): number | "-" => {
      if (!clockInAt || !clockOutAt) return "-";
      const ms = clockOutAt.getTime() - clockInAt.getTime();
      return ms > 0 ? Math.round((ms / 3_600_000) * 100) / 100 : "-";
    };
    // Minutes late vs. the employee's real shift start when HR scheduled one
    // (ShiftAssignment), else the company default 09:00 — same cutoff
    // lib/datetime.ts's lateOrPresent uses. "-" when on time, early or inside the
    // grace period (LATE_GRACE_MIN), so this column never shows minutes next to a
    // status that says the person was on time.
    const lateMinutesOf = (clockInAt: Date | null, shiftStartMin: number): number | "-" => {
      if (!clockInAt) return "-";
      const late = bangkokParts(clockInAt).minutesOfDay - shiftStartMin;
      return late > LATE_GRACE_MIN ? late : "-";
    };
    // Symmetric to lateMinutesOf, but for clocking out before the shift ends
    // — "-" once clocked out at/after shift end (nothing early to report).
    const earlyMinutesOf = (clockOutAt: Date | null, shiftEndMin: number): number | "-" => {
      if (!clockOutAt) return "-";
      const early = shiftEndMin - bangkokParts(clockOutAt).minutesOfDay;
      return early > 0 ? early : "-";
    };
    const breakMinutesOf = (breakStartAt: Date | null, breakEndAt: Date | null): number | "-" => {
      if (!breakStartAt || !breakEndAt) return "-";
      const ms = breakEndAt.getTime() - breakStartAt.getTime();
      return ms > 0 ? Math.round(ms / 60_000) : "-";
    };
    // Per-record figures for the footnote; summed after the row cap so the
    // totals describe exactly the rows that are returned.
    const recStats: { hours: number | "-"; ot: number; late: number | "-" }[] = [];

    // Approved leave taken by the hour: arriving inside it is not late (same rule as the home page, see excusedUntil).
    const hourLeaves = await prisma.leaveRequest.findMany({
      where: { companyId, deletedAt: null, status: "APPROVED", unit: "HOUR", startDate: { lt: end }, endDate: { gte: start }, ...deptRel },
      select: { employeeId: true, startDate: true, startTime: true, endTime: true },
    });
    const hourRangesByKey = new Map<string, HourRange[]>();
    for (const l of hourLeaves) {
      const startMin = hhmmToMin(l.startTime);
      const endMin = hhmmToMin(l.endTime);
      if (startMin === null || endMin === null) continue;
      const key = `${l.employeeId}|${l.startDate.toISOString().slice(0, 10)}`;
      hourRangesByKey.set(key, [...(hourRangesByKey.get(key) ?? []), { startMin, endMin }]);
    }
    // A day covered by approved leave taken by the day (a half day, say) is not counted late: the monthly summary above and payroll
    // already skip these days, and the home page does the same, so the daily rows must not say "late" for them.
    const dayLeaves = await prisma.leaveRequest.findMany({
      where: { companyId, deletedAt: null, status: "APPROVED", unit: "DAY", startDate: { lt: end }, endDate: { gte: start }, ...deptRel },
      select: { employeeId: true, startDate: true, endDate: true },
    });
    const onDayLeave = (employeeId: string, workDate: Date) =>
      dayLeaves.some((l) => l.employeeId === employeeId && l.startDate.getTime() <= workDate.getTime() && workDate.getTime() <= l.endDate.getTime());
    const rows = recs.map((r) => {
      const hours = hoursWorked(r.clockInAt, r.clockOutAt);
      const byDay = isPaidByDay(r.employee.employmentType, r.employee.compensationType);
      const net = byDay ? netWorkedHours(r.clockInAt, r.clockOutAt) : null;
      const otKey = `${r.employeeId}|${r.workDate.toISOString().slice(0, 10)}`;
      const approvedOt = otByKey.get(otKey);
      const shift = shiftMinutesFromBatch(shiftMap, r.employeeId, r.workDate, r.employee.employmentType);
      // OT counts only when the person asked for it and it was approved. Staying
      // past the shift end without a request is not OT (HR rule, 2026-10-20).
      const otHoursNum = approvedOt ?? 0;
      const otApproval = otApprovalByKey.get(otKey);
      const lateFrom = Math.max(shift.startMin, excusedUntil(hourRangesByKey.get(`${r.employeeId}|${r.workDate.toISOString().slice(0, 10)}`) ?? [], shift.startMin) ?? 0);
      const excusedByLeave = onDayLeave(r.employeeId, r.workDate);
      const lateMinutes = excusedByLeave ? "-" : lateMinutesOf(r.clockInAt, lateFrom);
      recStats.push({ hours, ot: otHoursNum || 0, late: lateMinutes });
      // Recomputed against the employee's real shift rather than trusting
      // the stored `status` — that field was set at clock-in time using
      // whichever cutoff was in effect then, which for anyone HR has since
      // assigned a real shift to (or backdated a shift assignment for) may
      // no longer match. Keeps this column consistent with "สาย (นาที)" on
      // the same row instead of the two silently contradicting each other.
      // Only PRESENT/LATE are reclassified — ON_LEAVE/ABSENT come from leave
      // requests / absence derivation, not the clock-in cutoff, and must
      // never be overwritten by it.
      const status =
        r.clockInAt != null && (r.status === "PRESENT" || r.status === "LATE")
          ? excusedByLeave
            ? "PRESENT"
            : lateOrPresent(bangkokParts(r.clockInAt).minutesOfDay, lateFrom)
          : r.status;
      return {
        date: formatDate(r.workDate),
        code: r.employee.employeeCode,
        name: displayName(r.employee),
        department: r.employee.department?.name ?? "-",
        employmentType: EMPLOYMENT_LABEL[r.employee.employmentType] ?? r.employee.employmentType,
        shiftStart: minutesToHHMM(shift.startMin),
        shiftEnd: minutesToHHMM(shift.endMin),
        clockIn: fmtTime(r.clockInAt),
        clockOut: fmtTime(r.clockOutAt),
        breakMinutes: breakMinutesOf(r.breakStartAt, r.breakEndAt),
        hours,
        // Only for staff paid by the day (see worked-time.ts); everyone else shows "-".
        netHours: net ?? "-",
        dayKind: byDay ? dayKindOf(r.clockInAt, r.clockOutAt) ?? "-" : "-",
        otHours: otHoursNum ? Math.round(otHoursNum * 100) / 100 : "-",
        otStatus: otApproval ? OT_STATUS_LABEL_SHORT[otApproval.status] ?? otApproval.status : "-",
        otApprover: otApproval?.approverUserId ? otApproverNameById.get(otApproval.approverUserId) ?? "-" : "-",
        otReason: otApproval?.reason ?? "-",
        lateMinutes,
        earlyMinutes: earlyMinutesOf(r.clockOutAt, shift.endMin),
        status: ATTENDANCE_STATUS_LABEL[status] ?? status,
        statusKey: status as string,
        workMode: WORK_MODE_LABEL[r.workMode] ?? r.workMode,
        workModeKey: r.workMode as string,
        note: attendanceNoteText(r.note, r.clockOutNote, " / ") ?? "-",
        // "1" when the clock-out happened outside the geofence (quick filter "ออกงานนอกพื้นที่").
        outsideOutKey: r.clockOutNote ? "1" : "",
        editor: r.updatedById ? editorNameById.get(r.updatedById) ?? "-" : "-",
        location: r.clockInBranchId ? branchName.get(r.clockInBranchId) ?? "-" : "-",
        distance: r.clockInDistance != null ? Math.round(r.clockInDistance) : "-",
        clockInPhoto: inPhotoIds.has(r.id) ? photoUrlOf(r.id, "in", r.updatedAt) : "-",
        clockOutPhoto: outPhotoIds.has(r.id) ? photoUrlOf(r.id, "out", r.updatedAt) : "-",
      };
    });

    // Approved full-day leave with no punch behind it used to be invisible in
    // this report (every row comes from an AttendanceRecord), so a person on
    // leave simply wasn't listed that day. Add one "ลางาน" row per working day
    // of each approved leave that has no attendance record — working day =
    // Mon–Fri and not a company holiday, the same definition this report's
    // monthly summary already uses. Hourly leave is skipped: the person worked
    // that day, so their real record is already there.
    const punched = new Set(recs.map((r) => `${r.employeeId}|${iso10(r.workDate)}`));
    const leaveHolidays = await prisma.holiday.findMany({
      where: { companyId, deletedAt: null, date: { gte: start, lt: end } },
      select: { date: true },
    });
    const holidaySet = new Set(leaveHolidays.map((h) => iso10(h.date)));
    const approvedLeaves = await prisma.leaveRequest.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: "APPROVED",
        unit: "DAY",
        startDate: { lt: end },
        endDate: { gte: start },
        ...deptRel,
      },
      select: {
        employeeId: true,
        type: true,
        startDate: true,
        endDate: true,
        halfDay: true,
        employee: {
          select: {
            employeeCode: true,
            firstName: true,
            lastName: true,
            nickname: true,
            employmentType: true,
            department: { select: { name: true } },
          },
        },
      },
    });
    const DAY_MS = 86_400_000;
    const blank = "-" as const;
    type DailyRow = (typeof rows)[number];
    type KeyedRow = { dateIso: string; code: string; row: DailyRow; stat: (typeof recStats)[number] | null };
    type Person = {
      employeeCode: string;
      firstName: string;
      lastName: string;
      nickname: string | null;
      employmentType: EmploymentType;
      department: { name: string } | null;
    };
    /** A row for a working day with no punch behind it (approved leave, or absent). */
    const noPunchRow = (
      employeeId: string,
      person: Person,
      day: Date,
      statusKey: "ON_LEAVE" | "ABSENT",
      note: string,
    ): DailyRow => {
      const shift = shiftMinutesFromBatch(shiftMap, employeeId, day, person.employmentType);
      return {
        date: formatDate(day),
        code: person.employeeCode,
        name: displayName(person),
        department: person.department?.name ?? blank,
        employmentType: EMPLOYMENT_LABEL[person.employmentType] ?? person.employmentType,
        shiftStart: minutesToHHMM(shift.startMin),
        shiftEnd: minutesToHHMM(shift.endMin),
        clockIn: blank,
        clockOut: blank,
        breakMinutes: blank,
        hours: blank,
        netHours: blank,
        dayKind: blank,
        otHours: blank,
        otStatus: blank,
        otApprover: blank,
        otReason: blank,
        lateMinutes: blank,
        earlyMinutes: blank,
        status: ATTENDANCE_STATUS_LABEL[statusKey] ?? statusKey,
        statusKey,
        workMode: blank,
        workModeKey: blank,
        note,
        outsideOutKey: "",
        editor: blank,
        location: blank,
        distance: blank,
        clockInPhoto: blank,
        clockOutPhoto: blank,
      };
    };

    const leaveRows: KeyedRow[] = [];
    for (const lv of approvedLeaves) {
      const from = lv.startDate.getTime() < start.getTime() ? start : lv.startDate;
      const to = lv.endDate.getTime() >= end.getTime() ? new Date(end.getTime() - DAY_MS) : lv.endDate;
      for (let d = new Date(from); d.getTime() <= to.getTime(); d = new Date(d.getTime() + DAY_MS)) {
        const dow = d.getUTCDay();
        const day = iso10(d);
        if (dow === 0 || dow === 6 || holidaySet.has(day)) continue;
        if (punched.has(`${lv.employeeId}|${day}`)) continue;
        leaveRows.push({
          dateIso: day,
          code: lv.employee.employeeCode,
          stat: null,
          row: noPunchRow(
            lv.employeeId,
            lv.employee,
            d,
            "ON_LEAVE",
            `${LEAVE_TYPE_LABEL[lv.type] ?? lv.type}${lv.halfDay ? " (ครึ่งวัน)" : ""}`,
          ),
        });
      }
    }

    // Absent = a working day (Mon–Fri, not a holiday) that has no punch and no
    // approved full-day leave — the same definition the monthly "attendance"
    // report and the calendar use. Only days before today (Bangkok) count: a
    // day still in progress is not absent yet. Only ACTIVE employees inside the
    // same filters/team scope as the rest of the report, and not before their
    // hire date. A pending (not yet approved) leave does not excuse the day, but
    // the note says one is waiting.
    //
    // Only people who actually use the clock-in app are checked: an employee
    // needs at least one attendance record in the period or the
    // ABSENT_ACTIVITY_LOOKBACK_DAYS before it, and is only counted from the day
    // of their first record. Everyone else is left out and counted in the
    // footnote, so HR sees how many people the report is not covering.
    const todayBangkok = bangkokParts().dateUTC;
    const lastAbsentDay = new Date(Math.min(end.getTime(), todayBangkok.getTime()));
    const absentRows: KeyedRow[] = [];
    let notCheckedCount = 0;
    if (lastAbsentDay.getTime() > start.getTime()) {
      const roster = await prisma.employee.findMany({
        where: { companyId, deletedAt: null, status: "ACTIVE", ...employeeFilter },
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          nickname: true,
          employmentType: true,
          hireDate: true,
          department: { select: { name: true } },
        },
      });
      const usage = await prisma.attendanceRecord.groupBy({
        by: ["employeeId"],
        where: { companyId, deletedAt: null, workDate: { lt: end }, ...deptRel },
        _min: { workDate: true },
        _max: { workDate: true },
      });
      const usageStart = start.getTime() - ABSENT_ACTIVITY_LOOKBACK_DAYS * DAY_MS;
      const firstRecordByEmployee = new Map<string, number>();
      for (const u of usage) {
        if (u._min.workDate && u._max.workDate && u._max.workDate.getTime() >= usageStart) {
          firstRecordByEmployee.set(u.employeeId, u._min.workDate.getTime());
        }
      }
      notCheckedCount = roster.filter((e) => !firstRecordByEmployee.has(e.id)).length;
      const pendingLeaves = await prisma.leaveRequest.findMany({
        where: {
          companyId,
          deletedAt: null,
          status: "PENDING",
          // Only a whole-day request excuses a day with no scan; an hour of leave does not.
          unit: "DAY",
          startDate: { lt: end },
          endDate: { gte: start },
          ...deptRel,
        },
        select: { employeeId: true, startDate: true, endDate: true },
      });
      const onLeave = new Set(leaveRows.map((l) => `${l.row.code}|${l.dateIso}`));
      const pendingByEmployee = new Map<string, { start: number; end: number }[]>();
      for (const pl of pendingLeaves) {
        const list = pendingByEmployee.get(pl.employeeId) ?? [];
        list.push({ start: pl.startDate.getTime(), end: pl.endDate.getTime() });
        pendingByEmployee.set(pl.employeeId, list);
      }
      for (let d = new Date(start); d.getTime() < lastAbsentDay.getTime(); d = new Date(d.getTime() + DAY_MS)) {
        const dow = d.getUTCDay();
        const day = iso10(d);
        if (dow === 0 || dow === 6 || holidaySet.has(day)) continue;
        for (const e of roster) {
          const firstRecord = firstRecordByEmployee.get(e.id);
          if (firstRecord === undefined || firstRecord > d.getTime()) continue;
          if (e.hireDate && e.hireDate.getTime() > d.getTime()) continue;
          if (punched.has(`${e.id}|${day}`) || onLeave.has(`${e.employeeCode}|${day}`)) continue;
          const hasPending = (pendingByEmployee.get(e.id) ?? []).some((r) => r.start <= d.getTime() && d.getTime() <= r.end);
          absentRows.push({
            dateIso: day,
            code: e.employeeCode,
            stat: null,
            // Asked for leave but not approved: the day is absent until it is approved (it then becomes a leave row above).
            // The note says a request is waiting, and warns once it has waited more than 3 days.
            row: noPunchRow(
              e.id,
              e,
              d,
              "ABSENT",
              hasPending
                ? todayBangkok.getTime() - d.getTime() > 3 * DAY_MS
                  ? "ไม่มีบันทึกเวลา ขอลาแล้วแต่รออนุมัติค้างเกิน 3 วัน (นับเป็นขาด) ควรตอบ"
                  : "ไม่มีบันทึกเวลา ขอลาแล้ว รออนุมัติ (นับเป็นขาดจนกว่าจะอนุมัติ)"
                : "ไม่มีบันทึกเวลา และไม่มีใบลาที่อนุมัติ",
            ),
          });
        }
      }
    }

    // One list, newest date first then employee code (the report's order), cut
    // by whole days if it is longer than the limit.
    const merged: KeyedRow[] = [
      ...rows.map((row, i) => ({ dateIso: iso10(recs[i].workDate), code: recs[i].employee.employeeCode, row, stat: recStats[i] })),
      ...leaveRows,
      ...absentRows,
    ].sort((a, b) => (a.dateIso === b.dateIso ? a.code.localeCompare(b.code) : a.dateIso < b.dateIso ? 1 : -1));
    const rowCap = capRowsByDay(merged, ATTENDANCE_DAILY_ROW_LIMIT);
    const truncatedFrom = laterDate(fetchCap.truncatedFrom, rowCap.truncatedFrom);
    const shown = truncatedFrom ? rowCap.kept.filter((k) => k.dateIso >= truncatedFrom) : rowCap.kept;
    rows.length = 0;
    rows.push(...shown.map((k) => k.row));

    let totalHours = 0;
    let hoursCount = 0;
    let totalOt = 0;
    let lateCount = 0;
    let totalLateMinutes = 0;
    for (const k of shown) {
      if (!k.stat) continue;
      if (typeof k.stat.hours === "number") {
        totalHours += k.stat.hours;
        hoursCount++;
      }
      totalOt += k.stat.ot;
      if (typeof k.stat.late === "number") {
        lateCount++;
        totalLateMinutes += k.stat.late;
      }
    }
    const leaveShown = shown.filter((k) => k.row.statusKey === "ON_LEAVE" && !k.stat).length;
    const absentShown = shown.filter((k) => k.row.statusKey === "ABSENT" && !k.stat).length;

    const avgHours = hoursCount ? totalHours / hoursCount : 0;
    const footnote =
      `รวม ${rows.length} รายการ · ชั่วโมงทำงานรวม ${totalHours.toFixed(2)} ชม. ` +
      `(เฉลี่ย ${avgHours.toFixed(2)} ชม./วัน) · OT ที่อนุมัติแล้วรวม ${totalOt.toFixed(2)} ชม. · ` +
      `มาสาย ${lateCount} ครั้ง (รวม ${totalLateMinutes} นาที)` +
      (leaveShown > 0 ? ` · ลางานโดยไม่มีบันทึกเวลา ${leaveShown} วัน` : "") +
      (start.getTime() <= todayBangkok.getTime() && todayBangkok.getTime() < end.getTime()
        ? " วันนี้ยังไม่นับขาดงานในรายงานนี้ เพราะวันยังไม่จบ ดูคนที่ยังไม่ลงเวลาเข้างานวันนี้ได้ที่หน้าการเข้างานวันนี้"
        : "") +
      (absentShown > 0 ? ` · ขาดงาน (ไม่มีบันทึกเวลาและไม่มีใบลาอนุมัติ รวมวันที่ขอลาแล้วแต่ยังรออนุมัติ) ${absentShown} วัน` : "") +
      (notCheckedCount > 0
        ? ` ไม่ได้ตรวจการขาดงานของ ${notCheckedCount} คน ที่ไม่มีบันทึกเวลาเลยในช่วงนี้และ ${ABSENT_ACTIVITY_LOOKBACK_DAYS} วันก่อนหน้า (ยังไม่ได้ใช้ลงเวลาเข้างานในแอป)`
        : "") +
      (truncatedFrom
        ? ` ข้อมูลเกินที่แสดงได้ จึงแสดงครบตั้งแต่ ${formatDate(new Date(`${truncatedFrom}T00:00:00.000Z`))} เป็นต้นไป (ลดช่วงวันที่หรือเลือกแผนกเพื่อดูส่วนที่ไม่ได้แสดง)`
        : "");

    return {
      title,
      period: label,
      footnote,
      ...(truncatedFrom ? { truncatedFrom } : {}),
      columns: [
        { key: "date", label: "วันที่" },
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "clockIn", label: "เวลาเข้างาน" },
        { key: "clockOut", label: "เวลาออกงาน" },
        { key: "hours", label: "ชั่วโมงทำงาน", numeric: true },
        { key: "netHours", label: "ชั่วโมงสุทธิ (รายวัน)", numeric: true },
        { key: "dayKind", label: "ครบวัน/ไม่เต็มวัน" },
        { key: "otHours", label: "ชั่วโมง OT", numeric: true },
        { key: "otStatus", label: "สถานะ OT" },
        { key: "otApprover", label: "ผู้อนุมัติ OT" },
        { key: "otReason", label: "เหตุผลขอ OT" },
        { key: "status", label: "สถานะ" },
        { key: "lateMinutes", label: "สาย (นาที)", numeric: true },
        { key: "earlyMinutes", label: "ออกก่อน (นาที)", numeric: true },
        { key: "workMode", label: "รูปแบบงาน" },
        { key: "note", label: "หมายเหตุ" },
        { key: "editor", label: "ผู้แก้เวลา" },
        // Last on purpose (owner, 2026-11-26): who and which shift are already clear from the name, so they sit after the scan details in the Excel/PDF export, then place, distance and break minutes (owner, 2026-11-26); the two photos go last of all.
        { key: "department", label: "แผนก" },
        { key: "employmentType", label: "ประเภทการจ้าง" },
        { key: "shiftStart", label: "เวลาเริ่มกะ" },
        { key: "shiftEnd", label: "เวลาเลิกกะ" },
        { key: "location", label: "สถานที่" },
        { key: "distance", label: "ระยะห่าง (ม.)", numeric: true },
        { key: "breakMinutes", label: "เวลาพัก (นาที)", numeric: true },
        { key: "clockInPhoto", label: "รูปลงเวลาเข้างาน", photo: true },
        { key: "clockOutPhoto", label: "รูปลงเวลาออกงาน", photo: true },
      ],
      rows,
    };
  }

  if (query.type === "leave") {
    // People who were deleted (test accounts, ex-staff) are not part of the company's leave summary, whatever balance rows they kept.
    const liveRel = { employee: { ...employeeFilter, deletedAt: null } };
    const year = start.getUTCFullYear();
    const yearStart = new Date(Date.UTC(year, 0, 1));
    const yearEnd = new Date(Date.UTC(year + 1, 0, 1));
    // ANNUAL/SICK/PERSONAL usedDays comes from LeaveBalance (the authoritative
    // running total — increment/decrement already accounts for cancellations).
    // UNPAID/OTHER never get a balance row at all (deductsBalance() is false
    // for both, see days.ts), so they're summed straight from approved
    // requests instead — otherwise those two leave types silently vanish
    // from this report despite being real, trackable leave.
    // Sequential, not Promise.all — connection_limit=1.
    const bals = await prisma.leaveBalance.findMany({
      where: { companyId, year, ...liveRel },
      select: {
        type: true,
        totalDays: true,
        usedDays: true,
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } },
        },
      },
    });
    const unpaidOther = await prisma.leaveRequest.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: "APPROVED",
        type: { in: ["UNPAID", "OTHER", "HOLIDAY_SWAP", "MATERNITY"] },
        startDate: { lt: yearEnd },
        endDate: { gte: yearStart },
        ...liveRel,
      },
      select: {
        type: true,
        days: true,
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } },
        },
      },
    });
    type Quota = { total: number; used: number };
    const map = new Map<
      string,
      { name: string; dept: string; ANNUAL: Quota; SICK: Quota; PERSONAL: Quota; UNPAID: number; OTHER: number; MATERNITY: number; pending: number }
    >();
    const deptDays = new Map<string, number>();
    const rowFor = (code: string, name: string, dept: string) => {
      const row = map.get(code) ?? {
        name,
        dept,
        ANNUAL: { total: 0, used: 0 },
        SICK: { total: 0, used: 0 },
        PERSONAL: { total: 0, used: 0 },
        UNPAID: 0,
        OTHER: 0,
        MATERNITY: 0,
        pending: 0,
      };
      map.set(code, row);
      return row;
    };
    const deptName = (e: { department: { name: string } | null }) => e.department?.name ?? "ไม่ระบุแผนก";
    for (const b of bals) {
      const code = b.employee.employeeCode;
      const row = rowFor(code, displayName(b.employee), deptName(b.employee));
      if (b.type === "ANNUAL" || b.type === "SICK" || b.type === "PERSONAL") {
        row[b.type].total += b.totalDays;
        row[b.type].used += b.usedDays;
      }
      bumpDept(deptDays, b.employee.department?.name, b.usedDays);
    }
    for (const r of unpaidOther) {
      const code = r.employee.employeeCode;
      const row = rowFor(code, displayName(r.employee), deptName(r.employee));
      // HOLIDAY_SWAP has no dedicated column here — same bucket as OTHER.
      row[r.type === "UNPAID" ? "UNPAID" : r.type === "MATERNITY" ? "MATERNITY" : "OTHER"] += r.days;
      bumpDept(deptDays, r.employee.department?.name, r.days);
    }
    // Requests still waiting for approval are not in "used" yet; show them next to it so remaining is not over-promised.
    const pendingReqs = await prisma.leaveRequest.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: "PENDING",
        startDate: { lt: yearEnd },
        endDate: { gte: yearStart },
        ...liveRel,
      },
      select: {
        days: true,
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } },
        },
      },
    });
    for (const r of pendingReqs) {
      rowFor(r.employee.employeeCode, displayName(r.employee), deptName(r.employee)).pending += r.days;
    }
    // Entitlement / used / remaining for each paid type, like the Favpo sheet HR
    // knows. Remaining never goes below 0; days are rounded to 1 decimal so
    // hour-based leave (0.1 day steps) does not show float noise.
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const paid = [
      { key: "sick", type: "SICK" as const, label: "ลาป่วย" },
      { key: "personal", type: "PERSONAL" as const, label: "ลากิจ" },
      { key: "annual", type: "ANNUAL" as const, label: "ลาพักร้อน" },
    ];
    return {
      title,
      period: `ปี ${year}`,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "dept", label: "แผนก" },
        ...paid.flatMap((t) => [
          { key: `${t.key}Total`, group: t.label, label: "สิทธิ์ลา (วัน)", numeric: true },
          { key: `${t.key}Used`, group: t.label, label: "ใช้ไป (วัน)", numeric: true },
          { key: `${t.key}Left`, group: t.label, label: "คงเหลือ (วัน)", numeric: true },
        ]),
        { key: "unpaid", label: "ลาไม่รับค่าจ้าง ใช้ไป (วัน)", numeric: true },
        { key: "other", label: "ลาอื่นๆ ใช้ไป (วัน)", numeric: true },
        { key: "maternity", label: "ลาคลอด ใช้ไป (วัน)", numeric: true },
        { key: "pending", label: "รออนุมัติ (วัน)", numeric: true },
      ],
      rows: [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([code, v]) => ({
        code,
        name: v.name,
        dept: v.dept,
        ...Object.fromEntries(
          paid.flatMap((t) => [
            [`${t.key}Total`, r1(v[t.type].total)],
            [`${t.key}Used`, r1(v[t.type].used)],
            [`${t.key}Left`, r1(Math.max(0, v[t.type].total - v[t.type].used))],
          ]),
        ),
        unpaid: r1(v.UNPAID),
        other: r1(v.OTHER),
        maternity: r1(v.MATERNITY),
        pending: r1(v.pending),
      })),
      year,
      summary: toSummary(deptDays),
      summaryLabel: "วันลารวมตามแผนก",
      summaryUnit: "วัน",
    };
  }

  if (query.type === "leave_detail") {
    // One row per leave request overlapping the chosen dates. The reason and the attached certificate are left out on purpose:
    // a sick-leave reason is health data and a report is easy to forward. The request page holds them for the people who decide.
    const LIMIT = 5000;
    const reqs = await prisma.leaveRequest.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { in: ["APPROVED", "PENDING", "REJECTED"] },
        startDate: { lt: end },
        endDate: { gte: start },
        ...deptRel,
      },
      select: {
        type: true,
        status: true,
        startDate: true,
        endDate: true,
        halfDay: true,
        halfDayPeriod: true,
        unit: true,
        days: true,
        hours: true,
        startTime: true,
        endTime: true,
        createdAt: true,
        approverUserId: true,
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } },
        },
      },
      orderBy: [{ startDate: "asc" }, { employee: { employeeCode: "asc" } }],
      take: LIMIT + 1,
    });
    const capped = reqs.length > LIMIT;
    const list = capped ? reqs.slice(0, LIMIT) : reqs;
    const leaveApprover = await resolveUserNames(list.map((r) => r.approverUserId));
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const deptDays = new Map<string, number>();
    let approvedDays = 0;
    let pendingDays = 0;
    const rows = list.map((r) => {
      const isHour = r.unit === "HOUR";
      // Hour-based leave keeps days at 0 and carries hours; show that instead of a misleading "0 วัน".
      const when = isHour
        ? `${r.startTime ?? "-"} ถึง ${r.endTime ?? "-"}`
        : r.halfDay && r.halfDayPeriod
          ? HALF_DAY_PERIOD_LABEL[r.halfDayPeriod]
          : "เต็มวัน";
      if (r.status === "APPROVED") {
        approvedDays += r.days;
        bumpDept(deptDays, r.employee.department?.name, r.days);
      } else if (r.status === "PENDING") {
        pendingDays += r.days;
      }
      return {
        code: r.employee.employeeCode,
        name: displayName(r.employee),
        dept: r.employee.department?.name ?? "-",
        leaveType: LEAVE_TYPE_LABEL[r.type] ?? r.type,
        typeKey: r.type as string,
        startDate: formatDate(r.startDate),
        endDate: formatDate(r.endDate),
        when,
        days: isHour ? "-" : r1(r.days),
        hours: isHour && r.hours != null ? r1(r.hours) : "-",
        submittedAt: formatDate(r.createdAt),
        approver: r.approverUserId ? (leaveApprover.get(r.approverUserId) ?? "-") : "-",
        status: LEAVE_STATUS_LABEL[r.status] ?? r.status,
        statusKey: r.status as string,
      };
    });
    return {
      title,
      period: label,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "dept", label: "แผนก" },
        { key: "leaveType", label: "ประเภทการลา" },
        { key: "startDate", label: "ตั้งแต่วันที่" },
        { key: "endDate", label: "ถึงวันที่" },
        { key: "when", label: "ช่วงเวลา" },
        { key: "days", label: "จำนวน (วัน)", numeric: true },
        { key: "hours", label: "จำนวน (ชั่วโมง)", numeric: true },
        { key: "submittedAt", label: "วันที่ขอ" },
        { key: "approver", label: "ผู้อนุมัติ" },
        { key: "status", label: "สถานะ" },
      ],
      rows,
      summary: toSummary(deptDays),
      summaryLabel: "วันลาที่อนุมัติแล้ว แยกตามแผนก",
      summaryUnit: "วัน",
      footnote:
        `รวม ${rows.length} ใบลา อนุมัติแล้ว ${r1(approvedDays)} วัน รออนุมัติ ${r1(pendingDays)} วัน (ลาเป็นชั่วโมงไม่รวมในจำนวนวัน)` +
        (capped ? ` แสดง ${LIMIT} ใบแรก ลดช่วงวันที่เพื่อดูส่วนที่เหลือ` : ""),
    };
  }

  if (query.type === "overtime") {
    // Every request in range regardless of status (not just APPROVED) — one
    // row per request, since date/start-end/reason/approver only make sense
    // per-record, not aggregated. The department chart below still only
    // counts APPROVED hours (an OT that was never approved never happened).
    const ots = await prisma.overtimeRequest.findMany({
      where: { companyId, deletedAt: null, date: { gte: start, lt: end }, ...deptRel },
      select: {
        date: true,
        startTime: true,
        endTime: true,
        hours: true,
        multiplier: true,
        reason: true,
        status: true,
        paidAt: true,
        approverUserId: true,
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } },
        },
      },
      orderBy: [{ date: "desc" }, { employee: { employeeCode: "asc" } }],
    });
    const approverNameById = await resolveUserNames(ots.map((o) => o.approverUserId));
    const deptHours = new Map<string, number>();
    for (const o of ots) {
      if (o.status === "APPROVED") bumpDept(deptHours, o.employee.department?.name, o.hours);
    }
    // 4 real states — PENDING/REJECTED/CANCELLED come straight from the
    // stored status; APPROVED splits into "อนุมัติแล้ว" vs "จ่ายแล้ว" based
    // on paidAt (set once a payroll run that included it is marked PAID —
    // see payroll/service.ts's markPaid()).
    const OT_STATUS_LABEL: Record<string, string> = {
      PENDING: "รออนุมัติ",
      APPROVED: "อนุมัติแล้ว",
      REJECTED: "ไม่อนุมัติ",
      CANCELLED: "ยกเลิก",
    };
    const statusLabel = (o: (typeof ots)[number]) =>
      o.status === "APPROVED" && o.paidAt ? "จ่ายแล้ว" : OT_STATUS_LABEL[o.status] ?? o.status;

    return {
      title,
      period: label,
      columns: [
        { key: "date", label: "วันที่ทำ OT" },
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "department", label: "แผนก" },
        { key: "startTime", label: "เวลาเริ่ม OT" },
        { key: "endTime", label: "เวลาสิ้นสุด OT" },
        { key: "hours", label: "จำนวนชั่วโมง", numeric: true },
        { key: "multiplier", label: "อัตรา OT", numeric: true },
        { key: "reason", label: "เหตุผล" },
        { key: "approver", label: "ผู้อนุมัติ" },
        { key: "status", label: "สถานะ" },
      ],
      rows: ots.map((o) => ({
        date: formatDate(o.date),
        code: o.employee.employeeCode,
        name: displayName(o.employee),
        department: o.employee.department?.name ?? "-",
        startTime: o.startTime,
        endTime: o.endTime,
        hours: Math.round(o.hours * 100) / 100,
        multiplier: o.multiplier,
        reason: o.reason ?? "-",
        approver: o.approverUserId ? approverNameById.get(o.approverUserId) ?? "-" : "-",
        status: statusLabel(o),
      })),
      summary: toSummary(deptHours),
      summaryLabel: "ชั่วโมง OT ที่อนุมัติแล้วตามแผนก",
      summaryUnit: "ชม.",
    };
  }

  if (query.type === "payroll") {
    const period = start.toISOString().slice(0, 7); // YYYY-MM of the range start
    const prs = await prisma.payrollRecord.findMany({
      where: { companyId, deletedAt: null, period, ...payrollRel },
      select: {
        gross: true,
        totalDeductions: true,
        net: true,
        status: true,
        earnings: true,
        deductions: true,
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } },
        },
      },
      orderBy: { employee: { employeeCode: "asc" } },
    });
    const deptNet = new Map<string, number>();
    // "ประกันสังคม"/"ภาษีหัก ณ ที่จ่าย" are constant labels computePayroll()
    // itself always writes (never HR-typed free text), so matching by label
    // here is reliable — not fragile to typos the way an HR-entered line
    // item's label would be.
    const remittance = new Map<string, number>();
    for (const p of prs) {
      bumpDept(deptNet, p.employee.department?.name, Number(p.net));
      const lines = (p.deductions as unknown as { label: string; amount: number }[] | null) ?? [];
      for (const d of lines) {
        if (d.label === "ประกันสังคม" || d.label === "ภาษีหัก ณ ที่จ่าย") {
          remittance.set(d.label, (remittance.get(d.label) ?? 0) + Number(d.amount));
        }
      }
    }
    // Same known-constant-label matching as the company-wide aggregate above,
    // but per employee.
    const lineAmount = (lines: { label: string; amount: number }[], label: string) =>
      lines.find((l) => l.label === label)?.amount ?? 0;
    // calc.ts embeds a count in a few deduction labels (e.g. "หักมาสาย (3
    // ครั้ง)") since the count itself has no separate storage — matched by
    // prefix (not exact label) and the count parsed back out of the text so
    // the report can show both the count and the amount as real columns.
    const linePrefix = (lines: { label: string; amount: number }[], prefix: string) => {
      const line = lines.find((l) => l.label.startsWith(prefix));
      if (!line) return { amount: 0, count: 0 };
      const count = Number(/\((\d+(?:\.\d+)?)\s/.exec(line.label)?.[1] ?? 0);
      return { amount: line.amount, count };
    };
    const KNOWN_DEDUCTION_LABELS = [
      "ประกันสังคม",
      "ภาษีหัก ณ ที่จ่าย",
      "กองทุนสำรองเลี้ยงชีพ",
      "หักชำระเงินกู้",
      "หักเบิกล่วงหน้า",
      "หักลาไม่รับค่าจ้าง",
    ];

    return {
      title,
      period,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "gross", label: "รายได้รวม (บาท)", numeric: true },
        { key: "otAmount", label: "OT (บาท)", numeric: true },
        { key: "allowances", label: "เบี้ยเลี้ยง (บาท)", numeric: true },
        { key: "socialSecurity", label: "ประกันสังคม (บาท)", numeric: true },
        { key: "withholdingTax", label: "ภาษีหัก ณ ที่จ่าย (บาท)", numeric: true },
        { key: "loanDeduction", label: "หักชำระเงินกู้ (บาท)", numeric: true },
        { key: "unpaidLeave", label: "หักลาไม่รับค่าจ้าง (บาท)", numeric: true },
        { key: "absentDays", label: "ขาดงาน (วัน)", numeric: true },
        { key: "absenceDeduction", label: "หักขาดงาน (บาท)", numeric: true },
        { key: "lateCount", label: "มาสาย (ครั้ง)", numeric: true },
        { key: "lateDeduction", label: "หักมาสาย (บาท)", numeric: true },
        { key: "pendingReviewDays", label: "รอตรวจสอบเวลาเข้า-ออก (วัน)", numeric: true },
        { key: "otherDeductions", label: "รายการหักอื่น (บาท)", numeric: true },
        { key: "deductions", label: "รายการหักรวม (บาท)", numeric: true },
        { key: "net", label: "สุทธิ (บาท)", numeric: true },
        { key: "status", label: "สถานะ" },
      ],
      rows: prs.map((p) => {
        const earningLines = (p.earnings as unknown as { label: string; amount: number }[] | null) ?? [];
        const lines = (p.deductions as unknown as { label: string; amount: number }[] | null) ?? [];
        const late = linePrefix(lines, "หักมาสาย");
        const absence = linePrefix(lines, "หักขาดงาน");
        const pending = linePrefix(lines, "รอตรวจสอบเวลาเข้า-ออก");
        const knownDeductionsTotal = lines
          .filter((l) => KNOWN_DEDUCTION_LABELS.includes(l.label) || l.label.startsWith("หักมาสาย") || l.label.startsWith("หักขาดงาน"))
          .reduce((s, l) => s + l.amount, 0);
        return {
          code: p.employee.employeeCode,
          name: displayName(p.employee),
          gross: p.gross,
          otAmount: lineAmount(earningLines, "ค่าล่วงเวลา (OT)"),
          allowances: lineAmount(earningLines, "ค่าตำแหน่ง/เบี้ยเลี้ยง"),
          socialSecurity: lineAmount(lines, "ประกันสังคม"),
          withholdingTax: lineAmount(lines, "ภาษีหัก ณ ที่จ่าย"),
          loanDeduction: lineAmount(lines, "หักชำระเงินกู้"),
          unpaidLeave: lineAmount(lines, "หักลาไม่รับค่าจ้าง"),
          absentDays: absence.count,
          absenceDeduction: absence.amount,
          lateCount: late.count,
          lateDeduction: late.amount,
          pendingReviewDays: pending.count,
          otherDeductions: Math.max(0, p.totalDeductions - knownDeductionsTotal),
          deductions: p.totalDeductions,
          net: p.net,
          status: p.status === "PAID" ? "จ่ายแล้ว" : "ฉบับร่าง",
        };
      }),
      summary: toSummary(deptNet),
      summaryLabel: "เงินเดือนสุทธิรวมตามแผนก",
      summaryUnit: "บาท",
      secondarySummary: toSummary(remittance),
      secondarySummaryLabel: "ยอดนำส่งหน่วยงานราชการ (ประกันสังคม/ภาษี) ทั้งบริษัท",
      secondarySummaryUnit: "บาท",
    };
  }

  if (query.type === "expense") {
    // One row per claim (not per-employee-aggregate) — date/category/
    // attachment/approver/payment-date are inherently per-claim, an
    // aggregate row can't show them. Every status, not just APPROVED/PAID,
    // so pending/rejected claims are visible too; the department chart below
    // still only counts APPROVED+PAID (money actually approved/paid).
    const claims = await prisma.expenseClaim.findMany({
      where: { companyId, deletedAt: null, expenseDate: { gte: start, lt: end }, ...deptRel },
      select: {
        expenseDate: true,
        category: true,
        amount: true,
        receiptUrl: true,
        status: true,
        approverUserId: true,
        paidAt: true,
        employee: {
          select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } },
        },
      },
      orderBy: [{ expenseDate: "desc" }, { employee: { employeeCode: "asc" } }],
    });
    const approverNameById = await resolveUserNames(claims.map((c) => c.approverUserId));
    const deptApproved = new Map<string, number>();
    for (const c of claims) {
      if (c.status === "APPROVED" || c.status === "PAID") bumpDept(deptApproved, c.employee.department?.name, Number(c.amount));
    }
    return {
      title,
      period: label,
      columns: [
        { key: "date", label: "วันที่เบิก" },
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "department", label: "แผนก" },
        { key: "category", label: "ประเภทการเบิก" },
        { key: "amount", label: "จำนวนเงิน (บาท)", numeric: true },
        { key: "attachment", label: "เอกสารแนบ" },
        { key: "approver", label: "ผู้อนุมัติ" },
        { key: "status", label: "สถานะ" },
        { key: "paidDate", label: "วันที่จ่ายเงิน" },
      ],
      rows: claims.map((c) => ({
        date: formatDate(c.expenseDate),
        code: c.employee.employeeCode,
        name: displayName(c.employee),
        department: c.employee.department?.name ?? "-",
        category: EXPENSE_CATEGORY_LABEL[c.category as keyof typeof EXPENSE_CATEGORY_LABEL] ?? c.category,
        amount: Math.round(Number(c.amount) * 100) / 100,
        attachment: c.receiptUrl ? "มีเอกสาร" : "-",
        approver: c.approverUserId ? approverNameById.get(c.approverUserId) ?? "-" : "-",
        status: EXPENSE_STATUS_LABEL[c.status] ?? c.status,
        paidDate: c.paidAt ? formatDate(c.paidAt) : "-",
      })),
      summary: toSummary(deptApproved),
      summaryLabel: "ค่าใช้จ่ายอนุมัติ/จ่ายแล้วรวมตามแผนก",
      summaryUnit: "บาท",
    };
  }

  if (query.type === "performance") {
    // Every review, not just the latest per employee — collapsing to one row
    // used to silently drop all prior-cycle history from the report.
    const reviews = await prisma.performanceReview.findMany({
      where: { companyId, deletedAt: null, ...deptRel },
      select: {
        cycle: true,
        overallScore: true,
        band: true,
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true } },
      },
      orderBy: [{ employee: { employeeCode: "asc" } }, { createdAt: "desc" }],
    });
    // Results from the campaign-based evaluation (rounds opened under
    // /performance) used to be missing here — this report only read the older
    // PerformanceReview table, so a finalized round never showed up. Add every
    // finalized participant; calibrated score/band win over the raw ones, the
    // same rule the evaluation-history page applies. Read-only: no scoring
    // logic is touched, these are the values already stored on the participant.
    const participants = await prisma.evaluationParticipant.findMany({
      where: { campaign: { companyId, deletedAt: null }, finalizedAt: { not: null }, ...deptRel },
      select: {
        overallScore: true,
        band: true,
        calibratedScore: true,
        calibratedBand: true,
        scorePercent: true,
        campaign: { select: { name: true, cycle: true } },
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true } },
      },
      orderBy: [{ employee: { employeeCode: "asc" } }, { finalizedAt: "desc" }],
    });
    // Rounds run from /appraisal (AppraisalRound): every person whose result has been calculated.
    const appraised = await prisma.appraisalParticipant.findMany({
      // Approved results only: a calculated-but-unapproved score is HR's working draft, and this
      // report is open to anyone with report:read (team heads included).
      where: { round: { companyId, deletedAt: null }, resultStatus: { in: ["APPROVED", "PUBLISHED", "ACKNOWLEDGED"] }, ...deptRel },
      select: {
        overallScore: true,
        scorePercent: true,
        grade: true,
        resultStatus: true,
        departmentName: true,
        round: { select: { id: true, name: true, startDate: true } },
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true } },
      },
      orderBy: [{ employee: { employeeCode: "asc" } }, { calculatedAt: "desc" }],
    });
    // The overview above the table: the same approved/published rows, grouped by round (newest first).
    const groups = new Map<string, { name: string; start: Date | null; people: ScoredPerson[] }>();
    for (const p of appraised) {
      if (p.scorePercent == null) continue;
      const g = groups.get(p.round.id) ?? { name: p.round.name, start: p.round.startDate, people: [] };
      g.people.push({ code: p.employee.employeeCode, name: displayName(p.employee), department: p.departmentName ?? "ไม่ระบุแผนก", percent: p.scorePercent });
      groups.set(p.round.id, g);
    }
    const evaluationRounds = [...groups.entries()]
      .sort(([, a], [, b]) => (b.start?.getTime() ?? 0) - (a.start?.getTime() ?? 0) || a.name.localeCompare(b.name, "th"))
      .map(([id, g]) => summarizeRound(id, g.name, g.people));
    // Say why a calculated round is not listed yet, instead of leaving HR to think the report is cut off.
    const waiting = await prisma.appraisalParticipant.count({
      where: { round: { companyId, deletedAt: null }, resultStatus: "CALCULATED", ...deptRel },
    });
    const listed = appraised.length + participants.length + reviews.length;
    return {
      title,
      period: null,
      evaluation: evaluationRounds.length ? { rounds: evaluationRounds } : undefined,
      footnote: `รวม ${listed} รายการ แสดงเฉพาะผลที่อนุมัติหรือประกาศแล้ว${waiting > 0 ? ` (ยังมีผลที่คำนวณแล้วรออนุมัติอีก ${waiting} คน จะแสดงที่นี่เมื่ออนุมัติ)` : ""}`,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "cycle", label: "รอบประเมิน" },
        { key: "score", label: "คะแนนรวม", numeric: true },
        { key: "percent", label: "คะแนน (%)", numeric: true },
        { key: "band", label: "ระดับ" },
        { key: "source", label: "ที่มา" },
      ],
      rows: [
        ...appraised.map((p) => ({
          code: p.employee.employeeCode,
          name: displayName(p.employee),
          cycle: p.round.name,
          score: p.overallScore != null ? Math.round(p.overallScore * 100) / 100 : "-",
          percent: p.scorePercent != null ? Math.round(p.scorePercent * 10) / 10 : "-",
          band: p.grade ?? "-",
          source: "รอบประเมิน",
        })),
        ...participants.map((p) => ({
          code: p.employee.employeeCode,
          name: displayName(p.employee),
          cycle: `${p.campaign.name} · ${p.campaign.cycle}`,
          score: (p.calibratedScore ?? p.overallScore) != null ? Math.round(((p.calibratedScore ?? p.overallScore) as number) * 10) / 10 : "-",
          percent: p.scorePercent != null ? Math.round(p.scorePercent * 10) / 10 : "-",
          band: p.calibratedBand ?? p.band ?? "-",
          source: "รอบประเมิน",
        })),
        ...reviews.map((r) => ({
          code: r.employee.employeeCode,
          name: displayName(r.employee),
          cycle: r.cycle,
          score: Math.round(r.overallScore * 10) / 10,
          percent: "-",
          band: r.band,
          source: "แบบประเมินเดิม",
        })),
      ],
    };
  }

  if (query.type === "appraisal_detail") {
    // One row per person × question × rater group, from submitted answers only. No rater names:
    // the same anonymous view as the round's per-person page.
    const people = await prisma.appraisalParticipant.findMany({
      where: { round: { companyId, deletedAt: null, status: { in: ["OPEN", "CLOSED"] } }, ...deptRel },
      select: {
        formId: true,
        departmentName: true,
        round: { select: { name: true, formSnapshot: true } },
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true } },
        assignments: { where: { status: "SUBMITTED" }, select: { raterType: true, answers: true } },
      },
      orderBy: [{ round: { startDate: "desc" } }, { employee: { employeeCode: "asc" } }],
      take: 2000,
    });
    const rows: Record<string, string | number>[] = [];
    for (const p of people) {
      const form = pickForm(p.round.formSnapshot as unknown as RoundSnapshot | null, p.formId);
      if (!form) continue;
      const labelOf = new Map(rubricFor(form.ratingMax, form.ratingLabels ?? null).map((r) => [r.score, r.label]));
      const byType = new Map<string, Answer[][]>();
      for (const a of p.assignments) {
        byType.set(a.raterType, [...(byType.get(a.raterType) ?? []), Array.isArray(a.answers) ? (a.answers as unknown as Answer[]) : []]);
      }
      for (const [raterType, sets] of byType) {
        for (const s of summarizeAnswers(form.questions as SnapQuestion[], raterType, sets, form.ratingMax)) {
          if (s.count === 0) continue;
          const rating = s.answerType === "RATING";
          rows.push({
            code: p.employee.employeeCode,
            name: displayName(p.employee),
            department: p.departmentName ?? "-",
            round: p.round.name,
            section: s.section ?? "-",
            topic: s.text,
            rater: APPRAISAL_RATER_LABEL[raterType as keyof typeof APPRAISAL_RATER_LABEL] ?? raterType,
            raters: s.count,
            average: rating && s.average != null ? s.average : "-",
            level: rating && s.average != null ? (labelOf.get(Math.round(s.average)) ?? "-") : "-",
            spread: rating
              ? s.scores
                  .filter((x) => x.count > 0)
                  .map((x) => `${labelOf.get(x.score) ?? x.score} ${x.count}`)
                  .join(" · ")
              : s.options.filter((o) => o.count > 0).map((o) => `${o.label} ${o.count}`).join(" · ") || "-",
            examples: rating ? s.notes.map((n) => `[${labelOf.get(n.score) ?? n.score}] ${n.text}`).join(" / ") || "-" : s.texts.join(" / ") || "-",
          });
        }
      }
    }
    return {
      title,
      period: null,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "department", label: "แผนก" },
        { key: "round", label: "รอบประเมิน" },
        { key: "section", label: "หมวด" },
        { key: "topic", label: "หัวข้อ" },
        { key: "rater", label: "ผู้ประเมิน" },
        { key: "raters", label: "จำนวนผู้ประเมิน", numeric: true },
        { key: "average", label: "คะแนนเฉลี่ย", numeric: true },
        { key: "level", label: "ระดับ" },
        { key: "spread", label: "แยกตามระดับ" },
        { key: "examples", label: "ตัวอย่าง / ความเห็น" },
      ],
      rows,
      footnote: `${rows.length} แถว จากคำตอบที่ส่งแล้วเท่านั้น ไม่ระบุชื่อผู้ประเมิน คะแนนเฉลี่ยเป็นค่าเฉลี่ยตรงของแต่ละหัวข้อ ไม่ถ่วงน้ำหนักข้อและมุมมอง จึงอาจต่างจากคะแนนรวมของรอบ`,
    };
  }

  if (query.type === "kpi" || query.type === "okr") {
    // One row per goal. The report used to keep only the newest goal of each person, which hid the rest.
    const goals = await prisma.goal.findMany({
      where: { companyId, deletedAt: null, type: query.type === "kpi" ? "KPI" : "OKR", ...deptRel },
      select: {
        title: true,
        cycle: true,
        targetValue: true,
        currentValue: true,
        status: true,
        createdAt: true,
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true } },
      },
      orderBy: [{ employee: { employeeCode: "asc" } }, { createdAt: "desc" }],
      take: 5000,
    });
    return {
      title,
      period: null,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "goal", label: "เป้าหมาย" },
        { key: "cycle", label: "รอบ" },
        { key: "target", label: "เป้าหมาย (ค่า)", numeric: true },
        { key: "actual", label: "ผลจริง", numeric: true },
        { key: "achievement", label: "% สำเร็จ", numeric: true },
        { key: "status", label: "สถานะ" },
      ],
      rows: goals.map((g) => ({
        code: g.employee.employeeCode,
        name: displayName(g.employee),
        goal: g.title,
        cycle: g.cycle,
        target: g.targetValue,
        actual: g.currentValue,
        achievement: g.targetValue > 0 ? Math.round((g.currentValue / g.targetValue) * 1000) / 10 : 0,
        status: GOAL_STATUS_LABEL[g.status] ?? g.status,
      })),
    };
  }

  if (query.type === "assets") {
    // Only what is in somebody's hands. Items left in stock say nothing about a person, so they are not here.
    const items = await prisma.asset.findMany({
      where: { companyId, deletedAt: null, assignedTo: { ...employeeFilter, deletedAt: null } },
      select: {
        assetCode: true,
        name: true,
        category: true,
        serialNumber: true,
        assignedAt: true,
        assignedTo: {
          select: { employeeCode: true, firstName: true, lastName: true, nickname: true, status: true, department: { select: { name: true } } },
        },
      },
      orderBy: [{ assignedTo: { employeeCode: "asc" } }, { assetCode: "asc" }],
      take: 5000,
    });
    const perDept = new Map<string, number>();
    let unreturned = 0;
    const rows = items.map((a) => {
      const holder = a.assignedTo!;
      const left = holder.status !== "ACTIVE" && holder.status !== "ON_LEAVE" && holder.status !== "SUSPENDED";
      if (left) unreturned += 1;
      bumpDept(perDept, holder.department?.name, 1);
      return {
        code: holder.employeeCode,
        name: displayName(holder),
        department: holder.department?.name ?? "-",
        item: `${a.assetCode} ${a.name}`,
        category: a.category,
        serial: a.serialNumber ?? "-",
        assignedAt: a.assignedAt ? formatDate(a.assignedAt) : "-",
        state: left ? "พ้นสภาพแล้ว ยังไม่คืน" : "ถือครองอยู่",
      };
    });
    return {
      title,
      period: null,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "department", label: "แผนก" },
        { key: "item", label: "ทรัพย์สิน" },
        { key: "category", label: "หมวด" },
        { key: "serial", label: "ซีเรียล" },
        { key: "assignedAt", label: "วันที่รับ" },
        { key: "state", label: "สถานะ" },
      ],
      rows,
      summary: toSummary(perDept),
      summaryLabel: "ทรัพย์สินที่ถือครอง แยกตามแผนก",
      summaryUnit: "ชิ้น",
      footnote: `รวม ${rows.length} ชิ้น พ้นสภาพแล้วยังไม่คืน ${unreturned} ชิ้น`,
    };
  }

  if (query.type === "recruitment") {
    // Where each applicant is now (the system keeps the current stage, not a history), per job posting.
    const jobs = await prisma.jobPosting.findMany({
      where: { companyId, deletedAt: null, ...(query.departmentId ? { departmentId: { in: query.departmentId } } : {}) },
      select: {
        title: true,
        openings: true,
        status: true,
        departmentId: true,
        candidates: { where: { deletedAt: null }, select: { stage: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const deptIds = [...new Set(jobs.map((j) => j.departmentId).filter((d): d is string => !!d))];
    const depts = deptIds.length ? await prisma.department.findMany({ where: { id: { in: deptIds } }, select: { id: true, name: true } }) : [];
    const deptName = new Map(depts.map((d) => [d.id, d.name]));
    const perJob = new Map<string, number>();
    const rows = jobs.map((j) => {
      const n = (stage: string) => j.candidates.filter((c) => c.stage === stage).length;
      bumpDept(perJob, j.title, j.candidates.length);
      return {
        title: j.title,
        department: (j.departmentId && deptName.get(j.departmentId)) || "-",
        openings: j.openings,
        state: j.status === "OPEN" ? "เปิดรับ" : "ปิดรับ",
        total: j.candidates.length,
        applied: n("APPLIED"),
        screening: n("SCREENING"),
        interview: n("INTERVIEW"),
        offer: n("OFFER"),
        hired: n("HIRED"),
        rejected: n("REJECTED"),
      };
    });
    const sum = (k: "total" | "hired") => rows.reduce((a, r) => a + r[k], 0);
    return {
      title,
      period: null,
      columns: [
        { key: "title", label: "ตำแหน่ง" },
        { key: "department", label: "แผนก" },
        { key: "openings", label: "รับ (คน)", numeric: true },
        { key: "state", label: "สถานะ" },
        { key: "total", label: "ผู้สมัครทั้งหมด", numeric: true },
        { key: "applied", label: "ใบสมัครใหม่", numeric: true },
        { key: "screening", label: "คัดใบสมัคร", numeric: true },
        { key: "interview", label: "สัมภาษณ์", numeric: true },
        { key: "offer", label: "เสนอเงินเดือน", numeric: true },
        { key: "hired", label: "รับเข้า", numeric: true },
        { key: "rejected", label: "ไม่ผ่าน", numeric: true },
      ],
      rows,
      summary: toSummary(perJob),
      summaryLabel: "ผู้สมัครแยกตามตำแหน่ง",
      summaryUnit: "คน",
      footnote: `รวม ${rows.length} ตำแหน่ง ผู้สมัคร ${sum("total")} คน รับเข้าแล้ว ${sum("hired")} คน (ตัวเลขนับตามขั้นที่ผู้สมัครอยู่ตอนนี้)`,
    };
  }

  if (query.type === "shift") {
    const people = await prisma.employee.findMany({
      where: { companyId, deletedAt: null, status: "ACTIVE", ...employeeFilter },
      select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } },
      orderBy: { employeeCode: "asc" },
    });
    const assigns = await prisma.shiftAssignment.findMany({
      where: { companyId, date: { gte: start, lt: end }, employeeId: { in: people.map((p) => p.id) } },
      select: { employeeId: true, template: { select: { name: true, startTime: true, endTime: true } } },
      take: 30000,
    });
    const byPerson = new Map<string, Map<string, number>>();
    for (const a of assigns) {
      const label = `${a.template.name} ${a.template.startTime}-${a.template.endTime}`;
      const m = byPerson.get(a.employeeId) ?? new Map<string, number>();
      m.set(label, (m.get(label) ?? 0) + 1);
      byPerson.set(a.employeeId, m);
    }
    let none = 0;
    const rows = people.map((p) => {
      const m = byPerson.get(p.id);
      if (!m) none += 1;
      const days = m ? [...m.values()].reduce((a, b) => a + b, 0) : 0;
      return {
        code: p.employeeCode,
        name: displayName(p),
        department: p.department?.name ?? "-",
        days,
        shifts: m ? [...m.entries()].map(([k, v]) => `${k} (${v} วัน)`).join(", ") : "-",
        note: !m ? "ไม่มีการจัดกะในช่วงนี้" : m.size > 1 ? "สลับกะ" : "ปกติ",
      };
    });
    return {
      title,
      period: label,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "department", label: "แผนก" },
        { key: "days", label: "วันที่จัดกะ", numeric: true },
        { key: "shifts", label: "กะที่ได้" },
        { key: "note", label: "ข้อสังเกต" },
      ],
      rows,
      footnote: `พนักงานที่ทำงานอยู่ ${rows.length} คน ไม่มีการจัดกะในช่วงนี้ ${none} คน (คนที่ไม่ได้จัดกะใช้เวลาทำงานตามกติกาปกติของบริษัท)`,
    };
  }

  if (query.type === "correction") {
    const reqs = await prisma.attendanceCorrectionRequest.findMany({
      where: { companyId, deletedAt: null, status: { not: "CANCELLED" }, workDate: { gte: start, lt: end }, ...deptRel },
      select: {
        status: true,
        reason: true,
        createdAt: true,
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
    const per = new Map<string, { name: string; dept: string; total: number; approved: number; rejected: number; pending: number; reason: string }>();
    const perDept = new Map<string, number>();
    for (const r of reqs) {
      const code = r.employee.employeeCode;
      const v = per.get(code) ?? { name: displayName(r.employee), dept: r.employee.department?.name ?? "-", total: 0, approved: 0, rejected: 0, pending: 0, reason: r.reason };
      v.total += 1;
      if (r.status === "APPROVED") v.approved += 1;
      else if (r.status === "REJECTED") v.rejected += 1;
      else v.pending += 1;
      per.set(code, v);
      bumpDept(perDept, r.employee.department?.name, 1);
    }
    const OFTEN = 3;
    const rows = [...per.entries()]
      .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]))
      .map(([code, v]) => ({
        code,
        name: v.name,
        department: v.dept,
        total: v.total,
        approved: v.approved,
        rejected: v.rejected,
        pending: v.pending,
        reason: v.reason,
        note: v.total >= OFTEN ? `ขอ ${OFTEN} ครั้งขึ้นไป` : "-",
      }));
    return {
      title,
      period: label,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "department", label: "แผนก" },
        { key: "total", label: "ขอทั้งหมด", numeric: true },
        { key: "approved", label: "อนุมัติ", numeric: true },
        { key: "rejected", label: "ไม่อนุมัติ", numeric: true },
        { key: "pending", label: "รออนุมัติ", numeric: true },
        { key: "reason", label: "เหตุผลล่าสุด" },
        { key: "note", label: "ข้อสังเกต" },
      ],
      rows,
      summary: toSummary(perDept),
      summaryLabel: "คำขอแก้เวลา แยกตามแผนก",
      summaryUnit: "ครั้ง",
      footnote: `รวม ${reqs.length} คำขอ จาก ${rows.length} คน (ไม่นับคำขอที่ยกเลิก) ใช้ให้หัวหน้าคุยกับทีม ไม่ได้ตัดสินความผิด`,
    };
  }

  if (query.type === "turnover") {
    const inRange = (d: Date | null) => !!d && d >= start && d < end;
    const people = await prisma.employee.findMany({
      where: {
        companyId,
        deletedAt: null,
        ...employeeFilter,
        OR: [{ hireDate: { gte: start, lt: end } }, { terminationDate: { gte: start, lt: end } }],
      },
      select: {
        employeeCode: true,
        firstName: true,
        lastName: true,
        nickname: true,
        hireDate: true,
        terminationDate: true,
        department: { select: { name: true } },
        position: { select: { title: true } },
      },
      orderBy: { employeeCode: "asc" },
      take: 5000,
    });
    // Head count at the start and the end of the window, from the same dates (no one is counted twice).
    const countAt = (day: Date) =>
      prisma.employee.count({
        where: {
          companyId,
          deletedAt: null,
          ...employeeFilter,
          hireDate: { lt: day },
          OR: [{ terminationDate: null }, { terminationDate: { gte: day } }],
        },
      });
    const startHead = await countAt(start);
    const endHead = await countAt(end);
    const rows: Record<string, string | number>[] = [];
    let joined = 0;
    let left = 0;
    const perDept = new Map<string, number>();
    for (const e of people) {
      const base = {
        code: e.employeeCode,
        name: displayName(e),
        department: e.department?.name ?? "-",
        position: e.position?.title ?? "-",
        hireDate: e.hireDate ? formatDate(e.hireDate) : "-",
      };
      if (inRange(e.hireDate)) {
        joined += 1;
        rows.push({ ...base, event: "เข้าใหม่", date: formatDate(e.hireDate!), tenure: "-" });
      }
      if (inRange(e.terminationDate)) {
        left += 1;
        bumpDept(perDept, e.department?.name, 1);
        rows.push({
          ...base,
          event: "ออก",
          date: formatDate(e.terminationDate!),
          tenure: e.hireDate ? tenureLabel(e.hireDate, e.terminationDate!) : "-",
        });
      }
    }
    // Someone marked as left but with no last working day cannot be placed in any window; say so instead of hiding them.
    const noDate = await prisma.employee.count({
      where: { companyId, deletedAt: null, ...employeeFilter, status: { in: ["RESIGNED", "TERMINATED"] }, terminationDate: null },
    });
    const avg = (startHead + endHead) / 2;
    const rate = avg > 0 ? Math.round((left / avg) * 1000) / 10 : 0;
    return {
      title,
      period: label,
      columns: [
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "department", label: "แผนก" },
        { key: "position", label: "ตำแหน่ง" },
        { key: "event", label: "เหตุการณ์" },
        { key: "date", label: "วันที่" },
        { key: "hireDate", label: "วันเริ่มงาน" },
        { key: "tenure", label: "อายุงานตอนออก" },
      ],
      rows,
      summary: toSummary(perDept),
      summaryLabel: "คนที่ออก แยกตามแผนก",
      summaryUnit: "คน",
      footnote: `เข้าใหม่ ${joined} คน ออก ${left} คน พนักงานต้นช่วง ${startHead} คน ปลายช่วง ${endHead} คน อัตราลาออกในช่วงนี้ ${rate}% (ออก ÷ ค่าเฉลี่ยพนักงานต้นและปลายช่วง) เหตุผลที่ออกยังไม่มีในระบบ${noDate ? ` · มีคนพ้นสภาพที่ยังไม่ระบุวันสุดท้ายในระบบ ${noDate} คน จึงไม่นับในช่วงนี้` : ""}`,
    };
  }

  if (query.type === "validation") {
    // Every check below is a genuine query against real data — nothing here
    // is estimated/sampled. Each finding becomes one row so every check can
    // share one table; "ประเภทปัญหา" tells them apart.
    interface Finding {
      [key: string]: string;
      date: string;
      code: string;
      name: string;
      department: string;
      issueType: string;
      detail: string;
    }
    const findings: Finding[] = [];

    // Sequential, not Promise.all — connection_limit=1.
    const employees = await prisma.employee.findMany({
      where: { companyId, deletedAt: null, status: "ACTIVE", ...employeeFilter },
      select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } },
    });
    const recs = await prisma.attendanceRecord.findMany({
      where: { companyId, deletedAt: null, workDate: { gte: start, lt: end }, ...deptRel },
      select: {
        employeeId: true, workDate: true, clockInAt: true, clockOutAt: true, status: true,
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true, employmentType: true, department: { select: { name: true } } } },
      },
    });
    const holidays = await prisma.holiday.findMany({ where: { companyId, deletedAt: null, date: { gte: start, lt: end } }, select: { date: true } });
    const leaves = await prisma.leaveRequest.findMany({
      where: { companyId, deletedAt: null, startDate: { lt: end }, endDate: { gte: start }, ...deptRel },
      select: {
        status: true, startDate: true, endDate: true,
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } } },
      },
    });
    const pendingOts = await prisma.overtimeRequest.findMany({
      where: { companyId, deletedAt: null, status: "PENDING", date: { gte: start, lt: end }, ...deptRel },
      select: {
        date: true, hours: true,
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } } },
      },
    });
    const correctionReqs = await prisma.attendanceCorrectionRequest.findMany({
      where: { companyId, deletedAt: null, workDate: { gte: start, lt: end }, ...deptRel },
      select: {
        workDate: true, status: true, decidedAt: true, createdAt: true,
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } } },
      },
    });
    const payrolls = await prisma.payrollRecord.findMany({
      where: { companyId, deletedAt: null, period: start.toISOString().slice(0, 7), ...deptRel },
      select: {
        net: true,
        employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } } } },
      },
    });
    const shiftMap = await resolveShiftMinutesBatch(companyId, start, end);
    const deptOf = (e: { department: { name: string | null } | null }) => e.department?.name ?? "-";
    const nameOf = (e: { firstName: string; lastName: string; nickname: string | null }) => displayName(e);

    // No clock-out, and it isn't still today's in-progress shift.
    const todayIso = bangkokParts().dateUTC.toISOString().slice(0, 10);
    for (const r of recs) {
      const d = r.workDate.toISOString().slice(0, 10);
      if (r.clockInAt && !r.clockOutAt && d < todayIso) {
        findings.push({
          date: formatDate(r.workDate), code: r.employee.employeeCode, name: nameOf(r.employee), department: deptOf(r.employee),
          issueType: "ไม่มีเวลาออก", detail: `ลงเวลาเข้างาน ${new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(r.clockInAt)} แต่ไม่มีเวลาออก`,
        });
      }
      if (r.clockInAt && r.clockOutAt && r.clockOutAt.getTime() < r.clockInAt.getTime()) {
        findings.push({
          date: formatDate(r.workDate), code: r.employee.employeeCode, name: nameOf(r.employee), department: deptOf(r.employee),
          issueType: "ชั่วโมงทำงานติดลบ", detail: "เวลาออกมาก่อนเวลาเข้า ตรวจว่าใส่ผิดวันหรือผิด AM/PM",
        });
      }
      if (r.clockInAt && r.status === "LATE") {
        const shift = shiftMinutesFromBatch(shiftMap, r.employeeId, r.workDate, r.employee.employmentType);
        const lateMin = bangkokParts(r.clockInAt).minutesOfDay - shift.startMin;
        if (lateMin > 180) {
          findings.push({
            date: formatDate(r.workDate), code: r.employee.employeeCode, name: nameOf(r.employee), department: deptOf(r.employee),
            issueType: "มาสายผิดปกติ", detail: `สาย ${lateMin} นาที (เกิน 3 ชม.) ตรวจว่าลงเวลาถูกต้อง หรือควรแก้กะ`,
          });
        }
      }
    }

    // Duplicate correction requests for the same day, and retroactive edits.
    const correctionsByKey = new Map<string, typeof correctionReqs>();
    for (const c of correctionReqs) {
      const key = `${c.employee.employeeCode}|${c.workDate.toISOString().slice(0, 10)}`;
      const list = correctionsByKey.get(key) ?? [];
      list.push(c);
      correctionsByKey.set(key, list);
    }
    for (const [, list] of correctionsByKey) {
      const pendingCount = list.filter((c) => c.status === "PENDING").length;
      if (pendingCount > 1) {
        const c = list[0];
        findings.push({
          date: formatDate(c.workDate), code: c.employee.employeeCode, name: nameOf(c.employee), department: deptOf(c.employee),
          issueType: "ข้อมูลเวลาซ้ำ", detail: `มีคำขอแก้เวลาที่รออนุมัติซ้ำกัน ${pendingCount} รายการในวันเดียวกัน`,
        });
      }
    }
    for (const c of correctionReqs) {
      if (c.status === "APPROVED" && c.decidedAt) {
        const gapDays = Math.round((c.decidedAt.getTime() - c.workDate.getTime()) / 86_400_000);
        if (gapDays > 7) {
          findings.push({
            date: formatDate(c.workDate), code: c.employee.employeeCode, name: nameOf(c.employee), department: deptOf(c.employee),
            issueType: "มีการแก้เวลาย้อนหลัง", detail: `อนุมัติแก้เวลา ${gapDays} วันหลังจากวันที่จริง`,
          });
        }
      }
    }

    for (const o of pendingOts) {
      findings.push({
        date: formatDate(o.date), code: o.employee.employeeCode, name: nameOf(o.employee), department: deptOf(o.employee),
        issueType: "OT ยังไม่อนุมัติ", detail: `${o.hours} ชม. รอการอนุมัติ`,
      });
    }
    for (const l of leaves) {
      if (l.status === "PENDING") {
        findings.push({
          date: formatDate(l.startDate), code: l.employee.employeeCode, name: nameOf(l.employee), department: deptOf(l.employee),
          issueType: "ใบลายังไม่อนุมัติ", detail: `${formatDate(l.startDate)} ถึง ${formatDate(l.endDate)} รอการอนุมัติ`,
        });
      }
    }

    // "Absent but a leave document exists" — a business day with no clock-in
    // and no APPROVED leave, where a PENDING/REJECTED leave request still
    // overlaps it (should probably be approved instead of counted absent).
    const holidaySet = new Set(holidays.map((h) => h.date.toISOString().slice(0, 10)));
    const approvedLeavesByEmp = new Map<string, { startDate: Date; endDate: Date }[]>();
    const otherLeavesByEmp = new Map<string, { startDate: Date; endDate: Date; status: string }[]>();
    for (const l of leaves) {
      const code = l.employee.employeeCode;
      if (l.status === "APPROVED") {
        const list = approvedLeavesByEmp.get(code) ?? [];
        list.push(l);
        approvedLeavesByEmp.set(code, list);
      } else if (l.status === "PENDING" || l.status === "REJECTED") {
        const list = otherLeavesByEmp.get(code) ?? [];
        list.push(l);
        otherLeavesByEmp.set(code, list);
      }
    }
    const recordedDays = new Set(recs.filter((r) => r.clockInAt).map((r) => `${r.employee.employeeCode}|${r.workDate.toISOString().slice(0, 10)}`));
    const DAY_MS = 86_400_000;
    for (const e of employees) {
      for (let d = new Date(start); d.getTime() < end.getTime(); d = new Date(d.getTime() + DAY_MS)) {
        const dow = d.getUTCDay();
        if (dow === 0 || dow === 6) continue;
        const dIso = d.toISOString().slice(0, 10);
        if (holidaySet.has(dIso) || dIso >= todayIso) continue;
        if (recordedDays.has(`${e.employeeCode}|${dIso}`)) continue;
        const covered = (approvedLeavesByEmp.get(e.employeeCode) ?? []).some((l) => l.startDate.getTime() <= d.getTime() && d.getTime() <= l.endDate.getTime());
        if (covered) continue;
        const pendingOrRejected = (otherLeavesByEmp.get(e.employeeCode) ?? []).find((l) => l.startDate.getTime() <= d.getTime() && d.getTime() <= l.endDate.getTime());
        if (pendingOrRejected) {
          findings.push({
            date: formatDate(d), code: e.employeeCode, name: displayName(e), department: e.department?.name ?? "-",
            issueType: "ขาดงานแต่มีเอกสารลา",
            detail: `ไม่มีข้อมูลลงเวลา แต่มีใบลาสถานะ "${pendingOrRejected.status === "PENDING" ? "รออนุมัติ" : "ไม่อนุมัติ"}" ครอบคลุมวันนี้ ตรวจว่าควรอนุมัติหรือไม่`,
          });
        }
      }
    }

    for (const p of payrolls) {
      if (p.net < 0) {
        findings.push({
          date: label, code: p.employee.employeeCode, name: nameOf(p.employee), department: deptOf(p.employee),
          issueType: "เงินเดือนติดลบ", detail: "เงินเดือนสุทธิติดลบ รายการหักเกินรายได้ (ดูจำนวนเงินที่หน้าเงินเดือน)",
        });
      }
    }

    findings.sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code));
    const byType = new Map<string, number>();
    for (const f of findings) byType.set(f.issueType, (byType.get(f.issueType) ?? 0) + 1);

    return {
      title,
      period: label,
      footnote: `พบทั้งหมด ${findings.length} รายการที่ต้องตรวจสอบ`,
      columns: [
        { key: "date", label: "วันที่" },
        { key: "code", label: "รหัส" },
        { key: "name", label: "ชื่อ-สกุล" },
        { key: "department", label: "แผนก" },
        { key: "issueType", label: "ประเภทปัญหา" },
        { key: "detail", label: "รายละเอียด" },
      ],
      rows: findings,
      summary: toSummary(byType),
      summaryLabel: "จำนวนรายการตามประเภทปัญหา",
      summaryUnit: "รายการ",
    };
  }

  // training: one row per person per course
  const enrollments = await prisma.trainingEnrollment.findMany({
    where: { companyId, status: { not: "CANCELLED" }, ...deptRel },
    select: {
      status: true,
      completedAt: true,
      employee: { select: { employeeCode: true, firstName: true, lastName: true, nickname: true } },
      course: { select: { title: true, hours: true, scheduledDate: true } },
    },
    orderBy: [{ employee: { employeeCode: "asc" } }, { course: { scheduledDate: "desc" } }],
    take: 5000,
  });
  const ENROLLMENT_LABEL: Record<string, string> = { ENROLLED: "ลงทะเบียนแล้ว", COMPLETED: "เรียนจบ" };
  let doneHours = 0;
  let doneCount = 0;
  const trainingRows = enrollments.map((e) => {
    if (e.status === "COMPLETED") {
      doneCount += 1;
      doneHours += e.course.hours;
    }
    return {
      code: e.employee.employeeCode,
      name: displayName(e.employee),
      course: e.course.title,
      date: e.completedAt ? formatDate(e.completedAt) : e.course.scheduledDate ? formatDate(e.course.scheduledDate) : "-",
      hours: Math.round(e.course.hours * 10) / 10,
      status: ENROLLMENT_LABEL[e.status] ?? e.status,
    };
  });
  return {
    title,
    period: null,
    columns: [
      { key: "code", label: "รหัส" },
      { key: "name", label: "ชื่อ-สกุล" },
      { key: "course", label: "หลักสูตร" },
      { key: "date", label: "วันที่เรียน/กำหนดเรียน" },
      { key: "hours", label: "ชั่วโมง", numeric: true },
      { key: "status", label: "สถานะ" },
    ],
    rows: trainingRows,
    footnote: `รวม ${trainingRows.length} รายการ เรียนจบ ${doneCount} รายการ (${Math.round(doneHours * 10) / 10} ชั่วโมง)`,
  };
}
