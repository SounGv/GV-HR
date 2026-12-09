import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeaderBar } from "@/components/shared/page-header-bar";
import { DetailReportView } from "@/features/appraisal-round/detail-report-view";

export const metadata: Metadata = { title: "รายงานประเมิน" };

export default async function AppraisalDetailReportPage() {
  await requirePagePermission("campaign:update");
  return (
    <div className="space-y-4">
      {/* Crumbs stop at the group so “รายงานประเมิน” is not repeated under the h1 (audit 8 Dec 2026). */}
      <PageHeaderBar
        title="รายงานประเมิน"
        breadcrumbs={[{ label: "ประเมินและพัฒนา", href: "/appraisal" }]}
        description="ภาพรวม รายทีม และรายคน เทียบรายเดือน พร้อมใครประเมินใครและความเห็น"
      />
      <DetailReportView />
    </div>
  );
}
