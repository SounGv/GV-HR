/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles stand in for Next */
// Creates, through the app's own services, the two November 2569 rounds as Favpo has them set up (2-4 Dec 2026), as DRAFTS:
//   "หัวหน้าประเมินลูกน้อง" (Favpo round 2327) and "ลูกน้องประเมินหัวหน้า" (Favpo round 2328), the published form
//   "แบบประเมิน 2026 New (สเกล 1-3)", the people rated and Favpo's "who rates whom" list as the round's rater pairs
//   (on top of the org-chart matching, so the round holds exactly Favpo's list). Nothing is opened, nobody is notified,
//   LINE and reminders are off. HR opens a round from the rounds page when the day comes.
//
//   dry   (default)  everything inside ONE transaction, checked with the app's own readers, then thrown away.
//   apply            the same, committed. Run only after the owner has said yes.
// Run:  node scripts/e2e-ai/build.mjs create-nov-rounds && node --env-file=.env.local .tmp-e2e/create-nov-rounds.cjs <nov-pairs.json> [dry|apply]
// Input: {"names":[...], "down":"rateeIdx,raterIdx;...", "up":"..."}  (indexes are base 36 into names; the Favpo page's own lists)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prisma as real } from "@real/prisma";
import { createRound, getRound, updateRound } from "@/features/appraisal-round/service";
import { matchRaters, type RaterType } from "@/features/appraisal-round/rules";

const g = globalThis as any;
const COMPANY = "00000000-0000-0000-0000-000000000001";
const MODE = process.argv[3] === "apply" ? "apply" : "dry";
class Rollback extends Error {}

const FORM_NAME = "แบบประเมิน 2026 New (สเกล 1-3)";
const START = "2026-12-02";
const END = "2026-12-04";
const ROUNDS = {
  down: { name: "พฤศจิกายน 2569 หัวหน้าประเมินลูกน้อง", raterType: "MANAGER" as RaterType },
  up: { name: "พฤศจิกายน 2569 ลูกน้องประเมินหัวหน้า", raterType: "SUBORDINATE" as RaterType },
};
type Key = keyof typeof ROUNDS;
const norm = (s: string) => s.replace(/[\s​ ]+/g, "");

