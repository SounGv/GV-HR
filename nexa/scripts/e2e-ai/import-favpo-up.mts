/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles stand in for Next */
// Re-import of 4 rounds of this year's Favpo evaluation (project Y2026): June, July New, September and October, "subordinates rate the manager"
// (Favpo rounds 2150, 2195, 2247, 2269). The rounds made on 30 Nov were deleted for good on 15 Dec 2026 and are made again here from a fresh pull.
// It reuses the archived forms the first import made (it creates none). Adapted from import-favpo-y2026.mts, whose description follows.
// One-off clone of this year's Favpo evaluation (project Y2026, rounds January to October) into GV One, read in the owner's logged-in
// browser (view only) and saved as one JSON file: rounds, who was rated, who rated, each sheet's date and score, and the written comments.
//
//   dry   (default)  does everything inside ONE transaction, checks the result with the app's own services, then throws the
//                    transaction away. Nothing is kept. Prints the standard DryRun report.
//   apply            the same writes, committed. Run only after the owner has said yes to the DryRun report.
//
// Run:  node scripts/e2e-ai/build.mjs import-favpo-y2026 && node --env-file=.env.local .tmp-e2e/import-favpo-y2026.cjs <favpo-y2026.json> [dry|apply] [hide=<favpo round ids, comma separated>]
//
// What is written (nothing is notified, rounds stay CLOSED and hidden from staff because employeeSees is NEVER):
//   3 archived forms, each as Favpo had it:
//     form 1 (Jan, Feb, May) and form 2 (Jun, Jul original): 4 rating questions of 25% on the 1-3 scale, each with its own comment box
//     (form 2 shows them in another order, plus one feedback box); form 4 (Jul New, Sep, Oct): one rating question and one suggestion box.
//   one CLOSED round per Favpo round that has submitted sheets, with the dates Favpo had;
//   one participant per person rated (matched to exactly one employee by name) with the mean of every sheet's score as a percent
//     (same number Favpo shows; sheets of a rater that cannot be matched still count in the mean);
//   one SUBMITTED sheet per matched rater with the date Favpo shows and the written comments. Form 4 sheets also carry the 1-3 score
//     (it is exact: Favpo shows 33.33, 66.67 or 100). Forms 1 and 2 sheets carry NO per-question scores because Favpo does not keep them
//     (its sheet page shows them empty); their per-sheet percent is kept in scoreBreakdown.sheets.
// A rounds listed in hide= is written already soft-deleted (deletedAt set): kept in the database, restorable, out of every screen and report.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { prisma as real } from "@real/prisma";
import { calculateRound, getRoundResults, listMyResults } from "@/features/appraisal-round/results-service";
import { getParticipantResult } from "@/features/appraisal-round/service";
import { getDetailOverview } from "@/features/appraisal-round/detail-report-service";

const g = globalThis as any;
const COMPANY = "00000000-0000-0000-0000-000000000001";
const MODE = process.argv[3] === "apply" ? "apply" : "dry";
const HIDE = new Set(
  (process.argv.find((a) => a.startsWith("hide=")) ?? "hide=").slice(5).split(",").filter(Boolean).map(Number),
);
class Rollback extends Error {}

const SCALE = 3;
const WORD = "(นำเข้าจาก Favpo)";
const LABELS_OLD = [{ score: 1, label: "น้อยที่สุด" }, { score: 2, label: "น้อย" }, { score: 3, label: "ปานกลาง" }];
const LABELS_NEW = [{ score: 1, label: "ปรับปรุง" }, { score: 2, label: "พอใช้" }, { score: 3, label: "ดี" }];

