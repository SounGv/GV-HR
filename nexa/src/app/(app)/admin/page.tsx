import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { canAll } from "@/lib/auth/rbac";
import { ALL_PERMISSION_KEYS } from "@/config/permissions";
import { PageHeader } from "@/components/shared/page-header";
import { AdminView } from "@/features/admin/admin-view";

export const metadata: Metadata = { title: "ผู้ดูแลระบบ" };

export default async function AdminPage() {
  const session = await requirePagePermission("admin:read");
  // Super Admin only, the same test resetTwoFactor makes on the server; this only hides a button others could not use.
  const canResetTwoFactor = canAll(session.perms, ALL_PERMISSION_KEYS);

  return (
    <div className="space-y-6">
      <PageHeader title="ผู้ดูแลระบบ" description="จัดการบทบาท สิทธิ์การเข้าถึง และการมอบหมายบทบาทให้ผู้ใช้" />
      <AdminView canResetTwoFactor={canResetTwoFactor} viewerUserId={session.sub} />
    </div>
  );
}
