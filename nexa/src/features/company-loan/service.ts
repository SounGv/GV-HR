import { Prisma } from "@prisma/client";
import { hasEmployee, requireEmployeeId } from "@/lib/auth/employee";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest, Conflict, Forbidden, NotFound } from "@/lib/api/errors";
import { createNotification, notifyPermissionHolders } from "@/features/notification/service";
import { hasCompletedOneYear, hasPassedProbation } from "@/lib/tenure";
import { bangkokParts } from "@/lib/datetime";
import type { AccessClaims } from "@/lib/auth/jwt";
import type { CompanyLoanRequest, LoanEligibility } from "./types";
import type { LoanCreateInput, LoanDecideInput, LoanListQuery, LoanRepayInput } from "./schema";
import { displayName } from "@/lib/format";

type Meta = { ip?: string; userAgent?: string };

const loanListSelect = {
  id: true,
  year: true,
  amount: true,
  salarySnapshot: true,
  installmentCount: true,
  reason: true,
  bankName: true,
  bankAccountNo: true,
  repaidAmount: true,
  status: true,
  decidedAt: true,
  decisionNote: true,
  paidAt: true,
  createdAt: true,
  employee: {
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true },
  },
} satisfies Prisma.CompanyLoanRequestSelect;

// The attachment is an inline base64 file of up to 3 MB: lists leave it out, single-record reads add it.
const loanSelect = { ...loanListSelect, attachmentUrl: true } satisfies Prisma.CompanyLoanRequestSelect;

type RawLoan = Omit<Prisma.CompanyLoanRequestGetPayload<{ select: typeof loanSelect }>, "attachmentUrl"> & {
  attachmentUrl?: string | null;
};

function serialize(l: RawLoan): CompanyLoanRequest {
  return {
    id: l.id,
    year: l.year,
    amount: Number(l.amount),
    salarySnapshot: Number(l.salarySnapshot),
    installmentCount: l.installmentCount,
    reason: l.reason,
    bankName: l.bankName,
    bankAccountNo: l.bankAccountNo,
    ...(l.attachmentUrl !== undefined ? { attachmentUrl: l.attachmentUrl } : {}),
    repaidAmount: Number(l.repaidAmount),
    status: l.status as CompanyLoanRequest["status"],
    decidedAt: l.decidedAt ? l.decidedAt.toISOString() : null,
    decisionNote: l.decisionNote,
    paidAt: l.paidAt ? l.paidAt.toISOString() : null,
    createdAt: l.createdAt.toISOString(),
    employee: l.employee,
  };
}


function isFinanceLevel(session: AccessClaims): boolean {
  return session.perms.includes("*") || session.perms.includes("expense:approve");
}

/** "เงินเดือนประจำ" — only meaningful for MONTHLY-compensated employees, per
 * the benefit's own wording. DAILY/HOURLY employees have no monthly-salary
 * figure to cap against, so they're not eligible (no conversion formula was
 * requested, and inventing one risks getting the cap wrong). */
export async function getLoanEligibility(companyId: string, employeeId: string): Promise<LoanEligibility> {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: { status: true, hireDate: true, probationEndDate: true, compensationType: true, baseSalary: true },
  });
  const now = new Date();
  const passedProbation = hasPassedProbation(employee?.probationEndDate ?? null, now);
  const completedOneYear = !!employee?.hireDate && hasCompletedOneYear(employee.hireDate, now);
  const currentSalary =
    employee?.status === "ACTIVE" && employee.compensationType === "MONTHLY" && employee.baseSalary != null
      ? Number(employee.baseSalary)
      : null;

  const year = bangkokParts(now).year;
  const existing = await prisma.companyLoanRequest.findFirst({
    where: { companyId, employeeId, year, status: { in: ["PENDING", "APPROVED", "PAID"] }, deletedAt: null },
    select: { id: true },
  });
  const usedThisYear = !!existing;

  return {
    eligible: passedProbation && completedOneYear && currentSalary != null && !usedThisYear,
    passedProbation,
    completedOneYear,
    currentSalary,
    maxLoanAmount: currentSalary ?? 0,
    usedThisYear,
  };
}

