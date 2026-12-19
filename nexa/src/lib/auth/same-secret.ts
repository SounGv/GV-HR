import { timingSafeEqual } from "node:crypto";

/** Compares two secrets in constant time (the OAuth state echoed back by LINE against the one in the cookie). Node runtime only, never the middleware. */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
