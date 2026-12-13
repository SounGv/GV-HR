// A shift swap notice must open the swap tab, and the people who decide swaps must be able to see them waiting.
// Reads source as text (no TS import).
// 1) src/features/shift/service.ts: SWAP_LINK carries a `tab` query, and every swap notice goes through it
// 2) src/features/shift/shift-view.tsx: reads that same query with useSearchParams and knows the tab value
// 3) src/components/layout/use-nav-badges.ts: counts swap requests among the pending approvals
// 4) src/features/dashboard: the approvals count and link list include the swap kind
// Run: node scripts/check-shift-swap-wiring.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const problems = [];

// 1) the link the notices carry
const service = read("src/features/shift/service.ts");
const linkMatch = service.match(/const\s+SWAP_LINK\s*=\s*["'`]([^"'`]+)["'`]/);
let tabParam = null;
let tabValue = null;
if (!linkMatch) {
  problems.push("shift/service.ts: SWAP_LINK constant not found");
} else {
  const [path, query = ""] = linkMatch[1].split("?");
  const params = new URLSearchParams(query);
  const entry = [...params.entries()].find(([k]) => k === "tab");
  if (path !== "/shifts") problems.push(`shift/service.ts: SWAP_LINK should point at /shifts, found ${path}`);
  if (!entry) problems.push(`shift/service.ts: SWAP_LINK "${linkMatch[1]}" has no tab query, so the notice opens the first tab (needs ?tab=swap)`);
  else [tabParam, tabValue] = entry;
}
// every notification the swap code creates must use SWAP_LINK, not a literal /shifts
const swapBlock = service.slice(service.indexOf("const SWAP_LINK"));
for (const m of swapBlock.matchAll(/link:\s*(["'`][^"'`]*["'`])/g)) {
  problems.push(`shift/service.ts: swap notice uses a literal link ${m[1]} instead of SWAP_LINK`);
}
const linkUses = (swapBlock.match(/link:\s*SWAP_LINK/g) ?? []).length;
if (linkUses < 2) problems.push("shift/service.ts: expected the swap notices to use SWAP_LINK (found " + linkUses + ")");
// cancelling must tell someone too
const cancelFn = service.slice(service.indexOf("export async function cancelSwapRequest"));
if (!/notifySwap(Approvers)?\(/.test(cancelFn)) problems.push("shift/service.ts: cancelSwapRequest notifies nobody");

// 2) the page reads that query
const view = read("src/features/shift/shift-view.tsx");
if (!/useSearchParams/.test(view)) problems.push("shift/shift-view.tsx: does not read the URL query (useSearchParams)");
if (tabParam && !new RegExp(`\\.get\\(\\s*["'\`]${tabParam}["'\`]\\s*\\)`).test(view)) {
  problems.push(`shift/shift-view.tsx: does not read the "${tabParam}" query that SWAP_LINK carries`);
}
if (tabValue && !new RegExp(`<TabsTrigger\\s+value=["']${tabValue}["']`).test(view)) {
  problems.push(`shift/shift-view.tsx: no tab with value "${tabValue}" (SWAP_LINK opens it)`);
}
if (tabValue && !/LINKABLE_TABS\s*=\s*\[[^\]]*["']swap["']/.test(view)) {
  problems.push('shift/shift-view.tsx: "swap" is not in the list of tabs a link may open');
}

// 3) the nav badge
const badges = read("src/components/layout/use-nav-badges.ts");
if (!/useSwapRequests\(\s*["']inbox["']/.test(badges)) problems.push("use-nav-badges.ts: no swap kind (useSwapRequests(\"inbox\") is not used)");
else if (!/pendingApprovals\s*=[^;]*swapPending/.test(badges)) problems.push("use-nav-badges.ts: the swap count is read but not added to pendingApprovals");

// 4) dashboard count and links
const dash = read("src/features/dashboard/service.ts");
if (!/shiftSwap/.test(dash) || !/prisma\.shiftSwapRequest\.count/.test(dash)) problems.push("dashboard/service.ts: approvals has no shiftSwap count");
const links = read("src/features/dashboard/approval-links.ts");
if (!/shiftSwap:\s*["']\/shifts\?tab=swap["']/.test(links)) problems.push("dashboard/approval-links.ts: no shiftSwap link to /shifts?tab=swap");
if (!/approvals\.shiftSwap/.test(links)) problems.push("dashboard/approval-links.ts: approvalsHref ignores approvals.shiftSwap");

if (problems.length) {
  console.error("shift swap wiring: FAILED");
  for (const p of problems) console.error("  - " + p);
  process.exit(1);
}
console.log("shift swap wiring: OK");
