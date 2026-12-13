import { Prisma } from "@prisma/client";
import { hasEmployee, requireEmployeeId } from "@/lib/auth/employee";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { withAdvisoryLock, type LockedDb } from "@/lib/db-lock";
import { BadRequest, Conflict, Forbidden, NotFound } from "@/lib/api/errors";
import { hasCompletedOneYear, hasPassedProbation } from "@/lib/tenure";
import { bangkokParts } from "@/lib/datetime";
import { displayName } from "@/lib/format";
import { createNotification, notifyPermissionHolders } from "@/features/notification/service";
import type { AccessClaims } from "@/lib/auth/jwt";
import type { ExpenseClaim } from "./types";
import type { ExpenseCreateInput, ExpenseDecideInput, ExpenseListQuery } from "./schema";

type Meta = { ip?: string; userAgent?: string };

const claimListSelect = {
  id: true,
  title: true,
  category: true,
  amount: true,
  expenseDate: true,
  description: true,
  hospitalName: true,
  sickLeaveRequestId: true,
  status: true,
  decidedAt: true,
  decisionNote: true,
  paidAt: true,
  createdAt: true,
  employee: {
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true },
  },
} satisfies Prisma.ExpenseClaimSelect;

// The receipt is an inline base64 file of up to 3 MB: lists leave it out, single-record reads add it.
const claimSelect = { ...claimListSelect, receiptUrl: true } satisfies Prisma.ExpenseClaimSelect;

type RawClaim = Omit<Prisma.ExpenseClaimGetPayload<{ select: typeof claimSelect }>, "receiptUrl"> & {
  receiptUrl?: string | null;
};

function serialize(c: RawClaim): ExpenseClaim {
  return {
    id: c.id,
    title: c.title,
    category: c.category as ExpenseClaim["category"],
    amount: Number(c.amount),
    expenseDate: c.expenseDate.toISOString(),
    description: c.description,
    ...(c.receiptUrl !== undefined ? { receiptUrl: c.receiptUrl } : {}),
    hospitalName: c.hospitalName,
    sickLeaveRequestId: c.sickLeaveRequestId,
    status: c.status,
    decidedAt: c.decidedAt ? c.decidedAt.toISOString() : null,
    decisionNote: c.decisionNote,
    paidAt: c.paidAt ? c.paidAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
    employee: c.employee,
  };
}


function isFinanceLevel(session: AccessClaims): boolean {
  return session.perms.includes("*") || session.perms.includes("expense:approve");
}

export async function getMedicalExpenseCap(companyId: string): Promise<number> {
  const company = await prisma.company.findFirst({
    where: { id: companyId, deletedAt: null },
    select: { medicalExpenseCapAmount: true },
  });
  return Number(company?.medicalExpenseCapAmount ?? 4000);
}

/** Sum of this employee's medical claims for `year`, split by status bucket
 * — the basis for both the eligibility check below and the balance summary
 * shown on the claim form / mobile card. */
export async function getMedicalBenefitSummary(companyId: string, employeeId: string, year: number) {
  // Sequential, not Promise.all — connection_limit=1 (see medical-summary
  // route.ts) means concurrent queries here can silently drop one.
  const cap = await getMedicalExpenseCap(companyId);
  const rows = await prisma.expenseClaim.findMany({
    where: {
      companyId,
      employeeId,
      category: "medical",
      status: { in: ["PENDING", "APPROVED", "PAID"] },
      expenseDate: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
      deletedAt: null,
    },
    select: { amount: true, status: true },
  });
  const approved = rows.filter((r) => r.status === "APPROVED" || r.status === "PAID").reduce((s, r) => s + Number(r.amount), 0);
  const pending = rows.filter((r) => r.status === "PENDING").reduce((s, r) => s + Number(r.amount), 0);
  const remaining = Math.max(0, cap - approved - pending);
  return { year, cap, approved, pending, remaining };
}

/** Employee-facing eligibility check, exposed separately so the claim form
 * can show it before the employee fills anything in. */
export async function getMedicalEligibility(companyId: string, employeeId: string) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: { hireDate: true, probationEndDate: true },
  });
  const now = new Date();
  const passedProbation = hasPassedProbation(employee?.probationEndDate ?? null, now);
  const completedOneYear = !!employee?.hireDate && hasCompletedOneYear(employee.hireDate, now);
  return { eligible: passedProbation && completedOneYear, passedProbation, completedOneYear };
}

