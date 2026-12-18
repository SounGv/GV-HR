import { type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guard";
import { remindOne } from "@/features/appraisal-round/service";
import { ok, handleApiError } from "@/lib/api/response";
import { getRequestMeta } from "@/lib/api/request";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string; assignmentId: string }> };

/** "เตือนคนนี้": remind the rater who owns this job about all they have left in the round, at most once an hour. */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const session = await requirePermission("campaign:update");
    const { id, assignmentId } = await params;
    return ok(await remindOne(session.companyId, session, id, assignmentId, getRequestMeta(req)));
  } catch (err) {
    return handleApiError(err);
  }
}
