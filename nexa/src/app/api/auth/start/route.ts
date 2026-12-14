import { type NextRequest } from "next/server";
import { ok, handleApiError } from "@/lib/api/response";
import { getStartLinkInfo } from "@/features/employee/invite";

export const runtime = "nodejs";

/**
 * Public (listed in middleware PUBLIC_API): the /start/[token] page asks whether its link still works.
 * Always the same shape { data: { state, displayName?, login? } }; never echoes the token. The password itself
 * is then set with POST /api/auth/reset-password { token, password }.
 */
export async function GET(req: NextRequest) {
  try {
    const info = await getStartLinkInfo(req.nextUrl.searchParams.get("token"));
    return ok(info, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}
