/* eslint-disable @typescript-eslint/no-explicit-any -- read-only listing */
// Read-only: lists everything that an earlier Favpo import left in the database (rounds, people, sheets, forms), live and soft-deleted,
// so the owner can say what to remove. Writes nothing.
// Run:  node scripts/e2e-ai/build.mjs list-favpo-imports && node --env-file=.env.local .tmp-e2e/list-favpo-imports.cjs
import { prisma as real } from "@real/prisma";

(async () => {
  const rounds = await real.appraisalRound.findMany({
    where: { name: { contains: "นำเข้าจาก Favpo" } },
    select: {
      id: true, name: true, status: true, startDate: true, endDate: true, deletedAt: true, isTemplate: true, formId: true,
      _count: { select: { participants: true } },
      participants: { select: { resultStatus: true, importedComments: true, _count: { select: { assignments: true } } } },
    },
    orderBy: { startDate: "asc" },
  });
  const rows = rounds.map((r) => ({
    name: r.name,
    status: r.status,
    start: r.startDate.toISOString().slice(0, 10),
    end: r.endDate.toISOString().slice(0, 10),
    live: r.deletedAt === null,
    deletedAt: r.deletedAt ? r.deletedAt.toISOString().slice(0, 16) : null,
    people: r._count.participants,
    sheets: r.participants.reduce((s, p) => s + p._count.assignments, 0),
    anonymousLists: r.participants.filter((p) => p.importedComments).length,
    results: [...new Set(r.participants.map((p) => p.resultStatus))].join(","),
  }));
  console.log("rounds:", JSON.stringify(rows, null, 1));
  const forms = await real.appraisalForm.findMany({
    where: { name: { contains: "นำเข้าจาก Favpo" } },
    select: { id: true, name: true, version: true, status: true, deletedAt: true, _count: { select: { questions: true, rounds: true } } },
  });
  console.log("forms:", JSON.stringify(forms.map((f) => ({ ...f, id: f.id.slice(0, 8) })), null, 1));
  const otherRounds = await real.appraisalRound.findMany({
    where: { deletedAt: null, isTemplate: false, NOT: { name: { contains: "นำเข้าจาก Favpo" } } },
    select: { name: true, status: true, startDate: true, _count: { select: { participants: true } } },
    orderBy: { startDate: "asc" },
  });
  console.log("other live rounds:", JSON.stringify(otherRounds.map((r) => ({ name: r.name, status: r.status, start: r.startDate.toISOString().slice(0, 10), people: r._count.participants }))));
  const detail = await real.appraisalRound.findMany({
    where: { deletedAt: null, isTemplate: false, NOT: { name: { contains: "นำเข้าจาก Favpo" } } },
    select: { id: true, name: true, createdAt: true, openedAt: true, notifiedAt: true, closedAt: true, remind: true, notifyLine: true, participants: { select: { assignments: { select: { status: true, raterEmployeeId: true } } } } },
    orderBy: { startDate: "asc" },
  });
  for (const r of detail) {
    const sheets = r.participants.flatMap((p) => p.assignments);
    const by: Record<string, number> = {};
    sheets.forEach((a) => (by[a.status] = (by[a.status] ?? 0) + 1));
    console.log("detail:", JSON.stringify({ name: r.name, created: r.createdAt.toISOString().slice(0, 16), opened: r.openedAt?.toISOString().slice(0, 16) ?? null, notified: r.notifiedAt?.toISOString().slice(0, 16) ?? null, closed: r.closedAt?.toISOString().slice(0, 16) ?? null, line: r.notifyLine, sheetsByStatus: by, raters: new Set(sheets.map((a) => a.raterEmployeeId)).size }));
  }
  await real.$disconnect();
})().catch((e) => { console.error(e); process.exit(2); });
