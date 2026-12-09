import { displayName } from "@/lib/format";
import { avatarPaths } from "@/lib/avatar-server";
import { Prisma, type AppraisalResultStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest, Forbidden, NotFound, NoEmployee } from "@/lib/api/errors";
import type { AccessClaims } from "@/lib/auth/jwt";
import { participantScope, viewableEmployeeIds } from "./viewer-scope";
import { createNotification } from "@/features/notification/service";
import { cleanAnswers, draftStatus, joinMissing, summarizeAnswers, unansweredRequired, visibleQuestions, type Answer, type SnapQuestion } from "./answers";
import { pickForm, type RoundSnapshot } from "./form-snapshot";
import { ANON_MIN, NAMED_TYPES } from "./imported-comments";
import { bandsProblem, computeResult, type Band, type CalcMode, type PersonResult } from "./scoring";
import { isStale, staleMessage, type StaleAction } from "./result-freshness";

type Meta = { ip?: string; userAgent?: string };

/**
 * True when this account is the only active user who can approve results — a sole-HR
 * company would otherwise leave their own CALCULATED row stuck forever.
 */
async function isSoleResultApprover(companyId: string, session: AccessClaims): Promise<boolean> {
  const others = await prisma.user.count({
    where: {
      companyId,
      deletedAt: null,
      status: "ACTIVE",
      id: { not: session.sub },
      roles: {
        some: {
          role: {
            deletedAt: null,
            permissions: { some: { permission: { key: "campaign:approve" } } },
          },
        },
      },
    },
  });
  return others === 0;
}

/**
 * When HR picks specific people, refuse if their own result is in the list — unless they
 * are the only result-approver in the company (sole-HR escape hatch).
 * Approving / publishing "everyone" still runs for the others and just skips the caller.
 */
async function assertNotOwnPickedResults(
  companyId: string,
  session: AccessClaims,
  roundId: string,
  participantIds: string[] | undefined,
  resultStatus: AppraisalResultStatus | AppraisalResultStatus[],
) {
  if (!session.employeeId || !participantIds?.length) return;
  if (await isSoleResultApprover(companyId, session)) return;
  const own = await prisma.appraisalParticipant.findFirst({
    where: {
      roundId,
      round: { companyId, deletedAt: null },
      employeeId: session.employeeId,
      id: { in: participantIds },
      resultStatus: Array.isArray(resultStatus) ? { in: resultStatus } : resultStatus,
    },
    select: { id: true },
  });
  if (own) throw Forbidden("อนุมัติหรือประกาศผลของตัวเองไม่ได้ ต้องให้ HR คนอื่นทำ");
}

async function skipOwnEmployeeFilter(companyId: string, session: AccessClaims): Promise<{ employeeId: { not: string } } | Record<string, never>> {
  if (!session.employeeId) return {};
  if (await isSoleResultApprover(companyId, session)) return {};
  return { employeeId: { not: session.employeeId } };
}


export interface AppraisalSettingsView {
  configured: boolean;
  calcMode: CalcMode;
  bands: Band[];
  approvalLevels: number;
  employeeSees: "NEVER" | "AFTER_PUBLISH";
  ackRequired: boolean;
  ackDays: number | null;
}

const DEFAULTS: AppraisalSettingsView = {
  configured: false,
  calcMode: "WEIGHTED",
  bands: [],
  approvalLevels: 0,
  employeeSees: "NEVER",
  ackRequired: false,
  ackDays: null,
};

const asBands = (v: Prisma.JsonValue | null): Band[] =>
  Array.isArray(v)
    ? (v as { label?: unknown; minPercent?: unknown }[])
        .filter((b) => typeof b.label === "string" && typeof b.minPercent === "number")
        .map((b) => ({ label: b.label as string, minPercent: b.minPercent as number }))
    : [];

