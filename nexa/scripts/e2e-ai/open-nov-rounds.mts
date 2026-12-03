/* eslint-disable @typescript-eslint/no-explicit-any -- one-off run */
// Opens the two November 2569 draft rounds (created from Favpo's pairs on 3 Dec 2026) through the app's own openRound, in-app notice only.
// Refuses unless both are still drafts with LINE off. Run only after the owner has said yes.
// Run:  node scripts/e2e-ai/build.mjs open-nov-rounds && node --env-file=.env.local .tmp-e2e/open-nov-rounds.cjs
import assert from "node:assert/strict";
import { prisma as real } from "@real/prisma";
import { openRound } from "@/features/appraisal-round/service";

const COMPANY = "00000000-0000-0000-0000-000000000001";
const IDS = ["0ccd352d-2cca-462f-ac73-4ce2046a12a5", "07ea1b28-26e2-4816-8bed-72fc024df5bd"];

(async () => {
  const rounds = await real.appraisalRound.findMany({ where: { id: { in: IDS }, companyId: COMPANY, deletedAt: null }, select: { id: true, name: true, status: true, notifyLine: true, createdById: true } });
  assert.equal(rounds.length, 2, "both rounds must exist");
  for (const r of rounds) {
    assert.equal(r.status, "DRAFT", `${r.name} is not a draft`);
    assert.equal(r.notifyLine, false, `${r.name} has LINE on`);
  }
  const notesBefore = await real.notification.count();
  const session = { sub: rounds[0]!.createdById, companyId: COMPANY, email: null, username: "hr.nov", roles: [], perms: ["campaign:update", "campaign:manage", "campaign:read"] } as any;
  for (const id of IDS) {
    const res: any = await openRound(COMPANY, session, id);
    const name = rounds.find((r) => r.id === id)!.name;
    const after = await real.appraisalRound.findUnique({ where: { id }, select: { status: true, notifiedAt: true } });
    const assignments = await real.appraisalAssignment.count({ where: { participant: { roundId: id } } });
    const unnotified = await real.appraisalAssignment.count({ where: { participant: { roundId: id }, notifiedAt: null } });
    console.log(JSON.stringify({ name, mode: res.mode, sent: res.sent, status: after?.status, assignments, unnotified }));
  }
  console.log(JSON.stringify({ notifications_added: (await real.notification.count()) - notesBefore }));
  await real.$disconnect();
})().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(2); });
