"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/features/auth/auth-context";
import {
  changeRoundEndDate,
  cloneRound,
  closeRound,
  createRound,
  deleteRound,
  acknowledgeResult,
  approveResults,
  calculateRound,
  createProbationRound,
  fetchCandidates,
  fetchHrAssignment,
  fetchMyResults,
  fetchRoundResults,
  fetchRoundReview,
  fetchRecurrences,
  createRecurrence,
  updateRecurrence,
  deleteRecurrence,
  adjustScore,
  revertAdjustment,
  fetchSettings,
  publishResults,
  saveHrAssignment,
  saveSettings,
  fetchDepartmentProgress,
  fetchDetailOverview,
  fetchDetailPerson,
  fetchParticipantResult,
  fetchRoundMatrix,
  fetchPublishedForms,
  fetchRound,
  fetchRoundProgress,
  fetchRounds,
  fetchTask,
  fetchTasks,
  openRound,
  remindRound,
  remindRater,
  unscheduleRound,
  saveRound,
  saveTask,
} from "./api";
import type { RoundSavePayload } from "./types";

export const appraisalRoundKeys = {
  all: ["appraisal-rounds"] as const,
  list: ["appraisal-rounds", "list"] as const,
  detail: (id: string) => ["appraisal-rounds", "detail", id] as const,
  progress: (id: string) => ["appraisal-rounds", "progress", id] as const,
  candidates: ["appraisal-rounds", "candidates"] as const,
  forms: ["appraisal-rounds", "forms"] as const,
  tasks: ["appraisal-tasks"] as const,
  task: (id: string) => ["appraisal-tasks", id] as const,
};

export const useRounds = () => useQuery({ queryKey: appraisalRoundKeys.list, queryFn: fetchRounds, placeholderData: (p) => p });
export const useRound = (id: string) => useQuery({ queryKey: appraisalRoundKeys.detail(id), queryFn: () => fetchRound(id) });
export const useRoundProgress = (id: string, enabled: boolean) =>
  useQuery({ queryKey: appraisalRoundKeys.progress(id), queryFn: () => fetchRoundProgress(id), enabled });
export const useCandidates = () => useQuery({ queryKey: appraisalRoundKeys.candidates, queryFn: fetchCandidates, staleTime: 60_000 });
export const usePublishedForms = () => useQuery({ queryKey: appraisalRoundKeys.forms, queryFn: fetchPublishedForms });

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: appraisalRoundKeys.all });
}

export function useCreateRound() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (name: string) => createRound(name), onSuccess: invalidate });
}
/**
 * Saving a draft only changes this round, so only its detail is fetched again before the save counts as done. Everything else
 * under the round keys is marked stale and refreshes the next time it is shown: waiting on all of it (the candidate list
 * included) after every click made each save take several seconds longer.
 */
export function useSaveRound(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RoundSavePayload) => saveRound(id, input),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: appraisalRoundKeys.all, refetchType: "none" });
      await qc.refetchQueries({ queryKey: appraisalRoundKeys.detail(id) });
    },
  });
}
export function useOpenRound(id: string) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: () => openRound(id), onSuccess: invalidate });
}
export function useCloseRound(id: string) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: () => closeRound(id), onSuccess: invalidate });
}
/** "เลื่อนวันปิดรอบ": refreshes the round and the raters' task lists (a round past its end reads as open again). */
export function useChangeRoundEndDate(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (endDate: string) => changeRoundEndDate(id, endDate),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: appraisalRoundKeys.all }),
        qc.invalidateQueries({ queryKey: appraisalRoundKeys.tasks }),
      ]),
  });
}
export function useRemindRound(id: string) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: () => remindRound(id), onSuccess: invalidate });
}
export function useRemindRater(roundId: string) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (assignmentId: string) => remindRater(roundId, assignmentId), onSuccess: invalidate });
}
export function useDeleteRound() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => deleteRound(id), onSuccess: invalidate });
}

/** The signed-in person's own jobs; pass false for an account with no employee record (the API would refuse it). */
export const useTasks = (enabled = true) => useQuery({ queryKey: appraisalRoundKeys.tasks, queryFn: fetchTasks, enabled });
export const useTask = (id: string) => useQuery({ queryKey: appraisalRoundKeys.task(id), queryFn: () => fetchTask(id) });
export function useSaveTask(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { answers: { questionId: string; value: unknown }[]; submit: boolean }) => saveTask(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: appraisalRoundKeys.tasks }),
  });
}

export const useRoundMatrix = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ["appraisal-rounds", "matrix", id], queryFn: () => fetchRoundMatrix(id), enabled });
export const useParticipantResult = (id: string, participantId: string) =>
  useQuery({ queryKey: ["appraisal-rounds", "result", id, participantId], queryFn: () => fetchParticipantResult(id, participantId) });

