// Checks the text builders of the "send the summary" panel and the "prepare the talk" note of the detailed evaluation report.
// Run: node --experimental-strip-types scripts/check-detail-report-share.mjs
import assert from "node:assert/strict";
import { changeWords, lineShareUrl, LINE_TEXT_LIMIT, summaryText, talkText } from "../src/features/appraisal-round/detail-report-share-rules.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("a change is a symbol and words: up, down, unchanged, and nothing when there is no figure", () => {
  assert.equal(changeWords(3), "▲ 3 จุด");
  assert.equal(changeWords(-5.25), "▼ 5.3 จุด");
  assert.equal(changeWords(0), "● เท่าเดิม");
  assert.equal(changeWords(0.04), "● เท่าเดิม");
  assert.equal(changeWords(null), "");
});
const base = { title: "สรุปประเมิน ธ.ค. 69 · ทั้งบริษัท", avg: 78, avgDelta: -3, progress: { submitted: 74, total: 78 }, rows: [{ label: "คลัง", value: 81, delta: 1 }, { label: "ขาย", value: 74.5, delta: null }], showPercent: true, showDelta: true };
check("the summary carries the percent sign and the change when asked", () => {
  assert.equal(summaryText(base), "สรุปประเมิน ธ.ค. 69 · ทั้งบริษัท\nเฉลี่ย 78% (▼ 3 จุด) · ส่งแล้ว 74/78\n• คลัง 81% (▲ 1 จุด)\n• ขาย 74.5%");
});
check("without percent or change, only the figures remain", () => {
  assert.equal(summaryText({ ...base, showPercent: false, showDelta: false }), "สรุปประเมิน ธ.ค. 69 · ทั้งบริษัท\nเฉลี่ย 78 · ส่งแล้ว 74/78\n• คลัง 81\n• ขาย 74.5");
});
check("no average and no sheets asked leave the heading line out", () => {
  assert.equal(summaryText({ ...base, avg: null, progress: { submitted: 0, total: 0 }, rows: [] }), "สรุปประเมิน ธ.ค. 69 · ทั้งบริษัท");
});
check("the LINE link encodes the text and cuts a very long one", () => {
  assert.ok(lineShareUrl("a b\nc").endsWith(encodeURIComponent("a b\nc")));
  const url = lineShareUrl("ก".repeat(LINE_TEXT_LIMIT + 50));
  assert.equal(decodeURIComponent(url.split("?")[1]).length, LINE_TEXT_LIMIT);
  assert.ok(decodeURIComponent(url.split("?")[1]).endsWith("…"));
});
check("the talk note lists the facts and an open question, or says nothing is flagged", () => {
  const t = talkText({ name: "สมชาย ก.", score: 51.2, prev: 55, raters: 4, reasons: ["ตกติดต่อกัน 3 เดือน รวมลง 10 จุด"] });
  assert.ok(t.startsWith("เตรียมคุย 1:1 กับ สมชาย ก.\nคะแนน 51.2% จากผู้ประเมิน 4 คน · รอบก่อน 55%"));
  assert.ok(t.includes("• ตกติดต่อกัน 3 เดือน รวมลง 10 จุด"));
  assert.ok(t.includes("คำถามเปิด"));
  assert.ok(talkText({ name: "ก", score: 80, prev: null, raters: 3, reasons: [] }).includes("ไม่มีเรื่องที่เข้าเกณฑ์"));
});
console.log(`\n${n} checks passed`);
