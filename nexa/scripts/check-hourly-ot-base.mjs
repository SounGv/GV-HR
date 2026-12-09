// HOURLY base hours must subtract approved OT so those minutes are not paid at 1× and again at the multiplier.
// Run: node --experimental-strip-types scripts/check-hourly-ot-base.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hourlyBaseHours } from "../src/features/payroll/calc.ts";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (p) => readFileSync(join(root, p), "utf8");

assert.equal(hourlyBaseHours(10, 2), 8);
assert.equal(hourlyBaseHours(10, 0), 10);
assert.equal(hourlyBaseHours(2, 5), 0);
assert.equal(hourlyBaseHours(-1, 1), 0);

const service = read("src/features/payroll/service.ts");
assert.match(service, /hourlyBaseHours/);
assert.match(service, /_sum:\s*\{\s*estimatedAmount:\s*true,\s*hours:\s*true/);
assert.match(service, /otHoursMap/);

console.log("hourly-ot-base check ok");
