// The "login link for a new employee" feature: text checks that keep its safety rules from being undone.
//  - the token is stored only as a sha256 hash and never reaches the audit row
//  - the link lives 7 days, the privilege guard and sequential queries stay
//  - the HR route needs employee:update, the public start route is public and not cached
//  - no database schema change
// Run: node scripts/check-employee-invite.mjs
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const root = new URL("../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const problems = [];
const read = (rel) => {
  const p = root + rel;
  if (!existsSync(p)) {
    problems.push(`${rel} is missing`);
    return "";
  }
  return readFileSync(p, "utf8");
};
const need = (rel, text, re, what) => {
  if (!re.test(text)) problems.push(`${rel}: ${what}`);
};
const forbid = (rel, text, re, what) => {
  if (re.test(text)) problems.push(`${rel}: ${what}`);
};
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

// ---- invite.ts
const INVITE = "src/features/employee/invite.ts";
const invite = read(INVITE);
const inviteCode = noComments(invite);
need(INVITE, inviteCode, /createResetTokenFor\(/, "the token must be created through createResetTokenFor (sha256 hash storage)");
need(INVITE, inviteCode, /hashToken\(/, "the start link must be looked up by hash");
need(INVITE, inviteCode, /INVITE_TTL_DAYS\s*\*\s*24\s*\*\s*60\s*\*\s*60\s*\*\s*1000/, "the 7 day lifetime (INVITE_TTL_DAYS) is missing");
need(INVITE, inviteCode, /rolePermissionKeys\(/, "the privilege guard (target permissions must be a subset of the caller's) is missing");
need(INVITE, inviteCode, /can\(session\.perms,/, "the privilege guard must compare with the caller's permissions");
need(INVITE, inviteCode, /randomBytes\(/, "a new account must get a random password");
need(INVITE, inviteCode, /action:\s*"employee\.invite_link"/, "the audit action employee.invite_link is missing");
need(INVITE, inviteCode, /usedAt:\s*new Date\(\)/, "older unused links must be invalidated (usedAt)");
forbid(INVITE, inviteCode, /Promise\.all/, "no Promise.all with prisma (pool limit 1)");
// The audit call must not mention the token or the url.
for (const m of inviteCode.matchAll(/writeAudit\(\{[\s\S]*?\n\s*\}\);/g)) {
  if (/\b(token|url)\b/i.test(m[0])) problems.push(`${INVITE}: writeAudit payload mentions the token or url`);
}
if (!/writeAudit\(\{/.test(inviteCode)) problems.push(`${INVITE}: no writeAudit call`);

// ---- password-reset.ts keeps hashing and the 1 hour forgot-password lifetime
const RESET = "src/lib/auth/password-reset.ts";
const reset = noComments(read(RESET));
need(RESET, reset, /createHash\("sha256"\)/, "tokens must be hashed with sha256");
need(RESET, reset, /RESET_TTL_MS\s*=\s*60\s*\*\s*60\s*\*\s*1000/, "forgot-password must stay at 1 hour");
need(RESET, reset, /export async function createResetTokenFor/, "createResetTokenFor is missing");

// ---- HR route
const ROUTE = "src/app/api/employees/[id]/invite/route.ts";
const route = noComments(read(ROUTE));
need(ROUTE, route, /requirePermission\(\s*"employee:update"\s*\)/, "must require employee:update");
need(ROUTE, route, /no-store/, "the response carries a login link and must be no-store");
need(ROUTE, route, /handleApiError/, "must use handleApiError");

// ---- public start route
const START = "src/app/api/auth/start/route.ts";
const start = noComments(read(START));
forbid(START, start, /requirePermission|requireSession|requireAnyPermission|getSession/, "the start route must stay public (no session)");
need(START, start, /no-store/, "must send Cache-Control no-store");
need(START, start, /getStartLinkInfo/, "must answer through getStartLinkInfo");
forbid(START, start, /\btoken\b[^;\n]*\bok\(/, "never echo the token");
const mw = noComments(read("src/middleware.ts"));
need("src/middleware.ts", mw, /"\/api\/auth\/start"/, '"/api/auth/start" must be in PUBLIC_API');

// ---- account summary on list rows: one query, not one per employee
const SERVICE = "src/features/employee/service.ts";
const svc = noComments(read(SERVICE));
need(SERVICE, svc, /accountSummariesByUserId\(rows\.map/, "the list must fetch account states once per page");
forbid(SERVICE, svc, /rows\.map\(async|items\.map\(async/, "no per-row queries in the list");

// ---- no schema change
try {
  const changed = execFileSync("git", ["status", "--porcelain", "--", "prisma"], { cwd: root, encoding: "utf8" }).trim();
  if (changed) problems.push(`prisma folder changed (no schema change or migration allowed):\n${changed}`);
} catch {
  console.log("skip  git status not available, schema-unchanged check skipped");
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log("ok  employee invite link rules hold");
