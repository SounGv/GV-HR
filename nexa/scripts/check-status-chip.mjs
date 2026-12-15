// Status is never colour alone: the shared StatusChip draws an icon for every tone (the old version drew a bare dot).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const src = readFileSync(new URL("../src/components/shared/status-chip.tsx", import.meta.url), "utf8");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log("ok  " + name);
};

check("every tone has an icon", () => {
  const tones = [...src.matchAll(/^\s+(success|warning|danger|info|primary|neutral): "border-/gm)].map((m) => m[1]);
  assert.equal(tones.length, 6);
  const iconBlock = src.slice(src.indexOf("TONE_ICON"));
  for (const t of tones) assert.match(iconBlock, new RegExp(`\\b${t}: [A-Z]\\w+,`), `${t} has no icon`);
});
check("the icon is drawn, hidden from screen readers, and the dot is gone", () => {
  assert.match(src, /<Icon className="size-3\.5 shrink-0" aria-hidden="true" \/>/);
  assert.doesNotMatch(src, /rounded-full bg-current/);
});

check("no module draws its own dot chip (use StatusChip)", () => {
  const found = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx$/.test(e.name) && /size-1\.5 rounded-full bg-current/.test(readFileSync(p, "utf8"))) found.push(p);
    }
  };
  walk(fileURLToPath(new URL("../src/", import.meta.url)));
  assert.deepEqual(found, [], "hand-made dot chips: " + found.join(", "));
});

console.log(`\n${n} checks passed`);