(async () => {
  const input = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as { names: string[]; down: string; up: string };
  const raw = (key: Key) =>
    input[key].split(";").filter(Boolean).map((x) => {
      const [a, b] = x.split(",");
      return { ratee: input.names[parseInt(a!, 36)]!, rater: input.names[parseInt(b!, 36)]! };
    });

  const emps = await real.employee.findMany({ where: { companyId: COMPANY, deletedAt: null }, select: { id: true, firstName: true, lastName: true, nickname: true, managerId: true, status: true } });
  const find = (name: string) => {
    let c = emps.filter((e) => norm(`${e.firstName}${e.lastName ?? ""}`) === norm(name));
    if (c.length === 0) c = emps.filter((e) => norm(e.firstName) === norm(name) || (e.nickname && norm(e.nickname) === norm(name) && !e.lastName));
    return c;
  };
  const people = emps.map((e) => ({ id: e.id, managerId: e.managerId, active: e.status === "ACTIVE" }));

  const skipped: string[] = [];
  const want = {} as Record<Key, { participantId: string; raterId: string; raterType: RaterType }[]>;
  for (const key of ["down", "up"] as Key[]) {
    const seen = new Set<string>();
    want[key] = [];
    for (const r of raw(key)) {
      const a = find(r.ratee);
      const b = find(r.rater);
      if (a.length !== 1 || b.length !== 1) { skipped.push(`${key}: ${r.rater} -> ${r.ratee}`); continue; }
      if (a[0]!.status !== "ACTIVE" || b[0]!.status !== "ACTIVE") { skipped.push(`${key}: ${r.rater} -> ${r.ratee} (ไม่ได้ทำงานแล้ว)`); continue; }
      const k = `${a[0]!.id}|${b[0]!.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      want[key].push({ participantId: a[0]!.id, raterId: b[0]!.id, raterType: ROUNDS[key].raterType });
    }
  }

  const snapshot = async () => ({
    forms: await real.appraisalForm.count(),
    rounds: await real.appraisalRound.count(),
    participants: await real.appraisalParticipant.count(),
    assignments: await real.appraisalAssignment.count(),
    notifications: await real.notification.count(),
    audit: await real.auditLog.count(),
  });
  const before = await snapshot();
  assert.equal(await real.appraisalRound.count({ where: { companyId: COMPANY, deletedAt: null, name: { in: [ROUNDS.down.name, ROUNDS.up.name] } } }), 0, "the November rounds already exist");
  const form = await real.appraisalForm.findFirst({ where: { companyId: COMPANY, deletedAt: null, name: FORM_NAME, status: "PUBLISHED" }, select: { id: true } });
  assert.ok(form, "the published form is missing");

  const checks: { name: string; ok: boolean; err?: string }[] = [];
  const t = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); checks.push({ name, ok: true }); } catch (e: any) { checks.push({ name, ok: false, err: String(e?.message ?? e).split("\n").slice(0, 4).join(" | ") }); }
  };
  const out: any = { rounds: {} };

  const body = async (tx: any) => {
    g.__tx = tx;
    const actor = (await tx.user.findFirst({ where: { companyId: COMPANY }, select: { id: true } }))!.id;
    const session = { sub: actor, companyId: COMPANY, email: null, username: "hr.nov", roles: [], perms: ["campaign:update", "campaign:manage", "campaign:read", "appraisal-form:update"] } as any;

    for (const key of ["down", "up"] as Key[]) {
      const round = await createRound(COMPANY, session, ROUNDS[key].name);
      const participantIds = [...new Set(want[key].map((p) => p.participantId))];
      const orgMatches = matchRaters(participantIds, people, [ROUNDS[key].raterType]).matches;
      const wantKeys = new Set(want[key].map((m) => `${m.participantId}|${m.raterId}|${m.raterType}`));
      const orgKeys = new Set(orgMatches.map((m) => `${m.participantId}|${m.raterId}|${m.raterType}`));
      const add = want[key].filter((m) => !orgKeys.has(`${m.participantId}|${m.raterId}|${m.raterType}`));
      const remove = orgMatches.filter((m) => !wantKeys.has(`${m.participantId}|${m.raterId}|${m.raterType}`));
      await updateRound(COMPANY, session, round.id, {
        formId: form!.id,
        raterTypes: [ROUNDS[key].raterType],
        perspectiveWeights: { [ROUNDS[key].raterType]: 100 },
        startDate: START,
        endDate: END,
        participantIds,
        remind: false,
        notifyLine: false,
        raterPairs: { add, remove },
      } as any);
      out.rounds[key] = { id: round.id, name: ROUNDS[key].name, participants: participantIds.length, wanted_pairs: want[key].length, org_matched: orgMatches.length, added_by_hand: add.length, removed_by_hand: remove.length };
    }

    for (const key of ["down", "up"] as Key[]) {
      await t(`${key}: a draft with Favpo's dates and form, matching equal to the Favpo list exactly`, async () => {
        const r: any = await getRound(COMPANY, out.rounds[key].id);
        assert.equal(r.status, "DRAFT");
        const row = await tx.appraisalRound.findUnique({ where: { id: out.rounds[key].id }, select: { formId: true, startDate: true, endDate: true, remind: true, notifyLine: true, openedAt: true, notifiedAt: true } });
        assert.equal(row.formId, form!.id);
        assert.equal(row.startDate.toISOString().slice(0, 10), START);
        assert.equal(row.endDate.toISOString().slice(0, 10), END);
        assert.equal(row.remind, false);
        assert.equal(row.notifyLine, false);
        assert.equal(row.openedAt, null);
        assert.equal(row.notifiedAt, null);
        const got = new Set<string>();
        for (const rw of r.rows ?? r.matching?.rows ?? []) for (const m of rw.raters) got.add(`${rw.employeeId}|${m.id}|${m.type}`);
        const wantSet = new Set(want[key].map((m) => `${m.participantId}|${m.raterId}|${m.raterType}`));
        const missing = [...wantSet].filter((k) => !got.has(k));
        out.rounds[key].missing_pairs = missing.length;
        out.rounds[key].exceptions = r.matching.exceptions.length;
        assert.deepEqual(missing, [], "pairs the round does not hold");
        for (const k of got) assert.ok(wantSet.has(k), `extra pair ${k}`);
        assert.equal(r.matching.assignmentCount, wantSet.size, `assignments ${r.matching.assignmentCount} vs wanted ${wantSet.size}`);
      });
    }
    await t("nothing is opened, no sheet exists and nobody is notified", async () => {
      assert.equal(await tx.appraisalAssignment.count(), before.assignments);
      assert.equal(await tx.notification.count(), before.notifications);
      assert.equal(await tx.appraisalRound.count({ where: { name: { in: [ROUNDS.down.name, ROUNDS.up.name] }, status: { not: "DRAFT" } } }), 0);
    });
    g.__tx = undefined;
    if (MODE === "dry") throw new Rollback();
  };

  try {
    await real.$transaction(body, { timeout: 240_000, maxWait: 30_000 });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  const after = await snapshot();
  const clean = JSON.stringify(before) === JSON.stringify(after);
  const rowsIn = raw("down").length + raw("up").length;
  const pairs = want.down.length + want.up.length;
  console.log(JSON.stringify({
    mode: MODE, rows_in: rowsIn, matched: pairs,
    to_insert: { rounds: 2, participants: (out.rounds.down?.participants ?? 0) + (out.rounds.up?.participants ?? 0), pairs },
    to_update: 0, skipped: skipped.length, skipped_rows: skipped, null_count: 0, duplicate_count: rowsIn - skipped.length - pairs,
    rounds: out.rounds, database_unchanged_after_dry_run: MODE === "dry" ? clean : "n/a", counts_before: before, counts_after: after,
  }, null, 1));
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}${c.err ? "\n      " + c.err : ""}`);
  await real.$disconnect();
  process.exit(checks.every((c) => c.ok) && (MODE === "apply" || clean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
