/* eslint-disable @typescript-eslint/no-explicit-any -- one-off run */
// Makes the working form "แบบประเมิน 2026 New" score 1-5 like Favpo (project 467 now uses 1-5, no half points), through the
// app's own services: new version of the 1-3 form, scale 5 with Favpo's names (ปรับปรุง/พอใช้/ปานกลาง/ดี/ดีมาก), same
// questions, published (the 1-3 version is archived). Open rounds keep their own frozen copy; no round or notice is touched.
//
//   dry   (default)  everything inside ONE transaction, read back, then thrown away.
//   apply            the same, committed. Run only after the owner has said yes.
// Run:  node scripts/e2e-ai/build.mjs form-2026-new-scale5 && node --env-file=.env.local .tmp-e2e/form-2026-new-scale5.cjs [dry|apply]
import assert from "node:assert/strict";
import { prisma as real } from "@real/prisma";
import { createNewVersion, getForm, publishForm, updateForm } from "@/features/appraisal-form/service";

const g = globalThis as any;
const COMPANY = "00000000-0000-0000-0000-000000000001";
const SOURCE = "5e91e6f0-73a4-40b6-986a-63d487355c57";
const MODE = process.argv[2] === "apply" ? "apply" : "dry";
const LABELS = [
  { score: 1, label: "ปรับปรุง" },
  { score: 2, label: "พอใช้" },
  { score: 3, label: "ปานกลาง" },
  { score: 4, label: "ดี" },
  { score: 5, label: "ดีมาก" },
];
class Rollback extends Error {}

(async () => {
  const snapshot = async () => ({
    forms: await real.appraisalForm.count(),
    questions: await real.appraisalQuestion.count(),
    rounds: await real.appraisalRound.count(),
    assignments: await real.appraisalAssignment.count(),
    notifications: await real.notification.count(),
    audit: await real.auditLog.count(),
  });
  const before = await snapshot();
  const src: any = await getForm(COMPANY, SOURCE);
  assert.equal(src.status, "PUBLISHED", "source is not the published 1-3 form");
  assert.equal(src.ratingMax, 3);
  const out: any = { source: { name: src.name, version: src.version, status: src.status, ratingMax: src.ratingMax } };

  const body = async (tx: any) => {
    g.__tx = tx;
    const actor = (await tx.user.findFirst({ where: { companyId: COMPANY }, select: { id: true } }))!.id;
    const session = { sub: actor, companyId: COMPANY, email: null, username: "hr.form", roles: [], perms: ["campaign:update", "campaign:manage", "campaign:read", "appraisal-form:update"] } as any;
    const v = await createNewVersion(COMPANY, session, SOURCE);
    await updateForm(COMPANY, session, v.id, {
      name: src.name.replace("(สเกล 1-3)", "(สเกล 1-5)"),
      description: String(src.description ?? "").replace("สเกล 1-3", "สเกล 1-5"),
      ratingMax: 5,
      ratingLabels: LABELS,
    } as any);
    await publishForm(COMPANY, session, v.id);
    const f: any = await getForm(COMPANY, v.id);
    const old: any = await tx.appraisalForm.findUnique({ where: { id: SOURCE }, select: { status: true } });
    out.new = { id: v.id, name: f.name, version: f.version, status: f.status, ratingMax: f.ratingMax, labels: (f.ratingLabels ?? []).map((l: any) => `${l.score} ${l.label}`).join(", "), description: f.description,
      questions: f.questions.map((q: any) => [q.answerType, q.weight, q.required, q.text.slice(0, 30), q.levelDescriptions ? "levels" : "-"]) };
    out.old_status_after = old.status;
    assert.equal(f.status, "PUBLISHED");
    assert.equal(f.ratingMax, 5);
    assert.deepEqual((f.ratingLabels ?? []).map((l: any) => [l.score, l.label]), LABELS.map((l) => [l.score, l.label]));
    assert.deepEqual(f.questions.map((q: any) => [q.answerType, q.text, q.helpText, q.weight]), src.questions.map((q: any) => [q.answerType, q.text, q.helpText, q.weight]), "questions changed");
    assert.equal(old.status, "ARCHIVED");
    assert.equal(await tx.appraisalRound.count(), before.rounds, "no round was created");
    assert.equal(await tx.notification.count(), before.notifications, "no one was notified");
    g.__tx = undefined;
    if (MODE === "dry") throw new Rollback();
  };
  try {
    await real.$transaction(body, { timeout: 120_000, maxWait: 30_000 });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  const after = await snapshot();
  const clean = JSON.stringify(before) === JSON.stringify(after);
  console.log(JSON.stringify({ mode: MODE, rows_in: 1, matched: 1, to_insert: { forms: 1, questions: src.questions.length }, to_update: { archive_old_version: 1 }, skipped: 0, null_count: 0, duplicate_count: 0, ...out, database_unchanged_after_dry_run: MODE === "dry" ? clean : "n/a", counts_before: before, counts_after: after }, null, 1));
  await real.$disconnect();
  process.exit(MODE === "dry" && !clean ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
