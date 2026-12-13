import { Prisma } from "@prisma/client";
import { hasEmployee, requireEmployeeId } from "@/lib/auth/employee";
import { refreshAttendanceWatch } from "@/features/attendance-status/watch-cache";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest, Conflict, Forbidden, NotFound } from "@/lib/api/errors";
import { createNotification } from "@/features/notification/service";
import { notifyApprovalOwners } from "@/features/notification/approval-routing";
import { broadcastToLineGroups } from "@/lib/integrations/line-group-broadcast";
import { bangkokParts, lateOrPresent, EARLY_LEAVE_GRACE_MIN } from "@/lib/datetime";
import { isEarlyLeaveElapsed, minutesSinceWorkDate } from "@/features/attendance/overnight";
import { resolveShiftMinutes } from "@/lib/attendance-shift";
import type { AccessClaims } from "@/lib/auth/jwt";
import type {
  AttendanceCorrectionCreateInput,
  AttendanceCorrectionDecideInput,
  AttendanceCorrectionListQuery,
} from "./schema";
import { appBaseUrl } from "@/lib/app-url";
import { displayName, formatDate } from "@/lib/format";

type Meta = { ip?: string; userAgent?: string };

const requestSelect = {
  id: true,
  workDate: true,
  requestedClockIn: true,
  requestedClockOut: true,
  reason: true,
  status: true,
  decidedAt: true,
  decisionNote: true,
  createdAt: true,
  employee: {
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true, gender: true },
  },
} satisfies Prisma.AttendanceCorrectionRequestSelect;


/**
 * HR-level approvers may act on ANY request company-wide; a plain Manager
 * only ever holds `attendance:manage` (own-team only, enforced by the
 * managesRequester check at each call site) — `attendance:approve` is
 * deliberately HR-exclusive so this check can't be satisfied by a
 * team-scoped role.
 */
function isHrLevel(session: AccessClaims): boolean {
  return session.perms.includes("*") || session.perms.includes("attendance:approve");
}

/** Combines a YYYY-MM-DD date with an HH:mm time as a Bangkok wall-clock instant. */
function toBangkokDateTime(workDate: string, time: string): Date {
  return new Date(`${workDate}T${time}:00+07:00`);
}

/** A clock-out at or before the clock-in would make hours negative in payroll, so refuse it before it is saved. */
function assertOutAfterIn(inAt: Date | null | undefined, outAt: Date | null | undefined) {
  if (inAt && outAt && outAt <= inAt) {
    throw BadRequest("เวลาออกต้องอยู่หลังเวลาเข้า ตรวจเวลาที่ขอและเวลาที่บันทึกไว้เดิมของวันนั้นอีกครั้ง");
  }
}

