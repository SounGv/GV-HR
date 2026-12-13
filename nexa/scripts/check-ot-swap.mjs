// D4 (OT past midnight) and D11 (shift swap notifications), owner-approved 5 Dec 2026.
// Run: node --experimental-strip-types scripts/check-ot-swap.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  computeHours,
  findOtClash,
  isOvernightRange,
  otClashMessage,
  otMinutes,
  otTimeline,
  otTimeRangeLabel,
  shiftOverlapMessage,
} from "../src/features/overtime/calc.ts";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("D4 overnight OT hours = end + 24h - start, same-day rules unchanged", () => {
  assert.equal(computeHours("20:00", "01:00", true), 5, "20:00 to 01:00 next day is 5 hours");
  assert.equal(computeHours("22:30", "06:00", true), 7.5);
  assert.equal(computeHours("23:50", "00:10", true), 0.33);
  assert.equal(otMinutes("20:00", "01:00", true), 300);
  // Next day: end must be before start, otherwise the stored strings would read as a same-day range (and over 24h).
  assert.equal(computeHours("20:00", "21:00", true), 0, "ticked next day with end after start would be 25 hours");
  assert.equal(computeHours("20:00", "20:00", true), 0, "a full 24 hours is not a valid OT request");
  // Same day: unchanged.
  assert.equal(computeHours("18:00", "20:00"), 2);
  assert.equal(computeHours("20:00", "01:00"), 0, "without the tick an end before start is refused, not wrapped");
  assert.equal(computeHours("18:00", "18:00"), 0);
});

check("D4 stored overnight ranges read as next day (no new column, end before start)", () => {
  assert.equal(isOvernightRange("20:00", "01:00"), true);
  assert.equal(isOvernightRange("18:00", "20:00"), false);
  assert.equal(otTimeRangeLabel("20:00", "01:00"), "20:00–01:00 (วันถัดไป)");
  assert.equal(otTimeRangeLabel("18:00", "20:00"), "18:00–20:00");
});

check("D4 overnight OT on a working day is checked against that day's shift", () => {
  const dayShift = { startMin: 8 * 60, endMin: 17 * 60 };
  assert.equal(shiftOverlapMessage("20:00", "01:00", dayShift), null, "after the shift and into the night is fine");
  assert.notEqual(shiftOverlapMessage("16:00", "01:00", dayShift), null, "starting inside the shift overlaps it");
  assert.equal(shiftOverlapMessage("18:00", "20:00", dayShift), null);
  assert.notEqual(shiftOverlapMessage("16:00", "18:00", dayShift), null);
});

check("D4 the part after midnight is checked against the next day's assigned shift", () => {
  const dayShift = { startMin: 8 * 60, endMin: 17 * 60 };
  const earlyNext = { startMin: 6 * 60, endMin: 15 * 60 };
  assert.equal(shiftOverlapMessage("20:00", "01:00", dayShift, earlyNext), null, "ends before the next shift starts");
  assert.equal(shiftOverlapMessage("22:00", "06:00", dayShift, earlyNext), null, "ending exactly at the next shift start is fine");
  assert.match(shiftOverlapMessage("22:00", "07:00", dayShift, earlyNext) ?? "", /วันถัดไป.*06:00/, "runs into the next day's shift");
  assert.equal(shiftOverlapMessage("22:00", "07:00", dayShift, null), null, "no assigned shift the next day: not checked");
  assert.equal(
    shiftOverlapMessage("22:00", "07:00", dayShift, { startMin: 22 * 60, endMin: 6 * 60 }),
    null,
    "an overnight next-day shift is not checked, same as the same-day rule",
  );
  assert.equal(shiftOverlapMessage("18:00", "20:00", dayShift, earlyNext), null, "a same-day range never looks at the next day");
  assert.notEqual(
    shiftOverlapMessage("22:00", "07:00", { startMin: 22 * 60, endMin: 6 * 60 }, earlyNext),
    null,
    "an overnight shift today still lets the next-day check run",
  );
});

