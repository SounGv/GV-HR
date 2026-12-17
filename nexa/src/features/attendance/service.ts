import { displayName } from "@/lib/format";
import { requireEmployeeId as requireEmployee } from "@/lib/auth/employee";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { AppError, BadRequest, Conflict, NotFound } from "@/lib/api/errors";
import { checkGeofence } from "@/lib/geo";
import { can } from "@/lib/auth/rbac";
import { bangkokParts, lateOrPresent, EARLY_LEAVE_GRACE_MIN } from "@/lib/datetime";
import { resolveShiftMinutes } from "@/lib/attendance-shift";
import { soleBranchId } from "@/lib/branch-mode-server";
import type { AccessClaims } from "@/lib/auth/jwt";
import { broadcastToLineGroups } from "@/lib/integrations/line-group-broadcast";
import { shouldPostScansToLineGroups } from "@/features/notification/line-policy";
import { verifyBranchQr } from "@/lib/branch-qr";
import type { AttendanceListQuery, ClockInput } from "./schema";
import { isEarlyLeaveElapsed, isOpenSessionCurrent, minutesSinceWorkDate } from "./overnight";

const recordSelect = {
  id: true,
  workDate: true,
  clockInAt: true,
  clockOutAt: true,
  clockInLat: true,
  clockInLng: true,
  clockOutLat: true,
  clockOutLng: true,
  clockInDistance: true,
  clockOutDistance: true,
  // The photos themselves are not selected: each is a base64 image of 100 KB or
  // more, so a list of them is megabytes. A list gets `hasClockInPhoto` /
  // `hasClockOutPhoto` instead (see withPhotoFlags) and each image is loaded on
  // its own from /api/attendance/[id]/photo.
  updatedAt: true,
  clockInViaQr: true,
  clockOutViaQr: true,
  breakStartAt: true,
  breakEndAt: true,
  workMode: true,
  moodOut: true,
  earlyLeaveOut: true,
  status: true,
  note: true,
  clockOutNote: true,
} satisfies Prisma.AttendanceRecordSelect;

const recordWithEmployeeSelect = {
  ...recordSelect,
  employee: {
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true, avatarUrl: true },
  },
} satisfies Prisma.AttendanceRecordSelect;

type Meta = { ip?: string; userAgent?: string };

/**
 * Attendance rows are keyed by the calendar date at clock-in (Bangkok time),
 * but clock-out / break actions can happen after midnight for a shift that
 * started the day before (e.g. 22:00–06:00). Look for an open session (clocked
 * in, not yet clocked out) on today's date first, then fall back to
 * yesterday's — otherwise an overnight shift can never clock out through the
 * normal flow once the calendar date rolls over. The fallback applies only when
 * today has no clock-in and yesterday's session is still current (16 hours).
 */
async function findOpenAttendanceRecord(employeeId: string, todayUTC: Date) {
  const select = {
    id: true,
    workDate: true,
    clockInAt: true,
    clockOutAt: true,
    workMode: true,
    breakStartAt: true,
    breakEndAt: true,
  } satisfies Prisma.AttendanceRecordSelect;

  const today = await prisma.attendanceRecord.findUnique({
    where: { employeeId_workDate: { employeeId, workDate: todayUTC } },
    select,
  });
  // Today already has a clock-in (open or closed): that is the day being acted on. Falling back here
  // would let a second clock-out close yesterday's forgotten record instead.
  if (today?.clockInAt) return today;

  // No clock-in today: yesterday's open record counts only while it is still the running shift
  // (the same 16-hour rule getToday uses), not a clock-out forgotten days ago.
  const yesterdayUTC = new Date(todayUTC.getTime() - 24 * 60 * 60 * 1000);
  const yesterday = await prisma.attendanceRecord.findUnique({
    where: { employeeId_workDate: { employeeId, workDate: yesterdayUTC } },
    select,
  });
  if (yesterday?.clockInAt && !yesterday.clockOutAt && isOpenSessionCurrent(yesterday.clockInAt, new Date())) {
    return yesterday;
  }

  return today ?? null;
}

