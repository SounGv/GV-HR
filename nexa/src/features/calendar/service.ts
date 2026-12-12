import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest, NotFound } from "@/lib/api/errors";
import { displayName } from "@/lib/format";
import { bangkokParts } from "@/lib/datetime";
import type { AccessClaims } from "@/lib/auth/jwt";
import type { CalendarItem, CalendarMonth, MyDayStatus } from "./types";
import type { EventCreateInput, EventUpdateInput } from "./schema";
import { teamScopeFilter } from "@/features/employee/service";
import { ACTIVITY_LOOKBACK_DAYS, usedClockInBy } from "./attendance-activity";

type Meta = { ip?: string; userAgent?: string };

const DAY_MS = 86_400_000;

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function currentMonth(): string {
  // Bangkok month, not the server clock (UTC on Vercel).
  const { year, month } = bangkokParts();
  return `${year}-${String(month).padStart(2, "0")}`;
}

export async function getMonth(
  companyId: string,
  month: string | undefined,
  session: AccessClaims,
): Promise<CalendarMonth> {
  const employeeId = session.employeeId ?? null;
  // Approved leave carries a person's name and dates, so it follows the same team limit as the head-counts beside it: yourself
  // and the people who report to you, everyone for HR and Finance (teamScopeFilter). Holidays, events and training stay company-wide.
  const leaveScope = teamScopeFilter(session);
  const m = month ?? currentMonth();
  const [y, mo] = m.split("-").map(Number);
  const start = new Date(Date.UTC(y, mo - 1, 1));
  const end = new Date(Date.UTC(y, mo, 1)); // exclusive
  const lastDay = new Date(end.getTime() - DAY_MS);

  const items: CalendarItem[] = [];

  const pushRange = (
    idBase: string,
    title: string,
    source: CalendarItem["source"],
    type: string,
    from: Date,
    to: Date,
    opts?: { eventId?: string; href?: string },
  ) => {
    let cur = new Date(Math.max(from.getTime(), start.getTime()));
    const stop = new Date(Math.min(to.getTime(), lastDay.getTime()));
    while (cur.getTime() <= stop.getTime()) {
      const day = iso(cur);
      items.push({ id: `${idBase}-${day}`, title, date: day, source, type, ...opts });
      cur = new Date(cur.getTime() + DAY_MS);
    }
  };

  // Sequential, not Promise.all — this app's pooled connection runs with
  // connection_limit=1, so concurrent Prisma calls can throw P2024 instead
  // of all five completing.
  const holidays = await prisma.holiday.findMany({
    where: { companyId, deletedAt: null, date: { gte: start, lt: end } },
    select: { id: true, name: true, date: true, type: true },
  });
  const leaves = await prisma.leaveRequest.findMany({
    where: {
      companyId,
      deletedAt: null,
      status: "APPROVED",
      startDate: { lt: end },
      endDate: { gte: start },
      ...(leaveScope ? { employee: leaveScope } : {}),
    },
    select: {
      id: true,
      unit: true,
      startDate: true,
      endDate: true,
      employeeId: true,
      employee: { select: { firstName: true, lastName: true, nickname: true } },
    },
  });
  const courses = await prisma.trainingCourse.findMany({
    where: { companyId, deletedAt: null, scheduledDate: { gte: start, lt: end } },
    select: { id: true, title: true, scheduledDate: true },
  });
  const events = await prisma.calendarEvent.findMany({
    where: {
      companyId,
      deletedAt: null,
      startDate: { lt: end },
      OR: [{ endDate: null, startDate: { gte: start } }, { endDate: { gte: start } }],
    },
    select: { id: true, title: true, type: true, startDate: true, endDate: true },
  });
  const evaluations = await prisma.evaluationCampaign.findMany({
    where: {
      companyId,
      deletedAt: null,
      startDate: { lt: end },
      endDate: { gte: start },
    },
    select: { id: true, name: true, startDate: true, endDate: true },
  });
  // Evaluation rounds of the system in use (the campaigns above are the old set, kept while it is held, HR-024). Rounds that were
  // opened or scheduled (or have closed) show from their start to their end date; drafts and the monthly templates are HR's
  // work in progress and stay off the company calendar.
  const rounds = await prisma.appraisalRound.findMany({
    where: {
      companyId,
      deletedAt: null,
      isTemplate: false,
      status: { in: ["SCHEDULED", "OPEN", "CLOSED"] },
      startDate: { lt: end },
      endDate: { gte: start },
    },
    select: { id: true, name: true, startDate: true, endDate: true },
  });

  // Meetings are personal (unlike holidays/leave): only ones the viewer
  // organizes or was invited to and hasn't declined. Before this, an invite
  // you accepted never showed up on the calendar at all.
  const meetings = employeeId
    ? await prisma.meeting.findMany({
        where: {
          companyId,
          deletedAt: null,
          status: "SCHEDULED",
          startAt: { lt: end },
          endAt: { gte: start },
          OR: [
            { organizerEmployeeId: employeeId },
            { attendees: { some: { employeeId, status: { not: "DECLINED" } } } },
          ],
        },
        select: { id: true, title: true, startAt: true, endAt: true },
      })
    : [];
  // Meeting times are instants; the calendar is by Bangkok calendar day.
  const BANGKOK_OFFSET_MS = 7 * 3_600_000;
  const bangkokDay = (d: Date) => {
    const t = new Date(d.getTime() + BANGKOK_OFFSET_MS);
    return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
  };
  for (const mt of meetings) {
    pushRange(`m-${mt.id}`, `นัดประชุม: ${mt.title}`, "meeting", "meeting", bangkokDay(mt.startAt), bangkokDay(mt.endAt), {
      href: `/meetings/${mt.id}`,
    });
  }

  for (const h of holidays) {
    items.push({
      id: `h-${h.id}`,
      title: h.name,
      date: iso(h.date),
      source: "holiday",
      type: h.type,
    });
  }
  for (const l of leaves) {
    pushRange(
      `l-${l.id}`,
      `ลา: ${displayName(l.employee)}`,
      "leave",
      // Not the leave type: sick leave is health data and every calendar reader sees these rows.
      "leave",
      l.startDate,
      l.endDate,
    );
  }
  for (const c of evaluations) {
    // Bare name: the calendar paints SOURCE_LABEL ("ประเมินผล") next to the title.
    pushRange(`ev-${c.id}`, c.name, "evaluation", "campaign", c.startDate, c.endDate, {
      href: `/performance/campaigns/${c.id}`,
    });
  }
  for (const r of rounds) {
    if (!r.startDate || !r.endDate) continue;
    // Everyone can open their own evaluation to-do list; HR reaches the round itself from there or from จัดการประเมิน.
    pushRange(`ar-${r.id}`, r.name, "evaluation", "appraisal", r.startDate, r.endDate, { href: "/appraisal/tasks" });
  }
  for (const c of courses) {
    if (!c.scheduledDate) continue;
    items.push({
      id: `t-${c.id}`,
      title: c.title,
      date: iso(c.scheduledDate),
      source: "training",
      type: "training",
    });
  }
  for (const e of events) {
    pushRange(`e-${e.id}`, e.title, "event", e.type, e.startDate, e.endDate ?? e.startDate, { eventId: e.id });
  }

  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const myStatus = employeeId
    ? await getMyDayStatus(companyId, employeeId, start, lastDay, holidays, leaves)
    : undefined;

  return { month: m, items, myStatus };
}

