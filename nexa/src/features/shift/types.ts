export interface ShiftTemplate {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  color: string;
  breakMinutes: number;
}

export interface ShiftAssignment {
  id: string;
  date: string; // YYYY-MM-DD
  employeeId: string;
  note: string | null;
  template: {
    id: string;
    name: string;
    startTime: string;
    endTime: string;
    color: string;
  };
}

/** One person's row on the standing-shift tab (GET /api/shifts/defaults). */
export interface DefaultShiftRow {
  employeeId: string;
  employeeCode: string;
  name: string;
  department: string | null;
  employmentType: string;
  /** In force today. null = no standing shift, the company default applies. */
  templateId: string | null;
  saturdayFull: boolean;
  /** First day the shift in force today applies (YYYY-MM-DD), null when there is none. */
  effectiveFrom: string | null;
  /** First day of the next scheduled change, when one starts later than today. */
  upcomingFrom: string | null;
}

/** Body of PUT /api/shifts/defaults. templateId: id = set, null = company default, left out = only the Saturday switch. */
export interface DefaultShiftSet {
  employeeIds: string[];
  templateId?: string | null;
  saturdayFull?: boolean;
  /** First day the change applies, YYYY-MM-DD (the server uses today when left out). */
  effectiveFrom?: string;
}

export interface TemplateFormValues {
  name: string;
  startTime: string;
  endTime: string;
  color: string;
  breakMinutes: string;
}

export type SwapRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

/** A person the asker can hand a shift to (GET /api/shifts/colleagues). */
export interface SwapColleague {
  id: string;
  name: string;
  employeeCode: string;
}

export interface SwapRequestPerson {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
}

export interface SwapRequest {
  id: string;
  status: SwapRequestStatus;
  reason: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  assignment: {
    id: string;
    date: string;
    template: { id: string; name: string; startTime: string; endTime: string; color: string };
  };
  requesterEmployee: SwapRequestPerson;
  targetEmployee: SwapRequestPerson;
}
