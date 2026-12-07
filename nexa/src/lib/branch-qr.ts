import { createHmac, timingSafeEqual } from "node:crypto";

/** What the printed office QR starts with; the app strips it and sends the rest as `qrBranchId`. */
export const BRANCH_QR_PREFIX = "NEXA-CHECKIN:";

/**
 * The branch id alone is no proof of standing at the office: staff can read their own branch id, so anyone could send it
 * from home. The QR therefore carries `<branchId>.<signature>`, signed with a key only the server holds (derived from the
 * access secret, with its own label so it cannot be confused with a login token). Only someone who saw the printed
 * code can present a valid one.
 */
function signature(branchId: string): string {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error("Missing required secret env var: JWT_ACCESS_SECRET");
  return createHmac("sha256", secret).update(`branch-qr:${branchId}`).digest("base64url").slice(0, 32);
}

/** The text to put in the QR for a branch (after BRANCH_QR_PREFIX). */
export function signBranchQr(branchId: string): string {
  return `${branchId}.${signature(branchId)}`;
}

/** The branch id inside a scanned code, or null when the signature is missing or wrong. */
export function verifyBranchQr(scanned: string): string | null {
  const dot = scanned.lastIndexOf(".");
  if (dot <= 0) return null;
  const branchId = scanned.slice(0, dot);
  const given = Buffer.from(scanned.slice(dot + 1));
  const expected = Buffer.from(signature(branchId));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return branchId;
}
