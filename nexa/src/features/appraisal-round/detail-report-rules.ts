/**
 * Small pure helpers for the detailed evaluation report (no imports; checked by
 * `node --experimental-strip-types scripts/check-detail-report.mjs`).
 */

export const r1 = (n: number) => Math.round(n * 10) / 10;

/** The shape of the report history that a time range cuts: everything in it runs oldest to newest, one entry per round. */
interface RangedHistory {
  rounds: unknown[];
  company: unknown[];
  teams: { values: unknown[] }[];
  people: { values: unknown[] }[];
  others?: { values: unknown[] }[];
}

/** The history from round `from` (an index, oldest is 0) to the newest; rounds before it are dropped from every series. */
export function sliceHistory<H extends RangedHistory>(h: H, from: number): H {
  const at = Math.min(Math.max(0, Math.floor(from)), Math.max(0, h.rounds.length - 1));
  return {
    ...h,
    rounds: h.rounds.slice(at),
    company: h.company.slice(at),
    teams: h.teams.map((t) => ({ ...t, values: t.values.slice(at) })),
    people: h.people.map((p) => ({ ...p, values: p.values.slice(at) })),
    ...(h.others ? { others: h.others.map((p) => ({ ...p, values: p.values.slice(at) })) } : {}),
  };
}

export type RangePreset = "3" | "6" | "all";

/** The index a quick range starts at: the last 3 rounds, the last 6, or all of them. */
export function presetFrom(roundCount: number, preset: RangePreset): number {
  if (preset === "all") return 0;
  return Math.max(0, roundCount - Number(preset));
}

export interface RoundHealth {
  /** Sheets submitted out of asked, as a percent (0 when none were asked). */
  submittedPct: number;
  /** Mean raters per person among people who have sheets in the system; null when nobody has. */
  avgRaters: number | null;
  /** People rated by exactly one person, who therefore have no second view. */
  oneRater: number;
  /** People with no sheet in the system (scores imported from the old system). */
  noSheets: number;
  /** Share of people whose raters wrote something, as a percent. */
  commentPct: number;
  /** Share of people at 100, as a percent. */
  atTopPct: number;
}

/** A few plain numbers on how well the round was run, from the same rows as the report. Display only. */
export function roundHealth(people: readonly { raters: number; comment: string; total: number }[], progress: { submitted: number; total: number }): RoundHealth {
  const withSheets = people.filter((p) => p.raters > 0);
  const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
  return {
    submittedPct: pct(progress.submitted, progress.total),
    avgRaters: withSheets.length === 0 ? null : r1(withSheets.reduce((s, p) => s + p.raters, 0) / withSheets.length),
    oneRater: withSheets.filter((p) => p.raters === 1).length,
    noSheets: people.length - withSheets.length,
    commentPct: pct(people.filter((p) => p.comment.trim() !== "").length, people.length),
    atTopPct: pct(people.filter((p) => p.total >= 100).length, people.length),
  };
}

/** Plain mean rounded to one decimal, or null for an empty list. */
export function meanOf(values: readonly number[]): number | null {
  return values.length === 0 ? null : r1(values.reduce((s, v) => s + v, 0) / values.length);
}

/** Competition ranking from the highest: equal scores share a rank and the next rank skips (100, 100, 90 is 1, 1, 3). */
export function ranksFor(values: readonly number[]): number[] {
  const sorted = [...values].sort((a, b) => b - a);
  return values.map((v) => sorted.indexOf(v) + 1);
}

/** Difference to one decimal, or null when either side is missing. */
export function deltaOf(now: number | null, before: number | null): number | null {
  return now === null || before === null ? null : r1(now - before);
}

export interface ScoredRow {
  roundId: string;
  employeeId: string;
  department: string;
  score: number;
}

export interface RoundStamp {
  id: string;
  /** Sortable time the round started (milliseconds). */
  at: number;
}

