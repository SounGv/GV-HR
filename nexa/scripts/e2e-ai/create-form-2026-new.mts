/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles stand in for Next */
// Creates, through the app's own services, the working form "แบบประเมิน 2026 New (สเกล 1-3)" exactly as Favpo has it
// (one rating question with the five examples, scale 1-3 with labels ปรับปรุง / พอใช้ / ดี, and a free suggestion box), published,
// so a round can be opened with it. Rounds are not created and nobody is notified.
//
//   dry   (default)  everything inside ONE transaction, read back, then thrown away.
//   apply            the same, committed. Run only after the owner has said yes.
// Run:  node scripts/e2e-ai/build.mjs create-form-2026-new && node --env-file=.env.local .tmp-e2e/create-form-2026-new.cjs [dry|apply]
import assert from "node:assert/strict";
import { prisma as real } from "@real/prisma";
import { createForm, getForm, publishForm, updateForm } from "@/features/appraisal-form/service";

const g = globalThis as any;
const COMPANY = "00000000-0000-0000-0000-000000000001";
const MODE = process.argv[2] === "apply" ? "apply" : "dry";
class Rollback extends Error {}

const FORM_NAME = "แบบประเมิน 2026 New (สเกล 1-3)";
const EXAMPLES = "ตัวอย่าง เช่น 1.ผลงาน – ปริมาณ, คุณภาพ, ตรงเวลา 2.ความรู้/ทักษะ – ความเชี่ยวชาญในงาน, การเรียนรู้ใหม่ 3.พฤติกรรมการทำงาน – วินัย, ความรับผิดชอบ, ความคิดริเริ่ม 4.การทำงานร่วมกับผู้อื่น – การสื่อสาร, ทีมเวิร์ก 5.ทัศนคติ – จริยธรรม, การรับฟังความเห็น";

(async () => {
  const snapshot = async () => ({
    forms: await real.appraisalForm.count(),
    formsLive: await real.appraisalForm.count({ where: { deletedAt: null } }),
    questions: await real.appraisalQuestion.count(),
    rounds: await real.appraisalRound.count(),
    assignments: await real.appraisalAssignment.count(),
    notifications: await real.notification.count(),
    audit: await real.auditLog.count(),
  });
  const before = await snapshot();
  assert.equal(await real.appraisalForm.count({ where: { companyId: COMPANY, deletedAt: null, name: FORM_NAME } }), 0, "the form already exists");
  const out: any = {};

  const body = async (tx: any) => {
    g.__tx = tx;
    const actor = (await tx.user.findFirst({ where: { companyId: COMPANY }, select: { id: true } }))!.id;
    const session = { sub: actor, companyId: COMPANY, email: null, username: "hr.form", roles: [], perms: ["campaign:update", "campaign:manage", "campaign:read", "appraisal-form:update"] } as any;
    const created = await createForm(COMPANY, session, { name: FORM_NAME, description: "ฟอร์มที่ Favpo ใช้ในรอบประเมินปี 2569 สเกล 1-3: คะแนนประสิทธิภาพการทำงานหนึ่งข้อ และช่องข้อเสนอแนะเพื่อติชมและปรับปรุง" });
    await updateForm(COMPANY, session, created.id, {
      ratingMax: 3,
      ratingLabels: [{ score: 1, label: "ปรับปรุง" }, { score: 2, label: "พอใช้" }, { score: 3, label: "ดี" }],
      noteAtLowest: false,
      questions: [
        { text: "ประเมินประสิทธิภาพการทำงาน", helpText: EXAMPLES, answerType: "RATING", weight: 1, required: true, visibleTo: [] },
        { text: "ข้อเสนอแนะเพื่อติชมและปรับปรุง", helpText: null, answerType: "PARAGRAPH", weight: 0, required: false, visibleTo: [] },
      ],
    } as any);
    await publishForm(COMPANY, session, created.id);
    out.id = created.id;
    const f: any = await getForm(COMPANY, created.id);
    out.form = { name: f.name, version: f.version, status: f.status, ratingMax: f.ratingMax, labels: f.ratingLabels, questions: f.questions.map((q: any) => [q.answerType, q.weight, q.required, q.text.slice(0, 30)]) };
    assert.equal(f.status, "PUBLISHED");
    assert.equal(f.ratingMax, 3);
    assert.deepEqual(f.questions.map((q: any) => q.answerType), ["RATING", "PARAGRAPH"]);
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
  console.log(JSON.stringify({ mode: MODE, to_insert: { forms: 1, questions: 2 }, to_update: 0, skipped: 0, ...out, database_unchanged_after_dry_run: MODE === "dry" ? clean : "n/a", counts_before: before, counts_after: after }, null, 1));
  await real.$disconnect();
  process.exit(MODE === "dry" && !clean ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
