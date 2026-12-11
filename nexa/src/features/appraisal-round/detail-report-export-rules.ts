/**
 * Pure rules of the clean export of the detailed evaluation report (mock-report-export-v3.html): the table HR sends to a group, prints
 * or opens in Excel, by team or by person, for the months and departments HR picks. No imports, so
 * `node --experimental-strip-types scripts/check-detail-report-export.mjs` can run it. Display only: no score is recalculated.
 */

export type ExportFormat = "team" | "person";
export type ExportSort = "latest-desc" | "latest-asc" | "team";
export type ExportBand = "good" | "ok" | "watch";

/** ดี from 90, ปกติ 80-89, ควรดู below 80 (the same cut points as the rest of the report). */
export const bandFor = (percent: number): ExportBand => (percent >= 90 ? "good" : percent >= 80 ? "ok" : "watch");

export type ExportNameMode = "nickname" | "name" | "code";

export interface ExportInput {
  /** One label per month, oldest first, such as "ก.ย. 69". */
  labels: string[];
  company: (number | null)[];
  companyCount: number;
  teams: { department: string; count: number; values: (number | null)[] }[];
  /**
   * `nickname` may be empty (the full name is used then). `raters` is the number of sheets submitted in the month at
   * `ratersMonth`, the round the page is on; the other months have no count. `optional` marks someone who is not in that
   * round (left, moved, not rated): they are listed only when they have a score in one of the months picked.
   */
  people: { name: string; nickname?: string; code: string; department: string; values: (number | null)[]; raters?: number; optional?: boolean }[];
  /** Index into `labels` of the round whose rater counts `people.raters` holds, or null. */
  ratersMonth?: number | null;
}

export interface ExportOptions {
  format: ExportFormat;
  /** Indexes into `labels`; any order, duplicates ignored. */
  months: number[];
  /** Departments to show; an empty list shows none. */
  departments: string[];
  showAverage: boolean;
  showChange: boolean;
  nameMode: ExportNameMode;
  sort: ExportSort;
  /** Teams with fewer people than this show no team score. */
  minTeamSize: number;
}

export interface ExportRow {
  /** Position in the list (person format), null for team rows and the total row. */
  rank: number | null;
  name: string;
  sub: string;
  values: (number | null)[];
  average: number | null;
  change: number | null;
  band: ExportBand | null;
  total: boolean;
  /** Sheets submitted for this person in the one month shown, when that month is the round the page is on. */
  raters: number | null;
}

export interface ExportTable {
  format: ExportFormat;
  /** Heading of the name column: ชื่อเล่น, ชื่อ-นามสกุล or รหัสพนักงาน for people, แผนก for departments. */
  nameHead: string;
  title: string;
  subtitle: string;
  monthLabels: string[];
  rows: ExportRow[];
  showAverage: boolean;
  showChange: boolean;
  /** The จำนวนผู้ประเมิน column of HR's group picture: only for the person format with one month that has the counts. */
  showRaters: boolean;
  notes: string[];
}

const TH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/** "ต.ค. 69" → "ตุลาคม 2569", for the title of a one-month picture; anything else comes back as it is. */
export function fullMonthLabel(label: string): string {
  const m = /^(\S+)\s+(\d{2}|\d{4})\b/.exec(label.trim());
  const i = m ? TH_SHORT.indexOf(m[1]!) : -1;
  if (!m || i < 0) return label;
  return `${TH_FULL[i]} ${m[2]!.length === 2 ? `25${m[2]}` : m[2]}`;
}

/** A percent as HR writes it in the group picture: two decimals and a percent sign, "-" for no score. */
export const percentText = (v: number | null): string => (v === null ? "-" : `${v.toFixed(2)}%`);

/**
 * The names shown for people: the nickname (the full name when there is none). Two people with the same nickname get their
 * department after it, as HR writes "โจ (การตลาด)", and the employee code too if that is still not enough.
 */
/** Strip a trailing " (nickname)" from displayName() so ชื่อ-นามสกุล mode is legal name only. */
function legalName(name: string, nickname?: string): string {
  const nick = nickname?.trim();
  if (nick && name.endsWith(` (${nick})`)) return name.slice(0, -(nick.length + 3)).trim() || name;
  return name.replace(/\s*\([^)]*\)\s*$/, "").trim() || name;
}

