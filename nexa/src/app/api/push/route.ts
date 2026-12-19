import type { NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/guard";
import { ok, handleApiError } from "@/lib/api/response";
import { vapidPublicKey } from "@/lib/integrations/web-push";
import { getPushStatus } from "@/features/push/service";

export const runtime = "nodejs";

/** Whether Web Push is switched on for the server, the public key the browser needs, and this phone's switches. */
export async function GET(request: NextRequest) {
  try {
    const session = await requireSession();
    const endpoint = request.nextUrl.searchParams.get("endpoint") ?? undefined;
    const status = await getPushStatus(session, endpoint);
    return ok({ ...status, publicKey: status.configured ? vapidPublicKey() : null });
  } catch (err) {
    return handleApiError(err);
  }
}
