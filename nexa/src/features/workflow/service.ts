import { Prisma } from "@prisma/client";
import { hasEmployee, requireEmployeeId } from "@/lib/auth/employee";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { withAdvisoryLock } from "@/lib/db-lock";
import { BadRequest, Conflict, Forbidden, NotFound } from "@/lib/api/errors";
import { loginIdentifier, displayName } from "@/lib/format";
import { createNotification } from "@/features/notification/service";
import type { AccessClaims } from "@/lib/auth/jwt";
import type { ApprovalWorkflow, ApprovalRequest, RequestStep, WorkflowStepDef } from "./types";
import type {
  WorkflowCreateInput,
  WorkflowUpdateInput,
  RequestCreateInput,
  RequestDecideInput,
  RequestListQuery,
} from "./schema";

type Meta = { ip?: string; userAgent?: string };


function asStepDefs(json: Prisma.JsonValue): WorkflowStepDef[] {
  return (json as unknown as WorkflowStepDef[]) ?? [];
}
function asReqSteps(json: Prisma.JsonValue): RequestStep[] {
  return (json as unknown as RequestStep[]) ?? [];
}

async function actorName(companyId: string, session: AccessClaims): Promise<string> {
  if (session.employeeId) {
    const emp = await prisma.employee.findFirst({
      where: { id: session.employeeId, companyId },
      select: { firstName: true, lastName: true, nickname: true },
    });
    if (emp) return displayName(emp);
  }
  return loginIdentifier(session);
}

// ─────────── Workflow definitions ───────────

/**
 * Tells everyone holding `roleName` that a request is waiting on their step.
 * The workflow engine used to send nothing at all — approvers only found a
 * request by opening the inbox tab. Sequential on purpose (one pooled connection).
 */
async function notifyRoleHolders(
  companyId: string,
  roleName: string,
  excludeEmployeeId: string | null,
  input: { title: string; body: string; link: string },
  createdById: string,
) {
  const holders = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(excludeEmployeeId ? { id: { not: excludeEmployeeId } } : {}),
      user: { roles: { some: { role: { name: roleName } } } },
    },
    select: { id: true },
  });
  for (const h of holders) {
    await createNotification(companyId, h.id, { ...input, category: "workflow" }, createdById);
  }
}

/** Roles available as an approver step — company roles plus the shared system roles (same set the admin matrix lists). */
export async function listApproverRoles(companyId: string): Promise<{ id: string; name: string }[]> {
  return prisma.role.findMany({
    where: { OR: [{ companyId }, { companyId: null }], deletedAt: null },
    select: { id: true, name: true },
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
  });
}

export async function listWorkflows(companyId: string, activeOnly = false): Promise<ApprovalWorkflow[]> {
  const rows = await prisma.approvalWorkflow.findMany({
    where: { companyId, deletedAt: null, ...(activeOnly ? { active: true } : {}) },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((w) => ({
    id: w.id,
    name: w.name,
    description: w.description,
    steps: asStepDefs(w.steps),
    active: w.active,
  }));
}

export async function getWorkflow(companyId: string, id: string): Promise<ApprovalWorkflow> {
  const w = await prisma.approvalWorkflow.findFirst({
    where: { id, companyId, deletedAt: null },
  });
  if (!w) throw NotFound("ไม่พบเวิร์กโฟลว์");
  return { id: w.id, name: w.name, description: w.description, steps: asStepDefs(w.steps), active: w.active };
}

export async function createWorkflow(
  companyId: string,
  session: AccessClaims,
  input: WorkflowCreateInput,
  meta?: Meta,
) {
  const steps = input.steps
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((s, i) => ({ order: i, name: s.name, approverRole: s.approverRole }));
  const record = await prisma.approvalWorkflow.create({
    data: {
      companyId,
      name: input.name,
      description: input.description,
      steps: steps as unknown as Prisma.InputJsonValue,
      active: input.active,
      createdById: session.sub,
      updatedById: session.sub,
    },
    select: { id: true },
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "workflow.create",
    entity: "ApprovalWorkflow",
    entityId: record.id,
    after: { name: input.name },
    ...meta,
  });
  return record;
}

export async function updateWorkflow(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: WorkflowUpdateInput,
  meta?: Meta,
) {
  const wf = await prisma.approvalWorkflow.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true },
  });
  if (!wf) throw NotFound("ไม่พบเวิร์กโฟลว์");
  const steps = input.steps
    ? input.steps
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((s, i) => ({ order: i, name: s.name, approverRole: s.approverRole }))
    : undefined;
  const record = await prisma.approvalWorkflow.update({
    where: { id: wf.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(steps !== undefined ? { steps: steps as unknown as Prisma.InputJsonValue } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
      updatedById: session.sub,
    },
    select: { id: true },
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "workflow.update",
    entity: "ApprovalWorkflow",
    entityId: wf.id,
    ...meta,
  });
  return record;
}

