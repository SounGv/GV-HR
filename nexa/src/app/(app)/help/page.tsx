import type { Metadata } from "next";
import { Download } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { buttonVariants } from "@/components/ui/button";
import { HelpView } from "@/features/help/help-view";

export const metadata: Metadata = { title: "คู่มือการใช้งาน" };

/** The staff manual as one PDF (install on the phone, every menu, daily tasks), to hand to new staff. It holds no employee data. */
const MANUAL_PDF = "/manual/gv-one-manual-2569-12.pdf";

/**
 * HR-level only (employee:update — see navigation.ts): the guide documents
 * HR-facing workflows, so it's gated the same as the nav item that links
 * here, not left open to every logged-in employee.
 */
export default async function HelpPage() {
  await requirePagePermission("employee:update");

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="คู่มือการใช้งาน"
        description="ขั้นตอนการใช้ฟังก์ชันหลักของ HR การติดตั้งบนมือถือ เมนูทั้งหมด และงานประจำวันของพนักงาน"
        actions={
          <a href={MANUAL_PDF} download="GV-One-คู่มือ-ธค2569.pdf" className={buttonVariants({ variant: "outline" })}>
            <Download className="size-4" aria-hidden="true" />
            ดาวน์โหลดคู่มือ PDF
          </a>
        }
      />
      <HelpView />
    </div>
  );
}
