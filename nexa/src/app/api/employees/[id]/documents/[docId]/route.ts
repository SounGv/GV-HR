import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/api/request";
import { ok, handleApiError } from "@/lib/api/response";
import { employeeDocumentExpirySchema } from "@/features/employee-document/schema";
import { removeEmployeeDocument, setEmployeeDocumentExpiry } from "@/features/employee-document/service";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string; docId: string }> };

export async function DELETE(request: NextRequest, { params }: Ctx) {
  try {
    const session = await requirePermission("employee:update");
    const { id, docId } = await params;
    return ok(await removeEmployeeDocument(session.companyId, session, id, docId, getRequestMeta(request)));
  } catch (err) {
    return handleApiError(err);
  }
}

/** Sets or clears the expiry date of one document: `{ expiresAt: "YYYY-MM-DD" | null }`. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  try {
    const session = await requirePermission("employee:update");
    const { id, docId } = await params;
    const input = employeeDocumentExpirySchema.parse(await request.json());
    return ok(await setEmployeeDocumentExpiry(session.companyId, session, id, docId, input, getRequestMeta(request)));
  } catch (err) {
    return handleApiError(err);
  }
}
