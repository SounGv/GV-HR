import { prisma } from "@/lib/prisma";
import { isWebPushConfigured, sendWebPush } from "@/lib/integrations/web-push";
import { writeAudit } from "@/lib/audit";
import type { AccessClaims } from "@/lib/auth/jwt";
import { BadRequest } from "@/lib/api/errors";
import { PUSH_GROUPS, PUSH_GROUP_BODY, isPushGroup, pushGroupFor, type PushGroup } from "./groups";

type Meta = { ip?: string; userAgent?: string };
type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };

const SEND_BATCH = 15;

/** What the settings page needs: whether the server can send at all, and this phone's switches. */
export async function getPushStatus(session: AccessClaims, endpoint?: string) {
  const configured = isWebPushConfigured();
  let subscribed = false;
  let mutedGroups: PushGroup[] = [];
  if (endpoint) {
    const row = await prisma.pushSubscription.findUnique({
      where: { endpoint },
      select: { employeeId: true, mutedGroups: true },
    });
    if (row && row.employeeId === session.employeeId) {
      subscribed = true;
      mutedGroups = row.mutedGroups.filter(isPushGroup);
    }
  }
  return { configured, subscribed, mutedGroups };
}

/** Saves (or re-points) this phone to the signed-in employee. A phone that changes hands moves with the new sign-in. */
export async function saveSubscription(session: AccessClaims, sub: Subscription, userAgent: string | undefined, meta?: Meta) {
  if (!isWebPushConfigured()) throw BadRequest("ระบบแจ้งเตือนบนมือถือยังไม่เปิดใช้งาน");
  if (!session.employeeId) throw BadRequest("บัญชีนี้ไม่มีข้อมูลพนักงาน");
  const existing = await prisma.pushSubscription.findUnique({ where: { endpoint: sub.endpoint }, select: { employeeId: true, mutedGroups: true } });
  const keepMuted = existing && existing.employeeId === session.employeeId ? existing.mutedGroups : [];
  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: {
      companyId: session.companyId,
      employeeId: session.employeeId,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
    },
    update: {
      companyId: session.companyId,
      employeeId: session.employeeId,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
      mutedGroups: keepMuted,
    },
  });
  await writeAudit({
    companyId: session.companyId,
    actorUserId: session.sub,
    action: "push.subscribe",
    entity: "PushSubscription",
    entityId: session.employeeId,
    ...meta,
  });
  return { ok: true as const };
}

export async function removeSubscription(session: AccessClaims, endpoint: string, meta?: Meta) {
  // Scoped to the employee: a guessed endpoint of someone else's phone deletes nothing.
  const { count } = await prisma.pushSubscription.deleteMany({ where: { endpoint, employeeId: session.employeeId ?? "" } });
  if (count > 0) {
    await writeAudit({
      companyId: session.companyId,
      actorUserId: session.sub,
      action: "push.unsubscribe",
      entity: "PushSubscription",
      entityId: session.employeeId ?? session.sub,
      ...meta,
    });
  }
  return { ok: true as const };
}

export async function setMutedGroups(session: AccessClaims, endpoint: string, muted: string[]) {
  const groups = Array.from(new Set(muted.filter(isPushGroup)));
  const { count } = await prisma.pushSubscription.updateMany({
    where: { endpoint, employeeId: session.employeeId ?? "" },
    data: { mutedGroups: groups },
  });
  if (count === 0) throw BadRequest("ไม่พบการเปิดแจ้งเตือนของเครื่องนี้");
  return { mutedGroups: groups };
}

/**
 * Best-effort push of one notification to every phone of the given employees who allowed it and left that group on.
 * Never throws: the in-app notification is the source of truth and is already saved.
 */
export async function pushNotificationToEmployees(
  companyId: string,
  employeeIds: string[],
  input: { category?: string; title?: string; link?: string | null },
): Promise<void> {
  try {
    if (!isWebPushConfigured() || employeeIds.length === 0) return;
    const group = pushGroupFor(input.category, input.title);
    if (!group) return;
    const subs = await prisma.pushSubscription.findMany({
      where: { companyId, employeeId: { in: employeeIds }, NOT: { mutedGroups: { has: group } } },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    if (subs.length === 0) return;
    const payload = { title: "GV One", body: PUSH_GROUP_BODY[group], url: input.link || "/notifications", tag: `gv-${group}` };
    const gone: string[] = [];
    for (let i = 0; i < subs.length; i += SEND_BATCH) {
      const results = await Promise.all(
        subs.slice(i, i + SEND_BATCH).map(async (s) => ({ id: s.id, r: await sendWebPush(s, payload) })),
      );
      for (const x of results) if (x.r === "gone") gone.push(x.id);
    }
    if (gone.length > 0) await prisma.pushSubscription.deleteMany({ where: { id: { in: gone } } });
  } catch {
    // Swallowed on purpose; see above.
  }
}

export { PUSH_GROUPS };
