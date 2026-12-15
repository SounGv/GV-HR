// Checks the phone-menu items added from the computer menu (config/mobile-menu-more.ts), and two phone layouts fixed in Dec 2026.
// Run: node --experimental-strip-types scripts/check-phone-menu-more.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { navIconArt } from "../src/config/nav-icon-art.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const NL = String.fromCharCode(10);
const noComments = (s) => s.split(NL).filter((l) => !l.trim().startsWith("//")).join(NL);

const more = noComments(read("../src/config/mobile-menu-more.ts"));
const extras = [...more.matchAll(/id: "([^"]+)", label: "([^"]+)", href: "([^"]+)", icon: \w+, permission: "([^"]+)"/g)].map(([, id, label, href, permission]) => ({ id, label, href, permission }));
const base = noComments(read("../src/config/mobile-menu.ts"));
const baseItems = [...base.matchAll(/id: "([^"]+)", label: "([^"]+)", href: "([^"]+)"/g)].map(([, id, label, href]) => ({ id, label, href }));
const nav = noComments(read("../src/config/navigation.ts"));
const navEntries = [...nav.matchAll(/label: "([^"]+)",\s*href: "([^"]+)",\s*icon: \w+,\s*permission: "([^"]+)"/g)].map(([, label, href, permission]) => ({ label, href, permission }));

