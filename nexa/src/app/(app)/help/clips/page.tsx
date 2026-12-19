import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { ClipsView } from "@/features/help/clips-view";

export const metadata: Metadata = { title: "คลิปสอนใช้งาน" };

/**
 * Open to every signed-in staff member (dashboard:read is in the self-service set every role has), unlike /help, which documents
 * HR workflows and stays HR only. The clips hold no employee data.
 */
export default async function ClipsPage() {
  await requirePagePermission("dashboard:read");

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="คลิปสอนใช้งาน" description="คลิปสั้นแสดงขั้นตอนบนมือถือ ดูตามหน้าที่ของคุณ" />
      <ClipsView />
    </div>
  );
}