/** Medical reimbursement is a benefit gated to employees who have both
 * passed probation and completed a full year of tenure, capped at
 * Company.medicalExpenseCapAmount baht per employee per calendar year
 * (counting DRAFT/PENDING/APPROVED/PAID claims so concurrent submissions
 * can't jointly exceed the cap before any of them are decided). */
async function medicalPrecheck(companyId: string, employeeId: string, expenseDate: Date): Promise<number> {
  const { eligible } = await getMedicalEligibility(companyId, employeeId);
  if (!eligible) {
    throw BadRequest("สิทธิ์เบิกค่ารักษาพยาบาลจะเปิดให้เมื่อผ่านทดลองงานและทำงานครบ 1 ปีแล้ว");
  }

  // The yearly cap is counted by the year of the claim date, so the date must be a real,
  // current one. Otherwise a claim dated next or last year starts a fresh cap.
  const today = bangkokParts();
  if (expenseDate.getUTCFullYear() !== today.year) {
    throw BadRequest(`วันที่เบิกค่ารักษาพยาบาลต้องอยู่ในปี ${today.year} นี้ เลือกวันที่ใหม่แล้วส่งอีกครั้ง`);
  }
  if (expenseDate.getTime() >= today.dateUTC.getTime() + 86_400_000) {
    throw BadRequest("วันที่เบิกค่ารักษาพยาบาลต้องไม่ใช่วันในอนาคต เลือกวันที่ใหม่แล้วส่งอีกครั้ง");
  }

  return getMedicalExpenseCap(companyId);
}

/** The cap test itself. It runs inside the per-person lock of createExpense/submitExpense, together with the insert or
 * the status change, so claims sent at the same moment are counted one after the other, not all against the same total. */
async function assertWithinMedicalCap(
  db: LockedDb,
  companyId: string,
  employeeId: string,
  amount: number,
  expenseDate: Date,
  cap: number,
  excludeClaimId?: string,
) {
  const year = expenseDate.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year + 1, 0, 1));
  const used = await db.expenseClaim.aggregate({
    where: {
      companyId,
      employeeId,
      category: "medical",
      status: { in: ["PENDING", "APPROVED", "PAID"] },
      expenseDate: { gte: yearStart, lt: yearEnd },
      deletedAt: null,
      ...(excludeClaimId ? { id: { not: excludeClaimId } } : {}),
    },
    _sum: { amount: true },
  });
  const usedAmount = Number(used._sum.amount ?? 0);
  const remaining = Math.max(0, cap - usedAmount);
  if (amount > remaining) {
    throw BadRequest(
      `วงเงินค่ารักษาพยาบาลปีนี้เหลือ ${remaining.toFixed(2)} บาท (สิทธิ์ ${cap.toFixed(2)} บาท/ปี) แต่ขอเบิก ${amount.toFixed(2)} บาท ลดยอดเบิกให้ไม่เกินที่เหลือ`,
    );
  }
}

/** Same document can't be claimed twice — checked only for medical claims,
 * where "ห้ามใช้เอกสารหรือเลขที่ใบเสร็จซ้ำ" was explicit. Compares the
 * attached file itself (there's no separate receipt-number field). */
async function assertReceiptNotReused(
  db: LockedDb,
  companyId: string,
  employeeId: string,
  receiptUrl: string | null | undefined,
  excludeClaimId?: string,
) {
  if (!receiptUrl) return;
  const existing = await db.expenseClaim.findFirst({
    where: {
      companyId,
      employeeId,
      category: "medical",
      receiptUrl,
      status: { notIn: ["REJECTED", "CANCELLED"] },
      deletedAt: null,
      ...(excludeClaimId ? { id: { not: excludeClaimId } } : {}),
    },
    select: { id: true },
  });
  if (existing) throw BadRequest("ใบเสร็จนี้ใช้เบิกไปแล้ว ใช้ซ้ำไม่ได้ แนบใบเสร็จใบอื่น");
}

/** Validates and returns a snapshot of the referenced sick-leave request —
 * read-only lookup against the leave module's own table; never writes to it
 * or touches its balance, per the explicit "don't modify the leave system"
 * constraint. Loose reference (like this model's existing approverEmployeeId
 * pattern) rather than a formal Prisma relation, so the LeaveRequest model
 * itself never needs to change for this. */
