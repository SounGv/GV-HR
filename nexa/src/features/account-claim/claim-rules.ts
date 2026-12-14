/**
 * Pure matching rules for the claim page: how typed names are compared with the names HR keeps.
 * No database here, so scripts/check-account-claim.mjs can run these directly.
 */

// Thai and English titles people type in front of a name. They never belong to the stored first name.
const TITLE_RE = /^(นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|คุณ|miss|mrs|mr|ms)\.?\s*/i;

function squeeze(value: string): string {
  return value
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "") // zero-width characters that a phone keyboard can leave behind
    .toLowerCase()
    .replace(/\s+/g, "");
}

/** One name part, as typed or stored: without a leading title, spaces and letter case. */
export function nameKey(part: string): string {
  return squeeze(part.normalize("NFC").trim().replace(TITLE_RE, ""));
}

/**
 * First name and surname together. Joined before comparing, so "Ho" + "Yi-Hsuan" matches whether HR stored the
 * given name in one field or split it across the two.
 */
export function fullNameKey(firstName: string, lastName: string): string {
  return nameKey(firstName) + nameKey(lastName);
}

/**
 * The nickname without what HR added to tell two people apart: text in brackets and trailing English words.
 * "ก้อย sale" and "ใหม่ (บัญชี)" become "ก้อย" and "ใหม่". A nickname that is only English stays as it is.
 */
export function nicknameCore(nickname: string): string {
  const noBrackets = nickname.normalize("NFC").replace(/[(（][^)）]*[)）]/g, " ");
  const words = noBrackets.trim().split(/\s+/);
  while (words.length > 1 && /^[A-Za-z]+$/.test(words[words.length - 1]!)) words.pop();
  return squeeze(words.join(" "));
}

/** Whether what the person typed is the nickname HR kept: exactly, or the same once the extra tag is dropped. */
export function nicknameMatches(typed: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const a = squeeze(typed);
  if (!a) return false;
  if (a === squeeze(stored)) return true;
  const coreTyped = nicknameCore(typed);
  return coreTyped !== "" && coreTyped === nicknameCore(stored);
}

/** Of the failed tries (oldest first) inside the window, when does the pause end? Null when fewer than `max` are left standing. */
export function pauseEndsAt(failedAt: Date[], max: number, windowMinutes: number): Date | null {
  if (failedAt.length < max) return null;
  const decisive = failedAt[failedAt.length - max]!;
  return new Date(decisive.getTime() + windowMinutes * 60_000);
}

/** Where one employee stands on the claim page, for the HR tracking list. */
export type ClaimTrackingState = "in" | "claimed" | "wait" | "hold" | "hr";

/**
 * Signed in wins over everything. Otherwise: asked for a password but has not signed in yet; needs HR to hand over the sign-in
 * (no account, disabled, more than staff rights, or two-step sign-in on); still to open; or paused after too many wrong nicknames.
 */
export function claimTrackingState(p: {
  hasAccount: boolean;
  disabled: boolean;
  hasOtherRole: boolean;
  twoFactor: boolean;
  signedIn: boolean;
  claimed: boolean;
  paused: boolean;
}): ClaimTrackingState {
  if (p.signedIn) return "in";
  if (p.claimed) return "claimed";
  if (!p.hasAccount || p.disabled || p.hasOtherRole || p.twoFactor) return "hr";
  return p.paused ? "hold" : "wait";
}