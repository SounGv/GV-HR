import { Prisma } from "@prisma/client";
import { requireEmployeeId } from "@/lib/auth/employee";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { withAdvisoryLock } from "@/lib/db-lock";
import { BadRequest, Conflict, Forbidden, NotFound } from "@/lib/api/errors";
import { createNotification, markNotificationsByLinkRead } from "@/features/notification/service";
import { notifyApprovalOwners } from "@/features/notification/approval-routing";
import { broadcastToLineGroups } from "@/lib/integrations/line-group-broadcast";
import type { AccessClaims } from "@/lib/auth/jwt";
import { can } from "@/lib/auth/rbac";
import {
  computeHours,
  dayOffReason,
  estimateAmount,
  findOtClash,
  isOvernightRange,
  otClashMessage,
  otRangeMessage,
  parseHM,
  shiftOverlapMessage,
  DAY_OFF_MULTIPLIER,
  multiplierFor,
} from "./calc";
import { resolveShiftMinutes } from "@/lib/attendance-shift";
import type { OtCreateInput, OtDecideInput, OtListQuery, OtUpdateReasonInput, OtUpdateNoteInput } from "./schema";
import { appBaseUrl } from "@/lib/app-url";
import { displayName } from "@/lib/format";

type Meta = { ip?: string; userAgent?: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

/**
 * The shift HR assigned for that day in "กะการทำงาน", or null when none is assigned. Used for the part of an
 * overnight OT after midnight: the company default shift is not applied to the next day, only a real assignment.
 */
async function assignedShiftMinutes(employeeId: string, date: Date): Promise<{ startMin: number; endMin: number } | null> {
  const assignment = await prisma.shiftAssignment.findUnique({
    where: { employeeId_date: { employeeId, date } },
    select: { template: { select: { startTime: true, endTime: true } } },
  });
  return assignment ? { startMin: parseHM(assignment.template.startTime), endMin: parseHM(assignment.template.endTime) } : null;
}

const requestSelect = {
  id: true,
  date: true,
  startTime: true,
  endTime: true,
  hours: true,
  multiplier: true,
  estimatedAmount: true,
  reason: true,
  status: true,
  decidedAt: true,
  decisionNote: true,
  createdAt: true,
  employee: {
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true, gender: true },
  },
} satisfies Prisma.OvertimeRequestSelect;


/**
 * HR-level approvers may act on ANY request company-wide; a plain Manager
 * only ever holds `overtime:manage` (own-team only, enforced by the
 * managesRequester check at each call site) — `overtime:approve` is
 * deliberately HR-exclusive so this check can't be satisfied by a
 * team-scoped role.
 */
function isHrLevel(session: AccessClaims): boolean {
  return can(session.perms, "overtime:approve");
}

