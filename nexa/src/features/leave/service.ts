import { hourlyUsage, leaveDaysLeft, remainingLeaveHours } from "./hour-pool";
import { requireEmployeeId } from "@/lib/auth/employee";
import { refreshAttendanceWatch } from "@/features/attendance-status/watch-cache";
import { displayName } from "@/lib/format";
import { Prisma, type LeaveType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { withAdvisoryLock, type LockedDb } from "@/lib/db-lock";
import { BadRequest, Conflict, Forbidden, NotFound } from "@/lib/api/errors";
import { createNotification, markNotificationsByLinkRead } from "@/features/notification/service";
import { notifyApprovalOwners } from "@/features/notification/approval-routing";
import { broadcastToLineGroups } from "@/lib/integrations/line-group-broadcast";
import type { AccessClaims } from "@/lib/auth/jwt";
import { can } from "@/lib/auth/rbac";
import { holidayDatesBetween } from "@/features/holiday/service";
import { canTakeHourly, computeLeaveDays, computeLeaveHours, deductsBalance, isLeaveFreeDay, noLeaveDayMessage, PAID_LEAVE_TYPES, type HolidaySet, timeRangesOverlap, needsMedicalCertificate, sickUsesBefore, medicalCertMessage, sickWindow } from "./days";
import { HALF_DAY_PERIOD_LABEL } from "./labels";
import { leaveCancelProblem, NOT_OWN_MESSAGE } from "./cancel-rule";
import { tenureNoteFor } from "./tenure-service";
import { bangkokParts } from "@/lib/datetime";
import type { DecideInput, LeaveCreateInput, LeaveListQuery } from "./schema";
import { appBaseUrl } from "@/lib/app-url";

type Meta = { ip?: string; userAgent?: string };

const LEAVE_TYPE_LABEL: Record<string, string> = {
  ANNUAL: "ลาพักร้อน",
  SICK: "ลาป่วย",
  PERSONAL: "ลากิจ",
  UNPAID: "ลาไม่รับค่าจ้าง",
  OTHER: "อื่น ๆ",
  HOLIDAY_SWAP: "ใช้สิทธิ์วันหยุด",
  MATERNITY: "ลาคลอด",
};

// The list fields, without the attachment: an attachment is an inline base64 file of up to 3 MB, and the queue
// lists (also polled for the nav badge) carry up to 200 rows. Only single-record reads add attachmentUrl.
const requestListSelect = {
  id: true,
  type: true,
  startDate: true,
  endDate: true,
  halfDay: true,
  halfDayPeriod: true,
  days: true,
  unit: true,
  hours: true,
  startTime: true,
  endTime: true,
  reason: true,
  status: true,
  approverEmployeeId: true,
  decidedAt: true,
  decisionNote: true,
  createdAt: true,
  employee: {
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true, gender: true },
  },
} satisfies Prisma.LeaveRequestSelect;

const requestSelect = { ...requestListSelect, attachmentUrl: true } satisfies Prisma.LeaveRequestSelect;


/**
 * HR-level approvers may act on ANY request company-wide; a plain Manager
 * only ever holds `leave:manage` (own-team only, enforced by the
 * managesRequester check at each call site) — `leave:approve` is deliberately
 * HR-exclusive so this check can't be satisfied by a team-scoped role.
 */
function isHrLevel(session: AccessClaims): boolean {
  return can(session.perms, "leave:approve");
}

// Historical system defaults — used only as a fallback so requesting leave
// keeps working before HR sets real numbers. Company.leaveQuota{Annual,Sick,
// Personal}Days are nullable with no @default specifically so "never
// configured" (null) can't be confused with a deliberate real value.
const FALLBACK_DAY_QUOTA: Record<string, number> = { ANNUAL: 10, SICK: 30, PERSONAL: 3 };

/** HR-configured default quota (days/year) per paid leave type, for this company. */
export async function getCompanyLeaveQuota(companyId: string): Promise<Record<string, number>> {
  const company = await prisma.company.findFirst({
    where: { id: companyId, deletedAt: null },
    select: { leaveQuotaAnnualDays: true, leaveQuotaSickDays: true, leaveQuotaPersonalDays: true },
  });
  return {
    ANNUAL: company?.leaveQuotaAnnualDays ?? FALLBACK_DAY_QUOTA.ANNUAL,
    SICK: company?.leaveQuotaSickDays ?? FALLBACK_DAY_QUOTA.SICK,
    PERSONAL: company?.leaveQuotaPersonalDays ?? FALLBACK_DAY_QUOTA.PERSONAL,
    UNPAID: 0,
    OTHER: 0,
  };
}

