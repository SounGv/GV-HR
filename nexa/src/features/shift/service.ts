import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { bangkokParts } from "@/lib/datetime";
import { displayName, formatDate } from "@/lib/format";
import { BadRequest, Conflict, Forbidden, NotFound, NoEmployee } from "@/lib/api/errors";
import { createNotification, notifyPermissionHolders } from "@/features/notification/service";
import type { AccessClaims } from "@/lib/auth/jwt";
import type { ShiftAssignment } from "./types";
import { shiftTemplateProblem } from "./template-rules";
import { countPeopleOnDefaultShift } from "./default-service";
import type {
  TemplateCreateInput,
  TemplateUpdateInput,
  AssignmentUpsertInput,
  SwapRequestCreateInput,
  SwapRequestDecideInput,
} from "./schema";

type Meta = { ip?: string; userAgent?: string };


/** The one rule for "may decide any swap": used by the swap inbox, the decide check and the home count. */
export function hasSwapApproveAll(perms: string[]): boolean {
  return perms.includes("*") || perms.includes("shift:approve");
}

/** HR-level approvers (wildcard shift permission) may act on any swap request. */
function isHrLevel(session: AccessClaims): boolean {
  return hasSwapApproveAll(session.perms);
}

const templateSelect = {
  id: true,
  name: true,
  startTime: true,
  endTime: true,
  color: true,
  breakMinutes: true,
} satisfies Prisma.ShiftTemplateSelect;

export async function listTemplates(companyId: string) {
  return prisma.shiftTemplate.findMany({
    where: { companyId, deletedAt: null },
    select: templateSelect,
    orderBy: { startTime: "asc" },
  });
}

export async function getTemplate(companyId: string, id: string) {
  const tpl = await prisma.shiftTemplate.findFirst({
    where: { id, companyId, deletedAt: null },
    select: templateSelect,
  });
  if (!tpl) throw NotFound("ไม่พบกะการทำงาน");
  return tpl;
}

export async function createTemplate(
  companyId: string,
  session: AccessClaims,
  input: TemplateCreateInput,
  meta?: Meta,
) {
  const problem = shiftTemplateProblem(input.startTime, input.endTime, input.breakMinutes);
  if (problem) throw BadRequest(problem);
  const record = await prisma.shiftTemplate.create({
    data: {
      companyId,
      name: input.name,
      startTime: input.startTime,
      endTime: input.endTime,
      color: input.color,
      breakMinutes: input.breakMinutes,
      createdById: session.sub,
      updatedById: session.sub,
    },
    select: templateSelect,
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "shift.template.create",
    entity: "ShiftTemplate",
    entityId: record.id,
    ...meta,
  });
  return record;
}

export async function updateTemplate(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: TemplateUpdateInput,
  meta?: Meta,
) {
  const tpl = await prisma.shiftTemplate.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, startTime: true, endTime: true, breakMinutes: true },
  });
  if (!tpl) throw NotFound("ไม่พบกะการทำงาน");
  // Judged on what the shift will be after this edit, so changing only the break can still be refused.
  const problem = shiftTemplateProblem(
    input.startTime ?? tpl.startTime,
    input.endTime ?? tpl.endTime,
    input.breakMinutes ?? tpl.breakMinutes,
  );
  if (problem) throw BadRequest(problem);
  const record = await prisma.shiftTemplate.update({
    where: { id: tpl.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
      ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.breakMinutes !== undefined ? { breakMinutes: input.breakMinutes } : {}),
      updatedById: session.sub,
    },
    select: templateSelect,
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "shift.template.update",
    entity: "ShiftTemplate",
    entityId: tpl.id,
    ...meta,
  });
  return record;
}

export async function deleteTemplate(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const tpl = await prisma.shiftTemplate.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true },
  });
  if (!tpl) throw NotFound("ไม่พบกะการทำงาน");
  const onDefault = await countPeopleOnDefaultShift(companyId, tpl.id);
  if (onDefault > 0) {
    throw Conflict(`กะนี้ยังเป็นกะประจำของ ${onDefault} คน เปลี่ยนกะประจำของคนเหล่านั้นที่แท็บ กะประจำ ก่อน แล้วลบอีกครั้ง`);
  }
  // Remove today's and future assignments and soft-delete the template in one transaction. Past
  // assignments stay: they are the record of what shift each person worked (reports read them), and
  // a soft-deleted template still resolves for them.
  const today = bangkokParts().dateUTC;
  await prisma.$transaction([
    prisma.shiftAssignment.deleteMany({ where: { companyId, templateId: tpl.id, date: { gte: today } } }),
    prisma.shiftTemplate.update({
      where: { id: tpl.id },
      data: { deletedAt: new Date(), updatedById: session.sub },
    }),
  ]);
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "shift.template.delete",
    entity: "ShiftTemplate",
    entityId: tpl.id,
    ...meta,
  });
  return { ok: true as const };
}

