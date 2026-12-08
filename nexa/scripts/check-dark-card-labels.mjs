// Two screen rules that only a look at the page used to catch:
//  1. the dark blue clock card must not use status-coloured text (green, red, info blue, amber) or dim grey text that sinks into the blue.
//     Measured on the #0d47a1 card: amber #8a6100 is 1.6:1 and text-slate-400 is 3.4:1 (small text needs 4.5:1).
//     Use a solid warning chip with its -foreground text, and text-slate-300 (5.8:1) or white;
//  2. recognition labels shown to staff must be Thai, not English words.
// Run: node --experimental-strip-types scripts/check-dark-card-labels.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// Solid fills (bg-success with its -foreground text) stay readable; coloured text, dim grey text and see-through tints do not.
const SINKS = /\btext-(?:success|destructive|info|warning)(?![-\w])|\btext-slate-(?:400|500|600)\b|\bbg-(?:success|destructive|info)\/\d+/g;
const cardLines = read("src/features/attendance/clock-card.tsx").split("\n");
// The off-site dialog (from the first <Dialog on) is a light popup, not the blue card.
const dialogAt = cardLines.findIndex((l) => /<Dialog\b/.test(l));
const card = dialogAt > 0 ? cardLines.slice(0, dialogAt) : cardLines;
card.forEach((line, i) => {
  const hit = line.match(SINKS);
  assert.equal(hit, null, `clock-card.tsx:${i + 1} uses ${hit?.[0]} on the dark blue card; use white, text-slate-300 or a solid chip`);
});

// The on-dark badge styles follow the same rule (a white chip may carry destructive text).
const badge = read("src/features/attendance/status-badge.tsx");
const start = badge.indexOf("const STYLE_ON_DARK");
assert.ok(start >= 0, "status-badge.tsx lost STYLE_ON_DARK");
badge.slice(start, badge.indexOf("};", start)).split("\n").forEach((line) => {
  assert.equal(
    /\btext-(?:success|info|warning)(?![-\w])|\bbg-(?:success|destructive|info|warning)\/\d+/.test(line),
    false,
    `status-badge.tsx on-dark style sinks into the blue card: ${line.trim()}`,
  );
  if (/\btext-destructive\b/.test(line)) assert.ok(/\bbg-white\b/.test(line), `status-badge.tsx on-dark destructive text needs a white chip: ${line.trim()}`);
});

for (const file of ["src/features/recognition/recognition-tiles.tsx", "src/features/recognition/recognition-form-page.tsx"]) {
  read(file).split("\n").forEach((line, i) => {
    const m = line.match(/label:\s*"([^"]*)"/);
    if (m) assert.ok(/[฀-๿]/.test(m[1]), `${file}:${i + 1} label "${m[1]}" is not Thai`);
  });
}
console.log("dark card and labels ok");
