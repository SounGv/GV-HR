import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { ExpenseView } from "@/features/expense/expense-view";

export const metadata: Metadata = { title: "เบิกจ่ายทั่วไป" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requirePagePermission("expense:read");
  const { view } = await searchParams;

  return (
    <div className="space-y-6">
      <PageHeader
        title="เบิกจ่ายทั่วไป"
        description="ยื่นขอเบิกค่าใช้จ่าย ติดตามสถานะ อนุมัติ และบันทึกการจ่าย"
      />
      <ExpenseView defaultTab={view === "approvals" ? "approvals" : "me"} />
    </div>
  );
}
