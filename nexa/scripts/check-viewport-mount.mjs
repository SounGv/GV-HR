// Key dual trees must use MobileOnly/DesktopOnly mount gates, not CSS-only twins.
// Run: node scripts/check-viewport-mount.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (p) => readFileSync(join(root, p), "utf8");

const screen = read("src/components/mobile/mobile-screen.tsx");
assert.match(screen, /export function MobileOnly/);
assert.match(screen, /isMobile !== true/);
assert.match(screen, /export function DesktopOnly/);
assert.match(screen, /isMobile !== false/);

const hook = read("src/hooks/use-mobile.ts");
assert.match(hook, /boolean \| undefined/);
assert.doesNotMatch(hook, /return !!isMobile/);

for (const [path, needles] of [
  ["src/app/(app)/attendance/page.tsx", ["MobileOnly", "DesktopOnly"]],
  ["src/app/(app)/dashboard/page.tsx", ["MobileOnly", "DesktopOnly"]],
  ["src/app/(app)/leave/page.tsx", ["MobileOnly", "DesktopOnly"]],
  ["src/app/(app)/ai/page.tsx", ["MobileOnly", "DesktopOnly"]],
  ["src/app/(app)/services/page.tsx", ["MobileOnly", "DesktopOnly"]],
  ["src/app/(app)/requests/page.tsx", ["MobileOnly", "DesktopOnly"]],
  ["src/app/(app)/payroll/page.tsx", ["MobileOnly", "DesktopOnly"]],
  ["src/app/(app)/performance/page.tsx", ["MobileOnly", "DesktopOnly"]],
  ["src/features/leave/leave-form-page.tsx", ["MobileOnly", "DesktopOnly"]],
]) {
  const src = read(path);
  for (const n of needles) assert.match(src, new RegExp(n), `${path} missing ${n}`);
  assert.doesNotMatch(src, /hidden md:block/, `${path} still CSS-hides a desktop twin`);
}

for (const path of [
  "src/features/overtime/overtime-view.tsx",
  "src/features/attendance-correction/correction-view.tsx",
  "src/features/shift/shift-view.tsx",
  "src/features/leave/leave-view.tsx",
  "src/features/holiday/holidays-view.tsx",
]) {
  const src = read(path);
  assert.match(src, /DesktopOnly/, `${path} missing DesktopOnly`);
  assert.match(src, /MobileOnly/, `${path} missing MobileOnly`);
  assert.doesNotMatch(src, /hidden md:block/, `${path} still CSS-hides a desktop twin`);
  assert.doesNotMatch(src, /className="[^"]*\bmd:hidden\b/, `${path} still CSS-hides a mobile twin`);
}

const wrapper = read("src/components/mobile/mobile-content-wrapper.tsx");
assert.match(wrapper, /isMobile === undefined/);
assert.match(wrapper, /isMobile === false/);

console.log("viewport-mount check ok");
