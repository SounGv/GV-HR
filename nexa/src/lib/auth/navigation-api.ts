import { timingSafeEqual } from "node:crypto";

/**
 * Routes under /api that the browser opens as a page (a plain link, then LINE sends the browser back), not through fetch.
 * The edge guard treats them like pages: an expired access cookie goes through the refresh redirect instead of a JSON 401
 * the person would read as raw text. The query is kept on the way back (the callback needs `code` and `state`).
 */
export const NAVIGATION_API = new Set(["/api/profile/line/login", "/api/profile/line/callback"]);

/** Where to come back to after a refresh or sign-in: the path, plus the query for a navigation route. */
export function returnPath(pathname: string, search: string): string {
  return NAVIGATION_API.has(pathname) ? pathname + search : pathname;
}

/** Compares two secrets in constant time (the OAuth state echoed back by LINE against the one in the cookie). */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
