// Checks the pure rules of the /open page (an employee asks for their own sign-in details): how typed names meet stored names,
// when a pause starts, and that the page, API and middleware are wired together.
// Run: node --experimental-strip-types scripts/check-account-claim.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { claimTrackingState, fullNameKey, nameKey, nicknameCore, nicknameMatches, pauseEndsAt } from "../src/features/account-claim/claim-rules.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

check("a title in front of the name is dropped, spaces and letter case do not matter", () => {
  assert.equal(nameKey("นาย สมชาย"), nameKey("สมชาย"));
  assert.equal(nameKey("  น.ส.  สมศรี "), nameKey("สมศรี"));
  assert.equal(nameKey("Miss.Ho"), nameKey("ho"));
  assert.equal(nameKey("MR. John"), nameKey("john"));
});
check("a zero-width character left by a phone keyboard does not break a match", () => {
  assert.equal(nameKey("สม​ชาย"), nameKey("สมชาย"));
});
check("first name and surname are joined, so a given name stored in one or two fields both match", () => {
  assert.equal(fullNameKey("Ho", "Yi-Hsuan"), fullNameKey("Ho Yi-Hsuan", ""));
  assert.equal(fullNameKey("Miss.Ho", "Yi-Hsuan"), fullNameKey("Ho", "Yi-Hsuan"));
  assert.notEqual(fullNameKey("สมชาย", "ใจดี"), fullNameKey("สมชาย", "ใจงาม"));
});
check("a nickname matches exactly, ignoring spaces and letter case", () => {
  assert.ok(nicknameMatches("เติ้ง", "เติ้ง"));
  assert.ok(nicknameMatches(" Elisa ", "elisa"));
  assert.ok(nicknameMatches("เบิร์ด(ซัพพอร์ด)", "เบิร์ด (ซัพพอร์ด)"));
});
check("the tag HR added to tell people apart may be left out: ก้อย for ก้อย sale", () => {
  assert.equal(nicknameCore("ก้อย sale"), "ก้อย");
  assert.equal(nicknameCore("ใหม่ (บัญชี)"), "ใหม่");
  assert.ok(nicknameMatches("ก้อย", "ก้อย sale"));
  assert.ok(nicknameMatches("ใหม่", "ใหม่ (บัญชี)"));
  assert.ok(nicknameMatches("ก้อย sale", "ก้อย"));
});
check("a nickname that is only English is not shortened to nothing", () => {
  assert.equal(nicknameCore("Elisa"), "elisa");
  assert.ok(!nicknameMatches("Bob", "Elisa"));
});
check("a wrong, empty or missing nickname never matches", () => {
  assert.ok(!nicknameMatches("ชาย", "เติ้ง"));
  assert.ok(!nicknameMatches("", "เติ้ง"));
  assert.ok(!nicknameMatches("   ", "เติ้ง"));
  assert.ok(!nicknameMatches("เติ้ง", null));
  assert.ok(!nicknameMatches("เติ้ง", ""));
  assert.ok(!nicknameMatches("(x)", "(y)"), "only a tag left on both sides is not a match");
});
check("the pause starts at the 5th wrong try and ends when the oldest one in the window ages out", () => {
  const t = (m) => new Date(Date.UTC(2026, 11, 14, 9, m));
  assert.equal(pauseEndsAt([t(0), t(1), t(2), t(3)], 5, 15), null, "4 wrong tries: still allowed");
  assert.equal(pauseEndsAt([t(0), t(1), t(2), t(3), t(4)], 5, 15)?.getTime(), t(15).getTime());
  assert.equal(pauseEndsAt([t(0), t(1), t(2), t(3), t(4), t(5)], 5, 15)?.getTime(), t(16).getTime(), "a 6th try moves the end to the 2nd oldest");
});

