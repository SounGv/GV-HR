import { type NextRequest } from "next/server";
import { ok, handleApiError } from "@/lib/api/response";
import { getRequestMeta } from "@/lib/api/request";
import { claimAccount, claimSchema } from "@/features/account-claim/service";

export const runtime = "nodejs";

/**
 * Public (listed in middleware PUBLIC_API): the /open page. An employee sends first name, surname and nickname and,
 * when all three match one person who has not signed in yet, gets that person's user name and a new password once.
 * The answer carries a password, so it is never cached and never logged.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const input = claimSchema.parse(body);
    const result = await claimAccount(input, getRequestMeta(req));
    return ok(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}
