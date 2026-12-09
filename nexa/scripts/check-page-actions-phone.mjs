// Page buttons must reach a phone. Pages draw their buttons (PageActions, PageHeaderBar actions) into the top band, which is
// hidden on a phone; until 4 Dec 2026 that left สร้างรอบประเมิน, บันทึกข้อมูลบริษัท, อนุมัติ on detail pages and others
// on a computer only. These checks keep the phone route in place and stop a page from showing its buttons twice.
// Run: node scripts/check-page-actions-phone.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("page-chrome sends a page's buttons to the phone row when the band is hidden", () => {
  const src = read("src/components/layout/page-chrome.tsx");
  assert.match(src, /function useActionTarget\(/, "useActionTarget is gone");
  assert.match(src, /PageActions\(\{ children, desktopOnly/, "PageActions lost its desktopOnly option");
  assert.match(src, /const slot = useActionTarget\(false\)/, "PageChromePublisher no longer uses the phone row");
});

check("the phone screen shell draws the row for page buttons", () => {
  const src = read("src/components/mobile/mobile-content-wrapper.tsx");
  assert.match(src, /<MobilePageActions \/>/, "MobilePageActions is not rendered in the phone shell");
  assert.match(src, /useMobileSlotSetter\(\)/, "the phone row is not registered as the slot");
});

// A file that already draws a phone copy of its band buttons (a block shown only on a phone that calls the same button
// helpers) must keep the band copy computer-only, or the phone shows each button twice.
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}
check("pages with their own phone copy of the buttons mark the band copy desktopOnly", () => {
  const offenders = [];
  for (const file of walk(join(root, "src"))) {
    const src = readFileSync(file, "utf8");
    if (!/<PageActions>/.test(src)) continue;
    const phoneCopy = /className="[^"]*md:hidden[^"]*">\{(\w+)\}/.exec(src); // e.g. <div className="… md:hidden">{reportButtons}</div>
    const helperCalls = /\{isMobile && \([\s\S]*?\b(exportButton|addButton)\(/.test(src);
    if (phoneCopy && new RegExp(`<PageActions>\\{${phoneCopy[1]}\\}`).test(src)) offenders.push(relative(root, file));
    if (helperCalls && /<PageActions>\s*\{(exportButton|addButton)\(\)/.test(src)) offenders.push(relative(root, file));
  }
  assert.deepEqual(offenders, [], `use <PageActions desktopOnly> in: ${offenders.join(", ")}`);
});

check("the phone's ประวัติการลา screen has its own ขอลา button", () => {
  const src = read("src/features/leave/leave-view.tsx");
  // Mount-gated phone copy (MobileOnly), not a CSS-hidden twin of the band button.
  assert.match(
    src,
    /<MobileOnly>\s*<Button render=\{<Link href="\/leave\/new" \/>\}/,
    "ขอลา is missing on the phone",
  );
  assert.match(src, /<PageActions desktopOnly>\s*<Button render=\{<Link href="\/leave\/new"/, "the band ขอลา would show twice on a phone");
});

console.log(`\n${n} checks passed`);
