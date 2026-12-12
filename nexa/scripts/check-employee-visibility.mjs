// A plain Employee must not read other people's data: the calendar's leave names, a KPI goal by id, the shift-swap list for a
// login with no employee record. Found in the 12 Dec 2026 audit (a transport officer saw everyone's leave on the home page).
// Run: node scripts/check-employee-visibility.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("the calendar's approved leave is limited to yourself, your team, or everyone for HR and Finance", () => {
  const svc = read("src/features/calendar/service.ts");
  const fn = /export async function getMonth\([\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.ok(fn, "getMonth is gone");
  assert.match(fn, /session: AccessClaims/, "getMonth must receive the session, not just an employee id");
  assert.match(fn, /const leaveScope = teamScopeFilter\(session\)/);
  const leaves = /prisma\.leaveRequest\.findMany\(\{[\s\S]*?\n {2}\}\);/.exec(fn)?.[0] ?? "";
  assert.ok(leaves, "the leave query is gone");
  assert.match(leaves, /\.\.\.\(leaveScope \? \{ employee: leaveScope \} : \{\}\)/, "the leave query lost its team limit: every employee would see every colleague's leave");
  const route = read("src/app/api/calendar/route.ts");
  assert.match(route, /getMonth\(session\.companyId, month, session\)/, "the calendar route must pass the whole session");
});

check("the KPI detail page asks getGoal (owner, manager or HR) before it loads the goal", () => {
  const page = read("src/app/(app)/kpi/[id]/page.tsx");
  const guard = page.indexOf("await getGoal(session.companyId, session, id)");
  const query = page.indexOf("prisma.goal.findFirst");
  assert.ok(guard > -1, "the page no longer checks who owns the goal");
  assert.ok(guard < query, "the ownership check must run before the goal is read");
  assert.match(page, /e\.status === 404 \|\| e\.status === 403/, "a forbidden goal must look like a missing one");
});

check("the shift-swap list is empty for a login with no employee record", () => {
  const svc = read("src/features/shift/service.ts");
  const fn = /export async function listSwapColleagues\([\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.ok(fn, "listSwapColleagues is gone");
  assert.match(fn, /if \(!selfEmployeeId\) return \[\];/, "no employee record must mean an empty list, not the whole company");
  assert.doesNotMatch(fn, /\.\.\.\(selfEmployeeId \?/, "the department limit is optional again");
});

console.log(`\n${n} checks passed`);
