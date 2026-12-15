import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { LoanForm } from "@/features/company-loan/loan-form";

export const metadata: Metadata = { title: "ขอกู้เงินบริษัท" };

export default async function NewLoanPage() {
  await requirePagePermission("expense:create");
  return <LoanForm />;
}
