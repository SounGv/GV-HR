import { displayName } from "@/lib/format";
import { refreshAttendanceWatch } from "@/features/attendance-status/watch-cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest, Forbidden, NotFound } from "@/lib/api/errors";
import { buildOrderBy, toSkipTake } from "@/lib/api/pagination";
import { revokeAllForUser } from "@/lib/auth/token-store";
import { listAssetsHeldBy } from "@/features/asset/service";
import { notifyPermissionHolders } from "@/features/notification/service";
import { assertCanDisableLogin } from "./account";
import { accountSummariesByUserId, summaryFor } from "./invite";
import type { AccountSummary } from "./invite-types";
import { nextEmployeeCode } from "./next-code";
import { soleBranchId } from "@/lib/branch-mode-server";
import type { AccessClaims } from "@/lib/auth/jwt";
import {
  EMPLOYEE_SORTABLE,
  type EmployeeCreateInput,
  type EmployeeListQuery,
  type EmployeeUpdateInput,
} from "./schema";

const listSelect = {
  id: true,
  employeeCode: true,
  firstName: true,
  lastName: true,
  nickname: true,
  avatarUrl: true,
  gender: true,
  email: true,
  phone: true,
  status: true,
  employmentType: true,
  hireDate: true,
  department: { select: { id: true, name: true } },
  position: { select: { id: true, title: true } },
  branch: { select: { id: true, name: true } },
} satisfies Prisma.EmployeeSelect;

const detailSelect = {
  ...listSelect,
  userId: true,
  firstNameEn: true,
  lastNameEn: true,
  dateOfBirth: true,
  maritalStatus: true,
  nationalId: true,
  probationEndDate: true,
  terminationDate: true,
  compensationType: true,
  baseSalary: true,
  dailyRate: true,
  hourlyRate: true,
  bankName: true,
  bankAccountNo: true,
  taxSpouseNoIncome: true,
  taxChildrenStandard: true,
  taxChildrenEnhanced: true,
  taxParentCareCount: true,
  taxLifeInsurance: true,
  taxHealthInsurance: true,
  addressLine: true,
  district: true,
  province: true,
  postalCode: true,
  createdAt: true,
  updatedAt: true,
  approvalDelegatedToHr: true,
  manager: { select: { id: true, firstName: true, lastName: true, nickname: true } },
  costCenter: { select: { id: true, name: true } },
} satisfies Prisma.EmployeeSelect;

/** Every row also says where the person stands with their login (none / waiting for first password / expired / active). */
export type EmployeeListItem = Prisma.EmployeeGetPayload<{ select: typeof listSelect }> & { account: AccountSummary };
export type EmployeeDetail = Prisma.EmployeeGetPayload<{ select: typeof detailSelect }> & { account: AccountSummary };

/**
 * HR-level roles (Super Admin, HR Manager — anyone actually granted
 * `employee:update`) and Finance (needs company-wide visibility for
 * payroll/expense processing) see the full directory. Note: wildcard grants
 * like "employee:*" are expanded into concrete keys at seed time (see
 * `expandPermissions`), so `session.perms` never literally contains
 * "employee:*" — checking for the real `employee:update` permission is what
 * actually distinguishes HR from a plain `employee:read`-only Manager.
 */
export function isCompanyWideEmployeeViewer(session: AccessClaims): boolean {
  return (
    session.perms.includes("*") ||
    session.perms.includes("employee:update") ||
    session.roles.includes("Finance")
  );
}

export function teamScopeFilter(session: AccessClaims): Prisma.EmployeeWhereInput | null {
  if (isCompanyWideEmployeeViewer(session)) return null;
  const employeeId = session.employeeId ?? "__none__";
  return { OR: [{ id: employeeId }, { managerId: employeeId }] };
}

export async function listEmployees(
  companyId: string,
  query: EmployeeListQuery,
  session?: AccessClaims,
): Promise<{ items: EmployeeListItem[]; total: number }> {
  const scope = session ? teamScopeFilter(session) : null;
  const where: Prisma.EmployeeWhereInput = {
    companyId,
    deletedAt: null,
    // The team limit goes inside AND: spreading it beside the search OR let the search's OR replace it.
    ...(scope ? { AND: [scope] } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.departmentId ? { departmentId: { in: query.departmentId } } : {}),
    ...(query.positionId ? { positionId: { in: query.positionId } } : {}),
    ...(query.employmentType ? { employmentType: query.employmentType } : {}),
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
  };

  // Sequential, not Promise.all — connection_limit=1.
  const rows = await prisma.employee.findMany({
    where,
    select: { ...listSelect, userId: true },
    orderBy: buildOrderBy(query, EMPLOYEE_SORTABLE, "createdAt"),
    ...toSkipTake(query),
  });
  const total = await prisma.employee.count({ where });

  // One query for the whole page, not one per row.
  const accounts = await accountSummariesByUserId(rows.map((r) => r.userId));
  const items = rows.map(({ userId, ...row }) => ({ ...row, account: summaryFor(accounts, userId) }));

  return { items, total };
}

