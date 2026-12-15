// Form builder copy / layout invariants from the create-form audit (9 Dec 2026).
// Run: node scripts/check-appraisal-form-copy.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("form status labels match overview wording", () => {
  const types = read("src/features/appraisal-form/types.ts");
  assert.match(types, /PUBLISHED:\s*"ใช้งานอยู่"/);
  assert.match(types, /ARCHIVED:\s*"เก็บแล้ว"/);
  assert.doesNotMatch(types, /ใช้งานแล้ว|เลิกใช้/);
});

check("creating a form asks first", () => {
  const list = read("src/features/appraisal-form/form-list-view.tsx");
  assert.match(list, /สร้างแบบประเมินฉบับร่างใหม่/);
  assert.match(list, /confirmCreate/);
  assert.match(list, />หัวข้อ</);
});

check("outline is not sticky (does not cover the scale card)", () => {
  const ed = read("src/features/appraisal-form/form-editor.tsx");
  assert.match(ed, /Not sticky: on lg the scale card sits under this column/);
  assert.doesNotMatch(ed, /aria-label="โครงแบบประเมิน"[\s\S]{0,80}lg:sticky/);
});

check("scale card keeps inputs at the shared 16px size and distinguishes report bands", () => {
  const ed = read("src/features/appraisal-form/form-editor.tsx");
  assert.match(ed, /ระดับคะแนนในใบ/);
  assert.match(ed, /คนละอย่างกับแถบรายงาน ดี\/ปกติ\/ควรดู/);
  // Inputs take their size from the shared Input (16px, so iOS does not zoom on focus). A text-sm override here brings the zoom back.
  assert.match(ed, /className="h-10"/);
  assert.doesNotMatch(ed, /<Input[^>]*className="[^"]*(?<![:\w-])text-(sm|xs)\b/);
});

check("locked forms do not claim พร้อมยืนยันใช้", () => {
  const ed = read("src/features/appraisal-form/form-editor.tsx");
  assert.match(ed, /สถานะแบบนี้/);
  assert.match(ed, /เก็บแล้ว \(\$\{flat\.length\} หัวข้อ\)/);
});

check("round list uses Thai quarter and preset labels", () => {
  assert.match(read("src/features/appraisal-round/recurrence-rules.ts"), /return `ไตรมาส \$\{/);
  const svc = read("src/features/appraisal-round/service.ts");
  assert.match(svc, /"90": "90° หัวหน้า"/);
  assert.match(svc, /"360": "360° ครบด้าน"/);
  assert.match(read("src/features/appraisal-round/form-snapshot.ts"), /ให้คะแนน 1 ถึง \$\{snap\.ratingMax\}/);
});

console.log(`\n${n} checks passed`);
