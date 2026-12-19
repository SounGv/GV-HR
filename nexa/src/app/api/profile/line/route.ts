import type { NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/api/request";
import { ok, handleApiError } from "@/lib/api/response";
import { isLineLoginEnabled } from "@/lib/integrations/line-login";
import { unlinkMyLine } from "@/features/profile/service";

export const runtime = "nodejs";

/** Whether the one-tap "connect LINE" button can be offered (LINE Login channel configured). */
export async function GET() {
  try {
    await requireSession();
    return ok({ loginEnabled: isLineLoginEnabled() });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await requireSession();
    return ok(await unlinkMyLine(session, getRequestMeta(request)));
  } catch (err) {
    return handleApiError(err);
  }
}
