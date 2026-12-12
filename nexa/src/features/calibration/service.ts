import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest, Forbidden, NotFound } from "@/lib/api/errors";
import { scoreBand } from "@/lib/scoring";
import type { AccessClaims } from "@/lib/auth/jwt";
import type { CalibrationParticipantUpdateInput, CalibrationSessionCreateInput, NineBoxQuery } from "./schema";

type Meta = { ip?: string; userAgent?: string };

/**
 * Wildcard grants like "calibration:*" are expanded into concrete permission
 * keys at seed time, so `session.perms` never literally contains
 * "calibration:*" — checking the real, HR-exclusive "calibration:approve" is
 * what actually distinguishes HR from a Manager (who only holds `:read`).
 */
function isHrLevel(session: AccessClaims): boolean {
  return session.perms.includes("*") || session.perms.includes("calibration:approve");
}

const sessionParticipantSelect = {
  id: true,
  overallScore: true,
  band: true,
  finalizedAt: true,
  calibratedScore: true,
  calibratedBand: true,
  potential: true,
  potentialNote: true,
  employee: {
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true, managerId: true },
  },
} satisfies Prisma.EvaluationParticipantSelect;

export async function listSessions(companyId: string) {
  const rows = await prisma.calibrationSession.findMany({
    where: { companyId },
    select: {
      id: true,
      name: true,
      status: true,
      completedAt: true,
      createdAt: true,
      campaign: { select: { id: true, name: true, cycle: true } },
      _count: { select: { participants: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    status: r.status,
    completedAt: r.completedAt,
    createdAt: r.createdAt,
    campaign: r.campaign,
    participantCount: r._count.participants,
  }));
}

export async function getCalibrationSession(companyId: string, id: string, session: AccessClaims) {
  const row = await prisma.calibrationSession.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      name: true,
      status: true,
      notes: true,
      completedAt: true,
      campaign: { select: { id: true, name: true, cycle: true } },
      participants: { select: sessionParticipantSelect },
    },
  });
  if (!row) throw NotFound("ไม่พบรอบปรับเทียบ");

  const hrLevel = isHrLevel(session);
  const participants = hrLevel
    ? row.participants
    : row.participants.filter((p) => p.employee.managerId === session.employeeId);

  return {
    id: row.id,
    name: row.name,
    status: row.status,
    notes: row.notes,
    completedAt: row.completedAt,
    campaign: row.campaign,
    participants,
  };
}

export async function createSession(
  companyId: string,
  session: AccessClaims,
  input: CalibrationSessionCreateInput,
  meta?: Meta,
) {
  const campaign = await prisma.evaluationCampaign.findFirst({
    where: { id: input.campaignId, companyId, deletedAt: null },
    select: { id: true },
  });
  if (!campaign) throw NotFound("ไม่พบแคมเปญ");

  // One calibration session per campaign: a second one would re-assign every
  // finalized participant and reset the calibrated scores of the first back to
  // the raw scores.
  const existingSession = await prisma.calibrationSession.findFirst({
    where: { companyId, campaignId: input.campaignId },
    select: { id: true },
  });
  if (existingSession) throw BadRequest("แคมเปญนี้มีรอบปรับเทียบอยู่แล้ว");

  const finalizedCount = await prisma.evaluationParticipant.count({
    where: { campaignId: input.campaignId, finalizedAt: { not: null } },
  });
  if (finalizedCount === 0) {
    throw BadRequest("แคมเปญนี้ยังไม่มีผู้เข้าร่วมที่สรุปผลแล้ว");
  }

  // One UPDATE for every finalized participant (a loop of single updates on
  // a one-connection pool can outlast the default 5 s transaction timeout).
  // Only rows not yet in a session are touched, so earlier calibration stays.
  const created = await prisma.$transaction(
    async (tx) => {
      const calibrationSession = await tx.calibrationSession.create({
        data: {
          companyId,
          campaignId: input.campaignId,
          name: input.name,
          facilitatorEmployeeId: session.employeeId ?? null,
        },
        select: { id: true },
      });

      await tx.$executeRaw`
        UPDATE "evaluation_participants"
        SET "calibrationSessionId" = ${calibrationSession.id},
            "calibratedScore" = "overallScore",
            "calibratedBand" = "band"
        WHERE "campaignId" = ${input.campaignId}
          AND "finalizedAt" IS NOT NULL
          AND "calibrationSessionId" IS NULL
      `;

      return calibrationSession;
    },
    { timeout: 20_000, maxWait: 10_000 },
  );

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "calibration.create_session",
    entity: "CalibrationSession",
    entityId: created.id,
    after: { name: input.name, campaignId: input.campaignId },
    ...meta,
  });

  return { id: created.id };
}

