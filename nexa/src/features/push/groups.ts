import { isAnswerNotice } from "@/features/notification/line-policy";

/** The four switches on the notification settings page. */
export const PUSH_GROUPS = ["approvals", "results", "announce", "evaluation"] as const;
export type PushGroup = (typeof PUSH_GROUPS)[number];

export const PUSH_GROUP_LABEL: Record<PushGroup, string> = {
  approvals: "คำขอรออนุมัติ (สำหรับหัวหน้า)",
  results: "ผลคำขอของฉัน",
  announce: "ประกาศและนัดประชุม",
  evaluation: "ประเมินผล",
};

/** Text shown on the phone. Never carries a name, document number or reason: a lock screen is public. */
export const PUSH_GROUP_BODY: Record<PushGroup, string> = {
  approvals: "มีคำขอรออนุมัติใหม่ แตะเพื่อเปิดดู",
  results: "มีผลคำขอของคุณ แตะเพื่อดูรายละเอียด",
  announce: "มีประกาศหรือนัดประชุมใหม่ แตะเพื่อเปิดดู",
  evaluation: "มีเรื่องประเมินผลรอคุณ แตะเพื่อเปิดดู",
};

/**
 * Which switch a notification belongs to, or null when it is not pushed to phones (missed-scan alerts, AI notes and so on
 * stay in the app's inbox, so a phone is not buzzed all day).
 */
export function pushGroupFor(category: string | undefined, title?: string): PushGroup | null {
  const c = category ?? "system";
  if (c === "evaluation") return "evaluation";
  if (c === "announcement" || c === "meeting" || c === "hr") return "announce";
  if (c === "leave" || c === "overtime" || c === "attendance-correction") {
    return title !== undefined && isAnswerNotice(title) ? "results" : "approvals";
  }
  return null;
}

export function isPushGroup(value: string): value is PushGroup {
  return (PUSH_GROUPS as readonly string[]).includes(value);
}
