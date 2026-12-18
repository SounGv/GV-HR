import type { AccountSummary } from "./invite-types";

export type EmployeeStatus =
  | "ACTIVE"
  | "ON_LEAVE"
  | "SUSPENDED"
  | "TERMINATED"
  | "RESIGNED";
export type EmploymentType =
  | "FULL_TIME"
  | "PART_TIME"
  | "CONTRACT"
  | "INTERN"
  | "PROBATION"
  | "TEMPORARY"
  | "DAILY_WORKER";
export type CompensationType = "MONTHLY" | "DAILY" | "HOURLY";

interface Ref {
  id: string;
  name: string;
}

export interface EmployeeListItem {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  nickname: string | null;
  avatarUrl: string | null;
  gender: "MALE" | "FEMALE" | "OTHER" | null;
  email: string | null;
  phone: string | null;
  status: EmployeeStatus;
  employmentType: EmploymentType;
  hireDate: string | null;
  department: Ref | null;
  position: { id: string; title: string } | null;
  branch: Ref | null;
  /** Login state shown in the list (see invite-types.ts). Missing on older responses. */
  account?: AccountSummary;
}

export interface EmployeeDetail extends EmployeeListItem {
  firstNameEn: string | null;
  lastNameEn: string | null;
  dateOfBirth: string | null;
  maritalStatus: "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED" | null;
  nationalId: string | null;
  probationEndDate: string | null;
  terminationDate: string | null;
  compensationType: CompensationType;
  baseSalary: string | null; // Prisma Decimal serializes to string
  dailyRate: string | null;
  hourlyRate: string | null;
  bankName: string | null;
  bankAccountNo: string | null;
  taxSpouseNoIncome: boolean;
  taxChildrenStandard: number;
  taxChildrenEnhanced: number;
  taxParentCareCount: number;
  taxLifeInsurance: string | null; // Prisma Decimal serializes to string
  taxHealthInsurance: string | null;
  addressLine: string | null;
  district: string | null;
  province: string | null;
  postalCode: string | null;
  approvalDelegatedToHr: boolean;
  createdAt: string;
  updatedAt: string;
  manager: { id: string; firstName: string; lastName: string } | null;
  costCenter: Ref | null;
}

/** Flat string-based shape produced by the form; the server re-validates + coerces. */
export interface EmployeeFormValues {
  employeeCode: string;
  firstName: string;
  lastName: string;
  firstNameEn?: string;
  lastNameEn?: string;
  nickname?: string;
  avatarUrl?: string;
  email?: string;
  phone?: string;
  gender?: string;
  dateOfBirth?: string;
  nationalId?: string;
  maritalStatus?: string;
  branchId?: string;
  departmentId?: string;
  positionId?: string;
  managerId?: string;
  costCenterId?: string;
  approvalDelegatedToHr?: boolean;
  employmentType: EmploymentType;
  status: EmployeeStatus;
  hireDate?: string;
  probationEndDate?: string;
  terminationDate?: string;
  compensationType: CompensationType;
  baseSalary?: string;
  dailyRate?: string;
  hourlyRate?: string;
  bankName?: string;
  bankAccountNo?: string;
  taxSpouseNoIncome?: boolean;
  taxChildrenStandard?: string;
  taxChildrenEnhanced?: string;
  taxParentCareCount?: string;
  taxLifeInsurance?: string;
  taxHealthInsurance?: string;
  addressLine?: string;
  district?: string;
  province?: string;
  postalCode?: string;
}

export interface EmployeeQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  departmentId?: string[];
  positionId?: string[];
  status?: EmployeeStatus;
  employmentType?: EmploymentType;
}

export interface OrgOptions {
  departments: (Ref & { branchId: string | null })[];
  positions: { id: string; title: string; departmentId: string | null }[];
  branches: Ref[];
  costCenters: Ref[];
  managers: {
    id: string;
    firstName: string;
    lastName: string;
    nickname: string | null;
    employeeCode: string;
    status: EmployeeStatus;
    gender: string | null;
    /** Short photo address, null when the person has no photo. */
    avatarUrl?: string | null;
    managerId: string | null;
    departmentId: string | null;
    employmentType: EmploymentType;
    branchId: string | null;
    costCenterId: string | null;
    /**
     * Whether this person could approve their team's requests, sent only to viewers with employee:update (HR):
     * "delegated" = they handed approvals to HR (approvalDelegatedToHr), checked first;
     * "no_login" = no working login (none, deleted or DISABLED), "no_role" = a login whose roles lack the approve
     * or manage permission for leave, OT or time corrections (any one missing). In all three the team's requests
     * (or those kinds) go to HR instead. Undefined for everyone else.
     */
    approverState?: ApproverState;
  }[];
  nextEmployeeCode: string;
}

export type ApproverState = "ok" | "no_login" | "no_role" | "delegated";
