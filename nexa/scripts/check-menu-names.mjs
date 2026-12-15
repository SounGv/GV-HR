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
check("one evaluation report per person: HR gets รายงานประเมิน, other report readers keep สรุปผลประเมิน", () => {
  assert.equal(labelOf(nav, "/reports?view=performance"), "สรุปผลประเมิน");
  assert.equal(labelOf(nav, "/appraisal/report"), "รายงานประเมิน");
  assert.match(nav, /href: "\/reports\?view=performance", icon: BarChart3, permission: "report:read&!campaign:update"/);
  assert.match(nav, /href: "\/appraisal\/report", icon: BarChart3, permission: "campaign:update"/);
});
check("the phone menu has no group names that were mistaken for each other", () => {
  const titles = [...mobile.matchAll(/title: "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(titles).size, titles.length, "group names must be unique");
  for (const old of ["ข้อมูลระบบ", "ระบบ", "รายงานและสื่อสาร"]) assert.ok(!titles.includes(old), `${old} should be gone`);
  assert.ok(titles.includes("ตั้งค่าระบบ"));
});
check("the home quick menu uses the phone menu's names for the same pages", () => {
  const home = read("components/mobile/mobile-dashboard-view.tsx");
  const quick = [...home.matchAll(/href: "([^"]+)", label: "([^"]+)", permission/g)].map((m) => ({ href: m[1], label: m[2] }));
  assert.ok(quick.length >= 7);
  let compared = 0;
  for (const q of quick) {
    const same = labelOf(mobile, q.href);
    if (!same) continue; // the medical-claim form has no tile of its own in the phone menu
    assert.equal(q.label, same, `${q.href}: home says ${q.label}, the phone menu says ${same}`);
    compared++;
  }
  assert.ok(compared >= 5, "at least five pages are compared");
});
check("retired names are gone from the menus", () => {
  for (const old of ["ตารางกะ", "ตั้งค่าองค์กร", "สิทธิ์การเข้าถึง"]) assert.ok(!mobile.includes(`label: "${old}"`), `${old} in mobile-menu`);
});
check("น้องวีบอท is reachable from the phone menu under the same name as the side menu", () => {
  assert.equal(labelOf(nav, "/ai"), "น้องวีบอท");
  assert.equal(labelOf(mobile, "/ai"), "น้องวีบอท");
  assert.match(routes, /"\/ai": \{ title: "น้องวีบอท"/);
});

check("15 Dec 2026: pages named in the audit keep one name across the side menu, the phone menu and the phone header", () => {
  assert.equal(labelOf(nav, "/attendance"), "ลงเวลาทำงาน");
  assert.equal(labelOf(mobile, "/attendance"), "ลงเวลาทำงาน");
  assert.equal(labelOf(nav, "/expenses"), "เบิกค่าใช้จ่าย");
  assert.match(routes, /"\/expenses": \{ title: "เบิกค่าใช้จ่าย"/);
  assert.equal(labelOf(mobile, "/expenses/new"), "เบิกค่าใช้จ่าย");
  assert.match(nav, /label: "ต้องตามวันนี้",\s*href: "\/dashboard\/follow-up"/, "the board is named after its own page title, not รวมรออนุมัติ");
  assert.match(routes, /"\/dashboard\/follow-up": \{ title: "ต้องตามวันนี้"/);
  const monthly = labelOf(nav, "/reports?view=attendance");
  assert.equal(monthly, "สรุปการลงเวลารายเดือน");
  assert.equal(labelOf(mobile, "/reports?view=attendance"), monthly);
  assert.match(routes, new RegExp(`return \\{ title: "${monthly}", backHref: "/services" \\}`));
  assert.equal(labelOf(mobile, "/reports"), labelOf(nav, "/reports"));
});
check("retired names stay out of the menus (เข้างาน / ออกงาน as a page name, รวมรออนุมัติ, ส่งออกรายงาน, เข้างานทั้งบริษัท)", () => {
  for (const old of ["เข้างาน / ออกงาน", "รวมรออนุมัติ", "เบิกจ่ายทั่วไป", "ส่งออกรายงาน", "เข้างานทั้งบริษัท"]) {
    assert.ok(!nav.includes(`label: "${old}"`) && !mobile.includes(`label: "${old}"`), `${old} is back in a menu`);
  }
});

console.log(`\n${n} checks passed`);
