import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth/password";
import { generateStrongPassword } from "@/lib/auth/password-policy";
import { revokeAllForUser } from "@/lib/auth/token-store";
import { appBaseUrl } from "@/lib/app-url";
import { displayName } from "@/lib/format";
import {
  CLAIM_ALLOWED_ROLES,
  CLAIM_HELP_URL,
  CLAIM_MAX_TRIES,
  CLAIM_MAX_TRIES_PER_PERSON,
  CLAIM_MAX_TRIES_TOTAL,
  CLAIM_WINDOW_MINUTES,
  type ClaimResult,
} from "./claim-types";
import { fullNameKey, nicknameMatches, pauseEndsAt } from "./claim-rules";

type Meta = { ip?: string; userAgent?: string };

const FAILED = "account.claim_failed";
const CLAIMED = "account.claimed";

const field = z.string().trim().min(1, "กรอกให้ครบทั้ง 3 ช่อง").max(80, "ข้อความยาวเกินไป");
/** Body of POST /api/auth/claim. */
export const claimSchema = z.object({ firstName: field, lastName: field, nickname: field });

const windowStart = () => new Date(Date.now() - CLAIM_WINDOW_MINUTES * 60_000);

/** Times of this device's wrong tries inside the window, oldest first. */
async function failedTriesFrom(ip: string | undefined): Promise<Date[]> {
  const rows = await prisma.auditLog.findMany({
    where: { action: FAILED, ip: ip ?? null, createdAt: { gte: windowStart() } },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
    take: CLAIM_MAX_TRIES + 50,
  });
  return rows.map((r) => r.createdAt);
}

/** A wrong try. The log keeps the time, the address and, once a person matched by name, who it was. Never what was typed. */
async function logFailure(meta: Meta, companyId?: string, employeeId?: string): Promise<void> {
  await prisma.auditLog.create({
    data: {
      companyId: companyId ?? null,
      action: FAILED,
      entity: "Employee",
      entityId: employeeId ?? null,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    },
  });
}

const locked = (until: Date): ClaimResult => ({ state: "locked", retryAt: until.toISOString() });

/**
 * An employee asks for their own sign-in details with first name, surname and nickname.
 *
 * Passwords are stored only as hashes, so the old one cannot be shown. A match therefore makes a new random password,
 * returns it once in the answer, and stops the old one from working. Allowed only while the person has never signed in and
 * has not asked before (a first request claims the account; a second one gets "used"). Wrong tries are counted from the
 * audit log: per device, per matched person and overall, so a public link cannot be used to guess nicknames.
 */
export async function claimAccount(input: z.infer<typeof claimSchema>, meta: Meta = {}): Promise<ClaimResult> {
  const mine = await failedTriesFrom(meta.ip);
  const pauseUntil = pauseEndsAt(mine, CLAIM_MAX_TRIES, CLAIM_WINDOW_MINUTES);
  if (pauseUntil && pauseUntil.getTime() > Date.now()) return locked(pauseUntil);

  const overall = await prisma.auditLog.count({ where: { action: FAILED, createdAt: { gte: windowStart() } } });
  if (overall >= CLAIM_MAX_TRIES_TOTAL) return locked(new Date(Date.now() + CLAIM_WINDOW_MINUTES * 60_000));

  const people = await prisma.employee.findMany({
    where: { deletedAt: null, status: { notIn: ["TERMINATED", "RESIGNED"] } },
    select: {
      id: true,
      companyId: true,
      firstName: true,
      lastName: true,
      nickname: true,
      user: { select: { id: true, username: true, email: true, status: true, deletedAt: true, lastLoginAt: true, twoFactorEnabled: true, passwordHash: true, roles: { select: { role: { select: { name: true } } } } } },
    },
  });

  const key = fullNameKey(input.firstName, input.lastName);
  const sameName = people.filter((p) => fullNameKey(p.firstName, p.lastName) === key);
  const only = sameName.length === 1 ? sameName[0]! : null;

  // Once a person is named, guessing their nickname from many phones is stopped as well.
  if (only) {
    const guessed = await prisma.auditLog.count({
      where: { action: FAILED, entityId: only.id, createdAt: { gte: windowStart() } },
    });
    if (guessed >= CLAIM_MAX_TRIES_PER_PERSON) return locked(new Date(Date.now() + CLAIM_WINDOW_MINUTES * 60_000));
  }

  const found = only && nicknameMatches(input.nickname, only.nickname) ? only : null;
  if (!found) {
    await logFailure(meta, only?.companyId, only?.id);
    const used = mine.length + 1;
    if (used >= CLAIM_MAX_TRIES) return locked(new Date(Date.now() + CLAIM_WINDOW_MINUTES * 60_000));
    return { state: "not_found", triesLeft: CLAIM_MAX_TRIES - used };
  }

  const user = found.user;
  if (!user || user.deletedAt || user.status === "DISABLED") return { state: "no_account" };

  // An account that can do more than ordinary staff work never hands out its password to whoever knows three names.
  if (user.roles.some((r) => !CLAIM_ALLOWED_ROLES.includes(r.role.name))) return { state: "ask_hr" };

  const askedBefore = await prisma.auditLog.count({ where: { action: CLAIMED, entityId: found.id } });
  if (user.lastLoginAt || user.twoFactorEnabled || askedBefore > 0) return { state: "used" };

  const password = generateStrongPassword(10);
  const passwordHash = await hashPassword(password);

  // Changing the password only while it is still the one we read, so two phones asking at once cannot both get a password.
  const changed = await prisma.$transaction(async (tx) => {
    const res = await tx.user.updateMany({
      where: { id: user.id, lastLoginAt: null, passwordHash: user.passwordHash },
      data: { passwordHash },
    });
    if (res.count === 0) return false;
    await tx.auditLog.create({
      data: {
        companyId: found.companyId,
        actorUserId: user.id,
        action: CLAIMED,
        entity: "Employee",
        entityId: found.id,
        after: { userId: user.id },
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    return true;
  });
  if (!changed) return { state: "used" };

  // A sign-in made with the old password stops working too.
  await revokeAllForUser(user.id);

  return {
    state: "ok",
    displayName: displayName(found),
    username: (user.username ?? user.email) as string,
    password,
    loginUrl: `${appBaseUrl()}/login`,
    helpUrl: CLAIM_HELP_URL,
  };
}
