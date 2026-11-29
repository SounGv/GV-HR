// Checks that the two menus (side menu and phone menu) call the same page by the same name, for the names decided on 29 Nov 2026.
// Run: node scripts/check-menu-names.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const nav = read("config/navigation.ts");
const mobile = read("config/mobile-menu.ts");
const routes = read("config/mobile-routes.ts");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const labelOf = (src, href) => src.match(new RegExp(`label: "([^"]+)", href: "${href.replace(/[?/]/g, "\\$&")}"`))?.[1];

check("the shift page is กะการทำงาน in the side menu, the phone menu and the phone header", () => {
  assert.equal(labelOf(nav, "/shifts"), "กะการทำงาน");
  assert.equal(labelOf(mobile, "/shifts"), "กะการทำงาน");
  assert.match(routes, /"\/shifts": \{ title: "กะการทำงาน"/);
});
check("the admin page and the company page keep one name on the phone as in the side menu", () => {
  assert.equal(labelOf(mobile, "/admin"), "ผู้ดูแลระบบ");
  assert.equal(labelOf(nav, "/admin"), "ผู้ดูแลระบบ");
  assert.match(routes, /"\/admin": \{ title: "ผู้ดูแลระบบ"/);
  assert.equal(labelOf(mobile, "/company"), "ข้อมูลบริษัท");
  assert.equal(labelOf(nav, "/company"), "ข้อมูลบริษัท");
  assert.match(routes, /"\/company": \{ title: "ข้อมูลบริษัท"/);
});
check("the evaluation summary tab is named like its page and not like the detailed report beside it", () => {
  assert.equal(labelOf(nav, "/reports?view=performance"), "สรุปผลประเมิน");
  assert.equal(labelOf(nav, "/appraisal/report"), "รายงานประเมินละเอียด");
});
check("the phone menu has no group names that were mistaken for each other", () => {
  const titles = [...mobile.matchAll(/title: "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(titles).size, titles.length, "group names must be unique");
  for (const old of ["ข้อมูลระบบ", "ระบบ", "รายงานและสื่อสาร"]) assert.ok(!titles.includes(old), `${old} should be gone`);
  assert.ok(titles.includes("ตั้งค่าระบบ"));
});
check("retired names are gone from the menus", () => {
  for (const old of ["ตารางกะ", "ตั้งค่าองค์กร", "สิทธิ์การเข้าถึง"]) assert.ok(!mobile.includes(`label: "${old}"`), `${old} in mobile-menu`);
});

console.log(`\n${n} checks passed`);
