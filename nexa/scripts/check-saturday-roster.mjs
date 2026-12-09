// Saturday: missed-scan "no scan" only for people with a shift that day; import OT uses resolved shift end.
// Run: node scripts/check-saturday-roster.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (p) => readFileSync(join(root, p), "utf8");

const missed = read("src/features/attendance/missed-scan-check.ts");
assert.match(missed, /saturdayRoster|ShiftAssignment/);
assert.match(missed, /isSaturday/);
assert.match(missed, /saturdayRoster\.has/);
assert.match(missed, /DAILY_WORKER/);
assert.match(missed, /compensationType === "DAILY"/);
assert.match(missed, /isSaturday && isDaily/);

const imp = read("src/features/attendance-import/service.ts");
assert.doesNotMatch(imp, /getUTCDay\(\)\s*!==\s*6/);
assert.match(imp, /shift\.endMin/);
assert.match(imp, /resolved end|half-day|DAILY_WORKER/);

console.log("saturday-roster check ok");
