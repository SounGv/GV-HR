import { prisma } from "@/lib/prisma";
import { isLineConfigured, pushLineMessage } from "@/lib/integrations/line";
import { shouldPushToLine } from "./line-policy";
import { writeAudit } from "@/lib/audit";
import { BadRequest } from "@/lib/api/errors";
import type { AccessClaims } from "@/lib/auth/jwt";
import type { SendNotificationInput } from "./schema";
import { appBaseUrl } from "@/lib/app-url";
import { ROLE_PRESETS, expandPermissions } from "@/config/permissions";
import { pushNotificationToEmployees } from "@/features/push/service";
import { after } from "next/server";

type Meta = { ip?: string; userAgent?: string };

export async function listNotifications(companyId: string, employeeId: string) {
  return prisma.notification.findMany({
    where: { companyId, employeeId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, title: true, body: true, category: true, read: true, link: true, createdAt: true },
  });
}

export async function unreadCount(companyId: string, employeeId: string) {
  return prisma.notification.count({ where: { companyId, employeeId, read: false } });
}

export async function markAllRead(companyId: string, employeeId: string) {
  await prisma.notification.updateMany({
    where: { companyId, employeeId, read: false },
    data: { read: true },
  });
}

/**
 * Marks one notification read — tapping it to follow its link (e.g. an OT
 * request) is itself the acknowledgment, so the badge shouldn't stay stuck
 * until the user separately hits "อ่านแล้วทั้งหมด". Scoped by companyId+employeeId
 * so a guessed/foreign id silently updates nothing rather than leaking
 * whether it exists.
 */
export async function markOneRead(companyId: string, employeeId: string, notificationId: string) {
  await prisma.notification.updateMany({
    where: { id: notificationId, companyId, employeeId },
    data: { read: true },
  });
}

/**
 * Marks read any notification pointing at `link` for this employee — used
 * when they actually decide (approve/reject) the leave/OT request the
 * notification was about. Deciding it is a stronger acknowledgment than
 * opening it, and covers approving straight from a LINE push-notification
 * deep link, which never touches the in-app bell/list at all so a per-click
 * mark-read there wouldn't fire.
 */
export async function markNotificationsByLinkRead(companyId: string, employeeId: string, link: string) {
  await prisma.notification.updateMany({
    where: { companyId, employeeId, link, read: false },
    data: { read: true },
  });
}

/**
 * Create an in-app notification for one employee (used by the AI
 * send_notification tool, and every leave/OT decision). Also best-effort
 * pushes the same message via LINE if the employee has linked their account —
 * failures there never affect the in-app notification, which is always the
 * source of truth.
 */
export async function createNotification(
  companyId: string,
  employeeId: string,
  /** `line` forces the LINE push on or off; left out, the category decides (see line-policy.ts). */
  input: { title: string; body: string; category?: string; link?: string; line?: boolean },
  createdById?: string | null,
) {
  const record = await prisma.notification.create({
    data: {
      companyId,
      employeeId,
      title: input.title,
      body: input.body,
      category: input.category ?? "system",
      link: input.link ?? null,
      createdById: createdById ?? null,
    },
    select: { id: true },
  });

  if (shouldPushToLine(input.category, input.line, input.title) && isLineConfigured()) {
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { lineUserId: true, status: true, deletedAt: true },
    });
    // Someone who left (or was removed) keeps their lineUserId; never push to them.
    if (
      employee?.lineUserId &&
      !employee.deletedAt &&
      (employee.status === "ACTIVE" || employee.status === "ON_LEAVE")
    ) {
      const linkLine = input.link ? `\n${appBaseUrl() + input.link}` : "";
      await pushLineMessage(employee.lineUserId, `${input.title}\n${input.body}${linkLine}`);
    }
  }

  // Phone push (Web Push) for people who allowed it; best-effort, and after() lets the response go out first when the
  // runtime supports it. Outside a request (scripts, tests) after() throws, so the push is awaited there instead.
  const pushJob = () => pushNotificationToEmployees(companyId, [employeeId], { category: input.category, title: input.title, link: input.link });
  try {
    after(pushJob);
  } catch {
    await pushJob();
  }

  return record;
}

/**
 * Notifies every employee whose role grants `permissionKey` — the fallback
 * when a request has no direct manager to send it to (leave/OT/correction
 * from someone with `managerId = null` used to notify nobody at all, so HR
 * only saw it by opening the inbox). Sequential on purpose: one pooled connection.
 *
 * Holders are found two ways: a permission row on one of their roles (as before), and a system role whose
 * preset in config/permissions.ts grants the key, wildcards included (the same top-up the login claims get
 * from rolePermissionKeys). Without the second, a key added to the catalog after the roles were copied
 * reached nobody. The second way adds only active employees with a working login; each person is notified once.
 */
export async function notifyPermissionHolders(
  companyId: string,
  permissionKey: string,
  excludeEmployeeId: string | null,
  input: { title: string; body: string; category?: string; link?: string; line?: boolean },
  createdById?: string | null,
) {
  const holders = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(excludeEmployeeId ? { id: { not: excludeEmployeeId } } : {}),
      user: { roles: { some: { role: { permissions: { some: { permission: { key: permissionKey } } } } } } },
    },
    select: { id: true },
  });
  const presetRoleNames = ROLE_PRESETS.filter(
    (p) => p.isSystem && expandPermissions(p.permissions).includes(permissionKey),
  ).map((p) => p.name);
  if (presetRoleNames.length > 0) {
    const seen = new Set(holders.map((h) => h.id));
    const presetHolders = await prisma.employee.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { in: ["ACTIVE", "ON_LEAVE"] },
        ...(excludeEmployeeId ? { id: { not: excludeEmployeeId } } : {}),
        user: {
          deletedAt: null,
          status: { not: "DISABLED" },
          roles: { some: { role: { isSystem: true, name: { in: presetRoleNames } } } },
        },
      },
      select: { id: true },
    });
    for (const h of presetHolders) {
      if (seen.has(h.id)) continue;
      seen.add(h.id);
      holders.push(h);
    }
  }
  for (const h of holders) {
    await createNotification(companyId, h.id, input, createdById);
  }
  return holders.length;
}

/**
 * HR-composed notification to a chosen set of employees — the "select
 * people, they see a bell notification" bulk-notify tool. The rows go in with
 * one createMany: sequential inserts for hundreds of people can hit the
 * function time limit, and Promise.all would exhaust the one-connection pool.
 */
export async function sendBulkNotification(
  companyId: string,
  session: AccessClaims,
  input: SendNotificationInput,
  meta?: Meta,
) {
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, id: { in: input.employeeIds } },
    select: { id: true },
  });
  if (employees.length === 0) throw BadRequest("ไม่พบพนักงานปลายทางที่เลือก");

  // Audit first, then one insert: up to 500 sequential inserts can pass the function time limit
  // and leave a partial send that HR then repeats.
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "notification.broadcast",
    entity: "Notification",
    entityId: session.sub,
    after: { title: input.title, recipients: employees.length },
    ...meta,
  });

  // Category "hr" is not a LINE category (line-policy), so a bulk notice is in-app only (phones still get a push if allowed).
  await prisma.notification.createMany({
    data: employees.map((emp) => ({
      companyId,
      employeeId: emp.id,
      title: input.title,
      body: input.body,
      category: "hr",
      link: null,
      createdById: session.sub,
    })),
  });

  const pushJob = () => pushNotificationToEmployees(companyId, employees.map((e) => e.id), { category: "hr", title: input.title });
  try {
    after(pushJob);
  } catch {
    await pushJob();
  }

  return { sent: employees.length };
}