async function assertLoanAllowed(companyId: string, employeeId: string, amount: number): Promise<number> {
  const eligibility = await getLoanEligibility(companyId, employeeId);
  if (!eligibility.passedProbation || !eligibility.completedOneYear) {
    throw BadRequest("สิทธิ์กู้เงินบริษัทจะเปิดให้เมื่อผ่านทดลองงานและทำงานครบ 1 ปีแล้ว");
  }
  if (eligibility.currentSalary == null) {
    throw BadRequest("ระบบยังไม่มีเงินเดือนประจำของคุณ จึงคำนวณวงเงินกู้ไม่ได้ (ใช้ได้เฉพาะพนักงานรายเดือน) ถาม HR");
  }
  if (eligibility.usedThisYear) {
    throw BadRequest("คุณใช้สิทธิ์กู้เงินบริษัทของปีนี้ไปแล้ว กู้ได้ปีละ 1 ครั้ง");
  }
  if (amount > eligibility.maxLoanAmount) {
    throw BadRequest(
      `วงเงินกู้สูงสุดของคุณคือ ${eligibility.maxLoanAmount.toFixed(2)} บาท (เท่ากับเงินเดือนประจำ) แต่ขอกู้ ${amount.toFixed(2)} บาท`,
    );
  }
  return eligibility.currentSalary;
}

export async function createLoan(companyId: string, session: AccessClaims, input: LoanCreateInput, meta?: Meta) {
  const employeeId = requireEmployeeId(session);
  const salarySnapshot = await assertLoanAllowed(companyId, employeeId, input.amount);
  const year = bangkokParts().year;

  const requester = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: { firstName: true, lastName: true, nickname: true },
  });

  const record = await prisma.companyLoanRequest.create({
    data: {
      companyId,
      employeeId,
      year,
      amount: new Prisma.Decimal(input.amount),
      salarySnapshot: new Prisma.Decimal(salarySnapshot),
      installmentCount: input.installmentCount,
      reason: input.reason,
      bankName: input.bankName,
      bankAccountNo: input.bankAccountNo,
      attachmentUrl: input.attachmentUrl,
      status: "PENDING",
      createdById: session.sub,
      updatedById: session.sub,
    },
    select: loanSelect,
  });

  // Two requests sent at the same moment can both pass the once-a-year check
  // (no unique key in the table). Whoever is not the first active request of the
  // year withdraws itself; ordering by createdAt then id makes both sides agree.
  const active = await prisma.companyLoanRequest.findMany({
    where: { companyId, employeeId, year, status: { in: ["PENDING", "APPROVED", "PAID"] }, deletedAt: null },
    select: { id: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 1,
  });
  if (active[0] && active[0].id !== record.id) {
    await prisma.companyLoanRequest.updateMany({
      where: { id: record.id, status: "PENDING" },
      data: { status: "CANCELLED", updatedById: session.sub },
    });
    throw BadRequest("คุณใช้สิทธิ์กู้เงินบริษัทของปีนี้ไปแล้ว กู้ได้ปีละ 1 ครั้ง");
  }

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "loan.create",
    entity: "CompanyLoanRequest",
    entityId: record.id,
    after: { amount: input.amount, installmentCount: input.installmentCount },
    ...meta,
  });

  // Deciding needs expense:approve, so the notice goes to the people who hold it
  // (the direct manager usually does not and could not act on it).
  await notifyPermissionHolders(
    companyId,
    "expense:approve",
    employeeId,
    {
      title: "มีคำขอกู้เงินบริษัท รอคุณอนุมัติ",
      body: `${requester ? displayName(requester) : "พนักงาน"} ขอกู้เงิน ${input.amount.toFixed(2)} บาท`,
      category: "expense",
      link: `/benefits/loans/${record.id}`,
    },
    session.sub,
  );

  return serialize(record);
}

export async function listLoans(companyId: string, session: AccessClaims, query: LoanListQuery) {
  let employeeIds: string[] | undefined;

  if (query.scope === "me") {
    // No employee record (admin, system account): nothing is "mine", so an empty list, not an error.
    if (!hasEmployee(session)) return [];
    employeeIds = [requireEmployeeId(session)];
  } else if (query.scope === "team" && !isFinanceLevel(session)) {
    // Finance-level approvers (expense:approve) decide every request in the
    // company, so their pending queue is company-wide, like listLeave.
    const reports = await prisma.employee.findMany({
      where: { companyId, managerId: session.employeeId ?? "__none__", deletedAt: null },
      select: { id: true },
    });
    employeeIds = reports.map((r) => r.id);
    if (employeeIds.length === 0) return [];
  }
  // The approver's queue never holds their own requests: decideLoan refuses them, so they only led to a 403.
  const notMine = query.scope === "team" && session.employeeId ? { NOT: { employeeId: session.employeeId } } : {};

  const rows = await prisma.companyLoanRequest.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
      ...notMine,
      ...(query.status ? { status: query.status } : {}),
    },
    select: loanListSelect,
    orderBy: { createdAt: "desc" },
    take: query.status === "PENDING" ? 5000 : 200,
  });
  return rows.map(serialize);
}

