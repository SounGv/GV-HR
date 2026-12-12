// Every link and every API call written in the source must land on a page or route handler that exists.
// 1) page links: href="/x", href: "/x", router.push("/x"), redirect("/x"), Link href, config/*.ts hrefs
// 2) API calls: "/api/..." strings (template parts like ${id} match one dynamic segment), including the HTTP method where it is visible
// Run: node scripts/check-routes-wired.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = new URL("../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const APP = join(SRC, "app");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// ---- route tables from the app folder ----
const pageRoutes = [];
const apiRoutes = []; // { segs, methods }
for (const file of walk(APP)) {
  const rel = relative(APP, file).replace(/\\/g, "/");
  const isPage = /(^|\/)page\.tsx$/.test(rel);
  const isRoute = /(^|\/)route\.ts$/.test(rel);
  if (!isPage && !isRoute) continue;
  const segs = rel
    .split("/")
    .slice(0, -1)
    .filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith("@"));
  if (isPage) pageRoutes.push(segs);
  else {
    const text = readFileSync(file, "utf8");
    const methods = [...text.matchAll(/export\s+(?:async\s+function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
    // `export { GET, POST }` style
    for (const m of text.matchAll(/export\s*\{([^}]+)\}/g)) for (const n of m[1].split(",")) if (/^(GET|POST|PUT|PATCH|DELETE)$/.test(n.trim().split(/\s+as\s+/).pop())) methods.push(n.trim().split(/\s+as\s+/).pop());
    apiRoutes.push({ segs, methods: new Set(methods), file: rel });
  }
}

const isDyn = (s) => /^\[.*\]$/.test(s);
const isCatchAll = (s) => /^\[\.\.\..*\]$/.test(s) || /^\[\[\.\.\..*\]\]$/.test(s);
function matches(routeSegs, pathSegs) {
  for (let i = 0; i < routeSegs.length; i++) {
    const r = routeSegs[i];
    if (isCatchAll(r)) return pathSegs.length >= i;
    if (i >= pathSegs.length) return false;
    if (isDyn(r)) continue;
    if (r !== pathSegs[i]) return false;
  }
  return routeSegs.length === pathSegs.length;
}
const toSegs = (path) =>
  path
    .split(/[?#]/)[0]
    .split("/")
    .filter(Boolean)
    .map((s) => (/\$\{[^}]*\}/.test(s) || s === "__DYN__" ? "__DYN__" : s));
// A path piece that is a placeholder can stand for any static segment as well as a dynamic one.
function matchesLoose(routeSegs, pathSegs) {
  for (let i = 0; i < routeSegs.length; i++) {
    const r = routeSegs[i];
    if (isCatchAll(r)) return pathSegs.length >= i;
    if (i >= pathSegs.length) return false;
    if (pathSegs[i] === "__DYN__") continue;
    if (isDyn(r)) continue;
    if (r !== pathSegs[i]) return false;
  }
  return routeSegs.length === pathSegs.length;
}

const problems = [];
const sources = walk(SRC).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes(`${join(SRC, "app")}${"\\"}api`) || f.endsWith("route.ts") === false);
let pageLinks = 0;
let apiCalls = 0;

const PAGE_PATTERNS = [
  /\bhref\s*[:=]\s*\{?\s*["'`](\/[A-Za-z0-9_\-/.${}\[\]]*)/g,
  /router\.(?:push|replace)\(\s*["'`](\/[A-Za-z0-9_\-/.${}\[\]]*)/g,
  /\bredirect\(\s*["'`](\/[A-Za-z0-9_\-/.${}\[\]]*)/g,
];
const IGNORE_PAGE = /^\/(api|_next|icon|favicon|manifest|sw\.js|robots|sitemap|uploads|images|brand|fonts)(\/|\.|$)/;

for (const file of sources) {
  const rel = relative(SRC, file).replace(/\\/g, "/");
  const text = readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return;
    for (const re of PAGE_PATTERNS) {
      re.lastIndex = 0;
      for (const m of line.matchAll(re)) {
        const path = m[1];
        if (path === "/" || IGNORE_PAGE.test(path) || /\.[a-z0-9]{2,4}$/i.test(path.split("?")[0])) continue;
        pageLinks++;
        const segs = toSegs(path.replace(/\$\{[^}]*\}/g, "__DYN__"));
        if (!pageRoutes.some((r) => matchesLoose(r, segs))) problems.push(`${rel}:${i + 1} link to ${path} has no page`);
      }
    }
    if (/\bpath:\s*["'`]/.test(line)) return; // cookie paths, not calls
    for (const m of line.matchAll(/["'`](\/api\/[A-Za-z0-9_\-/.${}]*)/g)) {
      // "/api/assets${qs}" glues a query string on: drop that tail. A bare "/api/" or "/api/auth" is a prefix used for matching, not a call.
      const path = m[1].replace(/\$\{[^}/]*\}?$/, "");
      if (path === "/api/" || path.endsWith("/")) continue;
      apiCalls++;
      const segs = toSegs(path.replace(/\$\{[^}]*\}/g, "__DYN__"));
      const hit = apiRoutes.filter((r) => matchesLoose(r.segs.slice(1), segs.slice(1)));
      if (!hit.length) {
        problems.push(`${rel}:${i + 1} API ${path} has no route handler`);
        continue;
      }
      const methodMatch = line.match(/method:\s*["'](GET|POST|PUT|PATCH|DELETE)["']/);
      if (methodMatch && !hit.some((r) => r.methods.has(methodMatch[1]))) {
        problems.push(`${rel}:${i + 1} API ${path} is called with ${methodMatch[1]} but the route exports ${[...hit[0].methods].join("/") || "nothing"}`);
      }
    }
  });
}

if (problems.length) {
  console.error([...new Set(problems)].join("\n"));
  console.error(`\n${problems.length} broken (${pageLinks} page links and ${apiCalls} API paths scanned)`);
  process.exit(1);
}
console.log(`ok  routes wired (${pageLinks} page links, ${apiCalls} API paths, ${pageRoutes.length} pages, ${apiRoutes.length} route handlers)`);