export async function listAssignments(
  companyId: string,
  from: string,
  to: string,
): Promise<ShiftAssignment[]> {
  const rows = await prisma.shiftAssignment.findMany({
    where: {
      companyId,
      date: { gte: new Date(from), lte: new Date(to) },
    },
    select: {
      id: true,
      date: true,
      employeeId: true,
      note: true,
      template: {
        select: { id: true, name: true, startTime: true, endTime: true, color: true },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    date: r.date.toISOString().slice(0, 10),
    employeeId: r.employeeId,
    note: r.note,
    template: r.template,
  }));
}

/**
 * Active people the asker can hand a shift to. Only `shift:read` is needed, so it returns just id, display name
 * and code (never the employee record) and leaves the asker out. Limited to the asker's own department (a swap is
 * between people who can cover each other's shift), so an employee does not get the whole company's names and
 * nicknames; someone with no department sees the others with no department.
 */
export async function listSwapColleagues(
  companyId: string,
  selfEmployeeId: string | null,
): Promise<{ id: string; name: string; employeeCode: string }[]> {
  // A login that is not linked to an employee has no department to compare with, and without the limit below it would list the
  // whole company.
  if (!selfEmployeeId) return [];
  const self = selfEmployeeId
    ? await prisma.employee.findFirst({ where: { id: selfEmployeeId, companyId }, select: { departmentId: true } })
    : null;
  const rows = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      status: "ACTIVE",
      id: { not: selfEmployeeId },
      departmentId: self?.departmentId ?? null,
    },
    select: { id: true, firstName: true, lastName: true, nickname: true, employeeCode: true },
    orderBy: { firstName: "asc" },
    take: 2000,
  });
  return rows.map((r) => ({ id: r.id, name: displayName(r), employeeCode: r.employeeCode }));
}

/** Self-scoped schedule — a dedicated function so the existing company-wide
 * `listAssignments` (used by the roster grid) is untouched. */
export async function listMyAssignments(
  companyId: string,
  employeeId: string,
  from: string,
  to: string,
): Promise<ShiftAssignment[]> {
  const rows = await prisma.shiftAssignment.findMany({
    where: {
      companyId,
      employeeId,
      date: { gte: new Date(from), lte: new Date(to) },
    },
    select: {
      id: true,
      date: true,
      employeeId: true,
      note: true,
      template: {
        select: { id: true, name: true, startTime: true, endTime: true, color: true },
      },
    },
    orderBy: { date: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    date: r.date.toISOString().slice(0, 10),
    employeeId: r.employeeId,
    note: r.note,
    template: r.template,
  }));
}

export async function upsertAssignment(
  companyId: string,
  session: AccessClaims,
  input: AssignmentUpsertInput,
  meta?: Meta,
) {
  // Sequential, not Promise.all — connection_limit=1.
  const employee = await prisma.employee.findFirst({
    where: { id: input.employeeId, companyId, deletedAt: null },
    select: { id: true },
  });
  const template = await prisma.shiftTemplate.findFirst({
    where: { id: input.templateId, companyId, deletedAt: null },
    select: { id: true },
  });
  if (!employee) throw BadRequest("ไม่พบพนักงาน");
  if (!template) throw BadRequest("ไม่พบกะการทำงาน");

  const record = await prisma.shiftAssignment.upsert({
    where: { employeeId_date: { employeeId: input.employeeId, date: input.date } },
    create: {
      companyId,
      employeeId: input.employeeId,
      templateId: input.templateId,
      date: input.date,
      note: input.note,
      createdById: session.sub,
      updatedById: session.sub,
    },
    update: {
      templateId: input.templateId,
      note: input.note,
      updatedById: session.sub,
    },
    select: { id: true },
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "shift.assign",
    entity: "ShiftAssignment",
    entityId: record.id,
    ...meta,
  });
  return record;
}

export async function deleteAssignment(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const asg = await prisma.shiftAssignment.findFirst({
    where: { id, companyId },
    select: { id: true },
  });
  if (!asg) throw NotFound("ไม่พบกะที่มอบหมาย");
  await prisma.shiftAssignment.delete({ where: { id: asg.id } });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "shift.unassign",
    entity: "ShiftAssignment",
    entityId: asg.id,
    ...meta,
  });
  return { ok: true as const };
}

