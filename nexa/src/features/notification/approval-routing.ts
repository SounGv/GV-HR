import { prisma } from "@/lib/prisma";
import { displayName } from "@/lib/format";
import { createNotification, notifyPermissionHolders } from "./service";
import { canAny } from "@/lib/auth/rbac";
import { rolePermissionKeys, type RoleWithPermissionRows } from "@/config/permissions";
import { routeApproval } from "./approval-routing-rules";

// shortcut: the HR department is found by its code. If HR ever renames the code, requests fall back
// to every holder of the approve permission (the behaviour before this existed), never to nobody.
const HR_DEPARTMENT_CODE = "HR";

const ACTIVE = ["ACTIVE", "ON_LEAVE"] as const;

type Notice = { title: string; body: string; category?: string; link?: string };

/**
 * Whether a manager's login may decide a request of this kind, the way the decide routes check it:
 * the login is not removed or disabled, and its roles grant `<module>:approve` or `<module>:manage`.
 * Roles are expanded like the login claims (rolePermissionKeys), so system-role presets count.
 * Also used by /api/org/options to warn HR about supervisors whose team requests would go to HR.
 */
export function managerLoginCanDecide(
  user: { status: string; deletedAt: Date | null; roles: { role: RoleWithPermissionRows }[] },
  approveKey: string,
): boolean {
  if (user.deletedAt || user.status === "DISABLED") return false;
  const mod = approveKey.split(":")[0];
  const perms = [...new Set(user.roles.flatMap((ur) => rolePermissionKeys(ur.role)))];
  return canAny(perms, [`${mod}:approve`, `${mod}:manage`]);
}

/**
 * Announces a request that needs a decision to the right people and says where it went.
 * `permissionKey` is the approve permission of the request kind (leave:approve, overtime:approve,
 * attendance:approve). One place decides this so leave, OT and time corrections cannot drift apart;
 * the rule itself is in approval-routing-rules.ts.
 *
 * Only the announcement is routed here. Who may actually decide a request is unchanged: the
 * requester's manager and every HR-level approver can open and decide it.
 */
export async function notifyApprovalOwners(
  companyId: string,
  requesterId: string,
  permissionKey: string,
  notice: Notice,
  createdById?: string | null,
): Promise<{ routedTo: string }> {
  const requester = await prisma.employee.findFirst({
    where: { id: requesterId, companyId, deletedAt: null },
    select: { managerId: true },
  });
  // The manager on file may have resigned or been removed: only an active one counts.
  const manager = requester?.managerId
    ? await prisma.employee.findFirst({
        where: { id: requester.managerId, companyId, deletedAt: null, status: { in: [...ACTIVE] } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          nickname: true,
          approvalDelegatedToHr: true,
          user: {
            select: {
              status: true,
              deletedAt: true,
              roles: { select: { role: { select: { name: true, isSystem: true, permissions: { select: { permission: { select: { key: true } } } } } } } },
            },
          },
        },
      })
    : null;
  // The decide API lets the manager in only with the approve or manage permission of this request kind
  // (leave:approve|leave:manage, ...) on a login that still works. Without it the request would sit
  // with someone who gets 403, so it goes to HR as if there were no manager.
  const managerCanDecide = !!manager?.user && managerLoginCanDecide(manager.user, permissionKey);

  const hrApprovers = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      status: { in: [...ACTIVE] },
      department: { code: HR_DEPARTMENT_CODE, deletedAt: null },
      user: { roles: { some: { role: { permissions: { some: { permission: { key: permissionKey } } } } } } },
    },
    select: { id: true, firstName: true, lastName: true, nickname: true },
  });

  const route = routeApproval({
    manager: manager ? { id: manager.id, approvalDelegatedToHr: manager.approvalDelegatedToHr, canDecide: managerCanDecide } : null,
    requesterId,
    hrApproverIds: hrApprovers.map((h) => h.id),
  });

  if (route.kind === "manager" && manager) {
    await createNotification(companyId, manager.id, notice, createdById);
    return { routedTo: displayName(manager) };
  }
  if (route.kind === "hr") {
    // Sequential on purpose: one pooled connection.
    for (const id of route.employeeIds) await createNotification(companyId, id, notice, createdById);
    const list = hrApprovers.filter((h) => route.employeeIds.includes(h.id)).map((h) => displayName(h));
    const names = list.length > 1 ? `${list.slice(0, -1).join(" ")} และ ${list[list.length - 1]}` : (list[0] ?? "");
    const on = route.viaDelegatedManager && manager ? ` แทน ${displayName(manager)}` : "";
    return { routedTo: `${names} (ฝ่ายบุคคล)${on}` };
  }
  await notifyPermissionHolders(companyId, permissionKey, requesterId, notice, createdById);
  return { routedTo: "HR (ผู้มีสิทธิ์อนุมัติ)" };
}
