// Fixes from the QA round on time, requests and approvals (5 Dec 2026). Each check names the bug it guards.
// Run: node --experimental-strip-types --no-warnings scripts/check-qa-time.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { routeApproval } from "../src/features/notification/approval-routing-rules.ts";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(decodeURIComponent(root), p), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("1 the swap-shift picker loads colleagues on shift:read, not the employee:read org options", () => {
  const route = read("src/app/api/shifts/colleagues/route.ts");
  assert.match(route, /requirePermission\("shift:read"\)/, "the colleagues endpoint must be guarded by shift:read only");
  const svc = read("src/features/shift/service.ts");
  const fn = /export async function listSwapColleagues[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.ok(fn, "listSwapColleagues is gone");
  assert.match(fn, /status: "ACTIVE"/, "only people still working can take a shift");
  assert.match(fn, /id: \{ not: selfEmployeeId \}/, "the asker must not be offered to themself");
  assert.match(fn, /select: \{ id: true, firstName: true, lastName: true, nickname: true, employeeCode: true \}/, "returns more than name and code to a plain employee");
  const view = read("src/features/shift/shift-view.tsx");
  const btn = /function RequestSwapButton[\s\S]*?\n}\n/.exec(view)?.[0] ?? "";
  assert.ok(btn, "RequestSwapButton is gone");
  assert.doesNotMatch(btn, /useOrgOptions/, "the swap dialog is back on /api/org/options, which employees get 403 on");
  assert.match(btn, /useSwapColleagues\(/);
  assert.match(btn, /colleaguesQuery\.isError[\s\S]{0,80}<ErrorState/, "a failed load must show an error, not an empty list");
});

check("3 a manager who cannot decide is routed past, like no manager", () => {
  const hr = ["note"];
  assert.deepEqual(routeApproval({ manager: { id: "ohm", approvalDelegatedToHr: false, canDecide: true }, requesterId: "oo", hrApproverIds: hr }), { kind: "manager", employeeId: "ohm" });
  assert.deepEqual(routeApproval({ manager: { id: "ohm", approvalDelegatedToHr: false }, requesterId: "oo", hrApproverIds: hr }), { kind: "manager", employeeId: "ohm" }, "canDecide left out keeps the old behaviour");
  assert.deepEqual(routeApproval({ manager: { id: "ohm", approvalDelegatedToHr: false, canDecide: false }, requesterId: "oo", hrApproverIds: hr }), { kind: "hr", employeeIds: hr, viaDelegatedManager: false });
  assert.deepEqual(routeApproval({ manager: { id: "ohm", approvalDelegatedToHr: false, canDecide: false }, requesterId: "oo", hrApproverIds: [] }), { kind: "all-approvers" });
  const src = read("src/features/notification/approval-routing.ts");
  assert.match(src, /canDecide: managerCanDecide/, "routing no longer passes whether the manager can decide");
  const helper = /function managerLoginCanDecide[\s\S]*?\n}\n/.exec(src)?.[0] ?? "";
  assert.match(helper, /user\.deletedAt \|\| user\.status === "DISABLED"/, "a removed or disabled login must not get requests");
  assert.match(helper, /rolePermissionKeys/, "system-role presets must count, the same as the login claims");
  assert.match(helper, /`\$\{mod\}:approve`, `\$\{mod\}:manage`/, "the check must match the decide routes (approve or manage)");
});

check("3 detail pages show อนุมัติ/ไม่อนุมัติ only to people the decide route lets in", () => {
  for (const [p, mod] of [
    ["src/app/(app)/leave/[id]/page.tsx", "leave"],
    ["src/app/(app)/overtime/[id]/page.tsx", "overtime"],
    ["src/app/(app)/attendance/corrections/[id]/page.tsx", "attendance"],
  ]) {
    const src = read(p);
    assert.match(src, new RegExp(`canAny\\(session\\.perms, \\["${mod}:approve", "${mod}:manage"\\]\\)`), `${p} no longer checks the route's permission`);
    assert.match(src, /const canDecide = [^\n]*passesRoute/, `${p} shows the buttons without the route's permission`);
  }
});

check("4 clock-out falls back to yesterday only when today has no clock-in and the shift is still current", () => {
  const src = read("src/features/attendance/service.ts");
  const fn = /async function findOpenAttendanceRecord[\s\S]*?\n}\n/.exec(src)?.[0] ?? "";
  assert.ok(fn, "findOpenAttendanceRecord is gone");
  assert.match(fn, /if \(today\?\.clockInAt\) return today;/, "a clocked-in today must stop the fallback, even when already clocked out");
  assert.match(fn, /isOpenSessionCurrent\(yesterday\.clockInAt, new Date\(\)\)/, "a clock-out forgotten long ago must not be closed by today's scan");
});

check("5 your own request never appears in the approval queue", () => {
  for (const p of ["src/features/leave/service.ts", "src/features/overtime/service.ts", "src/features/attendance-correction/service.ts"]) {
    const src = read(p);
    // Leave also has a team history tab (no status) that keeps HR's own leave, so its filter is limited to the PENDING queue.
    assert.match(src, /const excludeSelf =\s*query\.scope === "team" (?:&& query\.status === "PENDING" )?&& session\.employeeId \? \{ NOT: \{ employeeId: session\.employeeId \} \} : \{\};/, `${p} lost the own-request filter`);
    assert.match(src, /deletedAt: null,\n\s+\.\.\.excludeSelf,/, `${p} computes the filter but no longer applies it`);
  }
});

check("6 a workflow PATCH keeps active as it was and can clear the description", () => {
  const schema = read("src/features/workflow/schema.ts");
  assert.doesNotMatch(schema, /workflowCreateSchema\.partial\(\)/, ".partial() keeps active's default and switches a paused workflow back on");
  assert.match(schema, /workflowUpdateSchema = updateSchemaOf\(workflowCreateSchema\)/);
  assert.match(schema, /description: clearable\(/, "an emptied description must parse to null");
  const form = read("src/features/workflow/workflow-form-page.tsx");
  const edit = /updateMut\.mutateAsync\(\{[\s\S]*?\}\);/.exec(form)?.[0] ?? "";
  assert.ok(edit, "the edit call is gone");
  assert.doesNotMatch(edit, /description\.trim\(\) \|\| undefined/, "the edit form drops an emptied description again");
});

console.log(`\n${n} checks passed`);
