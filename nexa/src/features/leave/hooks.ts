"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelLeave,
  createLeave,
  decideLeave,
  fetchBalances,
  fetchLeaveOptions,
  fetchLeave,
} from "./api";
import { sickCountRange, sickUsesBefore } from "./days";
import type { LeaveFormValues, LeaveScope, LeaveStatus } from "./types";

export const leaveKeys = {
  all: ["leave"] as const,
  list: (scope: LeaveScope, status?: LeaveStatus) => ["leave", "list", scope, status] as const,
  balances: ["leave", "balances"] as const,
};

export function useLeave(scope: LeaveScope, status?: LeaveStatus, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: leaveKeys.list(scope, status),
    queryFn: () => fetchLeave(scope, status),
    placeholderData: (prev) => prev,
    enabled: options?.enabled ?? true,
  });
}

/**
 * Sick-leave uses so far in the months the leave runs through, for the signed-in person, so the forms can ask for the
 * certificate before sending (see sickUsesBefore). `start` and `end` are the form's dates (YYYY-MM-DD); empty means this month.
 * (`useQuery` is used directly so `isPending` is the first load only: a failed load has `isPending` false.)
 */
export function useSickUses(start: string | undefined, end: string | undefined): { uses: number; loading: boolean } {
  // Sick leave alone, so the list's 200-row cap cannot cut the count short. Any create or decision refreshes it.
  const { data, isPending } = useQuery({
    queryKey: [...leaveKeys.all, "mine-sick"] as const,
    queryFn: () => fetchLeave("me", undefined, "SICK"),
  });
  const range = sickCountRange(start, end, new Date());
  // `loading` is only the first load: the forms wait for it before sending, so the person is not told "no certificate
  // needed" by a count that has not arrived. A failed load does not block; the server still checks.
  return { uses: sickUsesBefore(data?.data ?? [], range.start, range.end), loading: isPending };
}

/** What this person may pick in the leave form; until it arrives (or if it fails) the women-only types stay hidden, the server still checks. */
export function useLeaveOptions(): { maternity: boolean } {
  const { data } = useQuery({ queryKey: [...leaveKeys.all, "options"] as const, queryFn: fetchLeaveOptions, staleTime: 5 * 60_000 });
  return { maternity: data?.data.maternity ?? false };
}

export function useBalances() {
  return useQuery({ queryKey: leaveKeys.balances, queryFn: fetchBalances });
}

export function useCreateLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LeaveFormValues) => createLeave(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: leaveKeys.all }),
  });
}

export function useDecideLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; action: "approve" | "reject"; note?: string }) =>
      decideLeave(v.id, v.action, v.note),
    onSuccess: () => qc.invalidateQueries({ queryKey: leaveKeys.all }),
  });
}

export function useCancelLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => cancelLeave(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: leaveKeys.all }),
  });
}