export async function createOvertime(
  companyId: string,
  session: AccessClaims,
  input: OtCreateInput,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  // With endsNextDay the end time is on the next day (e.g. 20:00-01:00 = 5 hours). Only the time strings are
  // stored, end before start, which every reader already treats as past midnight; `hours` is stored here once
  // and the list, approval, payroll and reports all read that stored value.
  const hours = computeHours(input.startTime, input.endTime, input.endsNextDay);
  if (hours <= 0) throw BadRequest(otRangeMessage(input.endsNextDay));
  // The system, not the requester, sets the kind of day from the date: a Sunday or a company
  // holiday is a day off. An off Saturday cannot be known yet, so the approver corrects it on approval.
  const holidays = await prisma.holiday.findMany({
    where: { companyId, date: input.date, deletedAt: null },
    select: { date: true, name: true },
  });
  const isDayOff =
    dayOffReason(
      input.date.toISOString().slice(0, 10),
      holidays.map((h) => ({ date: h.date.toISOString(), name: h.name })),
    ) !== null;
  const multiplier = multiplierFor(isDayOff ? "DAY_OFF" : "NORMAL");
  if (!isDayOff) {
    const shift = await resolveShiftMinutes(employeeId, input.date);
    const nextShift = isOvernightRange(input.startTime, input.endTime)
      ? await assignedShiftMinutes(employeeId, addDays(input.date, 1))
      : null;
    const overlap = shiftOverlapMessage(input.startTime, input.endTime, shift, nextShift);
    if (overlap) throw BadRequest(overlap);
  }
  const dayOffNote = isDayOff ? " (ทำงานวันหยุด 2 เท่า)" : "";

  // The same hours may not be asked for twice: both would be approved and paid.
  // The day before, the same day and the day after are compared on one timeline, so an overnight OT
  // (22:00-02:00) clashes with a request the next day at 00:30-03:00.
  // Check and insert run under one lock per person: two quick taps used to pass the check together and both be saved.
  // Pay is NOT worked out here: it is calculated when the request is approved (decideOvertime),
  // from the rate then in force and the pay on record at that time.
  const record = await withAdvisoryLock(`overtime:${employeeId}`, async (tx) => {
    const nearby = await tx.overtimeRequest.findMany({
      where: {
        companyId,
        employeeId,
        date: { gte: addDays(input.date, -1), lte: addDays(input.date, 1) },
        deletedAt: null,
        status: { in: ["PENDING", "APPROVED"] },
      },
      select: { date: true, startTime: true, endTime: true },
    });
    const clash = findOtClash(
      input.startTime,
      input.endTime,
      nearby.map((o) => ({ ...o, dayOffset: Math.round((o.date.getTime() - input.date.getTime()) / DAY_MS) })),
    );
    if (clash) throw BadRequest(otClashMessage(clash));

    return tx.overtimeRequest.create({
      data: {
        companyId,
        employeeId,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        hours,
        multiplier,
        estimatedAmount: 0,
        reason: input.reason,
        status: "PENDING",
        createdById: session.sub,
        updatedById: session.sub,
      },
      select: requestSelect,
    });
  });

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: { firstName: true, lastName: true, nickname: true },
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "overtime.create",
    entity: "OvertimeRequest",
    entityId: record.id,
    after: { hours, multiplier },
    ...meta,
  });

  const otNotice = {
    title: "มีคำขอ OT รอคุณอนุมัติ",
    body: `${employee ? displayName(employee) : ""} ขอ OT ${hours} ชั่วโมง${dayOffNote}`,
    category: "overtime",
    link: `/overtime/${record.id}`,
  };
  // Manager, or HR when there is no manager or the manager handed approvals to HR.
  await notifyApprovalOwners(companyId, employeeId, "overtime:approve", otNotice, session.sub);

  await broadcastToLineGroups(
    companyId,
    "hr-alerts",
    `⏱️ มีคำขอ OT รออนุมัติ\n${employee ? displayName(employee) : ""} ขอ OT ${hours} ชั่วโมง${dayOffNote}\n${appBaseUrl() + `/overtime/${record.id}`}`,
    "overtime",
  );

  return record;
}

export async function listOvertime(
  companyId: string,
  session: AccessClaims,
  query: OtListQuery,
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
  // "team" is the approval queue: never your own request there (decideOvertime refuses it with 403).
  const excludeSelf = query.scope === "team" && session.employeeId ? { NOT: { employeeId: session.employeeId } } : {};

  return prisma.overtimeRequest.findMany({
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

export async function getOvertime(companyId: string, session: AccessClaims, id: string) {
  const record = await prisma.overtimeRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { ...requestSelect, employee: { select: { ...requestSelect.employee.select, managerId: true } } },
  });
  if (!record) throw NotFound("ไม่พบคำขอ OT");

  const own = record.employee.id === session.employeeId;
  const managesRequester = record.employee.managerId === session.employeeId;
  if (!own && !managesRequester && !isHrLevel(session)) {
    throw Forbidden("ไม่มีสิทธิ์ดูคำขอ OT นี้");
  }
  return record;
}

/**
 * The requester or their manager/HR correcting the stated reason — no status
 * restriction, since it's descriptive text only (never touches hours/amount/
 * status) and the audit log keeps the before/after value either way. Needed
 * for more than just the requester's own typos: a request raised from an imported attendance file carries a
 * system-written reason that nobody typed, so the approver needs a way to replace it with the actual explanation.
 */
export async function updateOvertimeReason(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: OtUpdateReasonInput,
  meta?: Meta,
) {
  const req = await prisma.overtimeRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, employeeId: true, reason: true, employee: { select: { managerId: true } } },
  });
  if (!req) throw NotFound("ไม่พบคำขอ OT");

  const own = req.employeeId === session.employeeId;
  const managesRequester = req.employee.managerId === session.employeeId;
  if (!own && !managesRequester && !isHrLevel(session)) {
    throw Forbidden("แก้ไขเหตุผลได้เฉพาะเจ้าของคำขอหรือหัวหน้าทีมที่ดูแล");
  }

  const record = await prisma.overtimeRequest.update({
    where: { id: req.id },
    data: { reason: input.reason, updatedById: session.sub },
    select: requestSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "overtime.update_reason",
    entity: "OvertimeRequest",
    entityId: req.id,
    before: { reason: req.reason },
    after: { reason: input.reason },
    ...meta,
  });

  return record;
}

