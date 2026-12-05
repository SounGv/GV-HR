export type JobStatus = "OPEN" | "CLOSED";
export type CandidateStage =
  | "APPLIED"
  | "SCREENING"
  | "INTERVIEW"
  | "OFFER"
  | "HIRED"
  | "REJECTED";

export interface Job {
  id: string;
  title: string;
  departmentId: string | null;
  departmentName: string | null;
  description: string | null;
  location: string | null;
  employmentType: string;
  openings: number;
  status: JobStatus;
  candidateCount: number;
}

export interface Candidate {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  note: string | null;
  /** List rows carry hasResume only; the file itself is loaded with one candidate. */
  hasResume?: boolean;
  resumeUrl?: string | null;
  stage: CandidateStage;
  createdAt: string;
  jobPosting: { id: string; title: string };
}

export interface JobFormValues {
  title: string;
  /** null = no department ("ไม่ระบุ"); on edit it clears the stored one. */
  departmentId?: string | null;
  description?: string;
  location?: string;
  employmentType: string;
  openings: string;
  status: JobStatus;
}

export interface CandidateFormValues {
  jobPostingId: string;
  name: string;
  email?: string;
  phone?: string;
  note?: string;
  resumeUrl?: string;
  stage: CandidateStage;
}
