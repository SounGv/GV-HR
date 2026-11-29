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

export interface ExportInput {
  /** One label per month, oldest first, such as "ก.ย. 69". */
  labels: string[];
  company: (number | null)[];
  companyCount: number;
  teams: { department: string; count: number; values: (number | null)[] }[];
  people: { name: string; code: string; department: string; values: (number | null)[] }[];
}

export interface ExportOptions {
  format: ExportFormat;
  /** Indexes into `labels`; any order, duplicates ignored. */
  months: number[];
  /** Departments to show; an empty list shows none. */
  departments: string[];
  showAverage: boolean;
  showChange: boolean;
  nameMode: "name" | "code";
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
}

export interface ExportTable {
  title: string;
  subtitle: string;
  monthLabels: string[];
  rows: ExportRow[];
  showAverage: boolean;
  showChange: boolean;
  notes: string[];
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
  const latest = [...values].reverse().find((v) => v !== null) ?? null;
  const last = values[values.length - 1] ?? null;
  const before = values.length > 1 ? values[values.length - 2] ?? null : null;
  return {
    rank,
    name,
    sub,
    values,
    average: mean(real(values)),
    change: last !== null && before !== null ? r1(last - before) : null,
    band: latest === null ? null : bandFor(latest),
    total,
  };
}

const lastOf = (r: ExportRow): number | null => r.values[r.values.length - 1] ?? null;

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
    title = "คะแนนประเมินรายทีม";
    subtitle = `${range} · ${big.length} ทีม`;
    notes.push(`ทั้งบริษัท คือค่าเฉลี่ยทุกคนทุกแผนก (${input.companyCount} คน)`);
    if (small.length > 0) notes.push(`ไม่แสดงคะแนนทีม ${small.map((t) => t.department).join(", ")} เพราะมีไม่ถึง ${o.minTeamSize} คน`);
  } else {
    const people = input.people.filter((p) => chosen.has(p.department));
    const asc = people.map((p) => rowOf(null, o.nameMode === "name" ? p.name : p.code, p.department, p.values, months));
    const ordered = asc
      .map((r, i) => ({ r, dept: people[i]!.department }))
      .sort((a, b) =>
        o.sort === "team"
          ? a.dept.localeCompare(b.dept, "th") || (lastOf(b.r) ?? -1) - (lastOf(a.r) ?? -1)
          : o.sort === "latest-asc"
            ? (lastOf(a.r) ?? 101) - (lastOf(b.r) ?? 101)
            : (lastOf(b.r) ?? -1) - (lastOf(a.r) ?? -1),
      )
      .map((x) => x.r);
    rows = ordered.map((r, i) => ({ ...r, rank: i + 1 }));
    if (people.length > 0) {
      const avgs = months.map((m) => mean(real(people.map((p) => p.values[m] ?? null))));
      rows.push(rowOf(null, "เฉลี่ย", `${people.length} คน`, avgs.reduce<(number | null)[]>((acc, v, k) => ((acc[months[k]!] = v), acc), []), months, true));
    }
    const names = [...chosen].length === new Set(input.people.map((p) => p.department)).size ? "ทุกแผนก" : [...chosen].join(", ");
    title = "คะแนนประเมินรายคน ทั้งบริษัท";
    subtitle = `${range} · ${names} · ${people.length} คน`;
  }
  return { title, subtitle, monthLabels, rows, showAverage: o.showAverage && months.length > 1, showChange: o.showChange && months.length > 1, notes };
}

/** The file name for a download: "รายงานประเมิน-รายทีม-ก.ย. 69 ถึง พ.ย. 69" without characters a file name cannot hold. */
export function exportFileName(format: ExportFormat, range: string): string {
  return `รายงานประเมิน-${format === "team" ? "รายทีม" : "รายคน"}-${range}`.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim();
}
