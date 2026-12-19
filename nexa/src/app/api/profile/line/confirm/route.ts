import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { requireSession } from "@/lib/auth/guard";
import { LINE_LINK_COOKIE } from "@/lib/auth/constants";
import { getRequestMeta } from "@/lib/api/request";
import { ok, handleApiError } from "@/lib/api/response";
import { BadRequest } from "@/lib/api/errors";
import { linkMyLine } from "@/features/profile/service";

export const runtime = "nodejs";

const body = z.object({ consent: z.literal(true) });

export async function POST(request: NextRequest) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw BadRequest("ต้องติ๊กยินยอมก่อนจึงจะเชื่อมต่อ LINE ได้");
    const jar = await cookies();
    const result = await linkMyLine(session, jar.get(LINE_LINK_COOKIE)?.value, getRequestMeta(request));
    jar.delete(LINE_LINK_COOKIE);
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
