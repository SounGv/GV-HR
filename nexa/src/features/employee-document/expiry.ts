/**
 * Expiry reminders for employee documents (A4, owner 18 Dec 2026): ID card, employment contract and work permit are
 * reminded 30 days before they expire and again 7 days before, to HR and to the employee the document belongs to.
 * Pure date logic only, so scripts/check-document-expiry.mjs can test it without a database.
 */
import type { EmployeeDocumentType } from "./types";

/** Document types that carry an expiry date and are reminded. A degree does not expire; "other" is not reminded. */
export const EXPIRY_REMINDER_TYPES: readonly EmployeeDocumentType[] = ["ID_CARD", "CONTRACT", "WORK_PERMIT"];

/** Days before the expiry date that a reminder goes out, largest first. */
export const EXPIRY_REMINDER_STAGES = [30, 7] as const;
export type ExpiryReminderStage = (typeof EXPIRY_REMINDER_STAGES)[number];

/** Whether "YYYY-MM-DD" is a real calendar date: 2026-02-31 is not (a date parser would roll it over to 3 March). */
export function isRealDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const MS_PER_DAY = 86_400_000;
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/** Whole days from `today` to `expiresAt` (both calendar dates as UTC midnight): 0 = expires today, negative = expired. */
export function daysUntilExpiry(expiresAt: Date, today: Date): number {
  return Math.round((utcDay(expiresAt) - utcDay(today)) / MS_PER_DAY);
}

/**
 * The reminder to send today, or null. A stage is due once the days left reach it and it has not been sent yet
 * (`lastStage` is the smallest stage sent so far). A document that already expired is not reminded: HR sees it on the
 * list instead. When the job missed days, only the nearest stage goes out, never two messages on one day.
 */
export function dueReminderStage(daysLeft: number, lastStage: number | null): ExpiryReminderStage | null {
  if (daysLeft < 0) return null;
  let due: ExpiryReminderStage | null = null;
  for (const stage of EXPIRY_REMINDER_STAGES) if (daysLeft <= stage) due = stage;
  if (due === null) return null;
  if (lastStage !== null && lastStage <= due) return null;
  return due;
}

/** What the list shows beside a document's expiry date. */
export function expiryStatus(daysLeft: number): { tone: "expired" | "soon" | "ok"; label: string } {
  if (daysLeft < 0) return { tone: "expired", label: `หมดอายุแล้ว ${-daysLeft} วัน` };
  if (daysLeft === 0) return { tone: "expired", label: "หมดอายุวันนี้" };
  if (daysLeft <= EXPIRY_REMINDER_STAGES[0]) return { tone: "soon", label: `อีก ${daysLeft} วัน` };
  return { tone: "ok", label: `อีก ${daysLeft} วัน` };
}

/** The notification text for one document. */
export function expiryReminderText(input: { docLabel: string; employeeName: string; daysLeft: number; forOwner: boolean }) {
  const when = input.daysLeft === 0 ? "วันนี้" : `ในอีก ${input.daysLeft} วัน`;
  return input.forOwner
    ? { title: `${input.docLabel} ของคุณจะหมดอายุ${when}`, body: "ต่ออายุแล้วส่งสำเนาใหม่ให้ HR" }
    : { title: `${input.docLabel} ของ ${input.employeeName} จะหมดอายุ${when}`, body: "ตามให้พนักงานต่ออายุ แล้วแนบไฟล์ใหม่ในหน้าพนักงาน" };
}
