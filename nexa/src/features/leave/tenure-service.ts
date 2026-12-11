import { displayName } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest } from "@/lib/api/errors";
import { bangkokParts } from "@/lib/datetime";
import {
  TENURE_RULE_FROM_YEAR,
  annualDaysByTenure,
  asOfForYear,
  completedYears,
  nextTenureChange,
  planTenureRow,
  type TenureSkip,
} from "./tenure-rule";

type Meta = { ip?: string; userAgent?: string };

/** `setEntitlement` writes this: HR typed the number by hand, so the rule leaves it alone. */
export const MANUAL_ENTITLEMENT_ACTION = "leave.entitlement_set";
/** One row changed by the rule. */
export const TENURE_ENTITLEMENT_ACTION = "leave.entitlement_tenure";
/** One confirmed run. The daily job only runs after HR has confirmed once. */
export const TENURE_APPLY_ACTION = "leave.tenure_apply";

export const TENURE_YEAR_MESSAGE = `กติกานี้ใช้กับปี ${TENURE_RULE_FROM_YEAR + 543} เป็นต้นไป ปีก่อนหน้านั้นใช้สิทธิ์ที่ HR ตั้งไว้`;

const entityIdOf = (employeeId: string, year: number) => `${employeeId}:${year}:ANNUAL`;

/** People whose annual number for `year` HR set by hand (read from the audit log). */
async function auditedEmployeeIds(companyId: string, year: number, action: string): Promise<Set<string>> {
  const rows = await prisma.auditLog.findMany({
    where: { companyId, action, entity: "LeaveBalance", entityId: { endsWith: `:${year}:ANNUAL` } },
    select: { entityId: true },
  });
  return new Set(rows.map((r) => (r.entityId ?? "").split(":")[0]).filter(Boolean));
}

export const manualEmployeeIds = (companyId: string, year: number) => auditedEmployeeIds(companyId, year, MANUAL_ENTITLEMENT_ACTION);
export const tenureEmployeeIds = (companyId: string, year: number) => auditedEmployeeIds(companyId, year, TENURE_ENTITLEMENT_ACTION);

export interface TenurePlan {
  year: number;
  /** The date the year was judged on (YYYY-MM-DD). */
  asOf: string;
  /** DryRun report: nothing is written until the plan is applied. */
  rows_in: number;
  matched: number;
  to_insert: number;
  to_update: number;
  unchanged: number;
  skipped: Record<TenureSkip, number>;
  null_count: number;
  duplicate_count: number;
  /** People (rows made, raised or already right) per annual-leave days. */
  byDays: Record<string, number>;
  /** Rows to make for people who had an annual row last year: carry-over comes from the year set-up, so do that first. */
  previous_year_rows_without_new: number;
  no_hire_date_people: { code: string; name: string }[];
  below_used_people: { code: string; name: string }[];
  sample_diff: { code: string; name: string; from: number | null; to: number }[];
}

