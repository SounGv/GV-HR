import { displayName, formatDate } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/features/notification/service";
import { broadcastToLineGroups } from "@/lib/integrations/line-group-broadcast";

interface Flagged {
  employeeId: string;
  name: string;
  managerId: string | null;
  issue: "no_clock_out" | "no_scan_at_all";
}

/**
 * Checks the most recently completed business day (Bangkok "yesterday") for
 * two things: clocked in but never clocked out ("ยังไม่มีเวลาออกงาน"), and no
 * attendance record at all with no approved leave covering the day
 * ("ไม่มีข้อมูลลงเวลาเลย" — could be a forgotten scan, could be a genuine
 * unexcused absence; phrased as "needs checking", never asserted as fact).
 *
 * Sunday is skipped for everyone. Saturday "no scan at all" only flags people
 * who have a ShiftAssignment that day (เสาร์เว้นเสาร์ with no roster row stays
 * quiet). Daily-wage staff (DAILY_WORKER / compensation DAILY) are never in
 * that Saturday count — they are paid by punch, not by a Saturday roster.
 * "No clock-out" still flags whoever did clock in. Company holidays are skipped
 * per company.
 *
 * Notifies the employee (link to submit a correction) and their manager
 * in-app, plus one consolidated LINE group summary per company — never one
 * message per person, so a bad day for 10 people doesn't spam the group
 * with 10 separate pushes. Meant to run once daily via Vercel Cron, in the
 * morning (see vercel.json + src/app/api/cron/attendance-check/route.ts).
 */
