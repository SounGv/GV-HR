import { displayName } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest } from "@/lib/api/errors";
import type { AccessClaims } from "@/lib/auth/jwt";
import { bangkokParts } from "@/lib/datetime";
import { NOT_CONFIGURED_MESSAGE, planPerson, serviceInYear, yearsProblem, type DefaultQuota, type NewBalance } from "./year-rollover";
import { getCompanyLeaveHourQuota, getCompanyLeaveQuota, isCompanyLeaveQuotaConfigured } from "./service";

type Meta = { ip?: string; userAgent?: string };

export interface RolloverPlan {
  fromYear: number;
  toYear: number;
  carryAnnualCap: number;
  /** DryRun report: nothing is written until the plan is applied. */
  /** Source-year rows read (all employees). */
  rows_in: number;
  /** Employees still employed (ACTIVE or ON_LEAVE), with or without a source-year row. */
  matched: number;
  to_insert: number;
  to_update: number;
  /**
   * Of `to_insert`, annual rows made from the company default (no annual row in the source year, worked the whole
   * year, carry above 0). Sick and personal leave are never made from the default.
   */
  from_default: number;
  /**
   * The company default (days); `configured` false = HR never set one, the system fallback is used, and create is
   * refused until HR sets สิทธิ์ลาต่อปี in ข้อมูลบริษัท.
   */
  defaults: { ANNUAL: number; SICK: number; PERSONAL: number; configured: boolean };
  /** People (one per person, annual leave only) unless noted as rows. */
  skipped: {
    /** Rows. */
    already_exists: number;
    /** Rows. */
    inactive_employee: number;
    daily_wage_no_row: number;
    /** No hire date: cannot tell whether they worked the whole source year, so no carry from the default. */
    hire_date_unknown: number;
    /** Hired after 1 Jan of the source year: no carry from the default. */
    hired_during_year: number;
  };
  /** Up to 10 of the people with no hire date, so HR can fill it in and preview again. */
  hire_date_unknown_people: { code: string; name: string }[];
  null_count: number;
  duplicate_count: number;
  carriedDays: number;
  byType: Record<string, number>;
  sample_diff: { code: string; name: string; type: string; fromTotal: number; fromUsed: number; toTotal: number; carried: number }[];
}

interface PlannedRow extends NewBalance {
  employeeId: string;
}