export async function createAttendanceCorrection(
  companyId: string,
  session: AccessClaims,
  input: AttendanceCorrectionCreateInput,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);

  // A future date can't be corrected yet. This also catches a Buddhist-era year typed into the
  // date (2569-11-10 instead of 2026-11-10), which once landed an approved fix 543 years ahead
  // and left the real day untouched (1015, 10 Nov 2026).
  if (new Date(input.workDate) > bangkokParts().dateUTC) {
    throw BadRequest("ขอแก้เวลาได้เฉพาะวันนี้หรือวันที่ผ่านมาแล้ว ตรวจปีให้เป็น ค.ศ. (เช่น 2026)");
  }

  const requestedIn = input.requestedClockIn ? toBangkokDateTime(input.workDate, input.requestedClockIn) : null;
  let requestedOut = input.requestedClockOut ? toBangkokDateTime(input.workDate, input.requestedClockOut) : null;
  if (requestedOut && input.requestedClockOutNextDay) requestedOut = new Date(requestedOut.getTime() + 24 * 60 * 60 * 1000);
  assertOutAfterIn(requestedIn, requestedOut);

  // A request for only one punch is checked against the other punch already on record.
  const stored = await prisma.attendanceRecord.findUnique({
    where: { employeeId_workDate: { employeeId, workDate: new Date(input.workDate) } },
    select: { clockInAt: true, clockOutAt: true },
  });
  assertOutAfterIn(requestedIn ?? stored?.clockInAt, requestedOut ?? stored?.clockOutAt);

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: { firstName: true, lastName: true, nickname: true, managerId: true },
  });

  // Unlike leave, there was no guard against multiple PENDING correction
  // requests for the same day — a second approval for the same date would
  // silently clobber whatever the first one already wrote to AttendanceRecord
  // (both key on the same employeeId+workDate unique constraint), leaving
  // the earlier request shown as APPROVED even though its effect no longer
  // exists. One pending request per day is enough; a real update just needs
  // to edit or cancel the existing one first. The check and the insert run in one
  // serializable transaction so two quick submissions cannot both pass the check.
  let record;
  try {
    record = await prisma.$transaction(
      async (tx) => {
        const existingPending = await tx.attendanceCorrectionRequest.findFirst({
          where: { companyId, employeeId, workDate: new Date(input.workDate), status: "PENDING", deletedAt: null },
          select: { id: true },
        });
        if (existingPending) {
          throw Conflict("วันนี้มีคำขอแก้เวลารออนุมัติอยู่แล้ว รอหัวหน้าตอบ หรือยกเลิกคำขอเดิมก่อน");
        }
        return tx.attendanceCorrectionRequest.create({
          data: {
            companyId,
            employeeId,
            workDate: new Date(input.workDate),
            requestedClockIn: requestedIn,
            requestedClockOut: requestedOut,
            reason: input.reason,
            status: "PENDING",
            createdById: session.sub,
            updatedById: session.sub,
          },
          select: requestSelect,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (err) {
    // P2034: the other submission won the race.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
      throw Conflict("วันนี้มีคำขอแก้เวลารออนุมัติอยู่แล้ว รอหัวหน้าตอบ หรือยกเลิกคำขอเดิมก่อน");
    }
    throw err;
  }

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "attendance_correction.create",
    entity: "AttendanceCorrectionRequest",
    entityId: record.id,
    after: { workDate: input.workDate },
    ...meta,
  });

  // Thai Buddhist-year date for people ("9 ธ.ค. 2569"), not the ISO string the API uses.
  const workDateLabel = formatDate(input.workDate);
  const correctionNotice = {
    title: "มีคำขอแก้เวลา รอคุณอนุมัติ",
    body: `${employee ? displayName(employee) : ""} ขอแก้เวลาวันที่ ${workDateLabel}`,
    category: "attendance-correction",
    link: `/attendance/corrections/${record.id}`,
  };
  // Manager, or HR when there is no manager or the manager handed approvals to HR.
  await notifyApprovalOwners(companyId, employeeId, "attendance:approve", correctionNotice, session.sub);

  await broadcastToLineGroups(
    companyId,
    "hr-alerts",
    `📝 มีคำขอแก้เวลารออนุมัติ\n${employee ? displayName(employee) : ""} ขอแก้เวลาวันที่ ${workDateLabel}\n${appBaseUrl() + `/attendance/corrections/${record.id}`}`,
    "attendance-correction",
  );

  return record;
}

export async function listAttendanceCorrections(
  companyId: string,
  session: AccessClaims,
  query: AttendanceCorrectionListQuery,
) {
  let employeeIds: string[] | undefined;

  if (query.scope === "me") {
    // No employee record (admin, system account): nothing is "mine", so an empty list, not an error.
    if (!hasEmployee(session)) return [];
    employeeIds = [requireEmployeeId(session)];
  } else if (query.scope === "team" && !isHrLevel(session)) {
    // HR-level approvers see every pending request company-wide (same rule as
    // leave and OT) — otherwise a request from an employee with no manager, or
    // one whose manager is away, was invisible to everyone who could decide it.
    const reports = await prisma.employee.findMany({
      where: { companyId, managerId: session.employeeId ?? "__none__", deletedAt: null },
      select: { id: true },
    });
    employeeIds = reports.map((r) => r.id);
    if (employeeIds.length === 0) return [];
  }
  // "team" is the approval queue: never your own request there (the decide step refuses it with 403).
  const excludeSelf = query.scope === "team" && session.employeeId ? { NOT: { employeeId: session.employeeId } } : {};

  return prisma.attendanceCorrectionRequest.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...excludeSelf,
      ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
      ...(query.status ? { status: query.status } : {}),
    },
    select: requestSelect,
    orderBy: { createdAt: "desc" },
    take: query.status === "PENDING" ? 5000 : 200,
  });
}

