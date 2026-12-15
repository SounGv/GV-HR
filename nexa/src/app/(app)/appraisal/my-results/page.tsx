import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { MyResultsView } from "@/features/appraisal-round/my-results-view";

export const metadata: Metadata = { title: "ผลประเมินของฉัน" };

/** Opens with the ticked "รอบประเมิน" permission (the same as the menu entry); the API only returns the person's own published results. */
export default async function AppraisalMyResultsPage() {
  await requirePagePermission("campaign:read");
  return (
    <div className="space-y-6">
      <PageHeader title="ผลประเมินของฉัน" description="ผลที่ประกาศแล้ว" />
      <MyResultsView />
    </div>
  );
}