export async function resolveSickLeaveReference(companyId: string, employeeId: string, sickLeaveRequestId: string) {
  const leave = await prisma.leaveRequest.findFirst({
    // APPROVED only — the picker already lists just approved sick leave, so a
    // pending or rejected request id (sent straight to the API) must not count as proof.
    where: { id: sickLeaveRequestId, companyId, employeeId, type: "SICK", status: "APPROVED", deletedAt: null },
    select: { id: true, startDate: true, endDate: true, type: true, attachmentUrl: true },
  });
  if (!leave) throw BadRequest("ไม่พบใบลาป่วยที่อนุมัติแล้ว หรือใบลานี้ไม่ใช่ของคุณ");
  return leave;
}

/** Tell the people who can decide a claim (expense:approve) that one is waiting. */
async function notifyApprovers(companyId: string, session: AccessClaims, employeeId: string, claim: { id: string; title: string; amount: number }) {
  const requester = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: { firstName: true, lastName: true, nickname: true },
  });
  await notifyPermissionHolders(
    companyId,
    "expense:approve",
    employeeId,
    {
      title: "มีรายการเบิกจ่าย รอคุณอนุมัติ",
      body: `${requester ? displayName(requester) : "พนักงาน"} ขอเบิก ${claim.title} ${claim.amount.toFixed(2)} บาท`,
      category: "expense",
      link: `/expenses/${claim.id}`,
    },
    session.sub,
  );
}

export async function createExpense(
  companyId: string,
  session: AccessClaims,
  input: ExpenseCreateInput,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  const isDraft = input.status === "DRAFT";

  const checkMedical = input.category === "medical" && !isDraft;
  let cap = 0;
  if (input.category === "medical") {
    if (input.sickLeaveRequestId) {
      await resolveSickLeaveReference(companyId, employeeId, input.sickLeaveRequestId);
    }
    if (!isDraft) cap = await medicalPrecheck(companyId, employeeId, input.expenseDate);
  }

  // The receipt and cap checks and the insert run under one lock per person: claims sent together used to pass the
  // cap check one by one and add up past it.
  const record = await withAdvisoryLock(`expense:${employeeId}`, async (tx) => {
    if (checkMedical) {
      await assertReceiptNotReused(tx, companyId, employeeId, input.receiptUrl);
      await assertWithinMedicalCap(tx, companyId, employeeId, input.amount, input.expenseDate, cap);
    }
    return tx.expenseClaim.create({
      data: {
        companyId,
        employeeId,
        title: input.title,
        category: input.category,
        amount: new Prisma.Decimal(input.amount),
        expenseDate: input.expenseDate,
        description: input.description,
        receiptUrl: input.receiptUrl,
        hospitalName: input.hospitalName,
        sickLeaveRequestId: input.sickLeaveRequestId,
        status: isDraft ? "DRAFT" : "PENDING",
        createdById: session.sub,
        updatedById: session.sub,
      },
      select: claimSelect,
    });
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: isDraft ? "expense.draft" : "expense.create",
    entity: "ExpenseClaim",
    entityId: record.id,
    after: { title: input.title, amount: input.amount },
    ...meta,
  });
  if (!isDraft) await notifyApprovers(companyId, session, employeeId, { id: record.id, title: input.title, amount: input.amount });
  return serialize(record);
}

/** Transitions a medical DRAFT claim to PENDING, running the full
 * eligibility/cap/receipt-dedup validation that draft-saving deliberately
 * skips (a draft is allowed to be incomplete or momentarily over-cap while
 * still being edited). */
export async function submitExpense(companyId: string, session: AccessClaims, id: string, meta?: Meta) {
  const employeeId = requireEmployeeId(session);
  const claim = await prisma.expenseClaim.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, employeeId: true, category: true, amount: true, expenseDate: true, receiptUrl: true, status: true },
  });
  if (!claim) throw NotFound("ไม่พบรายการเบิกจ่าย");
  if (claim.employeeId !== employeeId) throw Forbidden("ส่งได้เฉพาะรายการของตนเอง");
  if (claim.status !== "DRAFT") throw BadRequest("ส่งได้เฉพาะรายการที่ยังเป็นฉบับร่าง");

  const cap = claim.category === "medical" ? await medicalPrecheck(companyId, employeeId, claim.expenseDate) : 0;

  const record = await withAdvisoryLock(`expense:${employeeId}`, async (tx) => {
    if (claim.category === "medical") {
      await assertReceiptNotReused(tx, companyId, employeeId, claim.receiptUrl ?? undefined, claim.id);
      await assertWithinMedicalCap(tx, companyId, employeeId, Number(claim.amount), claim.expenseDate, cap, claim.id);
    }
    // Guard on status so a double submit or a cancel in between cannot be overwritten.
    const { count } = await tx.expenseClaim.updateMany({
      where: { id: claim.id, status: "DRAFT" },
      data: { status: "PENDING", updatedById: session.sub },
    });
    if (count === 0) throw Conflict("รายการนี้เปลี่ยนไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
    return tx.expenseClaim.findFirstOrThrow({ where: { id: claim.id }, select: claimSelect });
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "expense.submit",
    entity: "ExpenseClaim",
    entityId: claim.id,
    ...meta,
  });
  await notifyApprovers(companyId, session, employeeId, { id: claim.id, title: record.title, amount: Number(record.amount) });
  return serialize(record);
}