function requireEmployeeId(session: AccessClaims): string {
  return requireEmployee(session, "บัญชีนี้ไม่ได้ผูกกับข้อมูลพนักงาน จึงลงเวลาไม่ได้ แจ้ง HR ให้ผูกบัญชี");
}

/** Load the employee + branch geofence, or throw. */
async function loadEmployeeWithBranch(companyId: string, employeeId: string) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      nickname: true,
      branch: { select: { id: true, name: true, lat: true, lng: true, radiusMeters: true } },
    },
  });
  if (!employee) throw NotFound("ไม่พบข้อมูลพนักงาน");
  return employee;
}

/**
 * Check a scanned branch QR and return the branch id the scan counts for. It must be the employee's own branch.
 * An employee with no branch who scans the QR of the company's only live branch is accepted as that branch
 * (people saved before single-branch mode filled the branch in). GPS rules for them are unchanged.
 */
async function verifyQrBranch(companyId: string, employeeBranchId: string | null, scannedQr: string): Promise<string> {
  // The scan is proof of standing at the office only when the code carries the server's signature; a bare branch id
  // (which any employee can read from their own profile) is refused.
  const qrBranchId = verifyBranchQr(scannedQr);
  if (!qrBranchId) throw BadRequest("QR ไม่ถูกต้องหรือเป็นรุ่นเก่า ให้ HR พิมพ์ QR ใหม่จากหน้าสำนักงาน");
  if (qrBranchId === employeeBranchId) return qrBranchId;
  if (!employeeBranchId && (await soleBranchId(companyId)) === qrBranchId) return qrBranchId;
  throw BadRequest("QR นี้เป็นของสำนักงานอื่น สแกน QR ของสำนักงานที่คุณสังกัด");
}

/**
 * Enforce the branch geofence.
 *  - No geofence configured on the branch → location isn't needed, skip.
 *  - Geofence configured but no GPS point supplied → ask the user to enable GPS.
 *  - Geofence configured + point → must be within the radius.
 */
/**
 * Enforce the branch geofence. Returns the measured distance and whether the
 * point is outside the radius. Being outside is NOT a hard error here — the
 * caller decides (allow with an off-site reason, otherwise reject). Missing GPS
 * on a geofenced branch is still a hard error.
 */
function enforceGeofence(
  branch: { name: string; lat: number | null; lng: number | null; radiusMeters: number | null } | null,
  point: ClockInput,
): { distance: number | null; outside: boolean; branchName: string | null } {
  const hasGeofence =
    !!branch && branch.lat != null && branch.lng != null && branch.radiusMeters != null;
  if (!hasGeofence) {
    return { distance: null, outside: false, branchName: branch?.name ?? null };
  }
  if (point.lat == null || point.lng == null) {
    throw BadRequest(
      `ลงเวลาที่ ${branch!.name} ต้องใช้ตำแหน่ง เปิด GPS แล้วอนุญาตตำแหน่ง แล้วลองใหม่`,
    );
  }
  const { distance, withinRadius } = checkGeofence(
    { lat: point.lat, lng: point.lng },
    { lat: branch!.lat!, lng: branch!.lng!, radiusMeters: branch!.radiusMeters! },
  );
  return { distance, outside: !withinRadius, branchName: branch!.name };
}

/**
 * When outside the geofence: the employee needs `attendance:offsite` at all —
 * without it, reject outright with `details.offsite/permitted:false` so the
 * client shows a hard "contact HR" screen, no reason field. With the
 * permission, require an off-site reason instead — reject with
 * `details.offsite/permitted:true` so the client prompts for it. With both
 * permission and a reason, return the note to store on the record.
 */
function resolveOffsite(
  geo: { distance: number | null; outside: boolean; branchName: string | null },
  reason: string | null | undefined,
  permitted: boolean,
): string | null {
  if (!geo.outside) return null;
  const distance = Math.round(geo.distance ?? 0);
  if (!permitted) {
    throw new AppError(
      "FORBIDDEN",
      403,
      `อยู่ห่างสำนักงาน ${distance} เมตร ลงเวลานอกพื้นที่ไม่ได้ เข้าไปในพื้นที่แล้วลองใหม่ หรือขอสิทธิ์จาก HR`,
      { offsite: true, permitted: false, distance, branchName: geo.branchName },
    );
  }
  const trimmed = reason?.trim();
  if (!trimmed) {
    throw new AppError(
      "FORBIDDEN",
      403,
      `อยู่นอกพื้นที่ ${geo.branchName ?? ""} ห่าง ${distance} เมตร ใส่เหตุผลแล้วกด ยืนยันลงเวลาเข้างาน`,
      { offsite: true, permitted: true, distance, branchName: geo.branchName },
    );
  }
  return `ทำงานนอกสถานที่ (ห่าง ${distance} ม.): ${trimmed}`;
}

