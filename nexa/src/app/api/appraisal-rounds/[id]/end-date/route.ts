import { type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guard";
import { endDateSchema } from "@/features/appraisal-round/schema";
import { changeRoundEndDate } from "@/features/appraisal-round/service";
import { ok, handleApiError } from "@/lib/api/response";
import { getRequestMeta } from "@/lib/api/request";

export const runtime = "nodejs";

/** "เลื่อนวันปิดรอบ": move the end day of a round that is OPEN or SCHEDULED (HR only). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission("campaign:update");
    const { id } = await params;
    const { endDate } = endDateSchema.parse(await req.json().catch(() => ({})));
    return ok(await changeRoundEndDate(session.companyId, session, id, endDate, getRequestMeta(req)));
  } catch (err) {
    return handleApiError(err);
  }
}