/** Whether HR has actually set a real day-quota for this company (any of the
 * three types configured counts as "reviewed") — the UI hides the numbers
 * while this is false instead of showing an unreviewed fallback as policy. */
export async function isCompanyLeaveQuotaConfigured(companyId: string): Promise<boolean> {
  const company = await prisma.company.findFirst({
    where: { id: companyId, deletedAt: null },
    select: { leaveQuotaAnnualDays: true, leaveQuotaSickDays: true, leaveQuotaPersonalDays: true },
  });
  return (
    company?.leaveQuotaAnnualDays != null ||
    company?.leaveQuotaSickDays != null ||
    company?.leaveQuotaPersonalDays != null
  );
}

/**
 * Daily-wage employees don't get a paid-leave day/hour quota yet — still a
 * trial/provisional tier, same "not yet extended to DAILY" reasoning already
 * applied to Social Security in payroll/calc.ts. Only affects quota
 * resolution when no LeaveBalance row exists yet; an existing row (from
 * before this policy, or a manual HR adjustment) is left alone.
 */
export async function isDailyCompensation(employeeId: string): Promise<boolean> {
  const emp = await prisma.employee.findFirst({ where: { id: employeeId }, select: { compensationType: true } });
  return emp?.compensationType === "DAILY";
}

/** Remaining days for a paid leave type this year — quota if no balance row exists yet. */
export async function getRemainingBalance(
  companyId: string,
  employeeId: string,
  type: string,
  year: number,
): Promise<number> {
  const balance = await prisma.leaveBalance.findUnique({
    where: { employeeId_year_type: { employeeId, year, type: type as never } },
    select: { totalDays: true, usedDays: true },
  });
  if (balance) return leaveDaysLeft(balance.totalDays, balance.usedDays);
  if (await isDailyCompensation(employeeId)) return 0;
  const quota = await getCompanyLeaveQuota(companyId);
  return Math.max(0, quota[type] ?? 0);
}

/** HR-configured hourly quota (hours/year) for the leave types that support it. */
export async function getCompanyLeaveHourQuota(companyId: string): Promise<Record<string, number>> {
  const company = await prisma.company.findFirst({
    where: { id: companyId, deletedAt: null },
    select: { leaveQuotaSickHours: true, leaveQuotaPersonalHours: true },
  });
  return {
    SICK: company?.leaveQuotaSickHours ?? 0,
    PERSONAL: company?.leaveQuotaPersonalHours ?? 0,
  };
}

/** Remaining hours for a leave type this year: the type's own hour quota when
 * HR set one, otherwise the remaining days × 8 (see hour-pool.ts). */
export async function getRemainingHourBalance(
  companyId: string,
  employeeId: string,
  type: string,
  year: number,
): Promise<number> {
  const balance = await prisma.leaveBalance.findUnique({
    where: { employeeId_year_type: { employeeId, year, type: type as never } },
    select: { totalDays: true, usedDays: true, totalHours: true, usedHours: true },
  });
  if (balance) return remainingLeaveHours(balance);
  if (await isDailyCompensation(employeeId)) return 0;
  const hourQuota = await getCompanyLeaveHourQuota(companyId);
  const dayQuota = await getCompanyLeaveQuota(companyId);
  return remainingLeaveHours({ totalDays: dayQuota[type] ?? 0, usedDays: 0, totalHours: hourQuota[type] ?? 0, usedHours: 0 });
}

/** Sick-leave uses already made in the months a new leave from `startDate` to `endDate` runs through (see sickUsesBefore). `db` is `prisma`, or `tx` inside the lock. */
async function sickUsesInMonthsOf(db: LockedDb, companyId: string, employeeId: string, startDate: Date, endDate: Date): Promise<number> {
  const window = sickWindow(startDate, endDate);
  // Any request that overlaps the window: it started before the window ends and has not ended before it begins.
  const overlapping = await db.leaveRequest.findMany({
    where: { companyId, employeeId, type: "SICK", deletedAt: null, startDate: { lt: window.to }, endDate: { gte: window.from } },
    select: { type: true, status: true, startDate: true, endDate: true },
  });
  return sickUsesBefore(overlapping, startDate, endDate);
}

/**
 * Throws when this sick-leave request needs a medical certificate and has none. Nothing to check for other types or
 * when a certificate is attached. `db` is `prisma` for the early check, `tx` under the lock (the count is read again
 * there, because two quick requests can both have counted before either was saved).
 */
