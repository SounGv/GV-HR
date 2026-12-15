// Status is never colour alone: the shared StatusChip draws an icon for every tone (the old version drew a bare dot).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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

console.log(`\n${n} checks passed`);
