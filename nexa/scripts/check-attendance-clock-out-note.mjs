// Off-site clock-out note and WFH note (owner + HR, 16 Dec 2026): clock-out outside the area is allowed with an
// optional note, WFH clock-in has an optional note, and HR reads both in the attendance report.
// Run: node --experimental-strip-types scripts/check-attendance-clock-out-note.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { attendanceNoteText } from "../src/features/attendance/note-text.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

check("note text: in only, out only, both, none", () => {
  assert.equal(attendanceNoteText("นำเข้าจากไฟล์โดยฝ่ายบุคคล", null), "นำเข้าจากไฟล์โดยฝ่ายบุคคล");
  assert.equal(attendanceNoteText(null, "นอกพื้นที่ (ห่าง 650 ม.)"), "ออก: นอกพื้นที่ (ห่าง 650 ม.)");
  assert.equal(attendanceNoteText("รอช่าง", "นอกพื้นที่ (ห่าง 1240 ม.): ไปส่งของ", " / "), "เข้า: รอช่าง / ออก: นอกพื้นที่ (ห่าง 1240 ม.): ไปส่งของ");
  assert.equal(attendanceNoteText("  ", null), null);
  assert.equal(attendanceNoteText(null, undefined), null);
});

const schema = read("prisma/schema.prisma");
const migration = read("prisma/migrations/20261216100000_attendance_clock_out_note/migration.sql");
check("column is additive and nullable", () => {
  assert.match(schema, /clockOutNote String\?/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS "clockOutNote" TEXT;/);
  assert.doesNotMatch(migration.replace(/^--.*$/gm, ""), /DROP|NOT NULL|UPDATE /);
});

const service = read("src/features/attendance/service.ts");
check("clock-out stores the off-site note and is never refused for distance", () => {
  assert.match(service, /export function offsiteClockOutNote\(/);
  assert.match(service, /clockOutNote,\n\s+moodOut:/);
  const clockOut = service.slice(service.indexOf("export async function clockOut("));
  assert.doesNotMatch(clockOut.slice(0, clockOut.indexOf("updateMany")), /resolveOffsite\(|enforceGeofence\(/);
});
check("WFH clock-in keeps its optional note", () => {
  assert.match(service, /const wfhNote = isWfh && !qrVerified \? input\.offsiteReason\?\.trim\(\) \|\| null : null;/);
  assert.match(service, /note: clockInNote/);
});

const flow = read("src/components/mobile/mobile-checkin-flow.tsx");
const card = read("src/components/mobile/mobile-checkin-card.tsx");
check("phone: off-site clock-out asks for an optional note, WFH card has a note field", () => {
  assert.match(flow, /function confirmCapture\(\)/);
  // The off-site clock-out note is typed on the map screen and sent as the reason on save (no screen of its own).
  assert.match(flow, /const note = mode === "out" && outside \? offsiteReason\.trim\(\) : "";/);
  assert.match(flow, /void submit\(note \|\| undefined\);/);
  assert.match(flow, /onNoteChange=\{setOffsiteReason\}/);
  assert.match(flow, /disabled=\{\(!info\.optional && !reason\.trim\(\)\) \|\| pending\}/);
  assert.match(card, /id="wfh-note"/);
  assert.match(card, /wfhNote=\{/);
});

const report = read("src/features/report/service.ts");
check("report shows the out-note and keys the quick filter", () => {
  assert.match(report, /clockOutNote: true/);
  assert.match(report, /attendanceNoteText\(r\.note, r\.clockOutNote, " \/ "\)/);
  assert.match(report, /outsideOutKey: r\.clockOutNote \? "1" : ""/);
});

console.log(`\n${n} checks passed`);
