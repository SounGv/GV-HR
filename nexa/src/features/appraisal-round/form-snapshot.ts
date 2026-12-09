/**
 * The frozen copy of the forms a round uses (pure, no imports; checked by
 * `node --experimental-strip-types scripts/check-appraisal-round.mjs`).
 *
 * A round has one default form and people may each be rated with another one, so the
 * snapshot holds every form in use, keyed by form id.
 */

export interface FormSnap {
  id: string;
  name: string;
  version: number;
  ratingMax: number;
  /** The form's own score names when it had them at opening time; absent = system names. */
  ratingLabels?: unknown;
  /** The rater must write an example for the lowest score (absent on rounds opened before this existed). */
  noteAtLowest?: boolean;
  questions: {
    id: string;
    text: string;
    helpText: string | null;
    answerType: "RATING" | "CHOICE" | "MULTI_CHOICE" | "SHORT_TEXT" | "PARAGRAPH";
    options: { value: string; label: string }[] | null;
    weight: number;
    required: boolean;
    visibleTo: string[];
    levelDescriptions?: { score: number; text: string }[] | null;
    section?: string | null;
  }[];
}

export interface RoundSnapshot {
  defaultFormId: string;
  forms: Record<string, FormSnap>;
}

/** The form a person is rated with: their own choice, else the round's default. Null when the snapshot has neither. */
export function pickForm(snapshot: RoundSnapshot | null | undefined, participantFormId: string | null): FormSnap | null {
  if (!snapshot || !snapshot.forms) return null;
  return snapshot.forms[participantFormId ?? snapshot.defaultFormId] ?? snapshot.forms[snapshot.defaultFormId] ?? null;
}

/** Every distinct form a round needs: the default plus whatever people were given instead. */
export function formsInUse(defaultFormId: string, participantFormIds: readonly (string | null)[]): string[] {
  return [...new Set([defaultFormId, ...participantFormIds.filter((id): id is string => !!id)])];
}

/**
 * HR card / list label for a round's form. Prefer the frozen snapshot (what the round
 * actually scored with), strip a stale "(สเกล 1-N)" from the stored name, and show the
 * live ratingMax as “ให้คะแนน 1 ถึง N” (not English “scale”).
 */
export function displayFormName(
  live: { name: string; version: number } | null | undefined,
  snap: FormSnap | null | undefined,
): string {
  if (snap) {
    const base = snap.name.replace(/\s*\(สเกล\s*1-\d+\)\s*/gi, "").trim() || snap.name;
    return `${base} เวอร์ชัน ${snap.version} (ให้คะแนน 1 ถึง ${snap.ratingMax})`;
  }
  if (live) return `${live.name} เวอร์ชัน ${live.version}`;
  return "";
}