export async function getSettings(companyId: string): Promise<AppraisalSettingsView> {
  const row = await prisma.appraisalSettings.findUnique({ where: { companyId } });
  if (!row) return DEFAULTS;
  return {
    configured: true,
    calcMode: row.calcMode,
    bands: asBands(row.bands),
    approvalLevels: row.approvalLevels,
    employeeSees: row.employeeSees,
    ackRequired: row.ackRequired,
    ackDays: row.ackDays,
  };
}

export async function saveSettings(
  companyId: string,
  session: AccessClaims,
  input: Omit<AppraisalSettingsView, "configured">,
  meta?: Meta,
) {
  const problem = bandsProblem(input.bands);
  if (problem) throw BadRequest(problem);
  if (input.ackRequired && !(input.ackDays && input.ackDays > 0)) throw BadRequest("ถ้าต้องรับทราบผล ใส่จำนวนวันด้วย");

  // Results that were already approved or shown to people are not recalculated under new rules.
  const frozen = await prisma.appraisalParticipant.count({
    where: { round: { companyId, deletedAt: null }, resultStatus: { in: ["APPROVED", "PUBLISHED", "ACKNOWLEDGED"] } },
  });
  const current = await getSettings(companyId);
  const scoringChanged =
    current.calcMode !== input.calcMode || JSON.stringify(current.bands) !== JSON.stringify(input.bands);
  if (frozen > 0 && scoringChanged) {
    throw BadRequest(`มีผลที่อนุมัติหรือประกาศแล้ว ${frozen} คน จึงเปลี่ยนวิธีคิดคะแนนหรือเกณฑ์เกรดไม่ได้`);
  }
  // Turning approval off while results sit approved would leave them unable to be published (publishing then looks
  // only at calculated ones), so those have to be published first.
  if (input.approvalLevels < 1 && current.approvalLevels >= 1) {
    const waiting = await prisma.appraisalParticipant.count({
      where: { round: { companyId, deletedAt: null }, resultStatus: "APPROVED" },
    });
    if (waiting > 0) throw BadRequest(`มีผลที่อนุมัติแล้วรอประกาศ ${waiting} คน ประกาศผลให้เสร็จก่อน แล้วจึงปิดการอนุมัติได้`);
  }

  const data = {
    calcMode: input.calcMode,
    bands: input.bands as unknown as Prisma.InputJsonValue,
    approvalLevels: input.approvalLevels,
    employeeSees: input.employeeSees,
    ackRequired: input.ackRequired,
    ackDays: input.ackRequired ? input.ackDays : null,
    updatedById: session.sub,
  };
  await prisma.appraisalSettings.upsert({ where: { companyId }, create: { companyId, ...data }, update: data });
  await writeAudit({ companyId, actorUserId: session.sub, action: "appraisal_settings.update", entity: "AppraisalSettings", entityId: companyId, after: input, ...meta });
  return getSettings(companyId);
}

/* ───────────────────────── calculate ───────────────────────── */

const weightsOf = (v: Prisma.JsonValue | null): Partial<Record<string, number>> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Partial<Record<string, number>>) : {};

/**
 * Works out the score of everyone in an open or closed round from the answers submitted so far, and stores it
 * (percentage, score on the form's own scale, grade, and how each perspective contributed). It can be run again
 * any time before a result is approved. People whose result is already approved or shown are left as they are.
 */
