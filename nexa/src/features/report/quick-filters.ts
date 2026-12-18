// Chip filters above a report table and the date shortcuts above the period fields. Pure functions, no imports,
// so scripts/check-report-quick-filters.mjs can run them directly.

export type ReportRow = Record<string, string | number>;

export interface QuickFilterOption {
  key: string;
  label: string;
  test: (row: ReportRow) => boolean;
}

/** One row of chips; "ทั้งหมด" is added by the UI and shows every row. */
export interface QuickFilterGroup {
  id: string;
  label: string;
  options: QuickFilterOption[];
  /** Chip chosen when the report opens (omit for "ทั้งหมด"). */
  defaultKey?: string;
}

const positive = (v: string | number | undefined): boolean => typeof v === "number" && v > 0;

/** Chips per report type. A report that is not listed has none. */
export const QUICK_FILTERS: Partial<Record<string, QuickFilterGroup[]>> = {
  attendance_daily: [
    {
      id: "show",
      label: "แสดง",
      options: [
        { key: "late", label: "มาสาย", test: (r) => r.statusKey === "LATE" || positive(r.lateMinutes) },
        { key: "early", label: "ออกก่อนเวลา", test: (r) => positive(r.earlyMinutes) },
        { key: "outside", label: "ลงเวลานอกสถานที่", test: (r) => r.workModeKey === "OUTSIDE" },
        { key: "outside_out", label: "ออกงานนอกพื้นที่", test: (r) => r.outsideOutKey === "1" },
        { key: "wfh", label: "WFH", test: (r) => r.workModeKey === "WFH" },
      ],
    },
  ],
  leave_detail: [
    {
      id: "type",
      label: "ประเภทการลา",
      options: [
        { key: "SICK", label: "ลาป่วย", test: (r) => r.typeKey === "SICK" },
        { key: "ANNUAL", label: "ลาพักร้อน", test: (r) => r.typeKey === "ANNUAL" },
        { key: "PERSONAL", label: "ลากิจ", test: (r) => r.typeKey === "PERSONAL" },
        { key: "UNPAID", label: "ลาไม่รับค่าจ้าง", test: (r) => r.typeKey === "UNPAID" },
        { key: "MATERNITY", label: "ลาคลอด", test: (r) => r.typeKey === "MATERNITY" },
        { key: "OTHER", label: "อื่น ๆ", test: (r) => r.typeKey === "OTHER" || r.typeKey === "HOLIDAY_SWAP" },
      ],
    },
    {
      id: "status",
      label: "สถานะใบลา",
      defaultKey: "APPROVED",
      options: [
        { key: "APPROVED", label: "อนุมัติแล้ว", test: (r) => r.statusKey === "APPROVED" },
        { key: "PENDING", label: "รออนุมัติ", test: (r) => r.statusKey === "PENDING" },
        { key: "REJECTED", label: "ไม่อนุมัติ", test: (r) => r.statusKey === "REJECTED" },
      ],
    },
  ],
};

/** Chosen chip per group id; a missing id means "ทั้งหมด". */
export type QuickFilterSelection = Record<string, string | undefined>;

export function defaultSelection(groups: QuickFilterGroup[] | undefined): QuickFilterSelection {
  return Object.fromEntries((groups ?? []).map((g) => [g.id, g.defaultKey]));
}

export function applyQuickFilters(
  groups: QuickFilterGroup[] | undefined,
  selection: QuickFilterSelection,
  rows: ReportRow[],
): ReportRow[] {
  if (!groups) return rows;
  const tests = groups
    .map((g) => g.options.find((o) => o.key === selection[g.id])?.test)
    .filter((t): t is (row: ReportRow) => boolean => !!t);
  return tests.length ? rows.filter((row) => tests.every((t) => t(row))) : rows;
}

// ---- Date shortcuts (YYYY-MM-DD strings, no time zone maths) ----

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export interface PeriodPreset {
  key: "firstHalf" | "secondHalf" | "wholeMonth" | "lastMonth";
  label: string;
  from: string;
  to: string;
}

/**
 * Shortcuts for a "month" report. "ต้นเดือน" and "ปลายเดือน" and "ทั้งเดือน" use the month of `from` (so picking a date and then a
 * shortcut stays in that month); "เดือนที่แล้ว" is the month before `today`.
 */
export function periodPresets(from: string, today: string): PeriodPreset[] {
  const [y, m] = (/^\d{4}-\d{2}/.test(from) ? from : today).split("-").map(Number) as [number, number];
  const [ty, tm] = today.split("-").map(Number) as [number, number];
  const py = tm === 1 ? ty - 1 : ty;
  const pm = tm === 1 ? 12 : tm - 1;
  return [
    { key: "firstHalf", label: "ต้นเดือน (1 ถึง 15)", from: iso(y, m, 1), to: iso(y, m, 15) },
    { key: "secondHalf", label: "ปลายเดือน (16 ถึงสิ้นเดือน)", from: iso(y, m, 16), to: iso(y, m, lastDay(y, m)) },
    { key: "wholeMonth", label: "ทั้งเดือน", from: iso(y, m, 1), to: iso(y, m, lastDay(y, m)) },
    { key: "lastMonth", label: "เดือนที่แล้ว", from: iso(py, pm, 1), to: iso(py, pm, lastDay(py, pm)) },
  ];
}
