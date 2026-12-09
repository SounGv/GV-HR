import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, PencilLine, Timer } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { DesktopOnly, MobileOnly } from "@/components/mobile/mobile-screen";
import { MobileRequestsView } from "@/components/mobile/mobile-requests-view";
import { ApprovalsDesk } from "@/features/requests/approvals-desk";

export const metadata: Metadata = { title: "คำขอ" };

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  await requirePagePermission("leave:read");
  const { view } = await searchParams;

  return (
    <>
      <MobileOnly>
        <MobileRequestsView defaultTab={view === "approvals" ? "approvals" : "me"} />
      </MobileOnly>
      <DesktopOnly className="space-y-6">
        <PageHeader title="คำขอ" description="อนุมัติคำขอของทีมได้จากหน้านี้ ส่วนรายละเอียดและประวัติอยู่ที่หน้าของแต่ละประเภท" />
        <ApprovalsDesk />
        <div className="grid gap-3 sm:grid-cols-3">
          <Link href="/leave">
            <Card className="flex-row items-center gap-3 p-4 hover:border-muted-foreground/40">
              <span className="flex size-10 items-center justify-center text-primary">
                <CalendarDays className="size-5" />
              </span>
              <div>
                <p className="font-medium text-foreground">การลา</p>
                <p className="text-sm text-muted-foreground">ขอลา ดูวันลาคงเหลือ และอนุมัติคำขอของทีม</p>
              </div>
            </Card>
          </Link>
          <Link href="/overtime">
            <Card className="flex-row items-center gap-3 p-4 hover:border-muted-foreground/40">
              <span className="flex size-10 items-center justify-center text-primary">
                <Timer className="size-5" />
              </span>
              <div>
                <p className="font-medium text-foreground">OT</p>
                <p className="text-sm text-muted-foreground">ขอ OT และอนุมัติคำขอของทีม</p>
              </div>
            </Card>
          </Link>
          <Link href="/attendance/corrections">
            <Card className="flex-row items-center gap-3 p-4 hover:border-muted-foreground/40">
              <span className="flex size-10 items-center justify-center text-primary">
                <PencilLine className="size-5" />
              </span>
              <div>
                <p className="font-medium text-foreground">แก้เวลาเข้า-ออกงาน</p>
                <p className="text-sm text-muted-foreground">ขอแก้เวลา และอนุมัติคำขอของทีม</p>
              </div>
            </Card>
          </Link>
        </div>
      </DesktopOnly>
    </>
  );
}