/** Compensation/financial-identity fields — visible to HR/Finance (company-
 * wide viewers) and to the employee themselves, but not to a direct manager
 * who only holds `employee:read`. A line manager needing to *see* a report's
 * salary/bank/national-ID belongs on an HR/Finance-granted role, not on
 * every manager by default. */
const MANAGER_REDACTED_FIELDS = [
  "nationalId",
  "baseSalary",
  "dailyRate",
  "hourlyRate",
  "bankName",
  "bankAccountNo",
  "dateOfBirth",
  "addressLine",
  "district",
  "province",
  "postalCode",
  "taxLifeInsurance",
  "taxHealthInsurance",
] as const satisfies readonly (keyof EmployeeDetail)[];

export async function getEmployee(companyId: string, id: string, session?: AccessClaims): Promise<EmployeeDetail> {
  const row = await prisma.employee.findFirst({
    where: { id, companyId, deletedAt: null },
    select: detailSelect,
  });
  if (!row) throw NotFound("ไม่พบพนักงาน");
  const employee: EmployeeDetail = { ...row, account: await accountSummaryOf(row.userId) };

  if (session && !isCompanyWideEmployeeViewer(session)) {
    const own = employee.id === session.employeeId;
    const managesTarget = employee.manager?.id === session.employeeId;
    if (!own && !managesTarget) throw Forbidden("ดูข้อมูลได้เฉพาะทีมของคุณ");
    if (managesTarget && !own) {
      for (const field of MANAGER_REDACTED_FIELDS) (employee as Record<string, unknown>)[field] = null;
      // Non-nullable tax deduction fields: blanked to their empty values instead.
      employee.taxSpouseNoIncome = false;
      employee.taxChildrenStandard = 0;
      employee.taxChildrenEnhanced = 0;
      employee.taxParentCareCount = 0;
    }
  }

  return employee;
}

async function accountSummaryOf(userId: string | null): Promise<AccountSummary> {
  return summaryFor(await accountSummariesByUserId([userId]), userId);
}

/** Prisma requires Decimal instances, not plain numbers, for @db.Decimal fields. */
function toDecimalFields<
  T extends {
    baseSalary?: number;
    dailyRate?: number;
    hourlyRate?: number;
    taxLifeInsurance?: number;
    taxHealthInsurance?: number;
  },
>(input: T) {
  const { baseSalary, dailyRate, hourlyRate, taxLifeInsurance, taxHealthInsurance, ...rest } = input;
  return {
    ...rest,
    ...(baseSalary !== undefined ? { baseSalary: new Prisma.Decimal(baseSalary) } : {}),
    ...(dailyRate !== undefined ? { dailyRate: new Prisma.Decimal(dailyRate) } : {}),
    ...(hourlyRate !== undefined ? { hourlyRate: new Prisma.Decimal(hourlyRate) } : {}),
    ...(taxLifeInsurance !== undefined ? { taxLifeInsurance: new Prisma.Decimal(taxLifeInsurance) } : {}),
    ...(taxHealthInsurance !== undefined ? { taxHealthInsurance: new Prisma.Decimal(taxHealthInsurance) } : {}),
  };
}

/** Map a partial update payload to Prisma data (Decimal conversion for salary/rate fields). */
function toUpdateData(input: EmployeeUpdateInput) {
  return toDecimalFields(input);
}

/**
 * Suggests the code to prefill in the "add employee" form, following the scheme the company already uses (see
 * nextEmployeeCode). Deleted employees are counted on purpose: their codes can never be reused.
 */
export async function suggestNextEmployeeCode(companyId: string): Promise<string> {
  const rows = await prisma.employee.findMany({ where: { companyId }, select: { employeeCode: true } });
  return nextEmployeeCode(rows.map((r) => r.employeeCode));
}

type OrgRefs = {
  branchId?: string | null;
  departmentId?: string | null;
  positionId?: string | null;
  costCenterId?: string | null;
  managerId?: string | null;
};

/**
 * Org links must point at live rows of the same company, and a manager may not be the employee or someone who
 * (directly or further up) reports to the employee. Only keys that were sent are checked; null (clear) is fine.
 * Sequential reads on purpose: the pool is 1 connection.
 */
