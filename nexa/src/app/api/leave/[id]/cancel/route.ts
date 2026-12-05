import { type NextRequest } from "next/server";
import { requireAnyPermission } from "@/lib/auth/guard";
import { cancelLeave } from "@/features/leave/service";
import { ok, handleApiError } from "@/lib/api/response";
import { getRequestMeta } from "@/lib/api/request";

export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    // leave:create for your own request; leave:approve so an HR account without an employee record can cancel someone
    // else's approved leave. cancelLeave decides who may cancel what (leaveCancelProblem).
    const session = await requireAnyPermission(["leave:create", "leave:approve"]);
    const { id } = await params;
    const record = await cancelLeave(session.companyId, session, id, getRequestMeta(req));
    return ok(record);
  } catch (err) {
    return handleApiError(err);
  }
}