export function displayNames(people: readonly { name: string; nickname?: string; code: string; department: string }[], mode: ExportNameMode): string[] {
  if (mode === "code") return people.map((p) => p.code);
  if (mode === "name") return people.map((p) => legalName(p.name, p.nickname));
  const base = people.map((p) => p.nickname?.trim() || legalName(p.name, p.nickname));
  const count = (xs: string[]) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>());
  const c1 = count(base);
  const withDept = base.map((b, i) => (c1.get(b)! > 1 ? `${b} (${people[i]!.department})` : b));
  const c2 = count(withDept);
  return withDept.map((b, i) => (c2.get(b)! > 1 ? `${b} ${people[i]!.code}` : b));
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const real = (v: readonly (number | null)[]): number[] => v.filter((x): x is number => x !== null);
const mean = (v: readonly number[]): number | null => (v.length === 0 ? null : r1(v.reduce((s, x) => s + x, 0) / v.length));

/** The month indexes in time order, without duplicates and without anything outside the labels. */
export function pickMonths(months: readonly number[], count: number): number[] {
  return [...new Set(months)].filter((i) => Number.isInteger(i) && i >= 0 && i < count).sort((a, b) => a - b);
}

/** "ก.ย. 69 ถึง พ.ย. 69" for neighbouring months, "ก.ย. 69, พ.ย. 69" otherwise, the single label for one month. */
export function monthRangeText(labels: readonly string[], months: readonly number[]): string {
  if (months.length === 0) return "";
  const first = months[0]!;
  const last = months[months.length - 1]!;
  if (months.length === 1) return labels[first] ?? "";
  const contiguous = months.every((m, k) => k === 0 || m === months[k - 1]! + 1);
  return contiguous ? `${labels[first]} ถึง ${labels[last]}` : months.map((m) => labels[m] ?? "").join(", ");
}

function rowOf(rank: number | null, name: string, sub: string, all: readonly (number | null)[], months: readonly number[], total = false): ExportRow {
  const values = months.map((m) => all[m] ?? null);
  const last = values[values.length - 1] ?? null;
  const before = values.length > 1 ? values[values.length - 2] ?? null : null;
  return {
    rank,
    name,
    sub,
    values,
    average: mean(real(values)),
    change: last !== null && before !== null ? r1(last - before) : null,
    // The band of the last month shown; none when that month has no score (an older month would read as this month's status).
    band: last === null ? null : bandFor(last),
    total,
    raters: null,
  };
}

const lastOf = (r: ExportRow): number | null => r.values[r.values.length - 1] ?? null;

