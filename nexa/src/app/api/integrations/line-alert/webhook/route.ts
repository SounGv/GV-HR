import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { alertRecipients, replyAlert, verifyAlertSignature } from "@/lib/integrations/line-alert";

export const runtime = "nodejs";

interface LineEvent {
  type: string;
  replyToken?: string;
  source?: { type?: string; userId?: string; groupId?: string };
  message?: { type: string; text?: string };
}

/**
 * Webhook of the LINE account "GV One แจ้งเตือนระบบ" (set as its webhook URL in LINE Developers).
 * LINE's servers call it directly, so it checks the x-line-signature header (LINE_ALERT_CHANNEL_SECRET)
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

  const recipients = alertRecipients();
  for (const event of events) {
    if (!event.replyToken) continue;
    const userId = event.source?.type === "user" ? event.source.userId : undefined;
    const groupId = event.source?.type === "group" ? event.source.groupId : undefined;

    const text = event.type === "message" && event.message?.type === "text" ? event.message.text?.trim() : undefined;
    if (groupId) {
      // In a group the account stays quiet except when invited, or asked for the group's id or a test.
      if (text === "ทดสอบ" && recipients.includes(groupId)) {
        await replyAlert(event.replyToken, "✅ เชื่อมแล้ว กลุ่มนี้จะได้รับแจ้งเตือนเมื่อ GV One มีปัญหา");
      } else if (event.type === "join" || text === "รหัส" || text === "ทดสอบ") {
        await replyAlert(event.replyToken, idMessage("กลุ่มนี้", groupId, recipients.includes(groupId)));
      }
      continue;
    }
    if (!userId) continue;
    if (text === "ทดสอบ" && recipients.includes(userId)) {
      await replyAlert(event.replyToken, "✅ เชื่อมแล้ว บัญชีนี้จะได้รับแจ้งเตือนเมื่อ GV One มีปัญหา");
      continue;
    }
    if (event.type === "follow" || (event.type === "message" && event.message?.type === "text")) {
      await replyAlert(event.replyToken, idMessage("คุณ", userId, recipients.includes(userId)));
    }
  }
  return NextResponse.json({ ok: true });
}

function idMessage(who: string, id: string, listed: boolean): string {
  return listed
    ? `${who}รับแจ้งเตือนจาก GV One อยู่แล้ว พิมพ์ ทดสอบ เพื่อเช็กการเชื่อมต่อ`
    : `รหัส LINE ของ${who}:\n${id}\n\nส่งรหัสนี้ให้ผู้ดูแลระบบใส่ในค่าตั้งของเว็บ ช่อง LINE_ALERT_TO แล้ว${who}จะได้รับแจ้งเตือนเมื่อ GV One มีปัญหา`;
}
