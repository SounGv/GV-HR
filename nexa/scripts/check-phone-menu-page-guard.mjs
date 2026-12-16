// A phone-menu item must use the same permission as the page it opens checks (requirePagePermission), so the menu shows an item
// exactly to the people the page lets in: no tile that bounces back to the home page, and no page reachable by a tile it should not have.
// Covers the phone menu (config/mobile-menu.ts, config/mobile-menu-more.ts) and the home quick menu (mobile-dashboard-view.tsx).
// Links with a query (?view=, ?tab=) open a view inside a page whose own tabs check more, and pages with their own guard are listed below.
// Text based, no build needed. Run: node scripts/check-phone-menu-page-guard.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const NL = String.fromCharCode(10);
const noComments = (s) => s.split(NL).filter((l) => !l.trim().startsWith("//")).join(NL);

// Pages that do not use requirePagePermission, with the reason.
const OWN_GUARD = {
  "/ai": "requireAiPageAccess: ai:read or a per-person AI grant, the same rule as the menu's canMenu",
};

const sources = ["src/config/mobile-menu.ts", "src/config/mobile-menu-more.ts", "src/components/mobile/mobile-dashboard-view.tsx"];
const items = sources.flatMap((file) =>
  [...noComments(read(file)).matchAll(/id: "([^"]+)",[^}]*?href: "([^"]+)",[^}]*?permission: "([^"]+)"/g)].map(([, id, href, permission]) => ({ file, id, href, permission })),
);

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("the phone menu and the home quick menu were read", () => {
  assert.ok(items.length >= 40, `expected at least 40 items, found ${items.length}`);
});

check("every phone-menu item with a plain link uses the permission its page checks", () => {
  const bad = [];
  for (const it of items) {
    if (it.href.includes("?") || OWN_GUARD[it.href]) continue;
    const page = `src/app/(app)${it.href}/page.tsx`;
    assert.ok(existsSync(new URL(`../${page}`, import.meta.url)), `${it.id}: no page at ${page}`);
    const guard = read(page).match(/requirePagePermission\(\s*"([a-z]+:[a-z]+)"\s*\)/)?.[1];
    if (!guard) bad.push(`${it.id} (${it.href}): the page has no requirePagePermission; add it or list the page in OWN_GUARD`);
    else if (guard !== it.permission) bad.push(`${it.id} (${it.href}) in ${it.file}: menu ${it.permission}, page ${guard}`);
  }
  assert.deepEqual(bad, [], `menu and page permissions differ:${NL}${bad.join(NL)}`);
});

console.log(`${n} checks passed`);
