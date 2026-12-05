"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { employeeKeys } from "@/features/employee/hooks";
import { importEmployeesApi } from "./api";

export function useImportEmployees() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rows: Record<string, unknown>[]) => importEmployeesApi(rows),
    // New people change the next employee code and the manager picker.
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: employeeKeys.all }),
        qc.invalidateQueries({ queryKey: employeeKeys.orgOptions }),
      ]),
  });
}