const service = read("src/features/account-claim/service.ts");
check("the service never writes what was typed into the audit log", () => {
  const logFailure = service.slice(service.indexOf("async function logFailure"), service.indexOf("const locked"));
  assert.ok(!/input|firstName|lastName|nickname/.test(logFailure.replace(/\/\*\*[\s\S]*?\*\//, "")), "logFailure must not touch the typed values");
});
check("the new password is stored hashed and the old sign-ins are revoked", () => {
  assert.match(service, /hashPassword\(password\)/);
  assert.match(service, /revokeAllForUser\(user\.id\)/);
});
check("two phones asking at once cannot both get a password (the update is conditional)", () => {
  assert.match(service, /lastLoginAt: null, passwordHash: user\.passwordHash/);
});
check("an account with more than staff or manager rights never hands out its password here", () => {
  assert.match(service, /CLAIM_ALLOWED_ROLES\.includes\(r\.role\.name\)\)\) return \{ state: "ask_hr" \}/);
  const types = read("src/features/account-claim/claim-types.ts");
  assert.match(types, /CLAIM_ALLOWED_ROLES: readonly string\[\] = \["Employee", "Manager"\]/);
});
check("tracking state: signed in wins, then asked, then HR-only, then paused, else waiting", () => {
  const base = { hasAccount: true, disabled: false, hasOtherRole: false, twoFactor: false, signedIn: false, claimed: false, paused: false };
  assert.equal(claimTrackingState({ ...base, signedIn: true, claimed: true, hasOtherRole: true }), "in");
  assert.equal(claimTrackingState({ ...base, claimed: true }), "claimed");
  assert.equal(claimTrackingState({ ...base, hasAccount: false }), "hr");
  assert.equal(claimTrackingState({ ...base, hasOtherRole: true }), "hr");
  assert.equal(claimTrackingState({ ...base, twoFactor: true }), "hr");
  assert.equal(claimTrackingState({ ...base, disabled: true }), "hr");
  assert.equal(claimTrackingState({ ...base, paused: true }), "hold");
  assert.equal(claimTrackingState(base), "wait");
});
check("the HR tracking page needs employee:update and never shows typed text", () => {
  const page = read("src/app/(app)/employees/account-claims/page.tsx");
  assert.match(page, /requirePagePermission\("employee:update"\)/);
  const tracking = read("src/features/account-claim/tracking.ts");
  assert.doesNotMatch(tracking, /passwordHash|\bpassword\b/);
});
check("the API answer is never cached", () => {
  assert.match(read("src/app/api/auth/claim/route.ts"), /no-store/);
});
check("the API and the page are public in the middleware", () => {
  const mw = read("src/middleware.ts");
  assert.match(mw, /"\/api\/auth\/claim"/);
  assert.match(mw, /pathname === "\/open"/);
});
check("the page is kept out of search and out of caches", () => {
  const page = read("src/app/(auth)/open/page.tsx");
  assert.match(page, /index: false/);
  assert.match(page, /force-dynamic/);
});
check("the LINE announcement tells each kind of reader what to do, and the reminder says the new password replaces the old", () => {
  const view = read("src/features/account-claim/claim-tracking-view.tsx");
  // Someone who got a password from HR and never signed in may press the link: the new one replaces the old.
  assert.match(view, /เคยได้รับรหัสจาก HR แต่ยังไม่เคยเข้าระบบ กดลิงก์นี้ได้เลย รหัสใหม่ใช้แทนรหัสเดิม/);
  // Someone already signed in, or who asked once and lost the password, is blocked on the page, so the text sends them to HR.
  assert.match(view, /เคยเข้าระบบแล้ว หรือเคยกดขอรหัสจากลิงก์นี้ไปแล้ว ไม่ต้องกดซ้ำ ลืมรหัสผ่านหรือทำรหัสหายให้แจ้ง HR/);
  // The password can be changed by the person after the first sign-in.
  assert.match(view, /เปลี่ยนรหัสผ่านเองได้ที่หน้าโปรไฟล์/);
  assert.match(view, /รหัสใหม่ใช้แทนรหัสเดิมที่เคยได้รับ/);
});

console.log(`\n${n} checks passed`);
