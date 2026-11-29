// Checks the table behind the clean export (picture, Excel, print) of the detailed evaluation report.
// Run: node --experimental-strip-types scripts/check-detail-report-export.mjs
import assert from "node:assert/strict";
import { bandFor, buildExportTable, exportFileName, monthRangeText, pickMonths } from "../src/features/appraisal-round/detail-report-export-rules.ts";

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
  assert.equal(t.subtitle, "ก.ย. 69 ถึง ต.ค. 69 · 1 ทีม");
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
  assert.deepEqual(t.rows.map((r) => r.name), ["ฟ้า", "ปอ", "กัน", "ต้น", "มิ้นท์", "เฉลี่ย"]);
  assert.deepEqual(t.rows.slice(0, 5).map((r) => r.rank), [1, 2, 3, 4, 5]);
  assert.deepEqual(t.rows[5].values, [90.8, 84]);
  assert.equal(t.rows[5].total, true);
});
check("person format filtered to one department and sorted low first or by team", () => {
  const one = buildExportTable(input, { ...base, format: "person", departments: ["ขนส่ง"] });
  assert.deepEqual(one.rows.map((r) => r.name), ["ปอ", "กัน", "เฉลี่ย"]);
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
check("file name has no characters a file cannot hold", () => {
  assert.equal(exportFileName("team", "ก.ย. 69 ถึง ต.ค. 69"), "รายงานประเมิน-รายทีม-ก.ย. 69 ถึง ต.ค. 69");
  assert.ok(!/[\\/:*?"<>|]/.test(exportFileName("person", 'a/b:c')));
});

console.log(`\n${n} checks passed`);
