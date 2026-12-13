import type { DashboardActions } from "./service";

/**
 * Where each kind of pending approval can actually be decided. Leave, OT and time corrections share the
 * approvals desk on /requests; expense claims and company loans are only decided on their own pages.
 */
export const APPROVAL_HREF = {
  requests: "/requests?view=approvals",
  expense: "/expenses?view=approvals",
  loan: "/benefits/loans?view=approvals",
  workflow: "/workflows?tab=inbox",
  shiftSwap: "/shifts?tab=swap",
} as const;

/** The page that lists the viewer's own leave, OT and time-correction requests (what `myPending` counts). */
export const MY_REQUESTS_HREF = "/requests";

/**
 * One link for the "รอคุณอนุมัติ" total: the page of the only kind that has something waiting, or the
 * ต้องตามวันนี้ board (one row per kind) when several kinds wait at once. Sending everything to /requests
 * left expense and loan approvers on a page that cannot show their items.
 */
export function approvalsHref(approvals: DashboardActions["approvals"]): string {
  const groups: [string, number][] = [
    [APPROVAL_HREF.requests, approvals.leave + approvals.overtime + approvals.correction],
    [APPROVAL_HREF.expense, approvals.expense],
    [APPROVAL_HREF.loan, approvals.loan],
    [APPROVAL_HREF.workflow, approvals.workflow],
    [APPROVAL_HREF.shiftSwap, approvals.shiftSwap],
  ];
  const waiting = groups.filter(([, n]) => n > 0);
  if (waiting.length === 1) return waiting[0][0];
  if (waiting.length > 1) return "/dashboard/follow-up";
  return APPROVAL_HREF.requests;
}
