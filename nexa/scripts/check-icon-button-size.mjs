// Icon-only buttons in the appraisal screens are 44px on phones and 36px from the md breakpoint up (size-11 md:size-9). A bare
// size-9 on an icon Button overrides the shared Button's 44px phone size, so a thumb has to hit a 36px target.
// Run: node scripts/check-icon-button-size.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../src/features/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const ICON_BUTTON = /size="icon"[^>]*className="([^"]*)"/g;

const bad = [];
for (const dir of readdirSync(ROOT).filter((d) => d.startsWith("appraisal"))) {
  for (const file of readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".tsx"))) {
    const src = readFileSync(join(ROOT, dir, file), "utf8");
    for (const m of src.matchAll(ICON_BUTTON)) {
      const cls = m[1].split(/\s+/);
      const small = cls.some((c) => /^size-(5|6|7|8|9)$/.test(c));
      const phoneOk = cls.some((c) => /^size-(10|11|12)$/.test(c));
      if (small && !phoneOk) bad.push(`${dir}/${file}:${src.slice(0, m.index).split("\n").length}`);
    }
  }
}

if (bad.length) {
  console.error('Make icon buttons size-11 md:size-9 (44px on phones):\n  ' + bad.join("\n  "));
  process.exit(1);
}
console.log("ok  icon buttons in the appraisal screens are 44px on phones");
