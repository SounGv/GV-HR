"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/features/auth/auth-context";
import {
  fetchLoans,
  fetchLoan,
  fetchLoanEligibility,
  createLoan,
  decideLoan,
  payLoan,
  repayLoan,
  cancelLoan,
} from "./api";
import type { LoanFormValues, LoanScope, LoanStatus } from "./types";

export const loanKeys = {
  all: ["company-loans"] as const,
  list: (scope: LoanScope, status?: LoanStatus) => ["company-loans", "list", scope, status] as const,
  detail: (id: string) => ["company-loans", "detail", id] as const,
  eligibility: ["company-loans", "eligibility"] as const,
};

export function useLoans(scope: LoanScope, status?: LoanStatus, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: loanKeys.list(scope, status),
    queryFn: () => fetchLoans(scope, status),
    placeholderData: (prev) => prev,
    enabled: options?.enabled ?? true,
  });
}

export function useLoan(id: string) {
  return useQuery({ queryKey: loanKeys.detail(id), queryFn: () => fetchLoan(id), enabled: !!id });
}

export function useLoanEligibility() {
  // Unlinked accounts (admin) have no loan eligibility of their own: the route answers NO_EMPLOYEE.
  const enabled = !!useAuth().user.employee;
  return useQuery({ queryKey: loanKeys.eligibility, queryFn: fetchLoanEligibility, enabled });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: loanKeys.all });
}

export function useCreateLoan() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (i: LoanFormValues) => createLoan(i), onSuccess: invalidate });
}

export function useDecideLoan() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (v: { id: string; action: "approve" | "reject"; note?: string }) => decideLoan(v.id, v.action, v.note),
    onSuccess: invalidate,
  });
}

export function usePayLoan() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => payLoan(id), onSuccess: invalidate });
}

export function useRepayLoan() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (v: { id: string; amount: number }) => repayLoan(v.id, v.amount), onSuccess: invalidate });
}

export function useCancelLoan() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => cancelLoan(id), onSuccess: invalidate });
}