/** Viewer's own day-by-day attendance status, from today backwards — future days are left unset. */
async function getMyDayStatus(
  companyId: string,
  employeeId: string,
  start: Date,
  lastDay: Date,
  holidays: { date: Date }[],
  leaves: { employeeId: string; unit: string; startDate: Date; endDate: Date }[],
): Promise<Record<string, MyDayStatus>> {
  const todayIsoStr = iso(bangkokParts().dateUTC);
  const rangeEnd = new Date(Math.min(lastDay.getTime(), new Date(`${todayIsoStr}T00:00:00.000Z`).getTime()));
  if (rangeEnd.getTime() < start.getTime()) return {};

  const holidaySet = new Set(holidays.map((h) => iso(h.date)));
  // Hourly leave covers part of a day, so it does not mark the whole day as leave.
  const myLeaves = leaves.filter((l) => l.employeeId === employeeId && l.unit === "DAY");
  const history = await prisma.attendanceRecord.findMany({
    where: { companyId, deletedAt: null, employeeId, workDate: { gte: new Date(start.getTime() - ACTIVITY_LOOKBACK_DAYS * DAY_MS), lte: rangeEnd } },
    select: { workDate: true, clockInAt: true, status: true },
  });
  const records = history.filter((r) => r.workDate.getTime() >= start.getTime());
  const recordByDate = new Map(records.map((r) => [iso(r.workDate), r]));
  // A day with no scan is an absence only once the person had started using the clock-in app: a record on the day or in the
  // ACTIVITY_LOOKBACK_DAYS before it (usedClockInBy, the same rule as the head-counts in the calendar cells and the day panel).
  const recordDays = history.map((r) => r.workDate.getTime());

  const result: Record<string, MyDayStatus> = {};
  for (let cur = new Date(start); cur.getTime() <= rangeEnd.getTime(); cur = new Date(cur.getTime() + DAY_MS)) {
    const day = iso(cur);
    if (holidaySet.has(day)) {
      result[day] = "HOLIDAY";
      continue;
    }
    const onLeave = myLeaves.some((l) => l.startDate.getTime() <= cur.getTime() && cur.getTime() <= l.endDate.getTime());
    if (onLeave) {
      result[day] = "LEAVE";
      continue;
    }
    const rec = recordByDate.get(day);
    if (rec?.clockInAt) {
      result[day] = rec.status === "LATE" ? "LATE" : "PRESENT";
      continue;
    }
    const weekday = cur.getUTCDay();
    if (weekday === 0 || weekday === 6) {
      result[day] = "WEEKEND";
    } else if (day !== todayIsoStr && usedClockInBy(cur.getTime(), recordDays)) {
      // Today with no scan yet is left unset: the day is not over, so it is not absent.
      result[day] = "ABSENT";
    }
  }
  return result;
}