export async function calculateRound(companyId: string, session: AccessClaims, roundId: string, meta?: Meta) {
  const round = await prisma.appraisalRound.findFirst({
    where: { id: roundId, companyId, deletedAt: null },
    select: { id: true, status: true, perspectiveWeights: true, formSnapshot: true },
  });
  if (!round) throw NotFound("ไม่พบรอบประเมิน");
  if (round.status !== "OPEN" && round.status !== "CLOSED") throw BadRequest("คำนวณผลได้เฉพาะรอบที่เปิดอยู่หรือปิดแล้ว");
  // When this run started: an answer sent after it is not in the result, so approving and publishing look at this (see staleProblem).
  const startedAt = new Date();
  const settings = await getSettings(companyId);
  const snapshot = round.formSnapshot as unknown as RoundSnapshot | null;
  const weights = weightsOf(round.perspectiveWeights);

  const participants = await prisma.appraisalParticipant.findMany({
    where: { roundId },
    select: { id: true, formId: true, resultStatus: true, adjustedAt: true, scoreBreakdown: true, assignments: { where: { status: "SUBMITTED" }, select: { raterType: true, answers: true } } },
  });
  let calculated = 0;
  let noAnswers = 0;
  let kept = 0;
  let adjustedKept = 0;
  for (const p of participants) {
    if (p.resultStatus === "APPROVED" || p.resultStatus === "PUBLISHED" || p.resultStatus === "ACKNOWLEDGED") {
      kept++;
      continue;
    }
    // Brought in from another system (Favpo): there are no submitted answers here to work the score out from again.
    if ((p.scoreBreakdown as { source?: string } | null)?.source === "favpo-import") {
      kept++;
      continue;
    }
    // HR changed this score by hand: keep it until HR undoes the adjustment, so a recalculation never drops it silently.
    if (p.adjustedAt) {
      adjustedKept++;
      continue;
    }
    const form = pickForm(snapshot, p.formId);
    const result = form
      ? computeResult({
          questions: form.questions,
          ratingMax: form.ratingMax,
          raters: p.assignments.map((a) => ({ raterType: a.raterType, answers: Array.isArray(a.answers) ? (a.answers as unknown as Answer[]) : [] })),
          perspectiveWeights: weights,
          mode: settings.calcMode,
          bands: settings.bands,
        })
      : null;
    if (!result) {
      noAnswers++;
      await prisma.appraisalParticipant.update({
        where: { id: p.id },
        data: { resultStatus: "NOT_CALCULATED", scorePercent: null, overallScore: null, grade: null, scoreBreakdown: Prisma.DbNull, calculatedAt: null },
      });
      continue;
    }
    await prisma.appraisalParticipant.update({
      where: { id: p.id },
      data: {
        resultStatus: "CALCULATED",
        scorePercent: result.scorePercent,
        overallScore: result.overallScore,
        grade: result.grade,
        scoreBreakdown: result as unknown as Prisma.InputJsonValue,
        calculatedAt: new Date(),
      },
    });
    calculated++;
  }
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "appraisal_round.calculate",
    entity: "AppraisalRound",
    entityId: roundId,
    after: { calculated, noAnswers, kept, adjustedKept, mode: settings.calcMode, startedAt: startedAt.toISOString() },
    ...meta,
  });
  return { calculated, noAnswers, kept, adjustedKept };
}

/* ───────────────────────── approve / publish ───────────────────────── */

const idsOrAll = (ids: readonly string[] | undefined) => (ids && ids.length ? { id: { in: [...ids] } } : {});

/**
 * Stops approving or publishing while some answers are not in the stored results: a sheet sent after that person was
 * calculated, or a person still ยังไม่คำนวณ who now has a sent sheet (they would silently drop out). It never recalculates;
 * HR presses คำนวณผล again. Adjusted and imported results are kept by calculateRound, so they are not held up here.
 */
async function assertResultsFresh(companyId: string, roundId: string, participantIds: string[] | undefined, from: ("CALCULATED" | "APPROVED")[], action: StaleAction) {
  const lastRun = await prisma.auditLog.findFirst({
    where: { companyId, entity: "AppraisalRound", entityId: roundId, action: "appraisal_round.calculate" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, after: true },
  });
  const startedIso = (lastRun?.after as { startedAt?: unknown } | null)?.startedAt;
  const lastRunStart = lastRun ? (typeof startedIso === "string" && !Number.isNaN(Date.parse(startedIso)) ? new Date(startedIso) : lastRun.createdAt) : null;
  const rows = await prisma.appraisalParticipant.findMany({
    where: { roundId, resultStatus: { in: ["NOT_CALCULATED", ...from] }, ...idsOrAll(participantIds) },
    select: {
      resultStatus: true,
      calculatedAt: true,
      adjustedAt: true,
      scoreBreakdown: true,
      employee: { select: { firstName: true, lastName: true, nickname: true } },
      assignments: { where: { status: "SUBMITTED" }, select: { submittedAt: true } },
    },
    orderBy: { employee: { employeeCode: "asc" } },
  });
  const stale = rows.filter((r) =>
    isStale(
      {
        resultStatus: r.resultStatus,
        calculatedAt: r.calculatedAt,
        adjustedAt: r.adjustedAt,
        imported: (r.scoreBreakdown as { source?: string } | null)?.source === "favpo-import",
        submittedAt: r.assignments.map((a) => a.submittedAt),
      },
      lastRunStart,
      from,
    ),
  );
  if (stale.length) throw BadRequest(staleMessage(stale.map((r) => displayName(r.employee)), action));
}

