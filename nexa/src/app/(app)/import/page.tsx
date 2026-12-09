import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { ImportHub } from "@/features/import-center/import-hub";

export const metadata: Metadata = { title: "นำเข้าข้อมูล" };

const IMPORT_PERMS = ["employee:create", "payroll:update", "attendance:update", "kpi:create", "performance:approve"];

export default async function ImportCenterPage() {
  await requirePageAnyPermission(IMPORT_PERMS);

  return (
    <div className="space-y-6">
      <PageHeader
        title="นำเข้าข้อมูล"
        description="อัปโหลด CSV เพื่อเพิ่ม/อัปเดตข้อมูลเป็นชุด พร้อมตรวจสอบและตัวอย่างก่อนนำเข้าจริงทุกครั้ง"
      />
      <ImportHub />
    </div>
  );
}
