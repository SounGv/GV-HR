/* eslint-disable @typescript-eslint/no-explicit-any -- one-off check */
// Checks unscheduleRound and sendInvitations against the real database inside ONE transaction that is always thrown away.
// Nothing is kept and nobody is messaged: the only round it sends for has no unsent assignment.
// Run: node scripts/e2e-ai/build.mjs check-unschedule && node --env-file=.env.local .tmp-e2e/check-unschedule.cjs
import assert from "node:assert/strict";
import { prisma as real } from "@real/prisma";
import { createRound, sendInvitations, unscheduleRound } from "@/features/appraisal-round/service";

const g = globalThis as any;
const COMPANY = "00000000-0000-0000-0000-000000000001";
class Rollback extends Error {}

(async () => {
  const snapshot = async () => ({
    rounds: await real.appraisalRound.count(),
    participants: await real.appraisalParticipant.count(),
    assignments: await real.appraisalAssignment.count(),
    notifications: await real.notification.count(),
    audit: await real.auditLog.count(),
  });
  const before = await snapshot();
  const results: string[] = [];
  const ok = (name: string) => results.push(`ok  ${name}`);

  const body = async (tx: any) => {
    g.__tx = tx;
    const user = await tx.user.findFirst({ where: { companyId: COMPANY }, select: { id: true } });
    const [a, b] = await tx.employee.findMany({ where: { companyId: COMPANY, deletedAt: null, status: "ACTIVE" }, select: { id: true }, take: 2 });
    const session = { sub: user.id, companyId: COMPANY, email: null, username: "check", roles: [], perms: ["campaign:update", "campaign:manage"] } as any;
    const round = await createRound(COMPANY, session, "ตรวจยกเลิกการตั้งเวลา (ย้อนกลับ)");
    const p = await tx.appraisalParticipant.create({ data: { roundId: round.id, employeeId: a.id }, select: { id: true } });
    // One assignment whose invitation already went out, so a send finds nothing to send.
    await tx.appraisalAssignment.create({ data: { participantId: p.id, raterEmployeeId: b.id, raterType: "MANAGER", notifiedAt: new Date() } });
    const status = async () => (await tx.appraisalRound.findUnique({ where: { id: round.id }, select: { status: true, formSnapshot: true, openedAt: true } }));
    const scheduled = () => tx.appraisalRound.update({ where: { id: round.id }, data: { status: "SCHEDULED", openedAt: new Date(), formSnapshot: { defaultFormId: "x", forms: {} } } });
    const assignments = () => tx.appraisalAssignment.count({ where: { participantId: p.id } });

    // 1. A scheduled round goes back to a draft; its assignments and frozen forms are cleared.
    await scheduled();
    await unscheduleRound(COMPANY, session, round.id);
    const s1 = await status();
    assert.equal(s1.status, "DRAFT");
    assert.equal(s1.formSnapshot, null);
    assert.equal(s1.openedAt, null);
    assert.equal(await assignments(), 0);
    ok("unschedule: SCHEDULED to DRAFT, assignments and snapshot cleared");

    // 2. The sender opens the round between the check and the claim: unscheduling stops and deletes nothing.
    await scheduled();
    await tx.appraisalAssignment.create({ data: { participantId: p.id, raterEmployeeId: b.id, raterType: "MANAGER", notifiedAt: new Date() } });
    const rounds = tx.appraisalRound;
    g.__tx = new Proxy(tx, {
      get(t, prop) {
        if (prop !== "appraisalRound") return t[prop];
        return new Proxy(rounds, {
          get(r, k) {
            if (k !== "findFirst") return typeof r[k] === "function" ? r[k].bind(r) : r[k];
            return async (args: any) => {
              const found = await r.findFirst(args);
              await r.update({ where: { id: round.id }, data: { status: "OPEN" } }); // the sender claims it right after the read
              return found;
            };
          },
        });
      },
    });
    await assert.rejects(() => unscheduleRound(COMPANY, session, round.id), /เริ่มส่งข้อความแล้ว/);
    g.__tx = tx;
    assert.equal((await status()).status, "OPEN");
    assert.equal(await assignments(), 1);
    ok("unschedule: loses the race to the sender, stops, keeps the sent assignment");

    // 3. A send for a round that is a draft again (HR unscheduled it first) does nothing.
    await tx.appraisalRound.update({ where: { id: round.id }, data: { status: "DRAFT" } });
    assert.deepEqual(await sendInvitations(COMPANY, round.id), { sent: 0, failed: 0 });
    assert.equal((await status()).status, "DRAFT");
    ok("send: a draft is left alone");

    // 4. A send for a scheduled round claims it (SCHEDULED to OPEN) first; with nothing unsent, nobody is messaged.
    await scheduled();
    const notesBefore = await tx.notification.count();
    assert.deepEqual(await sendInvitations(COMPANY, round.id), { sent: 0, failed: 0 });
    assert.equal((await status()).status, "OPEN");
    assert.equal(await tx.notification.count(), notesBefore);
    ok("send: a scheduled round is claimed to OPEN, nobody messaged");

    // 5. Once open, unscheduling is refused.
    await assert.rejects(() => unscheduleRound(COMPANY, session, round.id), /ยกเลิกการตั้งเวลาได้เฉพาะ/);
    ok("unschedule: refused for an OPEN round");

    g.__tx = undefined;
    throw new Rollback();
  };
  try {
    await real.$transaction(body, { timeout: 120_000, maxWait: 30_000 });
  } catch (e) {
    g.__tx = undefined;
    if (!(e instanceof Rollback)) throw e;
  }
  const after = await snapshot();
  console.log(results.join("\n"));
  const clean = JSON.stringify(before) === JSON.stringify(after);
  console.log(JSON.stringify({ database_unchanged: clean, before, after }));
  await real.$disconnect();
  process.exit(clean ? 0 : 1);
})().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(2); });