const swapRequestSelect = {
  id: true,
  status: true,
  reason: true,
  decidedAt: true,
  decisionNote: true,
  createdAt: true,
  assignment: {
    select: {
      id: true,
      date: true,
      template: { select: { id: true, name: true, startTime: true, endTime: true, color: true } },
    },
  },
  requesterEmployee: {
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true },
  },
  targetEmployee: {
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true },
  },
} satisfies Prisma.ShiftSwapRequestSelect;

/** Where swap notices point: the "คำขอสลับกะ" tab of the shift page (shift-view.tsx reads `tab`). */
const SWAP_LINK = "/shifts?tab=swap";

type SwapNotice = { title: string; body: string };

/** "5 ธ.ค. 2569 กะเช้า 08:00-17:00 น." for a swap request's shift. */
function swapShiftText(r: { assignment: { date: Date; template: { name: string; startTime: string; endTime: string } } }): string {
  const t = r.assignment.template;
  return `${formatDate(r.assignment.date)} ${t.name} ${t.startTime}-${t.endTime} น.`;
}

/**
 * In-app only (line: false): swap notices are not on the LINE list and the free LINE plan has no room for them.
 * Category "shift" keeps them out of LINE even where `line` is not passed through.
 */
async function notifySwap(companyId: string, employeeId: string, notice: SwapNotice, createdById: string) {
  await createNotification(companyId, employeeId, { ...notice, category: "shift", link: SWAP_LINK, line: false }, createdById);
}

/**
 * Tells whoever can decide a swap request that one is waiting. decideSwapRequest lets in the requester's
 * manager and every holder of `shift:approve` (isHrLevel), so the notice goes to the manager when there is an
 * active one with a working login who has not handed approvals to HR, and otherwise to the `shift:approve`
 * holders, the same one-owner routing leave and OT use. Sequential calls only (one pooled connection).
 */
async function notifySwapApprovers(companyId: string, requesterId: string, notice: SwapNotice, createdById: string) {
  const requester = await prisma.employee.findFirst({
    where: { id: requesterId, companyId, deletedAt: null },
    select: { managerId: true },
  });
  const manager = requester?.managerId
    ? await prisma.employee.findFirst({
        where: { id: requester.managerId, companyId, deletedAt: null, status: { in: ["ACTIVE", "ON_LEAVE"] } },
        select: { id: true, approvalDelegatedToHr: true, user: { select: { status: true, deletedAt: true } } },
      })
    : null;
  const managerCanAct =
    !!manager && manager.id !== requesterId && !manager.approvalDelegatedToHr && !!manager.user && !manager.user.deletedAt && manager.user.status !== "DISABLED";
  if (manager && managerCanAct) {
    await notifySwap(companyId, manager.id, notice, createdById);
    return;
  }
  await notifyPermissionHolders(
    companyId,
    "shift:approve",
    requesterId,
    { ...notice, category: "shift", link: SWAP_LINK, line: false },
    createdById,
  );
}

/**
 * One-directional coverage request: give my assigned shift to a coworker.
 * Not a bilateral swap — the target doesn't have to give anything back.
 */
