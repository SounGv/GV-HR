/* eslint-disable @typescript-eslint/no-explicit-any -- read-only verification */
// Read-only: compares what the Favpo Y2026 import wrote with the JSON taken from Favpo, line by line.
// Run:  node scripts/e2e-ai/build.mjs verify-favpo-y2026 && node --env-file=.env.local .tmp-e2e/verify-favpo-y2026.cjs <favpo-y2026.json>
import { readFileSync } from "node:fs";
import { prisma as real } from "@real/prisma";

const COMPANY = "00000000-0000-0000-0000-000000000001";
const norm = (s: string) => s.replace(/[\s​ ]+/g, "");
const r2 = (n: number) => Math.round(n * 100) / 100;
const iso = (s: string) => { const [d, m, y] = s.split("/").map(Number); return new Date(Date.UTC(y!, m! - 1, d!, 5, 0, 0)).toISOString().slice(0, 10); };
const MONTH: Record<number, string> = { 1940: "มกราคม", 1980: "กุมภาพันธ์", 2130: "พฤษภาคม", 2149: "มิถุนายน", 2150: "มิถุนายน", 2178: "กรกฎาคม", 2179: "กรกฎาคม", 2194: "กรกฎาคม", 2195: "กรกฎาคม", 2246: "กันยายน", 2247: "กันยายน", 2268: "ตุลาคม", 2269: "ตุลาคม" };
const VARIANT: Record<number, string> = { 2178: " (ฟอร์มเดิม)", 2179: " (ฟอร์มเดิม)", 2194: " (ฟอร์ม New)", 2195: " (ฟอร์ม New)" };

(async () => {
  const data = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as { rounds: Record<string, any> };
  const emps = await real.employee.findMany({ where: { companyId: COMPANY, deletedAt: null }, select: { id: true, firstName: true, lastName: true, nickname: true } });
  const find = (name: string) => {
    let c = emps.filter((e) => norm(`${e.firstName}${e.lastName ?? ""}`) === norm(name));
    if (c.length === 0) c = emps.filter((e) => norm(e.firstName) === norm(name) || (e.nickname && norm(e.nickname) === norm(name) && !e.lastName));
    return c;
  };
  const empName = new Map(emps.map((e) => [e.id, `${e.firstName} ${e.lastName ?? ""}`.trim()]));
  const out: any[] = [];
  let bad = 0;
  for (const r of Object.values(data.rounds).sort((a: any, b: any) => a.id - b.id)) {
    const name = `${MONTH[r.id]} 2569 ${r.raterType === "MANAGER" ? "หัวหน้าประเมินลูกน้อง" : "ลูกน้องประเมินหัวหน้า"}${VARIANT[r.id] ?? ""} (นำเข้าจาก Favpo)`;
    // Rounds of the same name from the earlier (removed) import still exist soft-deleted: take the newest.
    const round = await real.appraisalRound.findFirst({
      orderBy: { createdAt: "desc" },
      where: { companyId: COMPANY, name },
      select: { id: true, status: true, deletedAt: true, startDate: true, endDate: true, form: { select: { name: true, status: true } }, participants: { select: { employeeId: true, scorePercent: true, resultStatus: true, assignments: { select: { raterEmployeeId: true, raterType: true, status: true, submittedAt: true, answers: true } } } } },
    });
    const problems: string[] = [];
    if (!round) { out.push({ favpo: r.id, problem: "round missing" }); bad++; continue; }
    // expected from Favpo
    const byRatee = new Map<string, any[]>();
    for (const row of r.rows) byRatee.set(row.rateeM, [...(byRatee.get(row.rateeM) ?? []), row]);
    let expectedPeople = 0, expectedSheets = 0, texts = 0, checkedSheets = 0;
    const dbByEmp = new Map(round.participants.map((p) => [p.employeeId, p]));
    for (const [, rs] of byRatee) {
      const e = find(rs[0].ratee);
      if (e.length !== 1) continue;
      expectedPeople++;
      const p = dbByEmp.get(e[0]!.id);
      if (!p) { problems.push(`person missing ${rs[0].ratee}`); continue; }
      const pct = r2(rs.reduce((a: number, x: any) => a + parseFloat(x.total), 0) / rs.length);
      if (p.scorePercent !== pct) problems.push(`percent ${rs[0].ratee}: db ${p.scorePercent} favpo ${pct}`);
      if (p.resultStatus !== "PUBLISHED") problems.push(`status ${p.resultStatus}`);
      for (const row of rs) {
        const re = find(row.assessor);
        if (re.length !== 1) continue;
        expectedSheets++;
        const a = p.assignments.find((x) => x.raterEmployeeId === re[0]!.id);
        if (!a) { problems.push(`sheet missing ${row.ratee}<-${row.assessor}`); continue; }
        if (a.status !== "SUBMITTED" || a.raterType !== r.raterType) problems.push(`sheet state ${row.ratee}<-${row.assessor}`);
        if (a.submittedAt?.toISOString().slice(0, 10) !== iso(row.date)) problems.push(`date ${row.ratee}<-${row.assessor}`);
        const ans: any[] = Array.isArray(a.answers) ? (a.answers as any[]) : [];
        const dbTexts = ans.filter((v) => typeof v.value === "string").map((v) => v.value).sort();
        const fvTexts = (row.notes ?? []).map((n: any) => n[2]).sort();
        texts += fvTexts.length;
        if (JSON.stringify(dbTexts) !== JSON.stringify(fvTexts)) problems.push(`comments differ ${row.ratee}<-${row.assessor}`);
        if (r.form === 4) {
          const sc = ans.find((v) => typeof v.value === "number")?.value;
          if (sc !== Math.round((parseFloat(row.total) / 100) * 3)) problems.push(`score ${row.ratee}<-${row.assessor}`);
          checkedSheets++;
        } else if (ans.some((v) => typeof v.value === "number")) problems.push(`unexpected score on old sheet ${row.ratee}<-${row.assessor}`);
      }
    }
    const dbSheets = round.participants.reduce((s, p) => s + p.assignments.length, 0);
    if (round.participants.length !== expectedPeople) problems.push(`people db ${round.participants.length} expected ${expectedPeople}`);
    if (dbSheets !== expectedSheets) problems.push(`sheets db ${dbSheets} expected ${expectedSheets}`);
    bad += problems.length;
    out.push({ favpo: r.id, name: round.form.name.slice(0, 28), live: round.deletedAt === null, status: round.status, dates: `${round.startDate?.toISOString().slice(0, 10)}..${round.endDate?.toISOString().slice(0, 10)}`, people: round.participants.length, sheets: dbSheets, comments_compared: texts, scores_compared: checkedSheets, problems: problems.length, first_problems: problems.slice(0, 3) });
  }
  console.log(JSON.stringify({ rounds: out, total_problems: bad, live_rounds_now: await real.appraisalRound.count({ where: { companyId: COMPANY, deletedAt: null, isTemplate: false } }), forms_live: await real.appraisalForm.count({ where: { companyId: COMPANY, deletedAt: null } }), employees: empName.size }, null, 1));
  await real.$disconnect();
  process.exit(bad === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
