// Checks the table behind the clean export (picture, Excel, print) of the detailed evaluation report.
// Run: node --experimental-strip-types scripts/check-detail-report-export.mjs
import assert from "node:assert/strict";
import { bandFor, buildExportTable, chartPages, chartRows, displayNames, exportFileName, fullMonthLabel, monthRangeText, pageRows, percentText, pickMonths } from "../src/features/appraisal-round/detail-report-export-rules.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

const input = {
  labels: ["ก.ค. 69", "ส.ค. 69", "ก.ย. 69", "ต.ค. 69"],
  company: [88, 90, 91, 85],
  companyCount: 5,
  teams: [
    { department: "คลังสินค้า", count: 3, values: [86, 88, 90, 80] },
    { department: "ขนส่ง", count: 2, values: [90, 92, 92, 90] },
  ],
  people: [
    { name: "ฟ้า", code: "1001", department: "คลังสินค้า", values: [90, 92, 94, 100] },
    { name: "ต้น", code: "1002", department: "คลังสินค้า", values: [84, 86, 88, 72] },
    { name: "มิ้นท์", code: "1003", department: "คลังสินค้า", values: [84, 86, 88, 68] },
    { name: "ปอ", code: "1004", department: "ขนส่ง", values: [null, 92, 92, 90] },
    { name: "กัน", code: "1005", department: "ขนส่ง", values: [90, 92, 92, 90] },
  ],
};
const base = { format: "team", months: [2, 3], departments: ["คลังสินค้า", "ขนส่ง"], showAverage: true, showChange: true, nameMode: "name", sort: "latest-desc", minTeamSize: 3 };