check("every added item is a page of the computer menu, with the same name and permission", () => {
  assert.ok(extras.length >= 16, `expected the 16 added items, found ${extras.length}`);
  for (const e of extras) {
    const d = navEntries.find((x) => x.href === e.href);
    assert.ok(d, `${e.label}: ${e.href} is not in the computer menu`);
    assert.equal(e.label, d.label, `${e.href}: the phone says "${e.label}", the computer says "${d.label}"`);
    assert.equal(e.permission, d.permission, `${e.label}: permission differs from the computer menu`);
  }
});
check("no added item repeats an id or a link of the phone menu, and none shares an icon with another phone-menu item", () => {
  const all = [...baseItems, ...extras];
  assert.equal(new Set(all.map((i) => i.id)).size, all.length, "an id appears twice");
  assert.equal(new Set(all.map((i) => i.href)).size, all.length, "a link appears twice");
  const seen = new Map();
  for (const i of all) {
    const art = navIconArt(i.href);
    if (!art) {
      // Only the older items may fall back to their own icon (the AI shortcut has its own card); an added one must have art.
      assert.ok(!extras.includes(i), `${i.label} (${i.href}) has no icon`);
      continue;
    }
    assert.ok(!seen.has(art), `${i.label} and ${seen.get(art)} share one icon`);
    seen.set(art, i.label);
  }
});
check("the phone menu is split into the five role groups, each item in exactly one, and nothing is hidden by a fixed list", () => {
  // Owner, 16 Dec 2026: "เห็นและเข้าถึงตามติ๊กสิทธิ์" and "แบ่งตามกลุ่มบทบาท". A fixed hide list would ignore what HR ticks under บทบาทและสิทธิ์.
  assert.doesNotMatch(more, /HIDDEN_IDS|isPlainEmployee|STAFF_PERMISSIONS/, "the phone menu hides items by a fixed list instead of by permission");
  const sections = [...more.matchAll(/title: "([^"]+)",\s*accent: "[^"]+",\s*ids: \[([^\]]*)\]/g)].map(([, title, ids]) => ({ title, ids: [...ids.matchAll(/"([^"]+)"/g)].map((m) => m[1]) }));
  assert.deepEqual(sections.map((s) => s.title), ["งานของฉัน", "หัวหน้าและทีม", "งานบุคคล", "การเงิน", "ตั้งค่าระบบ"], "the role groups changed");
  const placed = sections.flatMap((s) => s.ids);
  assert.equal(new Set(placed).size, placed.length, "an item is listed in two role groups");
  const known = new Set([...baseItems, ...extras].map((i) => i.id));
  // An id may be listed before its menu item lands (คลิปสอนใช้งาน is on another branch of work), so only the other direction is checked.
  for (const id of known) assert.ok(placed.includes(id), `${id} is in no role group (it would fall back to a default one)`);
  assert.equal(sections[0].ids.includes("menusettings"), true, "ตั้งค่าเมนูของฉัน belongs to งานของฉัน, not to ตั้งค่าระบบ");
  // Every phone item and every added item is gated by a permission (the filter drops an item whose permission the account lacks).
  const all = [...base.matchAll(/id: "([^"]+)",[^}]*permission: "([^"]+)"/g)].map(([, id, permission]) => ({ id, permission }));
  assert.ok(all.length >= 25, "could not read the phone menu permissions");
  for (const i of [...all, ...extras]) assert.match(i.permission, /^[a-z]+:[a-z]+$/, `${i.id}: no permission to tick`);
  // The evaluation tiles follow the ticked "รอบประเมิน" permission, not the unrelated notification one.
  for (const f of ["../src/config/mobile-menu.ts", "../src/config/navigation.ts", "../src/components/layout/mobile-bottom-nav.tsx"]) {
    assert.doesNotMatch(noComments(read(f)), /notification:read/, `${f} still gates a page by notification:read`);
  }
  for (const f of ["../src/app/(app)/appraisal/tasks/page.tsx", "../src/app/(app)/appraisal/my-results/page.tsx", "../src/app/(app)/dashboard/follow-up/page.tsx"]) {
    assert.match(read(f), /requirePagePermission\(/, `${f} opens for anyone signed in: guard it with its ticked permission`);
  }
});
check("the phone services page tells HR the five computer-only setup pages", () => {
  const view = read("../src/components/mobile/mobile-services-view.tsx");
  for (const t of ["สาขา", "ศูนย์ต้นทุน", "นำเข้าข้อมูล", "บันทึกการใช้งานและการนำเข้า", "การเชื่อมต่อระบบ"]) assert.ok(view.includes(t), `the note misses ${t}`);
});
check("the phone menu lists draw the blue line icons (the settings list too), and three icons keep their meaning", () => {
  assert.match(read("../src/components/mobile/modules/hr-modules.tsx"), /MenuItemIcon/, "the settings list draws the dark illustrated icons again");
  assert.match(read("../src/components/mobile/mobile-services-view.tsx"), /MenuItemIcon/, "the services list does not use the shared icon");
  const art = read("../src/config/nav-icon-art.ts");
  assert.doesNotMatch(art, /checkin: "[^\n]*m7\.5 12\.5 3 3 6-6/, "clock-in is a plain tick again, which reads as done");
  assert.doesNotMatch(art, /leave: "<path class=\\"mass\\" d=\\"M4 3h11l4 4v14H4z/, "ask-for-leave is a sheet with a tiny palm again, which reads as an upload");
  assert.doesNotMatch(art, /orgCalendar: "[^\n]*M4 21V7l8-4 8 4v14z/, "the organisation calendar is a building again");
  assert.match(art, /"\/ai": "ai"/, "the AI shortcut has no icon of the set");
});
check("phone calendar shows status with an icon and a word, not a colour-only badge", () => {
  const cal = read("../src/components/mobile/mobile-calendar-view.tsx");
  assert.doesNotMatch(cal, /MY_STATUS_BADGE|SOURCE_DOT|MY_STATUS_LEGEND/, "the colour-only badge came back");
  assert.match(cal, /StatusChip|MY_STATUS/, "own status is drawn without the shared chip");
});
check("org chart: the division chip row is hidden on phones (the picker sheet replaces it)", () => {
  const org = read("../src/features/organization/org-chart.tsx");
  assert.match(org, /hidden[^"]*sm:flex/, "the chip row is not phone-hidden");
  assert.match(org, /DivisionPicker/, "the phone division picker is missing");
});

console.log(`\n${n} checks passed`);