export async function listExpenses(
  companyId: string,
  session: AccessClaims,
  query: ExpenseListQuery,
) {
  let employeeIds: string[] | undefined;

  if (query.scope === "me") {
    // No employee record (admin, system account): nothing is "mine", so an empty list, not an error.
    if (!hasEmployee(session)) return [];
    employeeIds = [requireEmployeeId(session)];
  } else if (query.scope === "team" && !isFinanceLevel(session)) {
    // Finance-level approvers (expense:approve) decide every claim in the
    // company, so their pending queue is company-wide, like listLeave.
    const reports = await prisma.employee.findMany({
      where: { companyId, managerId: session.employeeId ?? "__none__", deletedAt: null },
      select: { id: true },
    });
    employeeIds = reports.map((r) => r.id);
    if (employeeIds.length === 0) return [];
  }
  // The approver's queue never holds their own claims: decideExpense refuses them, so they only led to a 403.
  const notMine = query.scope === "team" && session.employeeId ? { NOT: { employeeId: session.employeeId } } : {};

  const rows = await prisma.expenseClaim.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
      ...notMine,
      ...(query.status ? { status: query.status } : {}),
      ...(query.category ? { category: query.category } : {}),
    },
    select: claimListSelect,
    orderBy: { createdAt: "desc" },
    take: query.status === "PENDING" ? 5000 : 200,
  });
  return rows.map(serialize);
}

export async function getExpense(companyId: string, session: AccessClaims, id: string) {
  const record = await prisma.expenseClaim.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { ...claimSelect, employee: { select: { ...claimSelect.employee.select, managerId: true } } },
  });
  if (!record) throw NotFound("ไม่พบรายการเบิกจ่าย");

  const own = record.employee.id === session.employeeId;
  const managesRequester = record.employee.managerId === session.employeeId;
  if (!own && !managesRequester && !isFinanceLevel(session)) {
    throw Forbidden("ไม่มีสิทธิ์ดูรายการเบิกจ่ายนี้");
  }
  return serialize(record);
}

export async function decideExpense(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: ExpenseDecideInput,
  meta?: Meta,
) {
  const claim = await prisma.expenseClaim.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, employeeId: true, status: true, employee: { select: { managerId: true } } },
  });
  if (!claim) throw NotFound("ไม่พบรายการเบิกจ่าย");
  if (claim.status !== "PENDING") throw BadRequest("มีคนตัดสินรายการนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  if (claim.employeeId === session.employeeId) throw Forbidden("อนุมัติรายการของตัวเองไม่ได้ ต้องให้หัวหน้าหรือ HR อนุมัติ");

  const isManager = claim.employee.managerId === session.employeeId;
  if (!isManager && !isFinanceLevel(session)) {
    throw Forbidden("อนุมัติได้เฉพาะรายการของทีมที่คุณดูแล");
  }

  // Compare-and-swap on status: two concurrent decisions (double-click,
  // retry) both read status "PENDING" before either write lands. Guarding
  // the write on the status they read means only the first actually
  // applies — the second sees count 0 and fails loudly instead of silently
  // overwriting the first decision.
  const { count } = await prisma.expenseClaim.updateMany({
    where: { id: claim.id, status: "PENDING" },
    data: {
      status: input.action === "approve" ? "APPROVED" : "REJECTED",
      approverEmployeeId: session.employeeId ?? null,
      approverUserId: session.sub,
      decidedAt: new Date(),
      decisionNote: input.note,
      updatedById: session.sub,
    },
  });
  if (count === 0) throw Conflict("มีคนตัดสินรายการนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");

  const record = await prisma.expenseClaim.findFirstOrThrow({
    where: { id: claim.id },
    select: claimSelect,
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: `expense.${input.action}`,
    entity: "ExpenseClaim",
    entityId: claim.id,
    ...meta,
  });
  const approved = input.action === "approve";
  await createNotification(
    companyId,
    claim.employeeId,
    {
      title: approved ? "รายการเบิกจ่ายอนุมัติแล้ว" : "ไม่อนุมัติรายการเบิกจ่าย",
      body: `${record.title} ${Number(record.amount).toFixed(2)} บาท${input.note ? ` หมายเหตุ: ${input.note}` : ""}`,
      category: "expense",
      link: `/expenses/${claim.id}`,
    },
    session.sub,
  );
  return serialize(record);
}

