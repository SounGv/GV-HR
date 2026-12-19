import { SignJWT, jwtVerify } from "jose";

/**
 * Stateless JWT access tokens + opaque-ish refresh tokens (jose HS256).
 *
 * Access token: short-lived (default 15 min), carries the session claims used
 * for RBAC so most requests need no DB hit. Refresh token: long-lived, used
 * only against /api/auth/refresh; its hash is stored in the DB (RefreshToken)
 * so it can be rotated and revoked.
 */

export interface AccessClaims {
  sub: string; // userId
  companyId: string;
  email: string | null;
  username: string | null;
  roles: string[];
  perms: string[];
  employeeId?: string;
}

export interface RefreshClaims {
  sub: string; // userId
  jti: string; // token id (matches RefreshToken row)
  /** "Remember me" choice made at login, carried through every rotation so a
   * silent /refresh (which gets no form input of its own) keeps honoring it.
   * Defaults to true when absent so refresh tokens issued before this field
   * existed keep behaving as they always did (persistent). */
  remember: boolean;
}

function requireSecret(name: string): Uint8Array {
  const value = process.env[name];
  if (!value || value.startsWith("change-me")) {
    // Fail loudly instead of silently signing with a guessable key.
    if (process.env.NODE_ENV === "production") {
      throw new Error(`Missing required secret env var: ${name}`);
    }
  }
  return new TextEncoder().encode(value ?? `dev-${name}`);
}

const accessSecret = () => requireSecret("JWT_ACCESS_SECRET");
const refreshSecret = () => requireSecret("JWT_REFRESH_SECRET");

const ACCESS_TTL = Number(process.env.ACCESS_TOKEN_TTL ?? 900); // 15 min
const REFRESH_TTL = Number(process.env.REFRESH_TOKEN_TTL ?? 1209600); // 14 days

export const REFRESH_TTL_SECONDS = REFRESH_TTL;
export const ACCESS_TTL_SECONDS = ACCESS_TTL;

export async function signAccessToken(claims: AccessClaims): Promise<string> {
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setSubject(claims.sub)
    .setExpirationTime(`${ACCESS_TTL}s`)
    .sign(accessSecret());
}

export async function verifyAccessToken(token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, accessSecret());
    // The 2FA step token and the AI action card are signed with this same secret and carry a `purpose`. A real
    // access token has none, so anything with a purpose is refused here: otherwise the 5-minute 2FA token that
    // follows a correct password would work as a login cookie.
    if (payload.purpose !== undefined || typeof payload.sub !== "string" || !Array.isArray(payload.perms)) return null;
    return payload as unknown as AccessClaims;
  } catch {
    return null;
  }
}

export async function signRefreshToken(claims: RefreshClaims): Promise<string> {
  return new SignJWT({ jti: claims.jti, remember: claims.remember })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setSubject(claims.sub)
    .setExpirationTime(`${REFRESH_TTL}s`)
    .sign(refreshSecret());
}

export async function verifyRefreshToken(token: string): Promise<RefreshClaims | null> {
  try {
    const { payload } = await jwtVerify(token, refreshSecret());
    return {
      sub: payload.sub as string,
      jti: payload.jti as string,
      remember: payload.remember !== false,
    };
  } catch {
    return null;
  }
}

const AI_PROPOSAL_TTL_SECONDS = 600; // 10 min to read the card and press confirm

/**
 * Signed card for an action น้องวีบอท proposed (send a notification, publish an
 * announcement). Bound to the person it was drawn for, with its own `purpose`
 * so it can never be used as a login or MFA token. `iat` lets the confirm step
 * tell "already done by an earlier press" from "new".
 */
export async function signAiProposalToken(userId: string, companyId: string, payload: Record<string, unknown>): Promise<string> {
  return new SignJWT({ purpose: "ai-proposal", companyId, p: payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setSubject(userId)
    .setExpirationTime(`${AI_PROPOSAL_TTL_SECONDS}s`)
    .sign(accessSecret());
}

export async function verifyAiProposalToken(
  token: string,
): Promise<{ sub: string; companyId: string; iat: number; payload: Record<string, unknown> } | null> {
  try {
    const { payload } = await jwtVerify(token, accessSecret());
    if (
      payload.purpose !== "ai-proposal" ||
      typeof payload.sub !== "string" ||
      typeof payload.companyId !== "string" ||
      typeof payload.iat !== "number" ||
      typeof payload.p !== "object" ||
      payload.p === null
    ) {
      return null;
    }
    return { sub: payload.sub, companyId: payload.companyId, iat: payload.iat, payload: payload.p as Record<string, unknown> };
  } catch {
    return null;
  }
}

const MFA_TTL_SECONDS = 300; // 5 min — just long enough to read a code off an authenticator app

/**
 * Short-lived token proving "password already verified, awaiting 2FA code."
 * Signed with the access secret but carries a distinct `purpose` claim so it
 * can never be mistaken for (or reused as) a real access token. Carries the
 * "remember me" checkbox choice from the login form across the 2FA step,
 * since the code-entry request itself has no form field for it.
 */
export async function signMfaToken(userId: string, remember: boolean): Promise<string> {
  return new SignJWT({ purpose: "mfa", remember })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setSubject(userId)
    .setExpirationTime(`${MFA_TTL_SECONDS}s`)
    .sign(accessSecret());
}

export async function verifyMfaToken(token: string): Promise<{ sub: string; remember: boolean } | null> {
  try {
    const { payload } = await jwtVerify(token, accessSecret());
    if (payload.purpose !== "mfa" || typeof payload.sub !== "string") return null;
    return { sub: payload.sub, remember: payload.remember !== false };
  } catch {
    return null;
  }
}

/**
 * Short-lived proof that a LINE account answered the LINE Login round trip for this signed-in person.
 * Held in a cookie between the LINE callback and the confirm page (where the person ticks consent).
 * Own `purpose` and bound to the user, so it is never usable as a login, MFA or AI token.
 */
const LINE_LINK_TTL_SECONDS = 600;

export async function signLineLinkToken(userId: string, line: { lineUserId: string; displayName: string }): Promise<string> {
  return new SignJWT({ purpose: "line-link", lid: line.lineUserId, dn: line.displayName })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setSubject(userId)
    .setExpirationTime(`${LINE_LINK_TTL_SECONDS}s`)
    .sign(accessSecret());
}

export async function verifyLineLinkToken(
  token: string,
): Promise<{ sub: string; lineUserId: string; displayName: string } | null> {
  try {
    const { payload } = await jwtVerify(token, accessSecret());
    if (
      payload.purpose !== "line-link" ||
      typeof payload.sub !== "string" ||
      typeof payload.lid !== "string" ||
      typeof payload.dn !== "string"
    ) {
      return null;
    }
    return { sub: payload.sub, lineUserId: payload.lid, displayName: payload.dn };
  } catch {
    return null;
  }
}
