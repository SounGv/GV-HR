import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { TaskListView } from "@/features/appraisal-round/task-views";

export const metadata: Metadata = { title: "งานประเมินของฉัน" };

/** Opens with the ticked "รอบประเมิน" permission (the same as the menu entry); the list only ever contains the person's own jobs. */
export default async function AppraisalTasksPage() {
  await requirePagePermission("campaign:read");
  return (
    <div className="space-y-6">
      <PageHeader title="งานประเมินของฉัน" description="คนที่คุณต้องประเมินในแต่ละรอบ" />
      <TaskListView />
    </div>
  );
}
