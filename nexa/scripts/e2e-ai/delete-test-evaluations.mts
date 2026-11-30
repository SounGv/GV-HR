/* eslint-disable @typescript-eslint/no-explicit-any -- one-off maintenance script */
// One-off: removes (soft delete: sets deletedAt, nothing is erased) the test evaluation data the owner pointed at on 30 Nov 2026,
// so the real Favpo clone does not sit on top of it:
//   - every live round (the two Favpo-import rounds of September and October and the three November test rounds),
//   - the two test forms shown on the overview ("แบบประเมินใหม่" and "แบบประเมิน 2026 New (สเกล 1-5)") with every version of their lineage.
// Stops (writes nothing) if something else would be affected: a live recurring setup or a live round template that uses those forms.
//
//   dry   (default)  does everything in ONE transaction, reads the result back, then throws the transaction away.
//   apply            the same writes, committed.
// Run:  node scripts/e2e-ai/build.mjs delete-test-evaluations && node --env-file=.env.local .tmp-e2e/delete-test-evaluations.cjs [dry|apply]
import assert from "node:assert/strict";
import { prisma as real } from "@real/prisma";

const COMPANY = "00000000-0000-0000-0000-000000000001";
const MODE = process.argv[2] === "apply" ? "apply" : "dry";
class Rollback extends Error {}

const FORM_NAMES = ["แบบประเมินใหม่", "แบบประเมิน 2026 New (สเกล 1-5)"];

(async () => {
  const snapshot = async () => ({
    rounds: await real.appraisalRound.count({ where: { deletedAt: null } }),
    forms: await real.appraisalForm.count({ where: { deletedAt: null } }),
    participants: await real.appraisalParticipant.count(),
    assignments: await real.appraisalAssignment.count(),
    notifications: await real.notification.count(),
    audit: await real.auditLog.count(),
  });
  const before = await snapshot();
  const report: Record<string, any> = {};

  const body = async (tx: any) => {
    const rounds = await tx.appraisalRound.findMany({
      where: { companyId: COMPANY, deletedAt: null },
      select: { id: true, name: true, status: true, isTemplate: true, recurrenceId: true, _count: { select: { participants: true } } },
      orderBy: { startDate: "asc" },
    });
    const live = rounds.filter((r: any) => !r.isTemplate);
    const templates = rounds.filter((r: any) => r.isTemplate);

    const named = await tx.appraisalForm.findMany({ where: { companyId: COMPANY, deletedAt: null, name: { in: FORM_NAMES } }, select: { lineageId: true } });
    const lineages = [...new Set(named.map((f: any) => f.lineageId))];
    const forms = await tx.appraisalForm.findMany({
      where: { companyId: COMPANY, deletedAt: null, lineageId: { in: lineages as string[] } },
      select: { id: true, name: true, version: true, status: true, _count: { select: { rounds: true, recurrences: true } } },
      orderBy: [{ name: "asc" }, { version: "asc" }],
    });
    const formIds = forms.map((f: any) => f.id);

    const recurrences = await tx.appraisalRecurrence.findMany({ where: { companyId: COMPANY, deletedAt: null }, select: { id: true, name: true, enabled: true, formId: true } });
    const allLiveForms = await tx.appraisalForm.findMany({ where: { companyId: COMPANY, deletedAt: null }, select: { name: true, version: true, status: true } });

    report.live_rounds = live.map((r: any) => ({ name: r.name, status: r.status, people: r._count.participants }));
    report.live_templates = templates.map((r: any) => ({ name: r.name }));
    report.target_forms = forms.map((f: any) => ({ name: f.name, version: f.version, status: f.status, rounds: f._count.rounds }));
    report.live_recurrences = recurrences.map((r: any) => ({ name: r.name, enabled: r.enabled, usesTargetForm: formIds.includes(r.formId) }));
    report.live_forms_before = allLiveForms.length;
    report.live_forms_that_stay = allLiveForms.filter((f: any) => !forms.some((x: any) => x.name === f.name && x.version === f.version)).map((f: any) => `${f.name} v${f.version} ${f.status}`);

    // Nothing outside the pointed-at set may be touched.
    assert.equal(live.length, 5, `expected the 5 rounds on the overview, found ${live.length}`);
    assert.equal(templates.length, 0, "a live round template exists: it was not pointed at, stop and ask");
    assert.equal(recurrences.filter((r: any) => formIds.includes(r.formId)).length, 0, "a recurring setup uses one of the test forms: stop and ask");
    assert.ok(forms.length >= 2, "the two test forms were not found");

    const now = new Date();
    for (const r of live) {
      await tx.appraisalRound.update({ where: { id: r.id }, data: { deletedAt: now } });
      await tx.auditLog.create({ data: { companyId: COMPANY, action: "appraisal_round.delete_test_data", entity: "AppraisalRound", entityId: r.id, after: { name: r.name, deletedAt: now.toISOString(), reason: "test and earlier Favpo import data removed before the Y2026 clone" } as any } });
    }
    for (const f of forms) {
      await tx.appraisalForm.update({ where: { id: f.id }, data: { deletedAt: now } });
      await tx.auditLog.create({ data: { companyId: COMPANY, action: "appraisal_form.delete_test_data", entity: "AppraisalForm", entityId: f.id, after: { name: f.name, version: f.version, deletedAt: now.toISOString() } as any } });
    }

    // read back
    assert.equal(await tx.appraisalRound.count({ where: { companyId: COMPANY, deletedAt: null } }), 0, "a round is still live");
    assert.equal(await tx.appraisalForm.count({ where: { companyId: COMPANY, deletedAt: null, id: { in: formIds } } }), 0, "a test form is still live");
    assert.equal(await tx.appraisalParticipant.count(), before.participants, "participants changed");
    assert.equal(await tx.appraisalAssignment.count(), before.assignments, "sheets changed");
    assert.equal(await tx.notification.count(), before.notifications, "someone was notified");
    report.read_back = { live_rounds_after: 0, test_forms_live_after: 0, participants_unchanged: true, sheets_unchanged: true, notifications_unchanged: true, audit_rows_added: live.length + forms.length };
    if (MODE === "dry") throw new Rollback();
  };

  try {
    await real.$transaction(body, { timeout: 120_000, maxWait: 30_000 });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  const after = await snapshot();
  const clean = JSON.stringify(before) === JSON.stringify(after);
  console.log(JSON.stringify({ mode: MODE, ...report, database_unchanged_after_dry_run: MODE === "dry" ? clean : null, counts_before: before, counts_after: after }, null, 1));
  await real.$disconnect();
  process.exit(MODE === "dry" ? (clean ? 0 : 1) : 0);
})().catch((e) => { console.error(String(e?.message ?? e)); process.exit(2); });
