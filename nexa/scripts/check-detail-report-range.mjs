// Checks the time range of the detailed evaluation report (from round to round) and the round health numbers.
// Run: node --experimental-strip-types scripts/check-detail-report-range.mjs
import assert from "node:assert/strict";
import { monthKeyLabel, monthKeyOf, pickRoundForRange, presetFrom, presetRange, roundHealth, sliceHistory } from "../src/features/appraisal-round/detail-report-rules.ts";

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
check("a range also cuts the people who are not in the chosen round, and adds nothing when there are none", () => {
  const h = sliceHistory({ ...history, others: [{ employeeId: "e9", values: [60, 70, 80, null] }] }, 2);
  assert.deepEqual(h.others, [{ employeeId: "e9", values: [80, null] }]);
  assert.ok(!("others" in sliceHistory(history, 2)));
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

check("a round's month comes from its Thai name first, then its short label, then its start date", () => {
  assert.equal(monthKeyOf({ name: "กันยายน 2569 หัวหน้าประเมินลูกน้อง", dateIso: "2026-10-03" }), 2569 * 12 + 8);
  assert.equal(monthKeyOf({ label: "พ.ย. 69" }), 2569 * 12 + 10);
  assert.equal(monthKeyOf({ name: "รอบพิเศษ", dateIso: "2026-12-15" }), 2569 * 12 + 11);
  assert.equal(monthKeyOf({ name: "รอบพิเศษ" }), null);
  assert.equal(monthKeyOf({ name: "ต.ค. 69 ทีมคลัง" }), 2569 * 12 + 9);
  assert.equal(monthKeyLabel(2569 * 12 + 8), "ก.ย. 69");
  assert.equal(monthKeyLabel(2568 * 12 + 0), "ม.ค. 68");
});
check("a range shows the round about its latest month, the newest start when two share the month", () => {
  const rounds = [
    { id: "sep", key: 2569 * 12 + 8, dateIso: "2026-10-01" },
    { id: "nov-a", key: 2569 * 12 + 10, dateIso: "2026-11-17" },
    { id: "nov-b", key: 2569 * 12 + 10, dateIso: "2026-11-20" },
    { id: "none", key: null, dateIso: null },
  ];
  assert.equal(pickRoundForRange(rounds, 2569 * 12 + 8, 2569 * 12 + 10), "nov-b");
  assert.equal(pickRoundForRange(rounds, 2569 * 12 + 8, 2569 * 12 + 9), "sep");
  assert.equal(pickRoundForRange(rounds, 2570 * 12, 2570 * 12 + 2), null);
});
check("quick ranges run over the months that have rounds", () => {
  const keys = [2568 * 12 + 11, 2569 * 12 + 5, 2569 * 12 + 6, 2569 * 12 + 8, 2569 * 12 + 9, 2569 * 12 + 10, 2569 * 12 + 10];
  assert.deepEqual(presetRange(keys, "3"), { start: 2569 * 12 + 8, end: 2569 * 12 + 10 });
  assert.deepEqual(presetRange(keys, "all"), { start: 2568 * 12 + 11, end: 2569 * 12 + 10 });
  assert.deepEqual(presetRange(keys, "year", 2568), { start: 2568 * 12 + 11, end: 2568 * 12 + 11 });
  assert.deepEqual(presetRange(keys, "year"), { start: 2569 * 12 + 5, end: 2569 * 12 + 10 });
  assert.equal(presetRange([], "6"), null);
});

console.log(`\n${n} checks passed`);