interface PlannedChange {
  employeeId: string;
  code: string;
  kind: "create" | "update";
  from: number | null;
  total: number;
  base: number;
  hasPreviousRow: boolean;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function plan(companyId: string, year: number, today: Date) {
  if (!Number.isInteger(year) || year < TENURE_RULE_FROM_YEAR) throw BadRequest(TENURE_YEAR_MESSAGE);
  // Judge on the Bangkok calendar day, not the UTC day (before 07:00 in Bangkok the UTC day is still yesterday).
  const asOf = asOfForYear(year, bangkokParts(today).dateUTC);

  // Sequential reads only (Prisma pool limit 1).
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, status: { in: ["ACTIVE", "ON_LEAVE"] } },
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, compensationType: true, hireDate: true },
    orderBy: { employeeCode: "asc" },
  });
  const rows = await prisma.leaveBalance.findMany({
    where: { companyId, year, type: "ANNUAL" },
    select: { employeeId: true, totalDays: true, usedDays: true, carriedDays: true },
  });
  const previousRows = await prisma.leaveBalance.findMany({ where: { companyId, year: year - 1, type: "ANNUAL" }, select: { employeeId: true } });
  const manual = await manualEmployeeIds(companyId, year);

  const rowOf = new Map(rows.map((r) => [r.employeeId, r]));
  const hadPrevious = new Set(previousRows.map((r) => r.employeeId));
  const skipped: Record<TenureSkip, number> = { before_rule_year: 0, daily: 0, manual: 0, no_hire_date: 0, below_used: 0 };
  const byDays: Record<string, number> = {};
  const noHire: TenurePlan["no_hire_date_people"] = [];
  const belowUsed: TenurePlan["below_used_people"] = [];
  const sample: TenurePlan["sample_diff"] = [];
  const changes: PlannedChange[] = [];
  let unchanged = 0;

  for (const e of employees) {
    const row = rowOf.get(e.id) ?? null;
    // Compare Bangkok calendar dates: the stored instant may be Bangkok midnight (the day before in UTC).
    const hire = e.hireDate ? bangkokParts(e.hireDate).dateUTC : null;
    const action = planTenureRow({ year, asOf, hireDate: hire, isDaily: e.compensationType === "DAILY", manual: manual.has(e.id), row });
    const person = { code: e.employeeCode, name: displayName(e) };
    if (action.kind === "skip") {
      skipped[action.reason]++;
      if (action.reason === "no_hire_date" && noHire.length < 20) noHire.push(person);
      if (action.reason === "below_used" && belowUsed.length < 20) belowUsed.push(person);
      continue;
    }
    byDays[String(action.base)] = (byDays[String(action.base)] ?? 0) + 1;
    if (action.kind === "same") {
      unchanged++;
      continue;
    }
    changes.push({
      employeeId: e.id,
      code: e.employeeCode,
      kind: action.kind,
      from: action.kind === "update" ? action.from : null,
      total: action.total,
      base: action.base,
      hasPreviousRow: hadPrevious.has(e.id),
    });
    if (sample.length < 8) sample.push({ ...person, from: action.kind === "update" ? action.from : null, to: action.total });
  }

  const report: TenurePlan = {
    year,
    asOf: ymd(asOf),
    rows_in: rows.length,
    matched: employees.length,
    to_insert: changes.filter((c) => c.kind === "create").length,
    to_update: changes.filter((c) => c.kind === "update").length,
    unchanged,
    skipped,
    null_count: skipped.no_hire_date,
    duplicate_count: 0,
    byDays,
    previous_year_rows_without_new: changes.filter((c) => c.kind === "create" && c.hasPreviousRow).length,
    no_hire_date_people: noHire,
    below_used_people: belowUsed,
    sample_diff: sample,
  };
  return { report, changes };
}

/** DryRun: what the rule would change for `year`. Reads only. */
export async function previewTenureEntitlements(companyId: string, year: number, today = new Date()) {
  return (await plan(companyId, year, today)).report;
}

/**
 * Writes the plan. `expectedChanges` is the count HR saw in the preview: if the data changed since, nothing is written.
 * `createOnlyWithoutPreviousRow` is for the daily job: someone who had an annual row last year gets this year's row from
 * the year set-up (which can carry days over), so the job does not make it first.
 */
export async function applyTenureEntitlements(
  companyId: string,
  actorUserId: string | null,
  input: { year: number; expectedChanges?: number; createOnlyWithoutPreviousRow?: boolean },
  meta?: Meta,
  today = new Date(),
) {
  const { report, changes: planned } = await plan(companyId, input.year, today);
  const changes = input.createOnlyWithoutPreviousRow ? planned.filter((c) => c.kind === "update" || !c.hasPreviousRow) : planned;
  if (input.expectedChanges !== undefined && report.to_insert + report.to_update !== input.expectedChanges) {
    throw BadRequest(
      `ข้อมูลเปลี่ยนหลังดูตัวอย่าง (ตัวอย่างบอก ${input.expectedChanges} แถว ตอนนี้จะเขียน ${report.to_insert + report.to_update} แถว) กด ดูตัวอย่าง อีกครั้ง`,
    );
  }

  let inserted = 0;
  let updated = 0;
  for (const c of changes) {
    let done = false;
    if (c.kind === "create") {
      const res = await prisma.leaveBalance.createMany({
        data: [{ companyId, employeeId: c.employeeId, year: input.year, type: "ANNUAL", totalDays: c.total, usedDays: 0, totalHours: 0, usedHours: 0 }],
        skipDuplicates: true,
      });
      done = res.count > 0;
      if (done) inserted++;
    } else {
      // Only when nobody changed the number since it was read.
      const res = await prisma.leaveBalance.updateMany({
        where: { employeeId: c.employeeId, year: input.year, type: "ANNUAL", totalDays: c.from ?? undefined },
        data: { totalDays: c.total },
      });
      done = res.count > 0;
      if (done) updated++;
    }
    if (!done) continue;
    await writeAudit({
      companyId,
      actorUserId,
      action: TENURE_ENTITLEMENT_ACTION,
      entity: "LeaveBalance",
      entityId: entityIdOf(c.employeeId, input.year),
      before: c.from === null ? null : { totalDays: c.from },
      after: { totalDays: c.total, baseDays: c.base },
      ...meta,
    });
  }
  // The daily job leaves no entry on a quiet day.
  if (actorUserId === null && inserted + updated === 0) return { inserted, updated, report };
  await writeAudit({
    companyId,
    actorUserId,
    action: TENURE_APPLY_ACTION,
    entity: "LeaveBalance",
    entityId: String(input.year),
    after: { year: input.year, asOf: report.asOf, inserted, updated, auto: actorUserId === null },
    ...meta,
  });
  return { inserted, updated, report };
}