async function plan(companyId: string, fromYear: number, toYear: number, carryAnnualCap: number) {
  const problem = yearsProblem(fromYear, toYear);
  if (problem) throw BadRequest(problem);
  if (!(carryAnnualCap >= 0 && carryAnnualCap <= 60)) throw BadRequest("ใส่จำนวนวันที่ยกยอดได้ตั้งแต่ 0 ถึง 60");

  // Everyone still employed, whether or not they have a row in the source year: rows are only made on the first
  // approval or an HR edit, so someone who never took annual leave has none and must still get the carry-over.
  // Sequential reads only (Prisma pool limit 1).
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, status: { in: ["ACTIVE", "ON_LEAVE"] } },
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, compensationType: true, hireDate: true },
    orderBy: { employeeCode: "asc" },
  });
  const fromRows = await prisma.leaveBalance.findMany({
    where: { companyId, year: fromYear },
    select: { employeeId: true, type: true, totalDays: true, usedDays: true, totalHours: true, carriedDays: true },
  });
  const toRows = await prisma.leaveBalance.findMany({ where: { companyId, year: toYear }, select: { employeeId: true, type: true } });
  const dayQuota = await getCompanyLeaveQuota(companyId);
  const hourQuota = await getCompanyLeaveHourQuota(companyId);
  const quotaConfigured = await isCompanyLeaveQuotaConfigured(companyId);
  // The same default getBalancesFor shows for a type with no row (daily-wage staff: none, handled in planPerson).
  const defaults: DefaultQuota = {
    days: { ANNUAL: dayQuota.ANNUAL ?? 0, SICK: dayQuota.SICK ?? 0, PERSONAL: dayQuota.PERSONAL ?? 0 },
    hours: { SICK: hourQuota.SICK ?? 0, PERSONAL: hourQuota.PERSONAL ?? 0 },
  };

  const activeIds = new Set(employees.map((e) => e.id));
  const prevByEmployee = new Map<string, typeof fromRows>();
  let inactive = 0;
  for (const r of fromRows) {
    if (!activeIds.has(r.employeeId)) {
      inactive++;
      continue;
    }
    prevByEmployee.set(r.employeeId, [...(prevByEmployee.get(r.employeeId) ?? []), r]);
  }
  const existingByEmployee = new Map<string, Set<string>>();
  for (const b of toRows) existingByEmployee.set(b.employeeId, (existingByEmployee.get(b.employeeId) ?? new Set()).add(b.type));

  const rows: PlannedRow[] = [];
  let alreadyExists = 0;
  let dailyNoRow = 0;
  let hireDateUnknown = 0;
  let hiredDuringYear = 0;
  let fromDefault = 0;
  const unknownPeople: RolloverPlan["hire_date_unknown_people"] = [];
  const sample: RolloverPlan["sample_diff"] = [];
  for (const e of employees) {
    const p = planPerson(
      prevByEmployee.get(e.id) ?? [],
      e.compensationType === "DAILY" ? null : defaults,
      carryAnnualCap,
      existingByEmployee.get(e.id) ?? new Set(),
      // Compare Bangkok calendar dates: the stored instant may be Bangkok midnight (the day before in UTC).
      serviceInYear(e.hireDate ? bangkokParts(e.hireDate).dateUTC : null, fromYear),
    );
    alreadyExists += p.alreadyExists;
    dailyNoRow += p.dailyNoRow;
    hireDateUnknown += p.hireDateUnknown;
    hiredDuringYear += p.hiredDuringYear;
    if (p.hireDateUnknown > 0 && unknownPeople.length < 10) unknownPeople.push({ code: e.employeeCode, name: displayName(e) });
    for (const nb of p.create) {
      rows.push({ employeeId: e.id, type: nb.type, totalDays: nb.totalDays, totalHours: nb.totalHours, carried: nb.carried });
      if (nb.fromDefault) fromDefault++;
      if (sample.length < 8 && (nb.carried > 0 || sample.length < 5)) {
        sample.push({
          code: e.employeeCode,
          name: displayName(e),
          type: nb.type,
          fromTotal: nb.from.totalDays,
          fromUsed: nb.from.usedDays,
          toTotal: nb.totalDays,
          carried: nb.carried,
        });
      }
    }
  }

  const byType: Record<string, number> = {};
  for (const r of rows) byType[r.type] = (byType[r.type] ?? 0) + 1;

  const report: RolloverPlan = {
    fromYear,
    toYear,
    carryAnnualCap,
    rows_in: fromRows.length,
    matched: employees.length,
    to_insert: rows.length,
    to_update: 0,
    from_default: fromDefault,
    defaults: { ...defaults.days, configured: quotaConfigured },
    skipped: {
      already_exists: alreadyExists,
      inactive_employee: inactive,
      daily_wage_no_row: dailyNoRow,
      hire_date_unknown: hireDateUnknown,
      hired_during_year: hiredDuringYear,
    },
    hire_date_unknown_people: unknownPeople,
    null_count: 0,
    duplicate_count: 0,
    carriedDays: Math.round(rows.reduce((s, r) => s + r.carried, 0) * 10) / 10,
    byType,
    sample_diff: sample,
  };
  return { report, rows };
}

/** DryRun: what setting up `toYear` from `fromYear` would create. Reads only. */
export async function previewRollover(companyId: string, fromYear: number, toYear: number, carryAnnualCap: number) {
  return (await plan(companyId, fromYear, toYear, carryAnnualCap)).report;
}

/**
 * Creates the new year's rows (never touches an existing row, so running it twice is harmless).
 * `expectedInsert` is the count HR saw in the preview: if the data changed since, nothing is written.
 */
export async function applyRollover(
  companyId: string,
  session: AccessClaims,
  input: { fromYear: number; toYear: number; carryAnnualCap: number; expectedInsert: number },
  meta?: Meta,
) {
  const { report, rows } = await plan(companyId, input.fromYear, input.toYear, input.carryAnnualCap);
  // The plan would use the system fallback instead of the company's own numbers: HR sets them first.
  if (!report.defaults.configured) throw BadRequest(NOT_CONFIGURED_MESSAGE);
  if (report.to_insert !== input.expectedInsert) {
    throw BadRequest(`ข้อมูลเปลี่ยนหลังดูตัวอย่าง (ตัวอย่างบอก ${input.expectedInsert} แถว ตอนนี้จะสร้าง ${report.to_insert} แถว) กด ดูตัวอย่างก่อนสร้าง อีกครั้ง`);
  }
  if (rows.length === 0) return { inserted: 0, report };

  let inserted = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const res = await prisma.leaveBalance.createMany({
      data: chunk.map((r) => ({
        companyId,
        employeeId: r.employeeId,
        year: input.toYear,
        type: r.type,
        totalDays: r.totalDays,
        carriedDays: r.carried,
        usedDays: 0,
        totalHours: r.totalHours,
        usedHours: 0,
      })),
      skipDuplicates: true,
    });
    inserted += res.count;
  }
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "leave.year_rollover",
    entity: "LeaveBalance",
    entityId: String(input.toYear),
    after: { fromYear: input.fromYear, toYear: input.toYear, carryAnnualCap: input.carryAnnualCap, inserted },
    ...meta,
  });
  return { inserted, report };
}
