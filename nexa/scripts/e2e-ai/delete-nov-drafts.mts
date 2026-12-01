/* eslint-disable @typescript-eslint/no-explicit-any -- one-off maintenance script */
// One-off: deletes (the app's own soft delete, DRAFT rounds only) the two November 2569 draft rounds made on 30 Nov 2026,
// because November is run in Favpo. Touches nothing else. Stops unless exactly those two live drafts exist with no sheets.
//   dry (default): everything in one rolled-back transaction.   apply: committed.
// Run:  node scripts/e2e-ai/build.mjs delete-nov-drafts && node --env-file=.env.local .tmp-e2e/delete-nov-drafts.cjs [dry|apply] <id of the user doing it, for the audit log>
import assert from "node:assert/strict";
import { prisma as real } from "@real/prisma";
import { deleteRound } from "@/features/appraisal-round/service";

const g = globalThis as any;
const COMPANY = "00000000-0000-0000-0000-000000000001";
const MODE = process.argv[2] === "apply" ? "apply" : "dry";
const ACTOR = process.argv[3];
class Rollback extends Error {}
const NAMES = ["พฤศจิกายน 2569 หัวหน้าประเมินลูกน้อง", "พฤศจิกายน 2569 ลูกน้องประเมินหัวหน้า"];

(async () => {
  const snapshot = async () => ({
    liveRounds: await real.appraisalRound.count({ where: { deletedAt: null } }),
    rounds: await real.appraisalRound.count(),
    participants: await real.appraisalParticipant.count(),
    assignments: await real.appraisalAssignment.count(),
    notifications: await real.notification.count(),
    audit: await real.auditLog.count(),
  });
  const before = await snapshot();
  const report: any = {};
  const body = async (tx: any) => {
    g.__tx = tx;
    const rounds = await tx.appraisalRound.findMany({ where: { companyId: COMPANY, deletedAt: null, name: { in: NAMES } }, select: { id: true, name: true, status: true, _count: { select: { participants: true } }, participants: { select: { _count: { select: { assignments: true } } } } } });
    report.targets = rounds.map((r: any) => ({ name: r.name, status: r.status, people: r._count.participants, sheets: r.participants.reduce((s: number, p: any) => s + p._count.assignments, 0) }));
    assert.equal(rounds.length, 2, "expected exactly the two November drafts");
    assert.ok(rounds.every((r: any) => r.status === "DRAFT" && r.participants.every((p: any) => p._count.assignments === 0)), "a round is open or has sheets");
    // The audit log names whoever did this, so it is a person you give, never "the first user found".
    assert.ok(ACTOR, "pass the id of the user doing this as the 2nd argument: [dry|apply] <user id>");
    const actor = (await tx.user.findFirst({ where: { id: ACTOR, companyId: COMPANY }, select: { id: true } }))?.id;
    assert.ok(actor, "that user id was not found in the company");
    const session = { sub: actor, companyId: COMPANY, email: null, username: "hr.nov", roles: [], perms: ["campaign:update", "campaign:manage"] } as any;
    for (const r of rounds) await deleteRound(COMPANY, session, r.id);
    assert.equal(await tx.appraisalRound.count({ where: { companyId: COMPANY, deletedAt: null, name: { in: NAMES } } }), 0, "a draft is still live");
    assert.equal(await tx.appraisalRound.count({ where: { companyId: COMPANY, deletedAt: null } }), before.liveRounds - 2, "other live rounds changed");
    assert.equal(await tx.notification.count(), before.notifications, "someone was notified");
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
  console.log(JSON.stringify({ mode: MODE, ...report, database_unchanged_after_dry_run: MODE === "dry" ? clean : "n/a", counts_before: before, counts_after: after }, null, 1));
  await real.$disconnect();
  process.exit(MODE === "dry" && !clean ? 1 : 0);
})().catch((e) => { console.error(String(e?.message ?? e)); process.exit(2); });
