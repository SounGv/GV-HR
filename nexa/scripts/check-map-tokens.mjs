// The map and the phone check-in screens used to carry their own greens, mints and ambers (the retired look). They take their
// colours from tokens in globals.css now. A raw hex in these files drifts away from dark mode and from the next colour change.
// The camera screen sits on a black picture, so it keeps a few light colours that tokens cannot give (listed per file below).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../src/", import.meta.url));

const SCOPE = [
  "components/shared/tile-map.tsx",
  "features/attendance/clock-card.tsx",
  ...readdirSync(join(ROOT, "components/mobile"))
    .filter((n) => /^mobile-checkin.*\.tsx$/.test(n))
    .map((n) => `components/mobile/${n}`),
];
const KEEP = {
  // light blue marks readable on the camera picture, and the dark-mode button of the check-in wizard
  "components/mobile/mobile-checkin-flow.tsx": /#90caf9|#42a5f5|#06182c|#64b5f6/i,
};
const HEX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g;

// Two more things that slipped through here: a field with its outline switched off (only a border colour told keyboard users where
// they were) and round icon buttons 28px wide laid over the camera picture (too small to hit).
const hexBad = [];
const otherBad = [];
for (const rel of SCOPE) {
  const keep = KEEP[rel];
  readFileSync(join(ROOT, rel), "utf8")
    .split("\n")
    .forEach((line, i) => {
      const hits = line.match(HEX) ?? [];
      if (hits.some((h) => !keep?.test(h))) hexBad.push(`${rel}:${i + 1}`);
      if (/focus:outline-none|\bsize-[5-9] items-center justify-center rounded-full\b/.test(line)) otherBad.push(`${rel}:${i + 1}`);
    });
}

if (hexBad.length) {
  console.error("Use a colour token (bg-primary, bg-destructive, text-success, hover:bg-primary-hover ...) instead of a raw hex:\n  " + hexBad.join("\n  "));
}
if (otherBad.length) {
  console.error("Keep the focus outline (use focusOutline from components/ui/selectable-card) and make icon buttons at least size-10:\n  " + otherBad.join("\n  "));
}
if (hexBad.length || otherBad.length) process.exit(1);
console.log(`ok  no raw hex, no removed focus outline, no tiny icon buttons in ${SCOPE.length} map and check-in files`);
