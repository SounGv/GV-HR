// Checks the "เวลาสายรวม (ชม:นาที)" text of the monthly attendance report and the display rule for zero counts.
// Run: node --experimental-strip-types scripts/check-report-late-time.mjs
import assert from "node:assert/strict";
import { formatLateTime } from "../src/features/report/late-time.ts";
import { cellValue } from "../src/features/report/types.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("no minutes reads '-'", () => {
  assert.equal(formatLateTime(0), "-");
  assert.equal(formatLateTime(-5), "-");
  assert.equal(formatLateTime(Number.NaN), "-");
});

check("minutes become hours and minutes with two digits", () => {
  assert.equal(formatLateTime(4), "00:04");
  assert.equal(formatLateTime(12), "00:12");
  assert.equal(formatLateTime(106), "01:46");
  assert.equal(formatLateTime(141), "02:21");
});

check("more than a day of minutes keeps counting hours", () => {
  assert.equal(formatLateTime(1500), "25:00");
});

check("a zero count shows '-' only in dashZero columns", () => {
  assert.equal(cellValue({ key: "late", dashZero: true }, { late: 0 }), "-");
  assert.equal(cellValue({ key: "late", dashZero: true }, { late: 3 }), 3);
  assert.equal(cellValue({ key: "present" }, { present: 0 }), 0);
  assert.equal(cellValue({ key: "late", dashZero: true }, { late: "-" }), "-");
});

console.log(`${n} checks passed`);
