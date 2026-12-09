import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { getCurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/rbac";
import { NoEmployeeState } from "@/components/shared/states";
import { PageHeader } from "@/components/shared/page-header";
import { MobileAttendanceView } from "@/components/mobile/mobile-attendance-view";
import { DesktopOnly, MobileOnly, MobileScreen } from "@/components/mobile/mobile-screen";
import { ClockCard } from "@/features/attendance/clock-card";
import { AttendanceQuickActions } from "@/features/attendance/quick-actions";
import { AttendanceHistory } from "@/features/attendance/attendance-history";
import { RecognitionTiles } from "@/features/recognition/recognition-tiles";

export const metadata: Metadata = { title: "เข้างาน / ออกงาน" };

export default async function AttendancePage() {
  await requirePagePermission("attendance:read");
  // An account with no employee record has no clock-in of its own: say so, rather than showing two failed loads.
  const user = await getCurrentUser();
  if (!user?.employee) {
    const state = (
      <NoEmployeeState description="จึงไม่มีการลงเวลาของตัวเอง ดูการเข้างานของทุกคนได้ที่หน้าหลักและเมนูรายงาน ถ้าต้องลงเวลา ให้ HR ผูกบัญชีกับข้อมูลพนักงานก่อน" />
    );
    // This path has its own phone layout, so the phone needs its own header here too, or the message is a dead end with no way back.
    return (
      <>
        <MobileOnly>
          <MobileScreen title="เข้างาน / ออกงาน" backHref="/dashboard" contentClassName="p-4">
            {state}
          </MobileScreen>
        </MobileOnly>
        <DesktopOnly className="space-y-6">
          <PageHeader title="เข้างาน / ออกงาน" description="ลงเวลาเข้า-ออกงาน และดูประวัติเวลาทำงานของคุณ" />
          {state}
        </DesktopOnly>
      </>
    );
  }

  return (
    <>
      <MobileOnly>
        <MobileAttendanceView />
      </MobileOnly>
      <DesktopOnly className="space-y-6">
        <PageHeader
          title="เข้างาน / ออกงาน"
          description="ลงเวลาเข้า-ออกงาน และดูประวัติเวลาทำงานของคุณ"
        />
        {/* WFH counts as clocking in outside the area: only people with attendance:offsite get the switch. */}
        <ClockCard canWfh={can(user.permissions, "attendance:offsite")} />
        <RecognitionTiles />
        <AttendanceQuickActions />
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">ประวัติการลงเวลา</h2>
          <AttendanceHistory />
        </div>
      </DesktopOnly>
    </>
  );
}
