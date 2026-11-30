// Checks the time range of the detailed evaluation report (from round to round) and the round health numbers.
// Run: node --experimental-strip-types scripts/check-detail-report-range.mjs
import assert from "node:assert/strict";
import { presetFrom, roundHealth, sliceHistory } from "../src/features/appraisal-round/detail-report-rules.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

const history = {
  rounds: ["a", "b", "c", "d"],
  company: [80, 85, 90, 88],
  teams: [{ department: "x", values: [1, 2, 3, 4] }],
  people: [{ employeeId: "e1", values: [null, 70, 75, 80] }],
};

check("a range cuts every series from the same round and keeps the rest of each row", () => {
  const h = sliceHistory(history, 2);
  assert.deepEqual(h.rounds, ["c", "d"]);
  assert.deepEqual(h.company, [90, 88]);
  assert.deepEqual(h.teams, [{ department: "x", values: [3, 4] }]);
  assert.deepEqual(h.people, [{ employeeId: "e1", values: [75, 80] }]);
});
check("a range never empties the history and never changes the original", () => {
  assert.deepEqual(sliceHistory(history, 99).rounds, ["d"]);
  assert.deepEqual(sliceHistory(history, -3).rounds, ["a", "b", "c", "d"]);
  assert.equal(history.rounds.length, 4);
});
check("quick ranges start at the last 3, the last 6 or the first round", () => {
  assert.equal(presetFrom(10, "3"), 7);
  assert.equal(presetFrom(10, "6"), 4);
  assert.equal(presetFrom(10, "all"), 0);
  assert.equal(presetFrom(2, "6"), 0);
});
check("round health: sheets in, raters per person, one-rater people, imported people, comments and full marks", () => {
  const h = roundHealth(
    [
      { raters: 3, comment: "ดี", total: 100 },
      { raters: 1, comment: "", total: 90 },
      { raters: 0, comment: "", total: 100 },
      { raters: 2, comment: "  ", total: 70 },
    ],
    { submitted: 9, total: 12 },
  );
  assert.equal(h.submittedPct, 75);
  assert.equal(h.avgRaters, 2);
  assert.equal(h.oneRater, 1);
  assert.equal(h.noSheets, 1);
  assert.equal(h.commentPct, 25);
  assert.equal(h.atTopPct, 50);
});
check("round health with nobody or nothing asked does not divide by zero", () => {
  const h = roundHealth([], { submitted: 0, total: 0 });
  assert.equal(h.submittedPct, 0);
  assert.equal(h.avgRaters, null);
  assert.equal(h.commentPct, 0);
});

console.log(`\n${n} checks passed`);