/** Finance marks an approved claim as paid. Caller must hold expense:approve (route-enforced). */
export async function markExpensePaid(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const claim = await prisma.expenseClaim.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, status: true, employeeId: true },
  });
  if (!claim) throw NotFound("ไม่พบรายการเบิกจ่าย");
  if (claim.status !== "APPROVED") throw BadRequest("จ่ายได้เฉพาะรายการที่อนุมัติแล้ว");
  // Same rule as decideExpense and payroll markPaid: money for yourself needs someone else.
  if (claim.employeeId === session.employeeId) {
    throw Forbidden("จ่ายรายการของตัวเองไม่ได้ ต้องให้หัวหน้าหรือฝ่ายการเงินคนอื่นบันทึก");
  }

  // Guard on status so a double click cannot pay twice (second one sees count 0).
  const { count } = await prisma.expenseClaim.updateMany({
    where: { id: claim.id, status: "APPROVED" },
    data: { status: "PAID", paidAt: new Date(), updatedById: session.sub },
  });
  if (count === 0) throw Conflict("มีคนบันทึกการจ่ายรายการนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  const record = await prisma.expenseClaim.findFirstOrThrow({ where: { id: claim.id }, select: claimSelect });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "expense.pay",
    entity: "ExpenseClaim",
    entityId: claim.id,
    ...meta,
  });
  // The owner of the claim is told the money is paid. "expense" is not a LINE category, so this stays in the app.
  await createNotification(
    companyId,
    claim.employeeId,
    {
      title: "จ่ายเงินรายการเบิกจ่ายแล้ว",
      body: `${record.title} ${Number(record.amount).toFixed(2)} บาท`,
      category: "expense",
      link: `/expenses/${claim.id}`,
    },
    session.sub,
  );
  return serialize(record);
}

export async function cancelExpense(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  const claim = await prisma.expenseClaim.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, employeeId: true, status: true },
  });
  if (!claim) throw NotFound("ไม่พบรายการเบิกจ่าย");
  if (claim.employeeId !== employeeId) throw Forbidden("ยกเลิกได้เฉพาะรายการของตนเอง");
  if (claim.status !== "PENDING" && claim.status !== "DRAFT") {
    throw BadRequest("ยกเลิกได้เฉพาะรายการที่เป็นฉบับร่างหรือรออนุมัติ");
  }

  // Guard on the status we read, so a cancel cannot overwrite an approval that landed in between.
  const { count } = await prisma.expenseClaim.updateMany({
    where: { id: claim.id, status: claim.status },
    data: { status: "CANCELLED", updatedById: session.sub },
  });
  if (count === 0) throw Conflict("มีคนตัดสินรายการนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  const record = await prisma.expenseClaim.findFirstOrThrow({ where: { id: claim.id }, select: claimSelect });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "expense.cancel",
    entity: "ExpenseClaim",
    entityId: claim.id,
    ...meta,
  });
  // A draft was never sent to anyone, so only a claim that was waiting for approval is announced as cancelled.
  if (claim.status === "PENDING") {
    const requester = await prisma.employee.findFirst({
      where: { id: employeeId, companyId, deletedAt: null },
      select: { firstName: true, lastName: true, nickname: true },
    });
    await notifyPermissionHolders(
      companyId,
      "expense:approve",
      employeeId,
      {
        title: "รายการเบิกจ่ายยกเลิกแล้ว",
        body: `${requester ? displayName(requester) : "พนักงาน"} ยกเลิกรายการเบิก ${record.title} ${Number(record.amount).toFixed(2)} บาท`,
        category: "expense",
        link: `/expenses/${claim.id}`,
      },
      session.sub,
    );
  }
  return serialize(record);
}
