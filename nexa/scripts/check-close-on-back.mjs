// Dialog and Sheet roots own the Android-back close hook; profile drawer passes skipPopRef.
// Run: node scripts/check-close-on-back.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (p) => readFileSync(join(root, p), "utf8");

const hook = read("src/hooks/use-close-on-back-button.ts");
assert.match(hook, /history\.pushState/);
assert.match(hook, /popstate/);
assert.match(hook, /history\.back/);

const dialog = read("src/components/ui/dialog.tsx");
assert.match(dialog, /useCloseOnBackButton/);
assert.match(dialog, /closeOnBack/);

const sheet = read("src/components/ui/sheet.tsx");
assert.match(sheet, /useCloseOnBackButton/);
assert.match(sheet, /skipPopRef/);

const drawer = read("src/components/layout/profile-drawer.tsx");
assert.match(drawer, /skipPopRef=\{skipPopRef\}/);
assert.doesNotMatch(drawer, /useCloseOnBackButton\(/);

const clock = read("src/features/attendance/clock-card.tsx");
assert.doesNotMatch(clock, /useCloseOnBackButton/);

console.log("close-on-back check ok");
