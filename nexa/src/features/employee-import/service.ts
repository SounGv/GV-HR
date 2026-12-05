import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest } from "@/lib/api/errors";
import { can } from "@/lib/auth/rbac";
import { onlyBranchId } from "@/lib/branch-mode";
import type { SessionUser } from "@/lib/auth/session";
import { importRowSchema, type ImportSummary } from "./schema";

type Meta = { ip?: string; userAgent?: string };

const norm = (s: string) => s.trim().toLowerCase();

/** Row number shown in errors: the spreadsheet row the client sent (`_row`), else the position in the posted list. */
function sheetRow(raw: Record<string, unknown>, index: number) {
  const n = raw._row;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : index + 1;
}

export async function importEmployees(
  companyId: string,
  rawRows: Record<string, unknown>[],
  session: SessionUser,
  meta?: Meta,
): Promise<ImportSummary> {
  // Sequential, not Promise.all — connection_limit=1.
  const depts = await prisma.department.findMany({ where: { companyId, deletedAt: null }, select: { id: true, name: true } });
  const positions = await prisma.position.findMany({ where: { companyId, deletedAt: null }, select: { id: true, title: true } });
  // Includes soft-deleted rows too — employeeCode uniqueness is enforced
  // at the DB level across ALL rows regardless of deletedAt (see below).
  const allEmployees = await prisma.employee.findMany({ where: { companyId }, select: { id: true, employeeCode: true, deletedAt: true, managerId: true } });
  const branches = await prisma.branch.findMany({ where: { companyId, deletedAt: null }, select: { id: true, name: true } });
  const costCenters = await prisma.costCenter.findMany({ where: { companyId, deletedAt: null }, select: { id: true, name: true } });
  const deptMap = new Map(depts.map((d) => [norm(d.name), d.id]));
  const posMap = new Map(positions.map((p) => [norm(p.title), p.id]));
  const branchMap = new Map(branches.map((b) => [norm(b.name), b.id]));
  const soleBranchId = onlyBranchId(branches);
  const costCenterMap = new Map(costCenters.map((c) => [norm(c.name), c.id]));
  const codeMap = new Map(allEmployees.filter((e) => !e.deletedAt).map((e) => [e.employeeCode, e.id]));
  // employeeCode is only unique per (companyId, employeeCode) at the DB
  // level, not scoped by deletedAt — a code that already belongs to a
  // soft-deleted employee would otherwise pass this map's "not existing"
  // check, attempt tx.employee.create(), throw P2002 mid-loop, and roll back
  // every row already applied earlier in the same import batch.
  const takenBySoftDeleted = new Set(allEmployees.filter((e) => e.deletedAt).map((e) => e.employeeCode));
  const existingCodeByLower = new Map(allEmployees.map((e) => [e.employeeCode.toLowerCase(), e.employeeCode]));

  const errors: ImportSummary["errors"] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  const valid: { row: import("./schema").ImportRow; index: number }[] = [];

  rawRows.forEach((raw, i) => {
    const parsed = importRowSchema.safeParse(raw);
    if (!parsed.success) {
      errors.push({
        row: sheetRow(raw, i),
        code: String(raw.employeeCode ?? "-"),
        message: parsed.error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง",
      });
      return;
    }
    const r = parsed.data;
    // "emp0001" and "EMP0001" are the same code to a person, in the file and against people already in the system.
    const lower = r.employeeCode.toLowerCase();
    if (seen.has(lower)) {
      errors.push({ row: sheetRow(raw, i), code: r.employeeCode, message: "รหัสพนักงานซ้ำในไฟล์ (ตัวพิมพ์เล็กใหญ่ต่างกันก็นับว่าซ้ำ)" });
      return;
    }
    const sameLetters = existingCodeByLower.get(lower);
    if (sameLetters && sameLetters !== r.employeeCode) {
      errors.push({ row: sheetRow(raw, i), code: r.employeeCode, message: `ซ้ำกับรหัส ${sameLetters} ที่มีอยู่แล้ว (ต่างกันแค่ตัวพิมพ์เล็กใหญ่) ใช้รหัสให้ตรงกัน` });
      return;
    }
    seen.add(lower);
    valid.push({ row: r, index: sheetRow(raw, i) });
  });

  let created = 0;
  let updated = 0;
  // The route only requires `employee:create` — without this, a role granted
  // just that permission could bulk-overwrite existing employees' salary/
  // contact data via a CSV row whose employeeCode matches someone already in
  // the system, despite being correctly blocked from that via a direct
  // PATCH /api/employees/[id] (which requires `employee:update`).
  const canUpdate = can(session.perms, "employee:update");

  // Managers are linked after every row is saved, so a manager listed in the
  // same file (or created by it) resolves just like one already in the system.
  const idByCode = new Map(codeMap);
  const pendingManagers: { code: string; managerCode: string }[] = [];
  // Who reports to whom, kept in memory and updated as links are made, so the loop check needs no query per step.
  const managerOf = new Map<string, string | null>(allEmployees.map((e) => [e.id, e.managerId]));

  // One update/create per row on a single connection: the 5 s default would roll everything back on a big file.
  const txOptions = { maxWait: 10_000, timeout: Math.min(55_000, 15_000 + valid.length * 40) };
  try {
    await prisma.$transaction(async (tx) => {
      for (const { row: r, index } of valid) {
        if (codeMap.has(r.employeeCode) && !canUpdate) {
          errors.push({ row: index, code: r.employeeCode, message: "มีพนักงานรหัสนี้อยู่แล้ว และคุณไม่มีสิทธิ์แก้ไขข้อมูลพนักงาน" });
          continue;
        }
        if (!codeMap.has(r.employeeCode) && takenBySoftDeleted.has(r.employeeCode)) {
          errors.push({ row: index, code: r.employeeCode, message: "รหัสพนักงานนี้เคยใช้กับพนักงานที่ลบไปแล้ว ใช้รหัสอื่น" });
          continue;
        }
        const lookup = (label: string, value: string | null | undefined, map: Map<string, string>) => {
          if (!value) return undefined;
          const id = map.get(norm(value));
          if (!id) warnings.push(`${r.employeeCode}: ไม่พบ${label} “${value}” (ข้ามการผูก${label})`);
          return id;
        };
        const departmentId = lookup("แผนก", r.department, deptMap);
        const positionId = lookup("ตำแหน่ง", r.position, posMap);
        const branchId = lookup("สาขา", r.branch, branchMap);
        const costCenterId = lookup("ศูนย์ต้นทุน", r.costCenter, costCenterMap);

        // A blank cell (or a name that doesn't match) means "leave this alone" —
        // it used to overwrite the saved value with null, so re-importing a
        // partial sheet silently wiped existing departments, positions and contacts.
        const provided = {
          firstName: r.firstName,
          ...(r.lastName ? { lastName: r.lastName } : {}),
          ...(r.nickname != null ? { nickname: r.nickname } : {}),
          ...(r.email != null ? { email: r.email } : {}),
          ...(r.phone != null ? { phone: r.phone } : {}),
          ...(departmentId ? { departmentId } : {}),
          ...(positionId ? { positionId } : {}),
          ...(branchId ? { branchId } : {}),
          ...(costCenterId ? { costCenterId } : {}),
          // hireDate / probationEndDate drive medical-benefit and loan eligibility.
          ...(r.hireDate ? { hireDate: r.hireDate } : {}),
          ...(r.probationEndDate ? { probationEndDate: r.probationEndDate } : {}),
          ...(r.baseSalary != null ? { baseSalary: new Prisma.Decimal(r.baseSalary) } : {}),
          updatedById: session.sub,
        };

        const existingId = codeMap.get(r.employeeCode);
        if (existingId) {
          await tx.employee.update({ where: { id: existingId }, data: provided });
          updated++;
        } else {
          // A new person with no branch in the file gets the company's only branch, like the add-employee form
          // (single-branch mode, lib/branch-mode.ts), so they clock in within the same area as everyone else.
          // Rows that update someone already in the system are never given a branch this way.
          const defaultBranch = !branchId && soleBranchId ? { branchId: soleBranchId } : {};
          const createdRow = await tx.employee.create({
            data: { companyId, employeeCode: r.employeeCode, lastName: "", ...provided, ...defaultBranch, createdById: session.sub },
            select: { id: true },
          });
          idByCode.set(r.employeeCode, createdRow.id);
          managerOf.set(createdRow.id, null);
          created++;
        }
        if (r.managerCode) pendingManagers.push({ code: r.employeeCode, managerCode: r.managerCode });
      }

      for (const { code, managerCode } of pendingManagers) {
        const employeeId = idByCode.get(code);
        const managerId = idByCode.get(managerCode);
        if (!employeeId) continue;
        if (managerCode === code) {
          warnings.push(`${code}: หัวหน้าเป็นคนเดียวกับพนักงาน (ข้ามการผูกหัวหน้า)`);
        } else if (!managerId) {
          warnings.push(`${code}: ไม่พบรหัสหัวหน้า “${managerCode}” (ข้ามการผูกหัวหน้า)`);
        } else {
          // Same rule as the edit page: the new manager must not report (directly or further up) to this person.
          // Walk up from the manager through the links known so far (those made earlier in this loop included).
          let loops = false;
          let cursor: string | null = managerId;
          for (let guard = 0; cursor && guard < 50; guard++) {
            if (cursor === employeeId) {
              loops = true;
              break;
            }
            cursor = managerOf.get(cursor) ?? null;
          }
          if (loops) warnings.push(`${code}: หัวหน้า “${managerCode}” อยู่ใต้พนักงานคนนี้ ตั้งแล้วจะวนกันเอง (ข้ามการผูกหัวหน้า)`);
          else {
            await tx.employee.update({ where: { id: employeeId }, data: { managerId } });
            managerOf.set(employeeId, managerId);
          }
        }
      }
    }, txOptions);
  } catch (err) {
    // P2028 = the transaction ran out of time; nothing was saved.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2028") {
      throw BadRequest("นำเข้าไม่ทัน ระบบยังไม่ได้บันทึกแถวใดเลย แบ่งไฟล์เป็นชุดละไม่เกิน 500 แถวแล้วลองใหม่");
    }
    throw err;
  }

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "employee.import",
    entity: "Employee",
    after: { created, updated, errors: errors.length },
    ...meta,
  });

  return { created, updated, total: valid.length, errors, warnings };
}
