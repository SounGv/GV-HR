import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { IntegrationHub } from "@/features/integrations/integration-hub";

export const metadata: Metadata = { title: "การเชื่อมต่อระบบ" };

export default async function IntegrationsPage() {
  await requirePagePermission("admin:read");

  return (
    <div className="space-y-6">
      <PageHeader
        title="การเชื่อมต่อระบบ"
        description="เชื่อม LINE, Google, Microsoft และระบบบัญชีเข้ากับ GV One"
      />
      <IntegrationHub />
    </div>
  );
}
