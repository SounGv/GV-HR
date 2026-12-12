// Type scale of GV One (owner rules): 12 meta, 14 body, 16 phone body and titles, 20 section, 28 page.
// Run: node scripts/check-type-scale.mjs
// 1) No off-scale pixel font sizes such as text-[13px], text-[13.5px], text-[15px], text-[17px], text-[18px].
// 2) Readable text on phones is never 12px: in components/mobile, text-xs is only for small count badges and 18px icon circles.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx|ts|css)$/.test(name)) files.push(p);
  }
})(root);

const problems = [];
const OFF_SCALE = /text-\[(?:9|10|11|13|13\.5|15|17|18|19)px\]/;
// Lines in components/mobile that may keep text-xs: counters in a badge and the 18px calendar icon circles.
const MOBILE_XS_OK = /rounded-full/;

for (const file of files) {
  const rel = file.slice(root.length).replace(/\\/g, "/");
  readFileSync(file, "utf8")
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (OFF_SCALE.test(line)) problems.push(`${rel}:${i + 1} off-scale font size (use text-sm, text-base or text-xl)`);
      if (rel.startsWith("components/mobile/") && /\btext-xs\b/.test(line) && !MOBILE_XS_OK.test(line)) {
        problems.push(`${rel}:${i + 1} text-xs on a phone screen (readable text is at least 14px)`);
      }
    });
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`ok  type scale (${files.length} files)`);
