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

// ---- Every other page and route -------------------------------------------------------------------------------------------
// A page with an id in its address that reads the database itself, or an API route that only needs a login (no permission) and
// reads the database itself, skips the own / team / HR checks that the services do. Each one must be listed here with a marker
// that proves why it is safe; a new one fails until someone reads it and adds the reason.
import { readdirSync, statSync } from "node:fs";

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

const DYNAMIC_PAGES_THAT_QUERY_DIRECTLY = {
  "src/app/(app)/kpi/[id]/page.tsx": ["await getGoal(session.companyId, session, id)", "owner, manager or HR"],
  "src/app/(app)/workflows/requests/[id]/page.tsx": ["if (!own && !approver && !manager) notFound();", "requester, approver or workflow manager"],
  "src/app/(app)/announcements/[id]/page.tsx": ['status: "PUBLISHED"', "published text for readers, drafts only for writers"],
  "src/app/(app)/holidays/[id]/page.tsx": ['requirePagePermission("holiday:read")', "company holidays, no personal data"],
  "src/app/(app)/training/[id]/page.tsx": ['requirePagePermission("training:read")', "course catalogue, only an enrolment count"],
  "src/app/(app)/assets/[id]/page.tsx": ['requirePagePermission("asset:read")', "needs asset:read, which Employee does not have"],
};

const LOGIN_ONLY_ROUTES_THAT_QUERY_DIRECTLY = {
  "src/app/api/ai/chat/route.ts": ["session.", "works on the caller's own session"],
  "src/app/api/auth/me/route.ts": ["session.", "the caller's own profile"],
  "src/app/api/auth/mfa/status/route.ts": ["session.", "the caller's own two-step status"],
  "src/app/api/attendance/[id]/photo/route.ts": ['can(session.perms, "report:read")', "own records, team only with report:read"],
  "src/app/api/employees/[id]/avatar/route.ts": ["companyId: session.companyId", "profile photo, shown in lists on purpose (see the note in the file)"],
};

check("every page with an id in its address that reads the database itself is on the reviewed list", () => {
  const pages = walk("src/app/(app)").filter((f) => f.endsWith("/page.tsx") && /\[[A-Za-z]+\]/.test(f));
  const direct = pages.filter((f) => read(f).includes('"@/lib/prisma"'));
  for (const f of direct) {
    const entry = DYNAMIC_PAGES_THAT_QUERY_DIRECTLY[f];
    assert.ok(entry, `${f} reads the database by an id from the address and is not reviewed: use a service that checks own / manager / HR, or add it to the list with the reason`);
    assert.ok(read(f).includes(entry[0]), `${f} lost its guard (${entry[1]})`);
  }
  for (const f of Object.keys(DYNAMIC_PAGES_THAT_QUERY_DIRECTLY)) assert.ok(direct.includes(f), `${f} is on the list but no longer reads the database directly: remove it`);
});

check("every API route that needs only a login and reads the database itself is on the reviewed list", () => {
  const routes = walk("src/app/api").filter((f) => f.endsWith("/route.ts"));
  const direct = routes.filter((f) => {
    const src = read(f);
    return src.includes("requireSession()") && src.includes('"@/lib/prisma"');
  });
  for (const f of direct) {
    const entry = LOGIN_ONLY_ROUTES_THAT_QUERY_DIRECTLY[f];
    assert.ok(entry, `${f} needs only a login and reads the database itself: add a permission or an own / team check, or add it to the list with the reason`);
    assert.ok(read(f).includes(entry[0]), `${f} lost its guard (${entry[1]})`);
  }
  for (const f of Object.keys(LOGIN_ONLY_ROUTES_THAT_QUERY_DIRECTLY)) assert.ok(direct.includes(f), `${f} is on the list but no longer matches: remove it`);
});

