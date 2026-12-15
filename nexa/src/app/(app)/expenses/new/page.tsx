import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { ExpenseFormPage } from "@/features/expense/expense-form-page";

export const metadata: Metadata = { title: "ขอเบิกค่าใช้จ่าย" };

export default async function NewExpensePage() {
  await requirePagePermission("expense:create");
  return <ExpenseFormPage />;
}
