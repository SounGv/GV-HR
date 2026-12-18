export type EmployeeDocumentType = "ID_CARD" | "DEGREE" | "CONTRACT" | "WORK_PERMIT" | "OTHER";

export interface EmployeeDocumentItem {
  id: string;
  type: EmployeeDocumentType;
  label: string;
  fileUrl: string;
  /** YYYY-MM-DD, or null when the document has no expiry date. */
  expiresAt: string | null;
  uploadedAt: string;
}
