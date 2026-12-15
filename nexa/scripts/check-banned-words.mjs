// Words the glossary retired. One word per concept (see the gv-one-design-rules glossary):
//   กรุณา (stacked politeness)  เรียบร้อย (filler: say แล้ว)  แคมเปญ (the word is รอบประเมิน)
//   ถูกดำเนินการ (passive with no actor)  ยื่น (say ขอ; ยื่นภาษี stays, it is the tax term)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const ALLOW = {
  "features/ai/backup-ai.ts": /./, // the prompt tells the backup AI not to use these words
  "features/report/report-mobile-cards.tsx": /เรียบร้อย/, // a status word it has to recognise in report data
};
const BANNED = [
  [/กรุณา/, "กรุณา"],
  [/เรียบร้อย/, "เรียบร้อย"],
  [/แคมเปญ/, "แคมเปญ"],
  [/ถูกดำเนินการ/, "ถูกดำเนินการ"],
  [/ยื่น(?!ภาษี)/, "ยื่น"],
];

const files = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(n)) files.push(p);
  }
};
walk(ROOT);

const bad = [];
for (const f of files) {
  const rel = relative(ROOT, f).split("\\").join("/");
  readFileSync(f, "utf8")
    .split("\n")
    .forEach((line, i) => {
      for (const [re, word] of BANNED) {
        if (re.test(line) && !(ALLOW[rel] && ALLOW[rel].test(line))) bad.push(`${rel}:${i + 1}  ${word}`);
      }
    });
}

if (bad.length) {
  console.error("Retired words are back (use the glossary word):\n  " + bad.join("\n  "));
  process.exit(1);
}
console.log(`ok  no retired words in ${files.length} source files`);
