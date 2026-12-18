import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { Forbidden, NotFound } from "@/lib/api/errors";
import type { AccessClaims } from "@/lib/auth/jwt";
import { isCompanyWideEmployeeViewer } from "@/features/employee/service";
import { createNotification, notifyPermissionHolders } from "@/features/notification/service";
import { bangkokParts } from "@/lib/datetime";
import { displayName } from "@/lib/format";
import type { EmployeeDocumentCreateInput, EmployeeDocumentExpiryInput } from "./schema";
import { EXPIRY_REMINDER_TYPES, EXPIRY_REMINDER_STAGES, daysUntilExpiry, dueReminderStage, expiryReminderText } from "./expiry";

type Meta = { ip?: string; userAgent?: string };

const documentSelect = {
  id: true,
  type: true,
  label: true,
  fileUrl: true,
  expiresAt: true,
  uploadedAt: true,
} as const;

/** A @db.Date column comes back as UTC midnight; the API sends it as YYYY-MM-DD. */
const toItem = <T extends { expiresAt: Date | null }>(doc: T) => ({ ...doc, expiresAt: doc.expiresAt ? doc.expiresAt.toISOString().slice(0, 10) : null });
const toDate = (v: string | null | undefined) => (v ? new Date(`${v}T00:00:00Z`) : null);

export async function listEmployeeDocuments(companyId: string, employeeId: string, session: AccessClaims) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: { id: true, manager: { select: { id: true } } },
  });
  if (!employee) throw NotFound("ไม่พบพนักงาน");

  if (!isCompanyWideEmployeeViewer(session)) {
    const own = employee.id === session.employeeId;
    const managesTarget = employee.manager?.id === session.employeeId;
    if (!own && !managesTarget) throw Forbidden("ดูเอกสารได้เฉพาะทีมของคุณ");
  }

  const docs = await prisma.employeeDocument.findMany({
    where: { employeeId, companyId },
    select: documentSelect,
    orderBy: { uploadedAt: "desc" },
  });
  return docs.map(toItem);
}

export async function addEmployeeDocument(
  companyId: string,
  session: AccessClaims,
  employeeId: string,
  input: EmployeeDocumentCreateInput,
  meta?: Meta,
) {
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, companyId, deletedAt: null }, select: { id: true } });
  if (!employee) throw NotFound("ไม่พบพนักงาน");

  const doc = await prisma.employeeDocument.create({
    data: {
      companyId,
      employeeId,
      type: input.type,
      label: input.label,
      fileUrl: input.fileUrl,
      expiresAt: toDate(input.expiresAt),
      createdById: session.sub,
    },
    select: documentSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "employee_document.create",
    entity: "EmployeeDocument",
    entityId: doc.id,
    after: { employeeId, type: input.type, label: input.label, expiresAt: input.expiresAt ?? null },
    ...meta,
  });

  return toItem(doc);
}

/** Sets or clears a document's expiry date. A new date is reminded again from the start. */
export async function setEmployeeDocumentExpiry(
  companyId: string,
  session: AccessClaims,
  employeeId: string,
  documentId: string,
  input: EmployeeDocumentExpiryInput,
  meta?: Meta,
) {
  const before = await prisma.employeeDocument.findFirst({
    where: { id: documentId, employeeId, companyId },
    select: { id: true, expiresAt: true },
  });
  if (!before) throw NotFound("ไม่พบเอกสาร");

  const beforeDate = before.expiresAt ? before.expiresAt.toISOString().slice(0, 10) : null;
  // The same date again changes nothing: the reminders already sent stay sent.
  if (beforeDate === input.expiresAt) {
    const current = await prisma.employeeDocument.findFirstOrThrow({ where: { id: before.id }, select: documentSelect });
    return toItem(current);
  }

  const doc = await prisma.employeeDocument.update({
    where: { id: before.id },
    data: { expiresAt: toDate(input.expiresAt), expiryReminderStage: null },
    select: documentSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "employee_document.expiry_set",
    entity: "EmployeeDocument",
    entityId: doc.id,
    before: { expiresAt: beforeDate },
    after: { expiresAt: input.expiresAt },
    ...meta,
  });

  return toItem(doc);
}

