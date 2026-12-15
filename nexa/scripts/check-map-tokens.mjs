// The map and the phone check-in screens used to carry their own greens, mints and ambers (the retired look). They take their
// colours from tokens in globals.css now. A raw hex in these files drifts away from dark mode and from the next colour change.
// The camera screen sits on a black picture, so it keeps a few light colours that tokens cannot give (listed per file below).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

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

const bad = [];
for (const rel of SCOPE) {
  const keep = KEEP[rel];
  readFileSync(join(ROOT, rel), "utf8")
    .split("\n")
    .forEach((line, i) => {
      const hits = line.match(HEX) ?? [];
      if (hits.some((h) => !keep?.test(h))) bad.push(`${rel}:${i + 1}`);
    });
}

if (bad.length) {
  console.error("Use a colour token (bg-primary, bg-destructive, text-success, hover:bg-primary-hover ...) instead of a raw hex:\n  " + bad.join("\n  "));
  process.exit(1);
}
console.log(`ok  no raw hex in ${SCOPE.length} map and check-in files`);
