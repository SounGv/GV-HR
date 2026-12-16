// Chips above report tables and the date shortcuts (owner request, 12 Dec 2026), plus the privacy line of the leave list.
// Run: node --experimental-strip-types scripts/check-report-quick-filters.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyQuickFilters, defaultSelection, periodPresets, QUICK_FILTERS } from "../src/features/report/quick-filters.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

const daily = [
  { id: 1, statusKey: "LATE", lateMinutes: 4, earlyMinutes: "-", workModeKey: "ONSITE" },
  { id: 2, statusKey: "PRESENT", lateMinutes: "-", earlyMinutes: 30, workModeKey: "ONSITE" },
  { id: 3, statusKey: "PRESENT", lateMinutes: "-", earlyMinutes: "-", workModeKey: "OUTSIDE", outsideOutKey: "1" },
  { id: 4, statusKey: "LATE", lateMinutes: 12, earlyMinutes: "-", workModeKey: "WFH" },
  { id: 5, statusKey: "ON_LEAVE", lateMinutes: "-", earlyMinutes: "-", workModeKey: "-" },
];
const ids = (rows) => rows.map((r) => r.id);
const dailyGroups = QUICK_FILTERS.attendance_daily;

check("daily chips: late, early, off-site, WFH pick the right rows", () => {
  assert.deepEqual(ids(applyQuickFilters(dailyGroups, { show: "late" }, daily)), [1, 4]);
  assert.deepEqual(ids(applyQuickFilters(dailyGroups, { show: "early" }, daily)), [2]);
  assert.deepEqual(ids(applyQuickFilters(dailyGroups, { show: "outside" }, daily)), [3]);
  assert.deepEqual(ids(applyQuickFilters(dailyGroups, { show: "wfh" }, daily)), [4]);
  assert.deepEqual(ids(applyQuickFilters(dailyGroups, { show: "outside_out" }, daily)), [3]);
});
check("no chip chosen shows every row", () => {
  assert.equal(applyQuickFilters(dailyGroups, {}, daily).length, daily.length);
  assert.equal(applyQuickFilters(undefined, {}, daily).length, daily.length);
});

const leaves = [
  { id: 1, typeKey: "SICK", statusKey: "APPROVED" },
  { id: 2, typeKey: "ANNUAL", statusKey: "PENDING" },
  { id: 3, typeKey: "UNPAID", statusKey: "APPROVED" },
  { id: 4, typeKey: "HOLIDAY_SWAP", statusKey: "APPROVED" },
  { id: 5, typeKey: "SICK", statusKey: "REJECTED" },
];
const leaveGroups = QUICK_FILTERS.leave_detail;
check("leave list opens on approved requests only", () => {
  assert.deepEqual(ids(applyQuickFilters(leaveGroups, defaultSelection(leaveGroups), leaves)), [1, 3, 4]);
});
check("leave type and status chips combine", () => {
  assert.deepEqual(ids(applyQuickFilters(leaveGroups, { type: "SICK", status: undefined }, leaves)), [1, 5]);
  assert.deepEqual(ids(applyQuickFilters(leaveGroups, { type: "SICK", status: "APPROVED" }, leaves)), [1]);
  assert.deepEqual(ids(applyQuickFilters(leaveGroups, { type: "OTHER", status: "APPROVED" }, leaves)), [4]);
});

check("date shortcuts: first half, second half, whole month", () => {
  const p = Object.fromEntries(periodPresets("2026-12-09", "2026-12-12").map((x) => [x.key, x]));
  assert.deepEqual([p.firstHalf.from, p.firstHalf.to], ["2026-12-01", "2026-12-15"]);
  assert.deepEqual([p.secondHalf.from, p.secondHalf.to], ["2026-12-16", "2026-12-31"]);
  assert.deepEqual([p.wholeMonth.from, p.wholeMonth.to], ["2026-12-01", "2026-12-31"]);
});
check("date shortcuts: February, leap year and last month across the new year", () => {
  assert.equal(periodPresets("2026-02-10", "2026-02-20").find((x) => x.key === "wholeMonth").to, "2026-02-28");
  assert.equal(periodPresets("2028-02-10", "2028-02-20").find((x) => x.key === "wholeMonth").to, "2028-02-29");
  const last = periodPresets("2027-01-05", "2027-01-05").find((x) => x.key === "lastMonth");
  assert.deepEqual([last.from, last.to], ["2026-12-01", "2026-12-31"]);
});

check("leave list never reads the reason or the attachment", () => {
  const src = readFileSync(new URL("../src/features/report/service.ts", import.meta.url), "utf8");
  const start = src.indexOf('query.type === "leave_detail"');
  const end = src.indexOf('query.type === "overtime"');
  assert.ok(start > 0 && end > start, "leave_detail block not found");
  const block = src.slice(start, end);
  assert.ok(!/\breason\b/.test(block.replace(/\/\/.*$/gm, "")), "leave_detail must not select reason");
  assert.ok(!/attachmentUrl/.test(block.replace(/\/\/.*$/gm, "")), "leave_detail must not select attachmentUrl");
});

console.log(`\n${n} checks passed`);
