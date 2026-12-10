// Checks the short commands of the quick actions and how an answer is written out.
// Run: node --experimental-strip-types scripts/check-ai-quick.mjs
import assert from "node:assert/strict";
import { LOCAL_SOURCE_LINE, QUICK_ACTIONS, QUICK_MAX_ROWS, parseQuickCommand, quickToMarkdown, rowsNote } from "../src/features/ai/quick-actions.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("each button's own words are understood when typed", () => {
  for (const a of QUICK_ACTIONS) {
    if (a.needs === "name") continue;
    assert.equal(parseQuickCommand(a.label)?.action, a.id, a.label);
  }
});
check("leave quota takes the name after it, with or without 'ของ'", () => {
  assert.deepEqual(parseQuickCommand("โควตาวันลาของ สมชาย ใจดี"), { action: "leave_quota", name: "สมชาย ใจดี" });
  assert.deepEqual(parseQuickCommand("โควตา 1023"), { action: "leave_quota", name: "1023" });
  assert.deepEqual(parseQuickCommand("วันลาคงเหลือ  สมหญิง"), { action: "leave_quota", name: "สมหญิง" });
  assert.deepEqual(parseQuickCommand("โควตาวันลา"), { action: "leave_quota" }, "no name yet, the screen asks for one");
  assert.deepEqual(parseQuickCommand("วันลาคงเหลือของ สมชาย ใจดี"), { action: "leave_quota", name: "สมชาย ใจดี" }, "the button's own prefix");
  assert.deepEqual(parseQuickCommand("ดูวันลาคงเหลือของ สมชาย"), { action: "leave_quota", name: "สมชาย" });
  assert.deepEqual(parseQuickCommand("สิทธิ์ลาของ 1023"), { action: "leave_quota", name: "1023" });
  assert.deepEqual(parseQuickCommand("เช็คโควตา สมชาย"), { action: "leave_quota", name: "สมชาย" }, "old words still work");
  assert.deepEqual(parseQuickCommand("ดูโควตา"), { action: "leave_quota" });
});
check("each name button's prefix plus a name is understood", () => {
  for (const a of QUICK_ACTIONS) {
    if (a.needs !== "name") continue;
    assert.deepEqual(parseQuickCommand(`${a.prefix}สมชาย`), { action: a.id, name: "สมชาย" }, a.prefix);
  }
  assert.deepEqual(parseQuickCommand("ลงเวลาเข้า-ออกของ สมชาย"), { action: "scan_month", name: "สมชาย" });
});
check("scan report takes the name after it, and asks for one when there is none", () => {
  assert.deepEqual(parseQuickCommand("สแกนเข้าออกของ สมชาย ใจดี"), { action: "scan_month", name: "สมชาย ใจดี" });
  assert.deepEqual(parseQuickCommand("ดูสแกนเข้า-ออก 1023"), { action: "scan_month", name: "1023" });
  assert.deepEqual(parseQuickCommand("สแกนเข้า-ออกเดือนนี้ของ สมหญิง"), { action: "scan_month", name: "สมหญิง" });
  assert.deepEqual(parseQuickCommand("ดึงรายงานสแกนเข้าออก ของพนักงานรายวันของเดือนนี้ให้หน่อย"), { action: "scan_daily" }, "staff paid by the day get their own answer");
});
check("an exact date range typed in Thai years is read, with or without the staff-by-the-day words", () => {
  // The sentence typed on 27 Nov 2026 that the backup AI answered with "ไม่เห็นข้อมูลในระบบ".
  assert.deepEqual(parseQuickCommand("ดึง เวลาเข้าออกงาน พนักงานรายวัน วันที่ 1/11/ 2569 -27/11/2569"), { action: "scan_daily", from: "2026-11-01", to: "2026-11-27" });
  assert.deepEqual(parseQuickCommand("เวลาเข้าออกงาน 1-27/11/2569"), { action: "scan_month", from: "2026-11-01", to: "2026-11-27" });
  assert.deepEqual(parseQuickCommand("สแกนเข้าออกของ สมชาย 1/11/2569 ถึง 27/11/2569"), { action: "scan_month", name: "สมชาย", from: "2026-11-01", to: "2026-11-27" });
  assert.deepEqual(parseQuickCommand("เวลาเข้าออกงาน พนักงานรายวัน 1/11/2026 - 27/11/2026"), { action: "scan_daily", from: "2026-11-01", to: "2026-11-27" });
});
check("a range with a day that does not exist, or that runs backwards, is ignored", () => {
  assert.equal(parseQuickCommand("เวลาเข้าออกงาน พนักงานรายวัน 31/2/2569 - 5/3/2569")?.action, "scan_month", "not a real day: no range, the leftover words are searched as a name and found nobody");
  assert.deepEqual(parseQuickCommand("เวลาเข้าออกงาน พนักงานรายวัน 27/11/2569 - 1/11/2569")?.from, undefined, "backwards range is ignored");
});
check("scan report also understands the month and the wording that failed on 26 Nov", () => {
  assert.deepEqual(parseQuickCommand("ดึงรายงาน พนักงานสแกนเข้าออกงาน รายวันของเดือน11 ให้หน่อย"), { action: "scan_month", month: 11 });
  assert.deepEqual(parseQuickCommand("สแกนเข้าออกของ สมชาย เดือน 10"), { action: "scan_month", name: "สมชาย", month: 10 });
  assert.deepEqual(parseQuickCommand("ขอสแกนเข้า-ออกเดือนพฤศจิกายน"), { action: "scan_month", month: 11 });
});
check("announcement and notification open their forms", () => {
  assert.equal(parseQuickCommand("ส่งประกาศ")?.action, "announce");
  assert.equal(parseQuickCommand("ประกาศ หยุดวันที่ 5")?.action, "announce");
  assert.equal(parseQuickCommand("ส่งแจ้งเตือน")?.action, "notify");
  assert.equal(parseQuickCommand("ส่งแจ้งเตือนทุกคน")?.action, "notify");
});
check("common ways of asking map to the same action", () => {
  assert.equal(parseQuickCommand("วันนี้ใครมาสายบ้าง")?.action, "late_today");
  assert.equal(parseQuickCommand("วันนี้มาสายกี่คน")?.action, "late_today", "typed count phrasing from the backup-mode screenshot");
  assert.equal(parseQuickCommand("ใครขาดงานวันนี้")?.action, "absent_today");
  assert.equal(parseQuickCommand("มีคำขอรออนุมัติไหม")?.action, "pending_approvals");
  assert.equal(parseQuickCommand("ดูตารางกะ")?.action, "shifts_week");
  assert.equal(parseQuickCommand("รอบประเมินถึงไหนแล้ว")?.action, "eval_progress");
  assert.equal(parseQuickCommand("มีพนักงานทั้งหมดกี่คน แยกตามแผนก")?.action, "headcount", "the question that failed in backup mode");
  assert.equal(parseQuickCommand("จำนวนพนักงานแยกแผนก")?.action, "headcount");
});
check("typed text after the word is kept as the title of the form", () => {
  assert.deepEqual(parseQuickCommand("ประกาศ หยุดวันที่ 5 ธ.ค."), { action: "announce", title: "หยุดวันที่ 5 ธ.ค." });
  assert.deepEqual(parseQuickCommand("ส่งแจ้งเตือน ปิดระบบคืนนี้"), { action: "notify", title: "ปิดระบบคืนนี้" });
  assert.deepEqual(parseQuickCommand("ส่งประกาศ"), { action: "announce" });
});
check("a sentence that only contains a keyword is not a command", () => {
  for (const t of ["ใบลาของสมชายที่รออนุมัติ", "ใครไม่เคยมาสาย", "ประกาศนียบัตรของสมชาย", "ตารางกะของแผนกขาย", "ใครขาดงานบ่อยสุดเดือนนี้", "สรุปผลประเมินของสมหญิง"]) {
    assert.equal(parseQuickCommand(t), null, t);
  }
});
check("anything not understood returns null, never a guess", () => {
  for (const t of ["", "   ", "สวัสดี", "สรุป OT เดือนนี้ พร้อมค่าใช้จ่าย", "ปีนี้ใครลาเยอะสุดในแผนกคลัง 5 อันดับ", "ก".repeat(200)]) {
    assert.equal(parseQuickCommand(t), null, t.slice(0, 20));
  }
});
check("an answer is Markdown with the table and always the local-source line", () => {
  const md = quickToMarkdown({ text: "มาสาย 2 คน", table: { head: ["ชื่อ", "สาย (นาที)"], rows: [["สมชาย", "12"], ["สม|หญิง", "5"]] }, note: "แสดง 2 จาก 9 คน" });
  const lines = md.split("\n").filter(Boolean);
  assert.equal(lines[0], "มาสาย 2 คน");
  assert.equal(lines[1], "| ชื่อ | สาย (นาที) |");
  assert.equal(lines[2], "| --- | --- |");
  assert.equal(lines[4], "| สม/หญิง | 5 |", "a pipe inside a cell cannot break the table");
  assert.equal(lines[5], "แสดง 2 จาก 9 คน");
  assert.equal(lines.at(-1), `*${LOCAL_SOURCE_LINE}*`);
  assert.match(LOCAL_SOURCE_LINE, /ไม่ใช้ AI/);
});
check("no rows means no table, only the text and the source line", () => {
  const md = quickToMarkdown({ text: "ไม่มี", table: { head: ["ชื่อ"], rows: [] } });
  assert.doesNotMatch(md, /\|/);
  assert.match(md, /ไม่ใช้ AI/);
});
check("the note appears only when rows were cut", () => {
  assert.equal(rowsNote(20, 20, "คน"), undefined);
  assert.equal(rowsNote(QUICK_MAX_ROWS, 34, "คน"), "แสดง 20 จาก 34 คน");
});

console.log(`\n${n} checks passed`);