/**
 * Daily job (Vercel Cron): reminds HR (everyone who can edit employees) and the employee themself when an ID card,
 * contract or work permit is 30 days and then 7 days from its expiry date. Each stage goes out once per document;
 * the stage is claimed before sending and put back if sending fails, so a re-run sends nothing twice and one failure does not stop the other documents.
 */
export async function runDocumentExpiryReminders(now: Date = new Date()) {
  const today = bangkokParts(now).dateUTC;
  const horizon = new Date(today.getTime() + EXPIRY_REMINDER_STAGES[0] * 86_400_000);
  const docs = await prisma.employeeDocument.findMany({
    where: {
      type: { in: [...EXPIRY_REMINDER_TYPES] },
      expiresAt: { gte: today, lte: horizon },
      employee: { deletedAt: null, status: { in: ["ACTIVE", "ON_LEAVE"] } },
    },
    select: {
      id: true,
      companyId: true,
      employeeId: true,
      label: true,
      expiresAt: true,
      expiryReminderStage: true,
      employee: { select: { firstName: true, lastName: true, nickname: true } },
    },
    orderBy: { expiresAt: "asc" },
  });

  let sent = 0;
  let failed = 0;
  for (const doc of docs) {
    const daysLeft = daysUntilExpiry(doc.expiresAt!, today);
    const stage = dueReminderStage(daysLeft, doc.expiryReminderStage);
    if (stage === null) continue;
    // Claim the stage first (only if nobody changed it since we read it), so a re-run or a second run at the same time
    // cannot send it again. If sending fails the claim is undone and the next run retries this document.
    const claimed = await prisma.employeeDocument.updateMany({
      where: { id: doc.id, expiryReminderStage: doc.expiryReminderStage, expiresAt: doc.expiresAt },
      data: { expiryReminderStage: stage },
    });
    if (claimed.count === 0) continue;
    try {
      const link = `/employees/${doc.employeeId}`;
      const name = displayName(doc.employee);
      await notifyPermissionHolders(doc.companyId, "employee:update", doc.employeeId, {
        ...expiryReminderText({ docLabel: doc.label, employeeName: name, daysLeft, forOwner: false }),
        category: "document_expiry",
        link,
      });
      await createNotification(doc.companyId, doc.employeeId, {
        // No link: a regular employee may not open the employee page, and the ask is to bring HR a renewed copy.
        ...expiryReminderText({ docLabel: doc.label, employeeName: name, daysLeft, forOwner: true }),
        category: "document_expiry",
      });
      sent++;
    } catch (err) {
      failed++;
      console.error("document expiry reminder failed", doc.id, err);
      await prisma.employeeDocument
        .updateMany({ where: { id: doc.id, expiryReminderStage: stage }, data: { expiryReminderStage: doc.expiryReminderStage } })
        .catch(() => undefined);
    }
  }
  return { checked: docs.length, reminded: sent, failed, today: today.toISOString().slice(0, 10) };
}

export async function removeEmployeeDocument(
  companyId: string,
  session: AccessClaims,
  employeeId: string,
  documentId: string,
  meta?: Meta,
) {
  const doc = await prisma.employeeDocument.findFirst({
    where: { id: documentId, employeeId, companyId },
    select: { id: true, type: true, label: true },
  });
  if (!doc) throw NotFound("ไม่พบเอกสาร");

  await prisma.employeeDocument.delete({ where: { id: doc.id } });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "employee_document.delete",
    entity: "EmployeeDocument",
    entityId: doc.id,
    before: { employeeId, type: doc.type, label: doc.label },
    ...meta,
  });

  return { ok: true as const };
}