const COMP = {
  DDT: { text: "Data-Driven & Efficient Execution ใช้ข้อมูลตัดสินใจ และทำงานอย่างมีประสิทธิภาพ", help: "สามารถอธิบายได้ว่าการตัดสินใจมีการอิงจากข้อมูลหรือหลักในการคิดเชิงเหตุผลมากน้อยเพียงใด ตัวอย่างพฤติกรรม: ก่อนเสนอแนวทางหรือขออนุมัติงาน มีข้อมูล ตัวเลข หรือเหตุผลรองรับ", short: "ใช้ข้อมูลตัดสินใจ" },
  EXO: { text: "Owner mindset", help: "มีความคิดและการกระทำต่างๆที่คิดถึงผลประโยชน์ของบริษัทผลประโยชน์ของส่วนรวม ตัวอย่างพฤติกรรม: คิดหาทางแก้ปัญหาโดยไม่ต้องรอคำสั่ง", short: "Owner mindset" },
  CON: { text: "Continuous Improvement & Adaptability พัฒนางานอย่างต่อเนื่อง พร้อมปรับตัวตามการเปลี่ยนแปลง", help: "เวลาที่ไม่มีใครบังคับ เรายังพัฒนาตัวเองต่อหรือป่าว (ทำให้ดีขึ้นอีกเรื่อยๆ) ตัวอย่างพฤติกรรม: พยายามปรับปรุง พัฒนารูปแบบการทำงาน เพื่อให้งานเร็วขึ้น ชัดเจนขึ้น หรือผิดพลาดน้อยลงได้ผลลัพธ์ดีขึ้น", short: "พัฒนางานอย่างต่อเนื่อง" },
  WIN: { text: "WIN-WIN ONE COMPANY COLLABORATION คิดถึงประโยชน์ระยะยาวของทุกคนทุกฝ่าย", help: "เราพยายามหาทางออกที่ทุกฝ่ายพอใจทุกฝ่ายได้ประโยชน์หรือไม่ ตัวอย่างพฤติกรรม: แก้ปัญหาโดยมองหาทางออกที่ทุกฝ่ายได้ประโยชน์ (win-win)", short: "WIN-WIN ONE COMPANY" },
} as const;
const EXAMPLES = "ตัวอย่าง เช่น 1.ผลงาน – ปริมาณ, คุณภาพ, ตรงเวลา 2.ความรู้/ทักษะ – ความเชี่ยวชาญในงาน, การเรียนรู้ใหม่ 3.พฤติกรรมการทำงาน – วินัย, ความรับผิดชอบ, ความคิดริเริ่ม 4.การทำงานร่วมกับผู้อื่น – การสื่อสาร, ทีมเวิร์ก 5.ทัศนคติ – จริยธรรม, การรับฟังความเห็น";

// Questions of each Favpo form in the order its sheet page shows them. "note" = the comment box under the rating, "text" = a free box.
type QDef = { key: string; kind: "rating" | "note" | "text"; text: string; help: string | null };
const FORMS: Record<number, { name: string; description: string; ratingMax: number; labels: { score: number; label: string }[]; defs: QDef[]; noteBoxes: Record<number, string> }> = {
  1: {
    name: `แบบประเมินปี 2026 V.1 รอบ ม.ค.-พ.ค. ${WORD}`,
    description: "ฟอร์ม 4 ข้อ น้ำหนักเท่ากัน ที่ Favpo ใช้ในรอบ ม.ค. ก.พ. เม.ย. พ.ค. (ใน Favpo ตั้งชื่อว่า ห้ามใช้) นำเข้าเพื่อเก็บประวัติ ไม่ใช้เปิดรอบใหม่ Favpo เก็บเฉพาะคะแนนรวมรายใบ ไม่มีคะแนนรายข้อ ใบในรอบนี้จึงมีเฉพาะความเห็น",
    ratingMax: SCALE,
    labels: LABELS_OLD,
    defs: (["DDT", "EXO", "CON", "WIN"] as const).flatMap((k): QDef[] => [
      { key: `r${k}`, kind: "rating", text: COMP[k].text, help: COMP[k].help },
      { key: `n${k}`, kind: "note", text: `ความคิดเห็นและข้อเสนอแนะ (${COMP[k].short})`, help: null },
    ]),
    noteBoxes: { 0: "nDDT", 1: "nEXO", 2: "nCON", 3: "nWIN" },
  },
  2: {
    name: `แบบประเมินปี 2026 V.1 รอบ มิ.ย.-ก.ค. ${WORD}`,
    description: "ฟอร์ม 4 ข้อ น้ำหนักเท่ากัน ที่ Favpo ใช้ในรอบ มิ.ย. และ ก.ค. (ฟอร์มเดิม) (ใน Favpo ตั้งชื่อว่า ห้ามใช้) นำเข้าเพื่อเก็บประวัติ ไม่ใช้เปิดรอบใหม่ Favpo เก็บเฉพาะคะแนนรวมรายใบ ไม่มีคะแนนรายข้อ ใบในรอบนี้จึงมีเฉพาะความเห็น",
    ratingMax: SCALE,
    labels: LABELS_OLD,
    defs: [
      ...(["EXO", "DDT", "WIN", "CON"] as const).flatMap((k): QDef[] => [
        { key: `r${k}`, kind: "rating", text: COMP[k].text, help: COMP[k].help },
        { key: `n${k}`, kind: "note", text: `ความคิดเห็นและข้อเสนอแนะ (${COMP[k].short})`, help: null },
      ]),
      { key: "text", kind: "text", text: "ข้อเสนอแนะเพื่อปรับปรุง และ คำติชม", help: "ขอฟีดแบคจากพนักงาน" },
    ],
    noteBoxes: { 0: "nEXO", 1: "nDDT", 2: "nWIN", 3: "nCON", 4: "text" },
  },
  4: {
    name: `แบบประเมิน 2026 New ${WORD}`,
    description: "ฟอร์มข้อเดียว สเกล 1-3 ที่ Favpo ใช้ตั้งแต่รอบ ก.ค. New ถึง ต.ค. นำเข้าเพื่อเก็บประวัติ ไม่ใช้เปิดรอบใหม่",
    ratingMax: SCALE,
    labels: LABELS_NEW,
    defs: [
      { key: "rating", kind: "rating", text: "ประเมินประสิทธิภาพการทำงาน", help: EXAMPLES },
      { key: "text", kind: "text", text: "ข้อเสนอแนะเพื่อติชมและปรับปรุง", help: "ข้อเสนอแนะ" },
    ],
    noteBoxes: { 1: "text" },
  },
};

