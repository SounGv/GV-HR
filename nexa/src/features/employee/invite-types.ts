/**
 * Shared contract for the "login link for a new employee" feature (HR copies the link and sends it).
 * Backend: employee/invite.ts + /api/employees/[id]/invite + /api/auth/start.
 * Screens: the dialog after "add employee", /start/[token], the account column on the employee list.
 */

/** Where an employee stands with their login. */
export type AccountState =
  /** No login account yet. */
  | "NONE"
  /** Account made, a link is waiting and has not expired, nobody has set a password yet. */
  | "PENDING"
  /** Account made, no password set yet, and the last link has expired. */
  | "EXPIRED"
  /** The person set a password or has signed in. */
  | "ACTIVE";

export interface AccountSummary {
  state: AccountState;
  /** The link's expiry, only for PENDING and EXPIRED (ISO string). */
  expiresAt: string | null;
}

/** POST /api/employees/[id]/invite  (body optional: { username?: string }). */
export interface InviteResult {
  /** Full link to send, e.g. https://gv-hr.vercel.app/start/<token>. Shown once; only a hash is stored. */
  url: string;
  /** ISO string, 7 days after creation. */
  expiresAt: string;
  /** The identifier the person signs in with afterwards (email, else username). */
  login: string;
  loginKind: "email" | "username";
  /** The page they use every day after setting the password. */
  loginUrl: string;
  /** Who the link is for, in the repo's displayName() form: "ชื่อ นามสกุล (ชื่อเล่น)". */
  displayName: string;
  /** true when this call also created the login account. */
  accountCreated: boolean;
}

/** GET /api/auth/start?token=... (public). */
export interface StartLinkInfo {
  state: "ok" | "expired" | "used" | "invalid";
  /** Only when state is "ok". */
  displayName?: string;
  login?: string;
}

export const INVITE_TTL_DAYS = 7;
