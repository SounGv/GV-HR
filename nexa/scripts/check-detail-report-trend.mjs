// Checks the pure helpers of the month-by-month line chart of the detailed evaluation report.
// Run: node --experimental-strip-types scripts/check-detail-report-trend.mjs
import assert from "node:assert/strict";
import { axisLow, monotonePath, stepScale, stepsOf } from "../src/features/appraisal-round/detail-report-trend-rules.ts";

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

check("the smooth line never bends past its points (a score line never draws above its highest month)", () => {
  const pts = [[0, 50], [100, 10], [200, 10], [300, 60], [400, 20]];
  const d = monotonePath(pts);
  assert.ok(d.startsWith("M0,50C"));
  const nums = [...d.matchAll(/C([\d.-]+),([\d.-]+) ([\d.-]+),([\d.-]+) ([\d.-]+),([\d.-]+)/g)];
  assert.equal(nums.length, 4);
  nums.forEach((c, i) => {
    const lo = Math.min(pts[i][1], pts[i + 1][1]);
    const hi = Math.max(pts[i][1], pts[i + 1][1]);
    for (const y of [Number(c[2]), Number(c[4])]) assert.ok(y >= lo - 0.05 && y <= hi + 0.05, `segment ${i} control ${y} outside ${lo}-${hi}`);
  });
});
check("the smooth line of one or two points is a dot or a straight segment", () => {
  assert.equal(monotonePath([]), "");
  assert.equal(monotonePath([[5, 5]]), "M5,5");
  assert.equal(monotonePath([[0, 0], [10, 20]]), "M0,0L10,20");
});

console.log(`\n${n} checks passed`);
