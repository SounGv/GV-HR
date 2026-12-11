// Days left of a leave type must be cut to 4 decimals (leaveDaysLeft), never a bare "totalDays - usedDays":
// hour-unit leave is stored as hours / 8, so 2.3 - 0.5 printed 1.7999999999999998 on the phone home screen.
// Run: node --experimental-strip-types scripts/check-leave-days-left.mjs
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanLeaveNumber, leaveDaysLeft } from "../src/features/leave/hour-pool.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("2.3 days with 0.5 used leaves exactly 1.8", () => {
  assert.equal(2.3 - 0.5, 1.7999999999999998); // the raw subtraction is wrong
  assert.equal(leaveDaysLeft(2.3, 0.5), 1.8);
  assert.equal(leaveDaysLeft(6, 4.2), 1.8);
});
check("hour-sized steps keep their value (1.875 stays 1.875)", () => {
  assert.equal(leaveDaysLeft(3, 1.125), 1.875);
});
check("a sum of pending requests is cleaned too (0.1 + 0.2 shows 0.3)", () => {
  assert.equal(0.1 + 0.2, 0.30000000000000004);
  assert.equal(cleanLeaveNumber(0.1 + 0.2), 0.3);
});
check("never below 0", () => {
  assert.equal(leaveDaysLeft(6, 7), 0);
});

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(name)) files.push(p);
  }
};
walk(join(root, "src"));

// Allowed: hour-pool.ts (the helper itself) and places that round the result themselves.
const ALLOW = new Set(["src/features/leave/hour-pool.ts", "src/features/leave/balance-cards.tsx", "src/features/leave/year-rollover.ts", "src/features/ai/read-summary.ts"]);
check("no bare totalDays - usedDays outside the helper", () => {
  const bad = [];
  for (const f of files) {
    const rel = f.slice(root.length).replace(/\\/g, "/").replace(/^\//, "");
    if (ALLOW.has(rel)) continue;
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (/\btotalDays\s*-\s*[\w.]*usedDays\b/.test(line)) bad.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, [], `use leaveDaysLeft(total, used) instead: ${bad.join(", ")}`);
});

console.log(`${n} checks passed`);
