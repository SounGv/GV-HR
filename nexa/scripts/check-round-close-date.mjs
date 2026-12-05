// The round end date now means something (owner decision D6, 5 Dec 2026). Each check names the trap it guards:
// before this, raters could keep saving answers after the end day, and HR could open a round whose end day was already over.
// Owner rule (5 Dec 2026): HR closes rounds by hand, nothing closes a round without HR. So the daily job must not close
// rounds (the live November rounds would have closed with no way back), and HR can move the end day of an open round
// ("เลื่อนวันปิดรอบ") to let raters answer again.
// Run: node --experimental-strip-types --no-warnings scripts/check-round-close-date.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { endPassed, raterRoundStatus, roundChecks } from "../src/features/appraisal-round/rules.ts";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
/** The body of one top-level function in a source file, up to the closing brace at column 0. */
const fnBody = (src, name) => {
  const m = new RegExp(`(?:export )?async function ${name}\\([\\s\\S]*?\\n}\\n`).exec(src);
  assert.ok(m, `${name} is gone`);
  return m[0];
};

check("the end day itself still takes answers; the day after does not", () => {
  assert.equal(endPassed("2026-12-04", "2026-12-04"), false);
  assert.equal(endPassed("2026-12-04", "2026-12-05"), true);
  assert.equal(endPassed("2026-12-31", "2027-01-01"), true, "across a year end");
  assert.equal(endPassed(null, "2026-12-05"), false, "a round with no end day never passes it");
});

check("a rater sees an OPEN round past its end day as closed; other statuses are left alone", () => {
  assert.equal(raterRoundStatus("OPEN", "2026-12-04", "2026-12-05"), "CLOSED");
  assert.equal(raterRoundStatus("OPEN", "2026-12-04", "2026-12-04"), "OPEN");
  assert.equal(raterRoundStatus("OPEN", null, "2026-12-05"), "OPEN");
  assert.equal(raterRoundStatus("CLOSED", "2026-12-10", "2026-12-05"), "CLOSED");
  assert.equal(raterRoundStatus("SCHEDULED", "2026-12-01", "2026-12-05"), "SCHEDULED");
});

check("a round whose end day is over cannot open, and the wizard says why", () => {
  const ready = { formPublished: true, participantCount: 3, raterTypes: ["MANAGER"], weights: {}, withoutRater: 0, startIso: "2026-12-01", endIso: "2026-12-04" };
  assert.ok(roundChecks(ready).every((c) => c.ok), "without today the old checks are unchanged");
  assert.ok(roundChecks({ ...ready, todayIso: "2026-12-04" }).every((c) => c.ok), "opening on the end day itself is fine");
  const failed = roundChecks({ ...ready, todayIso: "2026-12-05" }).filter((c) => !c.ok);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].key, "schedule", "the item links back to the dates step");
  assert.equal(failed[0].why, "วันปิดรอบผ่านไปแล้ว เลื่อนวันปิดก่อนเปิดรอบ");
  assert.match(roundChecks({ ...ready, endIso: "2026-11-30", todayIso: "2026-12-05" }).find((c) => !c.ok).why, /ก่อนวันเปิด/, "end before start keeps its own reason");
});

const svc = read("src/features/appraisal-round/service.ts");

check("the round detail checks the end day against today (Bangkok) for a draft, so openRound refuses it too", () => {
  const body = fnBody(svc, "loadRoundDetail");
  assert.match(body, /round\.status === "DRAFT" \? \{ todayIso: iso\(bangkokParts\(\)\.dateUTC\) \}/);
  assert.match(fnBody(svc, "openRound"), /detail\.checks\.filter\(\(c\) => !c\.ok\)/, "openRound must refuse on any failed check");
});

check("a rater's save or submit after the end day is refused with the agreed words", () => {
  const body = fnBody(svc, "saveMyAnswers");
  assert.match(body, /endPassed\(endIso, iso\(bangkokParts\(\)\.dateUTC\)\)/);
  assert.match(body, /รอบนี้ปิดรับคำตอบแล้ว \(วันปิดรอบ \$\{fmtDay\(endIso\)\}\) ติดต่อ HR ถ้าต้องส่งเพิ่ม/);
  assert.ok(body.indexOf("endPassed") < body.indexOf("prisma.appraisalAssignment.updateMany"), "the check must come before the write");
});

check("HR's กรอกแทน is not held to the end day, only to the round being OPEN", () => {
  const res = read("src/features/appraisal-round/results-service.ts");
  const body = fnBody(res, "saveAssignmentAsHr");
  assert.doesNotMatch(body, /endPassed|endDate/, "HR could no longer collect late paper answers");
  assert.match(body, /status !== "OPEN"/);
});