export async function getLoan(companyId: string, session: AccessClaims, id: string) {
  const record = await prisma.companyLoanRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { ...loanSelect, employee: { select: { ...loanSelect.employee.select, managerId: true } } },
  });
  if (!record) throw NotFound("ไม่พบคำขอกู้เงิน");

  const own = record.employee.id === session.employeeId;
  const managesRequester = record.employee.managerId === session.employeeId;
  if (!own && !managesRequester && !isFinanceLevel(session)) {
    throw Forbidden("ไม่มีสิทธิ์ดูคำขอกู้เงินนี้");
  }
  return serialize(record);
}

export async function decideLoan(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: LoanDecideInput,
  meta?: Meta,
) {
  const loan = await prisma.companyLoanRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, employeeId: true, amount: true, status: true, employee: { select: { managerId: true } } },
  });
  if (!loan) throw NotFound("ไม่พบคำขอกู้เงิน");
  if (loan.status !== "PENDING") throw BadRequest("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  if (loan.employeeId === session.employeeId) throw Forbidden("อนุมัติคำขอของตัวเองไม่ได้ ต้องให้หัวหน้าหรือ HR อนุมัติ");

  const isManager = loan.employee.managerId === session.employeeId;
  if (!isManager && !isFinanceLevel(session)) {
    throw Forbidden("อนุมัติได้เฉพาะคำขอของทีมที่คุณดูแล");
  }

  const nextStatus = input.action === "approve" ? "APPROVED" : "REJECTED";

  // Compare-and-swap on status: two concurrent decisions (double-click,
  // retry) both read status "PENDING" before either write lands. Guarding
  // the write on the status they read means only the first actually
  // applies — the second sees count 0 and fails loudly instead of silently
  // overwriting the first decision.
  const { count } = await prisma.companyLoanRequest.updateMany({
    where: { id: loan.id, status: "PENDING" },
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

  const record = await prisma.companyLoanRequest.findFirstOrThrow({
    where: { id: loan.id },
    select: loanSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: `loan.${input.action}`,
    entity: "CompanyLoanRequest",
    entityId: loan.id,
    ...meta,
  });

  await createNotification(
    companyId,
    loan.employeeId,
    {
      title: nextStatus === "APPROVED" ? "คำขอกู้เงินบริษัทอนุมัติแล้ว" : "ไม่อนุมัติคำขอกู้เงินบริษัท",
      body: `${Number(loan.amount).toFixed(2)} บาท${input.note ? ` หมายเหตุ: ${input.note}` : ""}`,
      category: "expense",
      link: `/benefits/loans/${loan.id}`,
    },
    session.sub,
  );

  return serialize(record);
}

/** Finance marks an approved loan as paid (disbursed). */
export async function markLoanPaid(companyId: string, session: AccessClaims, id: string, meta?: Meta) {
  const loan = await prisma.companyLoanRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, status: true, employeeId: true },
  });
  if (!loan) throw NotFound("ไม่พบคำขอกู้เงิน");
  if (loan.status !== "APPROVED") throw BadRequest("จ่ายได้เฉพาะคำขอที่อนุมัติแล้ว");
  // Same rule as decideLoan and payroll markPaid: disbursing your own loan needs someone else.
  if (loan.employeeId === session.employeeId) {
    throw Forbidden("จ่ายคำขอของตัวเองไม่ได้ ต้องให้หัวหน้าหรือฝ่ายการเงินคนอื่นบันทึก");
  }

  // Guard on status so a double click cannot pay twice (second one sees count 0).
  const { count } = await prisma.companyLoanRequest.updateMany({
    where: { id: loan.id, status: "APPROVED" },
    data: { status: "PAID", paidAt: new Date(), updatedById: session.sub },
  });
  if (count === 0) throw Conflict("มีคนบันทึกการจ่ายคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  const record = await prisma.companyLoanRequest.findFirstOrThrow({ where: { id: loan.id }, select: loanSelect });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "loan.pay",
    entity: "CompanyLoanRequest",
    entityId: loan.id,
    ...meta,
  });
  return serialize(record);
}

export interface PayrollLoanInstallment {
  loanId: string;
  installment: number;
  /** Principal — used by markPaid to ceiling the repaidAmount increment under races. */
  amount: number;
}

/**
 * This period's loan installment per employee, for every outstanding
 * (status PAID, not yet fully repaid) loan — amount / installmentCount,
 * capped to whatever's actually left owing so the final installment can't
 * overshoot. Feeds payroll/service.ts's generatePayroll() so loan repayment
 * is deducted automatically every run instead of HR retyping an amount by
 * hand each period. An employee can have more than one outstanding loan
 * (e.g. a prior year's loan still repaying when a new one is approved) — all
 * are summed for display but tracked separately so markPaid() can credit the
 * right loan(s).
 */
