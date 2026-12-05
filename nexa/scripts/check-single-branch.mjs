// Single-branch mode (owner, 5 Dec 2026: "บริษัทมีสาขาเดียว คำว่าสาขาไม่ได้ใช้ ตัดออกเลยก็ได้"). While the company has at most
// one branch, nobody sees the word สาขา or a branch choice; with two or more everything shows as before. The branch record
// stays (geofence, QR), so a new employee must still get it and an edit must never drop it.
// Run: node --experimental-strip-types scripts/check-single-branch.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isSingleBranch, onlyBranchId, withoutBranchOnlyItems } from "../src/lib/branch-mode.ts";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
/** Source without whole-line comments, so a note about the old wording does not count as wording on screen. */
const code = (p) => read(p).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).join("\n");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("the rule: at most one branch is single-branch mode, and only exactly one branch is filled in for new people", () => {
  assert.equal(isSingleBranch(0), true);
  assert.equal(isSingleBranch(1), true);
  assert.equal(isSingleBranch(2), false, "a second branch must bring every branch choice back");
  assert.equal(onlyBranchId([{ id: "hq" }]), "hq");
  assert.equal(onlyBranchId([]), null);
  assert.equal(onlyBranchId([{ id: "a" }, { id: "b" }]), null, "with two branches nobody is given one by default");
  assert.equal(onlyBranchId(undefined), null);
  const groups = [{ label: "ตั้งค่าระบบ", items: [{ href: "/company" }, { href: "/branches", multiBranchOnly: true }] }];
  assert.deepEqual(withoutBranchOnlyItems(groups, true)[0].items.map((i) => i.href), ["/company"]);
  assert.deepEqual(withoutBranchOnlyItems(groups, false)[0].items.map((i) => i.href), ["/company", "/branches"]);
});

check("the สาขา menu item is marked branch-only and every menu reads the filtered list", () => {
  const nav = read("src/config/navigation.ts");
  assert.match(nav, /href: "\/branches"[^\n]*multiBranchOnly: true/, "ตั้งค่าระบบ › สาขา is not marked multiBranchOnly");
  assert.match(nav, /export function navGroupsFor\(singleBranch: boolean\)[\s\S]{0,120}withoutBranchOnlyItems\(NAV_GROUPS, singleBranch\)/);
  for (const p of ["src/components/layout/app-sidebar.tsx", "src/components/layout/section-band.tsx", "src/features/services/services-grid-view.tsx"]) {
    const src = code(p);
    assert.match(src, /navGroupsFor\(singleBranch\)/, `${p} does not use navGroupsFor(singleBranch)`);
    assert.doesNotMatch(src, /\bNAV_GROUPS\b/, `${p} reads NAV_GROUPS directly, so สาขา would come back in single-branch mode`);
  }
  const layout = read("src/app/(app)/layout.tsx");
  assert.match(layout, /isSingleBranchCompany\(user\.companyId\)/, "the app layout no longer counts the branches");
  assert.match(layout, /<AuthProvider user=\{user\} singleBranch=\{singleBranch\}>/);
  const server = read("src/lib/branch-mode-server.ts");
  assert.match(server, /prisma\.branch\.count\(\{ where: \{ companyId, deletedAt: null \} \}\)/, "deleted branches must not count");
});

check("the employee form hides สาขา, fills the only branch on create and sends no branch on edit", () => {
  const src = read("src/features/employee/employee-form.tsx");
  assert.match(src, /const hideBranch = !orgOptions \|\| isSingleBranch\(orgOptions\.branches\.length\);/);
  assert.match(src, /\{!hideBranch && \(\s*<SelectField form=\{form\} name="branchId"/, "the สาขา field is shown in single-branch mode");
  const block = /if \(hideBranch\) \{[\s\S]*?\n    \}/.exec(src)?.[0] ?? "";
  assert.ok(block, "submit() no longer handles the hidden branch field");
  assert.match(block, /if \(employeeId\) delete cleaned\.branchId;/, "an edit would overwrite the stored branch (the 11 unlinked people would get one)");
  assert.match(block, /else cleaned\.branchId = onlyBranchId\(orgOptions\?\.branches\) \?\? undefined;/, "a new employee would get no branch, so no clock-in area");
});

check("import gives a new person the only branch but never touches an existing one", () => {
  const src = read("src/features/employee-import/service.ts");
  assert.match(src, /const soleBranchId = onlyBranchId\(branches\);/);
  const create = /const defaultBranch[\s\S]*?tx\.employee\.create\(\{[\s\S]*?\}\);/.exec(src)?.[0] ?? "";
  assert.match(create, /!branchId && soleBranchId \? \{ branchId: soleBranchId \} : \{\}/);
  assert.match(create, /\.\.\.defaultBranch/);
  const update = /tx\.employee\.update\(\{ where: \{ id: existingId \}, data: provided \}\)/;
  assert.match(src, update, "the update row must keep using `provided` only (no default branch)");
});

check("screens that list or filter by branch hide it in single-branch mode", () => {
  assert.match(read("src/app/(app)/employees/[id]/page.tsx"), /\{!singleBranch && <InfoRow label="สาขา"/);
  assert.match(read("src/features/profile/self-profile-form.tsx"), /\{!singleBranch && <ReadOnly label="สาขา"/);
  assert.match(read("src/features/report/report-view.tsx"), /\{!singleBranch && \(\s*<MultiSelectField label="สาขา"/);
  assert.match(read("src/features/employee/employee-table.tsx"), /singleBranch \? EXPORT_COLUMNS\.filter\(\(c\) => c\.key !== "branch"\)/);
  const imp = read("src/features/employee-import/import-center.tsx");
  assert.match(imp, /\.\.\.\(singleBranch \? \[\] : \["สาขา"\]\)/, "the template advertises a สาขา column again");
  assert.match(imp, /\{singleBranch \? "" : "สาขา "\}ศูนย์ต้นทุน/, "the column help names สาขา again");
});

check("clock-in screens, messages and the guide say สำนักงาน, not สาขา, for the workplace", () => {
  for (const p of [
    "src/features/attendance/clock-card.tsx",
    "src/features/attendance/service.ts",
    "src/components/mobile/mobile-checkin-card.tsx",
    "src/components/mobile/mobile-checkin-flow.tsx",
    "src/components/mobile/mobile-attendance-detail-dialog.tsx",
    "src/features/geofence/geofence-settings.tsx",
    "src/app/(app)/attendance/settings/page.tsx",
  ]) {
    const src = code(p);
    assert.doesNotMatch(src, /ห่างสาขา|จากสาขา|ไม่ระบุสาขา|ของสาขา|ที่สาขา|สาขานี้|สาขาอื่น/, `${p} still tells people about สาขา`);
  }
  assert.doesNotMatch(code("src/features/help/guide-content.ts"), /สาขา/, "the in-app guide still mentions สาขา");
});

console.log(`\n${n} checks passed`);
