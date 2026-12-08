import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { alertSetupReply, replyAlert, verifyAlertSignature } from "@/lib/integrations/line-alert";

export const runtime = "nodejs";

interface LineEvent {
  type: string;
  replyToken?: string;
  source?: { type?: string; userId?: string; groupId?: string };
  message?: { type: string; text?: string };
}

/**
 * Webhook of the LINE account used for GV One outage alerts.
 * LINE's servers call it directly, so it checks the x-line-signature header
 * instead of a session; middleware.ts lets it through for that reason.
 *
 * It only answers, with free replies:
 * - someone adds the account as a friend, or types anything in a one-to-one chat: their LINE id and
 *   whether it is already in LINE_ALERT_TO, so the owner can copy it into Vercel;
 * - in a group: when invited, or when someone types "รหัส" or "ทดสอบ", the group's id (other chat is ignored);
 * - a recipient (person or group) types "ทดสอบ": confirms the account can talk to them.
 * Alerts themselves are pushed by lib/system-alert, never from here.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifyAlertSignature(rawBody, request.headers.get("x-line-signature"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let events: LineEvent[] = [];
  try {
    events = (JSON.parse(rawBody) as { events?: LineEvent[] }).events ?? [];
  } catch {
    return NextResponse.json({ ok: true });
  }

  for (const event of events) {
    const text = alertSetupReply(event, "dedicated");
    if (text && event.replyToken) await replyAlert(event.replyToken, text);
  }
  return NextResponse.json({ ok: true });
}
