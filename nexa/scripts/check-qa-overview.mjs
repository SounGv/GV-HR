// Fixes from the QA overview (5 Dec 2026). Each check names the trap it guards so it cannot come back unnoticed.
// Run: node --experimental-strip-types --no-warnings scripts/check-qa-overview.mjs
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

check("1 meeting times without an offset are read as Bangkok time, not UTC", () => {
  const src = read("src/features/meeting/schema.ts");
  const re = /export function asBangkokDateTime[\s\S]*?\n}\n/.exec(src)?.[0];
  assert.ok(re, "asBangkokDateTime is gone: 10:00 would be saved as 17:00 Thai time again");
  assert.match(re, /\+07:00/, "the offset added must be +07:00");
  assert.match(src, /startAt: bangkokDateTime\(/, "startAt must go through asBangkokDateTime");
  assert.match(src, /endAt: bangkokDateTime\(/, "endAt must go through asBangkokDateTime");
  // Behaviour of the same rule: offset-less gets +07:00, Z or an offset stays as sent.
  const pattern = /\^\\d\{4\}-\\d\{2\}-\\d\{2\}T\\d\{2\}:\\d\{2\}[^/]*\$/.exec(re)?.[0];
  assert.ok(pattern, "the offset-less pattern changed; update this check");
  const rx = new RegExp(pattern);
  const fix = (v) => (rx.test(v) ? `${v}+07:00` : v);
  assert.equal(new Date(fix("2026-12-05T10:00")).toISOString(), "2026-12-05T03:00:00.000Z");
  assert.equal(fix("2026-12-05T10:00:00Z"), "2026-12-05T10:00:00Z");
  assert.equal(fix("2026-12-05T10:00+07:00"), "2026-12-05T10:00+07:00");
});

check("2 the report list hides types with the same table the API checks", () => {
  const view = read("src/features/report/report-view.tsx");
  assert.match(view, /import \{ REPORT_TYPE_PERMISSION \} from "\.\/permissions"/, "report-view must use REPORT_TYPE_PERMISSION");
  assert.match(view, /REPORT_TYPE_PERMISSION\[t\]/);
  assert.doesNotMatch(view, /can\("payroll:read"\)/, "payroll:read lets managers pick สรุปเงินเดือน and get 403");
});

check("5 คำขอของฉันที่รออนุมัติ opens the person's own requests, not /workflows", () => {
  const links = read("src/features/dashboard/approval-links.ts");
  assert.match(links, /MY_REQUESTS_HREF = "\/requests"/);
  const page = read("src/app/(app)/dashboard/page.tsx");
  assert.match(page, /label="คำขอของฉันที่รออนุมัติ"[^\n]*href=\{MY_REQUESTS_HREF\}/);
  const center = read("src/features/dashboard/action-center.tsx");
  assert.doesNotMatch(center, /href="\/workflows"[^\n]*\n[^\n]*คำขอของฉัน/, "my own requests link to /workflows again");
  assert.equal((center.match(/href=\{MY_REQUESTS_HREF\}/g) ?? []).length, 2);
});

check("5b home approval tiles open the decide queue, not team history", () => {
  const center = read("src/features/dashboard/action-center.tsx");
  assert.match(center, /key: "leave"[^\n]*href: "\/leave\?view=approvals"/);
  assert.match(center, /key: "correction"[^\n]*href: "\/attendance\/corrections\?tab=approvals"/);
  assert.match(center, /key: "overtime"[^\n]*href: "\/overtime\?view=overview"/);
  const leavePage = read("src/app/(app)/leave/page.tsx");
  assert.match(leavePage, /view === "approvals"/);
  assert.match(leavePage, /defaultTab="approvals"/);
});

check("6 editing a calendar event can clear the end date and the description", () => {
  const src = read("src/features/calendar/schema.ts");
  const upd = /export const eventUpdateSchema[\s\S]*?\n}\);/.exec(src)?.[0] ?? "";
  assert.ok(upd, "eventUpdateSchema is gone");
  assert.match(src, /const clearedToNull = \(v: unknown\) => \(typeof v === "string" && v\.trim\(\) === "" \? null : v\)/, "an emptied (or blank) box must become null on edit");
  assert.match(upd, /description: z\.preprocess\(clearedToNull,[^\n]*nullable\(\)/, "a cleared description must reach the service as null");
  assert.match(upd, /endDate: z\.preprocess\(clearedToNull,[^\n]*nullable\(\)/, "a cleared end date must reach the service as null");
  const svc = read("src/features/calendar/service.ts");
  assert.match(svc, /input\.description !== undefined \? \{ description: input\.description \}/);
  assert.match(svc, /input\.endDate !== undefined \? \{ endDate: input\.endDate \?\? null \}/);
});

check("7 the general expense form does not offer ค่ารักษาพยาบาล (it has no hospital field)", () => {
  const src = read("src/features/expense/expense-form-page.tsx");
  const list = /const GENERAL_CATEGORIES = \[[\s\S]*?\]/.exec(src)?.[0] ?? "";
  assert.ok(list, "GENERAL_CATEGORIES is gone");
  assert.doesNotMatch(list, /"medical"/);
  assert.doesNotMatch(src, /EXPENSE_CATEGORIES\.map\(/, "the select lists every category, medical included");
  assert.match(src, /\/benefits\/medical\/new/, "the hint to the medical claim form is gone");
});

check("8 approver queues for expenses and loans leave out the approver's own items", () => {
  for (const p of ["src/features/expense/service.ts", "src/features/company-loan/service.ts"]) {
    const src = read(p);
    const fn = /export async function list(Expenses|Loans)\([\s\S]*?\n}\n/.exec(src)?.[0] ?? "";
    assert.ok(fn, `${p}: list function is gone`);
    assert.match(fn, /query\.scope === "team" && session\.employeeId \? \{ NOT: \{ employeeId: session\.employeeId \} \}/, `${p}: own items are back in the approval queue (approve answers 403)`);
    assert.match(fn, /\.\.\.notMine,/);
  }
});

console.log(`\n${n} checks passed`);
