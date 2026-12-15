// Icon-only buttons in the appraisal screens are 44px on phones (size-11) and smaller only from the md breakpoint up
// (size-11 md:size-9). A bare size-9 or size-10 on an icon button overrides the shared Button's phone size, so a thumb has to
// hit a 36 to 40px target. This looks at JSX (`<Button size="icon" className="...">`) and `buttonVariants({ size: "icon",
// className: "..." })`, whichever order the two are written in.
// Run: node scripts/check-icon-button-size.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../src/features/", import.meta.url));
const ICON = /size(?:=|:\s*)\s*\{?"icon"/g;
const CLASS_STRING = /className(?:=\{?|:\s*)\s*(?:cn\()?["`]([^"`]*)["`]/g;

/** The opening tag (or the buttonVariants call) around an `icon` size, up to the first closing tag. */
function around(src, at) {
  const open = Math.max(src.lastIndexOf("<", at), src.lastIndexOf("buttonVariants(", at));
  const close = src.indexOf("</", at);
  return src.slice(open, close === -1 ? at + 400 : Math.min(close, at + 600));
}

const bad = [];
for (const dir of readdirSync(ROOT).filter((d) => d.startsWith("appraisal"))) {
  for (const file of readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".tsx"))) {
    const src = readFileSync(join(ROOT, dir, file), "utf8");
    for (const m of src.matchAll(ICON)) {
      const classes = [...around(src, m.index).matchAll(CLASS_STRING)].flatMap((c) => c[1].split(/\s+/));
      const small = classes.some((c) => /^size-(5|6|7|8|9|10)$/.test(c));
      const phoneOk = classes.some((c) => /^size-(11|12)$/.test(c));
      if (small && !phoneOk) bad.push(`${dir}/${file}:${src.slice(0, m.index).split("\n").length}`);
    }
  }
}

if (bad.length) {
  console.error("Make icon buttons size-11 md:size-9 (44px on phones):\n  " + bad.join("\n  "));
  process.exit(1);
}
console.log("ok  icon buttons in the appraisal screens are 44px on phones");
