import { type NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guard";
import { applyTenureEntitlements, previewTenureEntitlements } from "@/features/leave/tenure-service";
import { ok, handleApiError } from "@/lib/api/response";
import { getRequestMeta } from "@/lib/api/request";

export const runtime = "nodejs";
// One person at a time (the database allows one query at a time), so give a full run a minute.
export const maxDuration = 60;

const yearQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
const applyBody = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  expectedChanges: z.coerce.number().int().min(0).max(5000),
});

/** DryRun of the annual-leave-by-years-of-service rule for one year. Reads only. HR only. */
export async function GET(req: NextRequest) {
  try {
    const session = await requirePermission("employee:update");
    const q = yearQuery.parse(Object.fromEntries(req.nextUrl.searchParams.entries()));
    return ok(await previewTenureEntitlements(session.companyId, q.year));
  } catch (err) {
    return handleApiError(err);
  }
}

/** Writes the rule's rows after HR has seen the preview; refused if the data changed since. HR only, audit-logged. */
export async function POST(req: NextRequest) {
  try {
    const session = await requirePermission("employee:update");
    const body = applyBody.parse(await req.json().catch(() => ({})));
    return ok(await applyTenureEntitlements(session.companyId, session.sub, body, getRequestMeta(req)));
  } catch (err) {
    return handleApiError(err);
  }
}