// Month in the round name = the month evaluated (Favpo's own month column); the dates are when Favpo ran it.
const MONTH: Record<number, string> = { 1940: "มกราคม", 1980: "กุมภาพันธ์", 2130: "พฤษภาคม", 2149: "มิถุนายน", 2150: "มิถุนายน", 2178: "กรกฎาคม", 2179: "กรกฎาคม", 2194: "กรกฎาคม", 2195: "กรกฎาคม", 2246: "กันยายน", 2247: "กันยายน", 2268: "ตุลาคม", 2269: "ตุลาคม" };
const VARIANT: Record<number, string> = { 2178: " (ฟอร์มเดิม)", 2179: " (ฟอร์มเดิม)", 2194: " (ฟอร์ม New)", 2195: " (ฟอร์ม New)" };

const norm = (s: string) => s.replace(/[\s​ ]+/g, "");
const r2 = (n: number) => Math.round(n * 100) / 100;
const day = (s: string) => {
  const [d, m, y] = s.split("/").map(Number);
  // Noon in Bangkok, so the date reads the same in every time zone.
  return new Date(Date.UTC(y!, m! - 1, d!, 5, 0, 0));
};
const dateOnly = (s: string) => { const [d, m, y] = s.split("/").map(Number); return new Date(Date.UTC(y!, m! - 1, d!)); };

type Row = { ratee: string; rateeM: string; assessor: string; assessorM: string; date: string; status: string; total: string; notes?: [number, string, string][]; checked?: [string, string][]; nta?: number };
type RoundIn = { id: number; name: string; start: string; end: string; form: number; raterType: "MANAGER" | "SUBORDINATE"; rows: Row[]; pairs: number; ratees: number };

