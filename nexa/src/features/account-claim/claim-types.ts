/**
 * Shared contract for "an employee asks for their own sign-in details" (the link HR posts once in the company LINE group).
 * Backend: account-claim/service.ts + POST /api/auth/claim. Screen: /open (account-claim/claim-form.tsx).
 */

/** Wrong tries one device (IP) gets before the page pauses, and how long the pause lasts. */
export const CLAIM_MAX_TRIES = 5;
export const CLAIM_WINDOW_MINUTES = 15;

/** Wrong nicknames for one employee, from any device, before that employee's claim pauses (stops guessing from many phones). */
export const CLAIM_MAX_TRIES_PER_PERSON = 10;

/** Wrong tries from every device together before the whole page pauses. */
export const CLAIM_MAX_TRIES_TOTAL = 150;

/** Roles an account may have and still use the claim page. A person holding any other role gets their sign-in from HR. */
export const CLAIM_ALLOWED_ROLES: readonly string[] = ["Employee", "Manager"];

/** The public help site (guide and clips). */
export const CLAIM_HELP_URL = "https://gv-one-help.vercel.app";

export type ClaimResult =
  /** Found. `password` is made on the spot and is shown only in this answer; only its hash is stored. */
  | { state: "ok"; displayName: string; username: string; password: string; loginUrl: string; helpUrl: string }
  /** Nobody matches all three, or more than one person does. Same answer for every kind of miss. */
  | { state: "not_found"; triesLeft: number }
  /** The person is found but has already signed in or already asked once. */
  | { state: "used" }
  /** The person is found but their account has more than ordinary staff rights (HR, finance, admin), so HR hands over the sign-in. */
  | { state: "ask_hr" }
  /** The person is found but has no sign-in account yet, so HR must make one. */
  | { state: "no_account" }
  /** Too many wrong tries; ISO time when it works again. */
  | { state: "locked"; retryAt: string };
