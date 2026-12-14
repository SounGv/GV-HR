import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { getClaimTracking } from "@/features/account-claim/tracking";
import { ClaimTrackingView } from "@/features/account-claim/claim-tracking-view";

export const metadata: Metadata = { title: "ติดตามการเปิดบัญชี" };
export const dynamic = "force-dynamic";

export default async function AccountClaimsPage() {
  const session = await requirePagePermission("employee:update");
  const data = await getClaimTracking(session.companyId);
  return (
    <div className="space-y-4">
      <PageHeader title="ติดตามการเปิดบัญชี" description="ดูว่าใครเปิดบัญชี GV One แล้ว และตามเฉพาะคนที่ยังไม่เปิด" />
      <ClaimTrackingView data={data} />
    </div>
  );
}