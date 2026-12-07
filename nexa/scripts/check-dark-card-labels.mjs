// Two screen rules that only a look at the page used to catch:
//  1. the dark blue clock card must not use status-coloured text (green, red, info blue) that sinks into the blue;
//  2. recognition labels shown to staff must be Thai, not English words.
// Run: node --experimental-strip-types scripts/check-dark-card-labels.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// Solid fills (bg-success with its -foreground text) stay readable; coloured text and see-through tints do not.
const SINKS = /\btext-(?:success|destructive|info)(?![-\w])|\bbg-(?:success|destructive|info)\/\d+/g;
const card = read("src/features/attendance/clock-card.tsx").split("\n");
card.forEach((line, i) => {
  const hit = line.match(SINKS);
  assert.equal(hit, null, `clock-card.tsx:${i + 1} uses ${hit?.[0]} on the dark blue card; use white or the on-dark badge style`);
});

for (const file of ["src/features/recognition/recognition-tiles.tsx", "src/features/recognition/recognition-form-page.tsx"]) {
  read(file).split("\n").forEach((line, i) => {
    const m = line.match(/label:\s*"([^"]*)"/);
    if (m) assert.ok(/[\u0E00-\u0E7F]/.test(m[1]), `${file}:${i + 1} label "${m[1]}" is not Thai`);
  });
}
console.log("dark card and labels ok");
