import { type NextRequest, NextResponse } from "next/server";
import { runDocumentExpiryReminders } from "@/features/employee-document/service";
import { constantTimeEqual } from "@/lib/auth/bearer-token";

export const runtime = "nodejs";
// One notification per HR holder per document, sent one at a time.
export const maxDuration = 60;

/**
 * Triggered by Vercel Cron (see `vercel.json`): reminds HR and the employee when an ID card, contract or work permit
 * is 30 days and then 7 days from expiry. Documents without an expiry date are skipped.
 */
export async function GET(req: NextRequest) {
  const expected = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!expected || !auth || !constantTimeEqual(auth, `Bearer ${expected}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runDocumentExpiryReminders());
}
