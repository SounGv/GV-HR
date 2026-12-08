// Fixes the owner approved on 5 Dec 2026 (D8 medical claim draft, D9 actions on claim and loan detail pages, D10 role
// changes: nobody is signed out, the menus follow the token refresh). Each check names the trap it guards.
// Run: node scripts/check-claims-roles.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const code = (src) => src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
const fnBody = (src, name) => new RegExp(`export async function ${name}[\\s\\S]*?\\n}\\n`).exec(src)?.[0] ?? "";
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("D8 the medical claim form has no draft button (the server rejects an empty draft and a draft has no edit page)", () => {
  const src = code(read("src/features/expense/medical-claim-form.tsx"));
  assert.doesNotMatch(src, /บันทึกฉบับร่าง/, "the draft button is back");
  assert.doesNotMatch(src, /"DRAFT"/, "the form sends DRAFT again");
  assert.match(src, /status: "PENDING"/, "the form must send the claim for approval");
  assert.match(src, /label: "ส่งคำขอ"[^}]*primary: true/, "ส่งคำขอ must stay the one primary action");
  assert.match(src, /await form\.trigger\(\)/, "the form must check the fields before sending");
});

check("D8 drafts already in the list keep ส่งคำขอ and ยกเลิก", () => {
  const src = read("src/features/expense/medical-claims-view.tsx");
  assert.match(src, /r\.status === "DRAFT" &&[\s\S]{0,200}ส่งคำขอ/, "a saved draft lost its ส่งคำขอ button");
  assert.match(src, /r\.status === "PENDING" \|\| r\.status === "DRAFT"/, "a saved draft lost its ยกเลิก button");
});

check("D8 the help guide no longer tells staff to save a medical claim draft", () => {
  const src = read("src/features/help/guide-content.ts");
  assert.doesNotMatch(src, /กด บันทึกฉบับร่าง ถ้ายังไม่พร้อมส่ง/);
});

