/**
 * Pure rules for a rater's answers (no imports; checked by
 * `node --experimental-strip-types scripts/check-appraisal-round.mjs`).
 */

export type SnapAnswerType = "RATING" | "CHOICE" | "MULTI_CHOICE" | "SHORT_TEXT" | "PARAGRAPH";
export type AnswerValue = number | string | string[];

export interface SnapQuestion {
  id: string;
  text: string;
  helpText: string | null;
  answerType: SnapAnswerType;
  options: { value: string; label: string }[] | null;
  weight: number;
  required: boolean;
  /** Rater types that see this question; empty means everyone. */
  visibleTo: string[];
  /** RATING only: what each score looks like for this question (rounds opened before this existed have none). */
  levelDescriptions?: { score: number; text: string }[] | null;
  /** Section (หมวด) name; absent or null = none. */
  section?: string | null;
}

export interface Answer {
  questionId: string;
  value: AnswerValue;
  /** RATING only: the example the rater wrote for this score. */
  note?: string;
}

export const SHORT_MAX = 500;
export const NOTE_MAX = 1000;
export const PARAGRAPH_MAX = 4000;

/** The questions this kind of rater is asked. */
export const visibleQuestions = (questions: readonly SnapQuestion[], raterType: string): SnapQuestion[] =>
  questions.filter((q) => q.visibleTo.length === 0 || q.visibleTo.includes(raterType));

/** Returns a cleaned value when `value` is a valid answer to `q`, otherwise null (treated as unanswered). */
function cleanValue(q: SnapQuestion, value: unknown, ratingMax: number): AnswerValue | null {
  switch (q.answerType) {
    case "RATING": {
      const n = typeof value === "number" ? value : Number(value);
      return Number.isInteger(n) && n >= 1 && n <= ratingMax ? n : null;
    }
    case "CHOICE":
      return typeof value === "string" && (q.options ?? []).some((o) => o.value === value) ? value : null;
    case "MULTI_CHOICE": {
      if (!Array.isArray(value)) return null;
      const allowed = new Set((q.options ?? []).map((o) => o.value));
      const picked = [...new Set(value.filter((v): v is string => typeof v === "string" && allowed.has(v)))];
      return picked.length ? picked : null;
    }
    case "SHORT_TEXT":
      return typeof value === "string" && value.trim() ? value.trim().slice(0, SHORT_MAX) : null;
    case "PARAGRAPH":
      return typeof value === "string" && value.trim() ? value.trim().slice(0, PARAGRAPH_MAX) : null;
  }
}

/** Keeps only valid answers to questions this rater actually sees; anything else is dropped. Safe for saving a partial draft. */
export function cleanAnswers(
  questions: readonly SnapQuestion[],
  raterType: string,
  answers: readonly { questionId: string; value: unknown }[],
  ratingMax: number,
): Answer[] {
  const asked = new Map(visibleQuestions(questions, raterType).map((q) => [q.id, q]));
  const out = new Map<string, Answer>();
  for (const a of answers) {
    const q = asked.get(a.questionId);
    if (!q) continue;
    const value = cleanValue(q, a.value, ratingMax);
    if (value === null) continue;
    const raw = (a as { note?: unknown }).note;
    const note = q.answerType === "RATING" && typeof raw === "string" ? raw.trim().slice(0, NOTE_MAX) : "";
    out.set(q.id, note ? { questionId: q.id, value, note } : { questionId: q.id, value });
  }
  return [...out.values()];
}

/** A lowest-score answer that still needs its example (only when the form asks for one). */
export const needsNote = (q: SnapQuestion, a: Answer | undefined, noteAtLowest: boolean): boolean =>
  noteAtLowest && q.answerType === "RATING" && a?.value === 1 && !a.note?.trim();

/**
 * A sheet's status after a save: submitted, started (a draft with at least one answer), or not started (a draft with none,
 * e.g. after the rater took back the only score they had tapped).
 */
export function draftStatus(submit: boolean, answered: number): "SUBMITTED" | "IN_PROGRESS" | "PENDING" {
  if (submit) return "SUBMITTED";
  return answered > 0 ? "IN_PROGRESS" : "PENDING";
}