export async function deleteWorkflow(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const wf = await prisma.approvalWorkflow.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true },
  });
  if (!wf) throw NotFound("ไม่พบเวิร์กโฟลว์");
  await prisma.approvalWorkflow.update({
    where: { id: wf.id },
    data: { deletedAt: new Date(), active: false, updatedById: session.sub },
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "workflow.delete",
    entity: "ApprovalWorkflow",
    entityId: wf.id,
    ...meta,
  });
  return { ok: true as const };
}

// ─────────── Requests ───────────

function serializeRequest(r: {
  id: string;
  workflowName: string;
  requesterName: string;
  title: string;
  detail: string | null;
  amount: Prisma.Decimal | null;
  steps: Prisma.JsonValue;
  currentStep: number;
  status: string;
  createdAt: Date;
}): ApprovalRequest {
  return {
    id: r.id,
    workflowName: r.workflowName,
    requesterName: r.requesterName,
    title: r.title,
    detail: r.detail,
    amount: r.amount != null ? Number(r.amount) : null,
    steps: asReqSteps(r.steps),
    currentStep: r.currentStep,
    status: r.status as ApprovalRequest["status"],
    createdAt: r.createdAt.toISOString(),
  };
}

const requestSelect = {
  id: true,
  workflowName: true,
  requesterName: true,
  requesterEmployeeId: true,
  title: true,
  detail: true,
  amount: true,
  steps: true,
  currentStep: true,
  status: true,
  createdAt: true,
} satisfies Prisma.ApprovalRequestSelect;

/** HR holds workflow:create (the Manager and Employee presets only read), the same split the page uses for its manage buttons. */
function canManageWorkflows(session: AccessClaims): boolean {
  return session.perms.includes("*") || session.perms.includes("workflow:create");
}

