// Checks the screens of the "login link for a new employee" feature: the dialog after adding someone, the /start/[token] page,
// the account column in the employee list, and that the middleware lets the link work without a login.
// Run: node scripts/check-invite-screens.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const dialog = read("features/employee/invite-dialog.tsx");
const dialogCode = stripComments(dialog);
const badge = read("features/employee/account-state.tsx");
const startForm = read("features/auth/start-form.tsx");
const startPage = read("app/(auth)/start/[token]/page.tsx");
const columns = read("features/employee/employee-columns.tsx");
const table = read("features/employee/employee-table.tsx");
const formPage = read("features/employee/employee-form-page.tsx");
const middleware = read("middleware.ts");
const hooks = read("features/employee/hooks.ts");
const api = read("features/employee/api.ts");

check("the dialog never renders or reads a password", () => {
  assert.doesNotMatch(dialogCode, /type=["']password["']/);
  assert.doesNotMatch(dialogCode, /\.password\b|password:/i);
  assert.doesNotMatch(dialogCode, /PasswordInput/);
  assert.match(dialog, /ระบบไม่แสดงรหัสผ่านให้ใคร/);
});

check("the dialog has the words of the approved mock", () => {
  for (const w of ["เพิ่มพนักงานแล้ว", "ลิงก์ตั้งรหัสผ่านครั้งแรก", "คัดลอกลิงก์", "คัดลอกลิงก์แล้ว", "ข้อความส่งให้พนักงาน", "คัดลอกข้อความ", "คัดลอกข้อความแล้ว", "ใช้ได้ครั้งเดียว", "ไปหน้าพนักงาน", "ปิด", "ลิงก์เดิมจะใช้ไม่ได้อีก", "สร้างลิงก์ใหม่"]) {
    assert.ok(dialog.includes(w), `missing ${w}`);
  }
});

check("the dialog formats the expiry with formatDate and never prints a raw ISO date", () => {
  assert.match(dialog, /import \{ formatDate \} from "@\/lib\/format"/);
  assert.match(dialog, /formatDate\(result\.expiresAt\)/);
  assert.doesNotMatch(dialogCode, /toISOString|\.expiresAt\}/);
});

check("the message uses loginUrl and says email or username by loginKind", () => {
  assert.match(dialog, /r\.loginUrl/);
  assert.match(dialog, /r\.loginKind === "email" \? "อีเมล" : "ชื่อผู้ใช้"/);
});

check("the dialog has loading, error with retry, and a clipboard fallback with an error toast", () => {
  assert.match(dialog, /invite\.isPending/);
  assert.match(dialog, /<ErrorState/);
  assert.match(dialog, /onRetry=/);
  assert.match(dialog, /navigator\.clipboard/);
  assert.match(dialog, /execCommand\("copy"\)/);
  assert.match(dialog, /toast\.error\(/);
});

check("the dialog makes the link once per opening (strict mode must not make two)", () => {
  assert.match(dialog, /startedRef/);
});

check("no raw hex colour and no leading-none or leading-tight in the new screens", () => {
  for (const [name, src] of [["invite-dialog", dialog], ["account-state", badge], ["start-form", startForm], ["start page", startPage]]) {
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${name} has a raw hex colour`);
    assert.doesNotMatch(src, /leading-(none|tight)/, `${name} has leading-none or leading-tight`);
    assert.doesNotMatch(src, /text-xs|text-\[(?:9|10|11|12|13)px\]/, `${name} has text under 14px`);
  }
});

check("copy rules: no เรียบร้อย, no กรุณา, no em dash in the new screens", () => {
  for (const [name, src] of [["invite-dialog", dialog], ["account-state", badge], ["start-form", startForm], ["start page", startPage]]) {
    assert.doesNotMatch(src, /เรียบร้อย|กรุณา|—/, `${name} breaks a copy rule`);
  }
});

check("the account badge pairs every state with an icon and a word", () => {
  for (const s of ["NONE", "PENDING", "EXPIRED", "ACTIVE"]) assert.match(badge, new RegExp(`${s}: \\{ icon:`));
  for (const w of ["ยังไม่มีบัญชี", "ยังไม่ตั้งรหัสผ่าน", "ลิงก์หมดอายุแล้ว", "ตั้งรหัสผ่านแล้ว"]) assert.ok(badge.includes(w), `missing ${w}`);
});

check("/start/[token] handles ok, done, expired, used and invalid", () => {
  assert.match(startForm, /info\.state === "expired"/);
  assert.match(startForm, /info\.state === "used"/);
  assert.match(startForm, /info\.state !== "ok"/);
  assert.match(startForm, /kind: "done"/);
  for (const w of ["ตั้งรหัสผ่านครั้งแรก", "ลิงก์หมดอายุแล้ว", "ตั้งรหัสผ่านไว้แล้ว", "ตั้งรหัสผ่านแล้ว", "เข้าสู่ระบบ", "ลืมรหัสผ่าน", "ตั้งรหัสผ่าน<"]) {
    assert.ok(startForm.includes(w) || startForm.includes(w.replace("<", "")), `missing ${w}`);
  }
  assert.match(startForm, /\/api\/auth\/start\?token=/);
  assert.match(startForm, /\/api\/auth\/reset-password/);
});

check("the set-password checklist covers the 4 rules of password-policy.ts", () => {
  const policy = read("lib/auth/password-policy.ts");
  assert.match(policy, /\.min\(8/);
  for (const re of ["/[a-z]/", "/[A-Z]/", "/[0-9]/"]) {
    assert.ok(policy.includes(re), `policy lost ${re}`);
    assert.ok(startForm.includes(re), `checklist lacks ${re}`);
  }
  assert.match(startForm, /v\.length >= 8/);
  assert.match(startForm, /passwordSchema\.safeParse/);
});

check("the token is never logged or stored by the start screens", () => {
  for (const [name, src] of [["start-form", startForm], ["start page", startPage]]) {
    assert.doesNotMatch(src, /console\.|localStorage|sessionStorage|document\.cookie|useQuery/, `${name} keeps or logs the token`);
  }
  assert.match(startPage, /referrer: "no-referrer"/);
  assert.match(startPage, /index: false/);
});

check("middleware lets /start/* and /api/auth/start through without a login", () => {
  assert.match(middleware, /pathname\.startsWith\("\/start\/"\)/);
  assert.match(middleware, /"\/api\/auth\/start"/);
});

check("the list shows the account column, and the button only for people who can update employees", () => {
  assert.match(columns, /AccountStateBadge/);
  assert.match(columns, /handlers\.canEdit && canMakeLink\(e\.account\)/);
  assert.match(table, /canEdit && canMakeLink/);
  assert.match(table, /confirmFirst=\{inviteTarget\?\.account\?\.state === "PENDING"\}/);
  assert.match(table, /\{canEdit && \(\s*<InviteDialog/);
});

check("the dialog opens after a CREATE only, not after an edit", () => {
  assert.match(formPage, /!isEdit && \(\s*<InviteDialog/);
  const edit = formPage.slice(formPage.indexOf("if (isEdit) {"), formPage.indexOf("} else {"));
  assert.doesNotMatch(edit, /setInvite/);
  assert.match(formPage, /setInvite\(\{/);
});

check("the hook and the API call point at the contract", () => {
  assert.match(api, /`\/api\/employees\/\$\{id\}\/invite`/);
  assert.match(hooks, /export function useCreateInvite/);
  assert.ok(existsSync(new URL("../src/features/employee/invite-types.ts", import.meta.url)));
});

console.log(`${n} checks passed`);
