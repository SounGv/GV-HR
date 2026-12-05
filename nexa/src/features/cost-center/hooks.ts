"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { employeeKeys } from "@/features/employee/hooks";
import { fetchCostCenters, createCostCenterApi, updateCostCenterApi, deleteCostCenterApi } from "./api";
import type { CostCenterCreateInput, CostCenterUpdateInput } from "./schema";

export const costCenterKeys = { all: ["cost-centers"] as const };

/** Cost centers also feed the employee form's pickers through ["org","options"]. */
function useInvalidateCostCenters() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: costCenterKeys.all }),
      qc.invalidateQueries({ queryKey: employeeKeys.orgOptions }),
    ]);
}

export function useCostCenters() {
  return useQuery({ queryKey: costCenterKeys.all, queryFn: fetchCostCenters });
}
export function useCreateCostCenter() {
  const invalidate = useInvalidateCostCenters();
  return useMutation({
    mutationFn: (input: CostCenterCreateInput) => createCostCenterApi(input),
    onSuccess: invalidate,
  });
}
export function useUpdateCostCenter() {
  const invalidate = useInvalidateCostCenters();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CostCenterUpdateInput }) => updateCostCenterApi(id, input),
    onSuccess: invalidate,
  });
}
export function useDeleteCostCenter() {
  const invalidate = useInvalidateCostCenters();
  return useMutation({
    mutationFn: (id: string) => deleteCostCenterApi(id),
    onSuccess: invalidate,
  });
}
