import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { DetailReportView } from "@/features/appraisal-round/detail-report-view";

export const metadata: Metadata = { title: "รายงานประเมิน" };

export default async function AppraisalDetailReportPage() {
  await requirePagePermission("campaign:update");
  return (
    <div className="space-y-4">
      <PageHeader title="รายงานประเมิน" description="ภาพรวม รายทีม และรายคน เทียบรายเดือน พร้อมใครประเมินใครและความเห็น" />
      <DetailReportView />
    </div>
  );
}