async function assertSickCertificate(db: LockedDb, companyId: string, employeeId: string, input: LeaveCreateInput, days: number): Promise<void> {
  if (input.type !== "SICK" || input.attachmentUrl) return;
  const uses = await sickUsesInMonthsOf(db, companyId, employeeId, input.startDate, input.endDate);
  if (needsMedicalCertificate(input.type, input.unit, days, uses)) throw BadRequest(medicalCertMessage(uses));
}

/** Maternity leave is for women only; the gender is the employee record's, so the form hides the type for everyone else and this is the backstop. */
export async function canTakeMaternity(companyId: string, employeeId: string): Promise<boolean> {
  const emp = await prisma.employee.findFirst({ where: { id: employeeId, companyId, deletedAt: null }, select: { gender: true } });
  return emp?.gender === "FEMALE";
}

export async function createLeave(
  companyId: string,
  session: AccessClaims,
  input: LeaveCreateInput,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  if (input.type === "MATERNITY" && !(await canTakeMaternity(companyId, employeeId))) {
    throw BadRequest("ลาคลอดใช้ได้เฉพาะพนักงานหญิง");
  }
  const isHourly = input.unit === "HOUR";
  const holidays: HolidaySet = await holidayDatesBetween(companyId, input.startDate, input.endDate);
  const days = isHourly ? 0 : computeLeaveDays(input.startDate, input.endDate, input.halfDay, holidays);
  const hours = isHourly ? computeLeaveHours(input.startTime!, input.endTime!) : null;

  // The working week is Monday to Saturday and company holidays are not leave days, so a request that only covers
  // Sundays and holidays has nothing to take leave for.
  if (isHourly ? isLeaveFreeDay(input.startDate, holidays) : days === 0) {
    throw BadRequest(noLeaveDayMessage(input.startDate, isHourly ? input.startDate : input.endDate, holidays));
  }

  // Sick leave: the 3rd use of a month onward (in any month the leave runs through), or more than 2 days in one request, needs a medical certificate attached.
  // Checked here first so the person gets this message before any other one; checked again under the lock below.
  await assertSickCertificate(prisma, companyId, employeeId, input, days);

  if (isHourly && !canTakeHourly(input.type)) {
    throw BadRequest("ลาเป็นชั่วโมงได้เฉพาะลาป่วย ลากิจ และลาไม่รับค่าจ้าง");
  }
  if (isHourly && deductsBalance(input.type)) {
    const remaining = await getRemainingHourBalance(companyId, employeeId, input.type, input.startDate.getUTCFullYear());
    if (hours! > remaining) {
      throw BadRequest(
        `${LEAVE_TYPE_LABEL[input.type] ?? input.type}เหลือ ${remaining} ชม. แต่ขอ ${hours} ชม. ลดจำนวนชั่วโมง หรือเปลี่ยนเป็นลาไม่รับค่าจ้าง`,
      );
    }
  } else if (deductsBalance(input.type)) {
    const remaining = await getRemainingBalance(companyId, employeeId, input.type, input.startDate.getUTCFullYear());
    if (days > remaining) {
      const requested = input.halfDay
        ? `ครึ่งวัน${input.halfDayPeriod ? ` (${HALF_DAY_PERIOD_LABEL[input.halfDayPeriod]})` : ""}`
        : `${days} วัน`;
      throw BadRequest(
        `${LEAVE_TYPE_LABEL[input.type] ?? input.type}เหลือ ${remaining} วัน แต่ขอ ${requested} ลดจำนวนวัน หรือเปลี่ยนเป็นลาไม่รับค่าจ้าง`,
      );
    }
  }

  // A full-day request conflicts with anything overlapping that date range
  // regardless of unit; an hourly request can only be reliably said to
  // conflict with an existing full-day request covering that date — two
  // hourly requests on the same day may occupy different time slots we don't
  // compare here. Without this, the same date range could be approved twice
  // and LeaveBalance debited twice for the same day(s).
  // The check and the insert run under one lock per person, so two quick requests (a double tap, a retry) cannot both pass it.
  const record = await withAdvisoryLock(`leave:${employeeId}`, async (tx) => {
    await assertSickCertificate(tx, companyId, employeeId, input, days);
    const overlap = await tx.leaveRequest.findFirst({
      where: {
        companyId,
        employeeId,
        deletedAt: null,
        status: { in: ["PENDING", "APPROVED"] },
        startDate: { lte: input.endDate },
        endDate: { gte: input.startDate },
        ...(isHourly ? { unit: "DAY" } : {}),
      },
      select: { id: true },
    });
    if (overlap) {
      throw BadRequest("มีคำขอลาวันที่เลือกอยู่แล้ว ยกเลิกคำขอเดิมในหน้า ประวัติการลา ก่อน แล้วค่อยขอลาใหม่");
    }
    // Two hourly requests on the same day may not cover the same time, or the hours would be paid or deducted twice.
    if (isHourly) {
      const sameDay = await tx.leaveRequest.findMany({
        where: { companyId, employeeId, deletedAt: null, status: { in: ["PENDING", "APPROVED"] }, unit: "HOUR", startDate: input.startDate },
        select: { startTime: true, endTime: true },
      });
      const clash = sameDay.find((r) => r.startTime && r.endTime && timeRangesOverlap(input.startTime!, input.endTime!, r.startTime, r.endTime));
      if (clash) throw BadRequest(`วันนั้นมีคำขอลา ${clash.startTime}-${clash.endTime} น. อยู่แล้ว เลือกช่วงเวลาที่ไม่ซ้ำกัน`);
    }

    return tx.leaveRequest.create({
      data: {
        companyId,
        employeeId,
        type: input.type,
        startDate: input.startDate,
        endDate: input.endDate,
        halfDay: input.halfDay,
        halfDayPeriod: input.halfDay ? input.halfDayPeriod : null,
        days,
        skippedHolidays: isHourly ? [] : [...holidays].sort(),
        unit: input.unit,
        hours,
        startTime: isHourly ? input.startTime : null,
        endTime: isHourly ? input.endTime : null,
        reason: input.reason,
        attachmentUrl: input.attachmentUrl,
        status: "PENDING",
        createdById: session.sub,
        updatedById: session.sub,
      },
      select: requestSelect,
    });
  });

  const requester = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: { firstName: true, lastName: true, nickname: true },
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "leave.create",
    entity: "LeaveRequest",
    entityId: record.id,
    after: isHourly ? { type: input.type, hours } : { type: input.type, days },
    ...meta,
  });

  const amountLabel = isHourly
    ? `${hours} ชม. (${input.startTime}–${input.endTime})`
    : input.halfDay
      ? `ครึ่งวัน${input.halfDayPeriod ? ` (${HALF_DAY_PERIOD_LABEL[input.halfDayPeriod]})` : ""}`
      : `${days} วัน`;
  const leaveNotice = {
    title: "มีคำขอลา รอคุณอนุมัติ",
    body: `${requester ? displayName(requester) : ""} ขอ${LEAVE_TYPE_LABEL[input.type] ?? input.type} ${amountLabel}`,
    category: "leave",
    link: `/leave/${record.id}`,
  };
  // Manager, or HR when there is no manager or the manager handed approvals to HR.
  const { routedTo } = await notifyApprovalOwners(companyId, employeeId, "leave:approve", leaveNotice, session.sub);

  await broadcastToLineGroups(
    companyId,
    "hr-alerts",
    `📋 มีคำขอลารออนุมัติ\n${requester ? displayName(requester) : ""} ขอ${LEAVE_TYPE_LABEL[input.type] ?? input.type} ${amountLabel}\n${appBaseUrl() + `/leave/${record.id}`}`,
    "leave",
  );

  return { ...record, routedTo };
}

