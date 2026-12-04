import { createHmac, timingSafeEqual } from "crypto";

/**
 * The LINE account "GV One แจ้งเตือนระบบ", used only to tell the people who run GV One that something broke.
 * It is a separate LINE account from GV Attendance (staff notifications), with its own token, its own monthly
 * allowance and no LINE_PAUSED switch, so pausing staff messages never silences an outage alert.
 *
 * Env:
 * - LINE_ALERT_CHANNEL_ACCESS_TOKEN: the account's Messaging API token. Missing = alerts go to the in-app bell only.
 * - LINE_ALERT_CHANNEL_SECRET: checks that webhook calls really come from LINE.
 * - LINE_ALERT_TO: comma-separated LINE user (or group) ids that receive alerts. The webhook tells a person their id.
 *
 * No "@/" imports: scripts/check-system-alert.mjs loads this file in plain Node.
 */

/** Overridable only so the check script can point it at a local fake LINE server. */
const apiBase = () => process.env.LINE_ALERT_API_BASE || "https://api.line.me";

/** The ids that receive alerts, from LINE_ALERT_TO (blank entries dropped). */
export function alertRecipients(): string[] {
  return (process.env.LINE_ALERT_TO ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** True when an alert can go out on LINE: a token and at least one recipient. */
export function isAlertLineReady(): boolean {
  return !!process.env.LINE_ALERT_CHANNEL_ACCESS_TOKEN && alertRecipients().length > 0;
}

/** Verifies the `x-line-signature` header of a webhook call against LINE_ALERT_CHANNEL_SECRET. */
export function verifyAlertSignature(rawBody: string, signature: string | null): boolean {
  const secret = process.env.LINE_ALERT_CHANNEL_SECRET;
  if (!secret || !signature) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("base64"));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** "sent" = LINE accepted it; "quota" = the month's allowance is used up; "failed" = any other error; "off" = not set up. */
export type AlertSendResult = "sent" | "quota" | "failed" | "off";

async function call(path: string, body: unknown): Promise<AlertSendResult> {
  const token = process.env.LINE_ALERT_CHANNEL_ACCESS_TOKEN;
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
  if (!process.env.LINE_ALERT_CHANNEL_ACCESS_TOKEN || to.length === 0) return "off";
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
