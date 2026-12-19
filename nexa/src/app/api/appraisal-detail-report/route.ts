import { type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guard";
import { getDetailOverview, getDetailPerson } from "@/features/appraisal-round/detail-report-service";
import { ok, handleApiError } from "@/lib/api/response";

export const runtime = "nodejs";

/**
 * The detailed evaluation report. `?roundId=` gives the overview (people, teams, history); adding `&participantId=` gives
 * one person's sheet-by-sheet detail with the names of the raters. HR only (`campaign:update`); read only.
 */
export async function GET(req: NextRequest) {
  const t0 = performance.now();
  try {
    const session = await requirePermission("campaign:update");
    const tAuth = performance.now();
    const q = req.nextUrl.searchParams;
    const roundId = q.get("roundId");
    const participantId = q.get("participantId");
    const data = roundId && participantId ? await getDetailPerson(session.companyId, roundId, participantId) : await getDetailOverview(session.companyId, roundId);
    const tData = performance.now();
    const res = ok(data);
    // Server-Timing lets the browser's network panel show where the time went (sign-in check, data, building the reply); it carries no data.
    res.headers.set("Server-Timing", `auth;dur=${Math.round(tAuth - t0)}, data;dur=${Math.round(tData - tAuth)}, reply;dur=${Math.round(performance.now() - tData)}`);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
