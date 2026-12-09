"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/features/auth/auth-context";
import {
  fetchExpenses,
  createExpense,
  decideExpense,
  payExpense,
  cancelExpense,
  submitExpense,
  fetchMedicalSummary,
  fetchSickLeaves,
} from "./api";
import type { ExpenseCategory, ExpenseFormValues, ExpenseScope, ExpenseStatus } from "./types";

export const expenseKeys = {
  all: ["expenses"] as const,
  list: (scope: ExpenseScope, status?: ExpenseStatus, category?: string) =>
    ["expenses", "list", scope, status, category] as const,
  medicalSummary: (year?: number) => ["expenses", "medical-summary", year] as const,
  sickLeaves: ["expenses", "sick-leaves"] as const,
};

export function useExpenses(scope: ExpenseScope, status?: ExpenseStatus, category?: ExpenseCategory, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: expenseKeys.list(scope, status, category),
    queryFn: () => fetchExpenses(scope, status, category),
    placeholderData: (prev) => prev,
    enabled: options?.enabled ?? true,
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: expenseKeys.all });
}

export function useCreateExpense() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (i: ExpenseFormValues) => createExpense(i),
    onSuccess: invalidate,
  });
}

export function useDecideExpense() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (v: { id: string; action: "approve" | "reject"; note?: string }) =>
      decideExpense(v.id, v.action, v.note),
    onSuccess: invalidate,
  });
}

export function usePayExpense() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => payExpense(id), onSuccess: invalidate });
}

export function useCancelExpense() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => cancelExpense(id), onSuccess: invalidate });
}

export function useSubmitExpense() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => submitExpense(id), onSuccess: invalidate });
}

export function useMedicalSummary(year?: number) {
  // Unlinked accounts (admin) have no medical allowance of their own: the route answers NO_EMPLOYEE.
  const enabled = !!useAuth().user.employee;
  return useQuery({
    queryKey: expenseKeys.medicalSummary(year),
    queryFn: () => fetchMedicalSummary(year),
    enabled,
  });
}

export function useSickLeaves() {
  return useQuery({ queryKey: expenseKeys.sickLeaves, queryFn: fetchSickLeaves });
}
