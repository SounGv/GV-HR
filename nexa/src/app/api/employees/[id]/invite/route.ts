import { type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/api/request";
import { ok, handleApiError } from "@/lib/api/response";
import { createEmployeeInvite, employeeInviteSchema } from "@/features/employee/invite";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/**
 * HR makes the one-time login link for an employee (creating their login account when there is none).
 * The link is in the response once; only its hash is stored. Body is optional: { username?: string }.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const session = await requirePermission("employee:update");
    const { id } = await params;
    const input = employeeInviteSchema.parse(await req.json().catch(() => ({})));
    const result = await createEmployeeInvite(session.companyId, id, input, session, getRequestMeta(req));
    return ok(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}
