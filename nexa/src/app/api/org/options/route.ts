import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { ok, handleApiError } from "@/lib/api/response";
import { suggestNextEmployeeCode, teamScopeFilter } from "@/features/employee/service";
import { avatarPaths } from "@/lib/avatar-server";
import { can } from "@/lib/auth/rbac";
import { managerLoginCanDecide } from "@/features/notification/approval-routing";
import type { ApproverState } from "@/features/employee/types";

export const runtime = "nodejs";

/** The request kinds a supervisor decides for their team: leave, OT and time corrections. */
const APPROVE_KEYS = ["leave:approve", "overtime:approve", "attendance:approve"] as const;

/** Reference data for employee forms: departments, positions, branches, cost centers, managers. */
export async function GET() {
  try {
    const session = await requirePermission("employee:read");
    const companyId = session.companyId;
    const where = { companyId, deletedAt: null };

    // Sequential, not Promise.all — connection_limit=1.
    const departments = await prisma.department.findMany({ where, select: { id: true, name: true, branchId: true }, orderBy: { name: "asc" } });
    const positions = await prisma.position.findMany({
      where,
      select: { id: true, title: true, departmentId: true },
      orderBy: { title: "asc" },
    });
    const branches = await prisma.branch.findMany({ where, select: { id: true, name: true }, orderBy: { name: "asc" } });
    const costCenters = await prisma.costCenter.findMany({ where, select: { id: true, name: true }, orderBy: { name: "asc" } });
    // A plain manager sees only themself and their team here, like the employee list; the company-wide
    // reporting line is for HR / Finance.
    const scope = teamScopeFilter(session);
    const managers = await prisma.employee.findMany({
      where: scope ? { ...where, AND: [scope] } : where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        nickname: true,
        employeeCode: true,
        status: true,
        gender: true,
        managerId: true,
        departmentId: true,
        employmentType: true,
        branchId: true,
        costCenterId: true,
      },
      orderBy: { firstName: "asc" },
      take: 2000,
    });
    // Each person's picture (short photo address) and gender, so every picker built on this list can draw it.
    const photos = await avatarPaths(managers.map((m) => m.id));
    // HR only (employee:update): whether each person could approve their team's leave, OT and time corrections,
    // the same test the request routing uses (managerLoginCanDecide), so the หัวหน้างาน page and the employee
    // form can warn when a supervisor's team requests would go to HR instead. A supervisor who handed approvals
    // to HR (approvalDelegatedToHr) is "delegated": routing sends the team to HR whatever the login can do.
    // Others get no approverState at all.
    let approver: Map<string, ApproverState> | null = null;
    if (can(session.perms, "employee:update")) {
      const logins = await prisma.employee.findMany({
        where: scope ? { ...where, AND: [scope] } : where,
        select: {
          id: true,
          approvalDelegatedToHr: true,
          user: {
            select: {
              status: true,
              deletedAt: true,
              roles: { select: { role: { select: { name: true, isSystem: true, permissions: { select: { permission: { select: { key: true } } } } } } } },
            },
          },
        },
        take: 2000,
      });
      approver = new Map(
        logins.map((e): [string, ApproverState] => {
          const user = e.user;
          const state: ApproverState = e.approvalDelegatedToHr
            ? "delegated"
            : !user || user.deletedAt || user.status === "DISABLED"
              ? "no_login"
              : APPROVE_KEYS.every((key) => managerLoginCanDecide(user, key))
                ? "ok"
                : "no_role";
          return [e.id, state];
        }),
      );
    }
    const withPhotos = managers.map((m) => ({
      ...m,
      avatarUrl: photos.get(m.id) ?? null,
      ...(approver ? { approverState: approver.get(m.id) ?? "no_login" } : {}),
    }));
    const nextEmployeeCode = await suggestNextEmployeeCode(companyId);

    return ok({ departments, positions, branches, costCenters, managers: withPhotos, nextEmployeeCode });
  } catch (err) {
    return handleApiError(err);
  }
}
