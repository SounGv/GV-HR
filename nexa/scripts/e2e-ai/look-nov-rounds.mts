/* eslint-disable @typescript-eslint/no-explicit-any -- read-only look */
// Read-only: the matching exceptions of the two November 2569 draft rounds (names instead of ids), and every employee that could be
// the two people Favpo lists but the import skipped (a name that did not match, or someone no longer active).
// Run:  node scripts/e2e-ai/build.mjs look-nov-rounds && node --env-file=.env.local .tmp-e2e/look-nov-rounds.cjs
import { prisma as real } from "@real/prisma";
import { getRound } from "@/features/appraisal-round/service";

const COMPANY = "00000000-0000-0000-0000-000000000001";

(async () => {
  const emps = await real.employee.findMany({ where: { companyId: COMPANY }, select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, status: true, deletedAt: true, department: { select: { name: true } }, position: { select: { title: true } }, manager: { select: { firstName: true, lastName: true } } } });
  const nm = new Map(emps.map((e) => [e.id, `${e.firstName} ${e.lastName ?? ""}${e.nickname ? ` (${e.nickname})` : ""}`.trim()]));
  const swap = (v: any): any => JSON.parse(JSON.stringify(v).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => nm.get(id) ?? id));

  for (const name of ["พฤศจิกายน 2569 หัวหน้าประเมินลูกน้อง", "พฤศจิกายน 2569 ลูกน้องประเมินหัวหน้า"]) {
    const round = await real.appraisalRound.findFirst({ where: { companyId: COMPANY, name, deletedAt: null }, select: { id: true } });
    if (!round) { console.log("no round", name); continue; }
    const r: any = await getRound(COMPANY, round.id);
    console.log(`\n== ${name}: ${r.matching.assignmentCount} pairs, ${r.matching.exceptions.length} exceptions, manual ${JSON.stringify(r.matching.manual)}`);
    console.log(JSON.stringify(swap(r.matching.exceptions), null, 1));
    console.log("checks to open:", JSON.stringify(r.checks.map((c: any) => ({ ok: c.ok, why: c.why }))));
  }

  const want = ["วศิน", "สุภาพร", "สุวัฒน์ จันทนา"];
  console.log("\n== employees that could be the skipped names");
  for (const w of want) {
    const first = w.split(" ")[0]!;
    const hits = emps.filter((e) => e.firstName.includes(first) || (e.nickname ?? "").includes(first) || (e.lastName ?? "").includes(first));
    for (const e of hits) console.log(JSON.stringify({ search: w, code: e.employeeCode, name: `${e.firstName} ${e.lastName ?? ""}`.trim(), nickname: e.nickname, status: e.status, removed: e.deletedAt !== null, department: e.department?.name ?? null, position: e.position?.title ?? null, manager: e.manager ? `${e.manager.firstName} ${e.manager.lastName ?? ""}`.trim() : null }));
    if (hits.length === 0) console.log(JSON.stringify({ search: w, found: 0 }));
  }
  await real.$disconnect();
})().catch((e) => { console.error(e); process.exit(2); });