/** Each question this rater still has to answer: its place in the visible list (0-based) and the Thai label. */
function missingItems(
  questions: readonly SnapQuestion[],
  raterType: string,
  answers: readonly Answer[],
  opts: { noteAtLowest?: boolean },
): { index: number; label: string }[] {
  const byId = new Map(answers.map((a) => [a.questionId, a]));
  return visibleQuestions(questions, raterType).flatMap((q, index) => {
    const n = index + 1;
    if (q.required && !byId.has(q.id)) return [{ index, label: `ข้อ ${n}` }];
    if (needsNote(q, byId.get(q.id), !!opts.noteAtLowest)) return [{ index, label: `ข้อ ${n} (ต้องมีตัวอย่าง)` }];
    return [];
  });
}

/** What is still missing before this rater can submit (empty = ready). */
export function unansweredRequired(
  questions: readonly SnapQuestion[],
  raterType: string,
  answers: readonly Answer[],
  opts: { noteAtLowest?: boolean } = {},
): string[] {
  return missingItems(questions, raterType, answers, opts).map((m) => m.label);
}

/** Where the first missing question sits in the visible list (0-based), or null when the sheet is ready to send. */
export function firstMissingIndex(
  questions: readonly SnapQuestion[],
  raterType: string,
  answers: readonly Answer[],
  opts: { noteAtLowest?: boolean } = {},
): number | null {
  return missingItems(questions, raterType, answers, opts)[0]?.index ?? null;
}

/** ["ข้อ 2", "ข้อ 3", "ข้อ 5 (ต้องมีตัวอย่าง)"] → "ข้อ 2 3 และ 5 (ต้องมีตัวอย่าง)" for a Thai sentence. */
export function joinMissing(missing: readonly string[]): string {
  const parts = missing.map((m, i) => (i === 0 ? m : m.replace(/^ข้อ /, "")));
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(" ")} และ ${parts[parts.length - 1]}`;
}

export interface QuestionSummary {
  questionId: string;
  text: string;
  section: string | null;
  answerType: SnapAnswerType;
  /** How many raters answered this question. */
  count: number;
  /** RATING only: plain average of the scores (not weighted, no grade). */
  average: number | null;
  /** CHOICE / MULTI_CHOICE: how many raters picked each option. */
  options: { label: string; count: number }[];
  /** SHORT_TEXT / PARAGRAPH: the written answers, without who wrote them. */
  texts: string[];
  /** RATING only: how many raters gave each score, highest score first. */
  scores: { score: number; count: number }[];
  /** RATING only: the examples raters wrote, with the score they gave (no names). */
  notes: { score: number; text: string }[];
  /** RATING only: the question's own score descriptions, frozen with the round. */
  levelDescriptions: { score: number; text: string }[] | null;
}

/**
 * Summarises one group of raters (e.g. all the peers) per question they were asked.
 * `sets` holds each rater's saved answers. Averages are plain means: weighting and
 * grading are left out until HR confirms how they should work.
 */
export function summarizeAnswers(
  questions: readonly SnapQuestion[],
  raterType: string,
  sets: readonly (readonly Answer[])[],
  ratingMax = 5,
): QuestionSummary[] {
  return visibleQuestions(questions, raterType).map((q) => {
    const mine = sets.flatMap((set) => set.filter((a) => a.questionId === q.id));
    const values = mine.map((a) => a.value);
    const numbers = values.filter((v): v is number => typeof v === "number");
    const picks = new Map<string, number>();
    for (const v of values) {
      for (const p of Array.isArray(v) ? v : typeof v === "string" ? [v] : []) picks.set(p, (picks.get(p) ?? 0) + 1);
    }
    const isChoice = q.answerType === "CHOICE" || q.answerType === "MULTI_CHOICE";
    return {
      questionId: q.id,
      text: q.text,
      section: q.section ?? null,
      answerType: q.answerType,
      count: values.length,
      average: q.answerType === "RATING" && numbers.length ? Math.round((numbers.reduce((s, n) => s + n, 0) / numbers.length) * 100) / 100 : null,
      options: isChoice ? (q.options ?? []).map((o) => ({ label: o.label, count: picks.get(o.value) ?? 0 })) : [],
      texts: q.answerType === "SHORT_TEXT" || q.answerType === "PARAGRAPH" ? values.filter((v): v is string => typeof v === "string") : [],
      scores:
        q.answerType === "RATING"
          ? Array.from({ length: ratingMax }, (_, i) => ratingMax - i).map((score) => ({ score, count: numbers.filter((n) => n === score).length }))
          : [],
      notes:
        q.answerType === "RATING"
          ? mine.filter((a) => typeof a.value === "number" && a.note?.trim()).map((a) => ({ score: a.value as number, text: a.note!.trim() }))
          : [],
      levelDescriptions: q.answerType === "RATING" ? (q.levelDescriptions ?? null) : null,
    };
  });
}