/**
 * Daily job (Vercel Cron): once HR has confirmed the rule, raise each person's annual row on their anniversary.
 * Nothing runs before HR's first confirmation.
 */
export async function runTenureJobs(now = new Date()) {
  const year = bangkokParts(now).year;
  const out = { year, companies: 0, skipped_not_confirmed: 0, inserted: 0, updated: 0 };
  if (year < TENURE_RULE_FROM_YEAR) return out;
  const companies = await prisma.company.findMany({ where: { deletedAt: null }, select: { id: true } });
  for (const co of companies) {
    out.companies++;
    const confirmed = await prisma.auditLog.findFirst({
      where: { companyId: co.id, action: TENURE_APPLY_ACTION, entity: "LeaveBalance", actorUserId: { not: null } },
      select: { id: true },
    });
    if (!confirmed) {
      out.skipped_not_confirmed++;
      continue;
    }
    const r = await applyTenureEntitlements(co.id, null, { year, createOnlyWithoutPreviousRow: true }, undefined, now);
    out.inserted += r.inserted;
    out.updated += r.updated;
  }
  return out;
}

export type TenureNote =
  | { source: "manual" }
  | { source: "tenure"; years: number; days: number; nextDate: string | null; nextYears: number | null; nextDays: number | null };

/**
 * What the leave page says about where a person's annual number comes from. Null when the rule does not apply
 * (before 2027, daily wage, no hire date), so the card shows nothing extra.
 */
export async function tenureNoteFor(companyId: string, employeeId: string, year: number, today = new Date()): Promise<TenureNote | null> {
  if (year < TENURE_RULE_FROM_YEAR) return null;
  const emp = await prisma.employee.findFirst({ where: { id: employeeId, companyId }, select: { hireDate: true, compensationType: true } });
  if (!emp?.hireDate || emp.compensationType === "DAILY") return null;
  const manual = await prisma.auditLog.findFirst({
    where: { companyId, action: MANUAL_ENTITLEMENT_ACTION, entity: "LeaveBalance", entityId: entityIdOf(employeeId, year) },
    select: { id: true },
  });
  if (manual) return { source: "manual" };
  // Say "by years of service" only for a row the rule itself wrote; otherwise the card would claim a number it does not show.
  const byRule = await prisma.auditLog.findFirst({
    where: { companyId, action: TENURE_ENTITLEMENT_ACTION, entity: "LeaveBalance", entityId: entityIdOf(employeeId, year) },
    select: { id: true },
  });
  if (!byRule) return null;
  const hire = bangkokParts(emp.hireDate).dateUTC;
  const asOf = asOfForYear(year, bangkokParts(today).dateUTC);
  const days = annualDaysByTenure(hire, asOf);
  if (days === null) return null;
  const next = nextTenureChange(hire, asOf);
  return {
    source: "tenure",
    years: Math.max(0, completedYears(hire, asOf)),
    days,
    nextDate: next ? ymd(next.date) : null,
    nextYears: next?.years ?? null,
    nextDays: next?.days ?? null,
  };
}