export async function listLeave(
  companyId: string,
  session: AccessClaims,
  query: LeaveListQuery,
) {
  let employeeIds: string[] | undefined;

  if (query.scope === "me") {
    employeeIds = [requireEmployeeId(session)];
  } else if (query.scope === "team" && !isHrLevel(session)) {
    // HR-level approvers see every pending request company-wide, not just
    // requests from employees whose managerId literally points at them.
    const reports = await prisma.employee.findMany({
      where: { companyId, managerId: session.employeeId ?? "__none__", deletedAt: null },
      select: { id: true },
    });
    employeeIds = reports.map((r) => r.id);
    if (employeeIds.length === 0) return [];
  }
  // scope "all", or scope "team" for an HR-level approver → company-wide
  // "team" + PENDING is the approval queue: never your own request there (decideLeave refuses it with 403). The team
  // history tab (no status) keeps HR's own leave like everyone else's.
  const excludeSelf =
    query.scope === "team" && query.status === "PENDING" && session.employeeId ? { NOT: { employeeId: session.employeeId } } : {};

  return prisma.leaveRequest.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...excludeSelf,
      ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.type ? { type: query.type } : {}),
    },
    select: requestListSelect,
    orderBy: { createdAt: "desc" },
    // Pending queues must match dashboard counts; history stays capped.
    take: query.status === "PENDING" ? 5000 : 200,
  });
}

