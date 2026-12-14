import { prisma } from "@/lib/prisma";
import { appBaseUrl } from "@/lib/app-url";
import { displayName } from "@/lib/format";
import { CLAIM_ALLOWED_ROLES, CLAIM_HELP_URL, CLAIM_MAX_TRIES_PER_PERSON, CLAIM_WINDOW_MINUTES } from "./claim-types";
import { claimTrackingState, pauseEndsAt, type ClaimTrackingState } from "./claim-rules";

export interface ClaimTrackingRow {
  id: string;
  code: string;
  /** "ชื่อ นามสกุล (ชื่อเล่น)". */
  name: string;
  /** What the person types to sign in; null when there is no account. */
  username: string | null;
  state: ClaimTrackingState;
  /** Ready-made words for the time column ("เข้าล่าสุด 14 ธ.ค. 09:12"), made here in Bangkok time so server and phone agree. */
  when: string;
}

export interface ClaimTracking {
  rows: ClaimTrackingRow[];
  counts: Record<ClaimTrackingState, number>;
  /** The public page HR shares, and the help site, for the LINE messages. */
  openUrl: string;
  helpUrl: string;
}

const STATE_ORDER: Record<ClaimTrackingState, number> = { hold: 0, wait: 1, hr: 2, claimed: 3, in: 4 };

const DAY_TIME = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" });
const TIME = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" });

/**
 * Who has opened their account through /open, for HR. Every employee who still works here, with one of five states
 * (see claimTrackingState). Reads the audit log; nothing typed on the public page is ever kept there, so none is shown.
 * Queries run one after another because the database pool holds a single connection.
 */
export async function getClaimTracking(companyId: string): Promise<ClaimTracking> {
  const people = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, status: { notIn: ["TERMINATED", "RESIGNED"] } },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      lastName: true,
      nickname: true,
      user: {
        select: {
          username: true,
          email: true,
          status: true,
          deletedAt: true,
          lastLoginAt: true,
          twoFactorEnabled: true,
          roles: { select: { role: { select: { name: true } } } },
        },
      },
    },
  });

  const claims = await prisma.auditLog.findMany({
    where: { companyId, action: "account.claimed" },
    orderBy: { createdAt: "asc" },
    select: { entityId: true, createdAt: true },
  });
  const claimedAt = new Map<string, Date>();
  for (const c of claims) if (c.entityId && !claimedAt.has(c.entityId)) claimedAt.set(c.entityId, c.createdAt);

  const since = new Date(Date.now() - CLAIM_WINDOW_MINUTES * 60_000);
  const failures = await prisma.auditLog.findMany({
    where: { companyId, action: "account.claim_failed", entityId: { not: null }, createdAt: { gte: since } },
    orderBy: { createdAt: "asc" },
    select: { entityId: true, createdAt: true },
  });
  const failedAt = new Map<string, Date[]>();
  for (const f of failures) if (f.entityId) failedAt.set(f.entityId, [...(failedAt.get(f.entityId) ?? []), f.createdAt]);

  const now = Date.now();
  const counts: Record<ClaimTrackingState, number> = { in: 0, claimed: 0, wait: 0, hold: 0, hr: 0 };
  const rows: ClaimTrackingRow[] = people.map((p) => {
    const user = p.user && !p.user.deletedAt ? p.user : null;
    const holdUntil = pauseEndsAt(failedAt.get(p.id) ?? [], CLAIM_MAX_TRIES_PER_PERSON, CLAIM_WINDOW_MINUTES);
    const paused = !!holdUntil && holdUntil.getTime() > now;
    const claimed = claimedAt.get(p.id);
    const state = claimTrackingState({
      hasAccount: !!user,
      disabled: user?.status === "DISABLED",
      hasOtherRole: !!user?.roles.some((r) => !CLAIM_ALLOWED_ROLES.includes(r.role.name)),
      twoFactor: !!user?.twoFactorEnabled,
      signedIn: !!user?.lastLoginAt,
      claimed: !!claimed,
      paused,
    });
    counts[state] += 1;
    let when = "-";
    if (state === "in" && user?.lastLoginAt) when = `เข้าล่าสุด ${DAY_TIME.format(user.lastLoginAt)}`;
    else if (state === "claimed" && claimed) when = `ขอรหัส ${DAY_TIME.format(claimed)}`;
    else if (state === "hold" && holdUntil) when = `พักถึง ${TIME.format(holdUntil)} น.`;
    return {
      id: p.id,
      code: p.employeeCode,
      name: displayName(p),
      username: user ? (user.username ?? user.email ?? null) : null,
      state,
      when,
    };
  });

  rows.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.code.localeCompare(b.code, "th", { numeric: true }));
  return { rows, counts, openUrl: `${appBaseUrl()}/open`, helpUrl: CLAIM_HELP_URL };
}