import { type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guard";
import { defaultShiftSetSchema } from "@/features/shift/schema";
import { listDefaultShifts, setDefaultShifts } from "@/features/shift/default-service";
import { ok, handleApiError } from "@/lib/api/response";
import { getRequestMeta } from "@/lib/api/request";

export const runtime = "nodejs";

export async function GET() {
  try {
    // Company-wide list of standing shifts: only for people who edit shifts.
    const session = await requirePermission("shift:create");
    return ok(await listDefaultShifts(session.companyId));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await requirePermission("shift:update");
    const input = defaultShiftSetSchema.parse(await req.json().catch(() => ({})));
    return ok(await setDefaultShifts(session.companyId, session, input, getRequestMeta(req)));
  } catch (err) {
    return handleApiError(err);
  }
}
