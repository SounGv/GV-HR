// Checks the payroll and leave fixes from the 2026-11-13 system check, with made-up data only.
// Run: node --experimental-strip-types scripts/check-payroll-leave-fixes.mjs
import assert from "node:assert/strict";
import { leaveDaysInPeriod, leaveDaysWithin, timeRangesOverlap } from "../src/features/leave/days.ts";
import { unpaidHoursCharged } from "../src/features/payroll/calc.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const d = (s) => new Date(`${s}T00:00:00Z`);
// Bangkok wall clock → instant (UTC+7).
const bkk = (date, time) => new Date(new Date(`${date}T${time}:00Z`).getTime() - 7 * 3_600_000);

check("leave Fri 30 Oct - Tue 3 Nov 2026 splits 2 + 2 (Sunday 1 Nov not counted)", () => {
  assert.equal(
    leaveDaysWithin(d("2026-10-30"), d("2026-11-03"), d("2026-10-01"), d("2026-11-01")),
    2,
  );
  assert.equal(
    leaveDaysWithin(d("2026-10-30"), d("2026-11-03"), d("2026-11-01"), d("2026-12-01")),
    2,
  );
});
check("leave entirely outside a period counts 0", () => {
  assert.equal(
    leaveDaysWithin(d("2026-12-02"), d("2026-12-03"), d("2026-11-01"), d("2026-12-01")),
    0,
  );
});
check("same-day time ranges: overlap, touching and apart", () => {
  assert.equal(timeRangesOverlap("09:00", "11:00", "10:00", "12:00"), true);
  assert.equal(timeRangesOverlap("09:00", "10:00", "10:00", "11:00"), false);
  assert.equal(timeRangesOverlap("09:00", "10:00", "13:00", "14:00"), false);
});
const base = { hours: 2, date: "2026-11-12", startTime: "15:00", endTime: "17:00" };
check("monthly staff: every approved unpaid hour is charged", () => {
  assert.equal(
    unpaidHoursCharged({ ...base, pay: "MONTHLY", clockInAt: null, clockOutAt: null }),
    2,
  );
});
check("daily staff: charged on a day with a clock-in, not on a day without", () => {
  assert.equal(
    unpaidHoursCharged({
      ...base,
      pay: "DAILY",
      clockInAt: bkk("2026-11-12", "08:00"),
      clockOutAt: null,
    }),
    2,
  );
  assert.equal(unpaidHoursCharged({ ...base, pay: "DAILY", clockInAt: null, clockOutAt: null }), 0);
});
check("hourly staff who left at 15:00 for a 15:00-17:00 leave lose nothing more", () => {
  assert.equal(
    unpaidHoursCharged({
      ...base,
      pay: "HOURLY",
      clockInAt: bkk("2026-11-12", "08:00"),
      clockOutAt: bkk("2026-11-12", "15:00"),
    }),
    0,
  );
});
check("hourly staff who stayed clocked in through the leave are charged the overlap", () => {
  assert.equal(
    unpaidHoursCharged({
      ...base,
      pay: "HOURLY",
      clockInAt: bkk("2026-11-12", "08:00"),
      clockOutAt: bkk("2026-11-12", "16:00"),
    }),
    1,
  );
});

// A holiday inside a request that crosses a payroll edge (owner, 18 Dec 2026: leave on a holiday is not counted).
const OCT = [d("2026-10-01"), d("2026-11-01")];
const NOV = [d("2026-11-01"), d("2026-12-01")];
check("a request that saved its skipped holiday splits so both halves add up to its stored days", () => {
  const r = { startDate: d("2026-10-30"), endDate: d("2026-11-03"), days: 3, skippedHolidays: ["2026-11-02"] }; // Fri, Sat, (Sun), Mon holiday, Tue
  assert.equal(leaveDaysInPeriod(r, ...OCT), 2);
  assert.equal(leaveDaysInPeriod(r, ...NOV), 1);
});
check("an older request with no saved holidays keeps counting the holiday in each period", () => {
  const r = { startDate: d("2026-10-30"), endDate: d("2026-11-03"), days: 4, skippedHolidays: [] };
  assert.equal(leaveDaysInPeriod(r, ...OCT), 2);
  assert.equal(leaveDaysInPeriod(r, ...NOV), 2);
});
check("a request inside one period is its stored days", () => {
  const r = { startDate: d("2026-11-02"), endDate: d("2026-11-04"), days: 3, skippedHolidays: ["2026-11-02"] };
  assert.equal(leaveDaysInPeriod(r, ...NOV), 3);
});
check("the split does not depend on the holiday list today: only the request's own saved dates count", () => {
  const r = { startDate: d("2026-10-30"), endDate: d("2026-11-03"), days: 3, skippedHolidays: ["2026-11-02"] };
  assert.equal(leaveDaysInPeriod(r, ...OCT) + leaveDaysInPeriod(r, ...NOV), r.days);
  assert.equal(leaveDaysInPeriod({ ...r, skippedHolidays: undefined }, ...OCT), 2);
});

console.log(`\n${n} checks passed`);
