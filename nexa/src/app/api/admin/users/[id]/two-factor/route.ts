import { type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guard";
import { resetTwoFactor } from "@/features/admin/service";
import { ok, handleApiError } from "@/lib/api/response";
import { getRequestMeta } from "@/lib/api/request";

export const runtime = "nodejs";

/** Turns off another user's 2FA (lost phone, no recovery code). Super Admin only; see resetTwoFactor. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission("admin:update");
    const { id } = await params;
    await resetTwoFactor(session.companyId, session, id, getRequestMeta(req));
    return ok({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
