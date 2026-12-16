// Full-screen GPS/photo check-in must sit above the tab bar and hide it.
// Run: node scripts/check-checkin-fullscreen.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (p) => readFileSync(join(root, p), "utf8");

const flow = read("src/components/mobile/mobile-checkin-flow.tsx");
assert.match(flow, /data-gv-fullscreen/);
assert.match(flow, /z-\[70\]/);
assert.match(flow, /md:hidden/);

const nav = read("src/components/layout/mobile-bottom-nav.tsx");
assert.match(nav, /data-slot="mobile-bottom-nav"/);

const css = read("src/app/globals.css");
assert.match(css, /body:has\(\[data-gv-fullscreen\]\)/);
assert.match(css, /\[data-slot="mobile-bottom-nav"\]/);
// The home page must not show in a strip below the layer on Android (owner's screenshots, 16 Dec 2026).
assert.match(flow, /data-gv-dark=\{onCamera/);
assert.match(css, /\[data-gv-fullscreen\] \{\s*box-shadow: 0 0 0 100vmax var\(--lg-bg1\)/);
assert.match(css, /\[data-gv-fullscreen\]\[data-gv-dark\] \{\s*box-shadow: 0 0 0 100vmax black/);

console.log("checkin-fullscreen check ok");
