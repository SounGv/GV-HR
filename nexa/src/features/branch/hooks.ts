"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { employeeKeys } from "@/features/employee/hooks";
import { fetchBranches, createBranchApi, updateBranchApi, deleteBranchApi } from "./api";
import type { BranchCreateInput, BranchUpdateInput } from "./schema";

export const branchKeys = { all: ["branches"] as const };

export function useBranches() {
  return useQuery({ queryKey: branchKeys.all, queryFn: fetchBranches });
}

/** Branches also feed the employee form's pickers through ["org","options"]. */
function useInvalidateBranches() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: branchKeys.all }),
      qc.invalidateQueries({ queryKey: employeeKeys.orgOptions }),
    ]);
}

export function useCreateBranch() {
  const invalidate = useInvalidateBranches();
  return useMutation({
    mutationFn: (input: BranchCreateInput) => createBranchApi(input),
    onSuccess: invalidate,
  });
}

export function useUpdateBranch() {
  const invalidate = useInvalidateBranches();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: BranchUpdateInput }) => updateBranchApi(id, input),
    onSuccess: invalidate,
  });
}

export function useDeleteBranch() {
  const invalidate = useInvalidateBranches();
  return useMutation({
    mutationFn: (id: string) => deleteBranchApi(id),
    onSuccess: invalidate,
  });
}