export async function createSwapRequest(
  companyId: string,
  session: AccessClaims,
  input: SwapRequestCreateInput,
  meta?: Meta,
) {
  if (!session.employeeId) throw NoEmployee();
  if (input.targetEmployeeId === session.employeeId) {
    throw BadRequest("สลับกะกับตัวเองไม่ได้ เลือกเพื่อนร่วมงานคนอื่น");
  }

  const assignment = await prisma.shiftAssignment.findFirst({
    where: { id: input.assignmentId, companyId },
    select: { id: true, employeeId: true },
  });
  if (!assignment) throw NotFound("ไม่พบกะที่มอบหมาย");
  if (assignment.employeeId !== session.employeeId) {
    throw Forbidden("ขอสลับได้เฉพาะกะของตนเอง");
  }

  // Only people from your own department can take the shift, the same list the picker shows (listSwapColleagues).
  const me = await prisma.employee.findFirst({ where: { id: session.employeeId, companyId }, select: { departmentId: true } });
  const target = await prisma.employee.findFirst({
    where: { id: input.targetEmployeeId, companyId, deletedAt: null, status: "ACTIVE", departmentId: me?.departmentId ?? null },
    select: { id: true },
  });
  if (!target) throw BadRequest("ไม่พบพนักงานที่เลือก คนนี้ไม่ได้ทำงานอยู่แล้ว หรืออยู่คนละแผนก เลือกเพื่อนร่วมแผนกคนอื่น");

  // One open request per shift: two pending requests would let the second approval take the shift back from the first person.
  const open = await prisma.shiftSwapRequest.findFirst({
    where: { companyId, assignmentId: assignment.id, status: "PENDING" },
    select: { id: true },
  });
  if (open) throw Conflict("กะนี้มีคำขอสลับที่รออนุมัติอยู่แล้ว ยกเลิกคำขอเดิมก่อนจึงขอใหม่ได้");

  const record = await prisma.shiftSwapRequest.create({
    data: {
      companyId,
      assignmentId: assignment.id,
      requesterEmployeeId: session.employeeId,
      targetEmployeeId: input.targetEmployeeId,
      reason: input.reason,
      status: "PENDING",
    },
    select: swapRequestSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "shift.swap.create",
    entity: "ShiftSwapRequest",
    entityId: record.id,
    ...meta,
  });

  // Nobody heard about a new swap request before: the approver had to open the inbox to find it.
  const who = displayName(record.requesterEmployee);
  const colleague = displayName(record.targetEmployee);
  const shiftText = swapShiftText(record);
  await notifySwapApprovers(
    companyId,
    session.employeeId,
    { title: "มีคำขอสลับกะรอคุณอนุมัติ", body: `${who} ขอให้ ${colleague} ทำกะแทน วันที่ ${shiftText}` },
    session.sub,
  );
  await notifySwap(
    companyId,
    record.targetEmployee.id,
    { title: "มีคนขอให้คุณทำกะแทน", body: `${who} ขอให้คุณทำกะวันที่ ${shiftText} แทน รอหัวหน้าอนุมัติ` },
    session.sub,
  );

  return record;
}

export async function listSwapRequests(
  companyId: string,
  session: AccessClaims,
  scope: "mine" | "inbox",
) {
  if (scope === "mine") {
    if (!session.employeeId) return [];
    return prisma.shiftSwapRequest.findMany({
      where: { companyId, requesterEmployeeId: session.employeeId },
      select: swapRequestSelect,
      orderBy: { createdAt: "desc" },
    });
  }

  // inbox: requests awaiting a decision from me — either I manage the
  // requester, or I hold company-wide shift:approve.
  const rows = await prisma.shiftSwapRequest.findMany({
    where: { companyId, status: "PENDING" },
    select: { ...swapRequestSelect, requesterEmployee: { select: { ...swapRequestSelect.requesterEmployee.select, managerId: true } } },
    orderBy: { createdAt: "desc" },
  });
  // Nobody decides their own request (decideSwapRequest refuses it), so it is not waiting on them.
  const notMine = rows.filter((r) => r.requesterEmployee.id !== session.employeeId);
  if (isHrLevel(session)) return notMine;
  return notMine.filter((r) => r.requesterEmployee.managerId === session.employeeId);
}