export async function checkMissedScans(): Promise<{ checked: number; flagged: number }> {
  const nowBangkok = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const yesterday = new Date(
    Date.UTC(nowBangkok.getUTCFullYear(), nowBangkok.getUTCMonth(), nowBangkok.getUTCDate() - 1),
  );
  if (yesterday.getUTCDay() === 0) return { checked: 0, flagged: 0 }; // Sunday — universal day off
  // What people read ("12 ธ.ค. 2569"). The re-run check below and the titles use this same label,
  // so the de-duplication keeps working; any date maths uses `yesterday`.
  const thaiDate = formatDate(yesterday);

  const companies = await prisma.company.findMany({ select: { id: true } });
  let checked = 0;
  let flagged = 0;

  // One company failing (a database error, a slow LINE push) must not stop the others from being checked.
  for (const company of companies) try {
    const holiday = await prisma.holiday.findFirst({
      where: { companyId: company.id, deletedAt: null, date: yesterday },
      select: { id: true },
    });
    if (holiday) continue;

    const employees = await prisma.employee.findMany({
      // Most real employee records have no hireDate on file at all — Prisma's
      // `lte` on a null column never matches, so a plain `hireDate: { lte }`
      // here would silently exclude everyone without one instead of just
      // the (rare) case of someone who genuinely hasn't started yet.
      where: {
        companyId: company.id,
        deletedAt: null,
        status: "ACTIVE",
        OR: [{ hireDate: null }, { hireDate: { lte: yesterday } }],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        nickname: true,
        managerId: true,
        employmentType: true,
        compensationType: true,
      },
    });
    if (employees.length === 0) continue;
    checked += employees.length;

    const twoWeeksBefore = new Date(yesterday.getTime() - 14 * 86_400_000);
    // Sequential, not Promise.all — connection_limit=1.
    const records = await prisma.attendanceRecord.findMany({
      where: { companyId: company.id, deletedAt: null, workDate: yesterday },
      select: { employeeId: true, clockInAt: true, clockOutAt: true },
    });
    const approvedLeaves = await prisma.leaveRequest.findMany({
      where: { companyId: company.id, deletedAt: null, status: "APPROVED", startDate: { lte: yesterday }, endDate: { gte: yesterday } },
      select: { employeeId: true },
    });
    // Real adoption of self-service clock-in is uneven — most employees
    // here have never once used it. Flagging "no scan at all" company-wide
    // would mean re-flagging the same 80-ish never-onboarded people every
    // single day forever, which trains everyone to ignore the alert. Only
    // employees with a recent record (last 14 days) are treated as active
    // app users whose sudden gap is actually notable; everyone else is
    // left out of this specific check (still covered by the separate
    // "no clock-out" check, which only fires for whoever DID clock in).
    const recentActivity = await prisma.attendanceRecord.groupBy({
      by: ["employeeId"],
      where: { companyId: company.id, deletedAt: null, workDate: { gte: twoWeeksBefore, lt: yesterday } },
    });
    const recordByEmployee = new Map(records.map((r) => [r.employeeId, r]));
    const onLeave = new Set(approvedLeaves.map((l) => l.employeeId));
    const recentlyActive = new Set(recentActivity.map((r) => r.employeeId));
    // เสาร์เว้นเสาร์: without a roster of who must come, only people with a
    // Saturday assignment are expected to scan. Mon–Fri stays company-wide.
    const isSaturday = yesterday.getUTCDay() === 6;
    const saturdayRoster = isSaturday
      ? new Set(
          (
            await prisma.shiftAssignment.findMany({
              where: { companyId: company.id, date: yesterday },
              select: { employeeId: true },
            })
          ).map((a) => a.employeeId),
        )
      : null;

    const results: Flagged[] = [];
    for (const e of employees) {
      if (onLeave.has(e.id)) continue;
      const rec = recordByEmployee.get(e.id);
      const name = displayName(e);
      if (rec?.clockInAt && !rec.clockOutAt) {
        results.push({ employeeId: e.id, name, managerId: e.managerId, issue: "no_clock_out" });
      } else if (!rec && recentlyActive.has(e.id)) {
        const isDaily = e.employmentType === "DAILY_WORKER" || e.compensationType === "DAILY";
        if (isSaturday && isDaily) continue;
        if (saturdayRoster && !saturdayRoster.has(e.id)) continue;
        results.push({ employeeId: e.id, name, managerId: e.managerId, issue: "no_scan_at_all" });
      }
    }
    if (results.length === 0) continue;

    // A second run for the same day (a Vercel retry, someone opening the URL by hand) must not alert the same
    // people again: whoever already has this day's alert is skipped, and when nobody is new the group summary is not resent.
    const alreadyAlerted = new Set(
      (
        await prisma.notification.findMany({
          where: {
            companyId: company.id,
            employeeId: { in: results.map((r) => r.employeeId) },
            category: "attendance",
            link: "/attendance/corrections",
            title: { contains: `เมื่อวันที่ ${thaiDate}` },
          },
          select: { employeeId: true },
        })
      ).map((n) => n.employeeId),
    );
    const fresh = results.filter((r) => !alreadyAlerted.has(r.employeeId));
    if (fresh.length === 0) continue;
    flagged += fresh.length;

    // Sequential — the pooled DB connection (connection_limit=1) can't
    // afford concurrent notification writes.
    for (const r of fresh) {
      const issueLabel = r.issue === "no_clock_out" ? "ยังไม่มีเวลาออกงาน" : "ไม่มีข้อมูลลงเวลาเข้า-ออกงาน";
      // Keep "เมื่อวันที่ {date}" in the title: the re-run check above matches on it.
      await createNotification(company.id, r.employeeId, {
        title: `${issueLabel} เมื่อวันที่ ${thaiDate}`,
        body: "ถ้าลงเวลาไม่ครบจริง กดขอแก้เวลาได้เลย",
        category: "attendance",
        link: "/attendance/corrections",
      });
      if (r.managerId) {
        await createNotification(company.id, r.managerId, {
          title: `${r.name} ${issueLabel}`,
          body: `วันที่ ${thaiDate} ถ้ามีคำขอแก้เวลาส่งมา ตรวจแล้วอนุมัติได้เลย`,
          category: "attendance",
          link: "/attendance/corrections",
          // The group summary below already tells the managers; this copy stays in the app.
          line: false,
        });
      }
    }

    const noClockOut = results.filter((r) => r.issue === "no_clock_out").map((r) => r.name);
    const noScan = results.filter((r) => r.issue === "no_scan_at_all").map((r) => r.name);
    // One name per line: a comma-joined row of names is hard to scan on a phone.
    const lines = [`📋 สรุปการลงเวลาที่ต้องตรวจสอบ วันที่ ${thaiDate}`];
    if (noClockOut.length) lines.push("", `ยังไม่มีเวลาออกงาน ${noClockOut.length} คน`, ...noClockOut);
    if (noScan.length) lines.push("", `ไม่มีข้อมูลลงเวลาเลย ${noScan.length} คน อาจลืมลงเวลาหรือขาดงาน ตรวจสอบก่อน`, ...noScan);
    await broadcastToLineGroups(company.id, "hr-alerts", lines.join("\n"), "attendance");
  } catch (err) {
    console.error("missed-scan check failed for company", company.id, err);
  }

  return { checked, flagged };
}
