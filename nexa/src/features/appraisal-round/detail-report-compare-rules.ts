import type { DetailOverview } from "./detail-report-types";

/**
 * The "เทียบ" tab of the detailed report (mock-report-desktop-v7.html): everyone's score in the first month of the time range
 * against the last month, as a change. Display only: the numbers are the ones already in the report's history, nothing is recalculated.
 * Checked by `node --experimental-strip-types scripts/check-detail-report-compare.mjs`.
 */

export const COMPARE_PER_PAGE = 20;
/** A group of fewer people than this shows no score (a mean of one or two people gives the person away). */
export const COMPARE_MIN_GROUP = 3;

export type CompareSort = "drop" | "rise" | "now" | "name";
export type CompareView = "people" | "departments" | "positions";

export interface CompareRow {
  id: string;
  /** Nickname when there is one, else the first name. */
  name: string;
  /** The line under the name: the department for a person, "N คน" for a group. */
  sub: string;
  count: number;
  first: number;
  last: number;
  /** last − first, one decimal. */
  delta: number;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / values.length;

/** A person's short name for a bar label: the nickname, or the name without any nickname in brackets. */
export function shortName(p: { name: string; nickname: string }): string {
  const nick = p.nickname.trim();
  return nick || p.name.replace(/\s*\(.*\)\s*$/, "").trim() || p.name;
}

/** People scored in both the first and the last round of the (already cut) history. Those missing either month are counted apart. */
export function personRows(data: DetailOverview): { rows: CompareRow[]; missing: number } {
  const n = data.history.rounds.length;
  if (n < 2) return { rows: [], missing: 0 };
  const byId = new Map(data.people.map((p) => [p.employeeId, p]));
  const rows: CompareRow[] = [];
  let missing = 0;
  for (const h of data.history.people) {
    const p = byId.get(h.employeeId);
    if (!p) continue;
    const first = h.values[0] ?? null;
    const last = h.values[n - 1] ?? null;
    if (first === null || last === null) {
      missing++;
      continue;
    }
    rows.push({ id: p.participantId, name: shortName(p), sub: p.department, count: 1, first, last, delta: r1(last - first) });
  }
  return { rows, missing };
}

/** The same people grouped by department or position: the mean of their first and of their last month. Small groups are kept apart. */
export function groupRows(data: DetailOverview, by: "department" | "position"): { rows: CompareRow[]; small: { name: string; count: number }[] } {
  const n = data.history.rounds.length;
  if (n < 2) return { rows: [], small: [] };
  const byId = new Map(data.people.map((p) => [p.employeeId, p]));
  const groups = new Map<string, { first: number[]; last: number[]; count: number }>();
  for (const h of data.history.people) {
    const p = byId.get(h.employeeId);
    const first = h.values[0] ?? null;
    const last = h.values[n - 1] ?? null;
    if (!p || first === null || last === null) continue;
    const key = by === "department" ? p.department : p.position;
    if (!key) continue;
    const g = groups.get(key) ?? { first: [], last: [], count: 0 };
    g.first.push(first);
    g.last.push(last);
    g.count++;
    groups.set(key, g);
  }
  const rows: CompareRow[] = [];
  const small: { name: string; count: number }[] = [];
  for (const [name, g] of groups) {
    if (g.count < COMPARE_MIN_GROUP) {
      small.push({ name, count: g.count });
      continue;
    }
    const first = r1(mean(g.first));
    const last = r1(mean(g.last));
    rows.push({ id: name, name, sub: `${g.count} คน`, count: g.count, first, last, delta: r1(last - first) });
  }
  return { rows, small };
}

export function sortRows(rows: CompareRow[], sort: CompareSort): CompareRow[] {
  const by: Record<CompareSort, (a: CompareRow, b: CompareRow) => number> = {
    drop: (a, b) => a.delta - b.delta,
    rise: (a, b) => b.delta - a.delta,
    now: (a, b) => a.last - b.last,
    name: (a, b) => a.name.localeCompare(b.name, "th"),
  };
  return [...rows].sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name, "th"));
}

export function summarize(rows: CompareRow[]): { down: number; up: number; same: number; total: number; worst: CompareRow | null } {
  const down = rows.filter((r) => r.delta < 0).length;
  const up = rows.filter((r) => r.delta > 0).length;
  const worst = rows.reduce<CompareRow | null>((w, r) => (r.delta < 0 && (w === null || r.delta < w.delta) ? r : w), null);
  return { down, up, same: rows.length - down - up, total: rows.length, worst };
}

/** One page of rows and the page number actually shown (a page past the end falls back to the last one). */
export function pageOf<T>(rows: T[], page: number, per = COMPARE_PER_PAGE): { slice: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const p = Math.min(Math.max(0, page), pages - 1);
  return { slice: rows.slice(p * per, p * per + per), page: p, pages };
}

/** "ลง 12.5 จุด" / "ขึ้น 3 จุด" / "เท่าเดิม": a change in words, never colour alone. */
export function changeWords(delta: number): string {
  if (delta === 0) return "เท่าเดิม";
  const n = Number.isInteger(delta) ? String(Math.abs(delta)) : Math.abs(delta).toFixed(1);
  return `${delta < 0 ? "ลง" : "ขึ้น"} ${n} จุด`;
}