export async function getOutstandingLoansForPayroll(
  companyId: string,
  employeeIds: string[],
): Promise<Map<string, PayrollLoanInstallment[]>> {
  if (employeeIds.length === 0) return new Map();
  const loans = await prisma.companyLoanRequest.findMany({
    where: { companyId, deletedAt: null, employeeId: { in: employeeIds }, status: "PAID" },
    select: { id: true, employeeId: true, amount: true, repaidAmount: true, installmentCount: true },
  });
  const map = new Map<string, PayrollLoanInstallment[]>();
  for (const l of loans) {
    const remaining = Number(l.amount) - Number(l.repaidAmount);
    if (remaining <= 0) continue;
    const perInstallment = Math.round(Number(l.amount) / Math.max(1, l.installmentCount));
    const installment = Math.min(perInstallment, remaining);
    if (installment <= 0) continue;
    const list = map.get(l.employeeId) ?? [];
    list.push({ loanId: l.id, installment, amount: Number(l.amount) });
    map.set(l.employeeId, list);
  }
  return map;
}

export function sumInstallments(list: PayrollLoanInstallment[] | undefined): number {
  return (list ?? []).reduce((s, x) => s + x.installment, 0);
}

// The installments are credited to each loan's repaidAmount by payroll/service.ts's markPaid(), inside the same
// transaction that marks the payslip PAID, never at draft time, so a regenerated DRAFT payslip never double-credits.

/** Finance/HR records a repayment against a disbursed loan — a running
 * total only (repaidAmount), not a full installment ledger; see the model's
 * own doc comment for why. */
export async function recordLoanRepayment(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: LoanRepayInput,
  meta?: Meta,
) {
  const loan = await prisma.companyLoanRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, amount: true, repaidAmount: true, status: true, employeeId: true },
  });
  if (!loan) throw NotFound("ไม่พบคำขอกู้เงิน");
  if (loan.status !== "PAID") throw BadRequest("บันทึกการผ่อนชำระได้เฉพาะเงินกู้ที่จ่ายแล้ว");
  // Same rule as decide/pay: clearing your own outstanding needs someone else.
  if (loan.employeeId === session.employeeId) {
    throw Forbidden("บันทึกการผ่อนชำระของตัวเองไม่ได้ ให้ผู้อื่นที่มีสิทธิ์ทำแทน");
  }

  const newRepaid = Number(loan.repaidAmount) + input.amount;
  if (newRepaid > Number(loan.amount) + 0.01) {
    throw BadRequest(`ยอดผ่อนชำระเกินยอดเงินกู้คงเหลือ (คงเหลือ ${(Number(loan.amount) - Number(loan.repaidAmount)).toFixed(2)} บาท)`);
  }

  // Increment inside the database, and re-check the ceiling in the same write,
  // so a concurrent repayment cannot be lost or push the total past the loan.
  const ceiling = Math.round((Number(loan.amount) + 0.01 - input.amount) * 100) / 100;
  const { count } = await prisma.companyLoanRequest.updateMany({
    where: { id: loan.id, status: "PAID", repaidAmount: { lte: new Prisma.Decimal(ceiling) } },
    data: { repaidAmount: { increment: new Prisma.Decimal(input.amount) }, updatedById: session.sub },
  });
  if (count === 0) throw Conflict("ยอดผ่อนชำระเปลี่ยนระหว่างบันทึก ปิดแล้วเปิดหน้านี้ใหม่ แล้วบันทึกอีกครั้ง");
  const record = await prisma.companyLoanRequest.findFirstOrThrow({ where: { id: loan.id }, select: loanSelect });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "loan.repay",
    entity: "CompanyLoanRequest",
    entityId: loan.id,
    after: { amount: input.amount },
    ...meta,
  });
  return serialize(record);
}

export async function cancelLoan(companyId: string, session: AccessClaims, id: string, meta?: Meta) {
  const employeeId = requireEmployeeId(session);
  const loan = await prisma.companyLoanRequest.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, employeeId: true, status: true },
  });
  if (!loan) throw NotFound("ไม่พบคำขอกู้เงิน");
  if (loan.employeeId !== employeeId) throw Forbidden("ยกเลิกได้เฉพาะคำขอของตนเอง");
  if (loan.status !== "PENDING") throw BadRequest("ยกเลิกได้เฉพาะคำขอที่รออนุมัติ");

  // Guard on status so a cancel cannot overwrite an approval that landed in between.
  const { count } = await prisma.companyLoanRequest.updateMany({
    where: { id: loan.id, status: "PENDING" },
    data: { status: "CANCELLED", updatedById: session.sub },
  });
  if (count === 0) throw Conflict("มีคนตัดสินคำขอนี้ไปแล้ว ปิดแล้วเปิดหน้านี้ใหม่");
  const record = await prisma.companyLoanRequest.findFirstOrThrow({ where: { id: loan.id }, select: loanSelect });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "loan.cancel",
    entity: "CompanyLoanRequest",
    entityId: loan.id,
    ...meta,
  });
  return serialize(record);
}