check("the rater list and form use the rater status, so the badge drops rounds past their end day", () => {
  assert.match(fnBody(svc, "listMyAssignments"), /roundStatus: raterRoundStatus\(/);
  assert.match(fnBody(svc, "getMyAssignment"), /roundStatus: raterRoundStatus\(/);
  assert.match(read("src/features/appraisal-round/hooks.ts"), /t\.roundStatus === "OPEN"/, "the badge counts OPEN tasks only");
});

check("the daily job never closes a round (owner rule: HR closes rounds), and skips invitations for ended rounds", () => {
  const body = fnBody(svc, "runRoundJobs");
  assert.doesNotMatch(body, /status: "CLOSED"|closeRound|closedAt/, "the cron closed a round: live rounds past their end day would close with no way back");
  assert.doesNotMatch(body, /Promise\.all/, "the pool has one connection");
  assert.doesNotMatch(body, /calculateRound|approveResults|publishResults|computeScores/, "the daily job must not calculate or publish");
  // A scheduled round past its end, or an open one with raters never invited, would invite people to a round they cannot answer.
  assert.match(body, /for \(const r of missed\) \{\n\s*if \(ended\(r\.endDate\)\) continue;/);
  assert.match(body, /for \(const r of due\) \{[\s\S]*?if \(ended\(r\.endDate\)\)/);
  assert.doesNotMatch(read("src/app/api/cron/appraisal-rounds/route.ts"), /closeRound/);
});

check("only the ปิดรอบ button closes a round, and it writes its audit row with the person who pressed it", () => {
  const body = fnBody(svc, "closeRound");
  assert.match(body, /status: "CLOSED"/);
  assert.match(body, /action: "appraisal_round\.close"/);
  assert.match(body, /actorUserId: session\.sub/);
  assert.match(read("src/app/api/appraisal-rounds/[id]/close/route.ts"), /requirePermission\("campaign:update"\)/);
  const closers = [...svc.matchAll(/status: "CLOSED"/g)].length;
  assert.equal(closers, 1, "a second place in service.ts sets a round CLOSED");
});

check("HR can move the end day of an OPEN or SCHEDULED round, with checks and an audit row before/after", () => {
  const body = fnBody(svc, "changeRoundEndDate");
  assert.match(body, /round\.status !== "OPEN" && round\.status !== "SCHEDULED"/, "closed and draft rounds are refused");
  assert.match(body, /deletedAt: null/);
  assert.match(body, /endIso < startIso/, "the new end must not be before the start");
  assert.match(body, /endIso < todayIso/, "a day already over would only lock answers again");
  assert.match(body, /todayIso = iso\(bangkokParts\(\)\.dateUTC\)/, "today is the Bangkok date");
  assert.match(body, /status: \{ in: \["OPEN", "SCHEDULED"\] \}/, "the write is guarded, so a round closed meanwhile stays closed");
  assert.match(body, /action: "appraisal_round\.end_date"/);
  assert.match(body, /before: \{ endIso: beforeIso \}/);
  assert.match(body, /after: \{ endIso \}/);
  const route = read("src/app/api/appraisal-rounds/[id]/end-date/route.ts");
  assert.match(route, /export async function PATCH/);
  assert.match(route, /requirePermission\("campaign:update"\)/);
  assert.match(route, /endDateSchema\.parse/);
  // Moving the end day past today makes the round open again for raters (the rule HR relies on).
  assert.equal(raterRoundStatus("OPEN", "2026-12-12", "2026-12-05"), "OPEN");
});

const { endDateSchema } = await import("../src/features/appraisal-round/schema.ts");
check("the end-date body takes a real calendar day only", () => {
  assert.ok(endDateSchema.safeParse({ endDate: "2026-12-12" }).success);
  assert.ok(!endDateSchema.safeParse({ endDate: "2026-02-30" }).success);
  assert.ok(!endDateSchema.safeParse({ endDate: "12/12/2026" }).success);
  assert.ok(!endDateSchema.safeParse({}).success);
});

check("the round page has เลื่อนวันปิดรอบ next to ปิดรอบ, with the agreed toast, and refreshes rounds and tasks", () => {
  const page = read("src/features/appraisal-round/round-wizard.tsx");
  assert.match(page, />เลื่อนวันปิดรอบ</);
  assert.match(page, /`เลื่อนวันปิดรอบเป็น \$\{fmtDay\(res\.data\.endIso\)\} แล้ว`/);
  const hooks = read("src/features/appraisal-round/hooks.ts");
  const hook = /export function useChangeRoundEndDate[\s\S]*?\n}\n/.exec(hooks)?.[0] ?? "";
  assert.match(hook, /appraisalRoundKeys\.all/);
  assert.match(hook, /appraisalRoundKeys\.tasks/);
});

check("the form says ปิดรับคำตอบ only once the end day is over; a round HR closed early says ปิดแล้ว", () => {
  const form = read("src/features/appraisal-round/task-form.tsx");
  assert.match(
    form,
    /!onBehalfOf && task\.endIso && endPassed\(task\.endIso, todayBangkok\(\)\)\s*\? `รอบนี้ปิดรับคำตอบแล้ว \(วันปิดรอบ \$\{fmtDay\(task\.endIso\)\}\) ติดต่อ HR ถ้าต้องส่งเพิ่ม`\s*: "รอบนี้ปิดแล้ว ส่งผลเพิ่มไม่ได้"/,
  );
  assert.match(form, /timeZone: "Asia\/Bangkok"/);
});

console.log(`\n${n} checks passed`);
