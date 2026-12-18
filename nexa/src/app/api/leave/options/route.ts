import { requirePermission } from "@/lib/auth/guard";
import { requireEmployeeId } from "@/lib/auth/employee";
import { canTakeMaternity } from "@/features/leave/service";
import { ok, handleApiError } from "@/lib/api/response";

export const runtime = "nodejs";

/** What the leave form should offer this person (today: whether the maternity type is theirs to pick). */
export async function GET() {
  try {
    const session = await requirePermission("leave:read");
    const maternity = await canTakeMaternity(session.companyId, requireEmployeeId(session));
    return ok({ maternity });
  } catch (err) {
    return handleApiError(err);
  }
}
