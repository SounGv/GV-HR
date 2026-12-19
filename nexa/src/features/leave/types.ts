export type LeaveType = "ANNUAL" | "SICK" | "PERSONAL" | "UNPAID" | "OTHER" | "HOLIDAY_SWAP" | "MATERNITY";
export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type LeaveScope = "me" | "team" | "all";
export type LeaveUnit = "DAY" | "HOUR";
export type HalfDayPeriod = "MORNING" | "AFTERNOON";

export interface LeaveRequest {
  /** Set only on the response to creating a request: who it was sent to for approval. */
  routedTo?: string;
  id: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  /** Set only when halfDay is true. */
  halfDayPeriod: HalfDayPeriod | null;
  days: number;
  unit: LeaveUnit;
  hours: number | null;
  startTime: string | null;
  endTime: string | null;
  reason: string | null;
  /** Only on a single request; lists leave the file out (it is an inline file of up to 3 MB). */
  attachmentUrl?: string | null;
  status: LeaveStatus;
  approverEmployeeId: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    nickname: string | null;
    avatarUrl: string | null;
    gender: "MALE" | "FEMALE" | "OTHER" | null;
  };
}

export interface LeaveBalance {
  id: string;
  type: LeaveType;
  year: number;
  totalDays: number;
  usedDays: number;
  totalHours: number;
  usedHours: number;
  /** False when totalDays is just the historical system fallback (10/30/3)
   * because HR hasn't actually configured a real day-quota yet — the UI
   * should hide the number in that case rather than show it as policy. */
  daysConfigured: boolean;
  /** Days in requests still waiting for approval; not yet taken off the remaining balance. */
  pendingDays: number;
  /** Annual leave only: where the number comes from (years of service, or HR set it). Null when the rule does not apply. */
  tenure?:
    | { source: "manual" }
    | { source: "tenure"; years: number; days: number; nextDate: string | null; nextYears: number | null; nextDays: number | null }
    | null;
}

export interface LeaveFormValues {
  type: LeaveType;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  halfDayPeriod?: HalfDayPeriod;
  unit?: LeaveUnit;
  startTime?: string;
  endTime?: string;
  reason?: string;
  attachmentUrl?: string;
}
