import { createHmac, timingSafeEqual } from "crypto";

/**
 * LINE used only to tell the people who run GV One that something broke.
 *
 * Prefers LINE_ALERT_CHANNEL_* when set. While staff LINE (clock-in, leave, OT) is
 * paused with LINE_PAUSED, the same LINE_CHANNEL_* token is reused so alerts still
 * go out. LINE_PAUSED never applies here.
 *
 * Env:
 * - LINE_ALERT_CHANNEL_ACCESS_TOKEN, or LINE_CHANNEL_ACCESS_TOKEN
 * - LINE_ALERT_CHANNEL_SECRET, or LINE_CHANNEL_SECRET (webhook signature)
 * - LINE_ALERT_TO: comma-separated LINE user or group ids
 *
 * No "@/" imports: scripts/check-system-alert.mjs loads this file in plain Node.
 */

/** Overridable only so the check script can point it at a local fake LINE server. */
const apiBase = () => process.env.LINE_ALERT_API_BASE || "https://api.line.me";

function firstEnv(...keys: string[]): string | undefined {
  for (const key of keys) {
    const v = process.env[key]?.trim();
    if (v) return v;
  }
  return undefined;
}

/** Messaging token: dedicated alert account first, else the paused staff LINE account. */
export function alertAccessToken(): string | undefined {
  return firstEnv("LINE_ALERT_CHANNEL_ACCESS_TOKEN", "LINE_CHANNEL_ACCESS_TOKEN");
}

/** Channel secret for webhook signatures, same fallback as the token. */
export function alertChannelSecret(): string | undefined {
  return firstEnv("LINE_ALERT_CHANNEL_SECRET", "LINE_CHANNEL_SECRET");
}

/** The ids that receive alerts, from LINE_ALERT_TO (blank entries dropped). */
export function alertRecipients(): string[] {
  return (process.env.LINE_ALERT_TO ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** True when an alert can go out on LINE: a token and at least one recipient. Ignores LINE_PAUSED. */
export function isAlertLineReady(): boolean {
  return !!alertAccessToken() && alertRecipients().length > 0;
}

/** Verifies the `x-line-signature` header of a webhook call against the alert (or staff) secret. */
export function verifyAlertSignature(rawBody: string, signature: string | null): boolean {
  const secret = alertChannelSecret();
  if (!secret || !signature) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("base64"));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** "sent" = LINE accepted it; "quota" = the month's allowance is used up; "failed" = any other error; "off" = not set up. */
export type AlertSendResult = "sent" | "quota" | "failed" | "off";

async function call(path: string, body: unknown): Promise<AlertSendResult> {
  const token = alertAccessToken();
  if (!token) return "off";
  try {
    const res = await fetch(`${apiBase()}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return "sent";
    const text = await res.text().catch(() => "");
    console.error(`[line-alert] ${path} failed: ${res.status} ${text.slice(0, 200)}`);
    return res.status === 429 && /monthly limit/i.test(text) ? "quota" : "failed";
  } catch (err) {
    console.error(`[line-alert] ${path} request error:`, err instanceof Error ? err.message : err);
    return "failed";
  }
}

/**
 * Pushes one text to every recipient in LINE_ALERT_TO. Never throws.
 * Returns "sent" if at least one recipient got it, otherwise the first failure.
 */
export async function pushAlert(text: string): Promise<AlertSendResult> {
  const to = alertRecipients();
  if (!alertAccessToken() || to.length === 0) return "off";
  let result: AlertSendResult = "failed";
  for (const id of to) {
    const r = await call("/v2/bot/message/push", { to: id, messages: [{ type: "text", text: text.slice(0, 5000) }] });
    if (r === "sent") result = "sent";
    else if (result !== "sent") result = r;
  }
  return result;
}

/** Answers a webhook event. Replies are free: they do not count against the monthly allowance. Never throws. */
export async function replyAlert(replyToken: string, text: string): Promise<AlertSendResult> {
  return call("/v2/bot/message/reply", { replyToken, messages: [{ type: "text", text: text.slice(0, 5000) }] });
}

export type AlertWebhookMode = "dedicated" | "shared";

export interface AlertChatEvent {
  type: string;
  replyToken?: string;
  source?: { type?: string; userId?: string; groupId?: string };
  message?: { type: string; text?: string };
}

function idMessage(who: string, id: string, listed: boolean): string {
  return listed
    ? `${who}รับแจ้งเตือนจาก GV One อยู่แล้ว พิมพ์ ทดสอบ เพื่อเช็กการเชื่อมต่อ`
    : `รหัส LINE ของ${who}:\n${id}\n\nส่งรหัสนี้ให้ผู้ดูแลระบบใส่ในค่าตั้งของเว็บ ช่อง LINE_ALERT_TO แล้ว${who}จะได้รับแจ้งเตือนเมื่อ GV One มีปัญหา`;
}

function wantsUserIdReply(event: AlertChatEvent, mode: AlertWebhookMode, text: string | undefined): boolean {
  if (text === "รหัส") return true;
  if (mode === "shared") return false;
  if (mode === "dedicated") {
    return event.type === "follow" || (event.type === "message" && event.message?.type === "text");
  }
  const _exhaustive: never = mode;
  return _exhaustive;
}

/**
 * Text to reply for setup ("รหัส" / "ทดสอบ"), or null when this event is not for alerts.
 * `dedicated` = the alert OA webhook. `shared` = the staff LINE webhook (only those two words).
 */
export function alertSetupReply(event: AlertChatEvent, mode: AlertWebhookMode): string | null {
  if (!event.replyToken) return null;
  const recipients = alertRecipients();
  const userId = event.source?.type === "user" ? event.source.userId : undefined;
  const groupId = event.source?.type === "group" ? event.source.groupId : undefined;
  const text = event.type === "message" && event.message?.type === "text" ? event.message.text?.trim() : undefined;

  if (groupId) {
    if (text === "ทดสอบ" && recipients.includes(groupId)) {
      return "✅ เชื่อมแล้ว กลุ่มนี้จะได้รับแจ้งเตือนเมื่อ GV One มีปัญหา";
    }
    if (event.type === "join" || text === "รหัส" || text === "ทดสอบ") {
      return idMessage("กลุ่มนี้", groupId, recipients.includes(groupId));
    }
    return null;
  }
  if (!userId) return null;
  if (text === "ทดสอบ" && recipients.includes(userId)) {
    return "✅ เชื่อมแล้ว บัญชีนี้จะได้รับแจ้งเตือนเมื่อ GV One มีปัญหา";
  }
  if (wantsUserIdReply(event, mode, text)) return idMessage("คุณ", userId, recipients.includes(userId));
  return null;
}
