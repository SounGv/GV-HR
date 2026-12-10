// Checks the order a day's shift is picked in: rostered shift, then the person's standing shift in
// force on that day (history by effectiveFrom), then the company default; that changing a standing
// shift never rewrites earlier days; and that Saturday only moves when saturdayFull is on.
// Run: node --experimental-strip-types scripts/check-shift-default.mjs
import assert from "node:assert/strict";
import { ShiftMap, currentDefaultRow, pickShift, standingShiftFor, toDefaultRow } from "../src/lib/shift-rules.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

const MON = new Date("2026-12-07T00:00:00.000Z");
const SAT = new Date("2026-12-12T00:00:00.000Z");
const company = { startMin: 9 * 60, endMin: 18 * 60 };
const companySat = { startMin: 9 * 60, endMin: 12 * 60 };
const early = { startTime: "07:30", endTime: "17:30" };
const late = { startTime: "11:00", endTime: "19:00" };
const row = (effectiveFrom, template, saturdayFull = false) => toDefaultRow({ effectiveFrom, saturdayFull, template });
const withHistory = (id, ...rows) => {
  const m = new ShiftMap();
  m.defaults.set(id, rows);
  return m;
};

check("no standing shift and no roster: company default", () => {
  assert.deepEqual(pickShift(new ShiftMap(), "e1", MON, company), company);
});
check("a plain Map (callers that build one by hand) behaves like before", () => {
  assert.deepEqual(pickShift(new Map(), "e1", MON, company), company);
});
check("standing shift is used on a weekday with no roster entry", () => {
  const m = withHistory("e1", row("2026-01-01", early));
  assert.deepEqual(pickShift(m, "e1", MON, company), { startMin: 450, endMin: 1050 });
});
check("a day before the shift starts keeps the company default (past days do not change)", () => {
  const m = withHistory("e1", row("2026-12-08", early));
  assert.deepEqual(pickShift(m, "e1", MON, company), company);
});
check("the start date itself is covered", () => {
  const m = withHistory("e1", row("2026-12-07", early));
  assert.deepEqual(pickShift(m, "e1", MON, company), { startMin: 450, endMin: 1050 });
});
check("changing the shift later leaves the earlier period on the old shift", () => {
  const m = withHistory("e1", row("2026-01-01", early), row("2026-12-10", late));
  assert.deepEqual(pickShift(m, "e1", MON, company), { startMin: 450, endMin: 1050 });
  assert.deepEqual(pickShift(m, "e1", new Date("2026-12-10T00:00:00.000Z"), company), { startMin: 660, endMin: 1140 });
});
check("a row with no template sends the person back to the company default from that date", () => {
  const m = withHistory("e1", row("2026-01-01", early), row("2026-12-01", null));
  assert.deepEqual(pickShift(m, "e1", MON, company), company);
});
check("a rostered day beats the standing shift", () => {
  const m = withHistory("e1", row("2026-01-01", early));
  m.set("e1|2026-12-07", { startMin: 14 * 60, endMin: 22 * 60 });
  assert.deepEqual(pickShift(m, "e1", MON, company), { startMin: 840, endMin: 1320 });
});
check("standing shift is per person: another employee keeps the company default", () => {
  const m = withHistory("e1", row("2026-01-01", early));
  assert.deepEqual(pickShift(m, "e2", MON, company), company);
});
check("Saturday keeps the company Saturday rule unless saturdayFull is on", () => {
  const m = withHistory("e1", row("2026-01-01", early));
  assert.deepEqual(pickShift(m, "e1", SAT, companySat, true), companySat);
});
check("Saturday uses the standing shift when saturdayFull is on", () => {
  const m = withHistory("e1", row("2026-01-01", early, true));
  assert.deepEqual(pickShift(m, "e1", SAT, companySat, true), { startMin: 450, endMin: 1050 });
});
check("where Saturday is already a full day (daily workers) the standing shift applies on Saturday too", () => {
  const m = withHistory("e1", row("2026-01-01", early));
  assert.deepEqual(pickShift(m, "e1", SAT, company, false), { startMin: 450, endMin: 1050 });
});
check("a rostered Saturday beats everything", () => {
  const m = withHistory("e1", row("2026-01-01", early, true));
  m.set("e1|2026-12-12", { startMin: 8 * 60, endMin: 12 * 60 });
  assert.deepEqual(pickShift(m, "e1", SAT, companySat, true), { startMin: 480, endMin: 720 });
});
check("currentDefaultRow picks the latest start on or before the day and ignores later ones", () => {
  const h = [row("2026-01-01", early), row("2026-06-01", late), row("2027-01-01", early)];
  assert.equal(currentDefaultRow(h, "2026-12-07")?.effectiveFrom, "2026-06-01");
  assert.equal(currentDefaultRow(h, "2025-12-31"), undefined);
  assert.equal(currentDefaultRow(undefined, "2026-12-07"), undefined);
});
check("standingShiftFor does not change the company default object it was given", () => {
  const before = { ...companySat };
  standingShiftFor(row("2026-01-01", early), SAT, companySat);
  assert.deepEqual(companySat, before);
});

console.log(`\n${n} checks passed`);
