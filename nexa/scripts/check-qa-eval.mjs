// Fixes from the evaluation QA pass (5 Dec 2026). Each check names the trap it guards. Scores are never worked out
// differently here: these only stop stale results from going out and stop small rater groups leaking to non-HR viewers.
// Run: node --experimental-strip-types scripts/check-qa-eval.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isStale, staleMessage } from "../src/features/appraisal-round/result-freshness.ts";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const fnBody = (src, name) => new RegExp(`export async function ${name}\\b[\\s\\S]*?\\n}\\n`).exec(src)?.[0] ?? "";
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

const t = (iso) => new Date(iso);
const row = (o) => ({ resultStatus: "CALCULATED", calculatedAt: t("2026-12-01T10:00:00Z"), adjustedAt: null, imported: false, submittedAt: [], ...o });

check("1 a result calculated before the last answers came in is stale", () => {
  const run = t("2026-12-01T09:59:00Z");
  assert.equal(isStale(row({ submittedAt: [t("2026-12-01T09:00:00Z")] }), run, ["CALCULATED"]), false, "answers before the calculation are in the result");
  assert.equal(isStale(row({ submittedAt: [t("2026-12-01T09:00:00Z"), t("2026-12-02T08:00:00Z")] }), run, ["CALCULATED"]), true, "an answer after the calculation is missing");
  assert.equal(isStale(row({ submittedAt: [t("2026-12-02T08:00:00Z")], adjustedAt: t("2026-12-01T11:00:00Z") }), run, ["CALCULATED"]), false, "HR-adjusted results are kept by calculate, so they cannot be held here");
  assert.equal(isStale(row({ submittedAt: [t("2026-12-02T08:00:00Z")], imported: true }), run, ["CALCULATED"]), false, "Favpo imports are never recalculated");
  assert.equal(isStale(row({ resultStatus: "APPROVED", submittedAt: [t("2026-12-02T08:00:00Z")] }), run, ["APPROVED"]), false, "approved results were checked at approval and calculate skips them, so holding one would block publishing for good");
  assert.equal(isStale(row({ resultStatus: "PUBLISHED", submittedAt: [t("2026-12-02T08:00:00Z")] }), run, ["CALCULATED"]), false, "only the results about to go out are checked");
});

check("1 a person still ยังไม่คำนวณ with a sent sheet would silently drop out", () => {
  const nc = (submittedAt) => row({ resultStatus: "NOT_CALCULATED", calculatedAt: null, submittedAt });
  const run = t("2026-12-01T10:00:00Z");
  assert.equal(isStale(nc([]), run, ["CALCULATED"]), false, "no answers: nothing to calculate");
  assert.equal(isStale(nc([t("2026-12-01T09:00:00Z")]), run, ["CALCULATED"]), false, "answered before the last run and still no score (no rated answers): recalculating changes nothing");
  assert.equal(isStale(nc([t("2026-12-01T11:00:00Z")]), run, ["CALCULATED"]), true, "answered after the last run");
  assert.equal(isStale(nc([t("2026-12-01T09:00:00Z")]), null, ["CALCULATED"]), true, "never calculated at all");
  const msg = staleMessage(["ก", "ข", "ค", "ง"], "ประกาศผล");
  assert.match(msg, /กด คำนวณผล อีกครั้ง แล้วจึงประกาศผล/);
  assert.match(msg, /และอีก 1 คน/);
  assert.doesNotMatch(msg, /[–—]|เรียบร้อย/);
});

check("1 approving and publishing refuse stale results; calculate records when it started", () => {
  const svc = read("src/features/appraisal-round/results-service.ts");
  assert.match(fnBody(svc, "approveResults"), /await assertResultsFresh\(companyId, roundId, participantIds, \["CALCULATED"\]/, "approve no longer checks for answers sent after the calculation");
  assert.match(fnBody(svc, "publishResults"), /await assertResultsFresh\(companyId, roundId, participantIds, \[from\]/, "publish no longer checks for answers sent after the calculation");
  const calc = fnBody(svc, "calculateRound");
  assert.match(calc, /startedAt: startedAt\.toISOString\(\)/, "the calculate audit entry must carry when the run started");
  assert.doesNotMatch(fnBody(svc, "approveResults") + fnBody(svc, "publishResults"), /calculateRound\(/, "approve/publish must not recalculate on their own");
});

check("2 non-HR viewers get nothing of a peer/subordinate group under ANON_MIN raters", () => {
  const svc = read("src/features/appraisal-round/service.ts");
  const fn = fnBody(svc, "getParticipantResult");
  assert.ok(fn, "getParticipantResult is gone");
  assert.match(fn, /const isHr = can\(session\.perms, "campaign:update"\)/);
  assert.match(fn, /summary: textsHeld \? \[\] :/, "a held group still sends per-question scores, averages or counts");
  assert.match(fn, /all\.filter\(\(x\) => !holdsBackTexts\(x\.raterType, x\.raters, isHr\)\)/, "result.types still shows small peer/subordinate groups to non-HR viewers");
  assert.match(fn, /shown\.length === all\.length \? shown : \[\]/, "with a group held back, the other groups' percent and weight give it away by subtraction: send no split at all");
  const ui = read("src/features/appraisal-round/round-tracking.tsx");
  assert.match(ui, /g\.textsHeld \? \(/, "the page must say the group is held instead of showing an empty list");
});

check("4 publishing a new form version moves draft rounds and their per-person forms to it", () => {
  const svc = read("src/features/appraisal-form/service.ts");
  const fn = fnBody(svc, "publishForm");
  assert.ok(fn, "publishForm is gone");
  assert.match(fn, /\$transaction\(async \(tx\)/, "the move must happen in the same transaction as the archive");
  assert.match(fn, /status: "DRAFT" as const/, "only DRAFT rounds may move");
  assert.match(fn, /tx\.appraisalRound\.updateMany\(\{\s*where: \{ \.\.\.draftRound, formId: \{ in: earlier \} \}/);
  assert.match(fn, /tx\.appraisalParticipant\.updateMany\(\{\s*where: \{ formId: \{ in: earlier \}, round: draftRound \}/);
  assert.doesNotMatch(fn, /status: \{ in: \["DRAFT", "OPEN"|status: "OPEN"/, "open or closed rounds keep the version they were sent with");
});

check("6 the hub shows รอบอัตโนมัติ and รายงานประเมิน only to campaign:update", () => {
  const ui = read("src/features/appraisal-round/overview-view.tsx");
  assert.match(ui, /const isHr = can\("campaign:update"\)/);
  assert.match(ui, /\.\.\.\(isHr \? \[\{ href: "\/appraisal\/recurring"/);
  assert.match(ui, /\.\.\.\(isHr \? \[\{ href: "\/appraisal\/report"/);
  for (const p of ["src/app/(app)/appraisal/recurring/page.tsx", "src/app/(app)/appraisal/report/page.tsx"]) {
    assert.match(read(p), /requirePagePermission\("campaign:update"\)/, `${p} changed its permission; update the hub to match`);
  }
});

console.log(`\n${n} checks passed`);