/**
 * The score a person got in the nearest round before `roundId` (rounds are compared by time), or null when they
 * were not scored in an earlier round.
 */
export function previousScore(rows: readonly ScoredRow[], rounds: readonly RoundStamp[], roundId: string, employeeId: string): number | null {
  const at = rounds.find((r) => r.id === roundId)?.at;
  if (at === undefined) return null;
  const earlier = rounds.filter((r) => r.at < at).sort((a, b) => b.at - a.at);
  for (const r of earlier) {
    const hit = rows.find((x) => x.roundId === r.id && x.employeeId === employeeId);
    if (hit) return hit.score;
  }
  return null;
}

/** The mean of a department in the nearest earlier round where it has anyone scored. */
export function previousDepartmentMean(rows: readonly ScoredRow[], rounds: readonly RoundStamp[], roundId: string, department: string): number | null {
  const at = rounds.find((r) => r.id === roundId)?.at;
  if (at === undefined) return null;
  const earlier = rounds.filter((r) => r.at < at).sort((a, b) => b.at - a.at);
  for (const r of earlier) {
    const m = meanOf(rows.filter((x) => x.roundId === r.id && x.department === department).map((x) => x.score));
    if (m !== null) return m;
  }
  return null;
}

/** Mean percent (0-100) per section over rating answers; sections with no rating answer are left out. */
export function sectionPercents(
  questions: readonly { id: string; answerType: string; section?: string | null }[],
  sheets: readonly { questionId?: unknown; value?: unknown }[][],
  ratingMax: number,
): Map<string, number> {
  const section = new Map(questions.filter((q) => q.answerType === "RATING").map((q) => [q.id, q.section?.trim() || "ทั่วไป"]));
  const sums = new Map<string, number[]>();
  for (const sheet of sheets) {
    for (const a of sheet) {
      if (typeof a.questionId !== "string" || typeof a.value !== "number") continue;
      const sec = section.get(a.questionId);
      if (!sec || a.value < 1 || a.value > ratingMax) continue;
      sums.set(sec, [...(sums.get(sec) ?? []), (a.value / ratingMax) * 100]);
    }
  }
  const out = new Map<string, number>();
  for (const [k, v] of sums) out.set(k, r1(v.reduce((s, x) => s + x, 0) / v.length));
  return out;
}

/** The colour group of a score on the report tables, as in the HR sheets (full marks green, then pale green, yellow, pink). Display only. */
export type ScoreTone = "full" | "high" | "mid" | "low";

export const SCORE_TONES: readonly { tone: ScoreTone; label: string; from: number }[] = [
  { tone: "full", label: "100", from: 100 },
  { tone: "high", label: "90-99", from: 90 },
  { tone: "mid", label: "80-89", from: 80 },
  { tone: "low", label: "ต่ำกว่า 80", from: 0 },
];

export function toneOf(percent: number): ScoreTone {
  return (SCORE_TONES.find((x) => percent >= x.from) ?? SCORE_TONES[SCORE_TONES.length - 1]!).tone;
}

const MONTHS: [string, string][] = [
  ["มกราคม", "ม.ค."],
  ["กุมภาพันธ์", "ก.พ."],
  ["มีนาคม", "มี.ค."],
  ["เมษายน", "เม.ย."],
  ["พฤษภาคม", "พ.ค."],
  ["มิถุนายน", "มิ.ย."],
  ["กรกฎาคม", "ก.ค."],
  ["สิงหาคม", "ส.ค."],
  ["กันยายน", "ก.ย."],
  ["ตุลาคม", "ต.ค."],
  ["พฤศจิกายน", "พ.ย."],
  ["ธันวาคม", "ธ.ค."],
];

/**
 * Which way a round rates: "up" when staff rate their manager (the ประเมินขึ้น preset, only SUBORDINATE raters, or a round brought in
 * from Favpo named "ลูกน้องประเมินหัวหน้า"), otherwise "down". The report compares a round only with rounds of the same kind, so a
 * month that has both does not mix managers' scores from their staff into everyone's monthly line.
 */