export async function getLeave(companyId: string, session: AccessClaims, id: string) {
  const record = await prisma.leaveRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { ...requestSelect, employee: { select: { ...requestSelect.employee.select, managerId: true } } },
  });
  if (!record) throw NotFound("ไม่พบคำขอลา");

  const own = record.employee.id === session.employeeId;
  const managesRequester = record.employee.managerId === session.employeeId;
  if (!own && !managesRequester && !isHrLevel(session)) {
    throw Forbidden("ไม่มีสิทธิ์ดูคำขอลานี้");
  }
  return record;
}

export async function decideLeave(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: DecideInput,
  meta?: Meta,
) {
  const req = await prisma.leaveRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: {
      id: true,
      employeeId: true,
      type: true,
      days: true,
      halfDay: true,
      halfDayPeriod: true,
      unit: true,
      hours: true,
      status: true,
      startDate: true,
      employee: { select: { managerId: true } },
    },
  });
  if (!req) throw NotFound("ไม่พบคำขอลา");
  if (req.status !== "PENDING") throw BadRequest("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");

  // Governance: can't approve your own request.
  if (req.employeeId === session.employeeId) {
    throw Forbidden("อนุมัติคำขอของตัวเองไม่ได้ ต้องให้หัวหน้าหรือ HR อนุมัติ");
  }
  // Authorization: only the requester's manager, or an HR-level approver.
  const isManager = req.employee.managerId === session.employeeId;
  if (!isManager && !isHrLevel(session)) {
    throw Forbidden("อนุมัติได้เฉพาะคำขอของทีมที่คุณดูแล");
  }

  const nextStatus = input.action === "approve" ? "APPROVED" : "REJECTED";
  const isHourly = req.unit === "HOUR";
  // Unpaid hours come from no quota: nothing to check or count.
  const usesBalance = deductsBalance(req.type);

  let quotaDaysForNewBalance = 0;
  let quotaHoursForNewBalance = 0;
  // The hour quota of the balance this hourly request comes out of: 0 means it uses the day balance.
  let hourPoolTotal = 0;
  if (input.action === "approve") {
    if (isHourly && usesBalance) {
      const remaining = await getRemainingHourBalance(companyId, req.employeeId, req.type, req.startDate.getUTCFullYear());
      if ((req.hours ?? 0) > remaining) {
        throw BadRequest(
          `อนุมัติไม่ได้ ${LEAVE_TYPE_LABEL[req.type] ?? req.type}ของพนักงานเหลือ ${remaining} ชม. แต่ขอ ${req.hours} ชม. กด ไม่อนุมัติ หรือให้พนักงานเปลี่ยนเป็นลาไม่รับค่าจ้าง`,
        );
      }
      const hourQuota = await getCompanyLeaveHourQuota(companyId);
      quotaHoursForNewBalance = hourQuota[req.type] ?? 0;
      const dayQuota = await getCompanyLeaveQuota(companyId);
      quotaDaysForNewBalance = dayQuota[req.type] ?? 0;
      const existing = await prisma.leaveBalance.findUnique({
        where: { employeeId_year_type: { employeeId: req.employeeId, year: req.startDate.getUTCFullYear(), type: req.type } },
        select: { totalHours: true },
      });
      hourPoolTotal = existing ? existing.totalHours : quotaHoursForNewBalance;
    } else if (usesBalance) {
      const remaining = await getRemainingBalance(companyId, req.employeeId, req.type, req.startDate.getUTCFullYear());
      if (req.days > remaining) {
        const requested = req.halfDay
          ? `ครึ่งวัน${req.halfDayPeriod ? ` (${HALF_DAY_PERIOD_LABEL[req.halfDayPeriod]})` : ""}`
          : `${req.days} วัน`;
        throw BadRequest(
          `อนุมัติไม่ได้ ${LEAVE_TYPE_LABEL[req.type] ?? req.type}ของพนักงานเหลือ ${remaining} วัน แต่ขอ ${requested} กด ไม่อนุมัติ หรือให้พนักงานเปลี่ยนเป็นลาไม่รับค่าจ้าง`,
        );
      }
      const quota = await getCompanyLeaveQuota(companyId);
      quotaDaysForNewBalance = quota[req.type] ?? 0;
      // A day request can be the first to create this year's row; give it the hour quota too,
      // or later hourly leave of this type would come out of the days instead.
      const hourQuota = await getCompanyLeaveHourQuota(companyId);
      quotaHoursForNewBalance = hourQuota[req.type] ?? 0;
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    // Compare-and-swap on status: the PENDING check above and the balance
    // upsert below are separate round-trips, so two concurrent decide calls
    // (double-click, retry, or a second approver) can both pass that check
    // before either commits. Guarding this update on the status already read
    // means only the first transaction proceeds to the balance increment —
    // the second sees count 0 and aborts before ever touching LeaveBalance.
    const { count } = await tx.leaveRequest.updateMany({
      where: { id: req.id, status: "PENDING" },
      data: {
        status: nextStatus,
        approverEmployeeId: session.employeeId ?? null,
        approverUserId: session.sub,
        decidedAt: new Date(),
        decisionNote: input.note,
        updatedById: session.sub,
      },
    });
    if (count === 0) throw Conflict("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
    const rec = await tx.leaveRequest.findFirstOrThrow({ where: { id: req.id }, select: requestSelect });

    if (input.action === "approve" && usesBalance) {
      const year = req.startDate.getUTCFullYear();
      const balanceKey = { employeeId_year_type: { employeeId: req.employeeId, year, type: req.type } };
      // The balance was checked before the transaction, so two approvals for the same
      // person can both pass it. Check again here against the row as it is now, and
      // write only if nobody changed the used amounts since we read them.
      const bal = await tx.leaveBalance.findUnique({
        where: balanceKey,
        select: { totalDays: true, usedDays: true, totalHours: true, usedHours: true },
      });
      if (bal) {
        if (isHourly) {
          const left = remainingLeaveHours(bal);
          if ((req.hours ?? 0) > left) {
            throw BadRequest(`อนุมัติไม่ได้ ${LEAVE_TYPE_LABEL[req.type] ?? req.type}ของพนักงานเหลือ ${left} ชม. แต่ขอ ${req.hours} ชม. กด ไม่อนุมัติ หรือให้พนักงานเปลี่ยนเป็นลาไม่รับค่าจ้าง`);
          }
        } else if (req.days > leaveDaysLeft(bal.totalDays, bal.usedDays)) {
          throw BadRequest(`อนุมัติไม่ได้ ${LEAVE_TYPE_LABEL[req.type] ?? req.type}ของพนักงานเหลือ ${leaveDaysLeft(bal.totalDays, bal.usedDays)} วัน แต่ขอ ${req.days} วัน กด ไม่อนุมัติ หรือให้พนักงานเปลี่ยนเป็นลาไม่รับค่าจ้าง`);
        }
        const hourly = hourlyUsage(isHourly ? req.hours ?? 0 : 0, bal.totalHours);
        const { count: bumped } = await tx.leaveBalance.updateMany({
          where: { employeeId: req.employeeId, year, type: req.type, usedDays: bal.usedDays, usedHours: bal.usedHours },
          data: isHourly
            ? { usedHours: { increment: hourly.usedHours }, usedDays: { increment: hourly.usedDays } }
            : { usedDays: { increment: req.days } },
        });
        if (bumped === 0) throw Conflict("ยอดวันลาเพิ่งเปลี่ยน เปิดหน้านี้ใหม่แล้วกด อนุมัติ อีกครั้ง");
      } else {
        const hourly = hourlyUsage(isHourly ? req.hours ?? 0 : 0, hourPoolTotal);
        try {
          await tx.leaveBalance.create({
            data: {
              companyId,
              employeeId: req.employeeId,
              year,
              type: req.type,
              totalDays: quotaDaysForNewBalance,
              usedDays: isHourly ? hourly.usedDays : req.days,
              totalHours: quotaHoursForNewBalance,
              usedHours: isHourly ? hourly.usedHours : 0,
            },
          });
        } catch (e) {
          // Another approval created the row first.
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
            throw Conflict("ยอดวันลาเพิ่งเปลี่ยน เปิดหน้านี้ใหม่แล้วกด อนุมัติ อีกครั้ง");
          }
          throw e;
        }
      }
    }

    return rec;
  });
  // Drop the dashboard watch cache right after the write, before anything below can throw.
  if (nextStatus === "APPROVED") refreshAttendanceWatch(companyId);

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: `leave.${input.action}`,
    entity: "LeaveRequest",
    entityId: req.id,
    after: { status: nextStatus },
    ...meta,
  });

  // Deciding the request is itself the acknowledgment — clears the
  // approver's "รออนุมัติ" notification even if they approved straight from
  // a LINE push-notification link, which never touches the in-app bell/list.
  if (session.employeeId) {
    await markNotificationsByLinkRead(companyId, session.employeeId, `/leave/${req.id}`);
  }

  const decidedAmountLabel = isHourly
    ? `${req.hours} ชม.`
    : req.halfDay
      ? `ครึ่งวัน${req.halfDayPeriod ? ` (${HALF_DAY_PERIOD_LABEL[req.halfDayPeriod]})` : ""}`
      : `${req.days} วัน`;
  await createNotification(
    companyId,
    req.employeeId,
    {
      title: nextStatus === "APPROVED" ? "คำขอลาอนุมัติแล้ว" : "ไม่อนุมัติคำขอลา",
      body: `${LEAVE_TYPE_LABEL[req.type] ?? req.type} ${decidedAmountLabel}${input.note ? ` หมายเหตุ: ${input.note}` : ""}`,
      category: "leave",
      link: `/leave/${req.id}`,
    },
    session.sub,
  );

  return updated;
}

