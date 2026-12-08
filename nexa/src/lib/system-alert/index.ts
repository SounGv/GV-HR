import { prisma } from "@/lib/prisma";
import { runAfterResponse } from "@/lib/after-response";
import { isAlertLineReady, pushAlert, type AlertSendResult } from "@/lib/integrations/line-alert";
import { notifyPermissionHolders } from "@/features/notification/service";
import { alertKey, bangkokMonthStart, decide, formatAlert, maskMessage, normaliseSource, REPEAT_WINDOW_MS, type AlertInput } from "./policy";

/**
 * Tells the people who run GV One that something broke. The admins' in-app bell is the main
 * channel. LINE through "GV One แจ้งเตือนระบบ" only runs when SYSTEM_ALERT_LINE=true (and the
 * alert token/recipients are set); otherwise LINE is skipped on purpose. Rules for repeats and
 * the monthly LINE cap are in ./policy.ts.
 *
 * Every report is recorded in the audit log (action system_alert.line or system_alert.app, entity
 * SystemAlert, entityId = the problem's key); that record is also how repeats are recognised.
 * When the database itself is down, the record cannot be read or written, so this instance
 * remembers the last report per problem in memory and still tries LINE only if that flag is on.
 */

export const ALERT_ACTION_LINE = "system_alert.line";
export const ALERT_ACTION_APP = "system_alert.app";
const ADMIN_PERMISSION = "admin:read";

const lastInMemory = new Map<string, number>();

/** Opt-in: without this, outage alerts stay in the app bell (staff LINE_PAUSED is separate). */
function wantLineAlertPush(): boolean {
  return process.env.SYSTEM_ALERT_LINE === "true";
}

const LINE_WORD: Record<AlertSendResult, string> = {
  sent: "ส่ง LINE แล้ว",
  quota: "ส่ง LINE ไม่ได้ เพราะข้อความของเดือนนี้หมดแล้ว",
  failed: "ส่ง LINE ไม่ได้ ดูรายละเอียดใน log ของเว็บ",
  off: "ยังไม่ได้ตั้งค่า LINE แจ้งเตือน",
};

/**
 * Reports one problem. Never throws and never makes the caller wait: the work runs after the
 * response when there is one. A failure while reporting is logged, never reported again.
 */
export function reportSystemError(input: AlertInput): void {
  runAfterResponse(() => deliverAlert(input)).catch((err) => console.error("[system-alert] could not schedule:", err));
}

/** The work behind reportSystemError, exported for the local test harness. Never throws. */
export async function deliverAlert(input: AlertInput, now = new Date()): Promise<"skip" | AlertSendResult | "app-only"> {
  try {
    const key = alertKey(input);
    let lastReportedAt: Date | null = null;
    let lineSentThisMonth = 0;
    let dbOk = true;
    try {
      const prev = await prisma.auditLog.findFirst({
        where: { entity: "SystemAlert", entityId: key, createdAt: { gte: new Date(now.getTime() - REPEAT_WINDOW_MS) } },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      lastReportedAt = prev?.createdAt ?? null;
      lineSentThisMonth = await prisma.auditLog.count({ where: { action: ALERT_ACTION_LINE, createdAt: { gte: bangkokMonthStart(now) } } });
    } catch (err) {
      dbOk = false;
      console.error("[system-alert] could not read past alerts:", err instanceof Error ? err.message : err);
    }
    const mem = lastInMemory.get(key);
    if (mem && (!lastReportedAt || mem > lastReportedAt.getTime())) lastReportedAt = new Date(mem);

    const what = decide({ lastReportedAt, lineSentThisMonth, now });
    if (what === "skip") return "skip";
    lastInMemory.set(key, now.getTime());

    const msg = formatAlert(input, now);
    const useLine = wantLineAlertPush();
    const line: AlertSendResult =
      what === "line" && useLine && isAlertLineReady()
        ? await pushAlert(msg.text)
        : what === "line"
          ? "off"
          : "quota";
    if (!dbOk) return useLine ? line : "app-only";

    try {
      const company = await prisma.company.findFirst({ select: { id: true } });
      await prisma.auditLog.create({
        data: {
          companyId: company?.id ?? null,
          action: line === "sent" ? ALERT_ACTION_LINE : ALERT_ACTION_APP,
          entity: "SystemAlert",
          entityId: key,
          after: {
            source: normaliseSource(input.source),
            message: maskMessage(input.message),
            digest: input.digest ?? null,
            side: input.side ?? "server",
            line: useLine ? line : "app",
          },
        },
      });
      // App bell is the main channel. When LINE is opted in and sent, skip the bell so it does not ring twice.
      if (company && line !== "sent") {
        await notifyPermissionHolders(company.id, ADMIN_PERMISSION, null, {
          title: msg.title,
          body: useLine ? `${msg.body}\n${LINE_WORD[line]}` : msg.body,
          category: "system",
          link: "/admin?tab=audit",
        });
      }
    } catch (err) {
      console.error("[system-alert] could not record the alert:", err instanceof Error ? err.message : err);
    }
    return !useLine || what === "app-only" ? "app-only" : line;
  } catch (err) {
    // Nothing in here may surface to the caller, and a failure while reporting is not reported again.
    console.error("[system-alert] failed:", err instanceof Error ? err.message : err);
    return "failed";
  }
}
