// Round cards must label forms from the frozen snapshot scale, not a stale live name.
// Run: node --experimental-strip-types scripts/check-form-display-name.mjs
import assert from "node:assert/strict";
import { displayFormName } from "../src/features/appraisal-round/form-snapshot.ts";

const live = { name: "แบบประเมิน 2026 New (สเกล 1-3)", version: 2 };
const snap = {
  id: "f1",
  name: "แบบประเมิน 2026 New (สเกล 1-3)",
  version: 2,
  ratingMax: 5,
  questions: [],
};

assert.match(displayFormName(live, snap), /ให้คะแนน 1 ถึง 5/);
assert.doesNotMatch(displayFormName(live, snap), /สเกล 1-3/);
assert.doesNotMatch(displayFormName(live, snap), /สเกล 1-5/);
assert.equal(displayFormName(live, null), "แบบประเมิน 2026 New (สเกล 1-3) เวอร์ชัน 2");

console.log("form-display-name check ok");