export async function cancelLeave(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const req = await prisma.leaveRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: {
      id: true,
      employeeId: true,
      type: true,
      days: true,
      halfDay: true,
      halfDayPeriod: true,
      unit: true,
      hours: true,
      status: true,
      startDate: true,
      employee: { select: { firstName: true, lastName: true, nickname: true, managerId: true } },
    },
  });
  if (!req) throw NotFound("ไม่พบคำขอลา");
  // Own PENDING: any time. Own APPROVED: only before it starts (Bangkok date). HR-level: any APPROVED leave.
  const isOwn = !!session.employeeId && req.employeeId === session.employeeId;
  const problem = leaveCancelProblem({
    status: req.status,
    startDate: req.startDate,
    todayBangkok: bangkokParts().dateUTC,
    isOwn,
    isHr: isHrLevel(session),
  });
  if (problem) throw problem === NOT_OWN_MESSAGE ? Forbidden(problem) : BadRequest(problem);
  const byHr = !isOwn;

  const wasApproved = req.status === "APPROVED";
  const isHourly = req.unit === "HOUR";

  const updated = await prisma.$transaction(async (tx) => {
    const { count } = await tx.leaveRequest.updateMany({
      where: { id: req.id, status: req.status },
      data: { status: "CANCELLED", updatedById: session.sub },
    });
    if (count === 0) throw Conflict("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
    const rec = await tx.leaveRequest.findFirstOrThrow({
      where: { id: req.id },
      select: requestSelect,
    });

    // Restore balance if a previously-approved paid leave is cancelled.
    if (req.status === "APPROVED" && deductsBalance(req.type)) {
      const year = req.startDate.getUTCFullYear();
      if (isHourly) {
        // Give back to the same balance the approval took it from (hours, or days at 8 hours a day).
        const bal = await tx.leaveBalance.findUnique({
          where: { employeeId_year_type: { employeeId: req.employeeId, year, type: req.type } },
          select: { totalHours: true },
        });
        if (bal) {
          const back = hourlyUsage(req.hours ?? 0, bal.totalHours);
          await tx.leaveBalance.update({
            where: { employeeId_year_type: { employeeId: req.employeeId, year, type: req.type } },
            data: { usedHours: { decrement: back.usedHours }, usedDays: { decrement: back.usedDays } },
          });
        }
      } else {
        await tx.leaveBalance.updateMany({
          where: { employeeId: req.employeeId, year, type: req.type },
          data: { usedDays: { decrement: req.days } },
        });
      }
    }

    return rec;
  });
  // Drop the dashboard watch cache right after the write, before anything below can throw.
  if (wasApproved) refreshAttendanceWatch(companyId);

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "leave.cancel",
    entity: "LeaveRequest",
    entityId: req.id,
    before: { status: req.status },
    after: { status: "CANCELLED", byHr },
    ...meta,
  });

  const amountLabel = isHourly
    ? `${req.hours} ชม.`
    : req.halfDay
      ? `ครึ่งวัน${req.halfDayPeriod ? ` (${HALF_DAY_PERIOD_LABEL[req.halfDayPeriod]})` : ""}`
      : `${req.days} วัน`;
  const typeLabel = LEAVE_TYPE_LABEL[req.type] ?? req.type;
  const whatCancelled = byHr
    ? `HR ยกเลิก${typeLabel} ${amountLabel} ของ ${displayName(req.employee)} (ที่อนุมัติไปแล้ว)`
    : `${displayName(req.employee)} ยกเลิก${typeLabel} ${amountLabel}${wasApproved ? " (ที่อนุมัติไปแล้ว)" : ""}`;
  // The manager either still needs to know not to act on a now-cancelled
  // PENDING request, or (if it was already APPROVED) that the leave they
  // were expecting no longer happens — silent cancellation otherwise leaves
  // them to discover it only by re-checking the list themselves.
  await notifyApprovalOwners(
    companyId,
    req.employeeId,
    "leave:approve",
    {
      title: byHr ? "HR ยกเลิกใบลาแล้ว" : "พนักงานยกเลิกคำขอลาแล้ว",
      body: whatCancelled,
      category: "leave",
      link: `/leave/${req.id}`,
    },
    session.sub,
  );
  // HR cancelled someone else's leave: the employee must hear it from the system, not find out later.
  if (byHr) {
    await createNotification(
      companyId,
      req.employeeId,
      {
        title: "HR ยกเลิกใบลาของคุณแล้ว",
        body: `${typeLabel} ${amountLabel}${deductsBalance(req.type) ? " วันลาคืนเข้าสิทธิ์แล้ว" : ""}`,
        category: "leave",
        link: `/leave/${req.id}`,
      },
      session.sub,
    );
  }
  await broadcastToLineGroups(companyId, "hr-alerts", `↩️ ${whatCancelled}`, "leave", "info");

  return updated;
}