export async function listRequests(
  companyId: string,
  session: AccessClaims,
  query: RequestListQuery,
): Promise<ApprovalRequest[]> {
  if (query.scope === "me") {
    // No employee record (admin, system account): nothing is "mine", so an empty list, not an error.
    if (!hasEmployee(session)) return [];
    const employeeId = requireEmployeeId(session);
    const rows = await prisma.approvalRequest.findMany({
      where: { companyId, requesterEmployeeId: employeeId },
      select: requestSelect,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return rows.map(serializeRequest);
  }

  if (query.scope === "inbox") {
    // The role filter below runs in code (steps is JSON), so the read must not be cut at the
    // newest few hundred or older requests would never reach their approvers.
    const rows = await prisma.approvalRequest.findMany({
      where: { companyId, status: "PENDING" },
      select: requestSelect,
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
    const roles = new Set(session.roles);
    return rows
      .filter((r) => {
        if (r.requesterEmployeeId === session.employeeId) return false;
        const steps = asReqSteps(r.steps);
        const step = steps[r.currentStep];
        return step ? roles.has(step.approverRole) : false;
      })
      .map(serializeRequest);
  }

  // all: every request in the company, for the people who manage workflows (HR). An employee or a manager sees their own and their inbox only.
  if (!canManageWorkflows(session)) throw Forbidden("ดูคำขอของทุกคนได้เฉพาะผู้ดูแลเวิร์กโฟลว์");
  const rows = await prisma.approvalRequest.findMany({
    where: { companyId },
    select: requestSelect,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return rows.map(serializeRequest);
}

export async function createRequest(
  companyId: string,
  session: AccessClaims,
  input: RequestCreateInput,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  const wf = await prisma.approvalWorkflow.findFirst({
    where: { id: input.workflowId, companyId, deletedAt: null, active: true },
    select: { id: true, name: true, steps: true },
  });
  if (!wf) throw BadRequest("ไม่พบเวิร์กโฟลว์ หรือปิดใช้งานอยู่");

  const defs = asStepDefs(wf.steps);
  if (defs.length === 0) throw BadRequest("เวิร์กโฟลว์นี้ยังไม่มีขั้นอนุมัติ");
  const steps: RequestStep[] = defs.map((d) => ({
    order: d.order,
    name: d.name,
    approverRole: d.approverRole,
    status: "PENDING",
  }));

  const requesterName = await actorName(companyId, session);
  // An identical request that is still waiting is a double tap, not a new request: it would be approved and paid twice.
  // Check and insert run under one lock per person so two quick taps cannot both pass the check.
  const record = await withAdvisoryLock(`workflow-request:${employeeId}`, async (tx) => {
    const same = await tx.approvalRequest.findFirst({
      where: {
        companyId,
        requesterEmployeeId: employeeId,
        workflowId: wf.id,
        title: input.title,
        detail: input.detail ?? null,
        amount: input.amount != null ? new Prisma.Decimal(input.amount) : null,
        status: "PENDING",
      },
      select: { id: true },
    });
    if (same) throw BadRequest("คุณส่งคำขอนี้ไปแล้วและยังรออนุมัติอยู่ ตรวจรายการคำขอของคุณก่อนส่งซ้ำ");
    return tx.approvalRequest.create({
      data: {
        companyId,
        workflowId: wf.id,
        workflowName: wf.name,
        requesterEmployeeId: employeeId,
        requesterName,
        title: input.title,
        detail: input.detail,
        amount: input.amount != null ? new Prisma.Decimal(input.amount) : null,
        steps: steps as unknown as Prisma.InputJsonValue,
        currentStep: 0,
        status: "PENDING",
        createdById: session.sub,
        updatedById: session.sub,
      },
      select: { id: true },
    });
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "workflow.request",
    entity: "ApprovalRequest",
    entityId: record.id,
    after: { title: input.title, workflow: wf.name },
    ...meta,
  });
  await notifyRoleHolders(
    companyId,
    steps[0].approverRole,
    employeeId,
    {
      title: "มีคำขออนุมัติรอคุณ",
      body: `${input.title} · ${wf.name} · ขั้น ${steps[0].name}`,
      link: `/workflows/requests/${record.id}`,
    },
    session.sub,
  );
  return record;
}

export async function decideRequest(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: RequestDecideInput,
  meta?: Meta,
) {
  const req = await prisma.approvalRequest.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      requesterEmployeeId: true,
      steps: true,
      currentStep: true,
      status: true,
    },
  });
  if (!req) throw NotFound("ไม่พบคำขอ");
  if (req.status !== "PENDING") throw BadRequest("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  if (req.requesterEmployeeId === session.employeeId) {
    throw Forbidden("อนุมัติคำขอของตัวเองไม่ได้ ต้องให้หัวหน้าหรือ HR อนุมัติ");
  }

  const steps = asReqSteps(req.steps);
  const step = steps[req.currentStep];
  if (!step) throw BadRequest("ขั้นอนุมัติไม่ถูกต้อง");

  const isApprover = session.roles.includes(step.approverRole) || session.perms.includes("*");
  if (!isApprover) throw Forbidden(`อนุมัติได้เฉพาะผู้มีบทบาท “${step.approverRole}”`);

  const by = await actorName(companyId, session);
  const decidedAt = new Date().toISOString();

  let nextStatus = req.status;
  let nextStep = req.currentStep;

  if (input.action === "approve") {
    steps[req.currentStep] = { ...step, status: "APPROVED", decidedByName: by, decidedAt, note: input.note };
    if (req.currentStep >= steps.length - 1) {
      nextStatus = "APPROVED";
    } else {
      nextStep = req.currentStep + 1;
    }
  } else {
    steps[req.currentStep] = { ...step, status: "REJECTED", decidedByName: by, decidedAt, note: input.note };
    nextStatus = "REJECTED";
  }

  // Compare-and-swap on status: two concurrent decisions (double-click,
  // retry, or two approvers for the same step) both read status "PENDING"
  // before either write lands. Guarding the write on the status they read
  // means only the first one actually applies — the second sees count 0 and
  // fails loudly instead of silently overwriting the first decision's steps.
  // currentStep is part of the guard too: a decision read at step 0 must not write
  // after the request has moved on to step 1, or it would rewind the step.
  const { count } = await prisma.approvalRequest.updateMany({
    where: { id: req.id, status: "PENDING", currentStep: req.currentStep },
    data: {
      steps: steps as unknown as Prisma.InputJsonValue,
      currentStep: nextStep,
      status: nextStatus,
      updatedById: session.sub,
    },
  });
  if (count === 0) throw Conflict("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");

  const record = await prisma.approvalRequest.findFirstOrThrow({
    where: { id: req.id },
    select: requestSelect,
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: `workflow.${input.action}`,
    entity: "ApprovalRequest",
    entityId: req.id,
    ...meta,
  });

  const link = `/workflows/requests/${req.id}`;
  const moreSteps = input.action === "approve" && nextStatus === "PENDING";
  if (moreSteps) {
    // Hand-off: the next step's approvers are now on the hook, the requester just sees progress.
    const next = steps[nextStep];
    await notifyRoleHolders(
      companyId,
      next.approverRole,
      req.requesterEmployeeId,
      { title: "มีคำขออนุมัติรอคุณ", body: `${record.title} · ขั้น ${next.name}`, link },
      session.sub,
    );
  }
  await createNotification(
    companyId,
    req.requesterEmployeeId,
    {
      title:
        input.action === "reject"
          ? "ไม่อนุมัติคำขอของคุณ"
          : moreSteps
            ? "คำขอของคุณผ่านอีกหนึ่งขั้น"
            : "คำขอของคุณอนุมัติแล้ว",
      body: `${record.title}${input.note ? ` หมายเหตุ: ${input.note}` : ""}`,
      category: "workflow",
      link,
    },
    session.sub,
  );
  return serializeRequest(record);
}

export async function cancelRequest(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  const req = await prisma.approvalRequest.findFirst({
    where: { id, companyId },
    select: { id: true, requesterEmployeeId: true, status: true },
  });
  if (!req) throw NotFound("ไม่พบคำขอ");
  if (req.requesterEmployeeId !== employeeId) throw Forbidden("ยกเลิกได้เฉพาะคำขอของตนเอง");
  if (req.status !== "PENDING") throw BadRequest("ยกเลิกได้เฉพาะคำขอที่รออนุมัติ");

  const { count } = await prisma.approvalRequest.updateMany({
    where: { id: req.id, status: "PENDING" },
    data: { status: "CANCELLED", updatedById: session.sub },
  });
  if (count === 0) throw Conflict("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "workflow.cancel",
    entity: "ApprovalRequest",
    entityId: req.id,
    ...meta,
  });
  return { ok: true as const };
}