export function useUnscheduleRound(id: string) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: () => unscheduleRound(id), onSuccess: invalidate });
}

export const useDepartmentProgress = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ["appraisal-rounds", "departments", id], queryFn: () => fetchDepartmentProgress(id), enabled });

/**
 * My unfinished evaluation jobs in open rounds (drives the menu badge and the "to do" rows).
 * Not fetched at all for accounts with no employee record: the sidebar and bottom bar
 * call this on every page, and it was a 403 on every page for admin (audit B3).
 */
export function useMyPendingAppraisalTasks() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: appraisalRoundKeys.tasks, queryFn: fetchTasks, retry: false, staleTime: 30_000, enabled: !!user?.employee });
  const items = (q.data?.data ?? []).filter((t) => t.status !== "SUBMITTED" && t.roundStatus === "OPEN");
  return { items, isLoading: q.isLoading };
}

export function useCloneRound() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => cloneRound(id), onSuccess: invalidate });
}

export const useSettings = () => useQuery({ queryKey: ["appraisal-settings"], queryFn: fetchSettings });
export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: saveSettings, onSuccess: () => qc.invalidateQueries({ queryKey: ["appraisal-settings"] }) });
}
export function useAdjustScore(roundId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { participantId: string; scorePercent: number; reason: string }) => adjustScore(roundId, v.participantId, { scorePercent: v.scorePercent, reason: v.reason }),
    onSuccess: () => qc.invalidateQueries({ queryKey: appraisalRoundKeys.all }),
  });
}
export function useRevertAdjustment(roundId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { participantId: string; reason: string }) => revertAdjustment(roundId, v.participantId, { reason: v.reason }),
    onSuccess: () => qc.invalidateQueries({ queryKey: appraisalRoundKeys.all }),
  });
}
export const useRecurrences = () => useQuery({ queryKey: ["appraisal-recurrences"], queryFn: fetchRecurrences, retry: false });
export function useRecurrenceActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["appraisal-recurrences"] });
  return {
    create: useMutation({ mutationFn: createRecurrence, onSuccess: done }),
    update: useMutation({ mutationFn: (v: { id: string; body: Parameters<typeof updateRecurrence>[1] }) => updateRecurrence(v.id, v.body), onSuccess: done }),
    remove: useMutation({ mutationFn: deleteRecurrence, onSuccess: done }),
  };
}
export const useRoundReview = (id: string) => useQuery({ queryKey: ["appraisal-rounds", "review", id], queryFn: () => fetchRoundReview(id), retry: false });
export const useRoundResults = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ["appraisal-rounds", "results", id], queryFn: () => fetchRoundResults(id), enabled });
export function useResultActions(id: string) {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: appraisalRoundKeys.all });
  return {
    calculate: useMutation({ mutationFn: () => calculateRound(id), onSuccess: done }),
    approve: useMutation({ mutationFn: () => approveResults(id), onSuccess: done }),
    publish: useMutation({ mutationFn: () => publishResults(id), onSuccess: done }),
  };
}
export const useMyResults = () => useQuery({ queryKey: ["appraisal-my-results"], queryFn: fetchMyResults, retry: false });
export function useAcknowledge() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (participantId: string) => acknowledgeResult(participantId), onSuccess: () => qc.invalidateQueries({ queryKey: ["appraisal-my-results"] }) });
}
export const useHrAssignment = (roundId: string, assignmentId: string) =>
  useQuery({ queryKey: ["appraisal-rounds", "hr-assignment", roundId, assignmentId], queryFn: () => fetchHrAssignment(roundId, assignmentId) });
export function useSaveHrAssignment(roundId: string, assignmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { answers: { questionId: string; value: unknown }[]; submit: boolean }) => saveHrAssignment(roundId, assignmentId, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: appraisalRoundKeys.all }),
  });
}
export function useCreateProbationRound() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: createProbationRound, onSuccess: () => qc.invalidateQueries({ queryKey: appraisalRoundKeys.all }) });
}

export const useDetailOverview = (roundId: string | null) =>
  useQuery({ queryKey: ["appraisal-detail-report", "overview", roundId ?? "latest"], queryFn: () => fetchDetailOverview(roundId), staleTime: 60_000 });
export const useDetailPerson = (roundId: string | null, participantId: string | null) =>
  useQuery({
    queryKey: ["appraisal-detail-report", "person", roundId, participantId],
    queryFn: () => fetchDetailPerson(roundId as string, participantId as string),
    enabled: !!roundId && !!participantId,
    staleTime: 60_000,
  });
