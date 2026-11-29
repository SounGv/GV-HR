// Checks the pure helpers of the month-by-month line chart of the detailed evaluation report.
// Run: node --experimental-strip-types scripts/check-detail-report-trend.mjs
import assert from "node:assert/strict";
import { axisLow, stepScale, stepsOf } from "../src/features/appraisal-round/detail-report-trend-rules.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("a month's change is measured from the month before, the first month has none", () => {
  assert.deepEqual(stepsOf([90.3, 94.5, 85.1]), [null, 4.2, -9.4]);
});
check("a month without a score has no change and the next month is measured from the last real one", () => {
  assert.deepEqual(stepsOf([90, null, 95]), [null, null, 5]);
  assert.deepEqual(stepsOf([null, 80, 82]), [null, null, 2]);
  assert.deepEqual(stepsOf([]), []);
});
check("the axis starts three points under the lowest score on a step of 5, and never above 90 or under 0", () => {
  assert.equal(axisLow([[83.2, 90], [95]]), 80);
  assert.equal(axisLow([[98, 99]]), 90);
  assert.equal(axisLow([[2]]), 0);
  assert.equal(axisLow([[null]]), 60);
});
check("the strip scale is the biggest change rounded up to an even number, at least 4", () => {
  assert.equal(stepScale([null, 1.2, -0.5]), 4);
  assert.equal(stepScale([null, 4.2, -9.4]), 10);
  assert.equal(stepScale([]), 4);
});

console.log(`\n${n} checks passed`);
