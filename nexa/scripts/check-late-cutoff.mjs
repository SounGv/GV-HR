// Owner decision of 12 Dec 2026: no grace period. With the 09:00 start, 09:00 is on time and 09:01 is late, everywhere.
// Run: node --experimental-strip-types scripts/check-late-cutoff.mjs
import assert from "node:assert/strict";
import { LATE_GRACE_MIN, lateOrPresent, SHIFT_START_MIN } from "../src/lib/datetime.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("late grace is 0 minutes", () => assert.equal(LATE_GRACE_MIN, 0));
check("09:00 is on time and 09:01 is late", () => {
  assert.equal(SHIFT_START_MIN, 9 * 60);
  assert.equal(lateOrPresent(9 * 60), "PRESENT");
  assert.equal(lateOrPresent(9 * 60 + 1), "LATE");
});
check("09:04 is late (the case reported on 12 Dec)", () => assert.equal(lateOrPresent(9 * 60 + 4), "LATE"));
check("another shift start follows the same rule", () => {
  assert.equal(lateOrPresent(8 * 60 + 30, 8 * 60 + 30), "PRESENT");
  assert.equal(lateOrPresent(8 * 60 + 31, 8 * 60 + 30), "LATE");
});

console.log(`\n${n} checks passed`);
