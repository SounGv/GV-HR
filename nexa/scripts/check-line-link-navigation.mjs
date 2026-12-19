// Checks the routes the browser opens as a page under /api (LINE connect) and the state comparison, with made-up values only.
// Run: node --experimental-strip-types scripts/check-line-link-navigation.mjs
import assert from "node:assert/strict";
import { NAVIGATION_API, returnPath } from "../src/lib/auth/navigation-api.ts";
import { sameSecret } from "../src/lib/auth/same-secret.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("the LINE connect link and its callback are treated as pages", () => {
  assert.equal(NAVIGATION_API.has("/api/profile/line/login"), true);
  assert.equal(NAVIGATION_API.has("/api/profile/line/callback"), true);
});
check("other API routes stay API (JSON 401 for fetch)", () => {
  for (const p of ["/api/profile", "/api/profile/line/confirm", "/api/push", "/api/auth/refresh"]) assert.equal(NAVIGATION_API.has(p), false, p);
});
check("the callback keeps code and state on the way back, pages keep the path only", () => {
  assert.equal(returnPath("/api/profile/line/callback", "?code=abc&state=xyz"), "/api/profile/line/callback?code=abc&state=xyz");
  assert.equal(returnPath("/api/profile/line/login", ""), "/api/profile/line/login");
  assert.equal(returnPath("/dashboard", "?x=1"), "/dashboard");
});
check("state compare: equal passes, different or different length fails", () => {
  assert.equal(sameSecret("abc123", "abc123"), true);
  assert.equal(sameSecret("abc123", "abc124"), false);
  assert.equal(sameSecret("abc", "abcd"), false);
  assert.equal(sameSecret("", "a"), false);
});
console.log(`${n} checks passed`);