/** CALCULATED -> APPROVED for the chosen people (all calculated ones when none are chosen). Only when the company asks for approval. */
export async function approveResults(companyId: string, session: AccessClaims, roundId: string, participantIds?: string[], meta?: Meta) {
  const settings = await getSettings(companyId);
  if (settings.approvalLevels < 1) throw BadRequest("บริษัทยังไม่ได้ตั้งให้ต้องอนุมัติผล ประกาศผลได้เลย");
  // Approved results are not worked out again, so approving before the round closes would leave out answers still coming in.
  const round = await prisma.appraisalRound.findFirst({ where: { id: roundId, companyId, deletedAt: null }, select: { status: true } });
  if (!round) throw NotFound("ไม่พบรอบประเมิน");
  if (round.status !== "CLOSED") throw BadRequest("อนุมัติผลได้เมื่อปิดรอบแล้ว");
  await assertNotOwnPickedResults(companyId, session, roundId, participantIds, "CALCULATED");
  await assertResultsFresh(companyId, roundId, participantIds, ["CALCULATED"], "อนุมัติผล");
  const skipOwn = await skipOwnEmployeeFilter(companyId, session);
  const res = await prisma.appraisalParticipant.updateMany({
    where: {
      roundId,
      round: { companyId, deletedAt: null },
      resultStatus: "CALCULATED",
      ...idsOrAll(participantIds),
      ...skipOwn,
    },
    data: { resultStatus: "APPROVED", approvedAt: new Date(), approvedById: session.sub },
  });
  await writeAudit({ companyId, actorUserId: session.sub, action: "appraisal_result.approve", entity: "AppraisalRound", entityId: roundId, after: { count: res.count }, ...meta });
  return { approved: res.count };
}

/**
 * Publishes results of a closed round. With approval required only approved results can be published, otherwise
 * calculated ones. When the company lets people see their results, each person is told once in the app (and on LINE if linked).
 */
export async function publishResults(companyId: string, session: AccessClaims, roundId: string, participantIds?: string[], meta?: Meta) {
  const round = await prisma.appraisalRound.findFirst({ where: { id: roundId, companyId, deletedAt: null }, select: { name: true, status: true } });
  if (!round) throw NotFound("ไม่พบรอบประเมิน");
  if (round.status !== "CLOSED") throw BadRequest("ประกาศผลได้เมื่อปิดรอบแล้ว");
  const settings = await getSettings(companyId);
  const from = settings.approvalLevels >= 1 ? "APPROVED" : "CALCULATED";
  await assertNotOwnPickedResults(companyId, session, roundId, participantIds, from);
  await assertResultsFresh(companyId, roundId, participantIds, [from], from === "APPROVED" ? "อนุมัติผลและประกาศผล" : "ประกาศผล");

  const skipOwn = await skipOwnEmployeeFilter(companyId, session);
  const rows = await prisma.appraisalParticipant.findMany({
    where: {
      roundId,
      resultStatus: from,
      ...idsOrAll(participantIds),
      ...skipOwn,
    },
    select: { id: true, employeeId: true },
  });
  if (rows.length === 0) throw BadRequest(from === "APPROVED" ? "ยังไม่มีผลที่อนุมัติแล้ว" : "ยังไม่มีผลที่คำนวณแล้ว");
  await prisma.appraisalParticipant.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { resultStatus: "PUBLISHED", publishedAt: new Date() } });

  let notified = 0;
  if (settings.employeeSees === "AFTER_PUBLISH") {
    for (const r of rows) {
      try {
        await createNotification(companyId, r.employeeId, {
          title: `ผลประเมิน: ${round.name}`,
          body: settings.ackRequired ? "HR ประกาศผลประเมินของคุณแล้ว เปิดดูแล้วกด รับทราบผล" : "HR ประกาศผลประเมินของคุณแล้ว",
          category: "evaluation",
          link: "/appraisal/my-results",
        }, session.sub);
        notified++;
      } catch {
        /* one failed message must not stop the rest */
      }
    }
  }
  await writeAudit({ companyId, actorUserId: session.sub, action: "appraisal_result.publish", entity: "AppraisalRound", entityId: roundId, after: { published: rows.length, notified }, ...meta });
  return { published: rows.length, notified };
}

