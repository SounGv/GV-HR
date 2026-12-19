/**
 * Report types whose data is more sensitive than plain "report:read" implies. One table for the Reports page's route and
 * the assistant's report tool, so asking the assistant can never reach what the page refuses.
 *
 * - payroll: pay figures. "payroll:create" is held by HR and Finance only; every employee holds "payroll:read" for their
 *   own payslip, and a manager who is also an employee would otherwise read the whole team's pay.
 * - appraisal_detail: per-topic scores and the examples raters wrote, with no anonymity floor and before HR approves a round,
 *   so it is HR only ("campaign:update", the same key as the appraisal detail report page). A manager reads results through the
 *   round pages, which hold back texts when too few people answered.
 */
export const REPORT_TYPE_PERMISSION: Partial<Record<string, string>> = {
  payroll: "payroll:create",
  appraisal_detail: "campaign:update",
  // Same keys as the pages these reports mirror, so asking for the report never reaches more than the page itself.
  assets: "asset:read",
  recruitment: "recruitment:read",
  shift: "shift:read",
  // Who joined and left is HR data (the roster's employee:update holders).
  turnover: "employee:update",
};
