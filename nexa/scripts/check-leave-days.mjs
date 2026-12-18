// Checks how leave days are counted (Monday to Saturday; Sundays skipped) with made-up dates only.
// Run: node --experimental-strip-types scripts/check-leave-days.mjs
import assert from "node:assert/strict";
import {
  MEDICAL_CERT_MESSAGE,
  MEDICAL_CERT_NTH_MESSAGE,
  SICK_USES_WITHOUT_CERT,
  computeLeaveDays,
  isLeaveFreeDay,
  holidayYears,
  noLeaveDayMessage,
  SUNDAY_ONLY_MESSAGE,
  HOLIDAY_ONLY_MESSAGE,
  countSickUses,
  isSunday,
  medicalCertMessage,
  monthRangeUtc,
  monthsTouched,
  needsMedicalCertificate,
  sickCountRange,
  sickUsesBefore,
  sickWindow,
} from "../src/features/leave/days.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const day = (s) => new Date(`${s}T00:00:00Z`);
// 2030-03-04 is a Monday.
const MON = "2030-03-04";
const FRI = "2030-03-08";
const SAT = "2030-03-09";
const SUN = "2030-03-10";
const NEXT_MON = "2030-03-11";

check("the sample dates are the weekdays the checks assume", () => {
  assert.equal(day(MON).getUTCDay(), 1);
  assert.equal(day(SUN).getUTCDay(), 0);
  assert.equal(isSunday(day(SUN)), true);
  assert.equal(isSunday(day(SAT)), false);
});
check("a single working day counts 1, Saturday included", () => {
  assert.equal(computeLeaveDays(day(MON), day(MON), false), 1);
  assert.equal(computeLeaveDays(day(SAT), day(SAT), false), 1);
});
check("Monday to Saturday counts 6 days", () => {
  assert.equal(computeLeaveDays(day(MON), day(SAT), false), 6);
});
check("a range across a Sunday skips it: Friday to Monday is 3 days, not 4", () => {
  assert.equal(computeLeaveDays(day(FRI), day(NEXT_MON), false), 3);
});
check("a whole week Monday to the next Monday is 7 working days", () => {
  assert.equal(computeLeaveDays(day(MON), day(NEXT_MON), false), 7);
});
check("a request only on a Sunday counts 0 (the caller must reject it)", () => {
  assert.equal(computeLeaveDays(day(SUN), day(SUN), false), 0);
});
check("half a day is 0.5 on a working day and 0 on a Sunday", () => {
  assert.equal(computeLeaveDays(day(MON), day(MON), true), 0.5);
  assert.equal(computeLeaveDays(day(SUN), day(SUN), true), 0);
});
check("a long leave is counted without drifting (30 calendar days = 26 working days here)", () => {
  // 2030-03-04 (Mon) for 30 days ends 2030-04-02; 4 Sundays fall inside (Mar 10, 17, 24, 31).
  assert.equal(computeLeaveDays(day(MON), day("2030-04-02"), false), 26);
});
check("an end date before the start counts 0", () => {
  assert.equal(computeLeaveDays(day(NEXT_MON), day(MON), false), 0);
});

// Company holidays are not leave days (owner, 18 Dec 2026).
const hol = (...d) => new Set(d);
check("a company holiday inside a request is not counted: Monday to Friday with Wednesday a holiday is 4 days", () => {
  assert.equal(computeLeaveDays(day(MON), day("2030-03-08"), false, hol("2030-03-06")), 4);
});
check("a holiday that is also a Sunday is not counted twice", () => {
  assert.equal(computeLeaveDays(day(FRI), day(NEXT_MON), false, hol(day(SUN).toISOString().slice(0, 10))), 3);
});
check("a request only on a holiday counts 0 (the caller must reject it), whole or half day", () => {
  assert.equal(computeLeaveDays(day(MON), day(MON), false, hol(MON)), 0);
  assert.equal(computeLeaveDays(day(MON), day(MON), true, hol(MON)), 0);
});
check("a holiday outside the request, or no list at all, changes nothing", () => {
  assert.equal(computeLeaveDays(day(MON), day(SAT), false, hol("2031-01-01")), 6);
  assert.equal(computeLeaveDays(day(MON), day(SAT), false, undefined), 6);
  assert.equal(computeLeaveDays(day(MON), day(SAT), false, hol()), 6);
});
check("a Sunday or a holiday is a day with nothing to take leave for", () => {
  assert.equal(isLeaveFreeDay(day(SUN)), true);
  assert.equal(isLeaveFreeDay(day(MON), hol(MON)), true);
  assert.equal(isLeaveFreeDay(day(MON), hol("2031-01-01")), false);
});
check("the refusal message says holiday when a working weekday is only a holiday, Sunday when it is only Sundays", () => {
  assert.equal(noLeaveDayMessage(day(SUN), day(SUN), hol(MON)), SUNDAY_ONLY_MESSAGE);
  assert.equal(noLeaveDayMessage(day(MON), day(MON), hol(MON)), HOLIDAY_ONLY_MESSAGE);
  assert.equal(noLeaveDayMessage(day(SUN), day(NEXT_MON), hol(NEXT_MON)), HOLIDAY_ONLY_MESSAGE);
  assert.equal(noLeaveDayMessage(day(SUN), day(SUN)), SUNDAY_ONLY_MESSAGE);
});