/* ───────────────────────── HR table ───────────────────────── */

export async function getRoundResults(companyId: string, roundId: string, session: AccessClaims) {
  const round = await prisma.appraisalRound.findFirst({ where: { id: roundId, companyId, deletedAt: null }, select: { id: true, raterTypes: true } });
  if (!round) throw NotFound("ไม่พบรอบประเมิน");
  const roundTypes = (round.raterTypes as string[]) ?? [];
  const scope = participantScope(await viewableEmployeeIds(companyId, session), session.employeeId);
  const rows = await prisma.appraisalParticipant.findMany({
    where: { roundId, ...scope },
    select: {
      id: true,
      employeeId: true,
      departmentName: true,
      resultStatus: true,
      scorePercent: true,
      overallScore: true,
      grade: true,
      scoreBreakdown: true,
      employee: { select: { firstName: true, lastName: true, nickname: true, employeeCode: true } },
    },
    orderBy: { employee: { employeeCode: "asc" } },
    take: 2000,
  });
  return rows.map((r) => {
    const breakdown = r.scoreBreakdown as { source?: string; types?: { raterType: string }[] } | null;
    const imported = breakdown?.source === "favpo-import";
    // The score of a calculated person leaves out any kind of rater who sent nothing and shares the weight among the
    // others (that is the rule). This lists the kinds that were left out, so a result built on fewer people is visible.
    const counted = new Set((breakdown?.types ?? []).map((t) => t.raterType));
    const missingTypes = !imported && Array.isArray(breakdown?.types) ? roundTypes.filter((t) => !counted.has(t)) : [];
    return {
      participantId: r.id,
      employeeId: r.employeeId,
      name: displayName(r.employee),
      code: r.employee.employeeCode,
      department: r.departmentName ?? "ไม่ระบุแผนก",
      status: r.resultStatus,
      scorePercent: r.scorePercent,
      overallScore: r.overallScore,
      grade: r.grade,
      imported,
      missingTypes,
    };
  });
}

/* ───────────────────────── the employee's own results ───────────────────────── */

export interface MyResult {
  participantId: string;
  roundName: string;
  publishedAt: string | null;
  status: "PUBLISHED" | "ACKNOWLEDGED";
  scorePercent: number | null;
  overallScore: number | null;
  ratingMax: number;
  grade: string | null;
  needsAck: boolean;
  ackDays: number | null;
  types: { raterType: string; raters: number; percent: number }[];
  comments: { raterType: string; texts: string[] }[];
  hiddenGroups: string[];
}

