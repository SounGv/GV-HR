// Checks the pure helpers of the "who to talk to first" list and the reliability marks of the detailed evaluation report.
// Run: node --experimental-strip-types scripts/check-detail-report-flags.mjs
import assert from "node:assert/strict";
import { byAttention, DEFAULT_FLAG_LIMITS as L, flagsFor, isNormalChange, reliabilityOf } from "../src/features/appraisal-round/detail-report-flags-rules.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("reliability: nobody, one rater, sheets far apart, few raters, and solid", () => {
  assert.equal(reliabilityOf(0, null), "none");
  assert.equal(reliabilityOf(1, null), "single");
  assert.equal(reliabilityOf(2, 36), "mixed");
  assert.equal(reliabilityOf(2, 5), "few");
  assert.equal(reliabilityOf(4, 14), "solid");
  assert.equal(reliabilityOf(4, 20), "solid", "exactly at the gap is not 'further apart'");
  assert.equal(reliabilityOf(4, 20.1), "mixed");
});
check("a round copied from Favpo (no sheets to compare) is judged by its rater count alone", () => {
  assert.equal(reliabilityOf(5, null), "solid");
  assert.equal(reliabilityOf(2, null), "few");
});
check("a fall counts only over three falls in a row that add up to the limit", () => {
  assert.deepEqual(flagsFor([68, 64, 61, 58, 55, 51], 4, 10), [{ kind: "decline", value: 10 }]);
  assert.deepEqual(flagsFor([75, 74, 73, 72], 4, 5), [], "3 points in total is under the limit of 4");
  assert.deepEqual(flagsFor([75, 74, 73, 71], 4, 5), [{ kind: "decline", value: 4 }], "exactly the limit counts");
  assert.deepEqual(flagsFor([70, 72, 71, 68], 4, 5), [], "not three falls in a row");
});
check("a fall needs a score in each of the last four rounds", () => {
  assert.deepEqual(flagsFor([80, null, 70, 60], 4, 5), []);
  assert.deepEqual(flagsFor([70, 60, 50], 4, 5), []);
  assert.deepEqual(flagsFor([], 4, 5), []);
});
check("disagree needs two sheets to compare; few raters is flagged even with one", () => {
  assert.deepEqual(flagsFor([60, 60], 2, 36), [{ kind: "disagree", value: 36 }, { kind: "few", value: 2 }]);
  assert.deepEqual(flagsFor([60, 60], 1, null), [{ kind: "few", value: 1 }]);
  assert.deepEqual(flagsFor([60, 60], 0, null), [], "no raters is 'none', not 'few'");
  assert.deepEqual(flagsFor([60, 60], 3, 20), []);
});
check("the limits are parameters, not constants", () => {
  assert.deepEqual(flagsFor([75, 74, 73, 72], 4, 5, { ...L, drop: 3 }), [{ kind: "decline", value: 3 }]);
  assert.equal(reliabilityOf(2, 10, { ...L, few: 2 }), "solid");
  assert.equal(isNormalChange(5, { ...L, band: 5 }), true);
});
check("a change up to the band either way is normal; no change figure is not", () => {
  assert.equal(isNormalChange(3), true);
  assert.equal(isNormalChange(-3), true);
  assert.equal(isNormalChange(3.1), false);
  assert.equal(isNormalChange(-6), false);
  assert.equal(isNormalChange(null), false);
});
check("the list shows more reasons first, then the lower score, then the name", () => {
  const rows = [
    { name: "ข", score: 70, flags: [{ kind: "few", value: 2 }] },
    { name: "ก", score: 50, flags: [{ kind: "few", value: 2 }, { kind: "decline", value: 9 }] },
    { name: "ค", score: 60, flags: [{ kind: "few", value: 2 }] },
    { name: "ง", score: 60, flags: [{ kind: "few", value: 2 }] },
  ];
  assert.deepEqual([...rows].sort(byAttention).map((r) => r.name), ["ก", "ค", "ง", "ข"]);
});
console.log(`\n${n} checks passed`);
