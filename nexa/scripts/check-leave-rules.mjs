// Leave rules the owner approved on 5 Dec 2026, with made-up numbers only.
// D1: an employee cancels their own approved leave only before it starts; HR may cancel any approved leave.
// D3: the new-year setup covers everyone still employed, not only people with a row in the old year; rows from the
//     default are annual only, for people who worked the whole old year, and only when there is something to carry.
// Run: node --experimental-strip-types scripts/check-leave-rules.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { leaveCancelProblem, LEAVE_STARTED_MESSAGE, NOT_OWN_MESSAGE } from "../src/features/leave/cancel-rule.ts";
import { NOT_CONFIGURED_MESSAGE, planPerson, serviceInYear } from "../src/features/leave/year-rollover.ts";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

// ---------- D1 cancelling leave ----------
const today = new Date(Date.UTC(2026, 11, 5)); // 5 Dec 2026 in Bangkok, as UTC midnight
const day = (d) => new Date(Date.UTC(2026, 11, d));
const cancel = (over) => leaveCancelProblem({ status: "APPROVED", startDate: day(6), todayBangkok: today, isOwn: true, isHr: false, ...over });

check("D1 own pending leave can be cancelled any time, even one that started months ago", () => {
  assert.equal(cancel({ status: "PENDING", startDate: new Date(Date.UTC(2026, 5, 1)) }), null);
  assert.equal(cancel({ status: "PENDING", startDate: today }), null);
});
check("D1 own approved leave can be cancelled only while it starts after today (Bangkok)", () => {
  assert.equal(cancel({ startDate: day(6) }), null, "tomorrow");
  assert.equal(cancel({ startDate: today }), LEAVE_STARTED_MESSAGE, "starts today: already started");
  assert.equal(cancel({ startDate: day(1) }), LEAVE_STARTED_MESSAGE, "last week");
  assert.equal(cancel({ startDate: new Date(Date.UTC(2026, 7, 3)) }), LEAVE_STARTED_MESSAGE, "months back");
  assert.equal(cancel({ startDate: "2026-12-06T00:00:00.000Z" }), null, "the ISO string the screens get works the same");
  assert.equal(cancel({ startDate: "2026-12-05T00:00:00.000Z" }), LEAVE_STARTED_MESSAGE);
});
check("D1 HR may cancel any approved leave, their own or someone else's, started or not", () => {
  assert.equal(cancel({ startDate: day(1), isOwn: false, isHr: true }), null);
  assert.equal(cancel({ startDate: day(1), isOwn: true, isHr: true }), null);
});
check("D1 nobody cancels someone else's request without leave:approve, and HR rejects (not cancels) others' pending ones", () => {
  assert.equal(cancel({ isOwn: false }), NOT_OWN_MESSAGE);
  assert.equal(cancel({ status: "PENDING", isOwn: false, isHr: true }), NOT_OWN_MESSAGE);
});
check("D1 decided or cancelled requests cannot be cancelled", () => {
  for (const status of ["REJECTED", "CANCELLED"]) assert.ok(cancel({ status, isHr: true }));
});
check("D1 the server, the desktop list and the phone list all use the same rule", () => {
  const svc = read("src/features/leave/service.ts");
  const fn = /export async function cancelLeave[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.ok(fn, "cancelLeave is gone");
  assert.match(fn, /leaveCancelProblem\(/, "the server no longer checks the start date");
  assert.match(fn, /todayBangkok: bangkokParts\(\)\.dateUTC/, "today must be the Bangkok date");
  assert.match(fn, /isHr: isHrLevel\(session\)/, "HR-level must come from leave:approve");
  assert.match(fn, /usedDays: \{ decrement: req\.days \}/, "cancelling approved leave must still give the days back");
  assert.doesNotMatch(fn, /requireEmployeeId\(session\)/, "an HR account must be able to cancel someone else's leave");
  for (const p of ["src/features/leave/leave-view.tsx", "src/components/mobile/mobile-requests-view.tsx"]) {
    const src = read(p);
    assert.match(src, /leaveCancelProblem\(/, `${p} shows ยกเลิก without the start-date rule`);
    assert.doesNotMatch(src, /r\.status === "PENDING" \|\| r\.status === "APPROVED"/, `${p} still shows ยกเลิก on every approved leave`);
  }
});
check("D1 HR can cancel someone else's approved leave from /leave/[id], and the route lets leave:approve in", () => {
  const page = read("src/app/(app)/leave/[id]/page.tsx");
  assert.match(page, /canHrCancel = request\.status === "APPROVED" && !isOwnRequest && isHrLevel/, "own leave follows the employee rule; HR-level = leave:approve");
  assert.match(page, /actions=\{[\s\S]*<LeaveHrCancelAction[\s\S]*show=\{canHrCancel\}/, "the action must sit in PageHeaderBar actions so it reaches the phone row");
  const action = read("src/features/leave/decide-actions.tsx");
  assert.match(action, /useCancelLeave\(\)/, "reuse the list's cancel mutation");
  assert.match(action, /ConfirmDialog/);
  assert.match(action, /ระบบจะแจ้งให้/, "the dialog must say the employee will be told");
  const shown = action.split("\n").filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join("\n"); // comments may use dashes
  assert.doesNotMatch(shown, /เรียบร้อย|[–—]/);
  const route = read("src/app/api/leave/[id]/cancel/route.ts");
  assert.match(route, /requireAnyPermission\(\["leave:create", "leave:approve"\]\)/, "an HR account without an employee record has no leave:create");
});

// ---------- D3 new-year setup ----------
const defaults = { days: { ANNUAL: 6, SICK: 30, PERSONAL: 3 }, hours: { SICK: 16, PERSONAL: 0 } };
const none = new Set();
const byType = (plan) => Object.fromEntries(plan.create.map((r) => [r.type, r]));

check("D3 a full-year person with no rows gets only an annual row: default + min(default, cap)", () => {
  const p = planPerson([], defaults, 5, none, "full");
  const t = byType(p);
  assert.deepEqual(Object.keys(t), ["ANNUAL"], "sick and personal are never made from the default (no row = the default)");
  assert.deepEqual([t.ANNUAL.carried, t.ANNUAL.totalDays, t.ANNUAL.fromDefault], [5, 11, true], "6 unused, cap 5: base 6 + 5");
  assert.equal(byType(planPerson([], defaults, 10, none, "full")).ANNUAL.carried, 6, "cap above the default carries the whole default");
});
check("D3 no carry means no row from the default (cap 0, or a default of 0)", () => {
  assert.equal(planPerson([], defaults, 0, none, "full").create.length, 0, "cap 0: the default alone needs no row");
  const zero = { ...defaults, days: { ...defaults.days, ANNUAL: 0 } };
  assert.equal(planPerson([], zero, 5, none, "full").create.length, 0);
});
check("D3 someone hired during or after the source year carries nothing from the default and gets no row", () => {
  const p = planPerson([], defaults, 5, none, "partial");
  assert.deepEqual([p.create.length, p.hiredDuringYear, p.hireDateUnknown], [0, 1, 0]);
});
check("D3 someone with no hire date is skipped and counted on their own", () => {
  const p = planPerson([], defaults, 5, none, "unknown");
  assert.deepEqual([p.create.length, p.hireDateUnknown, p.hiredDuringYear], [0, 1, 0]);
  assert.equal(planPerson([], defaults, 0, none, "unknown").hireDateUnknown, 0, "nothing to carry: nothing to report");
});
check("D3 the hire date decides the whole year: on or before 1 Jan of the source year", () => {
  assert.equal(serviceInYear(new Date(Date.UTC(2026, 0, 1)), 2026), "full");
  assert.equal(serviceInYear(new Date(Date.UTC(2019, 6, 15)), 2026), "full");
  assert.equal(serviceInYear(new Date(Date.UTC(2026, 0, 2)), 2026), "partial");
  assert.equal(serviceInYear(new Date(Date.UTC(2027, 0, 1)), 2026), "partial", "hired after the source year");
  assert.equal(serviceInYear(null, 2026), "unknown");
});
check("D3 real source rows roll over as before, whatever the hire date", () => {
  const prev = [
    { type: "SICK", totalDays: 30, usedDays: 4, totalHours: 8, carriedDays: 0 },
    { type: "ANNUAL", totalDays: 6, usedDays: 5, totalHours: 0, carriedDays: 0 },
  ];
  for (const s of ["full", "partial", "unknown"]) {
    const t = byType(planPerson(prev, defaults, 5, none, s));
    assert.deepEqual(Object.keys(t).sort(), ["ANNUAL", "SICK"], "no personal row from the default");
    assert.deepEqual([t.ANNUAL.carried, t.ANNUAL.totalDays, t.ANNUAL.fromDefault], [1, 7, false], "only what is left carries");
    assert.deepEqual([t.SICK.totalDays, t.SICK.totalHours, t.SICK.fromDefault], [30, 8, false], "a real row keeps its own hours");
  }
});
check("D3 a row that already exists in the new year is never overwritten and counts as already_exists", () => {
  const p = planPerson([{ type: "SICK", totalDays: 30, usedDays: 0, totalHours: 0 }], defaults, 5, new Set(["ANNUAL", "SICK"]), "full");
  assert.deepEqual([p.create.length, p.alreadyExists], [0, 2]);
  assert.equal(planPerson([], defaults, 5, new Set(["SICK"]), "full").alreadyExists, 0, "a type that would not be made is not counted");
});
check("D3 daily-wage staff with no annual row get no row (their quota is 0 either way); their real rows still roll over", () => {
  const p = planPerson([], null, 5, none, "full");
  assert.deepEqual([p.create.length, p.dailyNoRow], [0, 1]);
  const q = planPerson([{ type: "ANNUAL", totalDays: 6, usedDays: 0, totalHours: 0 }], null, 2, none, "full");
  assert.deepEqual([q.create.length, q.create[0].carried, q.dailyNoRow], [1, 2, 0]);
});
check("D3 create stays off until the company sets its own สิทธิ์ลาต่อปี, on the screen and on the server", () => {
  const svc = read("src/features/leave/year-service.ts");
  assert.match(svc, /export async function applyRollover[\s\S]*?if \(!report\.defaults\.configured\) throw BadRequest\(NOT_CONFIGURED_MESSAGE\)/);
  assert.match(svc, /serviceInYear\(e\.hireDate \? bangkokParts\(e\.hireDate\)\.dateUTC : null, fromYear\)/, "the hire date must be compared as a Bangkok date");
  const view = read("src/features/leave/year-setup-view.tsx");
  assert.match(view, /disabled=\{!fresh \|\| plan\.to_insert === 0 \|\| !plan\.defaults\.configured\}/);
  assert.match(view, /NOT_CONFIGURED_MESSAGE/);
  assert.match(view, /hire_date_unknown/, "the screen must show the people with no hire date");
  assert.match(NOT_CONFIGURED_MESSAGE, /ข้อมูลบริษัท/);
  assert.doesNotMatch(view + NOT_CONFIGURED_MESSAGE, /เรียบร้อย|[–—]/);
});
check("D3 preview and create share one plan over every ACTIVE/ON_LEAVE employee, with the count check kept", () => {
  const svc = read("src/features/leave/year-service.ts");
  assert.match(svc, /prisma\.employee\.findMany\(\{\s*where: \{ companyId, deletedAt: null, status: \{ in: \["ACTIVE", "ON_LEAVE"\] \} \}/, "the plan must start from employees, not from old-year rows");
  assert.match(svc, /planPerson\(/);
  assert.match(svc, /getCompanyLeaveQuota\(companyId\)/, "the default must be the one getBalancesFor uses");
  assert.match(svc, /compensationType === "DAILY" \? null : defaults/, "the daily-wage rule is missing");
  assert.match(svc, /export async function previewRollover[\s\S]*?plan\(companyId/);
  assert.match(svc, /export async function applyRollover[\s\S]*?await plan\(companyId[\s\S]*?report\.to_insert !== input\.expectedInsert/, "create must re-plan and refuse when the preview is stale");
  assert.match(svc, /skipDuplicates: true/, "create must never overwrite an existing row");
  assert.doesNotMatch(svc, /Promise\.all/, "Prisma pool limit 1: reads must run one after another");
});

console.log(`\n${n} checks passed`);