/** Published results of the signed-in person, only when the company lets people see them. Small peer/subordinate groups stay hidden. */
export async function listMyResults(companyId: string, session: AccessClaims): Promise<MyResult[]> {
  if (!session.employeeId) return []; // no employee record: no results of their own, not an error
  const settings = await getSettings(companyId);
  if (settings.employeeSees !== "AFTER_PUBLISH") return [];

  const rows = await prisma.appraisalParticipant.findMany({
    where: { employeeId: session.employeeId, resultStatus: { in: ["PUBLISHED", "ACKNOWLEDGED"] }, round: { companyId, deletedAt: null } },
    select: {
      id: true,
      formId: true,
      resultStatus: true,
      publishedAt: true,
      scorePercent: true,
      overallScore: true,
      grade: true,
      scoreBreakdown: true,
      round: { select: { name: true, formSnapshot: true } },
      assignments: { where: { status: "SUBMITTED" }, select: { raterType: true, answers: true } },
    },
    orderBy: { publishedAt: "desc" },
    take: 50,
  });

  return rows.map((p) => {
    const form = pickForm(p.round.formSnapshot as unknown as RoundSnapshot | null, p.formId);
    const breakdown = p.scoreBreakdown as unknown as PersonResult | null;
    const types = (breakdown?.types ?? []).filter((t) => NAMED_TYPES.has(t.raterType) || t.raters >= ANON_MIN);
    const hiddenGroups = (breakdown?.types ?? []).filter((t) => !NAMED_TYPES.has(t.raterType) && t.raters < ANON_MIN).map((t) => t.raterType);

    const byType = new Map<string, Answer[][]>();
    for (const a of p.assignments) byType.set(a.raterType, [...(byType.get(a.raterType) ?? []), Array.isArray(a.answers) ? (a.answers as unknown as Answer[]) : []]);
    const comments = [...byType.entries()]
      .filter(([t, sets]) => NAMED_TYPES.has(t) || sets.length >= ANON_MIN)
      .map(([raterType, sets]) => ({
        raterType,
        // Written answers plus the examples raters gave with their scores (same anonymity rule).
        texts: summarizeAnswers((form?.questions ?? []) as SnapQuestion[], raterType, sets, form?.ratingMax ?? 5).flatMap((s) => [
          ...s.texts,
          ...s.notes.map((n) => n.text),
        ]),
      }))
      .filter((c) => c.texts.length > 0);

    return {
      participantId: p.id,
      roundName: p.round.name,
      publishedAt: p.publishedAt?.toISOString() ?? null,
      status: p.resultStatus as "PUBLISHED" | "ACKNOWLEDGED",
      scorePercent: p.scorePercent,
      overallScore: p.overallScore,
      ratingMax: form?.ratingMax ?? 5,
      grade: p.grade,
      needsAck: settings.ackRequired && p.resultStatus === "PUBLISHED",
      ackDays: settings.ackDays,
      types: types.map((t) => ({ raterType: t.raterType, raters: t.raters, percent: t.percent })),
      comments,
      hiddenGroups,
    };
  });
}

export async function acknowledgeMyResult(companyId: string, session: AccessClaims, participantId: string, meta?: Meta) {
  if (!session.employeeId) throw NoEmployee();
  const settings = await getSettings(companyId);
  if (!settings.ackRequired) throw BadRequest("ไม่ต้องกดรับทราบผล");
  const p = await prisma.appraisalParticipant.findFirst({
    where: { id: participantId, employeeId: session.employeeId, round: { companyId, deletedAt: null } },
    select: { id: true, resultStatus: true },
  });
  if (!p) throw NotFound("ไม่พบผลประเมิน");
  if (p.resultStatus !== "PUBLISHED") throw BadRequest("ผลนี้ยังไม่ประกาศหรือรับทราบแล้ว");
  await prisma.appraisalParticipant.update({ where: { id: p.id }, data: { resultStatus: "ACKNOWLEDGED", acknowledgedAt: new Date() } });
  await writeAudit({ companyId, actorUserId: session.sub, action: "appraisal_result.acknowledge", entity: "AppraisalParticipant", entityId: p.id, ...meta });
  return { id: p.id };
}

/* ───────────────────────── HR fills in for a rater ───────────────────────── */

