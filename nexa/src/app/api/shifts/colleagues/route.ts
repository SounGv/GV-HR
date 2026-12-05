import { requirePermission } from "@/lib/auth/guard";
import { listSwapColleagues } from "@/features/shift/service";
import { ok, handleApiError } from "@/lib/api/response";

export const runtime = "nodejs";

/**
 * Colleagues for the swap-shift picker. Guarded by `shift:read` (not `employee:read`) so a plain
 * employee can pick who covers their shift; returns only id, display name and code, without the asker.
 */
export async function GET() {
  try {
    const session = await requirePermission("shift:read");
    const records = await listSwapColleagues(session.companyId, session.employeeId ?? null);
    return ok(records);
  } catch (err) {
    return handleApiError(err);
  }
}