check("the holiday list is loaded for every year a request runs through, not just the first and last", () => {
  assert.deepEqual(holidayYears("2026-12-20", "2028-01-05"), [2026, 2027, 2028]);
  assert.deepEqual(holidayYears("2026-03-01", "2026-03-02"), [2026]);
  assert.deepEqual(holidayYears("2026-03-01", undefined), [2026]);
  assert.deepEqual(holidayYears("2026-03-01", "2020-01-01"), [2026]);
  assert.deepEqual(holidayYears("", "2026-01-01"), []);
  assert.equal(holidayYears("2026-01-01", "2090-01-01").length, 5);
});

// Sick leave and the medical certificate: the 3rd use of a month onward, or more than 2 days in one request.
const sick = (status, startDate, type = "SICK") => ({ type, status, startDate });
check("the first two uses of sick leave need no certificate, the third does", () => {
  assert.equal(SICK_USES_WITHOUT_CERT, 2);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 1, 0), false);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 1, 1), false);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 1, 2), true);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 1, 5), true);
});
check("the third use needs it even for hourly or half-day sick leave", () => {
  assert.equal(needsMedicalCertificate("SICK", "HOUR", null, 2), true);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 0.5, 2), true);
  assert.equal(needsMedicalCertificate("SICK", "HOUR", null, 1), false);
});
check("the old rule still asks for it: more than 2 days in one request, from the very first use", () => {
  assert.equal(needsMedicalCertificate("SICK", "DAY", 3, 0), true);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 2, 0), false);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 3), true);
});
check("other leave types never need a certificate", () => {
  for (const t of ["ANNUAL", "PERSONAL", "UNPAID", "OTHER"]) assert.equal(needsMedicalCertificate(t, "DAY", 9, 9), false);
});
check("a use is a waiting or approved sick request of that month; rejected, cancelled, other types and other months do not count", () => {
  const list = [
    sick("APPROVED", "2030-03-04"),
    sick("PENDING", "2030-03-10"),
    sick("REJECTED", "2030-03-11"),
    sick("CANCELLED", "2030-03-12"),
    sick("APPROVED", "2030-03-13", "ANNUAL"),
    sick("APPROVED", "2030-02-28"),
    sick("APPROVED", "2029-03-10"),
    sick("APPROVED", day("2030-03-31")),
  ];
  assert.equal(countSickUses(list, 2030, 2), 3, "March 2030");
  assert.equal(countSickUses(list, 2030, 1), 1, "February 2030");
  assert.equal(countSickUses(list, 2029, 2), 1, "March 2029");
  assert.equal(countSickUses([], 2030, 2), 0);
});
check("two uses in a month are free, the third of that month needs the certificate, and the next month starts again", () => {
  const list = [sick("APPROVED", "2030-01-10"), sick("PENDING", "2030-01-20")];
  const jan = countSickUses(list, 2030, 0);
  assert.equal(jan, 2);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 1, jan), true);
  const feb = countSickUses(list, 2030, 1);
  assert.equal(feb, 0);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 1, feb), false);
});
check("the message says the monthly count once it applies, else the length of the request", () => {
  assert.equal(medicalCertMessage(0), MEDICAL_CERT_MESSAGE);
  assert.equal(medicalCertMessage(1), MEDICAL_CERT_MESSAGE);
  assert.equal(medicalCertMessage(2), MEDICAL_CERT_NTH_MESSAGE);
  assert.ok(MEDICAL_CERT_NTH_MESSAGE.includes("ครั้งที่ 3 ขึ้นไปในเดือนเดียวกัน"));
  assert.ok(!MEDICAL_CERT_NTH_MESSAGE.includes("เดือนนี้"), "a leave that runs into another month must not be told \"this month\"");
});

