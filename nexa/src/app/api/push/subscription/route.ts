import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/api/request";
import { ok, handleApiError } from "@/lib/api/response";
import { BadRequest } from "@/lib/api/errors";
import { removeSubscription, saveSubscription, setMutedGroups } from "@/features/push/service";

export const runtime = "nodejs";

const endpoint = z.string().url().max(2000);
const subscribeBody = z.object({
  subscription: z.object({
    endpoint,
    keys: z.object({ p256dh: z.string().min(1).max(300), auth: z.string().min(1).max(100) }),
  }),
});
const endpointBody = z.object({ endpoint });
const mutedBody = z.object({ endpoint, mutedGroups: z.array(z.string().max(30)).max(10) });

async function json(request: NextRequest) {
  return request.json().catch(() => null);
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireSession();
    const parsed = subscribeBody.safeParse(await json(request));
    if (!parsed.success) throw BadRequest("ข้อมูลการเปิดแจ้งเตือนไม่ถูกต้อง");
    return ok(await saveSubscription(session, parsed.data.subscription, request.headers.get("user-agent") ?? undefined, getRequestMeta(request)));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await requireSession();
    // api.del sends no body, so the endpoint comes in the query string.
    const parsed = endpointBody.safeParse({ endpoint: request.nextUrl.searchParams.get("endpoint") });
    if (!parsed.success) throw BadRequest("ข้อมูลไม่ถูกต้อง");
    return ok(await removeSubscription(session, parsed.data.endpoint, getRequestMeta(request)));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await requireSession();
    const parsed = mutedBody.safeParse(await json(request));
    if (!parsed.success) throw BadRequest("ข้อมูลไม่ถูกต้อง");
    return ok(await setMutedGroups(session, parsed.data.endpoint, parsed.data.mutedGroups));
  } catch (err) {
    return handleApiError(err);
  }
}