check("score bands: 90 and over good, 80-89 normal, under 80 to look at", () => {
  assert.equal(bandFor(90), "good");
  assert.equal(bandFor(89.9), "ok");
  assert.equal(bandFor(80), "ok");
  assert.equal(bandFor(79.9), "watch");
});
check("months come out in time order, once, and only those that exist", () => {
  assert.deepEqual(pickMonths([3, 1, 1, 9, -1, 2.5], 4), [1, 3]);
});
check("range text: neighbours say 'ถึง', gaps list the months, one month is itself", () => {
  assert.equal(monthRangeText(input.labels, [1, 2, 3]), "ส.ค. 69 ถึง ต.ค. 69");
  assert.equal(monthRangeText(input.labels, [0, 2, 3]), "ก.ค. 69, ก.ย. 69, ต.ค. 69");
  assert.equal(monthRangeText(input.labels, [3]), "ต.ค. 69");
});
check("team format: only teams of 3 or more get a row, the company row is last, small teams are named in a note", () => {
  const t = buildExportTable(input, base);
  assert.deepEqual(t.rows.map((r) => r.name), ["คลังสินค้า", "ทั้งบริษัท"]);
  assert.equal(t.rows[1].total, true);
  assert.ok(t.notes.some((x) => x.includes("ขนส่ง") && x.includes("ไม่ถึง 3 คน")));
  assert.equal(t.subtitle, "ก.ย. 69 ถึง ต.ค. 69 · 1 แผนก");
});
check("a row carries the months picked, their average, the change of the last month and the band of the last month", () => {
  const r = buildExportTable(input, base).rows[0];
  assert.deepEqual(r.values, [90, 80]);
  assert.equal(r.average, 85);
  assert.equal(r.change, -10);
  assert.equal(r.band, "ok");
});
check("one month picked: no average and no change columns", () => {
  const t = buildExportTable(input, { ...base, months: [3] });
  assert.equal(t.showAverage, false);
  assert.equal(t.showChange, false);
  assert.equal(t.rows[0].change, null);
});
check("person format: everyone of the chosen departments, highest first, ranked, with an average row", () => {
  const t = buildExportTable(input, { ...base, format: "person" });
  // ปอ and กัน tie on both months, so they go by name.
  assert.deepEqual(t.rows.map((r) => r.name), ["ฟ้า", "กัน", "ปอ", "ต้น", "มิ้นท์", "เฉลี่ย"]);
  assert.deepEqual(t.rows.slice(0, 5).map((r) => r.rank), [1, 2, 3, 4, 5]);
  assert.deepEqual(t.rows[5].values, [90.8, 84]);
  assert.equal(t.rows[5].total, true);
});
check("person format filtered to one department and sorted low first or by team", () => {
  const one = buildExportTable(input, { ...base, format: "person", departments: ["ขนส่ง"] });
  assert.deepEqual(one.rows.map((r) => r.name), ["กัน", "ปอ", "เฉลี่ย"]);
  const low = buildExportTable(input, { ...base, format: "person", sort: "latest-asc" });
  assert.equal(low.rows[0].name, "มิ้นท์");
  const team = buildExportTable(input, { ...base, format: "person", sort: "team" });
  assert.equal(team.rows[0].sub, "ขนส่ง");
});
check("codes instead of names when asked, so a group sees no names", () => {
  const t = buildExportTable(input, { ...base, format: "person", nameMode: "code" });
  assert.equal(t.rows[0].name, "1001");
  assert.ok(!t.rows.some((r) => r.name === "ฟ้า"));
});
check("a person with no score in the latest month sits last and has no band when nothing is scored", () => {
  const t = buildExportTable({ ...input, people: [{ name: "ใหม่", code: "9", department: "ขนส่ง", values: [null, null, null, null] }, ...input.people] }, { ...base, format: "person", departments: ["ขนส่ง"] });
  assert.equal(t.rows[2].name, "ใหม่");
  assert.equal(t.rows[2].band, null);
});
check("HR's group picture: one month gives the title ประเมินเดือน… and the rater counts of the round the page is on", () => {
  const withCounts = { ...input, ratersMonth: 3, people: input.people.map((p, i) => ({ ...p, raters: i + 1 })) };
  const one = buildExportTable(withCounts, { ...base, format: "person", months: [3], showAverage: false });
  assert.equal(one.title, "ผลประเมินเดือนตุลาคม 2569");
  assert.equal(one.showRaters, true);
  assert.equal(one.rows[0].name, "ฟ้า");
  assert.equal(one.rows[0].raters, 1);
  assert.ok(!one.rows.some((r) => r.total), "no average row unless asked");
  const other = buildExportTable(withCounts, { ...base, format: "person", months: [2] });
  assert.equal(other.showRaters, false, "another month has no counts");
  assert.ok(other.rows.every((r) => r.raters === null));
  const many = buildExportTable(withCounts, { ...base, format: "person" });
  assert.equal(many.title, "ผลประเมินเทียบรายเดือน");
  assert.equal(many.showRaters, false);
});
check("a tie on the last month is broken by the month before", () => {
  const people = [
    { name: "ก", code: "1", department: "ขนส่ง", values: [null, null, 75, 100] },
    { name: "ข", code: "2", department: "ขนส่ง", values: [null, null, 100, 100] },
  ];
  const t = buildExportTable({ ...input, people }, { ...base, format: "person", departments: ["ขนส่ง"], showAverage: false });
  assert.deepEqual(t.rows.map((r) => r.name), ["ข", "ก"]);
});
check("nicknames: the nickname alone, the department added when two share one, the code when that is still not enough", () => {
  const ppl = [
    { name: "สมชาย ใจดี (โจ)", nickname: "โจ", code: "1", department: "การตลาด" },
    { name: "สมหญิง ดีใจ (โจ)", nickname: "โจ", code: "2", department: "ฝ่ายเซอร์วิส" },
    { name: "ปิติ มานะ (บีม)", nickname: "บีม", code: "3", department: "ขนส่ง" },
    { name: "ชูใจ ยิ้ม (บีม)", nickname: "บีม", code: "4", department: "ขนส่ง" },
    { name: "มานี มีนา", nickname: "", code: "5", department: "ขนส่ง" },
  ];
  assert.deepEqual(displayNames(ppl, "nickname"), ["โจ (การตลาด)", "โจ (ฝ่ายเซอร์วิส)", "บีม (ขนส่ง) 3", "บีม (ขนส่ง) 4", "มานี มีนา"]);
  assert.deepEqual(displayNames(ppl, "name")[0], "สมชาย ใจดี");
  assert.deepEqual(displayNames(ppl, "code")[4], "5");
});
check("percent and month words as HR writes them", () => {
  assert.equal(percentText(100), "100.00%");
  assert.equal(percentText(83.333), "83.33%");
  assert.equal(percentText(null), "-");
  assert.equal(fullMonthLabel("ก.ค. 69"), "กรกฎาคม 2569");
  assert.equal(fullMonthLabel("พ.ย. 2569"), "พฤศจิกายน 2569");
  assert.equal(fullMonthLabel("รอบพิเศษ"), "รอบพิเศษ");
});
check("pictures: 81 people make two balanced pictures of at most 45, the average row stays on the last one", () => {
  const row = (i, total = false) => ({ rank: total ? null : i + 1, name: String(i), sub: "", values: [90], average: 90, change: null, band: "good", total, raters: null });
  const rows = [...Array.from({ length: 81 }, (_, i) => row(i)), row(99, true)];
  const pages = pageRows(rows, 45);
  assert.deepEqual(pages.map((p) => p.length), [41, 41]);
  assert.equal(pages[1][40].total, true);
  assert.equal(pages[1][0].rank, 42, "ranks run on across pictures");
  assert.deepEqual(pageRows(rows.slice(0, 30), 45).map((p) => p.length), [30]);
  assert.deepEqual(pageRows([], 45), [[]]);
});
check("the name column is headed by what it shows", () => {
  assert.equal(buildExportTable(input, { ...base, format: "person", nameMode: "nickname" }).nameHead, "ชื่อเล่น");
  assert.equal(buildExportTable(input, { ...base, format: "person", nameMode: "name" }).nameHead, "ชื่อ-นามสกุล");
  assert.equal(buildExportTable(input, { ...base, format: "person", nameMode: "code" }).nameHead, "รหัสพนักงาน");
  assert.equal(buildExportTable(input, base).nameHead, "แผนก");
});
check("someone not in the round is listed only for months they have a score in, with - for the rest", () => {
  const left = { name: "ออกไปแล้ว", code: "1009", department: "ขนส่ง", values: [90, 85, null, null], optional: true };
  const withLeft = { ...input, people: [...input.people, left] };
  const early = buildExportTable(withLeft, { ...base, format: "person", months: [1, 2, 3], showAverage: false });
  const row = early.rows.find((r) => r.name === "ออกไปแล้ว");
  assert.ok(row, "listed when a picked month has a score");
  assert.deepEqual(row.values, [85, null, null]);
  assert.equal(early.rows[early.rows.length - 1].name, "ออกไปแล้ว", "no latest score sorts last");
  assert.equal(row.band, null, "no status from an older month");
  const late = buildExportTable(withLeft, { ...base, format: "person", months: [2, 3] });
  assert.ok(!late.rows.some((r) => r.name === "ออกไปแล้ว"), "left out when none of the picked months has a score");
});
check("file name has no characters a file cannot hold", () => {
  assert.equal(exportFileName("team", "ก.ย. 69 ถึง ต.ค. 69"), "รายงานประเมิน-รายแผนก-ก.ย. 69 ถึง ต.ค. 69");
  assert.ok(!/[\\/:*?"<>|]/.test(exportFileName("person", 'a/b:c')));
});
check("chart rows: the first month is the tick, the last is the bar, the months between are dots; no score at either end drops the row", () => {
  const t = buildExportTable(input, { ...base, format: "person", months: [1, 2, 3], showAverage: false });
  const { rows, skipped } = chartRows(t);
  assert.equal(skipped, 0);
  const fa = rows.find((r) => r.name === "ฟ้า");
  assert.deepEqual([fa.first, fa.last, fa.middle, fa.delta], [92, 100, [94], 8]);
  const two = chartRows(buildExportTable(input, { ...base, format: "person", months: [0, 3], showAverage: false }));
  assert.equal(two.skipped, 1, "ปอ has no score in the first month");
  assert.ok(!two.rows.some((r) => r.name === "ปอ"));
  assert.deepEqual(chartRows(buildExportTable(input, { ...base, format: "person", months: [3] })), { rows: [], skipped: 0 }, "one month: nothing to compare");
});
check("chart rows keep the company row, marked, and it stays on the last picture", () => {
  const rows = chartRows(buildExportTable(input, { ...base, format: "person", months: [2, 3], showAverage: true })).rows;
  assert.equal(rows[rows.length - 1].total, true);
  const many = Array.from({ length: 45 }, (_, i) => ({ name: `p${i}`, total: false, first: 80, last: 70, middle: [], delta: -10 }));
  const pages = chartPages([...many, { name: "เฉลี่ย", total: true, first: 80, last: 70, middle: [], delta: -10 }]);
  assert.deepEqual(pages.map((p) => p.length), [15, 15, 16], "45 people make three balanced pictures of at most 20, the average row on the last");
});

console.log(`\n${n} checks passed`);
