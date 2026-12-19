import { sendNotification, setVapidDetails } from "web-push";

/**
 * Web Push (VAPID). Off until all three variables are set, so the app builds and runs without them:
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (a mailto: or https: address of the company)
 * Make the key pair with `npm run vapid`. The private key goes only in the server's environment.
 */
let configured: boolean | null = null;

export function isWebPushConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
}

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function ensureConfigured(): boolean {
  if (configured !== null) return configured;
  if (!isWebPushConfigured()) {
    configured = false;
    return false;
  }
  setVapidDetails(
    process.env.VAPID_SUBJECT as string,
    process.env.VAPID_PUBLIC_KEY as string,
    process.env.VAPID_PRIVATE_KEY as string,
  );
  configured = true;
  return true;
}

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushResult = "sent" | "gone" | "failed";

/** Sends one message. "gone" means the phone no longer accepts it (HTTP 404/410): delete that subscription. */
export async function sendWebPush(
  target: PushTarget,
  payload: { title: string; body: string; url: string; tag: string },
): Promise<PushResult> {
  if (!ensureConfigured()) return "failed";
  try {
    await sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify(payload),
      { TTL: 60 * 60 * 24, timeout: 8000, urgency: "normal" },
    );
    return "sent";
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    return status === 404 || status === 410 ? "gone" : "failed";
  }
}