check("the month window is the first of the month up to the first of the next, December rolls into January, February follows leap years", () => {
  const iso = (r) => [r.from.toISOString().slice(0, 10), r.to.toISOString().slice(0, 10)];
  assert.deepEqual(iso(monthRangeUtc(2030, 2)), ["2030-03-01", "2030-04-01"]);
  assert.deepEqual(iso(monthRangeUtc(2030, 11)), ["2030-12-01", "2031-01-01"]);
  assert.deepEqual(iso(monthRangeUtc(2028, 1)), ["2028-02-01", "2028-03-01"]);
  // A request on the last day of the month is inside its own window, the first of the next month is not.
  const dec = monthRangeUtc(2030, 11);
  assert.ok(day("2030-12-31") >= dec.from && day("2030-12-31") < dec.to);
  assert.ok(!(day("2031-01-01") < dec.to));
});
check("the form's dates come from the start and end, or from the person's clock when the start is empty or unreadable", () => {
  const now = new Date(2030, 6, 15, 10, 0, 0); // local time, July
  const iso = (r) => [r.start.toISOString().slice(0, 10), r.end.toISOString().slice(0, 10)];
  assert.deepEqual(iso(sickCountRange("2030-03-04", "2030-03-06", now)), ["2030-03-04", "2030-03-06"]);
  assert.deepEqual(iso(sickCountRange("2030-03-04", "", now)), ["2030-03-04", "2030-03-04"]);
  assert.deepEqual(iso(sickCountRange("2030-03-04", "2030-03-01", now)), ["2030-03-04", "2030-03-04"], "an end before the start means the start");
  assert.deepEqual(iso(sickCountRange("", "", now)), ["2030-07-01", "2030-07-01"]);
  assert.deepEqual(iso(sickCountRange(undefined, undefined, now)), ["2030-07-01", "2030-07-01"]);
  assert.deepEqual(iso(sickCountRange("2030-0", "2030-0", now)), ["2030-07-01", "2030-07-01"]);
});
check("months touched runs from the start month to the end month and rolls over the year", () => {
  const m = (a, b) => monthsTouched(day(a), day(b)).map((x) => `${x.year}-${x.month + 1}`);
  assert.deepEqual(m("2030-03-04", "2030-03-31"), ["2030-3"]);
  assert.deepEqual(m("2030-01-30", "2030-02-02"), ["2030-1", "2030-2"]);
  assert.deepEqual(m("2030-12-30", "2031-01-02"), ["2030-12", "2031-1"]);
  assert.deepEqual(m("2030-03-04", "2030-03-01"), ["2030-3"], "an end before the start is the start");
});
check("a leave that runs through two months counts as a use in each (month by month)", () => {
  const span = { type: "SICK", status: "APPROVED", startDate: "2030-01-30", endDate: "2030-02-02" };
  assert.equal(countSickUses([span], 2030, 0), 1, "January");
  assert.equal(countSickUses([span], 2030, 1), 1, "February");
  assert.equal(countSickUses([span], 2030, 2), 0, "March");
  assert.equal(countSickUses([{ ...span, status: "REJECTED" }], 2030, 1), 0);
  // Dates only on one side of the month do not count: it ended on the last day before, or starts on the first day after.
  assert.equal(countSickUses([{ ...span, startDate: "2030-01-10", endDate: "2030-01-31" }], 2030, 1), 0);
  assert.equal(countSickUses([{ ...span, startDate: "2030-03-01", endDate: "2030-03-02" }], 2030, 1), 0);
});
check("a new leave needs the certificate when any month it runs through already has two uses", () => {
  const list = [
    { type: "SICK", status: "APPROVED", startDate: "2030-02-05", endDate: "2030-02-05" },
    { type: "SICK", status: "PENDING", startDate: "2030-02-20", endDate: "2030-02-20" },
  ];
  // Starts on 30 January (no uses there) but runs into February (2 uses).
  const prior = sickUsesBefore(list, day("2030-01-30"), day("2030-02-01"));
  assert.equal(prior, 2);
  assert.equal(needsMedicalCertificate("SICK", "DAY", 2, prior), true);
  // Entirely in January: free.
  assert.equal(sickUsesBefore(list, day("2030-01-30"), day("2030-01-31")), 0);
  assert.equal(sickUsesBefore([], day("2030-01-30"), day("2030-02-01")), 0);
});

check("the window read for a new leave covers whole months, and its edges decide which requests count", () => {
  const w = sickWindow(day("2030-01-30"), day("2030-02-02"));
  assert.equal(w.from.toISOString().slice(0, 10), "2030-01-01");
  assert.equal(w.to.toISOString().slice(0, 10), "2030-03-01");
  const one = sickWindow(day("2030-12-15"), day("2030-12-15"));
  assert.deepEqual([one.from.toISOString().slice(0, 10), one.to.toISOString().slice(0, 10)], ["2030-12-01", "2031-01-01"]);
  // The server reads requests with startDate < to and endDate >= from. A request ending the day before the window, or
  // starting on the day it closes, is outside it; one ending on its first day or starting on its last day is inside.
  const inside = (r) => day(r.s) < w.to && day(r.e) >= w.from;
  assert.equal(inside({ s: "2029-12-20", e: "2029-12-31" }), false, "ends the day before");
  assert.equal(inside({ s: "2029-12-20", e: "2030-01-01" }), true, "ends on the first day");
  assert.equal(inside({ s: "2030-02-28", e: "2030-02-28" }), true, "starts on the last day");
  assert.equal(inside({ s: "2030-03-01", e: "2030-03-02" }), false, "starts the day the window closes");
});

console.log(`\n${n} checks passed`);