export type RoundKind = "down" | "up";

export function roundKind(raterTypes: readonly string[] | null | undefined, name: string): RoundKind {
  const types = raterTypes ?? [];
  if (types.length > 0 && types.every((t) => t === "SUBORDINATE")) return "up";
  return /ลูกน้อง\s*ประเมิน\s*หัวหน้า/.test(name) ? "up" : "down";
}

/**
 * The month a round is about as one sortable number (Buddhist year × 12 + month, January = 0), for the year calendar of the report:
 * from a name that starts with a Thai month and year, else from a short label such as "ก.ย. 69", else from the start date. Null when
 * none of them says.
 */
export function monthKeyOf(r: { name?: string | null; label?: string | null; dateIso?: string | null }): number | null {
  const named = r.name ? /^\s*(\S+)\s+(25\d{2})(?!\d)/.exec(r.name) : null;
  if (named) {
    const m = MONTHS.findIndex(([full]) => full === named[1]);
    if (m >= 0) return Number(named[2]) * 12 + m;
  }
  for (const text of [r.label, r.name]) {
    const short = text ? /^\s*(\S+)\s+(\d{2})(?!\d)/.exec(text) : null;
    if (!short) continue;
    const m = MONTHS.findIndex(([, s]) => s === short[1]);
    if (m >= 0) return (2500 + Number(short[2])) * 12 + m;
  }
  if (r.dateIso && /^\d{4}-\d{2}/.test(r.dateIso)) return (Number(r.dateIso.slice(0, 4)) + 543) * 12 + Number(r.dateIso.slice(5, 7)) - 1;
  return null;
}

/** "ก.ย. 69" for a month key. */
export const monthKeyLabel = (key: number): string => `${MONTHS[((key % 12) + 12) % 12]![1]} ${String(Math.floor(key / 12)).slice(2)}`;

/** The round whose scores a range shows: the one about the latest month inside it (the most recent start date when two share it). */
export function pickRoundForRange(rounds: readonly { id: string; key: number | null; dateIso: string | null }[], start: number, end: number): string | null {
  const inside = rounds.filter((r) => r.key !== null && r.key >= start && r.key <= end);
  inside.sort((a, b) => (b.key as number) - (a.key as number) || (b.dateIso ?? "").localeCompare(a.dateIso ?? ""));
  return inside[0]?.id ?? null;
}

export type CalendarPreset = "3" | "6" | "year" | "all";

/** A quick range over the months that have a round: the last 3 or 6 of them, every one of a year, or all of them. */
export function presetRange(keys: readonly number[], preset: CalendarPreset, year?: number): { start: number; end: number } | null {
  const ks = [...new Set(keys)].sort((a, b) => a - b);
  if (ks.length === 0) return null;
  const end = ks[ks.length - 1]!;
  if (preset === "all") return { start: ks[0]!, end };
  if (preset === "year") {
    const y = year ?? Math.floor(end / 12);
    const inYear = ks.filter((k) => Math.floor(k / 12) === y);
    return inYear.length ? { start: inYear[0]!, end: inYear[inYear.length - 1]! } : null;
  }
  const take = ks.slice(-Number(preset));
  return { start: take[0]!, end };
}

/**
 * The month a round is about, read from its name when the name starts with a Thai month and a Buddhist year
 * ("กันยายน 2569 หัวหน้าประเมินลูกน้อง" gives "ก.ย. 69"), otherwise null. A round about September is often opened in October,
 * so the start date alone would put it under the wrong month in the comparison columns.
 */
export function monthLabelFromName(name: string): string | null {
  const m = /^\s*(\S+)\s+(25\d{2})(?!\d)/.exec(name);
  if (!m) return null;
  const hit = MONTHS.find(([full]) => full === m[1]);
  return hit ? `${hit[1]} ${m[2]!.slice(2)}` : null;
}
