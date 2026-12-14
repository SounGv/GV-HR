import { randomBytes } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth/password";
import { createResetTokenFor, hashToken } from "@/lib/auth/password-reset";
import { BadRequest, Conflict, Forbidden, NotFound } from "@/lib/api/errors";
import { writeAudit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import type { SessionUser } from "@/lib/auth/session";
import { rolePermissionKeys } from "@/config/permissions";
import { appBaseUrl } from "@/lib/app-url";
import { displayName } from "@/lib/format";
import { INVITE_TTL_DAYS, type AccountSummary, type InviteResult, type StartLinkInfo } from "./invite-types";

type Meta = { ip?: string; userAgent?: string };

const INVITE_TTL_MS = INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;

const REMOVED_EMAIL_MSG = "อีเมลนี้เคยใช้กับบัญชีที่ลบไปแล้ว ใช้อีเมลอื่น หรือให้ผู้ดูแลระบบช่วยคืนบัญชีเดิม";
const REMOVED_USERNAME_MSG = "ชื่อผู้ใช้นี้เคยใช้กับบัญชีที่ลบไปแล้ว ใช้ชื่ออื่น";

const USERNAME_RE = /^[a-z0-9][a-z0-9_.]{2,31}$/;

/** Body of POST /api/employees/[id]/invite. Empty or missing username counts as not sent. */
export const employeeInviteSchema = z.object({
  username: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(USERNAME_RE, "ชื่อผู้ใช้ใช้ได้เฉพาะตัวพิมพ์เล็ก ตัวเลข _ . ความยาว 3-32 ตัวอักษร")
      .optional(),
  ),
});
export type EmployeeInviteInput = z.infer<typeof employeeInviteSchema>;

const roleSelect = {
  select: { name: true, isSystem: true, permissions: { select: { permission: { select: { key: true } } } } },
} as const;

/**
 * Handing someone a way to set the password of an account is as strong as resetting it, so the same rule applies
 * as in resetEmployeeAccountPassword: the target's effective permissions must all be held by the caller.
 */
function assertActorCoversTarget(
  session: SessionUser,
  roles: { role: Parameters<typeof rolePermissionKeys>[0] }[],
) {
  const targetKeys = new Set<string>();
  for (const ur of roles) for (const k of rolePermissionKeys(ur.role)) targetKeys.add(k);
  if ([...targetKeys].some((k) => !can(session.perms, k))) {
    throw Forbidden("สร้างลิงก์ให้ผู้ใช้ที่มีสิทธิ์มากกว่าคุณไม่ได้ ให้ผู้ดูแลระบบทำแทน");
  }
}

/**
 * HR gets a one-time link for an employee to set their own password. Creates the login account when there is
 * none (with a random password nobody sees), or makes a fresh link for an account whose owner has never signed
 * in nor set a password. Older unused links of that user stop working. Only a sha256 hash of the token is stored.
 */