/**
 * Clock-out is never refused for being off-site (people leave for a customer or a
 * job outside), but HR should see it: outside the geofence the record gets the
 * distance plus the employee's optional reason. Inside, nothing is stored even if
 * a reason was sent.
 */
export function offsiteClockOutNote(outside: boolean, distance: number | null, reason: string | null | undefined): string | null {
  if (!outside) return null;
  const head = `นอกพื้นที่ (ห่าง ${Math.round(distance ?? 0)} ม.)`;
  const trimmed = reason?.trim();
  return trimmed ? `${head}: ${trimmed}` : head;
}

export async function getToday(companyId: string, session: AccessClaims) {
  const employeeId = requireEmployeeId(session);
  const { dateUTC } = bangkokParts();
  // Sequential, not Promise.all — this app's pooled connection runs with
  // connection_limit=1, so concurrent Prisma calls can throw P2024 instead
  // of both completing.
  let record = await prisma.attendanceRecord.findFirst({
    where: { companyId, employeeId, workDate: dateUTC, deletedAt: null },
    select: recordSelect,
  });
  // Past midnight on an overnight shift (or OT) today has no scan yet, but
  // yesterday's row is still open: show it so the card offers clock-out
  // instead of starting a second record. A row open for more than 16 hours is a
  // forgotten clock-out, so a normal day shift still sees clock-in next morning.
  if (!record?.clockInAt) {
    const yesterday = await prisma.attendanceRecord.findFirst({
      where: {
        companyId,
        employeeId,
        workDate: new Date(dateUTC.getTime() - 24 * 60 * 60 * 1000),
        deletedAt: null,
        clockInAt: { not: null },
        clockOutAt: null,
      },
      select: recordSelect,
    });
    if (yesterday?.clockInAt && isOpenSessionCurrent(yesterday.clockInAt, new Date())) record = yesterday;
  }
  const employee = await loadEmployeeWithBranch(companyId, employeeId);
  return { record, branch: employee.branch };
}

