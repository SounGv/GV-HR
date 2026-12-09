import type { Metadata } from "next";

import { requirePagePermission } from "@/lib/auth/page-guard";

import { MobileLeaveListView } from "@/components/mobile/mobile-leave-list-view";
import { DesktopOnly, MobileOnly } from "@/components/mobile/mobile-screen";

import { PageHeader } from "@/components/shared/page-header";

import { LeaveView } from "@/features/leave/leave-view";

export const metadata: Metadata = { title: "ประวัติการลา" };

export default async function LeavePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  await requirePagePermission("leave:read");

  const { view } = await searchParams;

  const isOverview = view === "overview";
  const isApprovals = view === "approvals";

  // Overview is one LeaveView for both form factors (MobileContentWrapper shells the phone).
  if (isOverview) {
    return (
      <div className="space-y-6 p-4 md:p-0">
        <PageHeader title="วันลาพนักงาน" description="ขอลา ดูวันลาคงเหลือ และอนุมัติคำขอของทีม" />
        <LeaveView defaultTab="team" />
      </div>
    );
  }

  // Home "รอคุณอนุมัติ" deep-links here so managers land on the decide queue, not "ของฉัน".
  if (isApprovals) {
    return (
      <div className="space-y-6 p-4 md:p-0">
        <PageHeader title="ประวัติการลา" description="ขอลา ดูวันลาคงเหลือ และอนุมัติคำขอของทีม" />
        <LeaveView defaultTab="approvals" />
      </div>
    );
  }

  return (
    <>
      <MobileOnly>
        <MobileLeaveListView />
      </MobileOnly>
      <DesktopOnly className="space-y-6">
        {/* The page title is the menu's name: ประวัติการลา from the side menu. */}
        <PageHeader title="ประวัติการลา" description="ขอลา ดูวันลาคงเหลือ และอนุมัติคำขอของทีม" />
        <LeaveView defaultTab="me" />
      </DesktopOnly>
    </>
  );
}
