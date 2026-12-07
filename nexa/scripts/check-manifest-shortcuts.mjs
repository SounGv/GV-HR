// Every app-icon shortcut in the web manifest must carry the same name as its menu item:
// node --experimental-strip-types scripts/check-manifest-shortcuts.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
const nav = readFileSync(new URL("../src/config/navigation.ts", import.meta.url), "utf8");

// "ขอลา" names the action the shortcut is for; /leave itself is the history page in the menu.
const ACTION_NAMES = new Set(["ขอลา"]);

for (const s of manifest.shortcuts) {
  if (ACTION_NAMES.has(s.name)) continue;
  const esc = s.url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = nav.match(new RegExp(`label: "([^"]+)", href: "${esc}"`));
  assert.ok(m, `shortcut ${s.url} has no menu item in navigation.ts`);
  assert.equal(s.name, m[1], `shortcut ${s.url} is named "${s.name}" but its menu item says "${m[1]}"`);
}
console.log("manifest shortcuts ok");
