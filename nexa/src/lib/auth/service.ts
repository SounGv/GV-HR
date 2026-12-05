import { prisma } from "@/lib/prisma";
import { Unauthorized, BadRequest } from "@/lib/api/errors";
import { verifyPassword, hashPassword } from "./password";
import { rolePermissionKeys } from "@/config/permissions";
import { signAccessToken, signMfaToken, verifyMfaToken, type AccessClaims } from "./jwt";
import { issueRefreshToken, rotateRefreshToken, revokeRefreshToken, revokeAllExcept, revokeAllForUser } from "./token-store";
import {
  generateSecret,
  buildOtpAuthUrl,
  verifyTotp,
  generateRecoveryCodes,
  hashRecoveryCode,
} from "./totp";
import type { GoogleProfile } from "./google-oauth";

// Constant dummy hash so a missing user still costs one bcrypt compare,
// equalizing response time and preventing user enumeration by timing.
const DUMMY_HASH = "$2a$12$C6UzMDM.H6dfI/f/IKcEeO3d0m0Q0k6Q0k6Q0k6Q0k6Q0k6Q0k6Qa";

// No account lockout after wrong passwords (owner's decision, 2026-11-13: staff
// kept getting locked out for 15 minutes). The users.failedLoginAttempts and
// users.lockedUntil columns stay in the schema but are no longer read or written.

export interface AuthMeta {
  ip?: string;
  userAgent?: string;
}

export interface AuthResult {
  claims: AccessClaims;
  accessToken: string;
  refreshToken: string;
  /** Whether the session cookies should persist past this browser session — the login form's "remember me" checkbox. */
  remember: boolean;
}

/** Prisma include that pulls the roles + permissions needed to build claims. */
const userWithRolesInclude = {
  roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
  employee: { select: { id: true } },
} as const;

function loadUserForClaims(id: string) {
  return prisma.user.findUnique({ where: { id }, include: userWithRolesInclude });
}

type UserWithRoles = NonNullable<Awaited<ReturnType<typeof loadUserForClaims>>>;

function buildClaims(user: UserWithRoles): AccessClaims {
  const roles = user.roles.map((ur) => ur.role.name);
  const perms = [...new Set(user.roles.flatMap((ur) => rolePermissionKeys(ur.role)))];
  return {
    sub: user.id,
    companyId: user.companyId,
    email: user.email,
    username: user.username,
    roles,
    perms,
    employeeId: user.employee?.id,
  };
}

/** TOTP's otpauth label is cosmetic only (shown in the authenticator app) — it
 * doesn't need to match anything stored, so any non-empty identifier works. */
function totpLabel(user: { email: string | null; username: string | null }): string {
  return user.email ?? user.username ?? "user";
}

/** Finishes a login: bumps `lastLoginAt`, issues access + refresh tokens. */
async function completeLogin(user: UserWithRoles, meta?: AuthMeta, remember = true): Promise<AuthResult> {
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const claims = buildClaims(user);
  const accessToken = await signAccessToken(claims);
  const refresh = await issueRefreshToken(user.id, meta, remember);
  return { claims, accessToken, refreshToken: refresh.token, remember };
}

export type LoginOutcome = ({ mfaRequired: false } & AuthResult) | { mfaRequired: true; mfaToken: string };

export async function login(
  identifier: string,
  password: string,
  meta?: AuthMeta,
  remember = true,
): Promise<LoginOutcome> {
  const normalized = identifier.toLowerCase().trim();
  const user = await prisma.user.findFirst({
    where: { deletedAt: null, OR: [{ email: normalized }, { username: normalized }] },
    include: userWithRolesInclude,
  });

  // Always run a compare (real or dummy) to keep timing constant.
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !ok) {
    throw Unauthorized("อีเมล/ชื่อผู้ใช้ หรือรหัสผ่านไม่ถูกต้อง ตรวจตัวพิมพ์แล้วลองใหม่ ถ้าลืม กด ลืมรหัสผ่าน หรือถาม HR");
  }
  if (user.status === "DISABLED") {
    throw Unauthorized("บัญชีนี้ปิดใช้งานอยู่ ติดต่อ HR");
  }

  if (user.twoFactorEnabled) {
    const mfaToken = await signMfaToken(user.id, remember);
    return { mfaRequired: true, mfaToken };
  }

  const result = await completeLogin(user, meta, remember);
  return { mfaRequired: false, ...result };
}

