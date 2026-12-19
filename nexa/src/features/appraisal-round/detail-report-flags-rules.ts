/**
 * Pure helpers of the "who to talk to first" list and the reliability marks of the detailed evaluation report
 * (docs/mockups/appraisal-report-v3.html). Display only: no score is recalculated or stored, and nothing here changes how a round is
 * scored. No imports, so `node --experimental-strip-types scripts/check-detail-report-flags.mjs` can run it.
 *
 * The four limits are starting values from the mock, NOT agreed with HR: they must stay parameters (HR sets them), never constants
 * buried in a component.
 */

export interface FlagLimits {
  /** A fall over three months in a row counts when the total fall is at least this many points. */
  drop: number;
  /** Raters whose sheets are further apart than this many points "disagree". */
  gap: number;
  /** Fewer raters than this is "few" (also where anonymous comments stay hidden). */
  few: number;
  /** A change from last month up to this many points either way is "normal", not a rise or a fall. */
  band: number;
}

export const DEFAULT_FLAG_LIMITS: FlagLimits = { drop: 4, gap: 20, few: 3, band: 3 };

export type Reliability = "solid" | "mixed" | "few" | "single" | "none";

/**
 * How far the person's score can be trusted on its own, from how many raters answered and how far apart their sheets are.
 * `range` is the highest sheet percent minus the lowest, null when fewer than two sheets can be compared (a round copied from Favpo
 * has no sheets of its own, only the number of raters it reported).
 */
export function reliabilityOf(raters: number, range: number | null, limits: FlagLimits = DEFAULT_FLAG_LIMITS): Reliability {
  if (raters <= 0) return "none";
  if (raters === 1) return "single";
  if (range !== null && range > limits.gap) return "mixed";
  if (raters < limits.few) return "few";
  return "solid";
}

export type FlagKind = "decline" | "disagree" | "few";
export interface Flag {
  kind: FlagKind;
  /** decline: points lost over the three months; disagree: points between the lowest and highest sheet; few: number of raters. */
  value: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Reasons to talk to this person, in the order the list shows them. `history` is the score of each round oldest first with the
 * chosen round LAST (null where not scored). A fall counts only when the last four rounds all have a score, each lower than the
 * one before, and the total fall reaches `limits.drop`.
 */
export function flagsFor(history: readonly (number | null)[], raters: number, range: number | null, limits: FlagLimits = DEFAULT_FLAG_LIMITS): Flag[] {
  const flags: Flag[] = [];
  const tail = history.slice(-4);
  if (tail.length === 4 && tail.every((v): v is number => v !== null) && tail[0] > tail[1] && tail[1] > tail[2] && tail[2] > tail[3]) {
    const fall = r1(tail[0] - tail[3]);
    if (fall >= limits.drop) flags.push({ kind: "decline", value: fall });
  }
  if (raters >= 2 && range !== null && range > limits.gap) flags.push({ kind: "disagree", value: r1(range) });
  if (raters > 0 && raters < limits.few) flags.push({ kind: "few", value: raters });
  return flags;
}

/** True when the change from last month is small enough to call normal: shown as "in the usual range", without an arrow. */
export function isNormalChange(delta: number | null, limits: FlagLimits = DEFAULT_FLAG_LIMITS): boolean {
  return delta !== null && Math.abs(delta) <= limits.band;
}

/** The list order: more reasons first, then the lower score first, then by name so the order never jumps between visits. */
export function byAttention<T extends { flags: readonly Flag[]; score: number; name: string }>(a: T, b: T): number {
  return b.flags.length - a.flags.length || a.score - b.score || a.name.localeCompare(b.name, "th");
}
