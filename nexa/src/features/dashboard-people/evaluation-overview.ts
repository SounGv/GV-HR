import type { Prisma } from "@prisma/client";
import { displayName } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { avatarPaths } from "@/lib/avatar-server";
import { can } from "@/lib/auth/rbac";
import type { AccessClaims } from "@/lib/auth/jwt";
import { bangkokParts } from "@/lib/datetime";
import { getSettings } from "@/features/appraisal-round/results-service";
import { participantScope, viewableEmployeeIds } from "@/features/appraisal-round/viewer-scope";
import { ceilingSummary } from "@/features/appraisal-round/review-rules";
import { compareAverages, daysBetweenIso, sameRaterTypes, scoreSpread, summarizeResults, summarizeRound, type AverageChange, type ResultSummary, type RoundSummary, type SpreadBand } from "./evaluation-rules";

/**
 * What the evaluation section of the home page shows, read from the appraisal rounds HR runs at /appraisal.
 * Nothing here scores anyone: results are shown only after HR has calculated and approved them, and the ranking
 * only to people who may approve. Sequential queries (the connection pool has one slot).
 */

export interface OpenRound {
  id: string;
  name: string;
  /** True for a round that has already closed (only when asked for). */
  closed?: boolean;
  /** Bangkok calendar day the round closes, or null when no end date was set. */
  endIso: string | null;
  daysLeft: number | null;
  summary: RoundSummary;
  href: string;
}

export interface ResultsCard extends ResultSummary {
  roundId: string;
  roundName: string;
  /** People in the round who have no approved result yet. */
  missing: number;
  /** Against the round before this one that also has approved results; null when there is none. */
  change: (AverageChange & { previousName: string }) | null;
  /** Only filled for people who may approve results. */
  top: ResultSummary["top"];
  showRanking: boolean;
  href: string;
}

/** One approved round in short for HR: how the scores spread, and whether they bunch at the top. */
export interface RoundResultBoard {
  roundId: string;
  roundName: string;
  total: number;
  atTop: number;
  /** Half or more of the people are at the top score, so scores cannot tell people apart. */
  ceiling: boolean;
  spread: SpreadBand[];
  href: string;
}

export interface MyTeamTask {
  assignmentId: string;
  roundId: string;
  person: string;
  status: "PENDING" | "IN_PROGRESS" | "SUBMITTED";
}

export interface EvaluationOverview {
  companyWide: boolean;
  open: OpenRound[];
  results: ResultsCard | null;
  /** The latest closed round that nobody has calculated yet (HR only). */
  awaitingCalculation: { id: string; name: string; href: string } | null;
  draftCount: number;
  /** Rounds HR still has to check before they can open them (the daily job makes recurring ones as drafts). */
  drafts: { id: string; name: string; startIso: string | null; href: string }[];
  /** Closed rounds with calculated results that are not all approved yet, newest first (HR and approvers only). */
  awaitingReview: { id: string; name: string; href: string }[];
  /** Full count of rounds waiting for review (may exceed `awaitingReview.length`, which is capped for the card). */
  awaitingReviewCount: number;
  /** Photo and gender of the people listed as waiting, so the lists can show their faces; keyed by employee id. */
  faces: Record<string, { photo: string | null; gender: string | null }>;
  /** Forms the viewer must fill in for their team, in open rounds. */
  myTasks: MyTeamTask[];
  /** Templates HR copies to open a round (HR only); they are not work waiting. */
  templates: { id: string; name: string; href: string }[];
  /** The most recent closed round and how many days ago it ended (HR only). */
  lastClosed: { name: string; endIso: string; daysAgo: number } | null;
  /** The latest approved round and any other approved round that closed within a month of it, newest first. */
  resultsBoard: RoundResultBoard[];
}

const APPROVED = ["APPROVED", "PUBLISHED", "ACKNOWLEDGED"] as const;
const MAX_OPEN_ROUNDS = 3;
const MAX_DRAFTS = 3;
const MAX_REVIEW = 3;
const BOARD_WINDOW_DAYS = 31;