async function loadForHr(companyId: string, roundId: string, assignmentId: string) {
  const a = await prisma.appraisalAssignment.findFirst({
    where: { id: assignmentId, participant: { roundId, round: { companyId, deletedAt: null } } },
    select: {
      id: true,
      raterType: true,
      status: true,
      answers: true,
      rater: { select: { firstName: true, lastName: true, nickname: true } },
      participant: {
        select: {
          formId: true,
          employeeId: true,
          departmentName: true,
          positionName: true,
          employee: { select: { firstName: true, lastName: true, nickname: true, employeeCode: true, gender: true } },
          round: { select: { name: true, status: true, endDate: true, formSnapshot: true } },
        },
      },
    },
  });
  if (!a) throw NotFound("ไม่พบงานประเมินนี้");
  const form = pickForm(a.participant.round.formSnapshot as unknown as RoundSnapshot | null, a.participant.formId);
  if (!form) throw BadRequest("รอบนี้ยังไม่พร้อม");
  return { a, form };
}

export async function getAssignmentForHr(companyId: string, roundId: string, assignmentId: string) {
  const { a, form } = await loadForHr(companyId, roundId, assignmentId);
  const photos = await avatarPaths([a.participant.employeeId]);
  return {
    id: a.id,
    raterType: a.raterType,
    status: a.status,
    personName: displayName(a.participant.employee),
    personCode: a.participant.employee.employeeCode,
    personGender: a.participant.employee.gender ?? null,
    personAvatarUrl: photos.get(a.participant.employeeId) ?? null,
    personRole: [a.participant.positionName, a.participant.departmentName].filter(Boolean).join(" · ") || null,
    roundName: a.participant.round.name,
    roundStatus: a.participant.round.status,
    endIso: a.participant.round.endDate ? a.participant.round.endDate.toISOString().slice(0, 10) : null,
    ratingMax: form.ratingMax,
    ratingLabels: form.ratingLabels ?? null,
    noteAtLowest: !!form.noteAtLowest,
    questions: visibleQuestions(form.questions as SnapQuestion[], a.raterType),
    answers: (Array.isArray(a.answers) ? a.answers : []) as unknown as Answer[],
    raterName: displayName(a.rater),
  };
}

/** HR saves or submits answers for a rater (same checks as the rater's own screen); the audit log records who did it. */
export async function saveAssignmentAsHr(
  companyId: string,
  session: AccessClaims,
  roundId: string,
  assignmentId: string,
  input: { answers: { questionId: string; value: unknown; note?: string }[]; submit: boolean },
  meta?: Meta,
) {
  const { a, form } = await loadForHr(companyId, roundId, assignmentId);
  if (a.participant.round.status !== "OPEN") throw BadRequest("รอบนี้ปิดแล้ว");
  if (a.status === "SUBMITTED") throw BadRequest("ส่งผลประเมินแล้ว แก้ไขไม่ได้");
  const answers = cleanAnswers(form.questions as SnapQuestion[], a.raterType, input.answers, form.ratingMax);
  if (input.submit) {
    const missing = unansweredRequired(form.questions as SnapQuestion[], a.raterType, answers, { noteAtLowest: !!form.noteAtLowest });
    if (missing.length) throw BadRequest(`ยังส่งไม่ได้ ตอบ${joinMissing(missing)} ก่อน`);
  }
  const status = draftStatus(input.submit, answers.length);
  const saved = await prisma.appraisalAssignment.updateMany({
    where: { id: assignmentId, status: { not: "SUBMITTED" } },
    data: {
      answers: answers as unknown as Prisma.InputJsonValue,
      status,
      startedAt: status === "PENDING" ? null : a.status === "PENDING" ? new Date() : undefined,
      submittedAt: input.submit ? new Date() : null,
      submittedByUserId: input.submit ? session.sub : null,
    },
  });
  if (saved.count !== 1) throw BadRequest("ส่งผลประเมินแล้ว แก้ไขไม่ได้");
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: input.submit ? "appraisal_assignment.submit_on_behalf" : "appraisal_assignment.save_on_behalf",
    entity: "AppraisalAssignment",
    entityId: assignmentId,
    ...meta,
  });
  return { id: assignmentId, status, answered: answers.length };
}