check("D9 the shared detail actions offer อนุมัติ, ไม่อนุมัติ with a reason, and จ่ายแล้ว, and draw nothing without rights", () => {
  const src = read("src/components/shared/decision-actions.tsx");
  assert.match(src, /if \(!canDecide && !canPay\) return null;/, "buttons must hide when the viewer may do neither");
  assert.match(src, /\{canDecide && \(/, "approve buttons must be gated on canDecide");
  assert.match(src, /\{canPay && \(/, "the pay button must be gated on canPay");
  assert.match(src, /> อนุมัติ\n/);
  assert.match(src, /> ไม่อนุมัติ\n/);
  assert.match(src, /> จ่ายแล้ว\n/);
  assert.match(src, /onDecide\("reject", reason\.trim\(\) \|\| undefined\)/, "the reason must reach the API");
  assert.match(src, /ConfirmDialog/, "reuse ConfirmDialog for the reason and the payment confirmation");
  assert.doesNotMatch(src, /เรียบร้อย|[–—]/, "copy rules: no เรียบร้อย, no dashes");
});

check("D9 the expense detail page shows the actions with the API's rules", () => {
  const page = read("src/app/(app)/expenses/[id]/page.tsx");
  assert.match(page, /<ExpenseDetailActions/, "the expense detail page has no actions");
  assert.match(page, /sessionCan\(session, "expense:approve"\)/, "decide and pay need expense:approve like the routes");
  assert.match(page, /canDecide = canApprove && claim\.status === "PENDING" && !own/, "approve must need PENDING and never be on your own claim");
  assert.match(page, /canPay = canApprove && claim\.status === "APPROVED" && !own/, "pay must need APPROVED and never be on your own claim");
  const actions = read("src/features/expense/expense-detail-actions.tsx");
  assert.match(actions, /useDecideExpense\(\)/, "reuse the list's decide mutation");
  assert.match(actions, /usePayExpense\(\)/, "reuse the list's pay mutation");
  assert.match(actions, /router\.refresh\(\)/, "the server page must refetch after a success");
  for (const route of ["src/app/api/expenses/[id]/decide/route.ts", "src/app/api/expenses/[id]/pay/route.ts"]) {
    assert.match(read(route), /requirePermission\("expense:approve"\)/, `${route} changed its permission; update the page rule`);
  }
  const expenseSvc = read("src/features/expense/service.ts");
  assert.match(expenseSvc, /claim\.employeeId === session\.employeeId\) throw Forbidden/, "the service no longer refuses your own claim");
  assert.match(fnBody(expenseSvc, "markExpensePaid"), /employeeId === session\.employeeId/, "markExpensePaid must refuse paying your own claim");
});

check("D9 the loan detail page shows the actions with the API's rules", () => {
  const src = read("src/features/company-loan/loan-detail-view.tsx");
  assert.match(src, /<DecisionActions/, "the loan detail page has no actions");
  assert.match(src, /canApprove = can\("expense:approve"\)/);
  assert.match(src, /canDecide = canApprove && loan\.status === "PENDING" && !own/, "approve must need PENDING and never be on your own request");
  assert.match(src, /canPay = canApprove && loan\.status === "APPROVED" && !own/, "pay must need APPROVED and never be on your own request");
  assert.match(src, /useDecideLoan\(\)/, "reuse the list's decide mutation");
  assert.match(src, /usePayLoan\(\)/, "reuse the list's pay mutation");
  for (const route of ["src/app/api/company-loans/[id]/decide/route.ts", "src/app/api/company-loans/[id]/pay/route.ts"]) {
    assert.match(read(route), /requirePermission\("expense:approve"\)/, `${route} changed its permission; update the page rule`);
  }
  assert.match(fnBody(read("src/features/company-loan/service.ts"), "markLoanPaid"), /employeeId === session\.employeeId/, "markLoanPaid must refuse paying your own loan");
});

check("D9 the buttons reach phones: both pages pass them to PageHeaderBar actions, which goes to the phone row", () => {
  assert.match(read("src/app/(app)/expenses/[id]/page.tsx"), /actions=\{[\s\S]*<ExpenseDetailActions/);
  assert.match(read("src/features/company-loan/loan-detail-view.tsx"), /actions=\{[\s\S]*<DecisionActions/);
  assert.match(read("src/components/layout/page-chrome.tsx"), /return desktopOnly \? null : mobileSlot;/, "PageHeaderBar actions no longer reach the phone row");
});

check("D10 a role change signs nobody out: refresh rebuilds the permissions from the database", () => {
  const svc = read("src/features/admin/service.ts");
  const setRoles = fnBody(svc, "setUserRoles");
  assert.ok(setRoles, "setUserRoles is gone");
  assert.doesNotMatch(code(setRoles), /revokeAllForUser/, "a role change must not force the person to type the password again");
  const updRole = fnBody(svc, "updateRole");
  assert.ok(updRole, "updateRole is gone");
  assert.doesNotMatch(code(updRole), /revokeAllForUser/, "saving a role must not sign out everyone who holds it");
  // The reason the revoke is not needed: refresh builds new claims from the database.
  const refresh = /export async function refresh[\s\S]*?\n}\n/.exec(read("src/lib/auth/service.ts"))?.[0] ?? "";
  assert.match(refresh, /loadUserForClaims\(rotated\.userId\)[\s\S]*buildClaims\(user\)/, "refresh no longer reloads permissions; the role screens' text is wrong now");
});

check("D10 the role screens say the new menus appear by themselves, or right away after signing in again", () => {
  const form = read("src/features/admin/user-roles-form-page.tsx");
  assert.match(form, /บันทึกบทบาทแล้ว เมนูใหม่จะขึ้นเองภายในไม่กี่นาที หรือให้คนนี้ออกจากระบบแล้วเข้าใหม่/);
  assert.doesNotMatch(form, /ต้องเข้าสู่ระบบใหม่|ออกจากระบบทุกเครื่อง/, "old text says the person is signed out");
  const matrix = read("src/features/admin/roles-matrix.tsx");
  assert.match(matrix, /บันทึกสิทธิ์แล้ว เมนูใหม่จะขึ้นเองภายในไม่กี่นาที/);
  assert.doesNotMatch(matrix, /ต้องเข้าสู่ระบบใหม่/, "old text says the role holders are signed out");
});

console.log(`\n${n} checks passed`);