/**
 * Manager/HR adding or correcting the decision note — the approve/reject UI
 * never actually captures one today (see decide-actions.tsx), so this is the
 * only way a decisionNote gets set at all. Locked to a request that's
 * already been decided (same isManager || isHrLevel authorization as
 * decideOvertime, minus the "not your own request" check, which doesn't
 * apply here — the requester never touches decisionNote either way).
 */
export async function updateOvertimeNote(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: OtUpdateNoteInput,
  meta?: Meta,
) {
  const req = await prisma.overtimeRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, status: true, decisionNote: true, employee: { select: { managerId: true } } },
  });
  if (!req) throw NotFound("ไม่พบคำขอ OT");
  if (req.status !== "APPROVED" && req.status !== "REJECTED") {
    throw BadRequest("แก้ไขหมายเหตุได้เฉพาะคำขอที่ตัดสินใจแล้ว");
  }
  const isManager = req.employee.managerId === session.employeeId;
  if (!isManager && !isHrLevel(session)) {
    throw Forbidden("แก้ไขหมายเหตุได้เฉพาะหัวหน้าทีมที่ดูแลหรือฝ่ายบุคคล");
  }

  const record = await prisma.overtimeRequest.update({
    where: { id: req.id },
    data: { decisionNote: input.note, updatedById: session.sub },
    select: requestSelect,
  });

  await writeAudit({
    companyId,
    before: { decisionNote: req.decisionNote },
    actorUserId: session.sub,
    action: "overtime.update_note",
    entity: "OvertimeRequest",
    entityId: req.id,
    after: { decisionNote: input.note },
    ...meta,
  });

  return record;
}

export async function decideOvertime(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: OtDecideInput,
  meta?: Meta,
) {
  const req = await prisma.overtimeRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: {
      id: true,
      employeeId: true,
      status: true,
      date: true,
      startTime: true,
      endTime: true,
      hours: true,
      multiplier: true,
      employee: {
        select: {
          managerId: true,
          compensationType: true,
          baseSalary: true,
          dailyRate: true,
          hourlyRate: true,
        },
      },
    },
  });
  if (!req) throw NotFound("ไม่พบคำขอ OT");
  if (req.status !== "PENDING") throw BadRequest("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  if (req.employeeId === session.employeeId) throw Forbidden("อนุมัติคำขอของตัวเองไม่ได้ ต้องให้หัวหน้าหรือ HR อนุมัติ");

  const isManager = req.employee.managerId === session.employeeId;
  if (!isManager && !isHrLevel(session)) {
    throw Forbidden("อนุมัติได้เฉพาะคำขอของทีมที่คุณดูแล");
  }

  const nextStatus = input.action === "approve" ? "APPROVED" : "REJECTED";

  // The approver may correct the kind of day (an off Saturday, say). Only an approval can change
  // the rate; a rejection leaves the request exactly as it was sent.
  const multiplier = nextStatus === "APPROVED" && input.dayType ? multiplierFor(input.dayType) : req.multiplier;
  const rateChanged = multiplier !== req.multiplier;
  // Approving OT on a normal day that overlaps the shift would pay normal hours twice.
  if (nextStatus === "APPROVED" && multiplier < DAY_OFF_MULTIPLIER) {
    const shift = await resolveShiftMinutes(req.employeeId, req.date);
    const nextShift = isOvernightRange(req.startTime, req.endTime)
      ? await assignedShiftMinutes(req.employeeId, addDays(req.date, 1))
      : null;
    const overlap = shiftOverlapMessage(req.startTime, req.endTime, shift, nextShift);
    if (overlap) throw BadRequest(`อนุมัติไม่ได้ ${overlap}`);
  }

  // Re-estimate pay at the moment of approval, not reuse the estimate frozen
  // when the request was first submitted — payroll sums this record's
  // estimatedAmount directly (features/payroll/service.ts), so if approval
  // lands days after submission and the employee's compensation changed in
  // between (a raise, a corrected rate), the old estimate would silently
  // carry stale pay into payroll instead of what they're actually owed as of
  // approval. A rejection never reaches payroll, so it's left untouched.
  const estimatedAmount =
    nextStatus === "APPROVED"
      ? estimateAmount(
          {
            compensationType: req.employee.compensationType,
            baseSalary: req.employee.baseSalary ? Number(req.employee.baseSalary) : null,
            dailyRate: req.employee.dailyRate ? Number(req.employee.dailyRate) : null,
            hourlyRate: req.employee.hourlyRate ? Number(req.employee.hourlyRate) : null,
          },
          req.hours,
          multiplier,
        )
      : undefined;

  // Compare-and-swap on status: the PENDING check above is a separate
  // round-trip from this write, so two concurrent decide calls (double-click,
  // retry, or a second approver) can both pass that check before either
  // commits. Guarding the update on the status already read means only the
  // first call actually flips the status — the second sees count 0 and
  // aborts instead of silently flipping an already-decided request again.
  const { count } = await prisma.overtimeRequest.updateMany({
    where: { id: req.id, status: "PENDING" },
    data: {
      status: nextStatus,
      approverEmployeeId: session.employeeId ?? null,
      approverUserId: session.sub,
      decidedAt: new Date(),
      decisionNote: input.note,
      updatedById: session.sub,
      ...(estimatedAmount !== undefined ? { estimatedAmount } : {}),
      ...(rateChanged ? { multiplier } : {}),
    },
  });
  if (count === 0) throw Conflict("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  const record = await prisma.overtimeRequest.findFirstOrThrow({ where: { id: req.id }, select: requestSelect });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: `overtime.${input.action}`,
    entity: "OvertimeRequest",
    entityId: req.id,
    ...(rateChanged ? { before: { multiplier: req.multiplier }, after: { multiplier } } : {}),
    ...meta,
  });

  // Deciding the request is itself the acknowledgment — clears the
  // approver's "รออนุมัติ" notification even if they approved straight from
  // a LINE push-notification link, which never touches the in-app bell/list.
  if (session.employeeId) {
    await markNotificationsByLinkRead(companyId, session.employeeId, `/overtime/${req.id}`);
  }

  await createNotification(
    companyId,
    req.employeeId,
    {
      title: nextStatus === "APPROVED" ? "คำขอ OT อนุมัติแล้ว" : "ไม่อนุมัติคำขอ OT",
      body: `OT ${req.hours} ชั่วโมง${rateChanged ? ` (ปรับอัตราเป็น ${multiplier} เท่า)` : ""}${input.note ? ` หมายเหตุ: ${input.note}` : ""}`,
      category: "overtime",
      link: `/overtime/${req.id}`,
    },
    session.sub,
  );

  return record;
}