export async function createEmployeeInvite(
  companyId: string,
  employeeId: string,
  input: EmployeeInviteInput,
  session: SessionUser,
  meta?: Meta,
): Promise<InviteResult> {
  const emp = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      lastName: true,
      nickname: true,
      email: true,
      status: true,
      userId: true,
      user: {
        select: {
          id: true,
          email: true,
          username: true,
          status: true,
          deletedAt: true,
          lastLoginAt: true,
          roles: { select: { role: roleSelect } },
        },
      },
    },
  });
  if (!emp) throw NotFound("ไม่พบพนักงาน");
  // A login made for someone who has left would let them sign in.
  if (emp.status === "TERMINATED" || emp.status === "RESIGNED") {
    throw BadRequest("พนักงานคนนี้พ้นสภาพแล้ว สร้างลิงก์เข้าใช้งานไม่ได้ เปลี่ยนสถานะเป็นทำงานอยู่ก่อน");
  }

  const useResetHint = "ถ้าพนักงานตั้งรหัสผ่านไปแล้วหรือเคยเข้าระบบแล้ว ให้ใช้ รีเซ็ตรหัสผ่าน ที่หน้าบัญชีแทน";
  let userId: string;
  let login: string;
  let loginKind: "email" | "username";
  let accountCreated = false;
  let token: string;
  let expiresAt: Date;

  if (emp.userId) {
    const user = emp.user;
    if (!user || user.deletedAt) throw BadRequest("บัญชีเข้าใช้งานของพนักงานคนนี้ถูกลบไปแล้ว ให้ผู้ดูแลระบบช่วยคืนบัญชีเดิม");
    assertActorCoversTarget(session, user.roles);
    if (user.status === "DISABLED") throw BadRequest("บัญชีนี้ปิดใช้งานอยู่ เปิดใช้งานก่อนจึงสร้างลิงก์ได้");
    if (user.lastLoginAt) throw BadRequest(`พนักงานคนนี้เคยเข้าระบบแล้ว ${useResetHint}`);
    // Only a person who has not set a password through a link can get another one. An account with no link at all
    // was made with a password HR chose (it counts as active), so it also goes through the reset.
    const latest = await prisma.passwordResetToken.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: { usedAt: true },
    });
    if (!latest || latest.usedAt) throw BadRequest(`พนักงานคนนี้ตั้งรหัสผ่านแล้ว ${useResetHint}`);

    userId = user.id;
    login = (user.email ?? user.username) as string;
    loginKind = user.email ? "email" : "username";

    const issued = await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
      return createResetTokenFor(userId, INVITE_TTL_MS, meta?.ip, tx);
    });
    token = issued.token;
    expiresAt = issued.expiresAt;
  } else {
    const email = emp.email ? emp.email.toLowerCase().trim() : null;
    // Login name: the work email, else the name HR typed, else the employee code.
    const username = email ? null : (input.username ?? emp.employeeCode.toLowerCase().trim());

    // The database unique covers removed accounts too, so look at them as well and say so.
    if (email) {
      const dupe = await prisma.user.findFirst({ where: { companyId, email }, select: { deletedAt: true } });
      if (dupe) throw Conflict(dupe.deletedAt ? REMOVED_EMAIL_MSG : "อีเมลนี้มีคนใช้แล้ว ใช้อีเมลอื่น");
    }
    if (username) {
      const dupe = await prisma.user.findFirst({ where: { companyId, username }, select: { deletedAt: true } });
      if (dupe) {
        throw Conflict(
          dupe.deletedAt
            ? REMOVED_USERNAME_MSG
            : `ชื่อผู้ใช้ “${username}” มีคนใช้แล้ว ใส่ชื่อผู้ใช้อื่น`,
        );
      }
    }

    const role = await prisma.role.findFirst({ where: { companyId, name: "Employee" }, select: { id: true } });
    if (!role) throw BadRequest("ยังไม่มีบทบาท “Employee” ในองค์กร ให้ผู้ดูแลระบบสร้างบทบาทนี้ก่อน");

    // Nobody ever sees this password: the person sets their own through the link.
    const passwordHash = await hashPassword(randomBytes(32).toString("base64url"));

    const made = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { companyId, email, username, passwordHash, status: "ACTIVE", createdById: session.sub },
        select: { id: true },
      });
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
      await tx.employee.update({
        where: { id: employeeId },
        data: { userId: user.id, updatedById: session.sub },
      });
      const issued = await createResetTokenFor(user.id, INVITE_TTL_MS, meta?.ip, tx);
      return { userId: user.id, ...issued };
    });
    userId = made.userId;
    token = made.token;
    expiresAt = made.expiresAt;
    accountCreated = true;
    login = (email ?? username) as string;
    loginKind = email ? "email" : "username";
  }

  const name = displayName(emp);
  // The audit row says who made a link for whom and when it ends. Never the token or the address.
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "employee.invite_link",
    entity: "Employee",
    entityId: employeeId,
    after: { forUserId: userId, accountCreated, loginKind, expiresAt: expiresAt.toISOString() },
    ...meta,
  });

  const base = appBaseUrl();
  return {
    url: `${base}/start/${token}`,
    expiresAt: expiresAt.toISOString(),
    login,
    loginKind,
    loginUrl: `${base}/login`,
    displayName: name,
    accountCreated,
  };
}

/** What the public /start/[token] page may know about a link. Same shape every time, nothing else about the user. */
export async function getStartLinkInfo(token: string | null | undefined): Promise<StartLinkInfo> {
  const raw = (token ?? "").trim();
  if (!raw || raw.length > 200) return { state: "invalid" };
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(raw) },
    select: {
      usedAt: true,
      expiresAt: true,
      user: {
        select: {
          email: true,
          username: true,
          deletedAt: true,
          employee: { select: { firstName: true, lastName: true, nickname: true } },
        },
      },
    },
  });
  if (!row || row.user.deletedAt) return { state: "invalid" };
  if (row.usedAt) return { state: "used" };
  if (row.expiresAt.getTime() < Date.now()) return { state: "expired" };
  const login = row.user.email ?? row.user.username ?? "";
  return {
    state: "ok",
    displayName: row.user.employee ? displayName(row.user.employee) : login,
    login,
  };
}

const NO_ACCOUNT: AccountSummary = { state: "NONE", expiresAt: null };

/**
 * Login state of many employees with ONE query (users with only their newest link). Keys are user ids.
 *  - signed in once, or the newest link was used           -> ACTIVE
 *  - newest link waiting and not expired                   -> PENDING (expiresAt)
 *  - newest link waiting and expired                       -> EXPIRED (expiresAt)
 *  - no link at all and never signed in (HR-set password)  -> ACTIVE
 * Removed accounts count as no account.
 */
export async function accountSummariesByUserId(userIds: (string | null)[]): Promise<Map<string, AccountSummary>> {
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  const out = new Map<string, AccountSummary>();
  if (ids.length === 0) return out;
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      lastLoginAt: true,
      deletedAt: true,
      passwordResetTokens: { orderBy: { createdAt: "desc" }, take: 1, select: { usedAt: true, expiresAt: true } },
    },
  });
  const now = Date.now();
  for (const u of users) {
    const latest = u.passwordResetTokens[0];
    let summary: AccountSummary;
    if (u.deletedAt) summary = NO_ACCOUNT;
    else if (u.lastLoginAt || !latest || latest.usedAt) summary = { state: "ACTIVE", expiresAt: null };
    else if (latest.expiresAt.getTime() >= now) summary = { state: "PENDING", expiresAt: latest.expiresAt.toISOString() };
    else summary = { state: "EXPIRED", expiresAt: latest.expiresAt.toISOString() };
    out.set(u.id, summary);
  }
  return out;
}

export function summaryFor(map: Map<string, AccountSummary>, userId: string | null): AccountSummary {
  return (userId && map.get(userId)) || NO_ACCOUNT;
}
