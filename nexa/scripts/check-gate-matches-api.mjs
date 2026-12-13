// A screen must not show a button, menu item or form to someone whose API call would then answer 403.
// For each pair below, the permission key the UI checks must be the same key the API route requires.
// Text based, no build needed. To cover a new pair, add one row to PAIRS.
// Run: node scripts/check-gate-matches-api.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

// ui: file + regex whose first group is the permission key. api: route file + HTTP method whose requirePermission("key") is read.
const PAIRS = [
  {
    name: "leave new page vs POST /api/leave",
    ui: { file: "src/app/(app)/leave/new/page.tsx", re: /requirePagePermission\(\s*"([a-z]+:[a-z]+)"\s*\)/ },
    api: { file: "src/app/api/leave/route.ts", method: "POST" },
  },
  {
    name: "overtime new page vs POST /api/overtime",
    ui: { file: "src/app/(app)/overtime/new/page.tsx", re: /requirePagePermission\(\s*"([a-z]+:[a-z]+)"\s*\)/ },
    api: { file: "src/app/api/overtime/route.ts", method: "POST" },
  },
  {
    name: "leave new menu item (side menu) vs POST /api/leave",
    ui: { file: "src/config/navigation.ts", re: /href:\s*"\/leave\/new"[^}]*?permission:\s*"([a-z]+:[a-z]+)"/ },
    api: { file: "src/app/api/leave/route.ts", method: "POST" },
  },
  {
    name: "leave new quick menu (mobile home) vs POST /api/leave",
    ui: { file: "src/components/mobile/mobile-dashboard-view.tsx", re: /href:\s*"\/leave\/new"[^}]*?permission:\s*"([a-z]+:[a-z]+)"/ },
    api: { file: "src/app/api/leave/route.ts", method: "POST" },
  },
  {
    name: "overtime new quick menu (mobile home) vs POST /api/overtime",
    ui: { file: "src/components/mobile/mobile-dashboard-view.tsx", re: /href:\s*"\/overtime\/new"[^}]*?permission:\s*"([a-z]+:[a-z]+)"/ },
    api: { file: "src/app/api/overtime/route.ts", method: "POST" },
  },
  {
    name: "meeting cancel button vs POST /api/meetings/[id]/cancel",
    ui: { file: "src/features/meeting/meeting-detail-view.tsx", re: /canCancel\s*=[^;]*?can\(\s*"([a-z]+:[a-z]+)"\s*\)/ },
    api: { file: "src/app/api/meetings/[id]/cancel/route.ts", method: "POST" },
  },
];

/** The text of one exported handler (from `export ... METHOD` up to the next `export`). */
function handlerBody(text, method) {
  const start = text.search(new RegExp(`export\\s+(?:async\\s+function|const)\\s+${method}\\b`));
  if (start < 0) return null;
  const rest = text.slice(start + 1);
  const next = rest.search(/\nexport\s/);
  return next < 0 ? rest : rest.slice(0, next);
}

const problems = [];
for (const pair of PAIRS) {
  const uiKey = read(pair.ui.file).match(pair.ui.re)?.[1];
  const body = handlerBody(read(pair.api.file), pair.api.method);
  const apiKey = body?.match(/requirePermission\(\s*"([a-z]+:[a-z]+)"/)?.[1];
  if (!uiKey) problems.push(`${pair.name}: no permission key found in ${pair.ui.file}`);
  else if (!apiKey) problems.push(`${pair.name}: no requirePermission("...") found in ${pair.api.method} of ${pair.api.file}`);
  else if (uiKey !== apiKey) problems.push(`${pair.name}: screen checks "${uiKey}" but the API requires "${apiKey}" (${pair.ui.file} vs ${pair.api.file})`);
}

if (problems.length) {
  console.error(`check-gate-matches-api: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`check-gate-matches-api: ${PAIRS.length} screen/API pairs use the same permission key`);