function dayDiff(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

/**
 * @param opts.limitTo narrows the people further (the AI Assistant passes the people its own access scope allows),
 *   so a wider role can never show more through the assistant than it is allowed to.
 */
export async function loadEvaluationOverview(companyId: string, session: AccessClaims, opts: { limitTo?: Set<string>; includeClosed?: boolean } = {}): Promise<EvaluationOverview> {
  const viewable = await viewableEmployeeIds(companyId, session);
  // The people the assistant's own access scope allows narrow the person's view, never widen it.
  const seen = participantScope(viewable, session.employeeId);
  const scope: Prisma.AppraisalParticipantWhereInput = opts.limitTo ? { AND: [seen, { employeeId: { in: [...opts.limitTo] } }] } : seen;
  const today = bangkokParts().dateUTC;

  const openRounds = await prisma.appraisalRound.findMany({
    where: { companyId, deletedAt: null, status: "OPEN" },
    select: { id: true, name: true, endDate: true },
    orderBy: [{ endDate: "asc" }, { createdAt: "asc" }],
    take: MAX_OPEN_ROUNDS,
  });
  const closedRounds = opts.includeClosed
    ? await prisma.appraisalRound.findMany({
        where: { companyId, deletedAt: null, status: "CLOSED" },
        select: { id: true, name: true, endDate: true },
        orderBy: [{ closedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        take: 3,
      })
    : [];
  const rounds = [...openRounds.map((r) => ({ ...r, closed: false })), ...closedRounds.map((r) => ({ ...r, closed: true }))];

  const open: OpenRound[] = [];
  const myTasks: MyTeamTask[] = [];
  for (const r of rounds) {
    const participants = await prisma.appraisalParticipant.findMany({
      where: { roundId: r.id, employee: { deletedAt: null }, ...scope },
      select: {
        departmentName: true,
        employee: { select: { id: true, firstName: true, lastName: true, nickname: true } },
        assignments: { select: { id: true, raterType: true, status: true, raterEmployeeId: true } },
      },
      take: 2000,
    });
    const end = r.endDate ? bangkokParts(r.endDate).dateUTC : null;
    open.push({
      id: r.id,
      name: r.name,
      ...(r.closed ? { closed: true } : {}),
      endIso: end ? end.toISOString().slice(0, 10) : null,
      daysLeft: end ? dayDiff(today, end) : null,
      summary: summarizeRound(
        participants.map((p) => ({
          employeeId: p.employee.id,
          name: displayName(p.employee),
          department: p.departmentName ?? "ไม่ระบุแผนก",
          assignments: p.assignments.map((a) => ({ raterType: a.raterType, status: a.status })),
        })),
      ),
      href: `/appraisal/rounds/${r.id}`,
    });
    // The forms this person has to fill in for people under them (a manager's own queue).
    if (session.employeeId && !r.closed) {
      for (const p of participants) {
        for (const a of p.assignments) {
          if (a.raterEmployeeId === session.employeeId && a.raterType === "MANAGER") {
            myTasks.push({ assignmentId: a.id, roundId: r.id, person: displayName(p.employee), status: a.status });
          }
        }
      }
    }
  }

  const isHr = can(session.perms, "campaign:update");
  const canRank = can(session.perms, "campaign:approve");

  // Results: the most recent round that has approved results in the viewer's scope.
  let results: ResultsCard | null = null;
  const latest = await prisma.appraisalParticipant.findFirst({
    // People removed from the system are left out, the same as in the detailed report, so the averages agree.
    where: { round: { companyId, deletedAt: null }, employee: { deletedAt: null }, resultStatus: { in: [...APPROVED] }, scorePercent: { not: null }, ...scope },
    orderBy: [{ round: { closedAt: { sort: "desc", nulls: "last" } } }, { round: { createdAt: "desc" } }],
    select: { roundId: true, round: { select: { name: true, raterTypes: true, closedAt: true } } },
  });
  if (latest) {
    const rows = await prisma.appraisalParticipant.findMany({
      where: { roundId: latest.roundId, resultStatus: { in: [...APPROVED] }, scorePercent: { not: null }, ...scope },
      select: { departmentName: true, scorePercent: true, grade: true, employee: { select: { id: true, firstName: true, lastName: true, nickname: true } } },
      take: 2000,
    });
    const everyone = await prisma.appraisalParticipant.count({ where: { roundId: latest.roundId, ...scope } });
    const settings = await getSettings(companyId);
    const summary = summarizeResults(
      rows.map((r) => ({
        employeeId: r.employee.id,
        name: displayName(r.employee),
        department: r.departmentName ?? "ไม่ระบุแผนก",
        scorePercent: r.scorePercent as number,
        grade: r.grade,
      })),
      [...settings.bands].sort((a, b) => b.minPercent - a.minPercent).map((b) => b.label),
    );
    let change: ResultsCard["change"] = null;
    if (summary) {
      // Only against an earlier round where the same kind of people rate: managers rating staff is not staff rating managers.
      const earlier = await prisma.appraisalRound.findMany({
        where: { companyId, deletedAt: null, id: { not: latest.roundId }, participants: { some: { employee: { deletedAt: null }, resultStatus: { in: [...APPROVED] }, scorePercent: { not: null }, ...scope } } },
        orderBy: [{ closedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        select: { id: true, name: true, raterTypes: true },
        take: 8,
      });
      const before = earlier.find((r) => sameRaterTypes(r.raterTypes, latest.round.raterTypes));
      if (before) {
        const prev = await prisma.appraisalParticipant.aggregate({
          where: { roundId: before.id, resultStatus: { in: [...APPROVED] }, scorePercent: { not: null }, ...scope },
          _avg: { scorePercent: true },
        });
        if (prev._avg.scorePercent !== null) change = { ...compareAverages(summary.average, Math.round(prev._avg.scorePercent * 10) / 10), previousName: before.name };
      }
    }
    if (summary) {
      results = {
        ...summary,
        roundId: latest.roundId,
        roundName: latest.round.name,
        missing: Math.max(0, everyone - summary.count),
        change,
        top: canRank ? summary.top : [],
        showRanking: canRank,
        href: `/appraisal/rounds/${latest.roundId}`,
      };
    }
  }

  // HR only: a closed round whose results were never calculated.
  let awaitingCalculation: EvaluationOverview["awaitingCalculation"] = null;
  if (isHr) {
    const closed = await prisma.appraisalRound.findFirst({
      where: { companyId, deletedAt: null, status: "CLOSED", participants: { some: {}, none: { resultStatus: { not: "NOT_CALCULATED" } } } },
      orderBy: { closedAt: "desc" },
      select: { id: true, name: true },
    });
    if (closed) awaitingCalculation = { id: closed.id, name: closed.name, href: `/appraisal/rounds/${closed.id}` };
  }

  const draftCount = isHr ? await prisma.appraisalRound.count({ where: { companyId, deletedAt: null, status: "DRAFT", isTemplate: false } }) : 0;
  const drafts: EvaluationOverview["drafts"] = [];
  if (isHr && draftCount > 0) {
    const rows = await prisma.appraisalRound.findMany({
      where: { companyId, deletedAt: null, status: "DRAFT", isTemplate: false },
      select: { id: true, name: true, startDate: true },
      orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      take: MAX_DRAFTS,
    });
    for (const d of rows) {
      drafts.push({ id: d.id, name: d.name, startIso: d.startDate ? bangkokParts(d.startDate).dateUTC.toISOString().slice(0, 10) : null, href: `/appraisal/rounds/${d.id}` });
    }
  }

  // Calculated but not all approved: the review page is where HR adjusts and approves (HR and approvers).
  // Skip the viewer's own CALCULATED row when another result-approver exists; sole-HR still sees their own.
  let excludeOwnFromReview = false;
  if (session.employeeId && (isHr || canRank)) {
    const otherApprovers = await prisma.user.count({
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
    excludeOwnFromReview = otherApprovers > 0;
  }
  const reviewWhere = {
    companyId,
    deletedAt: null,
    status: "CLOSED" as const,
    participants: {
      some: {
        resultStatus: "CALCULATED" as const,
        ...(excludeOwnFromReview && session.employeeId ? { employeeId: { not: session.employeeId } } : {}),
      },
    },
  };
  const awaitingReviewCount = isHr || canRank ? await prisma.appraisalRound.count({ where: reviewWhere }) : 0;
  const awaitingReview: EvaluationOverview["awaitingReview"] = [];
  if (awaitingReviewCount > 0) {
    const toReview = await prisma.appraisalRound.findMany({
      where: reviewWhere,
      orderBy: { closedAt: { sort: "desc", nulls: "last" } },
      select: { id: true, name: true },
      take: MAX_REVIEW,
    });
    for (const r of toReview) awaitingReview.push({ id: r.id, name: r.name, href: `/appraisal/rounds/${r.id}/review` });
  }

  // Faces for the few people the compact card lists as waiting (the first open round's top of the list).
  const faces: EvaluationOverview["faces"] = {};
  const shown = (open.find((r) => !r.closed)?.summary.pendingPeople ?? []).slice(0, 3).map((p) => p.employeeId);
  if (shown.length > 0) {
    const [photos, people] = [
      await avatarPaths(shown),
      await prisma.employee.findMany({ where: { id: { in: shown } }, select: { id: true, gender: true } }),
    ];
    for (const e of people) faces[e.id] = { photo: photos.get(e.id) ?? null, gender: e.gender ?? null };
  }

  // HR only: the templates to copy, and how long since the last round ended.
  const templates: EvaluationOverview["templates"] = [];
  let lastClosed: EvaluationOverview["lastClosed"] = null;
  if (isHr) {
    const tpl = await prisma.appraisalRound.findMany({
      where: { companyId, deletedAt: null, status: "DRAFT", isTemplate: true },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
      take: 4,
    });
    for (const t of tpl) templates.push({ id: t.id, name: t.name.replace(/^แม่แบบ\s*/, ""), href: `/appraisal/rounds/${t.id}` });
    const last = await prisma.appraisalRound.findFirst({
      where: { companyId, deletedAt: null, status: "CLOSED", isTemplate: false },
      orderBy: { closedAt: { sort: "desc", nulls: "last" } },
      select: { name: true, endDate: true, closedAt: true },
    });
    const lastEnd = last ? (last.endDate ?? last.closedAt) : null;
    if (last && lastEnd) {
      const endIso = bangkokParts(lastEnd).dateUTC.toISOString().slice(0, 10);
      const daysAgo = daysBetweenIso(endIso, today.toISOString().slice(0, 10));
      if (daysAgo !== null) lastClosed = { name: last.name, endIso, daysAgo };
    }
  }

  // The score spread of the latest approved round and of any other approved round that closed within a month of it
  // (a monthly cycle has one round per direction), so HR sees them side by side.
  // Only HR's panel shows it, so nobody else pays for the extra queries.
  const resultsBoard: RoundResultBoard[] = [];
  if (latest && isHr) {
    const latestClosed = latest.round.closedAt;
    const near = latestClosed
      ? await prisma.appraisalRound.findMany({
          where: {
            companyId,
            deletedAt: null,
            id: { not: latest.roundId },
            closedAt: { gte: new Date(latestClosed.getTime() - BOARD_WINDOW_DAYS * 86_400_000), lte: new Date(latestClosed.getTime() + BOARD_WINDOW_DAYS * 86_400_000) },
            participants: { some: { resultStatus: { in: [...APPROVED] }, scorePercent: { not: null }, ...scope } },
          },
          orderBy: [{ closedAt: "desc" }, { createdAt: "desc" }],
          select: { id: true, name: true },
          take: 1,
        })
      : [];
    for (const r of [{ id: latest.roundId, name: latest.round.name }, ...near]) {
      const rows = await prisma.appraisalParticipant.findMany({
        where: { roundId: r.id, resultStatus: { in: [...APPROVED] }, scorePercent: { not: null }, ...scope },
        select: { scorePercent: true },
        take: 2000,
      });
      const percents = rows.map((x) => x.scorePercent as number);
      if (percents.length === 0) continue;
      const c = ceilingSummary(percents);
      resultsBoard.push({ roundId: r.id, roundName: r.name, total: c.total, atTop: c.count, ceiling: c.flag, spread: scoreSpread(percents), href: `/appraisal/rounds/${r.id}` });
    }
  }

  return { companyWide: viewable === null && !opts.limitTo, open, results, awaitingCalculation, draftCount, drafts, awaitingReview, awaitingReviewCount, faces, myTasks, templates, lastClosed, resultsBoard };
}