/** Higher last month first; a tie is broken by the month before, and so on back; no score counts as lowest. */
function byLatest(a: ExportRow, b: ExportRow): number {
  for (let k = a.values.length - 1; k >= 0; k--) {
    const d = (b.values[k] ?? -1) - (a.values[k] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

/** The table behind the picture, the Excel file and the print: the same rows in all three. */
export function buildExportTable(input: ExportInput, o: ExportOptions): ExportTable {
  const months = pickMonths(o.months, input.labels.length);
  const monthLabels = months.map((m) => input.labels[m] ?? "");
  const range = monthRangeText(input.labels, months);
  const chosen = new Set(o.departments);
  const notes: string[] = [];
  let rows: ExportRow[];
  let title: string;
  let subtitle: string;

  if (o.format === "team") {
    const big = input.teams.filter((t) => chosen.has(t.department) && t.count >= o.minTeamSize);
    const small = input.teams.filter((t) => chosen.has(t.department) && t.count < o.minTeamSize);
    rows = big.map((t) => rowOf(null, t.department, `${t.count} คน`, t.values, months));
    rows.sort((a, b) => (lastOf(b) ?? -1) - (lastOf(a) ?? -1) || a.name.localeCompare(b.name, "th"));
    rows.push(rowOf(null, "ทั้งบริษัท", `${input.companyCount} คน`, input.company, months, true));
    title = "คะแนนประเมินรายแผนก";
    subtitle = `${range} · ${big.length} แผนก`;
    notes.push(`ทั้งบริษัท คือค่าเฉลี่ยทุกคนทุกแผนก (${input.companyCount} คน)`);
    if (small.length > 0) notes.push(`ไม่แสดงคะแนนแผนก ${small.map((t) => t.department).join(" ")} เพราะมีไม่ถึง ${o.minTeamSize} คน`);
  } else {
    const people = input.people.filter((p) => chosen.has(p.department) && (!p.optional || months.some((m) => p.values[m] != null)));
    const names = displayNames(people, o.nameMode);
    const withRaters = months.length === 1 && input.ratersMonth != null && months[0] === input.ratersMonth;
    const ordered = people
      .map((p, i) => ({ r: { ...rowOf(null, names[i]!, p.department, p.values, months), raters: withRaters ? (p.raters ?? null) : null }, dept: p.department }))
      .sort((a, b) =>
        o.sort === "team"
          ? a.dept.localeCompare(b.dept, "th") || byLatest(a.r, b.r) || a.r.name.localeCompare(b.r.name, "th")
          : o.sort === "latest-asc"
            ? (lastOf(a.r) ?? 101) - (lastOf(b.r) ?? 101) || a.r.name.localeCompare(b.r.name, "th")
            : byLatest(a.r, b.r) || a.r.name.localeCompare(b.r.name, "th"),
      )
      .map((x) => x.r);
    rows = ordered.map((r, i) => ({ ...r, rank: i + 1 }));
    if (people.length > 0 && o.showAverage && months.length > 1) {
      const avgs = months.map((m) => mean(real(people.map((p) => p.values[m] ?? null))));
      rows.push(rowOf(null, "เฉลี่ย", `${people.length} คน`, avgs.reduce<(number | null)[]>((acc, v, k) => ((acc[months[k]!] = v), acc), []), months, true));
    }
    const depts = [...chosen].length === new Set(input.people.map((p) => p.department)).size ? "ทุกแผนก" : [...chosen].join(" ");
    title = months.length === 1 ? `ผลประเมินเดือน${fullMonthLabel(monthLabels[0] ?? "")}` : "ผลประเมินเทียบรายเดือน";
    subtitle = `${range} · ${depts} · ${people.length} คน`;
    const nameHead = o.nameMode === "code" ? "รหัสพนักงาน" : o.nameMode === "name" ? "ชื่อ-นามสกุล" : "ชื่อเล่น";
    return { format: o.format, nameHead, title, subtitle, monthLabels, rows, showAverage: o.showAverage && months.length > 1, showChange: o.showChange && months.length > 1, showRaters: withRaters, notes };
  }
  return { format: o.format, nameHead: "แผนก", title, subtitle, monthLabels, rows, showAverage: o.showAverage && months.length > 1, showChange: o.showChange && months.length > 1, showRaters: false, notes };
}

/** Rows of the person picture split into pages of at most `per` people (balanced, so the last page is not a stub); the average row stays on the last page. */
export function pageRows(rows: readonly ExportRow[], per: number): ExportRow[][] {
  const body = rows.filter((r) => !r.total);
  const tail = rows.filter((r) => r.total);
  const pages = Math.max(1, Math.ceil(body.length / per));
  const size = Math.ceil(body.length / pages);
  const out: ExportRow[][] = [];
  for (let k = 0; k < pages; k++) out.push(body.slice(k * size, (k + 1) * size));
  out[out.length - 1]!.push(...tail);
  return out;
}

/** A row of the chart picture: the first and last month picked, and the months between them. */
export interface ChartRow {
  name: string;
  total: boolean;
  first: number;
  last: number;
  middle: (number | null)[];
  delta: number;
}

/** People per chart picture: 20 bars keep each name readable when a phone opens the picture. */
export const CHART_PER_PICTURE = 20;

/**
 * The chart version of a table: one bar for the last month picked and a tick for the first. A row without a score in the first or
 * the last month cannot be compared, so it is left out and counted. At least two months are needed; with fewer there is nothing to draw.
 */
export function chartRows(t: ExportTable): { rows: ChartRow[]; skipped: number } {
  const n = t.monthLabels.length;
  if (n < 2) return { rows: [], skipped: 0 };
  const rows: ChartRow[] = [];
  let skipped = 0;
  for (const r of t.rows) {
    const first = r.values[0] ?? null;
    const last = r.values[n - 1] ?? null;
    if (first === null || last === null) {
      if (!r.total) skipped++;
      continue;
    }
    rows.push({ name: r.name, total: r.total, first, last, middle: r.values.slice(1, n - 1), delta: r1(last - first) });
  }
  return { rows, skipped };
}

/** Chart rows split into pictures: people in balanced pages of at most `per`, the total row (company average) kept on the last page. */
export function chartPages(rows: readonly ChartRow[], per = CHART_PER_PICTURE): ChartRow[][] {
  const body = rows.filter((r) => !r.total);
  const tail = rows.filter((r) => r.total);
  const pages = Math.max(1, Math.ceil(body.length / per));
  const size = Math.max(1, Math.ceil(body.length / pages));
  const out: ChartRow[][] = [];
  for (let k = 0; k < pages; k++) out.push(body.slice(k * size, (k + 1) * size));
  out[out.length - 1]!.push(...tail);
  return out;
}

/** The file name for a download: "รายงานประเมิน-รายแผนก-ก.ย. 69 ถึง พ.ย. 69" without characters a file name cannot hold. */
export function exportFileName(format: ExportFormat, range: string): string {
  return `รายงานประเมิน-${format === "team" ? "รายแผนก" : "รายคน"}-${range}`.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim();
}
