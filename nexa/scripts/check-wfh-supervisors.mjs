// Owner-approved fixes of 5 Dec 2026: WFH needs the off-site permission (D2), the หัวหน้างาน page warns about
// supervisors who cannot approve (A2), and HR can start a team for a new supervisor there (A7).
// Run: node scripts/check-wfh-supervisors.mjs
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

check("D2 the server refuses WFH clock-in without attendance:offsite", () => {
  const svc = read("src/features/attendance/service.ts");
  const fn = /export async function clockIn\([\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.ok(fn, "clockIn is gone");
  const guard = /if \(isWfh && !qrVerified && !can\(session\.perms, "attendance:offsite"\)\) \{[\s\S]{0,400}?new AppError\(\s*"FORBIDDEN",\s*403,[\s\S]{0,300}?offsite: true, permitted: false/.exec(fn);
  assert.ok(guard, "WFH skips the clock-in area for everyone again; it must need attendance:offsite and fail like off-site");
  assert.ok(fn.indexOf(guard[0]) < fn.indexOf("const geo ="), "the WFH permission check must run before the geofence is skipped");
});

check("D2 the WFH switch shows only to people with attendance:offsite", () => {
  const card = read("src/features/attendance/clock-card.tsx");
  assert.match(card, /export function ClockCard\(\{ canWfh = false \}/, "ClockCard must take canWfh, default off");
  assert.match(card, /\{canWfh && !isLoading && !hasIn && !hasOut && \(/, "the สำนักงาน / WFH switch is shown without the permission");
  assert.match(card, /workMode: canWfh \? mode : "ONSITE"/, "a stale WFH mode could still be sent without the permission");
  const page = read("src/app/(app)/attendance/page.tsx");
  assert.match(page, /<ClockCard canWfh=\{can\(user\.permissions, "attendance:offsite"\)\} \/>/, "the attendance page no longer passes the permission");
});

check("D2 the phone check-in card can start WFH the same way", () => {
  const mobile = read("src/components/mobile/mobile-checkin-card.tsx");
  assert.match(mobile, /const canWfh = can\("attendance:offsite"\)/, "phone WFH must use the same permission");
  assert.match(mobile, /\{canWfh && !isLoading && !hasIn && !hasOut && !isError && \(/, "the phone สำนักงาน / WFH switch must stay behind the permission");
  assert.match(mobile, /skipCapture=\{flowMode === "in" \? effectiveWfh : isWfh\}/, "phone clock-in as WFH must skip photo/GPS; clock-out follows the stored day");
});

check("A2 approverState is computed with the routing rule and sent to HR only", () => {
  const route = read("src/app/api/org/options/route.ts");
  assert.match(route, /if \(can\(session\.perms, "employee:update"\)\) \{/, "approverState must be computed only for employee:update");
  assert.match(route, /managerLoginCanDecide\(user, key\)/, "use the same test as approval routing");
  assert.match(
    route,
    /APPROVE_KEYS = \["leave:approve", "overtime:approve", "attendance:approve"\]/,
    "a supervisor decides leave, OT and time corrections; missing any of them is no_role",
  );
  assert.match(route, /APPROVE_KEYS\.every\(/, "every kind must be decidable for ok");
  assert.match(route, /!user \|\| user\.deletedAt \|\| user\.status === "DISABLED"[\s\S]{0,40}"no_login"/, "a deleted or disabled login must count as no login");
  assert.match(route, /approvalDelegatedToHr: true/, "the delegation flag must be loaded");
  assert.match(route, /e\.approvalDelegatedToHr\s*\?\s*"delegated"/, "a supervisor who handed approvals to HR is delegated, not ok");
  assert.match(route, /\.\.\.\(approver \? \{ approverState:/, "people outside HR must get no approverState field at all");
  const routing = read("src/features/notification/approval-routing.ts");
  assert.match(routing, /export function managerLoginCanDecide\(/, "managerLoginCanDecide must stay exported and shared");
  const types = read("src/features/employee/types.ts");
  assert.match(types, /approverState\?: ApproverState;/);
  assert.match(types, /export type ApproverState = "ok" \| "no_login" \| "no_role" \| "delegated";/);
});

check("A2 a supervisor who handed approvals to HR shows an info chip, banner and hint", () => {
  const ui = read("src/features/employee/approver-state.tsx");
  assert.match(ui, /APPROVER_DELEGATED_LABEL = "ให้ HR อนุมัติแทน"/);
  assert.match(ui, /<StatusChip\s+tone="info"/, "delegated is a choice, not a problem: info tone");
  assert.match(ui, /<Info /, "the info chip needs an icon as well as the word");
  assert.equal((ui.match(/state === "delegated"/g) ?? []).length, 3, "chip, banner and hint must each handle delegated");
  assert.match(ui, /ปิด ให้ฝ่ายบุคคลอนุมัติแทน ที่หน้าข้อมูลพนักงาน/, "the banner must say how to undo it");
  const form = read("src/features/employee/employee-form.tsx");
  assert.match(form, /ให้ฝ่ายบุคคลอนุมัติแทน/, "the banner names the switch on the employee form");
});

check("A2 chips, banner and form hint are on screen", () => {
  const ui = read("src/features/employee/approver-state.tsx");
  assert.match(ui, /no_login: "ยังไม่มีบัญชีเข้าใช้งาน"/);
  assert.match(ui, /no_role: "ยังไม่มีบทบาทหัวหน้า"/);
  assert.match(ui, /<StatusChip\s+tone="warning"/, "the chip must use the shared StatusChip in the warning tone");
  assert.match(ui, /<TriangleAlert/, "status needs an icon as well as the word");
  assert.match(ui, /คำขอของลูกทีมจะไปที่ HR แทน/, "the banner must say where the team's requests go");
  assert.match(ui, /HR จะสร้างบัญชีให้ที่หน้าข้อมูลพนักงาน/);
  assert.match(ui, /ผู้ดูแลระบบจะเพิ่มบทบาท หัวหน้า/);
  const view = read("src/features/employee/supervisors-view.tsx");
  assert.match(view, /<ApproverChip state=\{p\.approverState\}/, "the left list lost its warning chip");
  assert.match(view, /\{supervisor && <ApproverBanner state=\{supervisor\.approverState\}/, "the banner above the team is gone");
  const form = read("src/features/employee/employee-form.tsx");
  assert.match(form, /hint=\{chosenManager && <ApproverHint state=\{chosenManager\.approverState\}/, "the หัวหน้างาน field lost its hint");
});

check("A7 ตั้งหัวหน้าคนใหม่ is offered only to people who can edit", () => {
  const view = read("src/features/employee/supervisors-view.tsx");
  assert.match(view, /\{canEdit && \(\s*<Button[^>]*onClick=\{\(\) => setNewOpen\(true\)\}>\s*<Plus[^>]*\/> ตั้งหัวหน้าคนใหม่/, "the button must sit behind canEdit");
  assert.equal((view.match(/setNewOpen\(true\)/g) ?? []).length, 1, "only the canEdit button may open the dialog");
  assert.match(view, /\.filter\(\(p\) => !teamOf\.has\(p\.id\)\)/, "the dialog must offer only people who are not yet supervisors");
  assert.match(view, /setPicked\(newPick\);/, "choosing must select the person on the right without saving");
  const pick = /onClick=\{\(\) => \{\s*setPicked\(newPick\);[\s\S]*?\}\}/.exec(view)?.[0] ?? "";
  assert.doesNotMatch(pick, /apply\(|updateEmployee/, "choosing a new supervisor must not save anything");
});

console.log(`\n${n} checks passed`);
