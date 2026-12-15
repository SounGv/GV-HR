// Type scale of GV One (owner rules): 12 meta, 14 body, 16 phone body and titles, 20 section, 28 page.
// Run: node scripts/check-type-scale.mjs
// 1) No off-scale pixel font sizes such as text-[13px], text-[13.5px], text-[15px], text-[17px], text-[18px].
// 2) Readable text on phones is never 12px: in components/mobile, text-xs is only for small count badges and 18px icon circles.
// 3) A field (input, select, textarea) does not shrink itself below 16px with a bare text-sm or text-xs.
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

// 3) A field takes its size from the shared Input, Textarea or SelectTrigger (16px, so iOS does not zoom on focus). A bare text-sm or
//    text-xs on the field brings the zoom back. A prefixed one (md:text-sm) only applies on a computer and is fine.
const FIELD_TAG = /<(Input|Textarea|input|select|textarea|SelectTrigger|InputGroupInput|InputGroupTextarea)\b/g;
const BARE_SMALL = /(?<![:\w-])text-(?:sm|xs)(?![\w-])/;
for (const file of files.filter((f) => f.endsWith(".tsx"))) {
  const rel = file.slice(root.length).replace(/\\/g, "/");
  const src = readFileSync(file, "utf8");
  let m;
  while ((m = FIELD_TAG.exec(src))) {
    let i = m.index + m[0].length;
    let depth = 0;
    let quote = null;
    for (; i < src.length; i++) {
      const c = src[i];
      if (quote) {
        if (c === quote && src[i - 1] !== "\\") quote = null;
      } else if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    const tag = src.slice(m.index, i + 1);
    if (/type=["'](?:checkbox|radio|hidden)/.test(tag)) continue;
    const cls = tag.match(/className="([^"]*)"/);
    if (cls && BARE_SMALL.test(cls[1])) {
      const line = src.slice(0, m.index).split("\n").length;
      problems.push(`${rel}:${line} <${m[1]}> sets text-sm or text-xs (a field is 16px, or iOS zooms on focus)`);
    }
  }
}

// 4) Thai needs room: every Tailwind text step has a line height in globals.css, body steps at least 1.6 and headings at least 1.35.
{
  const css = readFileSync(join(root, "app/globals.css"), "utf8");
  const MIN = { xs: 1.5, sm: 1.6, base: 1.6, lg: 1.5, xl: 1.45, "2xl": 1.4, "3xl": 1.35, "4xl": 1.35, "5xl": 1.3 };
  for (const [step, min] of Object.entries(MIN)) {
    const hit = css.match(new RegExp(`--text-${step}--line-height:\\s*([0-9.]+)`));
    if (!hit) problems.push(`app/globals.css: --text-${step}--line-height is not set (Tailwind's default clips Thai tone marks)`);
    else if (Number(hit[1]) < min) problems.push(`app/globals.css: --text-${step}--line-height ${hit[1]} is under ${min}`);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`ok  type scale (${files.length} files)`);