async function assertValidOrgRefs(companyId: string, selfId: string | null, input: OrgRefs) {
  const live = { companyId, deletedAt: null };
  if (input.branchId && !(await prisma.branch.findFirst({ where: { id: input.branchId, ...live }, select: { id: true } }))) {
    throw BadRequest("ไม่พบสาขาที่เลือก หรือสาขาลบไปแล้ว เลือกสาขาใหม่");
  }
  if (input.departmentId && !(await prisma.department.findFirst({ where: { id: input.departmentId, ...live }, select: { id: true } }))) {
    throw BadRequest("ไม่พบแผนกที่เลือก หรือแผนกลบไปแล้ว เลือกแผนกใหม่");
  }
  if (input.positionId && !(await prisma.position.findFirst({ where: { id: input.positionId, ...live }, select: { id: true } }))) {
    throw BadRequest("ไม่พบตำแหน่งที่เลือก หรือตำแหน่งลบไปแล้ว เลือกตำแหน่งใหม่");
  }
  if (input.costCenterId && !(await prisma.costCenter.findFirst({ where: { id: input.costCenterId, ...live }, select: { id: true } }))) {
    throw BadRequest("ไม่พบศูนย์ต้นทุนที่เลือก หรือศูนย์ต้นทุนลบไปแล้ว เลือกศูนย์ต้นทุนใหม่");
  }
  if (input.managerId) {
    if (selfId && input.managerId === selfId) throw BadRequest("ตั้งพนักงานเป็นหัวหน้าของตัวเองไม่ได้");
    const manager = await prisma.employee.findFirst({ where: { id: input.managerId, ...live }, select: { managerId: true } });
    if (!manager) throw BadRequest("ไม่พบหัวหน้าที่เลือก หรือหัวหน้าลบไปแล้ว เลือกหัวหน้าใหม่");
    if (selfId) {
      // Walk up from the new manager; reaching the employee means the reporting line would loop.
      let cursor: string | null = manager.managerId;
      for (let guard = 0; cursor && guard < 50; guard++) {
        if (cursor === selfId) throw BadRequest("ตั้งหัวหน้าคนนี้ไม่ได้ เพราะหัวหน้าจะวนกันเอง");
        const up: { managerId: string | null } | null = await prisma.employee.findFirst({
          where: { id: cursor, companyId },
          select: { managerId: true },
        });
        cursor = up?.managerId ?? null;
      }
    }
  }
}

/** Tells whoever manages assets that a person who has left (or was removed) still holds equipment, so the hand-back is not forgotten. */
async function notifyAssetsStillHeld(companyId: string, employeeId: string, name: string, actor: AccessClaims) {
  const held = await listAssetsHeldBy(companyId, employeeId);
  if (held.length === 0) return;
  await notifyPermissionHolders(
    companyId,
    "asset:update",
    actor.employeeId ?? null,
    {
      title: "พนักงานที่พ้นสภาพยังถือทรัพย์สินอยู่",
      body: `${name} ยังถือ ${held.length} รายการ: ${held.map((a) => a.name).slice(0, 3).join(" ")}${held.length > 3 ? " …" : ""}`,
      category: "asset",
      link: `/employees/${employeeId}`,
    },
    actor.sub,
  );
}

