import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { bangkokParts } from "@/lib/datetime";
import { displayName, formatDate } from "@/lib/format";
import { BadRequest } from "@/lib/api/errors";
import type { AccessClaims } from "@/lib/auth/jwt";
import type { DefaultShiftRow } from "./types";
import type { DefaultShiftSetInput } from "./schema";

type Meta = { ip?: string; userAgent?: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Everyone still working, each with the standing shift in force today (or null = company default),
 * and the date of the next change if one is already scheduled. Active staff only: a person who left
 * no longer needs a shift, and their history is kept so re-hiring does not lose it.
 */
export async function listDefaultShifts(companyId: string): Promise<DefaultShiftRow[]> {
  // Sequential, not Promise.all — connection_limit=1.
  const today = iso(bangkokParts().dateUTC);
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, status: "ACTIVE" },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      lastName: true,
      nickname: true,
      employmentType: true,
      department: { select: { name: true } },
    },
    orderBy: { employeeCode: "asc" },
    take: 2000,
  });
  const history = await prisma.employeeDefaultShift.findMany({
    where: { companyId },
    orderBy: { effectiveFrom: "asc" },
    select: { employeeId: true, templateId: true, saturdayFull: true, effectiveFrom: true },
  });
  const current = new Map<string, (typeof history)[number]>();
  const upcoming = new Map<string, string>();
  for (const h of history) {
    const from = iso(h.effectiveFrom);
    if (from <= today) current.set(h.employeeId, h);
    else if (!upcoming.has(h.employeeId)) upcoming.set(h.employeeId, from);
  }
  return employees.map((e) => {
    const d = current.get(e.id);
    return {
      employeeId: e.id,
      employeeCode: e.employeeCode,
      name: displayName(e),
      department: e.department?.name ?? null,
      employmentType: e.employmentType,
      templateId: d?.templateId ?? null,
      saturdayFull: d?.saturdayFull ?? false,
      effectiveFrom: d ? iso(d.effectiveFrom) : null,
      upcomingFrom: upcoming.get(e.id) ?? null,
    };
  });
}

/**
 * How many people have this shift as their standing shift today, or have it scheduled to start later.
 * A shift in use cannot be deleted: the time calculation would keep using it while the list showed
 * "none". History rows of people who moved on do not count (their old days keep resolving through
 * the soft-deleted shift).
 */
export async function countPeopleOnDefaultShift(companyId: string, templateId: string): Promise<number> {
  // Sequential, not Promise.all — connection_limit=1.
  const today = new Date(iso(bangkokParts().dateUTC));
  const users = await prisma.employeeDefaultShift.findMany({
    where: { companyId, templateId },
    select: { employeeId: true },
    distinct: ["employeeId"],
  });
  if (users.length === 0) return 0;
  const rows = await prisma.employeeDefaultShift.findMany({
    where: { companyId, employeeId: { in: users.map((u) => u.employeeId) } },
    orderBy: { effectiveFrom: "asc" },
    select: { employeeId: true, templateId: true, effectiveFrom: true },
  });
  const inUse = new Set<string>();
  const current = new Map<string, string | null>();
  for (const r of rows) {
    if (r.effectiveFrom <= today) current.set(r.employeeId, r.templateId);
    else if (r.templateId === templateId) inUse.add(r.employeeId); // scheduled to start later
  }
  for (const [employeeId, t] of current) if (t === templateId) inUse.add(employeeId);
  return inUse.size;
}

/**
 * Sets, changes or clears the standing shift for one or many people from `effectiveFrom`
 * (default today). It adds a history row, so days before that date keep the shift they had
 * and reports and pay already computed do not move. One batch = the same change for everyone,
 * at most 100 (the schema caps the list).
 *  - templateId = a uuid: set that shift (each person keeps their Saturday switch unless saturdayFull is given)
 *  - templateId = null: back to the company default from that date
 *  - templateId left out + saturdayFull: change only the Saturday switch, for people who have a shift
 * People whose shift would not change are skipped (no new history row). Every change is audited
 * with before and after per person, and read back before the call reports success.
 */