export async function cancelOvertime(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  const req = await prisma.overtimeRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: {
      id: true,
      employeeId: true,
      status: true,
      hours: true,
      paidAt: true,
      employee: { select: { firstName: true, lastName: true, nickname: true, managerId: true } },
    },
  });
  if (!req) throw NotFound("ไม่พบคำขอ OT");
  if (req.employeeId !== employeeId) throw Forbidden("ยกเลิกได้เฉพาะคำขอของตนเอง");
  if (req.status !== "PENDING" && req.status !== "APPROVED") {
    throw BadRequest("คำขอนี้ยกเลิกไม่ได้");
  }
  // OT already paid on a payslip cannot be withdrawn here: the money has gone out, so HR must handle it.
  if (req.paidAt) throw BadRequest("OT นี้จ่ายในเงินเดือนไปแล้ว ยกเลิกเองไม่ได้ แจ้ง HR");

  const wasApproved = req.status === "APPROVED";
  const { count } = await prisma.overtimeRequest.updateMany({
    where: { id: req.id, status: req.status, paidAt: null },
    data: { status: "CANCELLED", updatedById: session.sub },
  });
  if (count === 0) throw Conflict("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  const record = await prisma.overtimeRequest.findFirstOrThrow({
    where: { id: req.id },
    select: requestSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "overtime.cancel",
    entity: "OvertimeRequest",
    entityId: req.id,
    ...meta,
  });

  // The manager either still needs to know not to act on a now-cancelled
  // PENDING request, or (if it was already APPROVED) that OT they were
  // expecting no longer happened — silent cancellation otherwise leaves
  // them to discover it only by re-checking the list themselves.
  await notifyApprovalOwners(
    companyId,
    req.employeeId,
    "overtime:approve",
    {
      title: "พนักงานยกเลิกคำขอ OT แล้ว",
      body: `${displayName(req.employee)} ยกเลิกคำขอ OT ${req.hours} ชั่วโมง${wasApproved ? " (ที่อนุมัติไปแล้ว)" : ""}`,
      category: "overtime",
      link: `/overtime/${req.id}`,
    },
    session.sub,
  );
  await broadcastToLineGroups(
    companyId,
    "hr-alerts",
    `↩️ ${displayName(req.employee)} ยกเลิกคำขอ OT ${req.hours} ชั่วโมง${wasApproved ? " (ที่อนุมัติไปแล้ว)" : ""}`,
    "overtime",
    "info",
  );

  return record;
}