check("D4 OT clashes are found across days on one timeline", () => {
  assert.deepEqual(otTimeline("22:00", "02:00"), [1320, 1560], "overnight ends past 1440");
  assert.deepEqual(otTimeline("22:00", "02:00", -1), [-120, 120], "the day before is shifted back 1440");
  assert.deepEqual(otTimeline("00:30", "03:00", 1), [1470, 1620], "the day after is shifted forward 1440");
  const prev = { startTime: "22:00", endTime: "02:00", dayOffset: -1 };
  assert.equal(findOtClash("00:30", "03:00", [prev]), prev, "D+1 00:30-03:00 overlaps D 22:00-02:00");
  assert.equal(findOtClash("02:00", "04:00", [prev]), undefined, "starting when the overnight one ends is fine");
  const next = { startTime: "00:30", endTime: "03:00", dayOffset: 1 };
  assert.equal(findOtClash("22:00", "02:00", [next]), next, "an overnight request clashes with the next day's early one");
  assert.equal(findOtClash("22:00", "00:30", [next]), undefined, "ending when the next day's one starts is fine");
  const sameNight = { startTime: "22:00", endTime: "02:00", dayOffset: 0 };
  assert.equal(findOtClash("06:00", "08:00", [sameNight]), undefined, "same-day morning does not clash with that night");
  assert.equal(findOtClash("23:00", "01:00", [sameNight]), sameNight);
  assert.equal(findOtClash("18:00", "20:00", [{ startTime: "19:00", endTime: "21:00", dayOffset: 0 }])?.startTime, "19:00");
  assert.equal(findOtClash("18:00", "20:00", [{ startTime: "20:00", endTime: "21:00", dayOffset: 0 }]), undefined);
  assert.equal(findOtClash("18:00", "20:00", [{ startTime: "18:00", endTime: "20:00", dayOffset: -1 }]), undefined, "same hours on another day");
  assert.match(otClashMessage(prev), /^วันก่อนหน้ามีคำขอ OT 22:00-02:00 น\. \(ถึงวันถัดไป\) อยู่แล้ว/);
  assert.match(otClashMessage({ startTime: "18:00", endTime: "20:00", dayOffset: 0 }), /^วันนั้นมีคำขอ OT 18:00-20:00 น\. อยู่แล้ว/);
  assert.match(otClashMessage(next), /^วันถัดไปมีคำขอ OT 00:30-03:00 น\. อยู่แล้ว/);
});

check("D4 createOvertime loads the day before and after and approval checks the next day's shift", () => {
  const svc = read("src/features/overtime/service.ts");
  const create = /export async function createOvertime[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.match(create, /addDays\(input\.date, -1\)/, "the day before must be loaded");
  assert.match(create, /addDays\(input\.date, 1\)/, "the day after must be loaded");
  assert.match(create, /findOtClash\(/);
  assert.match(create, /assignedShiftMinutes\(/, "the part after midnight must be checked on create");
  const decide = /export async function decideOvertime[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.match(decide, /assignedShiftMinutes\(/, "the part after midnight must be checked on approval");
});

check("D4 the API and the form both take endsNextDay and use the shared rule", () => {
  const schema = read("src/features/overtime/schema.ts");
  assert.match(schema, /endsNextDay: z\.boolean\(\)/);
  assert.match(schema, /otMinutes\(d\.startTime, d\.endTime, d\.endsNextDay\)/, "the API schema must validate on the shifted time");
  assert.match(schema, /MIN_OT_MINUTES/, "the minimum OT length still applies");
  const svc = read("src/features/overtime/service.ts");
  assert.match(svc, /computeHours\(input\.startTime, input\.endTime, input\.endsNextDay\)/, "createOvertime must store the overnight hours");
  const form = read("src/features/overtime/overtime-form-page.tsx");
  assert.match(form, /name="endsNextDay"/, "the form lost the ออกงานวันถัดไป tick");
  assert.match(form, /ออกงานวันถัดไป/);
  assert.match(form, /otMinutes\(d\.startTime, d\.endTime, d\.endsNextDay\)/);
  assert.match(form, /computeHours\(start, end, endsNextDay\)/, "the form total must match what the server stores");
  assert.doesNotMatch(form, /d\.endTime > d\.startTime/, "the old same-day-only rule is back");
});

check("D4 payroll and reports sum the stored hours / amount, never re-derive from the times", () => {
  for (const p of ["src/features/payroll/service.ts", "src/features/report/service.ts", "src/features/dashboard/service.ts"]) {
    assert.doesNotMatch(read(p), /computeHours\(/, `${p} recomputes OT hours from the times; read the stored value`);
  }
});

check("D11 swap requests notify approvers and the colleague, decisions notify both people, in-app only", () => {
  const svc = read("src/features/shift/service.ts");
  const create = /export async function createSwapRequest[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.ok(create, "createSwapRequest is gone");
  assert.match(create, /notifySwapApprovers\(/, "a new swap request must tell whoever can approve it");
  assert.match(create, /notifySwap\(\s*companyId,\s*record\.targetEmployee\.id/, "the colleague must hear about the request");
  const decide = /export async function decideSwapRequest[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.ok(decide, "decideSwapRequest is gone");
  assert.match(decide, /notifySwap\(\s*companyId,\s*updated\.requesterEmployee\.id/, "the requester must hear the answer");
  assert.match(decide, /notifySwap\(\s*companyId,\s*updated\.targetEmployee\.id/, "the colleague must hear the answer");
  const approvers = /async function notifySwapApprovers[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.match(approvers, /"shift:approve"/, "approvers are the shift:approve holders isHrLevel lets in");
  assert.match(approvers, /managerId/, "the requester's manager can decide too");
  assert.doesNotMatch(approvers, /Promise\.all/, "pool limit 1: notify one at a time");
  assert.match(svc, /line: false/, "swap notices stay in the app");
  assert.match(svc, /SWAP_LINK = "\/shifts\?tab=swap"/);
  assert.match(svc, /function hasSwapApproveAll[\s\S]{0,200}"shift:approve"/, "the approve check and the notice must use the same permission");
  assert.match(svc, /function isHrLevel[\s\S]{0,120}hasSwapApproveAll\(/, "isHrLevel must use that one rule");
});

console.log(`\n${n} checks passed`);