/**
 * Balances for all paid leave types this year, in a fixed display order.
 * A type with no LeaveBalance row yet (no leave of that type ever approved
 * this year) is synthesized from the company's default quota so the UI shows
 * the full entitlement from day one instead of an empty state — but if HR
 * has never actually configured a real quota, that synthesized number is
 * just the historical system fallback, not a reviewed policy. `daysConfigured`
 * flags that case so the UI can hide the number instead of showing it as if
 * it were real; an existing LeaveBalance row is always treated as configured
 * (it exists because a leave of that type was actually approved before).
 */
export async function getBalances(companyId: string, session: AccessClaims, year?: number) {
  return getBalancesFor(companyId, requireEmployeeId(session), year);
}

/** The same balances for any employee; the caller decides who may see them (the AI assistant checks its scope first). */
export async function getBalancesFor(companyId: string, employeeId: string, year?: number) {
  const y = year ?? new Date().getFullYear();
  const rows = await prisma.leaveBalance.findMany({
    where: { companyId, employeeId, year: y },
    select: { id: true, type: true, year: true, totalDays: true, usedDays: true, totalHours: true, usedHours: true },
  });
  const byType = new Map(rows.map((r) => [r.type as string, r]));
  const pendingRows = await prisma.leaveRequest.findMany({
    where: {
      companyId,
      employeeId,
      deletedAt: null,
      status: "PENDING",
      unit: "DAY",
      startDate: { lt: new Date(Date.UTC(y + 1, 0, 1)) },
      endDate: { gte: new Date(Date.UTC(y, 0, 1)) },
    },
    select: { type: true, days: true },
  });
  const pendingOf = (type: string) => Math.round(pendingRows.filter((r) => r.type === type).reduce((s, r) => s + r.days, 0) * 10) / 10;
  const isDaily = await isDailyCompensation(employeeId);
  // Daily-wage employees show a real, deliberate 0/0 (not "ยังไม่ได้ตั้งค่า")
  // — this is intentional policy, not an oversight HR needs to fix.
  const quota = isDaily ? { ANNUAL: 0, SICK: 0, PERSONAL: 0 } : await getCompanyLeaveQuota(companyId);
  const hourQuota = isDaily ? { SICK: 0, PERSONAL: 0 } : await getCompanyLeaveHourQuota(companyId);
  const daysConfigured = isDaily ? true : await isCompanyLeaveQuotaConfigured(companyId);

  // Where the annual number comes from (years of service or set by HR); null before 2027, for daily wage and with no hire date.
  const annualTenure = await tenureNoteFor(companyId, employeeId, y);

  return PAID_LEAVE_TYPES.map((type) => {
    const existing = byType.get(type);
    const tenure = type === "ANNUAL" ? annualTenure : null;
    // A row existing doesn't by itself mean HR reviewed a real quota — an
    // approved leave upserts one (usedDays > 0, genuinely earned trust), but
    // so does onboarding/seeding a starter row that nobody ever touches
    // (usedDays stays 0 forever). Only the company-level signal actually
    // tells the two apart, so use it for every row, not just synthesized ones.
    if (existing) return { ...existing, daysConfigured, pendingDays: pendingOf(type), tenure };
    return {
      id: `virtual-${type}-${y}`,
      daysConfigured,
      pendingDays: pendingOf(type),
      tenure,
      type: type as LeaveType,
      year: y,
      totalDays: quota[type] ?? 0,
      usedDays: 0,
      totalHours: hourQuota[type] ?? 0,
      usedHours: 0,
    };
  });
}
