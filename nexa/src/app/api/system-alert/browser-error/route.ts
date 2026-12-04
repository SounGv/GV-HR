import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth/guard";
import { handleApiError, noContent } from "@/lib/api/response";
import { reportSystemError } from "@/lib/system-alert";

export const runtime = "nodejs";

const body = z.object({
  path: z.string().max(300),
  message: z.string().max(1000),
});

/**
 * A screen crashed in someone's browser (the error page "เปิดหน้านี้ไม่ได้" was shown) with no
 * server error behind it. Signed-in people only, so the public cannot fill the admins' LINE;
 * repeats are dropped by the reporter's once-an-hour rule.
 */
export async function POST(req: NextRequest) {
  try {
    await requireSession();
    const { path, message } = body.parse(await req.json());
    reportSystemError({ source: path, message, side: "browser" });
    return noContent();
  } catch (err) {
    return handleApiError(err);
  }
}