export async function getEvent(companyId: string, id: string) {
  const event = await prisma.calendarEvent.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, title: true, description: true, type: true, startDate: true, endDate: true },
  });
  if (!event) throw NotFound("ไม่พบกิจกรรม");
  return event;
}

export async function createEvent(
  companyId: string,
  session: AccessClaims,
  input: EventCreateInput,
  meta?: Meta,
) {
  const record = await prisma.calendarEvent.create({
    data: {
      companyId,
      title: input.title,
      description: input.description,
      type: input.type,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      createdById: session.sub,
      updatedById: session.sub,
    },
    select: { id: true },
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "calendar.create",
    entity: "CalendarEvent",
    entityId: record.id,
    after: { title: input.title },
    ...meta,
  });
  return record;
}

export async function updateEvent(
  companyId: string,
  session: AccessClaims,
  id: string,
  input: EventUpdateInput,
  meta?: Meta,
) {
  const ev = await prisma.calendarEvent.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true, startDate: true, endDate: true },
  });
  if (!ev) throw NotFound("ไม่พบกิจกรรม");

  // Same rule as creating: the end may not be before the start, judged on what the event will be after this edit.
  const nextStart = input.startDate ?? ev.startDate;
  const nextEnd = input.endDate !== undefined ? input.endDate : ev.endDate;
  if (nextEnd && nextEnd < nextStart) throw BadRequest("วันสิ้นสุดต้องไม่ก่อนวันเริ่ม");

  const record = await prisma.calendarEvent.update({
    where: { id: ev.id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
      ...(input.endDate !== undefined ? { endDate: input.endDate ?? null } : {}),
      updatedById: session.sub,
    },
    select: { id: true },
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "calendar.update",
    entity: "CalendarEvent",
    entityId: ev.id,
    ...meta,
  });
  return record;
}

export async function deleteEvent(
  companyId: string,
  session: AccessClaims,
  id: string,
  meta?: Meta,
) {
  const ev = await prisma.calendarEvent.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { id: true },
  });
  if (!ev) throw NotFound("ไม่พบกิจกรรม");
  await prisma.calendarEvent.update({
    where: { id: ev.id },
    data: { deletedAt: new Date(), updatedById: session.sub },
  });
  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "calendar.delete",
    entity: "CalendarEvent",
    entityId: ev.id,
    ...meta,
  });
  return { ok: true as const };
}