check("the calendar no longer reads every person's approved leave", () => {
  const svc = read("src/features/calendar/service.ts");
  assert.ok(!/prisma\.leaveRequest\.findMany\(\{\s*where: \{\s*companyId,\s*deletedAt: null,\s*status: "APPROVED",\s*startDate: \{ lt: end \},\s*endDate: \{ gte: start \},\s*\},/.test(svc), "an unscoped leave query is back in the calendar");
});

// A service function that reads people's rows (leave, attendance, pay, evaluation ...) but takes no session, employee id or scope
// cannot limit anything by itself: the route that calls it is the only guard. Each such function is listed with who may call it.
// The calendar leak was exactly this. A new one fails here until someone reads its callers and adds it.
const PERSON_MODELS = "leaveRequest|overtimeRequest|attendanceRecord|attendanceCorrection|expenseClaim|payslip|payrollRecord|goal|performanceReview|recognition|trainingEnrollment|shiftAssignment|shiftSwapRequest|companyLoan|developmentPlan|evaluationResponse|appraisal[A-Za-z]*|workflowRequest|meeting|notification";
const UNSCOPED_SERVICE_FUNCTIONS = {
  "src/features/appraisal-kpi/service.ts:listProfiles": "GET /api/appraisal-kpi, campaign:manage",
  "src/features/appraisal-round/detail-report-service.ts:getDetailOverview": "GET /api/appraisal-detail-report, campaign:update (HR)",
  "src/features/appraisal-round/detail-report-service.ts:getDetailPerson": "GET /api/appraisal-detail-report, campaign:update (HR)",
  "src/features/appraisal-round/recurrence-service.ts:listRecurrences": "GET /api/appraisal-recurrences, campaign:update (HR)",
  "src/features/appraisal-round/results-service.ts:getSettings": "company settings, campaign:manage / update",
  "src/features/benefits/report-service.ts:getMedicalBenefitsReport": "GET /api/benefits/report, expense:approve",
  "src/features/dashboard/service.ts:getDashboardSummary": "takes employeeWhere, the dashboard passes teamScopeFilter",
  "src/features/dashboard/service.ts:getAttendanceTrend": "no caller",
  "src/features/dashboard/service.ts:getDepartmentWatchlist": "no caller",
  "src/features/report/service.ts:getReport": "callers pass employeeWhere: teamScopeFilter(session)",
};

check("every service function that reads people's rows without a caller scope is on the reviewed list", () => {
  const found = new Set();
  for (const f of walk("src/features").filter((p) => p.endsWith("service.ts"))) {
    const src = read(f);
    const re = /export async function (\w+)\(([\s\S]*?)\)(?::[^{]*)?\{\n([\s\S]*?)\n\}\n/g;
    let m;
    while ((m = re.exec(src))) {
      const [, name, params, body] = m;
      if (/session|employeeId|selfEmployee|viewer|actor|userId|Where|scope/i.test(params)) continue;
      if (!new RegExp(`prisma\\.(${PERSON_MODELS})\\.(findMany|findFirst|findUnique|groupBy|count)`).test(body)) continue;
      found.add(`${f}:${name}`);
    }
  }
  for (const key of found) {
    // getDashboardSummary and getReport take the scope in a parameter named employeeWhere, which the filter above lets through only
    // when it is spelled that way; anything else is new.
    assert.ok(UNSCOPED_SERVICE_FUNCTIONS[key], `${key} reads people's rows and takes no session, employee id or scope: pass the caller and limit by team, or list it here with its callers`);
  }
  for (const key of Object.keys(UNSCOPED_SERVICE_FUNCTIONS)) {
    if (!found.has(key)) {
      // It may now take a scope (good) or be renamed; either way the list should not keep a stale entry silently.
      const [file, name] = key.split(":");
      assert.ok(!read(file).includes(`export async function ${name}(`) || /session|employeeId|Where|scope/i.test(new RegExp(`export async function ${name}\\(([\\s\\S]*?)\\)`).exec(read(file))?.[1] ?? ""), `${key} is on the list but still takes no scope and was not found by the scan`);
    }
  }
});

check("the appraisal detail report is HR only, and the nine-box grid shows nobody to a login with no employee record", () => {
  assert.match(read("src/features/report/permissions.ts"), /appraisal_detail: "campaign:update"/, "appraisal_detail reports skip the anonymity floor: keep them HR only");
  const nine = /export async function getNineBoxGrid\([\s\S]*?\n}\n/.exec(read("src/features/calibration/service.ts"))?.[0] ?? "";
  assert.match(nine, /managerId: session\.employeeId \?\? "__none__"/, "an undefined employee id would list the whole company's 9-box");
});

check("meeting invitees stay inside the team, and a shift can only be offered to the same department", () => {
  const meet = /export async function createMeeting\([\s\S]*?\n}\n/.exec(read("src/features/meeting/service.ts"))?.[0] ?? "";
  assert.match(meet, /const inviteScope = teamScopeFilter\(session\)/, "a manager could invite anyone in the company through the API");
  const swap = /export async function createSwapRequest\([\s\S]*?\n}\n/.exec(read("src/features/shift/service.ts"))?.[0] ?? "";
  assert.match(swap, /departmentId: me\?\.departmentId \?\? null/, "a swap request could name a person from another department");
});

console.log(`\n${n} checks passed`);
