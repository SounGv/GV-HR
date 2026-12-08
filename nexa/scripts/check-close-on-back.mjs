// Clock-card overlays and the profile drawer share the Android-back close hook.
// Run: node --experimental-strip-types scripts/check-close-on-back.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (p) => readFileSync(join(root, p), "utf8");

const hook = read("src/hooks/use-close-on-back-button.ts");
assert.match(hook, /history\.pushState/);
assert.match(hook, /popstate/);
assert.match(hook, /history\.back/);

const clock = read("src/features/attendance/clock-card.tsx");
assert.match(clock, /useCloseOnBackButton\(photoOpen/);
assert.match(clock, /useCloseOnBackButton\(qrOpen/);
assert.match(clock, /useCloseOnBackButton\(\!\!offsite/);

const drawer = read("src/components/layout/profile-drawer.tsx");
assert.match(drawer, /from "@\/hooks\/use-close-on-back-button"/);
assert.match(drawer, /useCloseOnBackButton\(open, closeDrawer, skipPopRef\)/);
assert.doesNotMatch(drawer, /function useCloseOnBackButton/);

console.log("close-on-back check ok");