export async function getAttendanceCorrection(companyId: string, session: AccessClaims, id: string) {
  const record = await prisma.attendanceCorrectionRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { ...requestSelect, employee: { select: { ...requestSelect.employee.select, managerId: true } } },
  });
  if (!record) throw NotFound("ไม่พบคำขอแก้เวลา");

  const own = record.employee.id === session.employeeId;
  const managesRequester = record.employee.managerId === session.employeeId;
  if (!own && !managesRequester && !isHrLevel(session)) {
    throw Forbidden("ไม่มีสิทธิ์ดูคำขอนี้");
  }
  return record;
}

export async function decideAttendanceCorrection(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: AttendanceCorrectionDecideInput,
  meta?: Meta,
) {
  const req = await prisma.attendanceCorrectionRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: {
      id: true,
      employeeId: true,
      status: true,
      workDate: true,
      requestedClockIn: true,
      requestedClockOut: true,
      employee: { select: { managerId: true } },
    },
  });
  if (!req) throw NotFound("ไม่พบคำขอแก้เวลา");
  if (req.status !== "PENDING") throw BadRequest("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  if (req.employeeId === session.employeeId) throw Forbidden("อนุมัติคำขอของตัวเองไม่ได้ ต้องให้หัวหน้าหรือ HR อนุมัติ");

  const isManager = req.employee.managerId === session.employeeId;
  if (!isManager && !isHrLevel(session)) {
    throw Forbidden("อนุมัติได้เฉพาะคำขอของทีมที่คุณดูแล");
  }

  const nextStatus = input.action === "approve" ? "APPROVED" : "REJECTED";
  const shift = input.action === "approve" ? await resolveShiftMinutes(req.employeeId, req.workDate) : null;

  const record = await prisma.$transaction(async (tx) => {
    // Compare-and-swap on status: the PENDING check above is a separate
    // round-trip from this write, so two concurrent decide calls (double-
    // click, retry, or a second approver — e.g. one approving, one rejecting)
    // can both pass that check before either commits. Without this guard,
    // both branches could each go on to write their own AttendanceRecord
    // upsert/skip below, leaving the request's final status inconsistent
    // with which write actually took effect.
    const { count } = await tx.attendanceCorrectionRequest.updateMany({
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
    const rec = await tx.attendanceCorrectionRequest.findFirstOrThrow({ where: { id: req.id }, select: requestSelect });

    if (input.action === "approve") {
      // Re-check against what is on record now: the other punch may have changed since the request was made.
      const stored = await tx.attendanceRecord.findUnique({
        where: { employeeId_workDate: { employeeId: req.employeeId, workDate: req.workDate } },
        select: { clockInAt: true, clockOutAt: true },
      });
      assertOutAfterIn(req.requestedClockIn ?? stored?.clockInAt, req.requestedClockOut ?? stored?.clockOutAt);
      const clockOutElapsed = req.requestedClockOut ? minutesSinceWorkDate(req.requestedClockOut, req.workDate) : null;
      const clockInMinutes = req.requestedClockIn ? bangkokParts(req.requestedClockIn).minutesOfDay : null;
      await tx.attendanceRecord.upsert({
        where: { employeeId_workDate: { employeeId: req.employeeId, workDate: req.workDate } },
        create: {
          companyId,
          employeeId: req.employeeId,
          workDate: req.workDate,
          clockInAt: req.requestedClockIn,
          clockOutAt: req.requestedClockOut,
          status: clockInMinutes != null ? lateOrPresent(clockInMinutes, shift!.startMin) : "PRESENT",
          earlyLeaveOut: clockOutElapsed != null ? isEarlyLeaveElapsed(clockOutElapsed, shift!, EARLY_LEAVE_GRACE_MIN) : false,
          note: "แก้เวลาตามคำขอแก้เวลาที่อนุมัติแล้ว",
          createdById: session.sub,
          updatedById: session.sub,
        },
        update: {
          ...(req.requestedClockIn ? { clockInAt: req.requestedClockIn } : {}),
          ...(req.requestedClockOut ? { clockOutAt: req.requestedClockOut } : {}),
          ...(clockInMinutes != null ? { status: lateOrPresent(clockInMinutes, shift!.startMin) } : {}),
          ...(clockOutElapsed != null ? { earlyLeaveOut: isEarlyLeaveElapsed(clockOutElapsed, shift!, EARLY_LEAVE_GRACE_MIN) } : {}),
          updatedById: session.sub,
        },
      });
    }

    return rec;
  });
  if (nextStatus === "APPROVED") refreshAttendanceWatch(companyId);

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: `attendance_correction.${input.action}`,
    entity: "AttendanceCorrectionRequest",
    entityId: req.id,
    ...meta,
  });

  await createNotification(
    companyId,
    req.employeeId,
    {
      title: nextStatus === "APPROVED" ? "คำขอแก้เวลาอนุมัติแล้ว" : "ไม่อนุมัติคำขอแก้เวลา",
      body: `${nextStatus === "APPROVED" ? "เวลาเข้าออกแก้ตามคำขอแล้ว" : "เวลาเข้าออกยังเป็นเวลาเดิม"}${input.note ? ` หมายเหตุ: ${input.note}` : ""}`,
      category: "attendance-correction",
      link: `/attendance/corrections/${req.id}`,
    },
    session.sub,
  );

  return record;
}

