// Fixes from the first-time setup review (5 Dec 2026, plan-setup-gaps-fix.md). Each check names the trap it guards:
// HR setting up the system before handing out passwords fell into every one of these.
// Run: node --experimental-strip-types scripts/check-setup-gaps.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nextEmployeeCode } from "../src/features/employee/next-code.ts";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("A1 the employee form keeps departments with no branch and positions with no department", () => {
  const src = read("src/features/employee/employee-form.tsx");
  assert.match(src, /!d\.branchId \|\| d\.branchId === branchId/, "a department without a branch vanishes once a branch is picked");
  assert.match(src, /!p\.departmentId \|\| p\.departmentId === departmentId/, "a position without a department vanishes once a department is picked");
});

check("A3 the suggested employee code follows the company's numeric scheme", () => {
  assert.equal(nextEmployeeCode(["1001", "1087", "1002"]), "1088");
  assert.equal(nextEmployeeCode(["0098", "0099"]), "0100", "keeps the zero padding");
  assert.equal(nextEmployeeCode(["EMP0001", "EMP0007"]), "EMP0008");
  assert.equal(nextEmployeeCode(["1001", "1002", "EMP0003"]), "1003", "the scheme most codes use wins");
  assert.equal(nextEmployeeCode([]), "EMP0001");
  const svc = read("src/features/employee/service.ts");
  assert.match(svc, /export async function suggestNextEmployeeCode[\s\S]{0,200}where: \{ companyId \}/, "the suggestion must count every code, deleted employees included");
});

check("A4 nothing calls the branch-area page สิทธิ์นอกสถานที่ (it grants no one anything)", () => {
  for (const p of ["src/config/mobile-menu.ts", "src/config/mobile-routes.ts", "src/features/help/guide-content.ts", "src/components/mobile/mobile-checkin-flow.tsx"]) {
    const src = read(p).split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    assert.doesNotMatch(src, /สิทธิ์นอกสถานที่/, `${p} still says สิทธิ์นอกสถานที่`);
  }
});

check("A5 no screen offers the holiday reminder switch while nothing sends it", () => {
  for (const p of ["src/features/holiday/holiday-form-page.tsx", "src/features/holiday/holidays-view.tsx", "src/app/(app)/holidays/[id]/page.tsx"]) {
    const src = read(p);
    assert.doesNotMatch(src, /<Switch|ปิดแจ้งเตือน|เปิดแจ้งเตือน|การแจ้งเตือน</, `${p} shows the holiday reminder again; add a sender first`);
  }
});

check("A6 the account page names the starting role the way the roles page does", () => {
  const src = read("src/features/employee/employee-account-form-page.tsx");
  assert.doesNotMatch(src, /พนักงานทั่วไป/);
  assert.match(src, /roleLabel\("Employee"\)/);
});

check("B2 only a Super Admin can turn off someone else's 2FA, and never their own", () => {
  const svc = read("src/features/admin/service.ts");
  const fn = /export async function resetTwoFactor[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.ok(fn, "resetTwoFactor is gone");
  assert.match(fn, /canAll\(session\.perms, ALL_PERMISSION_KEYS\)/, "the Super Admin check is missing");
  assert.match(fn, /clearTwoFactor\(userId\)/, "the reset must share clearTwoFactor with the user's own ปิด 2FA");
  assert.match(fn, /userId === session\.sub/, "a user could turn off their own 2FA without a code");
  assert.match(fn, /revokeAllForUser\(userId\)/, "the lost phone's session would stay signed in");
  assert.match(fn, /writeAudit\(/, "the reset is not in the audit log");
  const route = read("src/app/api/admin/users/[id]/two-factor/route.ts");
  assert.match(route, /requirePermission\("admin:update"\)/);
});

console.log(`\n${n} checks passed`);
