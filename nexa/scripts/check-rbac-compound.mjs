// Checks the "a&!b" permission form the menu uses to show the evaluation summary only to people who cannot open the full report.
// Run: node --experimental-strip-types scripts/check-rbac-compound.mjs
import assert from "node:assert/strict";
import { can } from "../src/lib/auth/rbac.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const SUMMARY = "report:read&!campaign:update";

check("plain permissions behave as before, wildcards included", () => {
  assert.equal(can(["report:read"], "report:read"), true);
  assert.equal(can(["report:*"], "report:read"), true);
  assert.equal(can(["*"], "campaign:update"), true);
  assert.equal(can([], "report:read"), false);
});
check("a reader who cannot open the full report sees the summary", () => {
  assert.equal(can(["report:read"], SUMMARY), true);
});
check("HR, who can open the full report, does not see the summary as well", () => {
  assert.equal(can(["report:read", "campaign:update"], SUMMARY), false);
  assert.equal(can(["report:read", "campaign:*"], SUMMARY), false);
});
check("the super admin counts as able to open the full report", () => {
  assert.equal(can(["*"], SUMMARY), false);
});
check("someone who cannot read reports sees neither", () => {
  assert.equal(can(["campaign:update"], SUMMARY), false);
  assert.equal(can([], SUMMARY), false);
});

console.log(`\n${n} checks passed`);