/** Second step of a 2FA-gated login: verifies the mfaToken + a TOTP or recovery code. */
export async function verifyMfaAndLogin(
  mfaToken: string,
  code: string,
  meta?: AuthMeta,
): Promise<AuthResult> {
  const mfaClaims = await verifyMfaToken(mfaToken);
  if (!mfaClaims) throw Unauthorized("หมดเวลาเข้าระบบแล้ว เข้าสู่ระบบอีกครั้ง");

  const user = await loadUserForClaims(mfaClaims.sub);
  if (!user || user.deletedAt || user.status === "DISABLED" || !user.twoFactorEnabled || !user.twoFactorSecret) {
    throw Unauthorized("ยืนยันตัวตนไม่ได้ เข้าสู่ระบบใหม่");
  }
  if (!verifyTotp(user.twoFactorSecret, totpLabel(user), code)) {
    const codeHash = hashRecoveryCode(code);
    const recovery = await prisma.twoFactorRecoveryCode.findFirst({
      where: { userId: user.id, codeHash, usedAt: null },
      select: { id: true },
    });
    if (!recovery) {
      throw Unauthorized("รหัสยืนยันไม่ถูกต้อง ใส่รหัส 6 หลักล่าสุดจากแอปยืนยันตัวตน หรือรหัสสำรอง");
    }
    // Spend the code only while it is still unused, so two requests with the same code cannot both pass.
    const spent = await prisma.twoFactorRecoveryCode.updateMany({
      where: { id: recovery.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (spent.count === 0) throw Unauthorized("รหัสสำรองนี้ใช้ไปแล้ว ใส่รหัสอื่น");
  }

  return completeLogin(user, meta, mfaClaims.remember);
}

export async function setupTwoFactor(userId: string): Promise<{ secret: string; otpauthUrl: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, username: true, twoFactorEnabled: true } });
  if (!user) throw Unauthorized();
  // With 2FA on, a new setup would replace the secret that protects the account without proving anyone holds the old
  // one. Turning it off needs a current code, so that is the only way to start over.
  if (user.twoFactorEnabled) throw BadRequest("เปิด 2FA อยู่แล้ว ถ้าจะตั้งใหม่ ปิด 2FA ก่อน (ใช้รหัสปัจจุบัน)");
  const secret = generateSecret();
  // Stored immediately but inert — twoFactorEnabled stays false until confirmed,
  // so an abandoned setup never actually gates login.
  await prisma.user.update({ where: { id: userId }, data: { twoFactorSecret: secret } });
  return { secret, otpauthUrl: buildOtpAuthUrl(secret, totpLabel(user)) };
}

export async function confirmTwoFactor(userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, username: true, twoFactorSecret: true },
  });
  if (!user?.twoFactorSecret) throw BadRequest("เริ่มตั้งค่า 2FA ก่อน");
  if (!verifyTotp(user.twoFactorSecret, totpLabel(user), code)) throw BadRequest("รหัสไม่ถูกต้อง ใส่รหัส 6 หลักล่าสุดจากแอปยืนยันตัวตน");

  const recoveryCodes = generateRecoveryCodes();
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { twoFactorEnabled: true } }),
    prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } }),
    prisma.twoFactorRecoveryCode.createMany({
      data: recoveryCodes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })),
    }),
  ]);
  return { recoveryCodes };
}

export async function disableTwoFactor(userId: string, code: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, username: true, twoFactorEnabled: true, twoFactorSecret: true },
  });
  if (!user?.twoFactorEnabled || !user.twoFactorSecret) throw BadRequest("ยังไม่ได้เปิดใช้งาน 2FA");

  let valid = verifyTotp(user.twoFactorSecret, totpLabel(user), code);
  if (!valid) {
    const codeHash = hashRecoveryCode(code);
    const recovery = await prisma.twoFactorRecoveryCode.findFirst({
      where: { userId, codeHash, usedAt: null },
      select: { id: true },
    });
    valid = !!recovery;
  }
  if (!valid) throw BadRequest("รหัสไม่ถูกต้อง ใส่รหัส 6 หลักล่าสุดจากแอปยืนยันตัวตน หรือรหัสสำรอง");

  await clearTwoFactor(userId);
}

