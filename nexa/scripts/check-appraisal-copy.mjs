// Appraisal report / settings copy that confused HR on the live preview (8 Dec 2026).
// Run: node scripts/check-appraisal-copy.mjs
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

check("screen bands say ควรดู; LINE export pictures keep ช่วยพัฒนา", () => {
  const exec = read("src/features/appraisal-round/detail-report-exec.tsx");
  const overview = read("src/features/appraisal-round/detail-report-overview.tsx");
  const image = read("src/features/appraisal-round/detail-report-export-image.ts");
  assert.match(exec, /watch:\s*"ควรดู"/);
  assert.match(overview, /watch:\s*"! ควรดู"/);
  assert.match(image, /watch:\s*"! ช่วยพัฒนา"/);
  assert.doesNotMatch(exec, /ช่วยพัฒนา/);
  assert.doesNotMatch(overview, /ช่วยพัฒนา/);
});

check("download buttons say ส่งออก, not Export", () => {
  for (const p of [
    "src/features/appraisal-round/round-list-view.tsx",
    "src/features/appraisal-round/detail-report-tables.tsx",
    "src/features/appraisal-round/detail-report-filters.tsx",
  ]) {
    const src = read(p);
    assert.match(src, /ส่งออก/);
    assert.doesNotMatch(src, />\s*Export\b|Export\s*</);
  }
});

check("my-results and settings call the band เกรด", () => {
  assert.match(read("src/features/appraisal-round/my-results-view.tsx"), />เกรด</);
  assert.doesNotMatch(read("src/features/appraisal-round/my-results-view.tsx"), />ระดับ</);
  const settings = read("src/features/appraisal-round/settings-view.tsx");
  assert.match(settings, /ชื่อเกรด เช่น/);
  assert.match(settings, /เพิ่มเกรด/);
});

check("setup step counts name what they count", () => {
  assert.match(read("src/features/appraisal-round/overview-view.tsx"), /เตรียมแบบประเมินใน 3 ขั้น/);
  assert.match(read("src/features/appraisal-round/round-list-view.tsx"), /สร้างรอบใน 4 ขั้น/);
});

check("team/overview chips both use ! for ควรดู", () => {
  const exec = read("src/features/appraisal-round/detail-report-exec.tsx");
  assert.match(exec, /tone === "watch" \|\| drop \? "!"/);
  assert.doesNotMatch(exec, /\? "✗"/);
});

check("person sheet explains unweighted leaf % vs total", () => {
  assert.match(
    read("src/features/appraisal-round/detail-report-view.tsx"),
    /ยังไม่ถ่วงน้ำหนัก/,
  );
});

check("report page crumbs stop at the group (no duplicate title)", () => {
  const page = read("src/app/(app)/appraisal/report/page.tsx");
  assert.match(page, /PageHeaderBar/);
  assert.match(page, /breadcrumbs=\{\[\{ label: "ประเมินและพัฒนา"/);
});

check("9-box link is Thai", () => {
  assert.match(read("src/features/appraisal-round/detail-report-view.tsx"), /ตาราง 9 ช่อง/);
  assert.doesNotMatch(read("src/features/appraisal-round/detail-report-view.tsx"), /9 Box Grid/);
});

check("delta copy uses จุด (percentage points)", () => {
  assert.match(read("src/features/appraisal-round/detail-report-format.tsx"), /\{fmt\(Math\.abs\(value\)\)\} จุด/);
  assert.match(read("src/features/appraisal-round/detail-report-export-image.ts"), /showNum\(Math\.abs\(d\)\)\} จุด/);
  assert.match(read("src/features/appraisal-round/detail-report-svg.tsx"), /\{num\(Math\.abs\(d\)\)\} จุด/);
});

check("rater sheet shows the scale labels but not the report bands (Favpo keeps grades out of the rater's view)", () => {
  const form = read("src/features/appraisal-round/task-form.tsx");
  assert.match(form, /คะแนนในใบ \(สเกล 1–\{task\.ratingMax\}\) หมายถึง/);
  assert.doesNotMatch(form, /ดี\/ปกติ\/ควรดู/);
  assert.doesNotMatch(form, /≥ ?90/);
  assert.doesNotMatch(form, /text-\[13px\]/);
});

check("score choices are one colour whatever the score (no red for 1, no blue for the top score)", () => {
  const form = read("src/features/appraisal-round/task-form.tsx");
  assert.match(form, /export const SCORE_CHIP = /);
  assert.doesNotMatch(form, /scoreTone|tone: low|\bscore === 1\b|\blow\b\s*\?/);
});

check("report legends say แถบคะแนนรวม for ดี/ปกติ/ควรดู", () => {
  assert.match(read("src/features/appraisal-round/detail-report-exec.tsx"), /แถบคะแนนรวม:/);
  assert.match(read("src/features/appraisal-round/detail-report-overview.tsx"), /คนละอย่างกับชื่อระดับในใบให้คะแนน/);
});

console.log(`\n${n} checks passed`);
