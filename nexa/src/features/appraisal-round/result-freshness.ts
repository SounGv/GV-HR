/**
 * Whether a result would go out without answers sent after it was worked out (pure, no imports; checked by
 * `node --experimental-strip-types scripts/check-qa-eval.mjs`).
 *
 * HR can calculate while the round is still open. Answers that arrive afterwards are not in the stored result, and a person
 * who had no answers then stays ยังไม่คำนวณ and is left out of approving and publishing. Approving and publishing refuse
 * until HR calculates again; nothing here works a score out or changes one.
 */

export interface FreshnessRow {
  resultStatus: string;
  calculatedAt: Date | null;
  /** HR changed the score by hand: a recalculation keeps it, so it is not held up here. */
  adjustedAt: Date | null;
  /** Brought in from another system (Favpo): there is nothing here to work it out from again. */
  imported: boolean;
  /** submittedAt of each SUBMITTED answer sheet of this person. */
  submittedAt: readonly (Date | null)[];
}

/**
 * True when the row needs a new calculation before `from` results go out.
 * `lastRunStart` is when the latest calculation of the round started (null = never calculated).
 */
export function isStale(row: FreshnessRow, lastRunStart: Date | null, from: readonly string[]): boolean {
  if (row.resultStatus === "NOT_CALCULATED") {
    if (row.submittedAt.length === 0) return false;
    // Never calculated, or an answer came in after the last run: calculating now would give this person a score.
    return lastRunStart === null || row.submittedAt.some((s) => s !== null && s.getTime() > lastRunStart.getTime());
  }
  if (!from.includes(row.resultStatus)) return false;
  // An approved result was checked when it was approved, and the round is closed by then (no new answers). Calculating
  // skips approved rows, so holding one here could never be cleared and the round could not be published at all.
  if (row.resultStatus === "APPROVED") return false;
  if (row.imported || row.adjustedAt || !row.calculatedAt) return false;
  const at = row.calculatedAt.getTime();
  return row.submittedAt.some((s) => s !== null && s.getTime() > at);
}

export type StaleAction = "อนุมัติผล" | "ประกาศผล" | "อนุมัติผลและประกาศผล";

/** What HR is told: what happened, who (a few names), and what to do next. */
export function staleMessage(names: readonly string[], action: StaleAction): string {
  const shown = names.slice(0, 3).join(", ");
  const more = names.length > 3 ? ` และอีก ${names.length - 3} คน` : "";
  return `มีคำตอบที่ส่งเข้ามาหลังคำนวณผลครั้งล่าสุด ${names.length} คน (${shown}${more}) ผลที่มีอยู่ยังไม่รวมคำตอบเหล่านี้ กด คำนวณผล อีกครั้ง แล้วจึง${action}`;
}
