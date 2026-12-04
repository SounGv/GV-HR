import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeaderBar } from "@/components/shared/page-header-bar";
import { ReportView } from "@/features/report/report-view";
import { REPORT_LABELS, REPORT_TYPES, type ReportType } from "@/features/report/schema";

type Props = { searchParams: Promise<{ view?: string }> };

/** The whole report page as the side menu names it (no report picked yet, or several at once). */
const HUB_TITLE = "รายงานและวิเคราะห์ทั้งหมด";

/**
 * Reports the side menu opens under a name of its own: the page carries the menu's name, so the title matches what was clicked. The
 * report's own name stays on the report card below the filters (and on the Excel sheet and PDF).
 */
const MENU_TITLE: Partial<Record<ReportType, string>> = {
  attendance: "สรุปการเข้างานรายเดือน",
  attendance_daily: "ดูมาสาย / ขาดงานรายวัน",
  leave: "รายงานการลา",
};

function titleOf(view: string | undefined): string {
  const ids = view ? view.split(",").filter((id): id is ReportType => (REPORT_TYPES as readonly string[]).includes(id)) : [];
  if (ids.length !== 1) return HUB_TITLE;
  const one = ids[0]!;
  return MENU_TITLE[one] ?? REPORT_LABELS[one];
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { view } = await searchParams;
  return { title: titleOf(view) };
}

export default async function ReportsPage({ searchParams }: Props) {
  await requirePagePermission("report:read");
  const { view } = await searchParams;

  return (
    <div className="space-y-4">
      <PageHeaderBar title={titleOf(view)} />
      <ReportView />
    </div>
  );
}