export async function decideSwapRequest(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: SwapRequestDecideInput,
  meta?: Meta,
) {
  const req = await prisma.shiftSwapRequest.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      status: true,
      assignmentId: true,
      targetEmployeeId: true,
      requesterEmployeeId: true,
      assignment: { select: { date: true } },
      requesterEmployee: { select: { managerId: true } },
    },
  });
  if (!req) throw NotFound("ไม่พบคำขอสลับกะ");
  if (req.status !== "PENDING") throw BadRequest("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  if (req.requesterEmployeeId === session.employeeId) {
    throw Forbidden("อนุมัติคำขอของตัวเองไม่ได้ ต้องให้หัวหน้าหรือ HR อนุมัติ");
  }
  const isManager = req.requesterEmployee.managerId === session.employeeId;
  if (!isManager && !isHrLevel(session)) {
    throw Forbidden("อนุมัติได้เฉพาะคำขอของทีมที่คุณดูแล");
  }

  const nextStatus = input.action === "approve" ? "APPROVED" : "REJECTED";

  const updated = await prisma.$transaction(async (tx) => {
    // Compare-and-swap on status FIRST, before any side effect — two
    // concurrent decisions (double-click, retry) both read status "PENDING"
    // before either write lands. Guarding this write on the status they read
    // means only the first actually applies; the second sees count 0 and
    // fails loudly before ever touching the shift assignment, instead of
    // both racing to reassign the same slot.
    const { count } = await tx.shiftSwapRequest.updateMany({
      where: { id: req.id, status: "PENDING" },
      data: {
        status: nextStatus,
        approverEmployeeId: session.employeeId ?? null,
        approverUserId: session.sub,
        decidedAt: new Date(),
        decisionNote: input.note,
      },
    });
    if (count === 0) throw Conflict("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");

    if (input.action === "approve") {
      // The target may already have their own assignment that day — the
      // unique (employeeId, date) constraint would reject the reassignment.
      const clash = await tx.shiftAssignment.findUnique({
        where: { employeeId_date: { employeeId: req.targetEmployeeId, date: req.assignment.date } },
        select: { id: true },
      });
      if (clash) throw BadRequest("พนักงานที่เลือกมีกะอยู่แล้วในวันนั้น");

      // Only move the shift while it still belongs to the requester; if it was already given away, nothing moves and the approval rolls back.
      const moved = await tx.shiftAssignment.updateMany({
        where: { id: req.assignmentId, companyId, employeeId: req.requesterEmployeeId },
        data: { employeeId: req.targetEmployeeId, updatedById: session.sub },
      });
      if (moved.count === 0) throw BadRequest("กะนี้ไม่ได้เป็นของผู้ขอแล้ว อนุมัติไม่ได้ กด ไม่อนุมัติ แทน");
    }

    return tx.shiftSwapRequest.findFirstOrThrow({
      where: { id: req.id },
      select: swapRequestSelect,
    });
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: `shift.swap.${input.action}`,
    entity: "ShiftSwapRequest",
    entityId: req.id,
    after: { status: nextStatus },
    ...meta,
  });

  // The requester and the colleague used to learn the answer only by opening the shift page.
  const approved = nextStatus === "APPROVED";
  const who = displayName(updated.requesterEmployee);
  const colleague = displayName(updated.targetEmployee);
  const shiftText = swapShiftText(updated);
  const note = input.note ? ` หมายเหตุ: ${input.note}` : "";
  await notifySwap(
    companyId,
    updated.requesterEmployee.id,
    approved
      ? { title: "คำขอสลับกะอนุมัติแล้ว", body: `กะวันที่ ${shiftText} ย้ายไปให้ ${colleague} แล้ว${note}` }
      : { title: "ไม่อนุมัติคำขอสลับกะ", body: `กะวันที่ ${shiftText} ยังเป็นของคุณ ไปทำงานตามกะเดิม${note}` },
    session.sub,
  );
  await notifySwap(
    companyId,
    updated.targetEmployee.id,
    approved
      ? { title: "อนุมัติให้คุณทำกะแทนแล้ว", body: `คุณทำกะวันที่ ${shiftText} แทน ${who}${note}` }
      : { title: "ไม่อนุมัติคำขอสลับกะ", body: `${who} ขอให้คุณทำกะวันที่ ${shiftText} แทน คำขอนี้ไม่อนุมัติ คุณไม่ต้องทำกะนี้${note}` },
    session.sub,
  );

  return updated;
}

export async function cancelSwapRequest(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const req = await prisma.shiftSwapRequest.findFirst({
    where: { id, companyId },
    select: { id: true, requesterEmployeeId: true, status: true },
  });
  if (!req) throw NotFound("ไม่พบคำขอสลับกะ");
  if (req.requesterEmployeeId !== session.employeeId) throw Forbidden("ยกเลิกได้เฉพาะคำขอของตนเอง");
  if (req.status !== "PENDING") throw BadRequest("คำขอนี้ยกเลิกไม่ได้");

  const updated = await prisma.shiftSwapRequest.update({
    where: { id: req.id },
    data: { status: "CANCELLED" },
    select: swapRequestSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "shift.swap.cancel",
    entity: "ShiftSwapRequest",
    entityId: req.id,
    ...meta,
  });

  // Whoever heard about the request (the approver and the colleague, as in createSwapRequest) hears it is off.
  const who = displayName(updated.requesterEmployee);
  const colleague = displayName(updated.targetEmployee);
  const shiftText = swapShiftText(updated);
  await notifySwapApprovers(
    companyId,
    updated.requesterEmployee.id,
    { title: "ยกเลิกคำขอสลับกะแล้ว", body: `${who} ยกเลิกคำขอให้ ${colleague} ทำกะวันที่ ${shiftText} แทนแล้ว ไม่ต้องอนุมัติ` },
    session.sub,
  );
  await notifySwap(
    companyId,
    updated.targetEmployee.id,
    { title: "ยกเลิกคำขอสลับกะแล้ว", body: `${who} ยกเลิกคำขอให้คุณทำกะวันที่ ${shiftText} แทนแล้ว คุณไม่ต้องทำกะนี้` },
    session.sub,
  );

  return updated;
}