export async function clockIn(
  companyId: string,
  session: AccessClaims,
  input: ClockInput,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  const employee = await loadEmployeeWithBranch(companyId, employeeId);
  const isWfh = input.workMode === "WFH";

  // Scanning the branch's own QR code is treated the same as being inside the
  // geofence — it's a physical-presence proof, so GPS distance isn't required.
  let qrVerified = false;
  let qrBranchId: string | null = null;
  if (input.qrBranchId) {
    qrBranchId = await verifyQrBranch(companyId, employee.branch?.id ?? null, input.qrBranchId);
    qrVerified = true;
  }

  // WFH counts as clocking in outside the area (owner, 5 Dec 2026), so it needs
  // `attendance:offsite` like any off-site clock-in, and is refused the same way
  // (403 with details.offsite/permitted:false) when that permission is missing.
  // With the permission it stays a declared exception: no distance check, and
  // the reason field is optional (HR asked for a place to say why, 16 Dec 2026).
  if (isWfh && !qrVerified && !can(session.perms, "attendance:offsite")) {
    throw new AppError(
      "FORBIDDEN",
      403,
      "ลงเวลาแบบ WFH นับเป็นการลงเวลานอกพื้นที่ คุณยังไม่มีสิทธิ์นี้ ลงเวลาที่สำนักงาน หรือขอสิทธิ์จาก HR",
      { offsite: true, permitted: false, wfh: true, distance: null, branchName: employee.branch?.name ?? null },
    );
  }
  const geo =
    isWfh || qrVerified
      ? { distance: null, outside: false, branchName: employee.branch?.name ?? null }
      : enforceGeofence(employee.branch, input);
  const offsiteNote =
    isWfh || qrVerified ? null : resolveOffsite(geo, input.offsiteReason, can(session.perms, "attendance:offsite"));
  const distance = geo.distance;
  // OUTSIDE is never chosen by the employee — it's derived from actually
  // being outside the geofence with a declared reason, not the ONSITE/WFH
  // toggle they picked before attempting to clock in.
  const resolvedWorkMode = offsiteNote ? "OUTSIDE" : input.workMode ?? "ONSITE";
  // A WFH day may carry the employee's own note; it goes where the off-site
  // reason would, since WFH and OUTSIDE never apply to the same clock-in.
  const wfhNote = isWfh && !qrVerified ? input.offsiteReason?.trim() || null : null;
  const clockInNote = offsiteNote ?? wfhNote;

  const bp = bangkokParts();
  const now = new Date();
  const workDate = bp.dateUTC;

  const shift = await resolveShiftMinutes(employeeId, workDate);
  const status = lateOrPresent(bp.minutesOfDay, shift.startMin);

  // Guard against a genuine "already clocked in" duplicate atomically, not
  // via a separate read-then-write: two near-simultaneous clock-in calls
  // (e.g. a client retry on a flaky connection) could both pass a plain read
  // check before either commits, and the loser would silently overwrite the
  // winner's clockInAt/photo/location instead of being rejected. Update only
  // matches a row that exists with no clock-in yet (e.g. one an attendance
  // correction created with just a clock-out) — genuinely not a duplicate.
  const { count } = await prisma.attendanceRecord.updateMany({
    where: { employeeId, workDate, clockInAt: null },
    data: {
      clockInAt: now,
      clockInLat: input.lat ?? null,
      clockInLng: input.lng ?? null,
      clockInDistance: distance,
      clockInAccuracy: input.accuracy ?? null,
      clockInPhotoUrl: input.photo ?? null,
      clockInDevice: input.device ?? null,
      clockInBranchId: employee.branch?.id ?? qrBranchId,
      clockInViaQr: qrVerified,
      workMode: resolvedWorkMode,
      ...(clockInNote ? { note: clockInNote } : {}),
      status,
      updatedById: session.sub,
    },
  });
  if (count === 0) {
    // No row with clockInAt: null matched — either no row exists yet (create
    // it) or one already exists with a real clock-in (the unique constraint
    // on employeeId_workDate makes create() fail atomically in that case,
    // so a genuine race here can't let a second create() sneak through).
    try {
      await prisma.attendanceRecord.create({
        data: {
          companyId,
          employeeId,
          workDate,
          clockInAt: now,
          clockInLat: input.lat ?? null,
          clockInLng: input.lng ?? null,
          clockInDistance: distance,
          clockInAccuracy: input.accuracy ?? null,
          clockInPhotoUrl: input.photo ?? null,
          clockInDevice: input.device ?? null,
          clockInBranchId: employee.branch?.id ?? qrBranchId,
          clockInViaQr: qrVerified,
          workMode: resolvedWorkMode,
          note: clockInNote,
          status,
          createdById: session.sub,
          updatedById: session.sub,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw Conflict("คุณได้ลงเวลาเข้างานแล้ววันนี้");
      }
      throw err;
    }
  }
  const record = await prisma.attendanceRecord.findUniqueOrThrow({
    where: { employeeId_workDate: { employeeId, workDate } },
    select: recordSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "attendance.clock_in",
    entity: "AttendanceRecord",
    entityId: record.id,
    after: { status, distance },
    ...meta,
  });

  const clockInTimeLabel = `${String(bp.hour).padStart(2, "0")}:${String(bp.minute).padStart(2, "0")}`;
  // Off by default: a post per scan is thousands of LINE messages a month (see shouldPostScansToLineGroups).
  if (shouldPostScansToLineGroups()) {
    await broadcastToLineGroups(
      companyId,
      "hr-alerts",
      `🟢 ${displayName(employee)} ลงเวลาเข้างานแล้ว เวลา ${clockInTimeLabel}` +
        (status === "LATE" ? " (มาสาย)" : "") +
        (employee.branch?.name ? `\n${employee.branch.name}` : ""),
        "attendance",
    );
  }

  return record;
}

export async function clockOut(
  companyId: string,
  session: AccessClaims,
  input: ClockInput,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  const employee = await loadEmployeeWithBranch(companyId, employeeId);

  const bp = bangkokParts();
  const existing = await findOpenAttendanceRecord(employeeId, bp.dateUTC);
  if (!existing?.clockInAt) throw BadRequest("ยังไม่ได้ลงเวลาเข้างานวันนี้");
  if (existing.clockOutAt) throw Conflict("คุณได้ลงเวลาออกงานแล้ววันนี้");

  const shift = await resolveShiftMinutes(employeeId, existing.workDate);

  let qrVerified = false;
  if (input.qrBranchId) {
    await verifyQrBranch(companyId, employee.branch?.id ?? null, input.qrBranchId);
    qrVerified = true;
  }

  // Distance is recorded for clock-out but not enforced (don't trap people in);
  // skip it entirely for a day declared as WFH at clock-in, or when the branch
  // QR was scanned (physical presence already proven).
  let distance: number | null = null;
  let outside = false;
  if (
    existing.workMode !== "WFH" &&
    !qrVerified &&
    input.lat != null &&
    input.lng != null &&
    employee.branch?.lat != null &&
    employee.branch.lng != null &&
    employee.branch.radiusMeters != null
  ) {
    const fence = checkGeofence(
      { lat: input.lat, lng: input.lng },
      {
        lat: employee.branch.lat,
        lng: employee.branch.lng,
        radiusMeters: employee.branch.radiusMeters,
      },
    );
    distance = fence.distance;
    outside = !fence.withinRadius;
  }
  const clockOutNote = offsiteClockOutNote(outside, distance, input.offsiteReason);

  // Guarded write: a double tap or retry must not overwrite the first clock-out's time, photo and place.
  // Early leave is measured from the start of the work date so an overnight shift or OT past midnight is not "early".
  const now = new Date();
  const { count } = await prisma.attendanceRecord.updateMany({
    where: { id: existing.id, clockOutAt: null },
    data: {
      clockOutAt: now,
      clockOutLat: input.lat ?? null,
      clockOutLng: input.lng ?? null,
      clockOutDistance: distance,
      clockOutAccuracy: input.accuracy ?? null,
      clockOutPhotoUrl: input.photo ?? null,
      clockOutDevice: input.device ?? null,
      clockOutViaQr: qrVerified,
      clockOutNote,
      moodOut: input.mood ?? undefined,
      earlyLeaveOut: isEarlyLeaveElapsed(minutesSinceWorkDate(now, existing.workDate), shift, EARLY_LEAVE_GRACE_MIN),
      updatedById: session.sub,
    },
  });
  if (count === 0) throw Conflict("คุณได้ลงเวลาออกงานแล้ววันนี้");
  const record = await prisma.attendanceRecord.findUniqueOrThrow({
    where: { id: existing.id },
    select: recordSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "attendance.clock_out",
    entity: "AttendanceRecord",
    entityId: record.id,
    ...meta,
  });

  const clockOutTimeLabel = `${String(bp.hour).padStart(2, "0")}:${String(bp.minute).padStart(2, "0")}`;
  if (shouldPostScansToLineGroups()) {
    await broadcastToLineGroups(
      companyId,
      "hr-alerts",
      `🔴 ${displayName(employee)} ลงเวลาออกงานแล้ว เวลา ${clockOutTimeLabel}` +
        (record.earlyLeaveOut ? " (ออกก่อนเวลา)" : "") +
        (employee.branch?.name ? `\n${employee.branch.name}` : ""),
        "attendance",
    );
  }

  return record;
}

/** One break window per day — a second start before ending the first is rejected. */
export async function startBreak(companyId: string, session: AccessClaims, meta?: Meta) {
  const employeeId = requireEmployeeId(session);
  const { dateUTC } = bangkokParts();
  const existing = await findOpenAttendanceRecord(employeeId, dateUTC);
  if (!existing?.clockInAt) throw BadRequest("ยังไม่ได้ลงเวลาเข้างานวันนี้");
  if (existing.clockOutAt) throw BadRequest("ลงเวลาออกงานแล้ว เริ่มพักไม่ได้");
  if (existing.breakStartAt && !existing.breakEndAt) throw Conflict("กำลังพักอยู่แล้ว");
  if (existing.breakStartAt) throw Conflict("พักไปแล้ววันนี้ พักได้วันละครั้ง");

  // Guarded write: only a row with no break yet and no clock-out matches, so a retry cannot wipe a finished break.
  const { count } = await prisma.attendanceRecord.updateMany({
    where: { id: existing.id, breakStartAt: null, clockOutAt: null },
    data: { breakStartAt: new Date(), breakEndAt: null, updatedById: session.sub },
  });
  if (count === 0) throw Conflict("พักไปแล้ววันนี้ หรือลงเวลาออกงานแล้ว");
  const record = await prisma.attendanceRecord.findUniqueOrThrow({
    where: { id: existing.id },
    select: recordSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "attendance.break_start",
    entity: "AttendanceRecord",
    entityId: record.id,
    ...meta,
  });

  return record;
}

export async function endBreak(companyId: string, session: AccessClaims, meta?: Meta) {
  const employeeId = requireEmployeeId(session);
  const { dateUTC } = bangkokParts();
  const existing = await findOpenAttendanceRecord(employeeId, dateUTC);
  if (!existing?.breakStartAt || existing.breakEndAt) {
    throw BadRequest("ยังไม่ได้เริ่มพัก");
  }

  const { count } = await prisma.attendanceRecord.updateMany({
    where: { id: existing.id, breakStartAt: { not: null }, breakEndAt: null },
    data: { breakEndAt: new Date(), updatedById: session.sub },
  });
  if (count === 0) throw BadRequest("ยังไม่ได้เริ่มพัก");
  const record = await prisma.attendanceRecord.findUniqueOrThrow({
    where: { id: existing.id },
    select: recordSelect,
  });

  await writeAudit({
    companyId,
    actorUserId: session.sub,
    action: "attendance.break_end",
    entity: "AttendanceRecord",
    entityId: record.id,
    ...meta,
  });

  return record;
}

/**
 * Adds `hasClockInPhoto` / `hasClockOutPhoto` to each record without reading the
 * photos: the filter only tests the column for NULL, so the image data is never
 * fetched. Two queries run one after the other (the connection pool holds one).
 */
async function withPhotoFlags<T extends { id: string }>(records: T[]) {
  if (records.length === 0) return [];
  const ids = records.map((r) => r.id);
  const withIn = await prisma.attendanceRecord.findMany({
    where: { id: { in: ids }, clockInPhotoUrl: { not: null } },
    select: { id: true },
  });
  const withOut = await prisma.attendanceRecord.findMany({
    where: { id: { in: ids }, clockOutPhotoUrl: { not: null } },
    select: { id: true },
  });
  const inIds = new Set(withIn.map((r) => r.id));
  const outIds = new Set(withOut.map((r) => r.id));
  return records.map((r) => ({ ...r, hasClockInPhoto: inIds.has(r.id), hasClockOutPhoto: outIds.has(r.id) }));
}

export async function listAttendance(
  companyId: string,
  session: AccessClaims,
  query: AttendanceListQuery,
) {
  let employeeIds: string[] | undefined;

  if (query.scope === "me") {
    employeeIds = [requireEmployeeId(session)];
  } else if (query.scope === "team") {
    const reports = await prisma.employee.findMany({
      where: { companyId, managerId: session.employeeId ?? "__none__", deletedAt: null },
      select: { id: true },
    });
    employeeIds = reports.map((r) => r.id);
    if (employeeIds.length === 0) return [];
  }
  // scope "all" → no employee filter (company-wide)

  const dateFilter: Prisma.AttendanceRecordWhereInput = {};
  if (query.from || query.to) {
    dateFilter.workDate = {
      ...(query.from ? { gte: new Date(query.from) } : {}),
      ...(query.to ? { lte: new Date(query.to) } : {}),
    };
  }

  const withEmployee = query.scope !== "me";

  const records = await prisma.attendanceRecord.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
      ...dateFilter,
    },
    select: withEmployee ? recordWithEmployeeSelect : recordSelect,
    orderBy: { workDate: "desc" },
    take: 200,
  });
  return withPhotoFlags(records);
}