/** "emp0001" and "EMP0001" are the same code to a person; the database only refuses an exact repeat. Removed rows count too (their code stays taken). */
async function assertEmployeeCodeFree(companyId: string, code: string, exceptId?: string) {
  const clash = await prisma.employee.findFirst({
    where: { companyId, employeeCode: { equals: code, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { employeeCode: true },
  });
  if (clash) throw BadRequest(`รหัสพนักงาน “${clash.employeeCode}” มีคนใช้แล้ว (ตัวพิมพ์เล็กใหญ่ต่างกันก็นับว่าซ้ำ) ใช้รหัสอื่น`);
}

export async function createEmployee(
  companyId: string,
  input: EmployeeCreateInput,
  actor: AccessClaims,
  meta?: { ip?: string; userAgent?: string },
): Promise<EmployeeDetail> {
  await assertValidOrgRefs(companyId, null, input);
  await assertEmployeeCodeFree(companyId, input.employeeCode);
  // One-branch company: the branch field is hidden, so a new employee gets the only branch here (form, import, API alike).
  const branchId = input.branchId || (await soleBranchId(companyId)) || undefined;
  const createdRow = await prisma.employee.create({
    data: {
      ...toDecimalFields({ ...input, branchId }),
      companyId,
      createdById: actor.sub,
      updatedById: actor.sub,
    },
    select: detailSelect,
  });
  // A new employee has no login yet; HR makes the link afterwards.
  const created: EmployeeDetail = { ...createdRow, account: await accountSummaryOf(createdRow.userId) };

  await writeAudit({
    companyId,
    actorUserId: actor.sub,
    action: "employee.create",
    entity: "Employee",
    entityId: created.id,
    after: { employeeCode: created.employeeCode, name: displayName(created) },
    ...meta,
  });

  return created;
}

/**
 * What goes into the audit row for an edit: the names of every field that was sent, plus the values of the
 * non-sensitive ones (status, type, org links). Pay, national ID, bank, tax and the photo are named only,
 * never copied (the photo alone can be megabytes and the audit list returns every payload).
 */
const AUDIT_VALUE_KEYS = [
  "status",
  "employmentType",
  "compensationType",
  "branchId",
  "departmentId",
  "positionId",
  "managerId",
  "costCenterId",
  "approvalDelegatedToHr",
] as const;

function auditAfter(input: EmployeeUpdateInput) {
  const values: Record<string, unknown> = {};
  for (const k of AUDIT_VALUE_KEYS) if (input[k] !== undefined) values[k] = input[k];
  return { fields: Object.keys(input), ...values };
}

export async function updateEmployee(
  companyId: string,
  id: string,
  input: EmployeeUpdateInput,
  actor: AccessClaims,
  meta?: { ip?: string; userAgent?: string },
): Promise<EmployeeDetail> {
  const existing = await prisma.employee.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, status: true, userId: true },
  });
  if (!existing) throw NotFound("ไม่พบพนักงาน");

  await assertValidOrgRefs(companyId, id, input);
  if (input.employeeCode) await assertEmployeeCodeFree(companyId, input.employeeCode, id);
  // Switching a login off through the status needs the same privilege check as the account screens.
  const INACTIVE_STATUSES = new Set(["TERMINATED", "RESIGNED", "SUSPENDED"]);
  const disablesLogin =
    !!existing.userId && !!input.status && input.status !== existing.status && INACTIVE_STATUSES.has(input.status);
  if (disablesLogin) await assertCanDisableLogin(actor, existing.userId!);

  const updatedRow = await prisma.employee.update({
    where: { id },
    data: { ...toUpdateData(input), updatedById: actor.sub },
    select: detailSelect,
  });
  const updated: EmployeeDetail = { ...updatedRow, account: await accountSummaryOf(updatedRow.userId) };
  // Department, code, name or status changes show up in the dashboard watch list.
  refreshAttendanceWatch(companyId);

  // Employment status drives system access: leaving employment must revoke
  // login immediately, and reinstating it must restore access — not leave
  // the account silently disabled or, worse, silently still active.
  if (existing.userId && input.status && input.status !== existing.status) {
    if (INACTIVE_STATUSES.has(input.status)) {
      await prisma.user.update({ where: { id: existing.userId }, data: { status: "DISABLED" } });
      await revokeAllForUser(existing.userId);
    } else if (INACTIVE_STATUSES.has(existing.status)) {
      await prisma.user.update({ where: { id: existing.userId }, data: { status: "ACTIVE" } });
    }
  }

  // Assets are not reclaimed automatically (HR decides what is returned and
  // when) — but a leaver still holding equipment used to go unnoticed, since
  // nothing linked the asset register to employment status. Tell whoever
  // manages assets so the hand-back doesn't depend on someone remembering.
  if (input.status && input.status !== existing.status && (input.status === "RESIGNED" || input.status === "TERMINATED")) {
    await notifyAssetsStillHeld(companyId, id, displayName(updated), actor);
  }

  await writeAudit({
    companyId,
    actorUserId: actor.sub,
    action: "employee.update",
    entity: "Employee",
    entityId: id,
    after: auditAfter(input),
    ...meta,
  });

  return updated;
}

export async function softDeleteEmployee(
  companyId: string,
  id: string,
  actor: AccessClaims,
  meta?: { ip?: string; userAgent?: string },
): Promise<void> {
  const existing = await prisma.employee.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, employeeCode: true, userId: true, firstName: true, lastName: true, nickname: true },
  });
  if (!existing) throw NotFound("ไม่พบพนักงาน");
  // Deleting the record also switches the login off, so apply the same self / higher-privilege guard.
  if (existing.userId) await assertCanDisableLogin(actor, existing.userId);

  await prisma.employee.update({
    where: { id },
    data: { deletedAt: new Date(), updatedById: actor.sub },
  });
  refreshAttendanceWatch(companyId);

  // A terminated/removed employee must lose system access immediately —
  // disable the linked login account and kill any active sessions, don't
  // just leave the Employee row soft-deleted while the User stays live.
  if (existing.userId) {
    await prisma.user.update({
      where: { id: existing.userId },
      data: { status: "DISABLED" },
    });
    await revokeAllForUser(existing.userId);
  }

  // Removing a person who still holds equipment used to leave the asset marked "borrowed" with nobody told.
  await notifyAssetsStillHeld(companyId, id, displayName(existing), actor);

  await writeAudit({
    companyId,
    actorUserId: actor.sub,
    action: "employee.delete",
    entity: "Employee",
    entityId: id,
    before: { employeeCode: existing.employeeCode },
    ...meta,
  });
}
