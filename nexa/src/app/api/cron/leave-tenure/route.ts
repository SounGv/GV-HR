import { type NextRequest, NextResponse } from "next/server";
import { runTenureJobs } from "@/features/leave/tenure-service";
import { constantTimeEqual } from "@/lib/auth/bearer-token";

export const runtime = "nodejs";
// A run changes people one at a time, so give it a full minute.
export const maxDuration = 60;

/**
 * Triggered by Vercel Cron (see `vercel.json`): once HR has confirmed the annual-leave-by-years-of-service rule,
 * raises each person's annual leave on their anniversary. Does nothing before that first confirmation.
 */
export async function GET(req: NextRequest) {
  const expected = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!expected || !auth || !constantTimeEqual(auth, `Bearer ${expected}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runTenureJobs());
}
