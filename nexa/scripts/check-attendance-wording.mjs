// Wording on the attendance screens must say what the code does (found in the mobile manual review, 5 Dec 2026):
// the history list loads up to 200 records with no date filter, so no heading may promise "30 วันล่าสุด"; and the
// map step of the phone clock-in is shared by clock-in and clock-out, so its button must follow the mode.
// Run: node scripts/check-attendance-wording.mjs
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

check("attendance history headings do not promise a 30 day window", () => {
  for (const p of ["src/app/(app)/attendance/page.tsx", "src/components/mobile/mobile-attendance-view.tsx"]) {
    assert.ok(!/ประวัติการลงเวลา \(30 วันล่าสุด\)/.test(read(p)), `${p} still says 30 วันล่าสุด over a list that loads 200 records`);
  }
});

check("the phone map step button follows clock-in or clock-out", () => {
  const src = read("src/components/mobile/mobile-checkin-flow.tsx");
  assert.ok(/ถ่ายรูปลงเวลาออกงาน/.test(src), "the clock-out wording is missing from the map step button");
  assert.ok(!/<\/>?\s*ถ่ายรูปลงเวลาเข้างาน\n/.test(src), "the map step button is a fixed clock-in label again");
});

check("every status badge on a calendar day has an entry in the legend", () => {
  const src = read("src/features/calendar/calendar-view.tsx");
  const badges = [...src.slice(src.indexOf("MY_STATUS_BADGE"), src.indexOf("MY_STATUS_LEGEND")).matchAll(/^\s{2}([A-Z]+): \{ label/gm)].map((m) => m[1]);
  const legend = src.slice(src.indexOf("MY_STATUS_LEGEND"), src.indexOf("MY_STATUS_LEGEND") + 700);
  for (const b of badges) assert.ok(legend.includes(`status: "${b}"`), `the "${b}" badge has no legend entry, so people cannot tell what its mark means`);
});

console.log(`\n${n} checks passed`);
