"use client";

import { useRouter } from "next/navigation";

import { DecisionActions } from "@/components/shared/decision-actions";
import { useDecideExpense, usePayExpense } from "./hooks";

/**
 * The buttons on /expenses/[id]. The page (a server component) works out canDecide / canPay from the session with the
 * API's rules; after a success the page is fetched again so the status and decision note are current.
 */
export function ExpenseDetailActions({
  claimId,
  summary,
  canDecide,
  canPay,
}: {
  claimId: string;
  summary: string;
  canDecide: boolean;
  canPay: boolean;
}) {
  const router = useRouter();
  const decideMut = useDecideExpense();
  const payMut = usePayExpense();

  return (
    <DecisionActions
      subject="รายการเบิกจ่าย"
      summary={summary}
      canDecide={canDecide}
      canPay={canPay}
      onDecide={(action, note) => decideMut.mutateAsync({ id: claimId, action, note })}
      onPay={() => payMut.mutateAsync(claimId)}
      onDone={() => router.refresh()}
    />
  );
}
