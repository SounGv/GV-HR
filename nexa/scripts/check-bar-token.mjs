// The deep blue of the top bar (#0d47a1, dark #0a2f6b) lives in globals.css as --bar, --bar-text and --primary-hover.
// A component that writes the hex itself drifts away from dark mode and from the next colour change.
// Files that cannot read CSS variables (print/export HTML, canvas images, the avatar SVG, the meta theme colour) are listed below.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const ALLOW = [
  "app/layout.tsx", // <meta name="theme-color"> takes a literal colour
  "providers/theme-color-sync.tsx", // same, switched by theme
  "features/appraisal-round/detail-report-export.tsx", // print window HTML
  "features/appraisal-round/detail-report-export-image.ts", // canvas drawing
  "components/shared/character-avatar.tsx", // SVG shirt colours
  "config/mobile-menu.ts", // tile accent
];
const HEX = /#0d47a1|#0a2f6b/i;

const files = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx|ts)$/.test(n)) files.push(p);
  }
};
walk(ROOT);

const bad = [];
for (const f of files) {
  const rel = relative(ROOT, f).split("\\").join("/");
  if (ALLOW.includes(rel) || rel.startsWith("features/organization/")) continue; // the org chart still has its own look (audit set 7)
  readFileSync(f, "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (HEX.test(line)) bad.push(`${rel}:${i + 1}`);
    });
}

if (bad.length) {
  console.error("Use bg-bar, text-bar, text-bar-text, ring-bar or hover:bg-primary-hover instead of the top-bar hex:\n  " + bad.join("\n  "));
  process.exit(1);
}
console.log(`ok  no raw top-bar blue in ${files.length} source files`);