export async function cancelAttendanceCorrection(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  const req = await prisma.attendanceCorrectionRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, employeeId: true, status: true },
  });
  if (!req) throw NotFound("ไม่พบคำขอแก้เวลา");
  if (req.employeeId !== employeeId) throw Forbidden("ยกเลิกได้เฉพาะคำขอของตนเอง");
  if (req.status !== "PENDING") throw BadRequest("คำขอนี้ยกเลิกไม่ได้");

  const { count } = await prisma.attendanceCorrectionRequest.updateMany({
    where: { id: req.id, status: "PENDING" },
    data: { status: "CANCELLED", updatedById: session.sub },
  });
  if (count === 0) throw Conflict("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  const record = await prisma.attendanceCorrectionRequest.findFirstOrThrow({
    where: { id: req.id },
    select: requestSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "attendance_correction.cancel",
    entity: "AttendanceCorrectionRequest",
    entityId: req.id,
    ...meta,
  });

  // Tell whoever was asked to approve that the request is gone. The title carries "ยกเลิก", so
  // line-policy keeps it in the app (answers to requests are not pushed to LINE).
  const requester = await prisma.employee.findFirst({
    where: { id: req.employeeId, companyId, deletedAt: null },
    select: { firstName: true, lastName: true, nickname: true },
  });
  await notifyApprovalOwners(
    companyId,
    req.employeeId,
    "attendance:approve",
    {
      title: "คำขอแก้เวลายกเลิกแล้ว",
      body: `${requester ? displayName(requester) : "พนักงาน"} ยกเลิกคำขอแก้เวลาวันที่ ${formatDate(record.workDate)}`,
      category: "attendance-correction",
      link: `/attendance/corrections/${req.id}`,
    },
    session.sub,
  );

  return record;
}