export async function setDefaultShifts(
  companyId: string,
  session: AccessClaims,
  input: DefaultShiftSetInput,
  meta?: Meta,
) {
  const ids = [...new Set(input.employeeIds)];
  const effectiveFrom = input.effectiveFrom ?? iso(bangkokParts().dateUTC);
  const effectiveDate = new Date(effectiveFrom);

  // A change dated in the past re-prices late and OT for days already reported. Once a payroll month from that
  // date on is closed, those figures are final, so the change is refused (re-open the period first).
  const closed = await prisma.payrollPeriod.findFirst({
    where: { companyId, period: { gte: effectiveFrom.slice(0, 7) } },
    orderBy: { period: "asc" },
    select: { period: true },
  });
  if (closed) {
    throw BadRequest(`งวดเงินเดือน ${formatDate(`${closed.period}-01`)} ปิดแล้ว ตั้งกะประจำที่มีผลตั้งแต่ ${formatDate(effectiveFrom)} ไม่ได้ เลือกวันที่หลังงวดที่ปิด`);
  }

  // Sequential reads, not Promise.all — connection_limit=1.
  const employees = await prisma.employee.findMany({
    where: { id: { in: ids }, companyId, deletedAt: null },
    select: { id: true },
  });
  if (employees.length !== ids.length) throw BadRequest("มีพนักงานที่ไม่พบในระบบ");

  if (input.templateId) {
    const template = await prisma.shiftTemplate.findFirst({
      where: { id: input.templateId, companyId, deletedAt: null },
      select: { id: true },
    });
    if (!template) throw BadRequest("ไม่พบกะการทำงาน");
  }

  const history = await prisma.employeeDefaultShift.findMany({
    where: { companyId, employeeId: { in: ids } },
    orderBy: { effectiveFrom: "asc" },
    select: { employeeId: true, templateId: true, saturdayFull: true, effectiveFrom: true },
  });

  type Plan = { employeeId: string; templateId: string | null; saturdayFull: boolean; before: unknown };
  const plans: Plan[] = [];
  let skipped = 0;
  for (const employeeId of ids) {
    // What applies on that date today: the latest row starting on or before it.
    const cur = history.filter((h) => h.employeeId === employeeId && iso(h.effectiveFrom) <= effectiveFrom).pop();
    const templateId = input.templateId !== undefined ? input.templateId : (cur?.templateId ?? null);
    const saturdayFull = input.saturdayFull ?? cur?.saturdayFull ?? false;
    const unchanged = cur ? cur.templateId === templateId && cur.saturdayFull === saturdayFull : templateId === null;
    if (unchanged || (input.templateId === undefined && !cur?.templateId)) {
      skipped++;
      continue;
    }
    plans.push({ employeeId, templateId, saturdayFull, before: cur ? { templateId: cur.templateId, saturdayFull: cur.saturdayFull, effectiveFrom: iso(cur.effectiveFrom) } : null });
  }

  if (plans.length > 0) {
    await prisma.$transaction(
      plans.map((p) =>
        prisma.employeeDefaultShift.upsert({
          where: { employeeId_effectiveFrom: { employeeId: p.employeeId, effectiveFrom: effectiveDate } },
          create: {
            companyId,
            employeeId: p.employeeId,
            effectiveFrom: effectiveDate,
            templateId: p.templateId,
            saturdayFull: p.saturdayFull,
            createdById: session.sub,
            updatedById: session.sub,
          },
          update: { templateId: p.templateId, saturdayFull: p.saturdayFull, updatedById: session.sub },
        }),
      ),
    );

    // Read-back: what we planned must be what is stored, or the whole call reports failure.
    const stored = await prisma.employeeDefaultShift.findMany({
      where: { companyId, effectiveFrom: effectiveDate, employeeId: { in: plans.map((p) => p.employeeId) } },
      select: { employeeId: true, templateId: true, saturdayFull: true },
    });
    const storedBy = new Map(stored.map((s) => [s.employeeId, s]));
    for (const p of plans) {
      const s = storedBy.get(p.employeeId);
      if (!s || s.templateId !== p.templateId || s.saturdayFull !== p.saturdayFull) throw new Error("บันทึกกะประจำไม่สำเร็จ");
    }

    for (const p of plans) {
      await writeAudit({
        companyId,
        actorUserId: session.sub,
        action: "shift.default.set",
        entity: "EmployeeDefaultShift",
        entityId: p.employeeId,
        before: p.before,
        after: { templateId: p.templateId, saturdayFull: p.saturdayFull, effectiveFrom },
        ...meta,
      });
    }
  }
  return { updated: plans.length, skipped };
}
