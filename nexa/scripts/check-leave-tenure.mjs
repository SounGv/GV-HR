// Checks the annual-leave-by-years-of-service rule with made-up dates only.
// Run: node --experimental-strip-types scripts/check-leave-tenure.mjs
import assert from "node:assert/strict";
import {
  annualDaysByTenure,
  annualDaysForYears,
  asOfForYear,
  completedYears,
  nextTenureChange,
  planTenureRow,
} from "../src/features/leave/tenure-rule.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const d = (s) => new Date(`${s}T00:00:00Z`);

check("the bands are 0, 6, 7 and 10 days", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 20].map(annualDaysForYears), [0, 6, 7, 10, 10, 10]);
  assert.equal(annualDaysForYears(-1), 0);
});
check("a year is complete on the anniversary, not a day before", () => {
  const hire = d("2026-03-01");
  assert.equal(completedYears(hire, d("2027-02-28")), 0);
  assert.equal(completedYears(hire, d("2027-03-01")), 1);
  assert.equal(completedYears(hire, d("2029-03-01")), 3);
});
check("the whole new amount applies on the anniversary (no pro-rating)", () => {
  const hire = d("2026-03-01");
  assert.equal(annualDaysByTenure(hire, d("2027-02-28")), 0);
  assert.equal(annualDaysByTenure(hire, d("2027-03-01")), 6);
  assert.equal(annualDaysByTenure(hire, d("2028-03-01")), 7);
  assert.equal(annualDaysByTenure(hire, d("2029-03-01")), 10);
});
check("someone hired on 29 February reaches the year on 1 March in a common year", () => {
  const hire = d("2024-02-29");
  assert.equal(annualDaysByTenure(hire, d("2025-02-28")), 0);
  assert.equal(annualDaysByTenure(hire, d("2025-03-01")), 6);
});
check("an unknown hire date gives no number", () => {
  assert.equal(annualDaysByTenure(null, d("2027-01-01")), null);
  assert.equal(annualDaysByTenure(new Date("nope"), d("2027-01-01")), null);
});
check("the next change is the next anniversary, none at the top band", () => {
  const hire = d("2026-03-01");
  assert.deepEqual(nextTenureChange(hire, d("2026-12-11")), { date: d("2027-03-01"), years: 1, days: 6 });
  assert.deepEqual(nextTenureChange(hire, d("2027-06-15")), { date: d("2028-03-01"), years: 2, days: 7 });
  assert.deepEqual(nextTenureChange(hire, d("2028-06-15")), { date: d("2029-03-01"), years: 3, days: 10 });
  assert.equal(nextTenureChange(hire, d("2029-06-15")), null);
});
check("a year is judged on today kept inside that year", () => {
  assert.deepEqual(asOfForYear(2027, d("2026-12-11")), d("2027-01-01"));
  assert.deepEqual(asOfForYear(2027, d("2027-06-15")), d("2027-06-15"));
  assert.deepEqual(asOfForYear(2027, d("2028-02-01")), d("2027-12-31"));
});

const base = { year: 2027, asOf: d("2027-06-15"), hireDate: d("2024-01-10"), isDaily: false, manual: false, row: null };
check("no row yet: one is created, even at 0 days", () => {
  assert.deepEqual(planTenureRow(base), { kind: "create", base: 10, total: 10 });
  assert.deepEqual(planTenureRow({ ...base, hireDate: d("2027-01-05") }), { kind: "create", base: 0, total: 0 });
});
check("a row below the rule is raised on the anniversary and keeps carried days", () => {
  const row = { totalDays: 8, usedDays: 1, carriedDays: 2 }; // base 6 + 2 carried
  assert.deepEqual(planTenureRow({ ...base, hireDate: d("2025-06-15"), row }), { kind: "update", base: 7, total: 9, from: 8 });
});
check("a row that already matches is left alone", () => {
  assert.deepEqual(planTenureRow({ ...base, row: { totalDays: 10, usedDays: 3, carriedDays: 0 } }), { kind: "same", base: 10 });
});
check("a row is never cut below what the person already used", () => {
  const row = { totalDays: 10, usedDays: 8, carriedDays: 0 };
  assert.deepEqual(planTenureRow({ ...base, hireDate: d("2026-12-01"), row }), { kind: "skip", reason: "below_used" });
});
check("years before 2027, daily staff, hand-set numbers and unknown hire dates are skipped", () => {
  assert.deepEqual(planTenureRow({ ...base, year: 2026 }), { kind: "skip", reason: "before_rule_year" });
  assert.deepEqual(planTenureRow({ ...base, isDaily: true }), { kind: "skip", reason: "daily" });
  assert.deepEqual(planTenureRow({ ...base, manual: true }), { kind: "skip", reason: "manual" });
  assert.deepEqual(planTenureRow({ ...base, hireDate: null }), { kind: "skip", reason: "no_hire_date" });
});

// The service finds hand-set numbers by the audit action `setEntitlement` writes, and the daily job needs its route to be
// public in the middleware and listed in vercel.json. Break any of these and the rule silently overwrites HR or never runs.
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
check("hand-set numbers are found by the audit action setEntitlement writes", () => {
  const manualAction = read("src/features/leave/tenure-service.ts").match(/MANUAL_ENTITLEMENT_ACTION = "([^"]+)"/)?.[1];
  assert.ok(manualAction);
  assert.ok(read("src/features/leave/entitlement-service.ts").includes(`action: "${manualAction}"`));
  assert.ok(!read("src/features/leave/tenure-service.ts").includes(`action: "${manualAction}"`), "the rule must not write the hand-set action");
});
check("the daily job is public in the middleware, scheduled, and checks the cron secret", () => {
  assert.ok(read("src/middleware.ts").includes('"/api/cron/leave-tenure"'));
  assert.ok(read("vercel.json").includes('"/api/cron/leave-tenure"'));
  assert.ok(read("src/app/api/cron/leave-tenure/route.ts").includes("CRON_SECRET"));
});
check("the daily job waits for HR's first confirmation and does not take years before 2027", () => {
  const s = read("src/features/leave/tenure-service.ts");
  assert.ok(s.includes("actorUserId: { not: null }"));
  assert.ok(s.includes("year < TENURE_RULE_FROM_YEAR"));
});

console.log(`leave tenure rule ok (${n} checks)`);