/**
 * Switches 2FA off and removes everything it stored (secret, recovery codes). The one place that does this, so the
 * user's own "ปิด 2FA" and the Super Admin reset (features/admin resetTwoFactor) cannot drift apart. Callers check
 * who may do it first.
 */
export async function clearTwoFactor(userId: string): Promise<void> {
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { twoFactorEnabled: false, twoFactorSecret: null } }),
    prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } }),
  ]);
}

/**
 * Self-service password change (requires the current password). Revokes
 * every other refresh-token session so a stolen password can't be used to
 * keep an already-open session alive elsewhere — the caller's own current
 * session (identified by `currentJti`) is left intact so they aren't logged
 * out by their own action.
 */
export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  currentJti: string | null,
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user) throw Unauthorized();

  const ok = await verifyPassword(currentPassword, user.passwordHash);
  if (!ok) throw BadRequest("รหัสผ่านปัจจุบันไม่ถูกต้อง ตรวจตัวพิมพ์แล้วลองใหม่");

  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });

  if (currentJti) await revokeAllExcept(userId, currentJti);
  else await revokeAllForUser(userId);
}

/**
 * Google sign-in: matches an existing account by `googleId`, or by a
 * verified email (linking the Google identity on first use). Never creates a
 * brand-new account/organization — that still goes through /register.
 */
export async function loginWithGoogle(profile: GoogleProfile, meta?: AuthMeta): Promise<LoginOutcome> {
  if (!profile.email_verified) {
    throw Unauthorized("อีเมล Google นี้ยังไม่ได้ยืนยัน ใช้อีเมลอื่น หรือเข้าด้วยชื่อผู้ใช้");
  }
  const email = profile.email.toLowerCase().trim();

  let user = await prisma.user.findFirst({
    where: { googleId: profile.sub, deletedAt: null },
    include: userWithRolesInclude,
  });

  if (!user) {
    const existing = await prisma.user.findFirst({
      where: { email, deletedAt: null },
      include: userWithRolesInclude,
    });
    if (!existing) {
      throw Unauthorized("ไม่พบบัญชี Google นี้ ใช้อีเมลที่ HR ลงไว้ หรือเข้าด้วยชื่อผู้ใช้");
    }
    await prisma.user.update({ where: { id: existing.id }, data: { googleId: profile.sub } });
    user = existing;
  }

  if (user.status === "DISABLED") {
    throw Unauthorized("บัญชีนี้ปิดใช้งานอยู่ ติดต่อ HR");
  }

  // Same 2FA gate as the password path — a Google-verified email must not be
  // able to skip a second factor the account owner explicitly turned on.
  if (user.twoFactorEnabled) {
    const mfaToken = await signMfaToken(user.id, true);
    return { mfaRequired: true, mfaToken };
  }

  const result = await completeLogin(user, meta);
  return { mfaRequired: false, ...result };
}

export async function refresh(rawRefreshToken: string, meta?: AuthMeta): Promise<AuthResult> {
  const rotated = await rotateRefreshToken(rawRefreshToken, meta);
  if (!rotated) throw Unauthorized("หมดเวลาเข้าระบบแล้ว เข้าสู่ระบบอีกครั้ง");

  const user = await loadUserForClaims(rotated.userId);
  if (!user || user.deletedAt || user.status === "DISABLED") {
    throw Unauthorized("บัญชีนี้ใช้งานไม่ได้ตอนนี้ ติดต่อ HR");
  }

  const claims = buildClaims(user);
  const accessToken = await signAccessToken(claims);
  return { claims, accessToken, refreshToken: rotated.token, remember: rotated.remember };
}

export async function logout(rawRefreshToken: string | null): Promise<void> {
  if (rawRefreshToken) await revokeRefreshToken(rawRefreshToken);
}
