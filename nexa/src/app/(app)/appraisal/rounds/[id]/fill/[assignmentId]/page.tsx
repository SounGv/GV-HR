import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { HrFillPage } from "@/features/appraisal-round/task-views";

export const metadata: Metadata = { title: "กรอกแทนผู้ประเมิน" };

export default async function AppraisalHrFillPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; assignmentId: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  await requirePagePermission("campaign:update");
  const { id, assignmentId } = await params;
  const { from } = await searchParams;
  return <HrFillPage roundId={id} assignmentId={assignmentId} fromReport={from === "report"} />;
}