export async function updateParticipantCalibration(
  companyId: string,
  session: AccessClaims,
  calibrationSessionId: string,
  participantId: string,
  input: CalibrationParticipantUpdateInput,
  meta?: Meta,
) {
  const participant = await prisma.evaluationParticipant.findFirst({
    where: { id: participantId, campaign: { companyId, deletedAt: null } },
    select: {
      id: true,
      calibratedScore: true,
      calibratedBand: true,
      calibrationSessionId: true,
      employee: { select: { managerId: true } },
      calibrationSession: { select: { status: true } },
    },
  });
  if (!participant) throw NotFound("ไม่พบผู้เข้าร่วมการประเมิน");

  const hrLevel = isHrLevel(session);
  const managesTarget = participant.employee.managerId === session.employeeId;
  if (!hrLevel && !managesTarget) {
    throw Forbidden("ปรับเทียบได้เฉพาะทีมที่คุณดูแล");
  }

  // The participant must sit in the open session named by the URL: outside a
  // session nothing has been finalized or put up for calibration yet.
  if (participant.calibrationSessionId !== calibrationSessionId || !participant.calibrationSession) {
    throw BadRequest("ผู้เข้าร่วมคนนี้ไม่ได้อยู่ในรอบปรับเทียบนี้");
  }
  if (participant.calibrationSession.status === "COMPLETED") {
    throw BadRequest("รอบปรับเทียบนี้เสร็จสิ้นแล้ว");
  }

  // Score and band are HR's call (calibration:update); a manager may only set
  // potential. The form sends the stored score back unchanged, so an equal
  // value is not a change.
  const canSetScore = session.perms.includes("*") || session.perms.includes("calibration:update");
  const scoreChanged = input.calibratedScore !== undefined && input.calibratedScore !== participant.calibratedScore;
  const bandChanged = input.calibratedBand !== undefined && input.calibratedBand !== participant.calibratedBand;
  if (!canSetScore && (scoreChanged || bandChanged)) {
    throw Forbidden("ปรับคะแนนได้เฉพาะ HR หัวหน้าตั้งได้เฉพาะศักยภาพ");
  }

  const calibratedBand = !canSetScore
    ? undefined
    : (input.calibratedBand ?? (input.calibratedScore !== undefined ? scoreBand(input.calibratedScore) : undefined));

  await prisma.evaluationParticipant.update({
    where: { id: participantId },
    data: {
      ...(canSetScore && input.calibratedScore !== undefined ? { calibratedScore: input.calibratedScore } : {}),
      ...(calibratedBand !== undefined ? { calibratedBand } : {}),
      ...(input.potential !== undefined ? { potential: input.potential } : {}),
      ...(input.potentialNote !== undefined ? { potentialNote: input.potentialNote } : {}),
    },
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "calibration.update_participant",
    entity: "EvaluationParticipant",
    entityId: participantId,
    after: input,
    ...meta,
  });

  return { ok: true as const };
}

export async function completeSession(companyId: string, session: AccessClaims, id: string, meta?: Meta) {
  const existing = await prisma.calibrationSession.findFirst({
    where: { id, companyId },
    select: { id: true, status: true },
  });
  if (!existing) throw NotFound("ไม่พบรอบปรับเทียบ");
  if (existing.status === "COMPLETED") throw BadRequest("รอบปรับเทียบนี้เสร็จสิ้นแล้ว");

  await prisma.calibrationSession.update({
    where: { id },
    data: { status: "COMPLETED", completedAt: new Date() },
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "calibration.complete_session",
    entity: "CalibrationSession",
    entityId: id,
    ...meta,
  });

  return { ok: true as const };
}

type PerfTier = "LOW" | "MEDIUM" | "HIGH";

function performanceTier(band: string | null): PerfTier {
  if (band === "ดีเยี่ยม" || band === "ดี") return "HIGH";
  if (band === "ปานกลาง") return "MEDIUM";
  return "LOW";
}

export async function getNineBoxGrid(companyId: string, session: AccessClaims, query: NineBoxQuery) {
  const hrLevel = isHrLevel(session);
  const employees = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      // A login with no employee record must see nobody: an undefined managerId would drop the filter and list the company.
      ...(hrLevel ? {} : { managerId: session.employeeId ?? "__none__" }),
    },
    select: { id: true },
  });
  const visibleIds = employees.map((e) => e.id);

  const cells: Record<PerfTier, Record<PerfTier, unknown[]>> = {
    HIGH: { LOW: [], MEDIUM: [], HIGH: [] },
    MEDIUM: { LOW: [], MEDIUM: [], HIGH: [] },
    LOW: { LOW: [], MEDIUM: [], HIGH: [] },
  };
  if (visibleIds.length === 0) return cells;

  const rows = await prisma.evaluationParticipant.findMany({
    where: {
      employeeId: { in: visibleIds },
      potential: { not: null },
      campaign: { companyId, deletedAt: null, ...(query.campaignId ? { id: query.campaignId } : {}) },
    },
    select: {
      employeeId: true,
      band: true,
      calibratedBand: true,
      potential: true,
      employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true } },
      campaign: { select: { startDate: true } },
    },
    orderBy: { campaign: { startDate: "desc" } },
  });

  const latestByEmployee = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    if (!latestByEmployee.has(row.employeeId)) latestByEmployee.set(row.employeeId, row);
  }

  for (const row of latestByEmployee.values()) {
    const perfTier = performanceTier(row.calibratedBand ?? row.band);
    const potentialTier = row.potential as PerfTier;
    cells[potentialTier][perfTier].push(row.employee);
  }

  return cells;
}
