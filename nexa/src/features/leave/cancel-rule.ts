/**
 * Who may cancel a leave request, and until when (no imports, so the server, the screens and
 * `node --experimental-strip-types scripts/check-leave-rules.mjs` all use the same rule).
 *
 * - The employee may cancel their own PENDING request at any time.
 * - The employee may cancel their own APPROVED leave only while it has not started yet
 *   (its start date is after today in Bangkok). Once it has started, HR does it.
 * - HR-level approvers (`leave:approve`) may cancel any APPROVED leave; the days go back as before.
 */

export const LEAVE_STARTED_MESSAGE = "ใบลานี้เริ่มไปแล้ว ยกเลิกเองไม่ได้ ติดต่อ HR";
export const NOT_OWN_MESSAGE = "ยกเลิกได้เฉพาะคำขอของตนเอง";

export interface LeaveCancelInput {
  status: string;
  /** The leave's first day: a @db.Date value (UTC midnight) or its ISO string from the API. */
  startDate: Date | string;
  /** Today's Bangkok calendar date as UTC midnight (`bangkokParts().dateUTC`). */
  todayBangkok: Date;
  /** The request belongs to the person cancelling. */
  isOwn: boolean;
  /** The person cancelling holds `leave:approve`. */
  isHr: boolean;
}

const dayKey = (d: Date | string) => (typeof d === "string" ? d : d.toISOString()).slice(0, 10);

/** Why this cancel is not allowed, or null when it is. */
export function leaveCancelProblem(i: LeaveCancelInput): string | null {
  if (i.status !== "PENDING" && i.status !== "APPROVED") return "คำขอนี้ยกเลิกไม่ได้";
  if (i.status === "PENDING") return i.isOwn ? null : NOT_OWN_MESSAGE;
  if (i.isHr) return null;
  if (!i.isOwn) return NOT_OWN_MESSAGE;
  return dayKey(i.startDate) > dayKey(i.todayBangkok) ? null : LEAVE_STARTED_MESSAGE;
}
