// Checks the document expiry reminder rules (A4): which day a reminder goes out and what the list shows.
// Run: node --experimental-strip-types scripts/check-document-expiry.mjs
import assert from "node:assert/strict";
import {
  EXPIRY_REMINDER_TYPES,
  daysUntilExpiry,
  dueReminderStage,
  expiryStatus,
  expiryReminderText,
  isRealDate,
} from "../src/features/employee-document/expiry.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const d = (s) => new Date(`${s}T00:00:00Z`);

check("ID card, contract and work permit are reminded; degree and other are not", () => {
  assert.deepEqual([...EXPIRY_REMINDER_TYPES].sort(), ["CONTRACT", "ID_CARD", "WORK_PERMIT"]);
});
check("days left counts calendar days, across a month and a year end", () => {
  assert.equal(daysUntilExpiry(d("2027-01-17"), d("2026-12-18")), 30);
  assert.equal(daysUntilExpiry(d("2026-12-18"), d("2026-12-18")), 0);
  assert.equal(daysUntilExpiry(d("2026-12-17"), d("2026-12-18")), -1);
});
check("nothing before 30 days", () => {
  assert.equal(dueReminderStage(31, null), null);
  assert.equal(dueReminderStage(120, null), null);
});
check("the 30-day reminder goes out from day 30 down to day 8, once", () => {
  assert.equal(dueReminderStage(30, null), 30);
  assert.equal(dueReminderStage(8, null), 30);
  assert.equal(dueReminderStage(20, 30), null);
});
check("the 7-day reminder follows the 30-day one, once", () => {
  assert.equal(dueReminderStage(7, 30), 7);
  assert.equal(dueReminderStage(0, 30), 7);
  assert.equal(dueReminderStage(3, 7), null);
});
check("a date first set inside 7 days sends only the 7-day reminder, not two on one day", () => {
  assert.equal(dueReminderStage(5, null), 7);
});
check("an expired document is not reminded", () => {
  assert.equal(dueReminderStage(-1, null), null);
  assert.equal(dueReminderStage(-1, 30), null);
});
check("the list shows expired, soon and far", () => {
  assert.deepEqual(expiryStatus(-3), { tone: "expired", label: "หมดอายุแล้ว 3 วัน" });
  assert.deepEqual(expiryStatus(0), { tone: "expired", label: "หมดอายุวันนี้" });
  assert.deepEqual(expiryStatus(30), { tone: "soon", label: "อีก 30 วัน" });
  assert.deepEqual(expiryStatus(31), { tone: "ok", label: "อีก 31 วัน" });
});
check("HR is told whose document it is; the owner is told what to do", () => {
  const hr = expiryReminderText({ docLabel: "สัญญาจ้าง", employeeName: "สมชาย", daysLeft: 7, forOwner: false });
  assert.equal(hr.title, "สัญญาจ้าง ของ สมชาย จะหมดอายุในอีก 7 วัน");
  const own = expiryReminderText({ docLabel: "บัตรประชาชน", employeeName: "สมชาย", daysLeft: 0, forOwner: true });
  assert.equal(own.title, "บัตรประชาชน ของคุณจะหมดอายุวันนี้");
});

check("only real calendar dates are accepted: 31 February is refused, not rolled to March", () => {
  assert.equal(isRealDate("2026-12-31"), true);
  assert.equal(isRealDate("2028-02-29"), true);
  assert.equal(isRealDate("2026-02-29"), false);
  assert.equal(isRealDate("2026-02-31"), false);
  assert.equal(isRealDate("2026-13-01"), false);
  assert.equal(isRealDate("2026-1-1"), false);
});

console.log(`\n${n} checks passed`);