(async () => {
  const data = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as { rounds: Record<string, RoundIn> };
  const rounds = Object.values(data.rounds).sort((a, b) => a.id - b.id);
  assert.equal(rounds.length, 4, "expected the 4 Favpo rounds 2150, 2195, 2247, 2269");
  assert.deepEqual(rounds.map((r) => r.id), [2150, 2195, 2247, 2269]);

  const emps = await real.employee.findMany({
    where: { companyId: COMPANY, deletedAt: null },
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, department: { select: { name: true } }, position: { select: { title: true } } },
  });
  const find = (name: string) => {
    let c = emps.filter((e) => norm(`${e.firstName}${e.lastName ?? ""}`) === norm(name));
    if (c.length === 0) c = emps.filter((e) => norm(e.firstName) === norm(name) || (e.nickname && norm(e.nickname) === norm(name) && !e.lastName));
    return c;
  };

  const snapshot = async () => ({
    forms: await real.appraisalForm.count(),
    questions: await real.appraisalQuestion.count(),
    rounds: await real.appraisalRound.count(),
    participants: await real.appraisalParticipant.count(),
    assignments: await real.appraisalAssignment.count(),
    notifications: await real.notification.count(),
    audit: await real.auditLog.count(),
  });
  const before = await snapshot();

  const names = rounds.map((r) => `${MONTH[r.id]} 2569 ${r.raterType === "MANAGER" ? "หัวหน้าประเมินลูกน้อง" : "ลูกน้องประเมินหัวหน้า"}${VARIANT[r.id] ?? ""} ${WORD}`);
  const existing = await real.appraisalRound.count({ where: { companyId: COMPANY, deletedAt: null, name: { in: names } } });
  assert.equal(existing, 0, "some of these rounds are already live");

  const checks: { name: string; ok: boolean; err?: string }[] = [];
  const t = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); checks.push({ name, ok: true }); } catch (e: any) { checks.push({ name, ok: false, err: String(e?.message ?? e).split("\n").slice(0, 4).join(" | ") }); }
  };
  const unmatched = new Set<string>();
  const ambiguous = new Set<string>();
  const perRound: any[] = [];
  const created: { roundIds: string[]; live: string[]; formIds: Record<number, string> } = { roundIds: [], live: [], formIds: {} };

  const body = async (tx: any) => {
    g.__tx = tx;

    // ---- the three archived forms
    const snaps: Record<number, any> = {};
    const qid: Record<number, Record<string, string>> = {};
    for (const fk of [2, 4]) {
      const def = FORMS[fk]!;
      const form = await tx.appraisalForm.findFirst({
        where: { companyId: COMPANY, name: def.name, status: "ARCHIVED", deletedAt: null },
        include: { questions: { orderBy: { order: "asc" } } },
      });
      assert.ok(form, `archived form not found: ${def.name}`);
      assert.equal(form.questions.length, def.defs.length, `form ${fk} has an unexpected number of questions`);
      created.formIds[fk] = form.id;
      qid[fk] = {};
      form.questions.forEach((q: any, i: number) => (qid[fk]![def.defs[i]!.key] = q.id));
      snaps[fk] = {
        defaultFormId: form.id,
        forms: {
          [form.id]: {
            id: form.id, name: form.name, version: 1, ratingMax: def.ratingMax, ratingLabels: def.labels, noteAtLowest: false,
            questions: form.questions.map((q: any) => ({ id: q.id, text: q.text, helpText: q.helpText, answerType: q.answerType, options: null, weight: q.weight, required: q.required, visibleTo: [], levelDescriptions: null, section: null })),
          },
        },
      };
    }

    // ---- rounds, people, sheets
    for (let ri = 0; ri < rounds.length; ri++) {
      const r = rounds[ri]!;
      const fk = r.form;
      const def = FORMS[fk]!;
      const hidden = HIDE.has(r.id);
      const start = dateOnly(r.start);
      const end = dateOnly(r.end);
      const lastSheet = r.rows.reduce((m, x) => Math.max(m, day(x.date).getTime()), 0);
      const round = await tx.appraisalRound.create({
        data: {
          companyId: COMPANY, name: names[ri]!, formId: created.formIds[fk]!, formSnapshot: snaps[fk], raterTypes: [r.raterType], perspectiveWeights: { [r.raterType]: 100 },
          startDate: start, endDate: end, remind: false, notifyLine: false, status: "CLOSED", openedAt: start, notifiedAt: start, closedAt: new Date(Math.max(end.getTime(), lastSheet)),
          deletedAt: hidden ? new Date() : null,
        },
      });
      created.roundIds.push(round.id);
      if (!hidden) created.live.push(round.id);

      const byRatee = new Map<string, Row[]>();
      for (const row of r.rows) byRatee.set(row.rateeM, [...(byRatee.get(row.rateeM) ?? []), row]);
      const rep = { favpo_round: r.id, name: names[ri]!, form: fk, hidden, rows_in: r.rows.length, people_in: byRatee.size, to_insert_people: 0, to_insert_sheets: 0, comments: 0, skipped_people: 0, skipped_raters: 0, duplicates: 0, score_mismatch: 0, noteless_layout: 0, mean_percent: 0, sample: [] as any[] };
      const seenEmp = new Set<string>();
      let sumPct = 0, nPct = 0;
      for (const [, rs] of byRatee) {
        const rateeEmp = find(rs[0]!.ratee);
        if (rateeEmp.length !== 1) { (rateeEmp.length === 0 ? unmatched : ambiguous).add(rs[0]!.ratee); rep.skipped_people++; continue; }
        const emp = rateeEmp[0]!;
        if (seenEmp.has(emp.id)) { rep.duplicates++; rep.skipped_people++; continue; }
        seenEmp.add(emp.id);
        const totals = rs.map((x) => parseFloat(x.total));
        assert.ok(totals.every((x) => Number.isFinite(x) && x >= 0 && x <= 100), `bad total in round ${r.id}`);
        const percent = r2(totals.reduce((a, b) => a + b, 0) / totals.length);
        const overall = r2((percent / 100) * SCALE);
        sumPct += percent; nPct++;
        const sheetsInfo: { employeeId: string | null; percent: number; date: string }[] = [];
        const toCreate: any[] = [];
        const seenRater = new Set<string>();
        for (const row of rs) {
          const raterEmp = find(row.assessor);
          const pct = parseFloat(row.total);
          const dIso = day(row.date).toISOString().slice(0, 10);
          if (raterEmp.length !== 1) { (raterEmp.length === 0 ? unmatched : ambiguous).add(row.assessor); rep.skipped_raters++; sheetsInfo.push({ employeeId: null, percent: pct, date: dIso }); continue; }
          if (seenRater.has(raterEmp[0]!.id) || raterEmp[0]!.id === emp.id) { rep.duplicates++; continue; }
          seenRater.add(raterEmp[0]!.id);
          sheetsInfo.push({ employeeId: raterEmp[0]!.id, percent: pct, date: dIso });
          const answers: { questionId: string; value: string | number }[] = [];
          if (fk === 4) {
            const score = Math.round((pct / 100) * SCALE);
            assert.ok([33.33, 66.67, 100].includes(pct), `form 4 total is not on the 1-3 scale: ${pct}`);
            answers.push({ questionId: qid[4]!.rating!, value: score });
            const ch = (row.checked ?? []).map((c) => Number(c[1]));
            if (ch.length === 1 && ch[0] !== score) rep.score_mismatch++;
          }
          // Favpo's sheet has one comment box per rating question, plus the free box where the form has one (form 4: the box under the rating is always empty).
          assert.equal(row.nta, { 1: 4, 2: 5, 4: 2 }[fk], `unexpected number of comment boxes in round ${r.id}`);
          for (const [k, , text] of row.notes ?? []) {
            const key = def.noteBoxes[k];
            assert.ok(key, `comment in an unexpected box (${k}) in round ${r.id}`);
            answers.push({ questionId: qid[fk]![key]!, value: text });
            rep.comments++;
          }
          const at = day(row.date);
          toCreate.push({ raterEmployeeId: raterEmp[0]!.id, raterType: r.raterType, status: "SUBMITTED", answers, startedAt: at, submittedAt: at });
        }
        const part = await tx.appraisalParticipant.create({
          data: {
            roundId: round.id, employeeId: emp.id, departmentName: emp.department?.name ?? null, positionName: emp.position?.title ?? null,
            resultStatus: "PUBLISHED", scorePercent: percent, overallScore: overall, grade: null, calculatedAt: new Date(), publishedAt: new Date(),
            scoreBreakdown: { source: "favpo-import", scorePercent: percent, overallScore: overall, grade: null, mode: "SIMPLE", types: [{ raterType: r.raterType, raters: rs.length, percent, weightUsed: 100 }], sheets: sheetsInfo },
          },
        });
        rep.to_insert_people++;
        if (rep.sample.length < 2) rep.sample.push({ gvCode: emp.employeeCode, raters: rs.length, sheets_written: toCreate.length, percent });
        if (toCreate.length) await tx.appraisalAssignment.createMany({ data: toCreate.map((x) => ({ ...x, participantId: part.id })) });
        rep.to_insert_sheets += toCreate.length;
      }
      rep.mean_percent = nPct ? r2(sumPct / nPct) : 0;
      perRound.push(rep);
    }
    await tx.auditLog.create({
      data: { companyId: COMPANY, action: "appraisal_round.import_favpo_y2026_up", entity: "AppraisalRound", entityId: created.roundIds[0]!, after: { rounds: created.roundIds, hidden: [...HIDE], source: "Favpo Y2026 rounds 2150, 2195, 2247, 2269 (project 467), pulled 15 Dec 2026" } as any },
    });

    // ---- checks with the app's own services (also in apply mode: they only read)
    const actor = (await tx.user.findFirst({ where: { companyId: COMPANY }, select: { id: true } }))!.id;
    const claims = (perms: string[], employeeId?: string) => ({ sub: actor, companyId: COMPANY, email: null, username: "hr.dry", roles: [], perms, employeeId });
    const HR = ["campaign:update", "campaign:approve", "campaign:manage", "campaign:read"];
    await t("every imported sheet is submitted and no one was notified", async () => {
      assert.equal(await tx.appraisalAssignment.count({ where: { status: { not: "SUBMITTED" }, participant: { roundId: { in: created.roundIds } } } }), 0);
      assert.equal(await tx.notification.count(), before.notifications);
    });
    await t("the written counts agree with the rows written", async () => {
      for (let i = 0; i < rounds.length; i++) {
        assert.equal(await tx.appraisalParticipant.count({ where: { roundId: created.roundIds[i] } }), perRound[i].to_insert_people);
        assert.equal(await tx.appraisalAssignment.count({ where: { participant: { roundId: created.roundIds[i] } } }), perRound[i].to_insert_sheets);
      }
    });
    await t("recalculating the live imported rounds keeps every score", async () => {
      for (const id of created.live) {
        const b = await tx.appraisalParticipant.findMany({ where: { roundId: id }, select: { id: true, scorePercent: true, resultStatus: true }, orderBy: { id: "asc" } });
        await calculateRound(COMPANY, claims(HR) as any, id);
        const a = await tx.appraisalParticipant.findMany({ where: { roundId: id }, select: { id: true, scorePercent: true, resultStatus: true }, orderBy: { id: "asc" } });
        assert.deepEqual(a, b);
      }
    });
    await t("the results table and the report read the live imported rounds", async () => {
      for (const id of created.live) assert.ok(await getRoundResults(COMPANY, id, claims(HR) as any));
      if (created.live.length) {
        const ov: any = await getDetailOverview(COMPANY, created.live[created.live.length - 1]);
        assert.ok(ov.rounds.length >= created.live.length, `the report lists ${ov.rounds.length} rounds, expected ${created.live.length}`);
        assert.ok(ov.people.length > 0);
      }
    });
    await t("a person's page shows the written comments to HR", async () => {
      for (const id of created.live) {
        const people = await tx.appraisalParticipant.findMany({ where: { roundId: id }, select: { id: true, assignments: { select: { answers: true } } } });
        const withText = people.find((x: any) => x.assignments.some((a: any) => (a.answers ?? []).some((v: any) => typeof v.value === "string" && v.value)));
        if (!withText) continue;
        const res: any = await getParticipantResult(COMPANY, id, withText.id, claims(HR) as any);
        assert.ok(res && res.groups.length > 0);
        return;
      }
      throw new Error("no live round has a comment to look at");
    });
    await t("an employee sees nothing from the import", async () => {
      const e = (await tx.appraisalParticipant.findFirst({ where: { roundId: created.live[0] }, select: { employeeId: true } }))!.employeeId;
      const mine = await listMyResults(COMPANY, claims(["notification:read"], e) as any);
      assert.equal(mine.filter((m: any) => String(m.roundName).includes("นำเข้าจาก Favpo")).length, 0);
    });
    g.__tx = undefined;
    if (MODE === "dry") throw new Rollback();
  };

  try {
    await real.$transaction(body, { timeout: 600_000, maxWait: 30_000 });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  const after = await snapshot();
  const clean = JSON.stringify(before) === JSON.stringify(after);
  const sum = (k: string) => perRound.reduce((a, x) => a + x[k], 0);
  console.log(JSON.stringify({
    mode: MODE, hidden_favpo_rounds: [...HIDE],
    rows_in: sum("rows_in"), to_insert: { forms: 0, rounds: rounds.length, participants: sum("to_insert_people"), sheets: sum("to_insert_sheets"), comments: sum("comments") },
    skipped: { people_not_matched: sum("skipped_people"), raters_not_matched: sum("skipped_raters"), duplicates: sum("duplicates") },
    score_mismatch_with_checked_radio: sum("score_mismatch"),
    unmatched_names: [...unmatched], ambiguous_names: [...ambiguous],
    per_round: perRound,
    database_unchanged_after_dry_run: MODE === "dry" ? clean : "n/a",
    counts_before: before, counts_after: after,
  }, null, 1));
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}${c.err ? "\n      " + c.err : ""}`);
  await real.$disconnect();
  process.exit(checks.every((c) => c.ok) && (MODE === "apply" || clean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
