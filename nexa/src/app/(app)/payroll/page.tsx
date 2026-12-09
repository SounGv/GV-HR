import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { DesktopOnly, MobileOnly } from "@/components/mobile/mobile-screen";
import { MobilePayrollView } from "@/components/mobile/mobile-payroll-view";
import { PayrollView } from "@/features/payroll/payroll-view";

export const metadata: Metadata = { title: "เงินเดือนและสลิป" };

export default async function PayrollPage() {
  // Payroll figures are for HR/finance only (payroll:create / payroll:approve —
  // the same rule as canManagePayroll). Ordinary employees hold just payroll:read,
  // which no longer opens this page.
  await requirePageAnyPermission(["payroll:create", "payroll:approve"]);

  return (
    <>
      <MobileOnly>
        <MobilePayrollView />
      </MobileOnly>
      <DesktopOnly className="space-y-6">
        <PageHeader title="เงินเดือนและสลิป" description="ดูสลิปเงินเดือนของคุณ และจัดการรอบการจ่ายเงินเดือน" />
        <PayrollView />
      </DesktopOnly>
    </>
  );
}
